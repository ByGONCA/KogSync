# Global Workspace Rules & Agent Operating Contract

## 1. Output Language Requirement
- **Always respond and provide output in English**, regardless of the language used by the user in their prompt.
- **Exception**: Only output in another language when the user explicitly and specifically requests a different language.

---

## 2. Development Model & Role Boundaries

> [!IMPORTANT]
> **Owner-Led Feature Development**: The repository owner personally builds all product features and business logic.
> **Product Direction**: KogSync will own its native knowledge and notes system. External Notion API connectivity has been completely removed from the product scope.
> **Agent Scope**: The AI agent's role is strictly limited to establishing, auditing, hardening, and maintaining the technical foundation, developer tooling, and architectural integrity.
> **Strict Prohibition**: Do **NOT** autonomously implement product features (native notes, editor, connectors, sync engine, background workers, chunking, embeddings, AI chat, Context Workspace, search, Stripe, desktop apps). Do not interpret incomplete product functionality as an invitation to implement it.

### Mandatory Notion Connection Preflight & Governance Check
- **Verify Notion Connection on Every Run**: At the start of every task or session, check Notion MCP connectivity (e.g., `API-get-self` or retrieving a canonical page).
  - If Notion MCP is disconnected or failing, attempt to diagnose/reconnect via sanctioned MCP/config paths (never bypassing permissions or auth controls).
  - If Notion access still cannot be established, **stop and report the connection error to the user immediately** so they can grant or restore access.
- **Read Notion First (1-Hop Targeted Context) & Use Throughout Development**: Before planning or making any architectural, security, database, or foundation change, consult KogSync's Notion knowledge via `.agents/skills/kogsync-notion-sync/SKILL.md`. Start from **`KogSync AI - Workspace`** (`42c02be0-ad35-8051-8cad-ce7feff04058`) and read **only** the Domain Context subpage matching your task (open full canonical pages only if deeper detail is needed):
  - `Security, Auth & RLS Context` (`42c02be0-ad35-8167-ad0a-cb6dbdb7763b`) — Auth, API routes, RLS, crypto, headers
  - `Architecture, DB & Code Rules Context` (`42c02be0-ad35-8102-944c-e271b077699c`) — Next.js, PostgreSQL, queries, 3-tier data placement
  - `UI, Design System & Motion Context` (`42c02be0-ad35-818c-80af-cb0d1f536b27`) — UI tokens, layout, zero-delay menus, motion
  - `Agent Workflow, Git & MCP Context` (`42c02be0-ad35-81a7-a896-c6c472ad5480`) — Role boundaries, Git/PRs, skills, MCPs
- **Enforce Approved Standards & Sync Conclusions**: Follow all owner-approved security, RLS, API protection, database performance/low-cost, and 3-tier data-placement rules documented in Notion and this file. Whenever a significant architectural decision, conclusion, tooling setup, or foundation milestone is completed, update the relevant canonical Notion page(s) with verified facts (never secrets).

---

## 3. Foundational Architecture & Invariants

### Framework & Runtime
- **Next.js 16** (App Router with Turbopack).
- **React 19** & **TypeScript 5.8+** with strict mode.
- **Tailwind CSS v4** with provisional dark-slate design tokens in `src/app/globals.css`.
- **Next.js 16 Proxy Convention**: `src/proxy.ts` executes session refresh and route guards (`/dashboard` vs `/login`, `/signup`). Do not use legacy `middleware.ts`.

### Database & Tenancy Architecture (Decision D2)
- **Engine**: PostgreSQL 17 + `pgvector`.
- **Tenancy Primitives**: `public.workspaces` and `public.workspace_memberships`.
- **Row Level Security (RLS)**: Mandatory on **every** public table.
- **Access Functions**:
  - `public.is_workspace_member(workspace_id UUID)`: Used for `SELECT` queries across all workspace data.
  - `public.is_workspace_owner(workspace_id UUID)`: Used for mutating actions (`INSERT`, `UPDATE`, `DELETE`) on configuration data.
- **Function Security**: All `SECURITY DEFINER` functions must explicitly specify `SET search_path = public, auth` and revoke public execution (`REVOKE ALL ON FUNCTION ... FROM PUBLIC;`).
- **RLS Performance**: Wrap `auth.uid()` in `(select auth.uid())` inside RLS policies/helpers and index every RLS, FK, and `ORDER BY` column (`workspace_id`, `user_id`). Consider `FORCE ROW LEVEL SECURITY` on sensitive tables.
- **Zero Client Trust**: Server components, Route Handlers, and Server Actions must always resolve workspace tenancy from `getCurrentUserWorkspace()` (`src/lib/workspace.ts`) or `auth.uid()`, never trusting client-supplied workspace IDs or roles.

