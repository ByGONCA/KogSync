-- ============================================================================
-- Distributed OAuth Token Refresh Lock (Multi-Instance Serverless Safe)
-- ============================================================================

ALTER TABLE public.workspace_integrations
  ADD COLUMN IF NOT EXISTS refresh_lock_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refresh_lock_owner TEXT;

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
  IF NOT public.is_workspace_owner(p_workspace_id) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.workspace_integrations
  SET
    refresh_lock_until = now() + make_interval(secs => greatest(5, least(p_ttl_seconds, 120))),
    refresh_lock_owner = p_lock_owner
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
  IF NOT public.is_workspace_owner(p_workspace_id) THEN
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

REVOKE ALL ON FUNCTION public.acquire_integration_refresh_lock(UUID, TEXT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acquire_integration_refresh_lock(UUID, TEXT, TEXT, INT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.release_integration_refresh_lock(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_integration_refresh_lock(UUID, TEXT, TEXT) TO authenticated, service_role;
