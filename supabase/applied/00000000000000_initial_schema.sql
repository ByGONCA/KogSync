-- KogSync Foundation Schema — Milestone 0
-- Architecture: Workspace-Scoped Multi-Tenancy (D2 Approved by Owner 2026-11-26)
-- Strict Multi-Tenant Row Level Security (RLS) Baseline (Hardened & Audited)

-- 1. Enable pgvector extension (for future vector indexing in Milestone 2)
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Workspace role enum
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'workspace_role') THEN
        CREATE TYPE public.workspace_role AS ENUM ('owner', 'member');
    END IF;
END $$;

-- 3. Workspaces table
CREATE TABLE IF NOT EXISTS public.workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Workspace memberships table (connects Supabase auth.users to workspaces)
CREATE TABLE IF NOT EXISTS public.workspace_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role public.workspace_role NOT NULL DEFAULT 'member',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, user_id)
);

-- Indexes for tenancy lookup performance
CREATE INDEX IF NOT EXISTS idx_workspace_memberships_user_id ON public.workspace_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_memberships_workspace_id ON public.workspace_memberships(workspace_id);

-- -----------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS) POLICIES
-- Mandatory: No table exists without explicit RLS enabled
-- -----------------------------------------------------------------------------

ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_memberships ENABLE ROW LEVEL SECURITY;

-- PostgREST Role Privileges (Access is strictly filtered by RLS policies)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.workspaces TO authenticated, service_role;
GRANT ALL ON TABLE public.workspace_memberships TO authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Security Helper Functions (SECURITY DEFINER with pinned search_path)
-- Bypasses RLS internally to eliminate recursive policy evaluation
-- -----------------------------------------------------------------------------

-- Helper 1: Check if user belongs to workspace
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
          AND user_id = auth.uid()
    );
$$;

-- Helper 2: Check if user is an owner of the workspace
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
          AND user_id = auth.uid()
          AND role = 'owner'
    );
$$;

