-- ============================================================================
-- KogSync Stage 3: Pages Upgrade
-- 1. Granular visibility & verification/staleness on knowledge_pages
-- 2. Structured Databases (knowledge_databases + knowledge_database_rows)
-- 3. Decision Logs & Approval Workflows (page_approvals)
-- 4. Expiring Guest Share Links (resource_share_links + get_shared_page_by_token)
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. Extend knowledge_pages with visibility & verification metadata
ALTER TABLE public.knowledge_pages
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'workspace'
    CHECK (visibility IN ('owner_only', 'workspace')),
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_knowledge_pages_ws_verified_until
  ON public.knowledge_pages (workspace_id, verified_until);

CREATE INDEX IF NOT EXISTS idx_knowledge_pages_created_by
  ON public.knowledge_pages (created_by);

REVOKE ALL ON TABLE public.knowledge_pages FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.knowledge_pages TO authenticated;
GRANT ALL ON TABLE public.knowledge_pages TO service_role;

DROP POLICY IF EXISTS "Workspace members can view knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can view knowledge pages"
  ON public.knowledge_pages
  FOR SELECT
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );

DROP POLICY IF EXISTS "Workspace members can insert knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can insert knowledge pages"
  ON public.knowledge_pages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
  );

DROP POLICY IF EXISTS "Workspace members can update knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can update knowledge pages"
  ON public.knowledge_pages
  FOR UPDATE
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );

DROP POLICY IF EXISTS "Workspace members can delete knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can delete knowledge pages"
  ON public.knowledge_pages
  FOR DELETE
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );

CREATE OR REPLACE FUNCTION public.knowledge_pages_enforce_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'knowledge_pages.workspace_id is immutable';
  END IF;
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'knowledge_pages.created_by is immutable';
  END IF;
  IF (select auth.uid()) IS NOT NULL
     AND OLD.created_by <> (select auth.uid())
     AND NOT public.is_workspace_owner(OLD.workspace_id) THEN
    IF NEW.visibility IS DISTINCT FROM OLD.visibility
       OR NEW.ai_indexable IS DISTINCT FROM OLD.ai_indexable THEN
      RAISE EXCEPTION 'Only page creator or workspace owner may change visibility or ai_indexable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_knowledge_pages_enforce_immutability ON public.knowledge_pages;
CREATE TRIGGER trg_knowledge_pages_enforce_immutability
  BEFORE UPDATE ON public.knowledge_pages
  FOR EACH ROW
  EXECUTE FUNCTION public.knowledge_pages_enforce_immutability();

-- 2. Structured Databases
CREATE TABLE IF NOT EXISTS public.knowledge_databases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  page_id UUID REFERENCES public.knowledge_pages(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  columns JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(columns) <= 32768),
  default_view TEXT NOT NULL DEFAULT 'table' CHECK (default_view IN ('table', 'board', 'calendar')),
  ai_indexable BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_databases_ws_updated
  ON public.knowledge_databases (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_databases_page_id
  ON public.knowledge_databases (page_id) WHERE page_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_knowledge_databases_created_by
  ON public.knowledge_databases (created_by);

ALTER TABLE public.knowledge_databases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_databases FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.knowledge_databases FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.knowledge_databases TO authenticated;
GRANT ALL ON TABLE public.knowledge_databases TO service_role;

CREATE POLICY knowledge_databases_select_member
  ON public.knowledge_databases FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY knowledge_databases_insert_member
  ON public.knowledge_databases FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
    AND (
      page_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.knowledge_pages kp
        WHERE kp.id = knowledge_databases.page_id
          AND kp.workspace_id = knowledge_databases.workspace_id
      )
    )
  );

CREATE POLICY knowledge_databases_update_member
  ON public.knowledge_databases FOR UPDATE TO authenticated
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY knowledge_databases_delete_scoped
  ON public.knowledge_databases FOR DELETE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (created_by = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  );

CREATE TABLE IF NOT EXISTS public.knowledge_database_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  database_id UUID NOT NULL REFERENCES public.knowledge_databases(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  cells JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(cells) <= 32768),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_database_rows_db_pos
  ON public.knowledge_database_rows (database_id, position, created_at);
