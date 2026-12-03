-- ============================================================================
-- KogSync Stage 1: Native Tasks Primitive & AI Privacy Indexable Flags
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assignee_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'blocked', 'done', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  due_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('owner_only', 'workspace')),
  ai_indexable BOOLEAN NOT NULL DEFAULT true,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'whiteboard', 'page', 'email', 'meeting')),
  source_id TEXT CHECK (source_id IS NULL OR char_length(source_id) <= 128),
  tags TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tasks_ws_status_due
  ON public.tasks (workspace_id, status, due_at);

CREATE INDEX IF NOT EXISTS idx_tasks_ws_updated
  ON public.tasks (workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_created_by
  ON public.tasks (created_by);

CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id
  ON public.tasks (assignee_id)
  WHERE assignee_id IS NOT NULL;

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tasks FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tasks TO authenticated;
GRANT ALL ON TABLE public.tasks TO service_role;

CREATE POLICY tasks_select_scoped
  ON public.tasks
  FOR SELECT
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR created_by = (select auth.uid())
      OR assignee_id = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );

CREATE POLICY tasks_insert_member
  ON public.tasks
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
    AND (
      assignee_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.workspace_memberships wm
        WHERE wm.workspace_id = tasks.workspace_id
          AND wm.user_id = tasks.assignee_id
      )
    )
  );

CREATE POLICY tasks_update_scoped
  ON public.tasks
  FOR UPDATE
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR assignee_id = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR assignee_id = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
    AND (
      assignee_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.workspace_memberships wm
        WHERE wm.workspace_id = tasks.workspace_id
          AND wm.user_id = tasks.assignee_id
      )
    )
  );

CREATE POLICY tasks_delete_scoped
  ON public.tasks
  FOR DELETE
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );

CREATE OR REPLACE FUNCTION public.tasks_enforce_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'tasks.workspace_id is immutable';
  END IF;
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'tasks.created_by is immutable';
  END IF;

  -- Non-owner assignees cannot escalate visibility, AI indexing, or reassign ownership
  IF (select auth.uid()) IS NOT NULL
     AND OLD.created_by <> (select auth.uid())
     AND NOT public.is_workspace_owner(OLD.workspace_id) THEN
    IF NEW.visibility IS DISTINCT FROM OLD.visibility
       OR NEW.ai_indexable IS DISTINCT FROM OLD.ai_indexable
       OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id THEN
      RAISE EXCEPTION 'Only task creator or workspace owner may change visibility, ai_indexable, or assignee_id';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tasks_enforce_immutability ON public.tasks;
CREATE TRIGGER trg_tasks_enforce_immutability
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.tasks_enforce_immutability();

-- AI Privacy Invariant: allow excluding individual records from AI context
ALTER TABLE public.knowledge_pages
  ADD COLUMN IF NOT EXISTS ai_indexable BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.workspace_whiteboards
  ADD COLUMN IF NOT EXISTS ai_indexable BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.workspace_calendar_items
  ADD COLUMN IF NOT EXISTS ai_indexable BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.workspace_integration_items
  ADD COLUMN IF NOT EXISTS ai_indexable BOOLEAN NOT NULL DEFAULT true;
