## Notion Connection & Active Governance

KogSync's canonical knowledge, architectural decisions, security rules, and project context live in Notion.

Rules:
- **Verify Connection on Every Run**: At the start of every session or task, check Notion MCP connectivity (`API-get-self` or reading a canonical page).
- **Recover or Alert Immediately**: If Notion MCP is unavailable or fails, try to diagnose/restore it through sanctioned MCP/config paths (never bypassing auth or permissions). If access still fails, **stop and tell the user immediately** so they can grant or restore Notion access.
- **Use Notion Throughout Development**: Read the relevant canonical pages via `.agents/skills/kogsync-notion-sync/SKILL.md` before planning or making architectural, security, database, or foundation changes.
- **Keep Notion Synchronized**: After completing significant work, architectural conclusions, or tooling/foundation updates, update the relevant canonical Notion pages with verified facts (never secrets).
