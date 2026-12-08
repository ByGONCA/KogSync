# KogSync — Technical Foundation & Developer Guide

Welcome to the **KogSync** technical repository. This repository provides the production-grade foundation for KogSync—an enterprise AI memory and native knowledge platform.

The technical foundation (Milestones 0 & 1) is fully established, audited, and verified. The foundation is configured for **owner-led feature development**, where the project owner builds business features directly on top of this verified infrastructure.

> [!NOTE]
> **Product Direction**: KogSync will own its native knowledge and notes system, designed and built manually by the project owner. The legacy external Notion API connector has been completely removed.

---

## 1. Project Architecture & Directory Structure

```
KogSync/
├── .agents/                    # Agent skills and governance instructions
│   └── skills/                 # KogSync governance & Notion documentation sync skills
├── .github/
│   └── workflows/ci.yml        # GitHub Actions CI quality gate
├── src/
│   ├── app/                    # Next.js 16 App Router
│   │   ├── globals.css         # Tailwind CSS v4 & dark-slate design tokens (D9)
│   │   ├── layout.tsx          # Root HTML layout (dark mode enabled)
│   │   ├── page.tsx            # Root redirector (to /dashboard or /login)
│   │   ├── error.tsx           # Foundation global error boundary
│   │   ├── not-found.tsx       # Foundation 404 page
│   │   ├── login/page.tsx      # Email/password login page
│   │   ├── signup/page.tsx     # Account registration page
│   │   └── dashboard/          # Application shell & workspace views
│   │       └── page.tsx        # Workspace overview & tenancy diagnostics
│   ├── lib/
│   │   ├── crypto.ts           # AES-256-GCM encryption & SHA-256 content hashing (D6, D7)
│   │   ├── env.ts              # Zod runtime environment validator
│   │   ├── logger.ts           # Structured logger with automatic credential redaction
│   │   ├── workspace.ts        # Server-side workspace tenancy resolver
│   │   ├── auth/
│   │   │   ├── actions.ts      # Server Actions: loginAction, signupAction, logoutAction
│   │   │   └── schema.ts       # Zod schemas for credentials validation
│   │   └── supabase/
│   │       ├── client.ts       # Browser Supabase client (createBrowserClient)
│   │       ├── server.ts       # Server Supabase client (createServerClient with SSR cookies)
│   │       └── middleware.ts   # Session refresh helper for proxy.ts
│   ├── proxy.ts                # Next.js 16 session proxy & route protection
│   └── types/
│       └── database.ts         # Generated Supabase TypeScript definitions
├── supabase/
│   ├── migrations/             # Idempotent PostgreSQL migrations
│   │   ├── 00000000000000_initial_schema.sql       # Workspaces, memberships, RLS (D1, D2)
│   │   ├── 00000000000001_phase_2a_sync_engine.sql # (Historical) External sync tables
│   │   └── 00000000000002_remove_external_sync_engine.sql # Forward migration: cleanup external sync
│   └── tests/                  # Real PostgreSQL RLS integration test suites
│       └── database_rls_integration.sql            # Tenancy isolation tests (10 assertions)
├── tests/                      # Vitest unit and integration test suites
│   ├── auth_workspace.test.ts  # Zod schema and authentication tests
│   ├── crypto.test.ts          # AES-256-GCM encryption and hashing tests
│   ├── foundation.test.ts      # Environment, logger, and foundation tests
│   └── security.test.ts        # RLS policies, search_path, and secrets audit
├── .env.example                # Clean, zero-secrets environment template
├── AGENTS.md                   # Agent operating rules and architectural constraints
├── package.json                # Dependencies, scripts, and Turbopack tooling
└── tsconfig.json               # Strict TypeScript configuration
```

---

## 2. Getting Started Locally

### Prerequisites
- **Node.js**: v20+ LTS (Node.js 24 LTS recommended)
- **npm**: v10+
- **Docker Desktop**: Required to run local Supabase / PostgreSQL

### Environment Configuration
1. Copy the example environment file:
   ```bash
   cp .env.example .env
   ```
2. Configure `.env` with your Supabase and application keys.

### Running Local Supabase (PostgreSQL 17)
KogSync is designed to run with local Supabase:
```bash
# Start local Supabase containers (Auth, PostgreSQL, Storage, Studio)
npx supabase start

# View local credentials and endpoints
npx supabase status
```

### Applying Migrations
Apply migrations to your local or remote database:
```bash
# Apply migrations sequentially
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f supabase/migrations/00000000000000_initial_schema.sql
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f supabase/migrations/00000000000001_phase_2a_sync_engine.sql
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f supabase/migrations/00000000000002_remove_external_sync_engine.sql
```

