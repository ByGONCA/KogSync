-- ============================================================================
-- KogSync AI Credits Infrastructure
-- Authoritative immutable ledger, concurrency-safe reservations, usage metering,
-- and hardened SECURITY DEFINER accounting RPCs (BIGINT micro-credits:
-- 1 credit = 1,000,000 micro-credits).
-- ============================================================================

-- 1. Workspace Credit Balances
CREATE TABLE IF NOT EXISTS public.workspace_credit_balances (
  workspace_id UUID PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  available_credits BIGINT NOT NULL DEFAULT 0 CHECK (available_credits >= 0),
  reserved_credits BIGINT NOT NULL DEFAULT 0 CHECK (reserved_credits >= 0),
  lifetime_granted_credits BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_granted_credits >= 0),
  lifetime_consumed_credits BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_consumed_credits >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Immutable Authoritative Credit Ledger
CREATE TABLE IF NOT EXISTS public.ai_credit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  execution_id UUID,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN ('grant', 'reservation', 'consumption', 'release', 'refund', 'adjustment', 'expiration')
  ),
  available_delta BIGINT NOT NULL,
  reserved_delta BIGINT NOT NULL DEFAULT 0,
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  reserved_after BIGINT NOT NULL CHECK (reserved_after >= 0),
  idempotency_key TEXT NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 160),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(metadata::text) <= 8192),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_credit_ledger_workspace_created
  ON public.ai_credit_ledger(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_credit_ledger_execution
  ON public.ai_credit_ledger(execution_id)
  WHERE execution_id IS NOT NULL;

-- 3. Active & Historical Credit Reservations
CREATE TABLE IF NOT EXISTS public.ai_credit_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  execution_id UUID NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 160),
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  reserved_microcredits BIGINT NOT NULL CHECK (reserved_microcredits > 0),
  settled_microcredits BIGINT NOT NULL DEFAULT 0 CHECK (settled_microcredits >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'released', 'expired')),
  lease_expires_at TIMESTAMPTZ NOT NULL,
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_credit_reservations_workspace_status
  ON public.ai_credit_reservations(workspace_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_credit_reservations_active_lease
  ON public.ai_credit_reservations(lease_expires_at)
  WHERE status = 'active';

-- 4. Normalized Per-Execution AI Usage Metering
CREATE TABLE IF NOT EXISTS public.ai_usage_executions (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES public.ai_threads(id) ON DELETE SET NULL,
  user_message_id UUID REFERENCES public.ai_messages(id) ON DELETE SET NULL,
  assistant_message_id UUID REFERENCES public.ai_messages(id) ON DELETE SET NULL,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  funding_mode TEXT NOT NULL CHECK (funding_mode IN ('kogsync_credits', 'byok')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'streaming', 'completed', 'failed', 'cancelled', 'timed_out')),
  input_tokens INT,
  output_tokens INT,
  cached_input_tokens INT,
  reasoning_tokens INT,
  total_tokens INT,
  provider_usage JSONB CHECK (provider_usage IS NULL OR octet_length(provider_usage::text) <= 8192),
  estimated_provider_cost_usd NUMERIC(14, 8),
  final_credit_charge_microcredits BIGINT NOT NULL DEFAULT 0 CHECK (final_credit_charge_microcredits >= 0),
  duration_ms INT,
  error_code TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(metadata::text) <= 8192),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_executions_workspace_created
  ON public.ai_usage_executions(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_executions_thread
  ON public.ai_usage_executions(thread_id)
  WHERE thread_id IS NOT NULL;

-- ============================================================================
-- RLS & Least-Privilege Grants
-- ============================================================================
ALTER TABLE public.workspace_credit_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_credit_balances FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_reservations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_executions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workspace_credit_balances FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ai_credit_ledger FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ai_credit_reservations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ai_usage_executions FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.workspace_credit_balances TO authenticated;
GRANT SELECT ON TABLE public.ai_credit_ledger TO authenticated;
GRANT SELECT ON TABLE public.ai_credit_reservations TO authenticated;
GRANT SELECT ON TABLE public.ai_usage_executions TO authenticated;

GRANT ALL ON TABLE public.workspace_credit_balances TO service_role;
GRANT ALL ON TABLE public.ai_credit_ledger TO service_role;
GRANT ALL ON TABLE public.ai_credit_reservations TO service_role;
GRANT ALL ON TABLE public.ai_usage_executions TO service_role;

DROP POLICY IF EXISTS "Workspace members can view credit balance" ON public.workspace_credit_balances;
CREATE POLICY "Workspace members can view credit balance"
  ON public.workspace_credit_balances
  FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can view credit ledger" ON public.ai_credit_ledger;
CREATE POLICY "Workspace members can view credit ledger"
  ON public.ai_credit_ledger
  FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can view credit reservations" ON public.ai_credit_reservations;
CREATE POLICY "Workspace members can view credit reservations"
  ON public.ai_credit_reservations
  FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can view ai usage executions" ON public.ai_usage_executions;
CREATE POLICY "Workspace members can view ai usage executions"
  ON public.ai_usage_executions
  FOR SELECT
  USING (public.is_workspace_member(workspace_id));

-- ============================================================================
-- Transactional SECURITY DEFINER Accounting RPCs (service_role only)
-- ============================================================================

-- 1. Reserve Credits Atomically Before Execution
CREATE OR REPLACE FUNCTION public.reserve_ai_credits(
  p_workspace_id UUID,
  p_user_id UUID,
  p_execution_id UUID,
  p_idempotency_key TEXT,
  p_provider_id TEXT,
  p_model_id TEXT,
  p_estimated_microcredits BIGINT,
  p_lease_seconds INT DEFAULT 90,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  ok BOOLEAN,
  error_code TEXT,
  reservation_id UUID,
  available_credits BIGINT,
  reserved_credits BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_existing public.ai_credit_reservations%ROWTYPE;
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_res_id UUID;
  v_new_avail BIGINT;
  v_new_res BIGINT;
BEGIN
  IF p_estimated_microcredits IS NULL OR p_estimated_microcredits <= 0 THEN
    RETURN QUERY SELECT FALSE, 'invalid_reservation_amount', NULL::UUID, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  INSERT INTO public.workspace_credit_balances (workspace_id)
  VALUES (p_workspace_id)
  ON CONFLICT (workspace_id) DO NOTHING;

  SELECT * INTO v_balance
  FROM public.workspace_credit_balances
  WHERE workspace_id = p_workspace_id
  FOR UPDATE;

  -- Idempotency check
  SELECT * INTO v_existing
  FROM public.ai_credit_reservations
  WHERE workspace_id = p_workspace_id
    AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN QUERY SELECT TRUE, NULL::TEXT, v_existing.id, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  IF v_balance.available_credits < p_estimated_microcredits THEN
    RETURN QUERY SELECT FALSE, 'insufficient_credits', NULL::UUID, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  v_new_avail := v_balance.available_credits - p_estimated_microcredits;
  v_new_res := v_balance.reserved_credits + p_estimated_microcredits;

  UPDATE public.workspace_credit_balances
  SET
    available_credits = v_new_avail,
    reserved_credits = v_new_res,
    updated_at = now()
  WHERE workspace_id = p_workspace_id;

  INSERT INTO public.ai_credit_reservations (
    workspace_id, user_id, execution_id, idempotency_key,
    provider_id, model_id, reserved_microcredits,
    status, lease_expires_at, last_heartbeat_at
  )
  VALUES (
    p_workspace_id, p_user_id, p_execution_id, p_idempotency_key,
    p_provider_id, p_model_id, p_estimated_microcredits,
    'active', now() + make_interval(secs => greatest(15, least(p_lease_seconds, 600))), now()
  )
  RETURNING id INTO v_res_id;

  INSERT INTO public.ai_credit_ledger (
    workspace_id, actor_user_id, execution_id, entry_type,
    available_delta, reserved_delta, balance_after, reserved_after,
    idempotency_key, metadata
  )
  VALUES (
    p_workspace_id, p_user_id, p_execution_id, 'reservation',
    -p_estimated_microcredits, p_estimated_microcredits, v_new_avail, v_new_res,
    'reserve:' || p_idempotency_key,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('provider_id', p_provider_id, 'model_id', p_model_id)
  );

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_res_id, v_new_avail, v_new_res;
END;
$$;

-- 2. Heartbeat Active Reservation Lease (prevents premature reconciliation during long streams)
CREATE OR REPLACE FUNCTION public.heartbeat_ai_credit_reservation(
  p_execution_id UUID,
  p_lease_seconds INT DEFAULT 90
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_updated INT;
BEGIN
  UPDATE public.ai_credit_reservations
  SET
    lease_expires_at = now() + make_interval(secs => greatest(15, least(p_lease_seconds, 600))),
    last_heartbeat_at = now()
  WHERE execution_id = p_execution_id
    AND status = 'active';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- 3. Settle Reservation Idempotently Against Actual Usage
CREATE OR REPLACE FUNCTION public.settle_ai_credit_reservation(
  p_execution_id UUID,
  p_actual_microcredits BIGINT,
  p_idempotency_key TEXT,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  ok BOOLEAN,
  error_code TEXT,
  charged_microcredits BIGINT,
  released_microcredits BIGINT,
  available_credits BIGINT,
  reserved_credits BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_res public.ai_credit_reservations%ROWTYPE;
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_charge BIGINT;
  v_release BIGINT;
  v_extra BIGINT;
  v_new_avail BIGINT;
  v_new_res BIGINT;
BEGIN
  IF p_actual_microcredits IS NULL OR p_actual_microcredits < 0 THEN
    RETURN QUERY SELECT FALSE, 'invalid_charge_amount', 0::BIGINT, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  SELECT * INTO v_res
  FROM public.ai_credit_reservations
  WHERE execution_id = p_execution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'reservation_not_found', 0::BIGINT, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  SELECT * INTO v_balance
  FROM public.workspace_credit_balances
  WHERE workspace_id = v_res.workspace_id
  FOR UPDATE;

  -- Idempotency: already settled or released
  IF v_res.status <> 'active' THEN
    RETURN QUERY SELECT TRUE, NULL::TEXT, v_res.settled_microcredits,
      greatest(0::BIGINT, v_res.reserved_microcredits - v_res.settled_microcredits),
      v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  v_new_res := greatest(0::BIGINT, v_balance.reserved_credits - v_res.reserved_microcredits);

  IF p_actual_microcredits <= v_res.reserved_microcredits THEN
    v_charge := p_actual_microcredits;
    v_release := v_res.reserved_microcredits - v_charge;
    v_new_avail := v_balance.available_credits + v_release;
  ELSE
    -- Actual exceeded reservation: deduct extra only up to available_credits (never negative)
    v_extra := least(v_balance.available_credits, p_actual_microcredits - v_res.reserved_microcredits);
    v_charge := v_res.reserved_microcredits + v_extra;
    v_release := 0;
    v_new_avail := v_balance.available_credits - v_extra;
  END IF;

  UPDATE public.workspace_credit_balances
  SET
    available_credits = v_new_avail,
    reserved_credits = v_new_res,
    lifetime_consumed_credits = lifetime_consumed_credits + v_charge,
    updated_at = now()
  WHERE workspace_id = v_res.workspace_id;

  UPDATE public.ai_credit_reservations
  SET
    status = 'settled',
    settled_microcredits = v_charge,
    settled_at = now()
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
      -v_charge,
      CASE WHEN v_release > 0 THEN v_balance.available_credits ELSE v_new_avail END,
      v_balance.reserved_credits - v_charge,
      'consume:' || p_idempotency_key,
      coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('charged_microcredits', v_charge)
    )
    ON CONFLICT (workspace_id, idempotency_key) DO NOTHING;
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
      'release-unused:' || p_idempotency_key,
      coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('released_microcredits', v_release)
    )
    ON CONFLICT (workspace_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_charge, v_release, v_new_avail, v_new_res;
END;
$$;

-- 4. Release Reservation Idempotently (Failures / Cancellations Before Output)
CREATE OR REPLACE FUNCTION public.release_ai_credit_reservation(
  p_execution_id UUID,
  p_idempotency_key TEXT,
  p_reason TEXT DEFAULT 'execution_failed',
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  ok BOOLEAN,
  released_microcredits BIGINT,
  available_credits BIGINT,
  reserved_credits BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_res public.ai_credit_reservations%ROWTYPE;
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_new_avail BIGINT;
  v_new_res BIGINT;
BEGIN
  SELECT * INTO v_res
  FROM public.ai_credit_reservations
  WHERE execution_id = p_execution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  SELECT * INTO v_balance
  FROM public.workspace_credit_balances
  WHERE workspace_id = v_res.workspace_id
  FOR UPDATE;

  IF v_res.status <> 'active' THEN
    RETURN QUERY SELECT TRUE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  v_new_avail := v_balance.available_credits + v_res.reserved_microcredits;
  v_new_res := greatest(0::BIGINT, v_balance.reserved_credits - v_res.reserved_microcredits);

  UPDATE public.workspace_credit_balances
  SET
    available_credits = v_new_avail,
    reserved_credits = v_new_res,
    updated_at = now()
  WHERE workspace_id = v_res.workspace_id;

  UPDATE public.ai_credit_reservations
  SET
    status = 'released',
    settled_microcredits = 0,
    settled_at = now()
  WHERE id = v_res.id;

  INSERT INTO public.ai_credit_ledger (
    workspace_id, actor_user_id, execution_id, entry_type,
    available_delta, reserved_delta, balance_after, reserved_after,
    idempotency_key, metadata
  )
  VALUES (
    v_res.workspace_id, v_res.user_id, p_execution_id, 'release',
    v_res.reserved_microcredits, -v_res.reserved_microcredits, v_new_avail, v_new_res,
    'release:' || p_idempotency_key,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('reason', p_reason)
  )
  ON CONFLICT (workspace_id, idempotency_key) DO NOTHING;

  RETURN QUERY SELECT TRUE, v_res.reserved_microcredits, v_new_avail, v_new_res;
END;
$$;

-- 5. Grant, Refund, Adjust, or Expire Credits (Audited & Idempotent)
CREATE OR REPLACE FUNCTION public.grant_or_adjust_ai_credits(
  p_workspace_id UUID,
  p_actor_user_id UUID,
  p_entry_type TEXT,
  p_amount_microcredits BIGINT,
  p_idempotency_key TEXT,
  p_execution_id UUID DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  ok BOOLEAN,
  error_code TEXT,
  available_credits BIGINT,
  reserved_credits BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_balance public.workspace_credit_balances%ROWTYPE;
  v_existing_ledger public.ai_credit_ledger%ROWTYPE;
  v_new_avail BIGINT;
BEGIN
  IF p_entry_type NOT IN ('grant', 'refund', 'adjustment', 'expiration') THEN
    RETURN QUERY SELECT FALSE, 'invalid_entry_type', 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  IF p_amount_microcredits = 0 THEN
    RETURN QUERY SELECT FALSE, 'zero_amount', 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  INSERT INTO public.workspace_credit_balances (workspace_id)
  VALUES (p_workspace_id)
  ON CONFLICT (workspace_id) DO NOTHING;

  SELECT * INTO v_balance
  FROM public.workspace_credit_balances
  WHERE workspace_id = p_workspace_id
  FOR UPDATE;

  SELECT * INTO v_existing_ledger
  FROM public.ai_credit_ledger
  WHERE workspace_id = p_workspace_id
    AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN QUERY SELECT TRUE, NULL::TEXT, v_balance.available_credits, v_balance.reserved_credits;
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
    p_idempotency_key, coalesce(p_metadata, '{}'::jsonb)
  );

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_new_avail, v_balance.reserved_credits;
END;
$$;

-- 6. Reconcile Abandoned Reservations (Only when lease_expires_at < now())
CREATE OR REPLACE FUNCTION public.reconcile_abandoned_ai_reservations(
  p_limit INT DEFAULT 50
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_rec RECORD;
  v_count INT := 0;
BEGIN
  FOR v_rec IN
    SELECT execution_id
    FROM public.ai_credit_reservations
    WHERE status = 'active'
      AND lease_expires_at < now()
    ORDER BY lease_expires_at ASC
    LIMIT greatest(1, least(p_limit, 200))
  LOOP
    PERFORM public.release_ai_credit_reservation(
      v_rec.execution_id,
      'reconcile:' || v_rec.execution_id::text,
      'abandoned_lease_expired',
      jsonb_build_object('reconciled_at', now())
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_ai_credits(UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, INT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_credits(UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, INT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.heartbeat_ai_credit_reservation(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.heartbeat_ai_credit_reservation(UUID, INT) TO service_role;

REVOKE ALL ON FUNCTION public.settle_ai_credit_reservation(UUID, BIGINT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_ai_credit_reservation(UUID, BIGINT, TEXT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.grant_or_adjust_ai_credits(UUID, UUID, TEXT, BIGINT, TEXT, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_or_adjust_ai_credits(UUID, UUID, TEXT, BIGINT, TEXT, UUID, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.reconcile_abandoned_ai_reservations(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_abandoned_ai_reservations(INT) TO service_role;
