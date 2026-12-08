-- ============================================================================
-- KogSync Native Calendar Events & Scheduled Tasks
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- Note: External calendar/task integrations are fetched live on-demand via APIs
--       and are NOT duplicated into this table.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workspace_calendar_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  item_type TEXT NOT NULL DEFAULT 'event' CHECK (item_type IN ('event', 'task', 'reminder')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ,
  all_day BOOLEAN NOT NULL DEFAULT false,
  location TEXT CHECK (location IS NULL OR char_length(location) <= 300),
  meeting_url TEXT CHECK (meeting_url IS NULL OR char_length(meeting_url) <= 1024),
  visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('owner_only', 'workspace')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT workspace_calendar_items_end_after_start CHECK (end_at IS NULL OR end_at >= start_at)
);

CREATE INDEX IF NOT EXISTS idx_workspace_calendar_items_ws_start
  ON public.workspace_calendar_items (workspace_id, start_at);

CREATE INDEX IF NOT EXISTS idx_workspace_calendar_items_created_by
  ON public.workspace_calendar_items (created_by);

ALTER TABLE public.workspace_calendar_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_calendar_items FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workspace_calendar_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_calendar_items TO authenticated;
GRANT ALL ON TABLE public.workspace_calendar_items TO service_role;

CREATE POLICY workspace_calendar_items_select_scoped
  ON public.workspace_calendar_items
  FOR SELECT
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR created_by = (select auth.uid())
    )
  );

CREATE POLICY workspace_calendar_items_insert_member
  ON public.workspace_calendar_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
  );

CREATE POLICY workspace_calendar_items_update_scoped
  ON public.workspace_calendar_items
  FOR UPDATE
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );

CREATE POLICY workspace_calendar_items_delete_scoped
  ON public.workspace_calendar_items
  FOR DELETE
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );
