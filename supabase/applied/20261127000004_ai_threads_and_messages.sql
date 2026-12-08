-- KogAI Persistent Threads & Messages
-- Strictly workspace-scoped with Row Level Security (RLS)

CREATE TABLE IF NOT EXISTS public.ai_threads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    title TEXT NOT NULL,
    agent_id TEXT NOT NULL DEFAULT 'core' CHECK (agent_id IN ('core', 'researcher', 'summarizer', 'architect')),
    use_everything BOOLEAN NOT NULL DEFAULT true,
    selected_context_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_threads_workspace_updated
    ON public.ai_threads(workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id UUID NOT NULL REFERENCES public.ai_threads(id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    scope_label TEXT NOT NULL DEFAULT 'Everything (All SaaS)',
    agent_id TEXT NOT NULL DEFAULT 'core' CHECK (agent_id IN ('core', 'researcher', 'summarizer', 'architect')),
    sources JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_thread_created
    ON public.ai_messages(thread_id, created_at ASC);

ALTER TABLE public.ai_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.ai_threads TO authenticated, service_role;
GRANT ALL ON TABLE public.ai_messages TO authenticated, service_role;

DROP POLICY IF EXISTS "Workspace members can view ai threads" ON public.ai_threads;
CREATE POLICY "Workspace members can view ai threads"
    ON public.ai_threads
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can insert ai threads" ON public.ai_threads;
CREATE POLICY "Workspace members can insert ai threads"
    ON public.ai_threads
    FOR INSERT
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can update ai threads" ON public.ai_threads;
CREATE POLICY "Workspace members can update ai threads"
    ON public.ai_threads
    FOR UPDATE
    USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can delete ai threads" ON public.ai_threads;
CREATE POLICY "Workspace members can delete ai threads"
    ON public.ai_threads
    FOR DELETE
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can view ai messages" ON public.ai_messages;
CREATE POLICY "Workspace members can view ai messages"
    ON public.ai_messages
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can insert ai messages" ON public.ai_messages;
CREATE POLICY "Workspace members can insert ai messages"
    ON public.ai_messages
    FOR INSERT
    WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace members can delete ai messages" ON public.ai_messages;
CREATE POLICY "Workspace members can delete ai messages"
    ON public.ai_messages
    FOR DELETE
    USING (public.is_workspace_member(workspace_id));
