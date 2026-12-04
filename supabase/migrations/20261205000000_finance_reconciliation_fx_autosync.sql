-- ============================================================================
-- KogSync Phase 2: Cross-Provider Reconciliation, FX Cache & Auto-Sync
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. Cross-provider reconciliation links (prevents double-counting overlapping records)
CREATE TABLE IF NOT EXISTS public.workspace_finance_reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  primary_item_id UUID NOT NULL REFERENCES public.workspace_integration_items(id) ON DELETE CASCADE,
  linked_item_id UUID NOT NULL REFERENCES public.workspace_integration_items(id) ON DELETE CASCADE,
  match_reason TEXT NOT NULL DEFAULT 'amount_date_match' CHECK (char_length(match_reason) <= 120),
  confidence NUMERIC(3,2) NOT NULL DEFAULT 1.00 CHECK (confidence >= 0 AND confidence <= 1),
  status TEXT NOT NULL DEFAULT 'linked' CHECK (status IN ('linked', 'ignored')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (primary_item_id <> linked_item_id),
  UNIQUE (workspace_id, primary_item_id, linked_item_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_finance_recon_ws
  ON public.workspace_finance_reconciliations (workspace_id, status);

CREATE INDEX IF NOT EXISTS idx_ws_finance_recon_linked
  ON public.workspace_finance_reconciliations (linked_item_id);

CREATE INDEX IF NOT EXISTS idx_ws_finance_recon_primary
  ON public.workspace_finance_reconciliations (primary_item_id);

ALTER TABLE public.workspace_finance_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_finance_reconciliations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_finance_reconciliations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_finance_reconciliations TO authenticated;
GRANT ALL ON TABLE public.workspace_finance_reconciliations TO service_role;

CREATE POLICY ws_finance_recon_select_member
  ON public.workspace_finance_reconciliations FOR SELECT TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND public.can_access_workspace_target(workspace_id, 'module', 'invoices')
  );

CREATE POLICY ws_finance_recon_manage_perm
  ON public.workspace_finance_reconciliations FOR ALL TO authenticated
  USING (
    public.is_workspace_owner(workspace_id)
    OR public.has_workspace_permission(workspace_id, 'finance:sync')
    OR public.has_workspace_permission(workspace_id, 'manage:widgets')
  )
  WITH CHECK (
    (
      public.is_workspace_owner(workspace_id)
      OR public.has_workspace_permission(workspace_id, 'finance:sync')
      OR public.has_workspace_permission(workspace_id, 'manage:widgets')
    )
    AND EXISTS (
      SELECT 1 FROM public.workspace_integration_items i
      WHERE i.id = primary_item_id AND i.workspace_id = workspace_finance_reconciliations.workspace_id
    )
    AND EXISTS (
      SELECT 1 FROM public.workspace_integration_items i
      WHERE i.id = linked_item_id AND i.workspace_id = workspace_finance_reconciliations.workspace_id
    )
  );

-- 2. Extend workspace_finance_settings for FX conversion & auto-sync cadence
ALTER TABLE public.workspace_finance_settings
  ADD COLUMN IF NOT EXISTS fx_mode TEXT NOT NULL DEFAULT 'auto'
    CHECK (fx_mode IN ('auto', 'manual', 'off')),
  ADD COLUMN IF NOT EXISTS manual_fx_rates JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(manual_fx_rates) = 'object' AND octet_length(manual_fx_rates::text) <= 4096),
  ADD COLUMN IF NOT EXISTS auto_sync_interval_minutes INT NOT NULL DEFAULT 60
    CHECK (auto_sync_interval_minutes IN (0, 15, 60, 360, 1440));

-- 3. Extend workspace_integrations for scheduled auto-sync tracking
ALTER TABLE public.workspace_integrations
  ADD COLUMN IF NOT EXISTS auto_sync_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS next_sync_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_workspace_integrations_autosync_due
  ON public.workspace_integrations (status, auto_sync_enabled, next_sync_at)
  WHERE status = 'connected' AND auto_sync_enabled = true;

-- 4. Shared FX rate cache (read-only to authenticated, written by server/service_role)
CREATE TABLE IF NOT EXISTS public.fx_rate_cache (
  base_currency TEXT NOT NULL CHECK (base_currency ~ '^[A-Z]{3}$'),
  quote_currency TEXT NOT NULL CHECK (quote_currency ~ '^[A-Z]{3}$'),
  rate NUMERIC(16,8) NOT NULL CHECK (rate > 0),
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (base_currency, quote_currency)
);

ALTER TABLE public.fx_rate_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fx_rate_cache FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.fx_rate_cache FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.fx_rate_cache TO authenticated;
GRANT ALL ON TABLE public.fx_rate_cache TO service_role;

CREATE POLICY fx_rate_cache_select_authenticated
  ON public.fx_rate_cache FOR SELECT TO authenticated
  USING (true);

-- 5. Allow service_role (cron/webhooks) to acquire integration sync lock alongside workspace owners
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
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
     AND NOT public.is_workspace_owner(p_workspace_id)
     AND NOT public.has_workspace_permission(p_workspace_id, 'finance:sync') THEN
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
