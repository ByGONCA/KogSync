---
name: kogsync-notion-sync
description: >-
  Read, search, and update KogSync's canonical Notion workspace using the
  Targeted AI Retrieval Map, Notion MCP tools, and single-source-of-truth rules.
  Use when any task requires inspecting or updating KogSync product context,
  architecture, decisions, settings, or operational records in Notion.
---

# KogSync Notion Operations

## Scope
Governs how development and research agents interact with KogSync's Notion workspace (`KogSync — Central Knowledge & AI Intelligence Hub`) via Notion MCP.

## Trigger Conditions
- Starting a task that needs KogSync product vision, architecture, design system, security, or roadmap context.
- Recording a decision, status update, or research finding in Notion.
- Checking `Project settings` or `AI Workflow Assets` before proposing changes.

## Workflow
1. **Locate Narrowly (1-Hop Context Router — Read Only What You Need):**
   - Never dump the entire Notion workspace or run broad searches when a direct ID exists.
   - **AI Entry Point:** `KogSync AI - Workspace` (`42c02be0-ad35-8051-8cad-ce7feff04058`)
   - **Read ONLY the Domain Context subpage matching your current task first:**
     - `Security, Auth & RLS Context`: `42c02be0-ad35-8167-ad0a-cb6dbdb7763b`
     - `Architecture, DB & Code Rules Context`: `42c02be0-ad35-8102-944c-e271b077699c`
     - `UI, Design System & Motion Context`: `42c02be0-ad35-818c-80af-cb0d1f536b27`
     - `Agent Workflow, Git & MCP Context`: `42c02be0-ad35-81a7-a896-c6c472ad5480`
   - **Deep-Dive Canonical Pages (open only if the Domain Context subpage needs more detail):**
     - `KogSync Security & Compliance Policy`: `42002be0-ad35-817f-b334-d0a1ed819e34`
     - `KogSync Architecture Guide`: `42002be0-ad35-81bb-a223-ccecf620cadd`
     - `KogSync Design System Specification`: `42002be0-ad35-8159-82e5-d1e5c51988cc`
     - `Project settings`: `42002be0-ad35-8175-9941-da540ad9aca2`
     - `KogSync AI Workflow`: `42002be0-ad35-8142-8678-d601a2034844`
     - `Skills & MCPs`: `42002be0-ad35-8182-ba3a-cfb08e000825`
     - `Files & documentation`: `42002be0-ad35-8152-87cb-f8be89010ca0`
     - `Pre-Development Readiness Audit & Transition Gate`: `42402be0-ad35-8149-9879-cf0dc346b028`
     - `Product Vision & Core Objectives`: `42002be0-ad35-81ea-8697-f6e08def8852`
     - `Research & Inspiration Hub`: `42002be0-ad35-81ad-b044-e693dbd75e18`
     - Main Hub (`KogSync`): `42002be0-ad35-80b4-9ad3-eb950c536eec`
2. **Read Actual Content:**
   - Use `API-retrieve-page-markdown` to read full page content; never rely on titles or summaries alone.
   - Note: If `API-query-data-source` returns `400 invalid_request_url` on this MCP server, use `API-post-search` filtered by `object: "page"` and match `parent.database_id` instead.
3. **Update Cleanly Without Duplication:**
   - Update existing canonical pages via `API-update-page-markdown` (`update_content` for targeted edits, `replace_content` for full rewrites).
   - Add new entries to existing databases (`API-post-page`) rather than creating parallel standalone pages.
   - Link any new canonical page from `KogSync` Hub and `Files & documentation` (`42002be0-ad35-8152-87cb-f8be89010ca0`).

## Constraints
- **Facts vs. Proposals:** Clearly label unapproved ideas or proposals as `Proposed` or `Needs owner input`. Never overwrite owner-approved settings.
- **Zero Secrets:** Never write API keys, tokens, passwords, or private credentials into Notion. Document variable names and purposes only.
- **No Local `docs/`:** Never mirror Notion documentation into a local `docs/` folder in the repository.

## Validation Criteria
- Target Notion page/database update returns HTTP 200 / valid page object.
- No duplicate pages or parallel structures created.
- All referenced Notion links resolve to canonical page IDs.
