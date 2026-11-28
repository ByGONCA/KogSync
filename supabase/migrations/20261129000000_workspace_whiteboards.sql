-- ============================================================================
-- KogSync Native Whiteboards (Miro + Excalidraw Hybrid Infinite Canvas)
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workspace_whiteboards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  category TEXT NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  starred BOOLEAN NOT NULL DEFAULT false,
  visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('owner_only', 'workspace')),
  board_data JSONB NOT NULL DEFAULT '{"elements":[],"viewport":{"x":0,"y":0,"zoom":1},"gridVisible":true}'::jsonb
    CHECK (pg_column_size(board_data) <= 2097152),
  content_hash TEXT NOT NULL DEFAULT '' CHECK (char_length(content_hash) <= 128),
  element_count INTEGER NOT NULL DEFAULT 0 CHECK (element_count >= 0 AND element_count <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workspace_whiteboards_ws_updated
  ON public.workspace_whiteboards (workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_whiteboards_created_by
  ON public.workspace_whiteboards (created_by);

ALTER TABLE public.workspace_whiteboards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_whiteboards FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workspace_whiteboards FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_whiteboards TO authenticated;
GRANT ALL ON TABLE public.workspace_whiteboards TO service_role;

CREATE POLICY workspace_whiteboards_select_scoped
  ON public.workspace_whiteboards
  FOR SELECT
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR created_by = (select auth.uid())
    )
  );

CREATE POLICY workspace_whiteboards_insert_member
  ON public.workspace_whiteboards
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
  );

CREATE POLICY workspace_whiteboards_update_scoped
  ON public.workspace_whiteboards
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

CREATE POLICY workspace_whiteboards_delete_scoped
  ON public.workspace_whiteboards
  FOR DELETE
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );
