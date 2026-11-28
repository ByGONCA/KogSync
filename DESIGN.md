# KogSync — Design System & Visual Specification

> **Status**: Living Design Specification  
> **Target Stack**: Next.js 16 (App Router + Turbopack), React 19, Tailwind CSS v4, TypeScript 5.8+, Supabase (PostgreSQL 17 + `pgvector`), Lucide React.  
> **Visual Identity**: Cool-Toned Inset-Canvas Architecture (Dark Mode & Light Mode).  
> **Audience**: Repository Owner & AI Development Agents.

---

## 1. Visual Foundations

### 1.1 Dual-Theme Surface Hierarchy & Inset-Canvas Model
KogSync uses an **inset-canvas** layout supporting both **Dark Mode** (near-black / dark-grey) and **Light Mode** (pure white / cool-alabaster). The seamless left sidebar sits directly in the outer shell frame (`--bg-canvas`), while the right-side main viewport floats as a `14px` rounded inset surface (`--bg-surface`) with a `1px` perimeter border and elevated cards (`--bg-elevated`).

#### Dark Mode Tokens (`.dark`)
| Level | CSS Token | Hex / Value | Semantic Role & Usage |
| :--- | :--- | :--- | :--- |
| **Outer Shell & Sidebar** | `--bg-canvas` / `--bg-sidebar` | `#0C0C0E` | Deep neutral carbon outer viewport frame and seamless sidebar background. |
| **Inset Main Page** | `--bg-surface` | `#141416` | Rounded (`14px`) inset main content surface floating beside the sidebar. |
| **Elevated Cards / Panels** | `--bg-elevated` | `#1C1C1F` | KPI cards, chart panels, prompt composer, modals, and popovers with subtle top-edge highlight. |
| **Border Subtle** | `--border-subtle` | `#27272B` | `1px` neutral perimeter divider on the inset page, cards, and inputs. |
| **Active Sidebar Pill** | `--nav-active-bg` | `#222226` | Active navigation pill with a `2px` `#3B82F6` left accent bar and `rgba(59, 130, 246, 0.12)` inner glow. |

#### Light Mode Tokens (`:root`)
| Level | CSS Token | Hex / Value | Semantic Role & Usage |
| :--- | :--- | :--- | :--- |
| **Outer Shell & Sidebar** | `--bg-canvas` / `--bg-sidebar` | `#F4F4F6` | Neutral alabaster outer viewport frame and seamless sidebar background. |
| **Inset Main Page** | `--bg-surface` | `#FFFFFF` | Pure white rounded (`14px`) inset main content surface. |
| **Elevated Cards / Panels** | `--bg-elevated` | `#FAFAFC` | KPI cards, chart panels, prompt composer, modals, and popovers. |
| **Border Subtle** | `--border-subtle` | `#E4E4E7` | `1px` perimeter divider on the inset page, cards, and inputs. |
| **Active Sidebar Pill** | `--nav-active-bg` | `#EAECEF` | Active navigation pill with a `2px` `#2563EB` left accent bar and `rgba(37, 99, 235, 0.08)` tint. |

*In Tailwind CSS v4 (`src/app/globals.css`), these are exposed as utilities: `bg-canvas`, `bg-sidebar`, `bg-surface`, `bg-elevated`, and `border-border-subtle`.*

---

### 1.2 Color System & Semantic Tokens

#### Cool Brand & Chart Accents (Both Modes)
- **Brand Primary (`--brand-primary`)**: `#3B82F6` (Dark) / `#2563EB` (Light) — Active sidebar left accent bar, focus rings, key brand accents. *(Note: Solid white-text primary CTA buttons use `#2563EB` to guarantee >= 4.5:1 WCAG AA contrast in both themes).*
- **AI & Memory Accent — Arctic Cyan (`--brand-accent`)**: `#22D3EE` (Dark) / `#0891B2` (Light) — `KogSync AI`, `Memory Graph`, and primary line-chart series (`Synced Chunks`).
- **Secondary Chart Accent — Iris (`--accent-iris`)**: `#818CF8` (Dark) / `#6366F1` (Light) — Paired with Arctic Cyan for high-contrast dual-series line charts (`AI Queries`).
- **Sync / Healthy Status — Mint Emerald (`--status-success`)**: `#34D399` (Dark) / `#059669` (Light) — Sync Pulse indicator dot, positive trend deltas, healthy system status.

#### Text & Foreground Hierarchy
- **Text Primary (`--text-primary` / `--color-fg-default`)**: `#F4F4F5` (Dark) / `#09090B` (Light) — Headings, active label text, metric values.
- **Text Secondary (`--text-secondary` / `--color-fg-muted`)**: `#A1A1AA` (Dark) / `#52525B` (Light) — Descriptions, breadcrumbs, inactive nav labels.
- **Text Muted (`--text-muted` / `--color-fg-subtle`)**: `#71717A` (Both Modes) — Section micro-labels (`KNOWLEDGE`, `SYSTEM`), timestamps, keyboard shortcuts, axis labels.

