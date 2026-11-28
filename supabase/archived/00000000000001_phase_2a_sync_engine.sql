-- KogSync Milestone 2: Phase 2A — Sync Engine & Knowledge Sources Schema
-- Tables: source_connections, documents, sync_jobs
-- Mandatory: Workspace-scoped Row Level Security (RLS) on all tables

-- -----------------------------------------------------------------------------
-- 1. Source Connections Table (D3, D6)
-- Connects a workspace to an external knowledge source (e.g., Notion, GitHub)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.source_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL CHECK (source_type IN ('notion', 'github')),
    name TEXT NOT NULL,
    auth_type TEXT NOT NULL CHECK (auth_type IN ('api_token', 'oauth2')),
    encrypted_credentials TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'syncing', 'error', 'revoked')),
    error_message TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_source_connections_workspace_id ON public.source_connections(workspace_id);
CREATE INDEX IF NOT EXISTS idx_source_connections_source_type ON public.source_connections(source_type);

-- -----------------------------------------------------------------------------
-- 2. Ingested Documents Table (D3, D7)
-- Workspace-scoped normalized document storage with content hashing and tombstones
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    source_connection_id UUID NOT NULL REFERENCES public.source_connections(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    url TEXT,
    content_hash TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('synced', 'pending', 'error', 'deleted')),
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, source_connection_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_documents_workspace_id ON public.documents(workspace_id);
CREATE INDEX IF NOT EXISTS idx_documents_source_connection ON public.documents(source_connection_id);
CREATE INDEX IF NOT EXISTS idx_documents_content_hash ON public.documents(content_hash);
CREATE INDEX IF NOT EXISTS idx_documents_is_deleted ON public.documents(is_deleted);

-- -----------------------------------------------------------------------------
-- 3. Sync Jobs Table (D4, D7)
-- Records provenance, execution metrics, and audit history for every sync run
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.sync_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    source_connection_id UUID NOT NULL REFERENCES public.source_connections(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'failed')),
    triggered_by UUID REFERENCES auth.users(id),
    documents_ingested INT NOT NULL DEFAULT 0,
    documents_updated INT NOT NULL DEFAULT 0,
    documents_deleted INT NOT NULL DEFAULT 0,
    error_message TEXT,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sync_jobs_workspace_id ON public.sync_jobs(workspace_id);
CREATE INDEX IF NOT EXISTS idx_sync_jobs_connection_id ON public.sync_jobs(source_connection_id);

-- -----------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS) POLICIES
-- Mandatory: Workspace-scoped multi-tenant isolation enforced at DB layer
-- -----------------------------------------------------------------------------

ALTER TABLE public.source_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_jobs ENABLE ROW LEVEL SECURITY;

-- Policies for source_connections
DROP POLICY IF EXISTS "Members can view workspace source connections" ON public.source_connections;
CREATE POLICY "Members can view workspace source connections"
    ON public.source_connections
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Owners can insert workspace source connections" ON public.source_connections;
CREATE POLICY "Owners can insert workspace source connections"
    ON public.source_connections
    FOR INSERT
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Owners can update workspace source connections" ON public.source_connections;
CREATE POLICY "Owners can update workspace source connections"
    ON public.source_connections
    FOR UPDATE
    USING (public.is_workspace_owner(workspace_id))
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Owners can delete workspace source connections" ON public.source_connections;
CREATE POLICY "Owners can delete workspace source connections"
    ON public.source_connections
    FOR DELETE
    USING (public.is_workspace_owner(workspace_id));

-- Policies for documents
DROP POLICY IF EXISTS "Members can view workspace documents" ON public.documents;
CREATE POLICY "Members can view workspace documents"
    ON public.documents
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Owners can insert workspace documents" ON public.documents;
CREATE POLICY "Owners can insert workspace documents"
    ON public.documents
    FOR INSERT
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Owners can update workspace documents" ON public.documents;
CREATE POLICY "Owners can update workspace documents"
    ON public.documents
    FOR UPDATE
    USING (public.is_workspace_owner(workspace_id))
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Owners can delete workspace documents" ON public.documents;
CREATE POLICY "Owners can delete workspace documents"
    ON public.documents
    FOR DELETE
    USING (public.is_workspace_owner(workspace_id));

-- Policies for sync_jobs
DROP POLICY IF EXISTS "Members can view workspace sync jobs" ON public.sync_jobs;
CREATE POLICY "Members can view workspace sync jobs"
    ON public.sync_jobs
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Owners can insert workspace sync jobs" ON public.sync_jobs;
CREATE POLICY "Owners can insert workspace sync jobs"
    ON public.sync_jobs
    FOR INSERT
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Owners can update workspace sync jobs" ON public.sync_jobs;
CREATE POLICY "Owners can update workspace sync jobs"
    ON public.sync_jobs
    FOR UPDATE
    USING (public.is_workspace_owner(workspace_id))
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Owners can delete workspace sync jobs" ON public.sync_jobs;
CREATE POLICY "Owners can delete workspace sync jobs"
    ON public.sync_jobs
    FOR DELETE
    USING (public.is_workspace_owner(workspace_id));
