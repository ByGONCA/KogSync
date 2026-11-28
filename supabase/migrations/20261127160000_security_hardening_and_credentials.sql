-- ============================================================================
-- KogSync Security Hardening & Dedicated AI Credentials Migration
-- Addresses: Privilege revocation (TRUNCATE/routines), composite cross-tenant FKs,
-- FORCE ROW LEVEL SECURITY, missing policies/indexes, storage CHECK bounds,
-- initplan (select auth.uid()) optimization, workspace_ai_credentials, and
-- distributed rate_limit_buckets RPC.
-- ============================================================================

-- 1. Revoke dangerous table privileges (TRUNCATE, TRIGGER, REFERENCES) from anon/authenticated
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- 2. Restrict SECURITY DEFINER and trigger functions from PUBLIC, anon, authenticated
REVOKE ALL ON FUNCTION public.provision_personal_workspace(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_personal_workspace(UUID, TEXT) TO postgres, service_role;

REVOKE ALL ON FUNCTION public.handle_new_user_workspace() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user_workspace() TO postgres, service_role;

REVOKE ALL ON FUNCTION public.prevent_orphan_workspace() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_orphan_workspace() TO postgres, service_role;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'rls_auto_enable'
    ) THEN
        REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
        GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO postgres, service_role;
    END IF;
END $$;

-- 3. Enable FORCE ROW LEVEL SECURITY on all existing public tables
ALTER TABLE public.workspaces FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_widgets FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_metric_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_threads FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_folders FORCE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_pages FORCE ROW LEVEL SECURITY;