-- Restrict function execution privileges (Revoke PUBLIC, grant authenticated & service_role)
REVOKE ALL ON FUNCTION public.is_workspace_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_workspace_member(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_workspace_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_workspace_owner(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Workspaces RLS Policies
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can view workspaces they belong to" ON public.workspaces;
CREATE POLICY "Users can view workspaces they belong to"
    ON public.workspaces
    FOR SELECT
    USING (public.is_workspace_member(id));

DROP POLICY IF EXISTS "Authenticated users can create workspaces" ON public.workspaces;
CREATE POLICY "Authenticated users can create workspaces"
    ON public.workspaces
    FOR INSERT
    WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Workspace owners can update their workspaces" ON public.workspaces;
CREATE POLICY "Workspace owners can update their workspaces"
    ON public.workspaces
    FOR UPDATE
    USING (public.is_workspace_owner(id))
    WITH CHECK (public.is_workspace_owner(id));

DROP POLICY IF EXISTS "Workspace owners can delete their workspaces" ON public.workspaces;
CREATE POLICY "Workspace owners can delete their workspaces"
    ON public.workspaces
    FOR DELETE
    USING (public.is_workspace_owner(id));

-- -----------------------------------------------------------------------------
-- Workspace Memberships RLS Policies
-- Separated operations prevent role escalation and infinite recursion
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can view memberships of their workspaces" ON public.workspace_memberships;
CREATE POLICY "Users can view memberships of their workspaces"
    ON public.workspace_memberships
    FOR SELECT
    USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Workspace owners can insert memberships" ON public.workspace_memberships;
CREATE POLICY "Workspace owners can insert memberships"
    ON public.workspace_memberships
    FOR INSERT
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Workspace owners can update memberships" ON public.workspace_memberships;
CREATE POLICY "Workspace owners can update memberships"
    ON public.workspace_memberships
    FOR UPDATE
    USING (public.is_workspace_owner(workspace_id))
    WITH CHECK (public.is_workspace_owner(workspace_id));

DROP POLICY IF EXISTS "Workspace owners and members can delete memberships" ON public.workspace_memberships;
CREATE POLICY "Workspace owners and members can delete memberships"
    ON public.workspace_memberships
    FOR DELETE
    USING (
        public.is_workspace_owner(workspace_id)
        OR (user_id = auth.uid())
    );

-- -----------------------------------------------------------------------------
-- Integrity Guard: Prevent Orphan Workspaces (at least one owner must remain)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_orphan_workspace()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    IF (TG_OP = 'DELETE' AND OLD.role = 'owner') OR
       (TG_OP = 'UPDATE' AND OLD.role = 'owner' AND NEW.role != 'owner') THEN
        IF (
            SELECT count(*)
            FROM public.workspace_memberships
            WHERE workspace_id = OLD.workspace_id
              AND role = 'owner'
              AND id != OLD.id
        ) = 0 THEN
            RAISE EXCEPTION 'A workspace must have at least one owner';
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_orphan_workspace ON public.workspace_memberships;
CREATE TRIGGER trg_prevent_orphan_workspace
    BEFORE UPDATE OR DELETE ON public.workspace_memberships
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_orphan_workspace();

-- -----------------------------------------------------------------------------
-- Atomic Workspace Creation Procedure (RPC)
-- Ensures workspace creation and owner membership assignment occur atomically
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_workspace(
    workspace_name TEXT,
    workspace_slug TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    new_workspace_id UUID;
    clean_slug TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required to create a workspace';
    END IF;

    clean_slug := lower(regexp_replace(trim(workspace_slug), '[^a-z0-9_-]', '', 'g'));
    IF length(clean_slug) < 3 THEN
        RAISE EXCEPTION 'Workspace slug must contain at least 3 valid alphanumeric characters';
    END IF;

    INSERT INTO public.workspaces (name, slug)
    VALUES (trim(workspace_name), clean_slug)
    RETURNING id INTO new_workspace_id;

    INSERT INTO public.workspace_memberships (workspace_id, user_id, role)
    VALUES (new_workspace_id, auth.uid(), 'owner');

    RETURN new_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_workspace(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_workspace(TEXT, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Personal Workspace Provisioning & Auto-Creation Trigger (Hardened & Idempotent)
-- Requirement: Automatically create a personal workspace on signup (D2)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.provision_personal_workspace(
    user_id UUID,
    user_email TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    new_workspace_id UUID;
    slug_prefix TEXT;
    unique_slug TEXT;
    display_name TEXT;
BEGIN
    -- Idempotency check: exit early if user already has an owner membership
    IF EXISTS (
        SELECT 1
        FROM public.workspace_memberships
        WHERE public.workspace_memberships.user_id = provision_personal_workspace.user_id
          AND role = 'owner'
    ) THEN
        SELECT workspace_id INTO new_workspace_id
        FROM public.workspace_memberships
        WHERE public.workspace_memberships.user_id = provision_personal_workspace.user_id
          AND role = 'owner'
        LIMIT 1;
        RETURN new_workspace_id;
    END IF;

    -- Extract safe sanitized prefix from email, fallback to 'personal'
    slug_prefix := COALESCE(
        NULLIF(lower(regexp_replace(split_part(user_email, '@', 1), '[^a-z0-9_-]', '', 'g')), ''),
        'personal'
    );

    -- Deterministic, collision-free slug based on unique user UUID prefix
    unique_slug := slug_prefix || '-' || substr(replace(user_id::text, '-', ''), 1, 8);
    display_name := COALESCE(NULLIF(trim(split_part(user_email, '@', 1)), ''), 'Personal') || '''s Workspace';

    BEGIN
        INSERT INTO public.workspaces (name, slug)
        VALUES (display_name, unique_slug)
        RETURNING id INTO new_workspace_id;

        INSERT INTO public.workspace_memberships (workspace_id, user_id, role)
        VALUES (new_workspace_id, provision_personal_workspace.user_id, 'owner');
    EXCEPTION
        WHEN OTHERS THEN
            -- Log warning without blocking auth.users signup transaction
            RAISE WARNING 'Automatic workspace creation failed for user %: %', user_id, SQLERRM;
    END;

    RETURN new_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.provision_personal_workspace(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.provision_personal_workspace(UUID, TEXT) TO service_role, postgres;

CREATE OR REPLACE FUNCTION public.handle_new_user_workspace()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    PERFORM public.provision_personal_workspace(new.id, new.email);
    RETURN new;
END;
$$;

-- Restrict trigger function execution privileges
REVOKE ALL ON FUNCTION public.handle_new_user_workspace() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_new_user_workspace() TO postgres, service_role;

DROP TRIGGER IF EXISTS on_auth_user_created_workspace ON auth.users;
CREATE TRIGGER on_auth_user_created_workspace
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user_workspace();
