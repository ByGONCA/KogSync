---
name: kogsync-implementation-gate
description: >-
  Enforce KogSync's pre-implementation readiness gate, security/RLS rules,
  8-step implementation cycle, and Notion handoff protocol. Use when planning
  or executing any repository change, feature slice, or infrastructure setup.
---

# KogSync Implementation & Security Gate

## Scope
Bridges KogSync's Notion governance with repository execution (`ByGONCA/KogSync`), ensuring no code is written out of phase and every change satisfies security, RLS, and documentation-sync rules.

## Trigger Conditions
- Before initializing the repository, adding dependencies, creating database migrations, or implementing any feature.
- During code review, verification, and post-task documentation handoff.

## Workflow
1. **Pre-Flight Gate Check:**
   - Verify phase status in `Pre-Development Readiness Audit & Transition Gate` (`42402be0-ad35-8149-9879-cf0dc346b028`). If a blocking decision (e.g., `ADR-001` approval, v1 connector scope, RLS model) is unresolved for the requested task, stop and report the blocker.
   - Confirm relevant `Project settings` are `Approved` / `Active` (not `Needs owner input`).
2. **Execute 8-Step Cycle:**
   - Follow `Implementation workflow` (`42002be0-ad35-81bf-8e49-f282830625ab`): **Scope → Inspect → Plan → Implement → Verify → Review → Document → Handoff**.
3. **Security & Repository Hygiene Checks:**
   - **Zero Secrets:** Confirm no `.env`, API keys, or tokens are staged or committed; only `.env.example` names/purposes are documented.
   - **Mandatory RLS:** Every new Supabase table must enable Row-Level Security (`ENABLE ROW LEVEL SECURITY`) with explicit tenant-isolation policies. Never use `SUPABASE_SERVICE_ROLE_KEY` in client code or public routes.
   - **No Local `docs/`:** Keep all specifications, ADRs, and architecture notes in Notion, never in a local `docs/` directory.
4. **Verify & Handoff:**
   - Run actual verification commands (`typecheck`, `lint`, `test`, etc. once configured) and report exact observed outputs.
   - Update relevant Notion status/inventory (`AI Workflow Assets`, `Project Management`) only from verified results.

## Constraints
- Never claim a check passed unless it was run after the final edit.
- Never silently change owner-controlled settings or bypass RLS for convenience.

## Validation Criteria
- Pre-flight gate confirmed for the task's scope.
- Diff inspected for secrets, unintended files, `docs/` creation, and missing RLS policies.
- Handoff report follows `Implementation workflow` format (`Outcome`, `Files`, `Verification`, `Documentation`, `Risks / follow-ups`).
