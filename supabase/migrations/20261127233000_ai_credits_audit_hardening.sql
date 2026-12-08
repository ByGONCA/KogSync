-- ============================================================================
-- KogSync AI Credits Audit Hardening
-- Fixes overrun ledger CHECK crash, idempotency replay conflict, non-active
-- settlement/release semantics, reconciler FOR UPDATE SKIP LOCKED + lease guard,
-- ledger append-only immutability, NULL/sign guards, and 5 missing FK indexes.
-- ============================================================================

-- 1. Expand ai_credit_ledger.idempotency_key max length for action prefixes
ALTER TABLE public.ai_credit_ledger
  DROP CONSTRAINT IF EXISTS ai_credit_ledger_idempotency_key_check,
  ADD CONSTRAINT ai_credit_ledger_idempotency_key_check
    CHECK (char_length(idempotency_key) BETWEEN 1 AND 192);

-- 2. Enforce append-only immutability on ai_credit_ledger
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.ai_credit_ledger FROM service_role;

CREATE OR REPLACE FUNCTION public.prevent_ai_credit_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'ai_credit_ledger is immutable: UPDATE is forbidden';
  END IF;

  IF TG_OP = 'DELETE' THEN
    -- Allow CASCADE deletes only when parent workspace is being deleted
    IF EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
      RAISE EXCEPTION 'ai_credit_ledger is immutable: DELETE is forbidden';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_credit_ledger_no_update ON public.ai_credit_ledger;
CREATE TRIGGER trg_ai_credit_ledger_no_update
  BEFORE UPDATE ON public.ai_credit_ledger
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ai_credit_ledger_mutation();

DROP TRIGGER IF EXISTS trg_ai_credit_ledger_no_delete ON public.ai_credit_ledger;
CREATE TRIGGER trg_ai_credit_ledger_no_delete
  BEFORE DELETE ON public.ai_credit_ledger
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ai_credit_ledger_mutation();

-- 3. Add 5 missing Foreign Key indexes
CREATE INDEX IF NOT EXISTS idx_ai_credit_ledger_actor_user_id
  ON public.ai_credit_ledger(actor_user_id)
  WHERE actor_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_credit_reservations_user_id
  ON public.ai_credit_reservations(user_id);

CREATE INDEX IF NOT EXISTS idx_ai_usage_executions_user_id
  ON public.ai_usage_executions(user_id);

CREATE INDEX IF NOT EXISTS idx_ai_usage_executions_user_msg
  ON public.ai_usage_executions(user_message_id)
  WHERE user_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_usage_executions_assistant_msg
  ON public.ai_usage_executions(assistant_message_id)
  WHERE assistant_message_id IS NOT NULL;

