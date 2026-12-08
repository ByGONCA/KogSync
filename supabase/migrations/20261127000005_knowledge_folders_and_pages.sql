-- Knowledge Folders & Pages (Workspace-Scoped with RLS)
CREATE TABLE IF NOT EXISTS public.knowledge_folders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    parent_id UUID REFERENCES public.knowledge_folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    description TEXT CHECK (description IS NULL OR char_length(description) <= 400),
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_folders_workspace_updated
    ON public.knowledge_folders(workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_folders_parent
    ON public.knowledge_folders(parent_id);

CREATE TABLE IF NOT EXISTS public.knowledge_pages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    folder_id UUID REFERENCES public.knowledge_folders(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
    excerpt TEXT NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 600),
    content TEXT NOT NULL DEFAULT '' CHECK (octet_length(content) <= 200000),
    starred BOOLEAN NOT NULL DEFAULT false,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_pages_workspace_updated
    ON public.knowledge_pages(workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_pages_folder
    ON public.knowledge_pages(folder_id);

ALTER TABLE public.knowledge_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_folders FORCE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_pages FORCE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.knowledge_folders TO authenticated, service_role;
GRANT ALL ON TABLE public.knowledge_pages TO authenticated, service_role;

DROP POLICY IF EXISTS "Workspace members can view knowledge folders" ON public.knowledge_folders;
CREATE POLICY "Workspace members can view knowledge folders"
    ON public.knowledge_folders
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can insert knowledge folders" ON public.knowledge_folders;
CREATE POLICY "Workspace members can insert knowledge folders"
    ON public.knowledge_folders
    FOR INSERT
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can update knowledge folders" ON public.knowledge_folders;
CREATE POLICY "Workspace members can update knowledge folders"
    ON public.knowledge_folders
    FOR UPDATE
    USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can delete knowledge folders" ON public.knowledge_folders;
CREATE POLICY "Workspace members can delete knowledge folders"
    ON public.knowledge_folders
    FOR DELETE
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can view knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can view knowledge pages"
    ON public.knowledge_pages
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can insert knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can insert knowledge pages"
    ON public.knowledge_pages
    FOR INSERT
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can update knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can update knowledge pages"
    ON public.knowledge_pages
    FOR UPDATE
    USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can delete knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Workspace members can delete knowledge pages"
    ON public.knowledge_pages
    FOR DELETE
    USING (public.is_workspace_member(workspace_id));
