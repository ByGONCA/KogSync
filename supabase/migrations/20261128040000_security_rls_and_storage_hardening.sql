-- ============================================================================
-- KogSync Security, RLS & Low-Cost Storage Hardening
-- 1. Allow service_role (and workspace owners) on integration lock RPCs.
-- 2. Restrict workspace_ai_credentials SELECT to workspace owners only.
-- 3. Revoke authenticated SELECT on ai_credit_reservations (internal state).
-- 4. Validate p_idempotency_key bounds in release_ai_credit_reservation.
-- 5. Prevent created_by spoofing on member-writable tables.
-- 6. Drop 4 redundant indexes and bound unconstrained TEXT columns.
-- 7. Add service_role cleanup RPC for expired oauth_states & old AI logs.
-- ============================================================================

-- 1. Integration lock RPCs: allow service_role OR workspace owner
CREATE OR REPLACE FUNCTION public.acquire_integration_refresh_lock(
  p_workspace_id UUID,
  p_provider_id TEXT,
  p_lock_owner TEXT,
  p_ttl_seconds INT DEFAULT 30
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_updated INT;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_workspace_owner(p_workspace_id) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.workspace_integrations
  SET
    refresh_lock_until = now() + make_interval(secs => greatest(5, least(p_ttl_seconds, 120))),
    refresh_lock_owner = left(p_lock_owner, 128)
  WHERE workspace_id = p_workspace_id
    AND provider_id = p_provider_id
    AND (
      refresh_lock_until IS NULL
      OR refresh_lock_until < now()
      OR refresh_lock_owner = p_lock_owner
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_integration_refresh_lock(
  p_workspace_id UUID,
  p_provider_id TEXT,
  p_lock_owner TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_workspace_owner(p_workspace_id) THEN
    RETURN;
  END IF;

  UPDATE public.workspace_integrations
  SET
    refresh_lock_until = NULL,
    refresh_lock_owner = NULL
  WHERE workspace_id = p_workspace_id
    AND provider_id = p_provider_id
    AND refresh_lock_owner = p_lock_owner;
END;
$$;

CREATE OR REPLACE FUNCTION public.acquire_integration_sync_lock(
  p_workspace_id UUID,
  p_provider_id TEXT,
  p_stale_seconds INT DEFAULT 90
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_updated INT;
  v_stale INTERVAL := make_interval(secs => greatest(15, least(p_stale_seconds, 600)));
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_workspace_owner(p_workspace_id) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.workspace_integrations
  SET
    sync_status = 'syncing',
    last_sync_error = NULL,
    updated_at = now()
  WHERE workspace_id = p_workspace_id
    AND provider_id = p_provider_id
    AND (
      sync_status IS DISTINCT FROM 'syncing'
      OR updated_at < now() - v_stale
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- 2. Restrict workspace_ai_credentials SELECT to workspace owners only
DROP POLICY IF EXISTS "Workspace members can view AI credential metadata" ON public.workspace_ai_credentials;
DROP POLICY IF EXISTS "Workspace owners can view AI credentials" ON public.workspace_ai_credentials;
CREATE POLICY "Workspace owners can view AI credentials"
    ON public.workspace_ai_credentials
    FOR SELECT
    USING (public.is_workspace_owner(workspace_id));

-- 3. Revoke authenticated SELECT on ai_credit_reservations
DROP POLICY IF EXISTS "Workspace members can view credit reservations" ON public.ai_credit_reservations;
REVOKE SELECT ON TABLE public.ai_credit_reservations FROM authenticated;

-- 4. Validate p_idempotency_key in release_ai_credit_reservation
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
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'invalid_idempotency_key';
  END IF;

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
    IF v_res.lease_expires_at >= (now() - interval '30 seconds') THEN
      RETURN QUERY SELECT FALSE, 0::BIGINT, v_balance.available_credits, v_balance.reserved_credits;
      RETURN;
    END IF;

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

REVOKE ALL ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_ai_credit_reservation(UUID, TEXT, TEXT, JSONB, BOOLEAN) TO service_role;

-- 5. Prevent created_by spoofing on member-writable tables
DROP POLICY IF EXISTS "Workspace members can insert dashboard widgets" ON public.dashboard_widgets;
CREATE POLICY "Workspace members can insert dashboard widgets"
  ON public.dashboard_widgets
  FOR INSERT
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (created_by IS NULL OR created_by = (select auth.uid()))
  );

DROP POLICY IF EXISTS "Workspace members can create ai threads" ON public.ai_threads;
CREATE POLICY "Workspace members can create ai threads"
  ON public.ai_threads
  FOR INSERT
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (created_by IS NULL OR created_by = (select auth.uid()))
  );

DROP POLICY IF EXISTS "Workspace members can create knowledge folders" ON public.knowledge_folders;
CREATE POLICY "Workspace members can create knowledge folders"
  ON public.knowledge_folders
  FOR INSERT
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (created_by IS NULL OR created_by = (select auth.uid()))
  );

DROP POLICY IF EXISTS "Workspace members can create knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can create knowledge pages"
  ON public.knowledge_pages
  FOR INSERT
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (created_by IS NULL OR created_by = (select auth.uid()))
  );

-- 6. Drop 4 redundant indexes
DROP INDEX IF EXISTS public.idx_workspace_memberships_workspace_id;
DROP INDEX IF EXISTS public.idx_workspace_ai_credentials_workspace_id;
DROP INDEX IF EXISTS public.idx_workspace_integrations_workspace_id;
DROP INDEX IF EXISTS public.idx_workspace_integration_items_integration_id;

-- Add CHECK bounds on unconstrained TEXT columns
DO $$
BEGIN
  ALTER TABLE public.dashboard_widgets ADD CONSTRAINT chk_dashboard_widgets_title_len CHECK (char_length(title) <= 256);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.dashboard_widgets ADD CONSTRAINT chk_dashboard_widgets_subtitle_len CHECK (subtitle IS NULL OR char_length(subtitle) <= 512);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.ai_threads ADD CONSTRAINT chk_ai_threads_title_len CHECK (char_length(title) <= 256);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.ai_messages ADD CONSTRAINT chk_ai_messages_scope_label_len CHECK (scope_label IS NULL OR char_length(scope_label) <= 256);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.workspace_integrations ADD CONSTRAINT chk_workspace_integrations_lock_owner_len CHECK (refresh_lock_owner IS NULL OR char_length(refresh_lock_owner) <= 128);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.ai_credit_reservations ADD CONSTRAINT chk_ai_credit_reservations_provider_model_len CHECK (char_length(provider_id) <= 64 AND char_length(model_id) <= 128);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.ai_usage_executions ADD CONSTRAINT chk_ai_usage_executions_provider_model_err_len CHECK (char_length(provider_id) <= 64 AND char_length(model_id) <= 128 AND (error_code IS NULL OR char_length(error_code) <= 128));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 7. Retention / cleanup helper for expired oauth_states & old settled AI records
CREATE OR REPLACE FUNCTION public.cleanup_expired_oauth_and_ai_records(
  p_retention_days INT DEFAULT 90
)
RETURNS TABLE (
  deleted_oauth_states INT,
  deleted_ai_reservations INT,
  deleted_ai_executions INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_days INT := greatest(30, least(coalesce(p_retention_days, 90), 3650));
  v_oauth INT := 0;
  v_res INT := 0;
  v_exec INT := 0;
BEGIN
  DELETE FROM public.oauth_states
  WHERE expires_at < now() - interval '1 hour';
  GET DIAGNOSTICS v_oauth = ROW_COUNT;

  DELETE FROM public.ai_credit_reservations
  WHERE status IN ('settled', 'released')
    AND settled_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_res = ROW_COUNT;

  DELETE FROM public.ai_usage_executions
  WHERE status IN ('completed', 'failed')
    AND created_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_exec = ROW_COUNT;

  RETURN QUERY SELECT v_oauth, v_res, v_exec;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_oauth_and_ai_records(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_oauth_and_ai_records(INT) TO service_role;
