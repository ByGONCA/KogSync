# KogSync Database Migrations Lifecycle & Ledger

This document tracks the status of all database migrations across KogSync environments.

---

## Directory Organization

```text
supabase/
├── applied/      # Migrations that have been executed on the active database
├── pending/      # New / draft migrations waiting to be reviewed and applied
├── archived/     # Obsolete, superseded, or retired migrations (historical record)
└── migrations/   # Canonical flat migrations folder (used by Supabase CLI & automated CI tests)
```

---

## Migration Status Ledger

| Version | Migration File | Status | Target Project | Description |
| :--- | :--- | :--- | :--- | :--- |
| `00000000000000` | [`00000000000000_initial_schema.sql`](file:///C:/Users/gonca/KogSync/KogSync/supabase/applied/00000000000000_initial_schema.sql) | **APPLIED & ACTIVE** | `ehnjrafrjttiqqhtvdro` (KogSync Development) | Foundational multi-tenant schema (`workspaces`, `workspace_memberships`), `pgvector` v0.8.2 extension, Row Level Security policies, security helper functions, and `on_auth_user_created_workspace` signup trigger. |
| `00000000000001` | [`00000000000001_phase_2a_sync_engine.sql`](file:///C:/Users/gonca/KogSync/KogSync/supabase/archived/00000000000001_phase_2a_sync_engine.sql) | **ARCHIVED / SUPERSEDED** | N/A | Former external sync tables (`source_connections`, `documents`, `sync_jobs`). Archived following the architectural decision to remove external Notion API connectivity in favor of native knowledge. |
| `00000000000002` | [`00000000000002_remove_external_sync_engine.sql`](file:///C:/Users/gonca/KogSync/KogSync/supabase/archived/00000000000002_remove_external_sync_engine.sql) | **ARCHIVED / SUPERSEDED** | N/A | Cleanup script that dropped the tables from migration 1. Archived as the fresh database was initialized directly from the clean initial schema. |

---

## Migration Lifecycle Workflow

1. **Authoring (Drafting)**:
   - Place any new migration in `supabase/pending/<timestamp>_<name>.sql`.
2. **Review & Test**:
   - Ensure Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) is applied to all public tables.
   - Run `npm run test` and `supabase/tests/database_rls_integration.sql`.
3. **Execution (Application)**:
   - When ready to apply, copy the migration to `supabase/migrations/` and `supabase/applied/`.
   - Execute via Supabase MCP / Management API or Supabase CLI (`npx supabase db push`).
   - Remove from `supabase/pending/`.