### Running the Application
```bash
# Start Next.js development server with Turbopack
npm run dev

# Open in browser
# http://localhost:3000
```

---

## 3. Developer Commands & Quality Gates

The repository enforces strict quality standards via GitHub Actions (`.github/workflows/ci.yml`).

| Command | Action |
| :--- | :--- |
| `npm run dev` | Starts Next.js with Turbopack on `http://localhost:3000` |
| `npm run typecheck` | Runs TypeScript compiler (`tsc --noEmit`) |
| `npm run lint` | Runs ESLint 9 checks across all source files |
| `npm run test` | Runs Vitest unit & integration test suites (25 tests) |
| `npm run build` | Compiles production Next.js application |
| `npm run verify` | **Single verification command**: runs typecheck, lint, test, and build in sequence |

### Running Database RLS Integration Tests
To test Row Level Security isolation directly against a running PostgreSQL 17 instance:
```bash
# Test workspace isolation (Milestone 1)
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f supabase/tests/database_rls_integration.sql
```

---

## 4. How Authentication & Workspace Tenancy Work

### 1. Authentication Lifecycle
- **Sign Up (`/signup`)**: Authenticates via `supabase.auth.signUp()`. A PostgreSQL database trigger (`handle_new_user_workspace`) automatically creates a personal workspace and assigns the user the `owner` role.
- **Log In (`/login`)**: Authenticates via `supabase.auth.signInWithPassword()`.
- **Session Management (`src/proxy.ts`)**: Next.js 16 proxy intercepts incoming requests, calls `updateSession()`, refreshes expiring cookies, and guards `/dashboard/*` routes.
- **Log Out**: Server Action (`logoutAction`) calls `supabase.auth.signOut()` and redirects to `/login`.

### 2. Workspace Tenancy Isolation (Decision D2)
- **Data Model**: Every tenant resource belongs to a `workspace_id`.
- **Server Tenancy Resolver (`src/lib/workspace.ts`)**:
  - Always call `getCurrentUserWorkspace()` to resolve the active workspace.
  - **Never trust client-supplied workspace IDs.**
- **PostgreSQL Row Level Security (RLS)**:
  - Read queries: Enforced by `public.is_workspace_member(workspace_id)`.
  - Mutation queries: Enforced by `public.is_workspace_owner(workspace_id)`.
  - Cross-tenant access is physically impossible at the database engine level.

---

## 5. Architectural Constraints & Security Rules

When building features, adhere to these non-negotiable rules:

1. **Zero Plaintext Secrets (D6)**:
   - External secrets and sensitive credentials must never be stored in plaintext.
   - Use `encryptToken()` and `decryptToken()` from `src/lib/crypto.ts` with AES-256-GCM authenticated encryption.
2. **Row Level Security on Every Table**:
   - Every new table must execute `ALTER TABLE public.<name> ENABLE ROW LEVEL SECURITY;`.
   - Add workspace membership policies using `public.is_workspace_member(workspace_id)`.
3. **`SECURITY DEFINER` Hardening**:
   - Any function declared as `SECURITY DEFINER` must set `SET search_path = public, auth`.
   - Always revoke execution from public: `REVOKE ALL ON FUNCTION ... FROM PUBLIC;`.
   - Grant execution only to `authenticated` or `service_role`.
4. **Structured Logging**:
   - Use `logger.info()`, `logger.warn()`, `logger.error()` from `src/lib/logger.ts`.
   - Tokens, passwords, and sensitive keys are automatically sanitized from logs.
5. **Design System & Tokens (D9)**:
   - Use Tailwind CSS classes matching the design tokens in `src/app/globals.css` (`bg-canvas`, `bg-surface`, `text-fg-default`, `text-fg-muted`, `border-border-subtle`, `bg-brand-primary`).

---

## 6. Where to Begin Implementing Features

As the owner, you can now build product features directly on top of this foundation:

| Feature Area | Recommended Starting Point |
| :--- | :--- |
| **Native Notes & Knowledge** | Design and implement native notes tables and schemas under `src/app/dashboard/` and PostgreSQL. |
| **Markdown Import / Export** | Build document import/export utilities in `src/lib/processing/` as an interoperability feature. |
| **Embeddings & Vector Search** | Use `pgvector` (`extensions.vector`) on PostgreSQL and generate embeddings via OpenAI `text-embedding-3-small`. Query using cosine distance (`<=>`). |
| **Context Workspace & UI** | Build rich interactive UI components under `src/app/dashboard/` using the established application shell and provisional dark-slate tokens. |
| **Billing & Subscriptions** | Stripe checkout and subscription management using the configured Stripe secrets. |

The foundation is fully hardened, tested, and ready.