CREATE INDEX IF NOT EXISTS idx_knowledge_database_rows_ws
  ON public.knowledge_database_rows (workspace_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_database_rows_created_by
  ON public.knowledge_database_rows (created_by);

ALTER TABLE public.knowledge_database_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_database_rows FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.knowledge_database_rows FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.knowledge_database_rows TO authenticated;
GRANT ALL ON TABLE public.knowledge_database_rows TO service_role;

CREATE POLICY knowledge_database_rows_select_member
  ON public.knowledge_database_rows FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY knowledge_database_rows_insert_member
  ON public.knowledge_database_rows FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.knowledge_databases kd
      WHERE kd.id = knowledge_database_rows.database_id
        AND kd.workspace_id = knowledge_database_rows.workspace_id
    )
  );

CREATE POLICY knowledge_database_rows_update_member
  ON public.knowledge_database_rows FOR UPDATE TO authenticated
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY knowledge_database_rows_delete_member
  ON public.knowledge_database_rows FOR DELETE TO authenticated
  USING (public.is_workspace_member(workspace_id));

-- 3. Decision Logs & Approval Workflows
CREATE TABLE IF NOT EXISTS public.page_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  page_id UUID NOT NULL REFERENCES public.knowledge_pages(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'changes_requested', 'rejected')),
  decision_note TEXT NOT NULL DEFAULT '' CHECK (char_length(decision_note) <= 2000),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_page_approvals_page_created
  ON public.page_approvals (page_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_approvals_ws_status
  ON public.page_approvals (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_page_approvals_reviewer
  ON public.page_approvals (reviewer_id) WHERE reviewer_id IS NOT NULL;

ALTER TABLE public.page_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_approvals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.page_approvals FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.page_approvals TO authenticated;
GRANT ALL ON TABLE public.page_approvals TO service_role;

CREATE POLICY page_approvals_select_member
  ON public.page_approvals FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY page_approvals_insert_member
  ON public.page_approvals FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND requested_by = (select auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.knowledge_pages kp
      WHERE kp.id = page_approvals.page_id
        AND kp.workspace_id = page_approvals.workspace_id
    )
    AND (
      reviewer_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.workspace_memberships wm
        WHERE wm.workspace_id = page_approvals.workspace_id
          AND wm.user_id = page_approvals.reviewer_id
      )
    )
  );

CREATE POLICY page_approvals_update_scoped
  ON public.page_approvals FOR UPDATE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      reviewer_id = (select auth.uid())
      OR (reviewer_id IS NULL AND requested_by <> (select auth.uid()))
      OR public.is_workspace_owner(workspace_id)
    )
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (
      reviewer_id = (select auth.uid())
      OR (reviewer_id IS NULL AND requested_by <> (select auth.uid()))
      OR public.is_workspace_owner(workspace_id)
    )
  );

CREATE POLICY page_approvals_delete_scoped
  ON public.page_approvals FOR DELETE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (requested_by = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  );

-- 4. Expiring Guest Share Links
CREATE TABLE IF NOT EXISTS public.resource_share_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('page', 'whiteboard')),
  resource_id UUID NOT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  token_hash TEXT NOT NULL UNIQUE CHECK (char_length(token_hash) BETWEEN 32 AND 128),
  label TEXT NOT NULL DEFAULT '' CHECK (char_length(label) <= 120),
  access_level TEXT NOT NULL DEFAULT 'view' CHECK (access_level IN ('view', 'comment')),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_accessed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_resource_share_links_ws_resource
  ON public.resource_share_links (workspace_id, resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_resource_share_links_expires
  ON public.resource_share_links (expires_at);

ALTER TABLE public.resource_share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_share_links FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.resource_share_links FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.resource_share_links TO authenticated;
GRANT ALL ON TABLE public.resource_share_links TO service_role;

CREATE POLICY resource_share_links_select_member
  ON public.resource_share_links FOR SELECT TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      resource_type <> 'page'
      OR EXISTS (
        SELECT 1 FROM public.knowledge_pages kp
        WHERE kp.id = resource_share_links.resource_id
          AND kp.workspace_id = resource_share_links.workspace_id
          AND (
            kp.visibility = 'workspace'
            OR kp.created_by = (select auth.uid())
            OR public.is_workspace_owner(resource_share_links.workspace_id)
          )
      )
    )
  );

