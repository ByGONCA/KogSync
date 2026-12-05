## Notion Connection & Active Governance

KogSync's canonical knowledge, architectural decisions, security rules, and project context live in Notion.

Rules:
- **Verify Connection on Every Run**: At the start of every session or task, check Notion MCP connectivity (`API-get-self` or reading a canonical page).
- **Recover or Alert Immediately**: If Notion MCP is unavailable or fails, try to diagnose/restore it through sanctioned MCP/config paths (never bypassing auth or permissions). If access still fails, **stop and tell the user immediately** so they can grant or restore Notion access.
- **Use Notion Throughout Development (Read Only What You Need)**: Start from `KogSync AI - Workspace` (`42c02be0-ad35-8051-8cad-ce7feff04058`) and read **only** the Domain Context subpage matching your task via `.agents/skills/kogsync-notion-sync/SKILL.md` (`Security, Auth & RLS Context`, `Architecture, DB & Code Rules Context`, `UI, Design System & Motion Context`, or `Agent Workflow, Git & MCP Context`). Avoid broad workspace searches; open full canonical pages only when deeper detail is required.
- **Keep Notion Synchronized**: After completing significant work, architectural conclusions, or tooling/foundation updates, update the relevant canonical Notion pages with verified facts (never secrets).
