-- ============================================================================
-- KogSync AI Credits Reconciliation & Active-Execution Hardening
-- 1. Prevents releasing active/non-abandoned reservations during an in-flight
--    provider call (30s lease grace buffer + active execution guard).
-- 2. Auto-settles executions marked `settlement_pending = true` instead of
--    releasing them for free if settlement failed after provider output.
-- ============================================================================

DROP FUNCTION IF EXISTS public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB, BOOLEAN);
CREATE OR REPLACE FUNCTION public.release_ai_credit_reservation(
  p_execution_id UUID,
  p_idempotency_key TEXT,
  p_reason TEXT DEFAULT 'execution_failed',
  p_metadata JSONB DEFAULT '{}'::jsonb,
  p_require_expired BOOLEAN DEFAULT FALSE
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
  v_exec public.ai_usage_executions%ROWTYPE;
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

  IF v_res.status = 'released' THEN
    RETURN QUERY SELECT TRUE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  ELSIF v_res.status <> 'active' THEN
    RETURN QUERY SELECT FALSE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
    RETURN;
  END IF;

  IF coalesce(p_require_expired, FALSE) THEN
    -- Enforce 30-second grace buffer beyond lease_expires_at
    IF v_res.lease_expires_at >= (now() - interval '30 seconds') THEN
      RETURN QUERY SELECT FALSE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
      RETURN;
    END IF;

    -- Never release if an execution is marked settlement_pending or still recently active
    SELECT * INTO v_exec
    FROM public.ai_usage_executions
    WHERE id = p_execution_id;

    IF FOUND THEN
      IF coalesce((v_exec.metadata->>'settlement_pending')::boolean, FALSE) THEN
        RETURN QUERY SELECT FALSE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
        RETURN;
      END IF;
      IF v_exec.status IN ('pending', 'streaming') AND v_exec.created_at > (now() - interval '5 minutes') THEN
        RETURN QUERY SELECT FALSE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
        RETURN;
      END IF;
    END IF;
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
    v_res.workspace_id,
    v_res.user_id,
    p_execution_id,
    'release',
    v_res.reserved_microcredits,
    -v_res.reserved_microcredits,
    v_new_avail,
    v_new_res,
    'release:' || p_idempotency_key,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('reason', p_reason)
  );

  RETURN QUERY SELECT TRUE, v_res.reserved_microcredits, v_new_avail, v_new_res;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_abandoned_ai_reservations(p_limit INT DEFAULT 50)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_rec RECORD;
  v_rel RECORD;
  v_fin RECORD;
  v_pending_charge BIGINT;
  v_count INT := 0;
BEGIN
  FOR v_rec IN
    SELECT
      r.execution_id,
      e.status AS exec_status,
      e.created_at AS exec_created_at,
      e.metadata AS exec_metadata
    FROM public.ai_credit_reservations r
    LEFT JOIN public.ai_usage_executions e
      ON e.id = r.execution_id
    WHERE r.status = 'active'
      AND r.lease_expires_at < (now() - interval '30 seconds')
      AND coalesce(
        e.status IN ('pending', 'streaming')
        AND e.created_at > (now() - interval '5 minutes'),
        FALSE
      ) = FALSE
    ORDER BY r.workspace_id, r.lease_expires_at ASC
    LIMIT greatest(1, least(coalesce(p_limit, 50), 50))
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    IF coalesce((v_rec.exec_metadata->>'settlement_pending')::boolean, FALSE)
       AND (v_rec.exec_metadata->>'pending_charge_microcredits') ~ '^[0-9]+$' THEN
      v_pending_charge := (v_rec.exec_metadata->>'pending_charge_microcredits')::BIGINT;

      SELECT * INTO v_fin
      FROM public.settle_ai_credit_reservation(
        v_rec.execution_id,
        v_pending_charge,
        'reconcile-settle:' || v_rec.execution_id::text,
        jsonb_build_object('reconciled_settlement', true, 'reconciled_at', now())
      );

      IF v_fin.ok THEN
        UPDATE public.ai_usage_executions
        SET
          final_credit_charge_microcredits = v_fin.charged_microcredits,
          error_code = CASE WHEN error_code = 'settlement_pending' THEN NULL ELSE error_code END,
          metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
            'settlement_pending', false,
            'reconciled_settlement_at', now()
          )
        WHERE id = v_rec.execution_id;

        v_count := v_count + 1;
      END IF;
    ELSE
      SELECT * INTO v_rel
      FROM public.release_ai_credit_reservation(
        v_rec.execution_id,
        'reconcile:' || v_rec.execution_id::text,
        'abandoned_lease_expired',
        jsonb_build_object('reconciled_at', now()),
        TRUE
      );

      IF v_rel.ok AND v_rel.released_microcredits > 0 THEN
        v_count := v_count + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.reconcile_abandoned_ai_reservations(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_abandoned_ai_reservations(INT) TO service_role;
