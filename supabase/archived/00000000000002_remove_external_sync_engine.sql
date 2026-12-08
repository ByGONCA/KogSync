-- KogSync Forward Migration: Remove External Notion / Sync Engine Schema
-- Safely drops tables associated with the obsolete external sync engine (Phase 2A)
-- Preserves foundational multi-tenant workspace tables (workspaces, workspace_memberships, RLS functions)

DROP TABLE IF EXISTS public.sync_jobs CASCADE;
DROP TABLE IF EXISTS public.documents CASCADE;
DROP TABLE IF EXISTS public.source_connections CASCADE;