-- 4. Fix auth_rls_initplan in helper functions and policies
CREATE OR REPLACE FUNCTION public.is_workspace_member(target_workspace_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.workspace_memberships
        WHERE workspace_id = target_workspace_id
          AND user_id = (select auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_owner(target_workspace_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.workspace_memberships
        WHERE workspace_id = target_workspace_id
          AND user_id = (select auth.uid())
          AND role = 'owner'
    );
$$;

-- Prevent direct orphan-prone inserts into workspaces (must use create_workspace RPC)
DROP POLICY IF EXISTS "Authenticated users can create workspaces" ON public.workspaces;
CREATE POLICY "Authenticated users can create workspaces"
    ON public.workspaces
    FOR INSERT
    WITH CHECK (false);

-- Optimize workspace_memberships DELETE policy initplan
DROP POLICY IF EXISTS "Workspace owners and members can delete memberships" ON public.workspace_memberships;
CREATE POLICY "Workspace owners and members can delete memberships"
    ON public.workspace_memberships
    FOR DELETE
    USING (
        public.is_workspace_owner(workspace_id)
        OR (user_id = (select auth.uid()))
    );

-- Add missing explicit DELETE policy on workspace_metric_snapshots and UPDATE policy on ai_messages
DROP POLICY IF EXISTS "Workspace owners can delete metric snapshots" ON public.workspace_metric_snapshots;
CREATE POLICY "Workspace owners can delete metric snapshots"
    ON public.workspace_metric_snapshots
    FOR DELETE
    USING (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "AI messages are immutable" ON public.ai_messages;
CREATE POLICY "AI messages are immutable"
    ON public.ai_messages
    FOR UPDATE
    USING (false)
    WITH CHECK (false);

-- 5. Composite Foreign Keys to prevent cross-tenant reference / existence oracles
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_folders_id_ws_unique') THEN
        ALTER TABLE public.knowledge_folders
            ADD CONSTRAINT knowledge_folders_id_ws_unique UNIQUE (id, workspace_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_threads_id_ws_unique') THEN
        ALTER TABLE public.ai_threads
            ADD CONSTRAINT ai_threads_id_ws_unique UNIQUE (id, workspace_id);
    END IF;
END $$;

ALTER TABLE public.knowledge_pages
    DROP CONSTRAINT IF EXISTS knowledge_pages_folder_id_fkey,
    ADD CONSTRAINT knowledge_pages_folder_ws_fkey
        FOREIGN KEY (folder_id, workspace_id)
        REFERENCES public.knowledge_folders(id, workspace_id)
        ON DELETE CASCADE;

ALTER TABLE public.knowledge_folders
    DROP CONSTRAINT IF EXISTS knowledge_folders_parent_id_fkey,
    ADD CONSTRAINT knowledge_folders_parent_ws_fkey
        FOREIGN KEY (parent_id, workspace_id)
        REFERENCES public.knowledge_folders(id, workspace_id)
        ON DELETE CASCADE;

ALTER TABLE public.ai_messages
    DROP CONSTRAINT IF EXISTS ai_messages_thread_id_fkey,
    ADD CONSTRAINT ai_messages_thread_ws_fkey
        FOREIGN KEY (thread_id, workspace_id)
        REFERENCES public.ai_threads(id, workspace_id)
        ON DELETE CASCADE;

-- 6. Missing covering indexes on Foreign Keys
CREATE INDEX IF NOT EXISTS idx_ai_messages_workspace_id ON public.ai_messages(workspace_id);
CREATE INDEX IF NOT EXISTS idx_ai_threads_created_by ON public.ai_threads(created_by);
CREATE INDEX IF NOT EXISTS idx_dashboard_widgets_created_by ON public.dashboard_widgets(created_by);
CREATE INDEX IF NOT EXISTS idx_knowledge_folders_created_by ON public.knowledge_folders(created_by);
CREATE INDEX IF NOT EXISTS idx_knowledge_pages_created_by ON public.knowledge_pages(created_by);

-- 7. Storage/cost CHECK bounds on TEXT and JSONB columns
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspaces_name_length_check') THEN
        ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_name_length_check CHECK (char_length(name) BETWEEN 1 AND 120);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspaces_slug_length_check') THEN
        ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_slug_length_check CHECK (char_length(slug) BETWEEN 3 AND 120);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_widgets_config_size_check') THEN
        ALTER TABLE public.dashboard_widgets ADD CONSTRAINT dashboard_widgets_config_size_check CHECK (octet_length(config::text) <= 16384);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspace_metric_snapshots_metadata_size_check') THEN
        ALTER TABLE public.workspace_metric_snapshots ADD CONSTRAINT workspace_metric_snapshots_metadata_size_check CHECK (octet_length(metadata::text) <= 8192);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_threads_context_size_check') THEN
        ALTER TABLE public.ai_threads ADD CONSTRAINT ai_threads_context_size_check CHECK (octet_length(selected_context_ids::text) <= 16384);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_messages_content_size_check') THEN
        ALTER TABLE public.ai_messages ADD CONSTRAINT ai_messages_content_size_check CHECK (octet_length(content) <= 100000);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_messages_sources_size_check') THEN
        ALTER TABLE public.ai_messages ADD CONSTRAINT ai_messages_sources_size_check CHECK (octet_length(sources::text) <= 32768);
    END IF;
END $$;

-- 8. Dedicated RLS-hardened table for workspace AI provider credentials
CREATE TABLE IF NOT EXISTS public.workspace_ai_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    provider_id TEXT NOT NULL CHECK (provider_id IN ('openai', 'anthropic', 'google-gemini', 'mistral', 'vercel-ai')),
    encrypted_key TEXT NOT NULL CHECK (octet_length(encrypted_key) BETWEEN 32 AND 2048),
    key_hint TEXT NOT NULL CHECK (char_length(key_hint) BETWEEN 1 AND 32),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, provider_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_ai_credentials_workspace_id ON public.workspace_ai_credentials(workspace_id);
CREATE INDEX IF NOT EXISTS idx_workspace_ai_credentials_updated_by ON public.workspace_ai_credentials(updated_by);

ALTER TABLE public.workspace_ai_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_ai_credentials FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workspace_ai_credentials FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_ai_credentials TO authenticated;
GRANT ALL ON TABLE public.workspace_ai_credentials TO service_role;

DROP POLICY IF EXISTS "Workspace members can view AI credential metadata" ON public.workspace_ai_credentials;
CREATE POLICY "Workspace members can view AI credential metadata"
    ON public.workspace_ai_credentials
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace owners can insert AI credentials" ON public.workspace_ai_credentials;
CREATE POLICY "Workspace owners can insert AI credentials"
    ON public.workspace_ai_credentials
    FOR INSERT
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Workspace owners can update AI credentials" ON public.workspace_ai_credentials;
CREATE POLICY "Workspace owners can update AI credentials"
    ON public.workspace_ai_credentials
    FOR UPDATE
    USING (public.is_workspace_owner(workspace_id))
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Workspace owners can delete AI credentials" ON public.workspace_ai_credentials;
CREATE POLICY "Workspace owners can delete AI credentials"
    ON public.workspace_ai_credentials
    FOR DELETE
    USING (public.is_workspace_owner(workspace_id));

-- 9. Distributed rate-limiting table & atomic RPC for serverless environments
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    bucket_key TEXT PRIMARY KEY CHECK (octet_length(bucket_key) BETWEEN 1 AND 256),
    attempts INT NOT NULL DEFAULT 1,
    window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_expires_at ON public.rate_limit_buckets(expires_at);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rate_limit_buckets TO service_role;

DROP POLICY IF EXISTS "Deny direct access to rate limit buckets" ON public.rate_limit_buckets;
CREATE POLICY "Deny direct access to rate limit buckets"
    ON public.rate_limit_buckets
    FOR ALL
    USING (false)
    WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.check_rate_limit_rpc(
    p_key TEXT,
    p_max_attempts INT,
    p_window_seconds INT
)
RETURNS TABLE (allowed BOOLEAN, retry_after_seconds INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_now TIMESTAMPTZ := now();
    v_window INTERVAL := make_interval(secs => GREATEST(1, p_window_seconds));
    v_row public.rate_limit_buckets%ROWTYPE;
BEGIN
    -- Opportunistic cleanup of expired buckets (bounded)
    DELETE FROM public.rate_limit_buckets
    WHERE bucket_key IN (
        SELECT bucket_key FROM public.rate_limit_buckets
        WHERE expires_at < v_now
        LIMIT 50
    );

    INSERT INTO public.rate_limit_buckets (bucket_key, attempts, window_start, expires_at)
    VALUES (p_key, 1, v_now, v_now + v_window)
    ON CONFLICT (bucket_key) DO UPDATE
    SET
        attempts = CASE
            WHEN public.rate_limit_buckets.expires_at <= v_now THEN 1
            ELSE public.rate_limit_buckets.attempts + 1
        END,
        window_start = CASE
            WHEN public.rate_limit_buckets.expires_at <= v_now THEN v_now
            ELSE public.rate_limit_buckets.window_start
        END,
        expires_at = CASE
            WHEN public.rate_limit_buckets.expires_at <= v_now THEN v_now + v_window
            ELSE public.rate_limit_buckets.expires_at
        END
    RETURNING * INTO v_row;

    IF v_row.attempts > p_max_attempts THEN
        RETURN QUERY SELECT false, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.expires_at - v_now)))::INT);
    ELSE
        RETURN QUERY SELECT true, 0;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit_rpc(TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_rate_limit_rpc(TEXT, INT, INT) TO anon, authenticated, service_role;
