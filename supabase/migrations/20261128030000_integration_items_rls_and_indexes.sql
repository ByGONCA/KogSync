-- ============================================================================
-- KogSync Integrations: RLS Multi-Owner Isolation, Covering Indexes & Sync Lock
-- ============================================================================

-- 1. Covering composite FK index + unfiltered workspace occurred_at index
CREATE INDEX IF NOT EXISTS idx_workspace_integration_items_integration_ws
  ON public.workspace_integration_items (integration_id, workspace_id);

CREATE INDEX IF NOT EXISTS idx_workspace_integration_items_ws_occurred
  ON public.workspace_integration_items (workspace_id, occurred_at DESC NULLS LAST);

-- 2. Prevent multi-owner takeover/deletion of another owner's owner_only items
DROP POLICY IF EXISTS workspace_integration_items_update_owner
  ON public.workspace_integration_items;

CREATE POLICY workspace_integration_items_update_owner
  ON public.workspace_integration_items
  FOR UPDATE
  TO authenticated
  USING (
    public.is_workspace_owner(workspace_id)
    AND (visibility = 'workspace' OR owner_user_id = (select auth.uid()))
  )
  WITH CHECK (
    public.is_workspace_owner(workspace_id)
    AND owner_user_id = (select auth.uid())
  );

DROP POLICY IF EXISTS workspace_integration_items_delete_owner
  ON public.workspace_integration_items;

CREATE POLICY workspace_integration_items_delete_owner
  ON public.workspace_integration_items
  FOR DELETE
  TO authenticated
  USING (
    public.is_workspace_owner(workspace_id)
    AND (visibility = 'workspace' OR owner_user_id = (select auth.uid()))
  );

-- 3. Atomic sync lock RPC to eliminate TOCTOU race conditions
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
  IF NOT public.is_workspace_owner(p_workspace_id) THEN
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

REVOKE ALL ON FUNCTION public.acquire_integration_sync_lock(UUID, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acquire_integration_sync_lock(UUID, TEXT, INT) TO authenticated, service_role;
