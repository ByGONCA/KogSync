---
name: kogsync-adr-and-research
description: >-
  Capture visual/UX references using KogSync's Reference Brief standard, draft
  or update Architecture Decision Records (ADRs), and enforce Phase 1/Phase 2
  approval gates. Use when evaluating inspirations, proposing technical or
  design decisions, or checking readiness to exit Research & Discovery.
---

# KogSync Research, Reference Briefs & ADR Workflow

## Scope
Standardizes how KogSync research inspirations, visual references, and architectural decisions are documented and promoted from `Inspiration` / `Proposed` to `Approved`.

## Trigger Conditions
- Adding or reviewing a UI/UX, workflow, or competitor reference in `Research & Inspiration Hub`.
- Drafting or updating an ADR (e.g., `ADR-001`, `ADR-002`, `ADR-003+`) in `Central Knowledge Vault`.
- Evaluating whether a proposed decision requires explicit Project Owner sign-off.

## Workflow
1. **Research & Visual References (ADR-002 Standard):**
   - Create entries in `Central Knowledge Vault` (`42002be0-ad35-8181-8058-ef77f3eb3f6f`) using the `[Template] Reference Brief` (`42002be0-ad35-81d6-874e-e8178610a2f5`) structure.
   - Always include **What to Adapt** and **What NOT to Copy** (never copy external brand colors or inaccessible patterns).
   - **Image Fallback Rule:** Notion-uploaded images use temporary S3 URLs (1-hour expiry). Always write a 1–2 sentence text description of layout, hierarchy, and interactions in Sections 2 and 5 so text-only agents retain full context.
   - Enforce lifecycle status: `Inspiration` → `Under Review` → `Approved Direction` / `Rejected` / `Implemented`. Never treat `Inspiration` as a requirement.
2. **Architecture Decision Records (ADRs):**
   - Check existing ADRs and `Pre-Development Readiness Audit & Transition Gate` (`42402be0-ad35-8149-9879-cf0dc346b028`) before proposing a new one.
   - Every new ADR must state: `Status` (`Proposed` until owner approves), `Context`, `Options Considered`, `Decision & Rationale`, and `Consequences`.
   - Update `Project settings register` (`42002be0-ad35-81a7-9905-fcf56e896b75`) if the decision affects brand, stack, security, or agent rules.

## Constraints
- **Respect the Development Freeze:** While KogSync is in Research & Discovery, do not scaffold application code or install product dependencies unless the owner has explicitly cleared the transition gate.
- **Owner Approval Required:** Never mark `Proposed` stack, brand colors, or security policies as `Approved` without explicit owner confirmation.

## Validation Criteria
- Reference briefs include source URL, text description of visuals, `What NOT to Copy`, and accurate lifecycle status.
- ADRs clearly separate confirmed decisions from `Proposed` recommendations.
