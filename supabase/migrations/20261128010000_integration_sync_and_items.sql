-- ============================================================================
-- KogSync Integrations: Incremental Sync Checkpoints & Normalized Items
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. Extend workspace_integrations with sync checkpoint & status columns
ALTER TABLE public.workspace_integrations
  ADD COLUMN IF NOT EXISTS sync_status TEXT NOT NULL DEFAULT 'idle'
    CHECK (sync_status IN ('idle', 'syncing', 'synced', 'error')),
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sync_cursor TEXT
    CHECK (sync_cursor IS NULL OR char_length(sync_cursor) <= 4096),
  ADD COLUMN IF NOT EXISTS last_sync_error TEXT
    CHECK (last_sync_error IS NULL OR char_length(last_sync_error) <= 500),
  ADD COLUMN IF NOT EXISTS synced_item_count INT NOT NULL DEFAULT 0
    CHECK (synced_item_count >= 0);

-- 2. Lightweight normalized external metadata & bounded excerpts (no full dumps)
CREATE TABLE IF NOT EXISTS public.workspace_integration_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  integration_id UUID NOT NULL,
  provider_id TEXT NOT NULL CHECK (char_length(provider_id) BETWEEN 2 AND 64),
  external_id TEXT NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 512),
  resource_type TEXT NOT NULL CHECK (
    resource_type IN (
      'email_thread',
      'calendar_event',
      'meeting',
      'chat_message',
      'document',
      'spreadsheet'
    )
  ),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 512),
  excerpt TEXT NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 8000),
  source_url TEXT CHECK (source_url IS NULL OR char_length(source_url) <= 2048),
  author_or_sender TEXT CHECK (author_or_sender IS NULL OR char_length(author_or_sender) <= 320),
  occurred_at TIMESTAMPTZ,
  content_hash TEXT NOT NULL CHECK (char_length(content_hash) = 64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(metadata::text) <= 8192),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  visibility TEXT NOT NULL DEFAULT 'owner_only' CHECK (visibility IN ('owner_only', 'workspace')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (integration_id, external_id),
  CONSTRAINT workspace_integration_items_ws_fkey
    FOREIGN KEY (integration_id, workspace_id)
    REFERENCES public.workspace_integrations(id, workspace_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workspace_integration_items_ws_provider_occurred
  ON public.workspace_integration_items (workspace_id, provider_id, occurred_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_workspace_integration_items_owner_user_id
  ON public.workspace_integration_items (owner_user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_integration_items_integration_id
  ON public.workspace_integration_items (integration_id);

ALTER TABLE public.workspace_integration_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_integration_items FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workspace_integration_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_integration_items TO authenticated;
GRANT ALL ON TABLE public.workspace_integration_items TO service_role;

-- Members can read workspace-visible items; personal items (owner_only) are restricted to their owner
CREATE POLICY workspace_integration_items_select_scoped
  ON public.workspace_integration_items
  FOR SELECT
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR owner_user_id = (select auth.uid())
    )
  );

CREATE POLICY workspace_integration_items_insert_owner
  ON public.workspace_integration_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_workspace_owner(workspace_id)
    AND owner_user_id = (select auth.uid())
  );

CREATE POLICY workspace_integration_items_update_owner
  ON public.workspace_integration_items
  FOR UPDATE
  TO authenticated
  USING (public.is_workspace_owner(workspace_id))
  WITH CHECK (
    public.is_workspace_owner(workspace_id)
    AND owner_user_id = (select auth.uid())
  );

CREATE POLICY workspace_integration_items_delete_owner
  ON public.workspace_integration_items
  FOR DELETE
  TO authenticated
  USING (public.is_workspace_owner(workspace_id));
