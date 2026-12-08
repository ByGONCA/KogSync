-- ============================================================================
-- KogSync Integrations Hub: Workspace Integrations, Encrypted Secrets & OAuth
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. Non-secret integration connection metadata (readable by workspace members)
CREATE TABLE IF NOT EXISTS public.workspace_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (char_length(provider_id) BETWEEN 2 AND 64),
  auth_type TEXT NOT NULL CHECK (auth_type IN ('oauth2', 'api_key', 'webhook')),
  status TEXT NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'expired', 'error', 'disconnected')),
  display_label TEXT CHECK (display_label IS NULL OR char_length(display_label) <= 160),
  external_account_id TEXT CHECK (external_account_id IS NULL OR char_length(external_account_id) <= 160),
  scopes TEXT[] NOT NULL DEFAULT '{}'::text[]
    CHECK (coalesce(array_length(scopes, 1), 0) <= 64),
  token_hint TEXT CHECK (token_hint IS NULL OR char_length(token_hint) <= 32),
  config JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (octet_length(config::text) <= 8192),
  token_expires_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, provider_id),
  UNIQUE (id, workspace_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_integrations_workspace_id
  ON public.workspace_integrations (workspace_id);

CREATE INDEX IF NOT EXISTS idx_workspace_integrations_updated_by
  ON public.workspace_integrations (updated_by);

ALTER TABLE public.workspace_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_integrations FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workspace_integrations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_integrations TO authenticated;
GRANT ALL ON TABLE public.workspace_integrations TO service_role;

CREATE POLICY workspace_integrations_select_member
  ON public.workspace_integrations
  FOR SELECT
  TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_integrations_insert_owner
  ON public.workspace_integrations
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_workspace_owner(workspace_id));

CREATE POLICY workspace_integrations_update_owner
  ON public.workspace_integrations
  FOR UPDATE
  TO authenticated
  USING (public.is_workspace_owner(workspace_id))
  WITH CHECK (public.is_workspace_owner(workspace_id));

CREATE POLICY workspace_integrations_delete_owner
  ON public.workspace_integrations
  FOR DELETE
  TO authenticated
  USING (public.is_workspace_owner(workspace_id));

-- 2. Isolated encrypted credential vault (owner-only RLS, never exposed to client)
CREATE TABLE IF NOT EXISTS public.workspace_integration_secrets (
  integration_id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  encrypted_access_token TEXT CHECK (
    encrypted_access_token IS NULL
    OR octet_length(encrypted_access_token) BETWEEN 32 AND 4096
  ),
  encrypted_refresh_token TEXT CHECK (
    encrypted_refresh_token IS NULL
    OR octet_length(encrypted_refresh_token) BETWEEN 32 AND 4096
  ),
  encrypted_webhook_secret TEXT CHECK (
    encrypted_webhook_secret IS NULL
    OR octet_length(encrypted_webhook_secret) BETWEEN 32 AND 2048
  ),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT workspace_integration_secrets_ws_fkey
    FOREIGN KEY (integration_id, workspace_id)
    REFERENCES public.workspace_integrations(id, workspace_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workspace_integration_secrets_workspace_id
  ON public.workspace_integration_secrets (workspace_id);

ALTER TABLE public.workspace_integration_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_integration_secrets FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workspace_integration_secrets FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_integration_secrets TO authenticated;
GRANT ALL ON TABLE public.workspace_integration_secrets TO service_role;

CREATE POLICY workspace_integration_secrets_select_owner
  ON public.workspace_integration_secrets
  FOR SELECT
  TO authenticated
  USING (public.is_workspace_owner(workspace_id));

CREATE POLICY workspace_integration_secrets_insert_owner
  ON public.workspace_integration_secrets
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_workspace_owner(workspace_id));

CREATE POLICY workspace_integration_secrets_update_owner
  ON public.workspace_integration_secrets
  FOR UPDATE
  TO authenticated
  USING (public.is_workspace_owner(workspace_id))
  WITH CHECK (public.is_workspace_owner(workspace_id));

CREATE POLICY workspace_integration_secrets_delete_owner
  ON public.workspace_integration_secrets
  FOR DELETE
  TO authenticated
  USING (public.is_workspace_owner(workspace_id));

-- 3. Single-use OAuth 2.0 CSRF + PKCE state store
CREATE TABLE IF NOT EXISTS public.oauth_states (
  state_hash TEXT PRIMARY KEY CHECK (char_length(state_hash) = 64),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (char_length(provider_id) BETWEEN 2 AND 64),
  code_verifier TEXT NOT NULL CHECK (char_length(code_verifier) BETWEEN 32 AND 256),
  redirect_after TEXT NOT NULL DEFAULT '/settings/integrations'
    CHECK (char_length(redirect_after) <= 256),
  extra_config JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (octet_length(extra_config::text) <= 2048),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_oauth_states_user_id
  ON public.oauth_states (user_id);

CREATE INDEX IF NOT EXISTS idx_oauth_states_workspace_id
  ON public.oauth_states (workspace_id);

CREATE INDEX IF NOT EXISTS idx_oauth_states_expires_at
  ON public.oauth_states (expires_at);

ALTER TABLE public.oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_states FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.oauth_states FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.oauth_states TO authenticated;
GRANT ALL ON TABLE public.oauth_states TO service_role;

CREATE POLICY oauth_states_owner_self
  ON public.oauth_states
  FOR ALL
  TO authenticated
  USING (
    user_id = (select auth.uid())
    AND public.is_workspace_owner(workspace_id)
  )
  WITH CHECK (
    user_id = (select auth.uid())
    AND public.is_workspace_owner(workspace_id)
  );