CREATE POLICY resource_share_links_insert_member
  ON public.resource_share_links FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
    AND (
      resource_type <> 'page'
      OR EXISTS (
        SELECT 1 FROM public.knowledge_pages kp
        WHERE kp.id = resource_share_links.resource_id
          AND kp.workspace_id = resource_share_links.workspace_id
          AND (
            kp.visibility = 'workspace'
            OR kp.created_by = (select auth.uid())
            OR public.is_workspace_owner(resource_share_links.workspace_id)
          )
      )
    )
  );

CREATE POLICY resource_share_links_update_scoped
  ON public.resource_share_links FOR UPDATE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (created_by = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (created_by = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  );

CREATE POLICY resource_share_links_delete_scoped
  ON public.resource_share_links FOR DELETE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (created_by = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  );

-- Immutability triggers for Stage 3 tables
CREATE OR REPLACE FUNCTION public.stage3_enforce_ws_creator_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'workspace_id is immutable';
  END IF;
  IF TG_TABLE_NAME = 'page_approvals' THEN
    IF NEW.requested_by IS DISTINCT FROM OLD.requested_by
       OR NEW.page_id IS DISTINCT FROM OLD.page_id THEN
      RAISE EXCEPTION 'page_approvals.requested_by and page_id are immutable';
    END IF;
  ELSE
    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'created_by is immutable';
    END IF;
    IF TG_TABLE_NAME = 'knowledge_database_rows' AND NEW.database_id IS DISTINCT FROM OLD.database_id THEN
      RAISE EXCEPTION 'knowledge_database_rows.database_id is immutable';
    END IF;
    IF TG_TABLE_NAME = 'resource_share_links' AND (
      NEW.resource_id IS DISTINCT FROM OLD.resource_id
      OR NEW.resource_type IS DISTINCT FROM OLD.resource_type
      OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
    ) THEN
      RAISE EXCEPTION 'resource_share_links target and token_hash are immutable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_knowledge_databases_immutability ON public.knowledge_databases;
CREATE TRIGGER trg_knowledge_databases_immutability
  BEFORE UPDATE ON public.knowledge_databases
  FOR EACH ROW EXECUTE FUNCTION public.stage3_enforce_ws_creator_immutability();

DROP TRIGGER IF EXISTS trg_knowledge_database_rows_immutability ON public.knowledge_database_rows;
CREATE TRIGGER trg_knowledge_database_rows_immutability
  BEFORE UPDATE ON public.knowledge_database_rows
  FOR EACH ROW EXECUTE FUNCTION public.stage3_enforce_ws_creator_immutability();

DROP TRIGGER IF EXISTS trg_page_approvals_immutability ON public.page_approvals;
CREATE TRIGGER trg_page_approvals_immutability
  BEFORE UPDATE ON public.page_approvals
  FOR EACH ROW EXECUTE FUNCTION public.stage3_enforce_ws_creator_immutability();

DROP TRIGGER IF EXISTS trg_resource_share_links_immutability ON public.resource_share_links;
CREATE TRIGGER trg_resource_share_links_immutability
  BEFORE UPDATE ON public.resource_share_links
  FOR EACH ROW EXECUTE FUNCTION public.stage3_enforce_ws_creator_immutability();

-- Narrow public guest share resolver (returns ONLY safe read-only page fields)
CREATE OR REPLACE FUNCTION public.get_shared_page_by_token(p_token_hash TEXT)
RETURNS TABLE (
  title TEXT,
  content TEXT,
  updated_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  access_level TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_link RECORD;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RETURN;
  END IF;

  SELECT id, workspace_id, resource_id, expires_at, access_level
  INTO v_link
  FROM public.resource_share_links
  WHERE token_hash = p_token_hash
    AND resource_type = 'page'
    AND revoked_at IS NULL
    AND expires_at > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.resource_share_links
  SET last_accessed_at = now()
  WHERE id = v_link.id;

  RETURN QUERY
  SELECT kp.title, kp.content, kp.updated_at, v_link.expires_at, v_link.access_level
  FROM public.knowledge_pages kp
  WHERE kp.id = v_link.resource_id
    AND kp.workspace_id = v_link.workspace_id
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.get_shared_page_by_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shared_page_by_token(TEXT) TO anon, authenticated, service_role;