-- 4. Hardened reserve_ai_credits (strict idempotency conflict check + coalesce lease)
CREATE OR REPLACE FUNCTION public.reserve_ai_credits(
  p_workspace_id UUID, p_user_id UUID, p_execution_id UUID, p_idempotency_key TEXT,
  p_provider_id TEXT, p_model_id TEXT, p_estimated_microcredits BIGINT,
  p_lease_seconds INT DEFAULT 90, p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (ok BOOLEAN, error_code TEXT, reservation_id UUID, available_credits BIGINT, reserved_credits BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  v_existing RECORD;
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_res_id UUID;
  v_new_avail BIGINT;
  v_new_res BIGINT;
  v_lease INT := greatest(15, least(coalesce(p_lease_seconds, 90), 600));
BEGIN
  IF p_estimated_microcredits IS NULL OR p_estimated_microcredits <= 0 THEN
    RETURN QUERY SELECT FALSE, 'invalid_reservation_amount', NULL::UUID, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 1 AND 160 THEN
    RETURN QUERY SELECT FALSE, 'invalid_idempotency_key', NULL::UUID, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  INSERT INTO public.workspace_credit_balances (workspace_id)
  VALUES (p_workspace_id)
  ON CONFLICT (workspace_id) DO NOTHING;

  SELECT * INTO v_balance
  FROM public.workspace_credit_balances
  WHERE workspace_id = p_workspace_id
  FOR UPDATE;

  SELECT id, execution_id, status, reserved_microcredits
  INTO v_existing
  FROM public.ai_credit_reservations
  WHERE workspace_id = p_workspace_id
    AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.execution_id = p_execution_id
       AND v_existing.status = 'active'
       AND v_existing.reserved_microcredits = p_estimated_microcredits THEN
      RETURN QUERY SELECT TRUE, NULL::TEXT, v_existing.id, v_balance.available_credits, v_balance.reserved_credits;
    ELSE
      RETURN QUERY SELECT FALSE, 'idempotency_conflict', NULL::UUID, v_balance.available_credits, v_balance.reserved_credits;
    END IF;
    RETURN;
  END IF;

  IF v_balance.available_credits < p_estimated_microcredits THEN
    RETURN QUERY SELECT FALSE, 'insufficient_credits', NULL::UUID, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  v_new_avail := v_balance.available_credits - p_estimated_microcredits;
  v_new_res := v_balance.reserved_credits + p_estimated_microcredits;

  UPDATE public.workspace_credit_balances
  SET available_credits = v_new_avail, reserved_credits = v_new_res, updated_at = now()
  WHERE workspace_id = p_workspace_id;

  INSERT INTO public.ai_credit_reservations (
    workspace_id, user_id, execution_id, idempotency_key, provider_id, model_id,
    reserved_microcredits, status, lease_expires_at, last_heartbeat_at
  )
  VALUES (
    p_workspace_id, p_user_id, p_execution_id, p_idempotency_key, p_provider_id, p_model_id,
    p_estimated_microcredits, 'active', now() + make_interval(secs => v_lease), now()
  )
  RETURNING id INTO v_res_id;

  INSERT INTO public.ai_credit_ledger (
    workspace_id, actor_user_id, execution_id, entry_type, available_delta, reserved_delta,
    balance_after, reserved_after, idempotency_key, metadata
  )
  VALUES (
    p_workspace_id, p_user_id, p_execution_id, 'reservation', -p_estimated_microcredits, p_estimated_microcredits,
    v_new_avail, v_new_res, 'reserve:' || p_execution_id::text,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('provider_id', p_provider_id, 'model_id', p_model_id)
  );

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_res_id, v_new_avail, v_new_res;
END;
$$;

-- 5. Hardened heartbeat_ai_credit_reservation (coalesce NULL lease)
CREATE OR REPLACE FUNCTION public.heartbeat_ai_credit_reservation(
  p_execution_id UUID, p_lease_seconds INT DEFAULT 90
)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  v_updated INT;
  v_lease INT := greatest(15, least(coalesce(p_lease_seconds, 90), 600));
BEGIN
  UPDATE public.ai_credit_reservations
  SET lease_expires_at = now() + make_interval(secs => v_lease), last_heartbeat_at = now()
  WHERE execution_id = p_execution_id AND status = 'active';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- 6. Hardened settle_ai_credit_reservation (fixes overrun CHECK crash & non-active conflict)
CREATE OR REPLACE FUNCTION public.settle_ai_credit_reservation(
  p_execution_id UUID, p_actual_microcredits BIGINT, p_idempotency_key TEXT, p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (ok BOOLEAN, error_code TEXT, charged_microcredits BIGINT, released_microcredits BIGINT, available_credits BIGINT, reserved_credits BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  v_res public.ai_credit_reservations%ROWTYPE;
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_charge BIGINT;
  v_release BIGINT;
  v_extra BIGINT;
  v_new_avail BIGINT;
  v_new_res BIGINT;
  v_consumed_res BIGINT;
BEGIN
  IF p_actual_microcredits IS NULL OR p_actual_microcredits < 0 THEN
    RETURN QUERY SELECT FALSE, 'invalid_charge_amount', 0::BIGINT, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  SELECT * INTO v_res FROM public.ai_credit_reservations WHERE execution_id = p_execution_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'reservation_not_found', 0::BIGINT, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  SELECT * INTO v_balance FROM public.workspace_credit_balances WHERE workspace_id = v_res.workspace_id FOR UPDATE;

  IF v_res.status = 'settled' THEN
    RETURN QUERY SELECT TRUE, NULL::TEXT, v_res.settled_microcredits,
      greatest(0::BIGINT, v_res.reserved_microcredits - v_res.settled_microcredits),
      v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  ELSIF v_res.status <> 'active' THEN
    RETURN QUERY SELECT FALSE, 'reservation_already_released', 0::BIGINT,
      v_res.reserved_microcredits, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  v_new_res := greatest(0::BIGINT, v_balance.reserved_credits - v_res.reserved_microcredits);

  IF p_actual_microcredits <= v_res.reserved_microcredits THEN
    v_charge := p_actual_microcredits;
    v_release := v_res.reserved_microcredits - v_charge;
    v_new_avail := v_balance.available_credits + v_release;
    v_consumed_res := v_charge;
  ELSE
    v_extra := least(v_balance.available_credits, p_actual_microcredits - v_res.reserved_microcredits);
    v_charge := v_res.reserved_microcredits + v_extra;
    v_release := 0;
    v_new_avail := v_balance.available_credits - v_extra;
    v_consumed_res := v_res.reserved_microcredits;
  END IF;

  UPDATE public.workspace_credit_balances
  SET
    available_credits = v_new_avail,
    reserved_credits = v_new_res,
    lifetime_consumed_credits = lifetime_consumed_credits + v_charge,
    updated_at = now()
  WHERE workspace_id = v_res.workspace_id;

  UPDATE public.ai_credit_reservations
  SET status = 'settled', settled_microcredits = v_charge, settled_at = now()
  WHERE id = v_res.id;

  IF v_charge > 0 THEN
    INSERT INTO public.ai_credit_ledger (
      workspace_id, actor_user_id, execution_id, entry_type,
      available_delta, reserved_delta, balance_after, reserved_after,
      idempotency_key, metadata
    )
    VALUES (
      v_res.workspace_id, v_res.user_id, p_execution_id, 'consumption',
      CASE WHEN v_charge > v_res.reserved_microcredits THEN -(v_charge - v_res.reserved_microcredits) ELSE 0 END,
      -v_consumed_res,
      CASE WHEN v_release > 0 THEN v_balance.available_credits ELSE v_new_avail END,
      greatest(0::BIGINT, v_balance.reserved_credits - v_consumed_res),
      'consume:' || p_execution_id::text,
      coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object(
        'charged_microcredits', v_charge,
        'shortfall_microcredits', greatest(0::BIGINT, p_actual_microcredits - v_charge)
      )
    );
  END IF;

  IF v_release > 0 THEN
    INSERT INTO public.ai_credit_ledger (
      workspace_id, actor_user_id, execution_id, entry_type,
      available_delta, reserved_delta, balance_after, reserved_after,
      idempotency_key, metadata
    )
    VALUES (
      v_res.workspace_id, v_res.user_id, p_execution_id, 'release',
      v_release, -v_release, v_new_avail, v_new_res,
      'release-unused:' || p_execution_id::text,
      coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('released_microcredits', v_release)
    );
  END IF;

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_charge, v_release, v_new_avail, v_new_res;
END;
$$;

-- 7. Hardened release_ai_credit_reservation (adds p_require_expired guard)
DROP FUNCTION IF EXISTS public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB);
CREATE OR REPLACE FUNCTION public.release_ai_credit_reservation(
  p_execution_id UUID, p_idempotency_key TEXT, p_reason TEXT DEFAULT 'execution_failed',
  p_metadata JSONB DEFAULT '{}'::jsonb, p_require_expired BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (ok BOOLEAN, released_microcredits BIGINT, available_credits BIGINT, reserved_credits BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  v_res public.ai_credit_reservations%ROWTYPE;
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_new_avail BIGINT;
  v_new_res BIGINT;
BEGIN
  SELECT * INTO v_res FROM public.ai_credit_reservations WHERE execution_id = p_execution_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  SELECT * INTO v_balance FROM public.workspace_credit_balances WHERE workspace_id = v_res.workspace_id FOR UPDATE;

  IF v_res.status = 'released' THEN
    RETURN QUERY SELECT TRUE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  ELSIF v_res.status <> 'active' THEN
    RETURN QUERY SELECT FALSE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  IF coalesce(p_require_expired, FALSE) AND v_res.lease_expires_at >= now() THEN
    RETURN QUERY SELECT FALSE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  v_new_avail := v_balance.available_credits + v_res.reserved_microcredits;
  v_new_res := greatest(0::BIGINT, v_balance.reserved_credits - v_res.reserved_microcredits);

  UPDATE public.workspace_credit_balances
  SET available_credits = v_new_avail, reserved_credits = v_new_res, updated_at = now()
  WHERE workspace_id = v_res.workspace_id;

  UPDATE public.ai_credit_reservations
  SET status = 'released', settled_microcredits = 0, settled_at = now()
  WHERE id = v_res.id;

  INSERT INTO public.ai_credit_ledger (
    workspace_id, actor_user_id, execution_id, entry_type,
    available_delta, reserved_delta, balance_after, reserved_after,
    idempotency_key, metadata
  )
  VALUES (
    v_res.workspace_id, v_res.user_id, p_execution_id, 'release',
    v_res.reserved_microcredits, -v_res.reserved_microcredits, v_new_avail, v_new_res,
    'release:' || p_execution_id::text,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('reason', p_reason)
  );

  RETURN QUERY SELECT TRUE, v_res.reserved_microcredits, v_new_avail, v_new_res;
END;
$$;

-- 8. Hardened grant_or_adjust_ai_credits (NULL/sign guards & idempotency_conflict)
CREATE OR REPLACE FUNCTION public.grant_or_adjust_ai_credits(
  p_workspace_id UUID, p_actor_user_id UUID, p_entry_type TEXT, p_amount_microcredits BIGINT,
  p_idempotency_key TEXT, p_execution_id UUID DEFAULT NULL, p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (ok BOOLEAN, error_code TEXT, available_credits BIGINT, reserved_credits BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_existing RECORD;
  v_new_avail BIGINT;
  v_ledger_key TEXT;
BEGIN
  IF p_entry_type IS NULL OR p_entry_type NOT IN ('grant', 'refund', 'adjustment', 'expiration') THEN
    RETURN QUERY SELECT FALSE, 'invalid_entry_type', 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  IF p_amount_microcredits IS NULL OR p_amount_microcredits = 0 THEN
    RETURN QUERY SELECT FALSE, 'zero_amount', 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  IF p_entry_type IN ('grant', 'refund') AND p_amount_microcredits <= 0 THEN
    RETURN QUERY SELECT FALSE, 'invalid_amount_sign', 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  IF p_entry_type = 'expiration' AND p_amount_microcredits >= 0 THEN
    RETURN QUERY SELECT FALSE, 'invalid_amount_sign', 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 1 AND 160 THEN
    RETURN QUERY SELECT FALSE, 'invalid_idempotency_key', 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  v_ledger_key := 'grant-adjust:' || p_idempotency_key;

  INSERT INTO public.workspace_credit_balances (workspace_id)
  VALUES (p_workspace_id)
  ON CONFLICT (workspace_id) DO NOTHING;

  SELECT * INTO v_balance FROM public.workspace_credit_balances WHERE workspace_id = p_workspace_id FOR UPDATE;

  SELECT entry_type, available_delta INTO v_existing
  FROM public.ai_credit_ledger
  WHERE workspace_id = p_workspace_id AND idempotency_key = v_ledger_key;

  IF FOUND THEN
    IF v_existing.entry_type = p_entry_type AND v_existing.available_delta = p_amount_microcredits THEN
      RETURN QUERY SELECT TRUE, NULL::TEXT, v_balance.available_credits, v_balance.reserved_credits;
    ELSE
      RETURN QUERY SELECT FALSE, 'idempotency_conflict', v_balance.available_credits, v_balance.reserved_credits;
    END IF;
    RETURN;
  END IF;

  v_new_avail := v_balance.available_credits + p_amount_microcredits;
  IF v_new_avail < 0 THEN
    RETURN QUERY SELECT FALSE, 'negative_balance_forbidden', v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  UPDATE public.workspace_credit_balances
  SET
    available_credits = v_new_avail,
    lifetime_granted_credits = CASE
      WHEN p_entry_type IN ('grant', 'refund') AND p_amount_microcredits > 0
      THEN lifetime_granted_credits + p_amount_microcredits
      ELSE lifetime_granted_credits
    END,
    updated_at = now()
  WHERE workspace_id = p_workspace_id;

  INSERT INTO public.ai_credit_ledger (
    workspace_id, actor_user_id, execution_id, entry_type,
    available_delta, reserved_delta, balance_after, reserved_after,
    idempotency_key, metadata
  )
  VALUES (
    p_workspace_id, p_actor_user_id, p_execution_id, p_entry_type,
    p_amount_microcredits, 0, v_new_avail, v_balance.reserved_credits,
    v_ledger_key, coalesce(p_metadata, '{}'::jsonb)
  );

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_new_avail, v_balance.reserved_credits;
END;
$$;

-- 9. Hardened reconcile_abandoned_ai_reservations (FOR UPDATE SKIP LOCKED + accurate count)
CREATE OR REPLACE FUNCTION public.reconcile_abandoned_ai_reservations(p_limit INT DEFAULT 50)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  v_rec RECORD;
  v_res RECORD;
  v_count INT := 0;
BEGIN
  FOR v_rec IN
    SELECT execution_id
    FROM public.ai_credit_reservations
    WHERE status = 'active' AND lease_expires_at < now()
    ORDER BY workspace_id, lease_expires_at ASC
    LIMIT greatest(1, least(coalesce(p_limit, 50), 50))
    FOR UPDATE SKIP LOCKED
  LOOP
    SELECT * INTO v_res FROM public.release_ai_credit_reservation(
      v_rec.execution_id,
      'reconcile:' || v_rec.execution_id::text,
      'abandoned_lease_expired',
      jsonb_build_object('reconciled_at', now()),
      TRUE
    );
    IF v_res.ok AND v_res.released_microcredits > 0 THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_ai_credit_ledger_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB, BOOLEAN) TO service_role;