---

### 1.3 Typography & Text Hierarchy
- **Primary Font Stack**: `Geist` (`--font-geist-sans`, self-hosted via `next/font/google` with `display: "swap"`), falling back to `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`.
- **Monospace Stack**: `Geist Mono` (`--font-geist-mono`, self-hosted via `next/font/google`), falling back to `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` — used with `tabular-nums` for sidebar count badges, `⌘ K` keycaps, Sync Pulse counts, and diagnostic IDs.

| Element | Size | Weight | Tracking | Usage |
| :--- | :---: | :---: | :---: | :--- |
| **Page Title (H1)** | 24px (`text-2xl`) | Bold (`font-bold`) | `-0.025em` | Workspace headers, greeting hero. |
| **Section Header (H2)** | 14px (`text-sm`) | Semibold (`font-semibold`) | `0` | Card headers, chart titles, activity panels. |
| **Sidebar Micro-Labels** | 10px (`text-[10px]`) | Semibold (`font-semibold`) | `0.05em` (`tracking-wider`) | Uppercase collapsible section headers (`KNOWLEDGE`, `SYSTEM`). |
| **Numerical / Badges** | 10px–12px | Medium (`font-medium`) | `font-mono tabular-nums` | Unread counts, keyboard shortcuts, Sync Pulse metrics. |

---

### 1.4 Iconography Standards
- **Library**: `lucide-react` (tree-shaken via `optimizePackageImports` in `next.config.ts`).
- **Stroke Width**: Uniform `1.5px` (`strokeWidth={1.5}`) for crisp monochrome navigation icons.
- **Color Discipline**: Inactive sidebar icons remain monochrome (`text-fg-subtle`); brand/cyan accents are reserved strictly for the active nav item, `KogSync AI`, and `Memory Graph`.

---

## 2. Layout & Shell Architecture

### 2.1 Inset-Canvas Shell (`DashboardShell.tsx`)
- **Outer Frame**: `h-screen w-full overflow-hidden bg-canvas` (`#09090B` dark / `#F4F5F7` light).
- **Left Sidebar (`VelaSidebar.tsx`)**:
  - Seamless background (`bg-sidebar`), `244px` expanded / `60px` collapsed icon rail.
  - Top: Workspace switcher + collapse icon, followed by recessed `Search` (`⌘ K`) command trigger.
  - Primary section (no header): `KogSync AI`, `Overview`, `Inbox` (count badge).
  - Collapsible `KNOWLEDGE`: `Notes & Docs`, `Memory Graph`, `Collections`.
  - Collapsible `SYSTEM`: `Automations` (navigation only), `Analytics`.
  - Bottom utilities: `Integrations`, `Settings`, quiet 1-line **Sync Pulse** strip (`1,284 notes indexed` opening System Health), and single-line user profile row (`...` menu with Dark/Light mode switch).
- **Right Inset Page**: `rounded-[14px] border border-border-subtle bg-surface` with `8px–10px` outer margin (`p-2 md:p-2.5`).
- **Top Bar (`TopBar.tsx`)**: Breadcrumb matching active section/sub-view, primary `Quick Chat` CTA, `Share`, Sun/Moon theme toggle, Help `?`, and scoped horizontal sub-tabs for the active section only.

---

## 3. UI & Engineering Guardrails

1. **Zero Client Trust**: UI components never accept an untrusted client `workspace_id`. All server queries resolve tenancy via `getCurrentUserWorkspace()`.
2. **Separation of Concerns**: Infrastructure/RLS diagnostics and copyable IDs live in the dedicated **Settings & System Health** view (`SettingsHealthView.tsx`), keeping the main Overview focused on user-facing metrics, charts, and activity.
3. **Dual-Theme Parity**: Every custom surface, border, chart series, and brand logo (`KogSync_mark_white_64.webp` / `KogSync_mark_64.webp`) adapts cleanly between Dark Mode and Light Mode without hydration flicker.
4. **WCAG 2.1 AA Compliance**: Text contrast >= 4.5:1, interactive focus rings on all controls, and `prefers-reduced-motion` respected.

---

## 4. Verification Checklist for UI PRs

- [ ] Conforms to the Dual-Theme Inset-Canvas token hierarchy (`bg-canvas` -> `bg-surface` -> `bg-elevated`).
- [ ] Line-chart series use high-contrast Arctic Cyan (`var(--brand-accent)`) vs. Iris (`var(--accent-iris)`).
- [ ] Text and button contrast meets WCAG 2.1 AA (>= 4.5:1).
- [ ] Verified in both Dark Mode and Light Mode.
- [ ] `npm run verify` passes with Exit Code 0.
