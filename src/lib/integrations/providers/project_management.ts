import {
  fetchIntegrationJson,
  IntegrationApiError,
  sanitizeSourceUrl,
  stripHtmlToText,
} from "@/lib/integrations/http";
import type {
  NormalizedIntegrationItem,
  ProviderSyncContext,
  SyncBatchResult,
} from "@/lib/integrations/types";

const ASANA_ORIGIN = "https://app.asana.com";
const CLICKUP_ORIGIN = "https://api.clickup.com";
const TRELLO_ORIGIN = "https://api.trello.com";

// ── Asana ───────────────────────────────────────────────────────────────────
export async function syncAsana(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const wsRes = await fetchIntegrationJson<{
    data?: Array<{ gid?: string; name?: string }>;
  }>(`${ASANA_ORIGIN}/api/1.0/workspaces?limit=10`, {
    providerName: "Asana",
    accessToken: ctx.accessToken,
    allowedOrigins: [ASANA_ORIGIN],
  });

  const items: NormalizedIntegrationItem[] = [];
  for (const ws of (wsRes.data ?? []).slice(0, 3)) {
    if (!ws.gid) continue;
    const tasksRes = await fetchIntegrationJson<{
      data?: Array<{
        gid?: string;
        name?: string;
        notes?: string;
        completed?: boolean;
        due_on?: string | null;
        modified_at?: string;
        permalink_url?: string;
      }>;
    }>(
      `${ASANA_ORIGIN}/api/1.0/tasks?workspace=${encodeURIComponent(
        ws.gid
      )}&assignee=me&opt_fields=name,notes,completed,due_on,modified_at,permalink_url&limit=20`,
      {
        providerName: "Asana",
        accessToken: ctx.accessToken,
        allowedOrigins: [ASANA_ORIGIN],
      }
    );

    for (const t of tasksRes.data ?? []) {
      if (!t.gid) continue;
      items.push({
        externalId: t.gid,
        resourceType: "task",
        title: stripHtmlToText(t.name || "Asana Task", 500) || "Asana Task",
        excerpt:
          stripHtmlToText(
            `${t.completed ? "[Completed]" : "[Open]"}${
              t.due_on ? ` Due ${t.due_on} · ` : " · "
            }${t.notes || ws.name || ""}`,
            1200
          ) || "Asana task",
        sourceUrl: sanitizeSourceUrl(t.permalink_url),
        authorOrSender: null,
        occurredAt: t.modified_at ?? null,
        visibility: "workspace",
        metadata: { workspace: ws.name ?? null, completed: Boolean(t.completed) },
      });
    }
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── ClickUp ─────────────────────────────────────────────────────────────────
export async function syncClickUp(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const teamsRes = await fetchIntegrationJson<{
    teams?: Array<{ id?: string; name?: string }>;
  }>(`${CLICKUP_ORIGIN}/api/v2/team`, {
    providerName: "ClickUp",
    accessToken: ctx.accessToken,
    authScheme: "Raw",
    allowedOrigins: [CLICKUP_ORIGIN],
  });

  const items: NormalizedIntegrationItem[] = [];
  for (const team of (teamsRes.teams ?? []).slice(0, 3)) {
    if (!team.id) continue;
    const tasksRes = await fetchIntegrationJson<{
      tasks?: Array<{
        id?: string;
        name?: string;
        text_content?: string | null;
        description?: string | null;
        url?: string;
        date_updated?: string;
        status?: { status?: string };
        creator?: { username?: string };
      }>;
    }>(`${CLICKUP_ORIGIN}/api/v2/team/${encodeURIComponent(team.id)}/task?page=0`, {
      providerName: "ClickUp",
      accessToken: ctx.accessToken,
      authScheme: "Raw",
      allowedOrigins: [CLICKUP_ORIGIN],
    });

    for (const t of (tasksRes.tasks ?? []).slice(0, 20)) {
      if (!t.id) continue;
      const ms = t.date_updated ? Number(t.date_updated) : NaN;
      items.push({
        externalId: t.id,
        resourceType: "task",
        title: stripHtmlToText(t.name || "ClickUp Task", 500) || "ClickUp Task",
        excerpt:
          stripHtmlToText(
            `${t.status?.status ? `[${t.status.status}] ` : ""}${
              t.text_content || t.description || team.name || ""
            }`,
            1200
          ) || "ClickUp task",
        sourceUrl: sanitizeSourceUrl(t.url),
        authorOrSender: t.creator?.username ? stripHtmlToText(t.creator.username, 320) : null,
        occurredAt: Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null,
        visibility: "workspace",
        metadata: { teamName: team.name ?? null, status: t.status?.status ?? null },
      });
    }
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── Trello ──────────────────────────────────────────────────────────────────
export async function syncTrello(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const apiKey = (ctx.config.apiKey || "").trim();
  const apiToken = ctx.accessToken.trim();
  if (!apiKey || !apiToken) {
    throw new IntegrationApiError({
      message: "Trello API Key and Token are required in integration configuration.",
      status: 400,
      providerName: "Trello",
    });
  }

  const trelloAuthHeader = `OAuth oauth_consumer_key="${encodeURIComponent(
    apiKey
  )}", oauth_token="${encodeURIComponent(apiToken)}"`;

  const boards = await fetchIntegrationJson<
    Array<{ id?: string; name?: string; url?: string; dateLastActivity?: string }>
  >(`${TRELLO_ORIGIN}/1/members/me/boards?fields=name,url,dateLastActivity`, {
    providerName: "Trello",
    accessToken: "",
    allowedOrigins: [TRELLO_ORIGIN],
    headers: { Authorization: trelloAuthHeader },
  });

  const items: NormalizedIntegrationItem[] = [];
  for (const b of (Array.isArray(boards) ? boards : []).slice(0, 5)) {
    if (!b.id) continue;
    const cards = await fetchIntegrationJson<
      Array<{ id?: string; name?: string; desc?: string; url?: string; dateLastActivity?: string }>
    >(
      `${TRELLO_ORIGIN}/1/boards/${encodeURIComponent(
        b.id
      )}/cards?fields=name,desc,url,dateLastActivity`,
      {
        providerName: "Trello",
        accessToken: "",
        allowedOrigins: [TRELLO_ORIGIN],
        headers: { Authorization: trelloAuthHeader },
      }
    );

    for (const c of (Array.isArray(cards) ? cards : []).slice(0, 15)) {
      if (!c.id) continue;
      items.push({
        externalId: c.id,
        resourceType: "task",
        title: stripHtmlToText(c.name || "Trello Card", 500) || "Trello Card",
        excerpt:
          stripHtmlToText(`Board: ${b.name || "Trello"} · ${c.desc || ""}`, 1200) ||
          "Trello card",
        sourceUrl: sanitizeSourceUrl(c.url ?? b.url),
        authorOrSender: null,
        occurredAt: c.dateLastActivity ?? b.dateLastActivity ?? null,
        visibility: "workspace",
        metadata: { boardId: b.id, boardName: b.name ?? null },
      });
    }
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}
