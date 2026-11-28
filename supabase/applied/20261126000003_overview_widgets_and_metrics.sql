-- Overview Customizable Widgets & Workspace Metric Snapshots
-- Strictly workspace-scoped with Row Level Security (RLS)

-- 1. Dashboard Widgets table
CREATE TABLE IF NOT EXISTS public.dashboard_widgets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    title TEXT NOT NULL,
    subtitle TEXT,
    widget_type TEXT NOT NULL CHECK (
        widget_type IN (
            'kpi',
            'area',
            'bar',
            'stacked_bar',
            'donut',
            'radar',
            'heatmap',
            'funnel',
            'gauge',
            'scatter',
            'treemap',
            'table'
        )
    ),
    data_source TEXT NOT NULL DEFAULT 'live_workspace' CHECK (data_source IN ('live_workspace', 'custom')),
    span INTEGER NOT NULL DEFAULT 1 CHECK (span BETWEEN 1 AND 4),
    position INTEGER NOT NULL DEFAULT 0,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dashboard_widgets_workspace_pos
    ON public.dashboard_widgets(workspace_id, position, created_at);

-- 2. Workspace Metric Snapshots table
CREATE TABLE IF NOT EXISTS public.workspace_metric_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    metric_key TEXT NOT NULL,
    period_label TEXT NOT NULL,
    period_order INTEGER NOT NULL DEFAULT 0,
    value NUMERIC NOT NULL DEFAULT 0,
    secondary_value NUMERIC,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, metric_key, period_label)
);

CREATE INDEX IF NOT EXISTS idx_workspace_metric_snapshots_lookup
    ON public.workspace_metric_snapshots(workspace_id, metric_key, period_order);

-- 3. Enable RLS on both tables (Mandatory)
ALTER TABLE public.dashboard_widgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_metric_snapshots ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.dashboard_widgets TO authenticated, service_role;
GRANT ALL ON TABLE public.workspace_metric_snapshots TO authenticated, service_role;

-- 4. RLS Policies for dashboard_widgets
DROP POLICY IF EXISTS "Workspace members can view dashboard widgets" ON public.dashboard_widgets;
CREATE POLICY "Workspace members can view dashboard widgets"
    ON public.dashboard_widgets
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can insert dashboard widgets" ON public.dashboard_widgets;
CREATE POLICY "Workspace members can insert dashboard widgets"
    ON public.dashboard_widgets
    FOR INSERT
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can update dashboard widgets" ON public.dashboard_widgets;
CREATE POLICY "Workspace members can update dashboard widgets"
    ON public.dashboard_widgets
    FOR UPDATE
    USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can delete dashboard widgets" ON public.dashboard_widgets;
CREATE POLICY "Workspace members can delete dashboard widgets"
    ON public.dashboard_widgets
    FOR DELETE
    USING (public.is_workspace_member(workspace_id));

-- 5. RLS Policies for workspace_metric_snapshots
DROP POLICY IF EXISTS "Workspace members can view metric snapshots" ON public.workspace_metric_snapshots;
CREATE POLICY "Workspace members can view metric snapshots"
    ON public.workspace_metric_snapshots
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can insert metric snapshots" ON public.workspace_metric_snapshots;
CREATE POLICY "Workspace members can insert metric snapshots"
    ON public.workspace_metric_snapshots
    FOR INSERT
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can update metric snapshots" ON public.workspace_metric_snapshots;
CREATE POLICY "Workspace members can update metric snapshots"
    ON public.workspace_metric_snapshots
    FOR UPDATE
    USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

-- 6. Secure RPC for real-time workspace overview stats
CREATE OR REPLACE FUNCTION public.get_workspace_overview_stats(target_workspace_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
STABLE
AS $$
DECLARE
    v_member_count INTEGER;
    v_owner_count INTEGER;
    v_widget_count INTEGER;
    v_snapshot_count INTEGER;
    v_created_at TIMESTAMPTZ;
BEGIN
    IF NOT public.is_workspace_member(target_workspace_id) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT count(*), count(*) FILTER (WHERE role = 'owner')
    INTO v_member_count, v_owner_count
    FROM public.workspace_memberships
    WHERE workspace_id = target_workspace_id;

    SELECT count(*) INTO v_widget_count
    FROM public.dashboard_widgets
    WHERE workspace_id = target_workspace_id;

    SELECT count(*) INTO v_snapshot_count
    FROM public.workspace_metric_snapshots
    WHERE workspace_id = target_workspace_id;

    SELECT created_at INTO v_created_at
    FROM public.workspaces
    WHERE id = target_workspace_id;

    RETURN jsonb_build_object(
        'member_count', COALESCE(v_member_count, 0),
        'owner_count', COALESCE(v_owner_count, 0),
        'widget_count', COALESCE(v_widget_count, 0),
        'snapshot_count', COALESCE(v_snapshot_count, 0),
        'workspace_created_at', v_created_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_overview_stats(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_workspace_overview_stats(UUID) TO authenticated, service_role;