### Security, API Protection & Frontend/Backend Boundaries (Decision D6)
- **Zero-Secrets Policy**: Never place plaintext API keys, JWTs, or passwords in repository files, `.env.example`, logs, or documentation.
- **Credential Storage**: External credentials must be encrypted at rest using AES-256-GCM via `src/lib/crypto.ts` with a 256-bit encryption key (`INTEGRATION_TOKEN_ENCRYPTION_KEY` or `KOGSYNC_ENCRYPTION_KEY`). Production must fail closed (throw) if no key is configured.
- **Fail-Closed Auth & Input Bounds**: Every private Route Handler and Server Action must verify `supabase.auth.getUser()` and workspace membership first, validate all inputs with Zod `.max()` size bounds, and enforce rate limiting on auth, AI, and high-cost write routes.
- **Network & Headers**: Enforce strict HTTP security headers (CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`), SSRF IP/domain checks on outbound fetches, and HMAC signature verification on webhooks.
- **Frontend vs. Backend Boundary**: Never store API keys, OAuth tokens, or sensitive PII in `localStorage`/`sessionStorage`; never trust client-side role checks or `workspace_id` parameters.

### Database Performance, Low-Cost & Data Placement Rules
- **Explicit Projection & Pagination**: Never use `.select("*")` on tables with `TEXT`/`JSONB` payloads; always project needed columns, use single-trip joins/RPCs, and enforce `.limit()` / cursor pagination.
- **Deduplicate & Debounce**: Hash content with `computeContentHash()` (`src/lib/crypto.ts`) before saving or embedding to avoid duplicate storage/API costs. Debounce or batch UI writes rather than writing to PostgreSQL on every keystroke or drag event.
- **3-Tier Data Placement**:
  1. **Browser Only** (`localStorage`/`sessionStorage`/IndexedDB): Ephemeral UI state (drafts, filters, sidebar/tab state, short-lived non-sensitive UI cache). Never secrets or sensitive PII.
  2. **On-Demand API (No DB Save)**: Live external API data or transient AI steps that don't require vector search or historical persistence.
  3. **PostgreSQL (with RLS)**: Multi-tenant core records, durable user-authored data, and AES-256-GCM encrypted credentials only when server-side access is required.
### Structured Logging & UI Performance
- **Structured Logging**: Use `src/lib/logger.ts` which automatically redacts sensitive fields (`password`, `token`, `secret`, `key`, `bearer`, `cookie`).
- **Zero-Delay Menus & Popovers**:
  - Never apply `backdrop-blur-*` on full-viewport modal scrims (`fixed inset-0`) or stack multiple `backdrop-filter` layers behind popovers.
  - Omit CSS `transition` on interactive menu/dropdown item hover states so cursor movement and keyboard navigation are instantaneous.
  - Isolate search/filter input state inside `React.memo` menu subcomponents and apply `[contain:content]` on scrollable menu lists.
  - Ensure context pickers never enter an empty/unselected state (unchecking the last specific item falls back to `All`).
- **Motion, Micro-Interactions & Loading UX Standard**:
  - **Shared Primitives (`@/components/motion`)**: Use `SmoothScrollProvider`, `ScrollReveal` (`up`/`left`/`scale`), `ScrollCollapseCard`, `StaggerItem`, `ProgressBar`, `FastSpinner`, `TextShimmer`, `ShimmerSkeleton`, `IndeterminateBar`, and `ProgressChecklist` for all new views, async states, and lists.
  - **Natural Springs & Snappy Durations**: Use GPU-composited `transform`, `opacity`, and `clip-path` with `cubic-bezier(0.16, 1, 0.3, 1)` (`0.15s–0.35s` for UI; origin-aware `var(--radix-dropdown-menu-content-transform-origin)` for popovers/dropdowns; never `scale(0)`).
  - **Frequency Gate**: Never animate 100+/day keyboard-initiated actions (e.g., `CommandPalette` open/close stays 0ms instant).
  - **Diverse Loading & Data Visualization**: Prefer directional `ShimmerSkeleton` + `IndeterminateBar` over flat `animate-pulse`, `TextShimmer` for AI thinking/querying states, `FastSpinner` (`600ms`) for active tasks, and distinct chart entrances (`kogsync-chart-wipe-x`, `kogsync-chart-grow-y`, `kogsync-chart-unfold`, `kogsync-chart-bloom`, `kogsync-chart-cascade`, `kogsync-chart-kpi`).
  - **Reduced Motion**: Every new animation must include `@media (prefers-reduced-motion: reduce)` opacity-only fallbacks.
- **No Internal Stack Exposure in UI**:
  - Never expose internal database engines, security primitives, or crypto implementation details (e.g., `PostgreSQL`, `pgvector`, `Row Level Security`, `RLS`, `AES-256-GCM`, `SECURITY DEFINER`) in user-facing UI labels, descriptions, badges, or sample data. Use plain product-facing copy instead.
- **Page Width & Brand Assets**:
  - Full-page views and settings panels should use `80–90%` of the available container width (e.g., `w-[90%] max-w-6xl`) rather than narrow `max-w-2xl` columns.
  - Use official SVG logos from `public/Logos/` for integrations, AI providers, and third-party services rather than text initials.
- **No Eyebrow Pill Bubbles**:
  - Never add decorative `rounded-full` eyebrow pill/badge bubbles above page headings or hero titles.

---

## 4. Developer Verification Protocol

Before finishing any foundation or maintenance task, the following suite must be executed and achieve **Exit Code 0**:

```bash
npm run verify
# Executes: npm run typecheck && npm run lint && npm run test && npm run build
```

When database migrations or RLS policies change, also execute the SQL integration tests against local PostgreSQL:
```bash
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f supabase/tests/database_rls_integration.sql
```

### 4.1 Git, Branching, Push & Pull Request Workflow
- **Pull Before Starting:** Before starting new work or creating a branch, check `git status` and sync with `origin/main` (`git fetch origin` / `git pull --rebase` on clean `main`) so you do not build on stale code.
- **Work on Branches / Worktrees (No Direct Pushes to `main`):** Do all implementation work on a dedicated branch (`feat/...`, `fix/...`, `chore/...`) or Orca worktree. Never push directly to `main` unless the owner explicitly instructs it.
- **Verify Before Pushing:** Do not push a branch until `npm run verify` passes (Exit Code 0) and you have checked `git diff` for unintended changes or secrets.
- **Open a Pull Request for Automated Review:** Push your branch and open a Pull Request on `ByGONCA/KogSync` (or push updates to the open PR) when a slice is ready for review. Opening or pushing to a PR automatically triggers **`Ship-Gatekeeper`** (`pr_opened` / `pr_pushed`) to audit the diff and log its `SHIP` / `FIX FIRST` verdict to Notion.
- **Never Auto-Merge:** AI agents must **never** merge a Pull Request on their own. Only the owner merges PRs after reviewing `Ship-Gatekeeper`'s verdict. Merging a PR automatically triggers **`Launch-Voice`** (`pr_merged`) to draft the changelog and check Notion docs.
- **No Destructive Git Commands:** Never run `git push --force`, `git reset --hard`, or delete remote branches without explicit owner approval.

---

## 5. Curated Skills, MCP & Subagent Execution Standard

To maximize quality without wasting context, **do not load every skill or MCP indiscriminately**. Instead, select and read the relevant curated tools below **before** planning or editing code.

### 5.1 Curated Skill Selection (Read Before Making Changes)
- **KogSync Governance & Gates (Always for structural, DB, or security work)**:
  - `.agents/skills/kogsync-notion-sync/SKILL.md` — Canonical Notion workspace retrieval and governance sync.
  - `.agents/skills/kogsync-implementation-gate/SKILL.md` — Pre-implementation readiness gate, security/RLS rules, and implementation cycle.
  - `.agents/skills/kogsync-adr-and-research/SKILL.md` — Reference Briefs, ADRs, and Phase 1/2 approval gates.
- **UI, Design System & Frontend Changes**:
  - `ui-ux-pro-max` / `emil-design-eng` / `frontend-design` — Visual hierarchy, glassmorphism/theme parity, micro-interactions, and component polish.
  - `vercel-react-best-practices` & `vercel-composition-patterns` — React 19 & Next.js 16 performance and clean component composition.
  - `web-design-guidelines` & `a11y-debugging` — Semantic HTML, keyboard navigation, contrast, and accessibility compliance.
- **Database, Auth & API Security Changes**:
  - `supabase-postgres-best-practices` & `supabase-audit-rls` — PostgreSQL 17, RLS policies, indexing, and multi-tenant isolation audits.
  - `security-and-hardening`, `security-review`, `security-headers`, & `ponytail-review` — Auth/API hardening, HTTP security headers (CSP/HSTS), and connected-code quality review.
  - `cloudflare` & `cloudflare-one` — Edge security, WAF/403/52x diagnostics, and Zero Trust / SASE patterns when Cloudflare is involved.
- **Testing & Verification**:
  - `vitest` — Unit and integration testing patterns for `npm run test`.
  - `debug`, `chrome-devtools`, `webapp-testing`, `playwright-cli` — Live browser verification and debugging.

### 5.2 Curated MCP Server Usage
- **`notion`**: Always consult canonical governance pages (`Security & Compliance Policy`, `Architecture Guide`, `Project settings`, `AI Workflow`) before architectural, DB, or security changes.
- **`supabase`**: Inspect schemas, migrations, RLS advisors, and logs when working on database or auth flows.
- **`chrome-devtools`**: Inspect live rendered UI, console/network errors, cookies/auth state, and accessibility/LCP when verifying frontend changes.
- **`gitkraken`**: Inspect commit history, blame, or PR impact when diagnosing regressions.

### 5.3 Subagent Strategy (Research & Specialized Quality Audits)
- **Research First (`research` subagent)**: For any task touching multiple modules, unfamiliar areas, or requiring reading multiple `SKILL.md` files and connected call sites, launch a `research` subagent first to survey the codebase and summarize constraints before editing.
- **Create Specialized Subagents (`define_subagent`) for Complex Work**:
  - **`security-rls-auditor`** (read-only): Audits fail-closed `getUser()` checks, password re-authentication, rate limiting, Zod bounds, RLS policies, and secret redaction on auth/API/DB changes.
  - **`ui-consistency-reviewer`** (read-only): Audits unified button patterns, light/dark glassmorphism parity, density support, and accessibility across modified UI components.
- **Keep Trivial Edits Direct**: Do not spawn subagents for single-file, 1–2 step fixes where the exact target is already known.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
