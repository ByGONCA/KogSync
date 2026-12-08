import { INTEGRATION_BY_ID } from "@/lib/integrations/catalog";
import {
  fetchIntegrationJson,
  IntegrationApiError,
  sanitizeSourceUrl,
  stripHtmlToText,
} from "@/lib/integrations/http";
import type { CalendarProviderId, UnifiedCalendarItem } from "@/lib/calendar/types";

const GOOGLEAPIS_ORIGIN = "https://www.googleapis.com";
const MEET_ORIGIN = "https://meet.googleapis.com";
const GRAPH_ORIGIN = "https://graph.microsoft.com";
const ZOOM_ORIGIN = "https://api.zoom.us";
const ASANA_ORIGIN = "https://app.asana.com";
const CLICKUP_ORIGIN = "https://api.clickup.com";
const TRELLO_ORIGIN = "https://api.trello.com";
const LINEAR_ORIGIN = "https://api.linear.app";
const ATLASSIAN_ORIGIN = "https://api.atlassian.com";
const GITHUB_ORIGIN = "https://api.github.com";
const GITLAB_ORIGIN = "https://gitlab.com";

export interface LiveProviderFetchContext {
  providerId: CalendarProviderId;
  accessToken: string;
  authType?: string;
  config: Record<string, string>;
  windowStartIso: string;
  windowEndIso: string;
}

function getProviderMeta(providerId: CalendarProviderId) {
  const item = INTEGRATION_BY_ID.get(providerId);
  return {
    providerName: item?.name ?? providerId,
    providerLogoSrc: item?.logoSrc ?? null,
    providerDarkInvert: item?.darkInvert,
  };
}

function isWithinWindow(iso: string | null, startMs: number, endMs: number): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return ms >= startMs && ms <= endMs;
}

function normalizeDateOnlyToIso(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return `${dateStr}T09:00:00.000Z`;
  }
  const ms = Date.parse(dateStr);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

async function fetchGoogleCalendarLive(
  ctx: LiveProviderFetchContext
): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("google-calendar");
  const u = new URL(`${GOOGLEAPIS_ORIGIN}/calendar/v3/calendars/primary/events`);
  u.searchParams.set("singleEvents", "true");
  u.searchParams.set("orderBy", "startTime");
  u.searchParams.set("maxResults", "100");
  u.searchParams.set("timeMin", ctx.windowStartIso);
  u.searchParams.set("timeMax", ctx.windowEndIso);

  const res = await fetchIntegrationJson<{
    items?: Array<{
      id?: string;
      status?: string;
      summary?: string;
      description?: string;
      htmlLink?: string;
      hangoutLink?: string;
      location?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      organizer?: { displayName?: string; email?: string };
    }>;
  }>(u.toString(), {
    providerName: "Google Calendar",
    accessToken: ctx.accessToken,
    allowedOrigins: [GOOGLEAPIS_ORIGIN],
  });

  const out: UnifiedCalendarItem[] = [];
  for (const ev of res.items ?? []) {
    if (!ev.id || ev.status === "cancelled") continue;
    const allDay = Boolean(ev.start?.date && !ev.start?.dateTime);
    const startAt = ev.start?.dateTime ?? (ev.start?.date ? `${ev.start.date}T00:00:00.000Z` : null);
    if (!startAt) continue;
    const endAt = ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T23:59:59.000Z` : null);

    out.push({
      id: `google-calendar:${ev.id}`,
      externalId: ev.id,
      source: "google-calendar",
      kind: ev.hangoutLink ? "meeting" : "event",
      title: stripHtmlToText(ev.summary || "Calendar Event", 300) || "Calendar Event",
      description: stripHtmlToText(ev.description || "", 1200),
      startAt,
      endAt,
      allDay,
      location: ev.location ? stripHtmlToText(ev.location, 240) : null,
      meetingUrl: sanitizeSourceUrl(ev.hangoutLink),
      sourceUrl: sanitizeSourceUrl(ev.htmlLink),
      organizer: ev.organizer?.displayName || ev.organizer?.email || null,
      status: ev.status ?? "confirmed",
      completed: false,
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchOutlookCalendarLive(
  ctx: LiveProviderFetchContext
): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("outlook-calendar");
  const u = new URL(`${GRAPH_ORIGIN}/v1.0/me/calendarView`);
  u.searchParams.set("startDateTime", ctx.windowStartIso);
  u.searchParams.set("endDateTime", ctx.windowEndIso);
  u.searchParams.set(
    "$select",
    "id,subject,bodyPreview,start,end,isAllDay,organizer,location,isOnlineMeeting,onlineMeetingUrl,onlineMeeting,webLink"
  );
  u.searchParams.set("$orderby", "start/dateTime");
  u.searchParams.set("$top", "100");

  const res = await fetchIntegrationJson<{
    value?: Array<{
      id?: string;
      subject?: string;
      bodyPreview?: string;
      webLink?: string;
      isAllDay?: boolean;
      start?: { dateTime?: string };
      end?: { dateTime?: string };
      organizer?: { emailAddress?: { name?: string; address?: string } };
      location?: { displayName?: string };
      isOnlineMeeting?: boolean;
      onlineMeetingUrl?: string;
      onlineMeeting?: { joinUrl?: string };
    }>;
  }>(u.toString(), {
    providerName: "Outlook Calendar",
    accessToken: ctx.accessToken,
    allowedOrigins: [GRAPH_ORIGIN],
    headers: { Prefer: 'outlook.timezone="UTC"' },
  });

  const out: UnifiedCalendarItem[] = [];
  for (const ev of res.value ?? []) {
    if (!ev.id || !ev.start?.dateTime) continue;
    const startAt = `${ev.start.dateTime.replace(/Z$/, "")}Z`;
    const endAt = ev.end?.dateTime ? `${ev.end.dateTime.replace(/Z$/, "")}Z` : null;
    const joinUrl = ev.onlineMeeting?.joinUrl || ev.onlineMeetingUrl || null;

    out.push({
      id: `outlook-calendar:${ev.id}`,
      externalId: ev.id,
      source: "outlook-calendar",
      kind: ev.isOnlineMeeting ? "meeting" : "event",
      title: stripHtmlToText(ev.subject || "Calendar Event", 300) || "Calendar Event",
      description: stripHtmlToText(ev.bodyPreview || "", 1200),
      startAt,
      endAt,
      allDay: Boolean(ev.isAllDay),
      location: ev.location?.displayName ? stripHtmlToText(ev.location.displayName, 240) : null,
      meetingUrl: sanitizeSourceUrl(joinUrl),
      sourceUrl: sanitizeSourceUrl(ev.webLink),
      organizer:
        ev.organizer?.emailAddress?.name || ev.organizer?.emailAddress?.address || null,
      status: "confirmed",
      completed: false,
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchGoogleMeetLive(
  ctx: LiveProviderFetchContext
): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("google-meet");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const res = await fetchIntegrationJson<{
    conferenceRecords?: Array<{
      name?: string;
      startTime?: string;
      endTime?: string;
      space?: string;
    }>;
  }>(`${MEET_ORIGIN}/v2/conferenceRecords?pageSize=25`, {
    providerName: "Google Meet",
    accessToken: ctx.accessToken,
    allowedOrigins: [MEET_ORIGIN],
  });

  const out: UnifiedCalendarItem[] = [];
  for (const rec of res.conferenceRecords ?? []) {
    if (!rec.name || !rec.startTime) continue;
    if (!isWithinWindow(rec.startTime, startMs, endMs)) continue;
    out.push({
      id: `google-meet:${rec.name}`,
      externalId: rec.name,
      source: "google-meet",
      kind: "meeting",
      title: "Google Meet Session",
      description: rec.space ? `Space: ${rec.space}` : "Google Meet conference",
      startAt: rec.startTime,
      endAt: rec.endTime ?? null,
      allDay: false,
      location: "Google Meet",
      meetingUrl: null,
      sourceUrl: null,
      organizer: null,
      status: rec.endTime ? "completed" : "active",
      completed: Boolean(rec.endTime),
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchZoomLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("zoom");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const res = await fetchIntegrationJson<{
    meetings?: Array<{
      id?: number;
      topic?: string;
      start_time?: string;
      duration?: number;
      join_url?: string;
      agenda?: string;
    }>;
  }>(`${ZOOM_ORIGIN}/v2/users/me/meetings?type=upcoming&page_size=30`, {
    providerName: "Zoom",
    accessToken: ctx.accessToken,
    allowedOrigins: [ZOOM_ORIGIN],
  });

  const out: UnifiedCalendarItem[] = [];
  for (const m of res.meetings ?? []) {
    if (!m.id || !m.start_time) continue;
    if (!isWithinWindow(m.start_time, startMs, endMs)) continue;
    const durationMs = (m.duration ?? 30) * 60_000;
    const endAt = new Date(Date.parse(m.start_time) + durationMs).toISOString();
    out.push({
      id: `zoom:${m.id}`,
      externalId: String(m.id),
      source: "zoom",
      kind: "meeting",
      title: stripHtmlToText(m.topic || "Zoom Meeting", 300) || "Zoom Meeting",
      description: stripHtmlToText(m.agenda || "", 1200),
      startAt: m.start_time,
      endAt,
      allDay: false,
      location: "Zoom",
      meetingUrl: sanitizeSourceUrl(m.join_url),
      sourceUrl: sanitizeSourceUrl(m.join_url),
      organizer: null,
      status: "scheduled",
      completed: false,
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchAsanaLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("asana");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const wsRes = await fetchIntegrationJson<{
    data?: Array<{ gid?: string; name?: string }>;
  }>(`${ASANA_ORIGIN}/api/1.0/workspaces?limit=5`, {
    providerName: "Asana",
    accessToken: ctx.accessToken,
    allowedOrigins: [ASANA_ORIGIN],
  });

  const out: UnifiedCalendarItem[] = [];
  for (const ws of (wsRes.data ?? []).slice(0, 3)) {
    if (!ws.gid) continue;
    const tasksRes = await fetchIntegrationJson<{
      data?: Array<{
        gid?: string;
        name?: string;
        notes?: string;
        completed?: boolean;
        due_on?: string | null;
        due_at?: string | null;
        modified_at?: string;
        permalink_url?: string;
      }>;
    }>(
      `${ASANA_ORIGIN}/api/1.0/tasks?workspace=${encodeURIComponent(
        ws.gid
      )}&assignee=me&opt_fields=name,notes,completed,due_on,due_at,modified_at,permalink_url&limit=35`,
      {
        providerName: "Asana",
        accessToken: ctx.accessToken,
        allowedOrigins: [ASANA_ORIGIN],
      }
    );

    for (const t of tasksRes.data ?? []) {
      if (!t.gid) continue;
      const allDay = Boolean(t.due_on && !t.due_at);
      const startAt =
        t.due_at ??
        normalizeDateOnlyToIso(t.due_on) ??
        normalizeDateOnlyToIso(t.modified_at);
      if (!startAt || !isWithinWindow(startAt, startMs, endMs)) continue;

      out.push({
        id: `asana:${t.gid}`,
        externalId: t.gid,
        source: "asana",
        kind: "task",
        title: stripHtmlToText(t.name || "Asana Task", 300) || "Asana Task",
        description: stripHtmlToText(t.notes || ws.name || "", 1200),
        startAt,
        endAt: null,
        allDay,
        location: ws.name ?? null,
        meetingUrl: null,
        sourceUrl: sanitizeSourceUrl(t.permalink_url),
        organizer: null,
        status: t.completed ? "completed" : "open",
        completed: Boolean(t.completed),
        editable: false,
        ...meta,
      });
    }
  }
  return out;
}

async function fetchClickUpLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("clickup");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const teamsRes = await fetchIntegrationJson<{
    teams?: Array<{ id?: string; name?: string }>;
  }>(`${CLICKUP_ORIGIN}/api/v2/team`, {
    providerName: "ClickUp",
    accessToken: ctx.accessToken,
    authScheme: "Raw",
    allowedOrigins: [CLICKUP_ORIGIN],
  });

  const out: UnifiedCalendarItem[] = [];
  for (const team of (teamsRes.teams ?? []).slice(0, 3)) {
    if (!team.id) continue;
    const tasksRes = await fetchIntegrationJson<{
      tasks?: Array<{
        id?: string;
        name?: string;
        text_content?: string | null;
        description?: string | null;
        url?: string;
        due_date?: string | null;
        date_updated?: string;
        status?: { status?: string; type?: string };
        creator?: { username?: string };
      }>;
    }>(`${CLICKUP_ORIGIN}/api/v2/team/${encodeURIComponent(team.id)}/task?page=0`, {
      providerName: "ClickUp",
      accessToken: ctx.accessToken,
      authScheme: "Raw",
      allowedOrigins: [CLICKUP_ORIGIN],
    });

    for (const t of (tasksRes.tasks ?? []).slice(0, 30)) {
      if (!t.id) continue;
      const rawMs = Number(t.due_date || t.date_updated || NaN);
      if (!Number.isFinite(rawMs) || rawMs <= 0) continue;
      const startAt = new Date(rawMs).toISOString();
      if (!isWithinWindow(startAt, startMs, endMs)) continue;

      const statusText = t.status?.status ?? "open";
      const completed = t.status?.type === "closed" || statusText.toLowerCase() === "complete";
      out.push({
        id: `clickup:${t.id}`,
        externalId: t.id,
        source: "clickup",
        kind: "task",
        title: stripHtmlToText(t.name || "ClickUp Task", 300) || "ClickUp Task",
        description: stripHtmlToText(t.text_content || t.description || "", 1200),
        startAt,
        endAt: null,
        allDay: Boolean(t.due_date),
        location: team.name ?? null,
        meetingUrl: null,
        sourceUrl: sanitizeSourceUrl(t.url),
        organizer: t.creator?.username ? stripHtmlToText(t.creator.username, 160) : null,
        status: statusText,
        completed,
        editable: false,
        ...meta,
      });
    }
  }
  return out;
}

async function fetchTrelloLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("trello");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);
  const apiKey = (ctx.config.apiKey || "").trim();
  const apiToken = ctx.accessToken.trim();
  if (!apiKey || !apiToken) return [];

  const trelloAuthHeader = `OAuth oauth_consumer_key="${encodeURIComponent(
    apiKey
  )}", oauth_token="${encodeURIComponent(apiToken)}"`;

  const boards = await fetchIntegrationJson<
    Array<{ id?: string; name?: string; url?: string }>
  >(`${TRELLO_ORIGIN}/1/members/me/boards?fields=name,url`, {
    providerName: "Trello",
    accessToken: "",
    allowedOrigins: [TRELLO_ORIGIN],
    headers: { Authorization: trelloAuthHeader },
  });

  const out: UnifiedCalendarItem[] = [];
  for (const b of (Array.isArray(boards) ? boards : []).slice(0, 5)) {
    if (!b.id) continue;
    const cards = await fetchIntegrationJson<
      Array<{
        id?: string;
        name?: string;
        desc?: string;
        url?: string;
        due?: string | null;
        dueComplete?: boolean;
        dateLastActivity?: string;
      }>
    >(
      `${TRELLO_ORIGIN}/1/boards/${encodeURIComponent(
        b.id
      )}/cards?fields=name,desc,url,due,dueComplete,dateLastActivity`,
      {
        providerName: "Trello",
        accessToken: "",
        allowedOrigins: [TRELLO_ORIGIN],
        headers: { Authorization: trelloAuthHeader },
      }
    );

    for (const c of (Array.isArray(cards) ? cards : []).slice(0, 20)) {
      if (!c.id) continue;
      const startAt = normalizeDateOnlyToIso(c.due ?? c.dateLastActivity);
      if (!startAt || !isWithinWindow(startAt, startMs, endMs)) continue;

      out.push({
        id: `trello:${c.id}`,
        externalId: c.id,
        source: "trello",
        kind: "task",
        title: stripHtmlToText(c.name || "Trello Card", 300) || "Trello Card",
        description: stripHtmlToText(c.desc || "", 1200),
        startAt,
        endAt: null,
        allDay: Boolean(c.due),
        location: b.name ?? null,
        meetingUrl: null,
        sourceUrl: sanitizeSourceUrl(c.url ?? b.url),
        organizer: null,
        status: c.dueComplete ? "completed" : "open",
        completed: Boolean(c.dueComplete),
        editable: false,
        ...meta,
      });
    }
  }
  return out;
}

async function fetchLinearLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("linear");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);
  const cleanToken = ctx.accessToken.startsWith("Bearer ")
    ? ctx.accessToken.slice(7)
    : ctx.accessToken;
  const isApiKey = ctx.authType === "api_key" || cleanToken.startsWith("lin_api_");

  const query = `query KogSyncCalendarIssues {
    viewer {
      name
      assignedIssues(first: 40, orderBy: updatedAt) {
        nodes {
          id
          identifier
          title
          description
          url
          dueDate
          updatedAt
          state { name type }
          team { key name }
        }
      }
    }
  }`;

  const res = await fetchIntegrationJson<{
    data?: {
      viewer?: {
        name?: string;
        assignedIssues?: {
          nodes?: Array<{
            id?: string;
            identifier?: string;
            title?: string;
            description?: string | null;
            url?: string;
            dueDate?: string | null;
            updatedAt?: string;
            state?: { name?: string; type?: string };
            team?: { key?: string; name?: string };
          }>;
        };
      };
    };
  }>(`${LINEAR_ORIGIN}/graphql`, {
    providerName: "Linear",
    accessToken: cleanToken,
    authScheme: isApiKey ? "Raw" : "Bearer",
    allowedOrigins: [LINEAR_ORIGIN],
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });

  const out: UnifiedCalendarItem[] = [];
  for (const node of res.data?.viewer?.assignedIssues?.nodes ?? []) {
    if (!node.id) continue;
    const startAt = normalizeDateOnlyToIso(node.dueDate ?? node.updatedAt);
    if (!startAt || !isWithinWindow(startAt, startMs, endMs)) continue;

    const stateType = node.state?.type ?? "";
    const completed = stateType === "completed" || stateType === "canceled";
    out.push({
      id: `linear:${node.id}`,
      externalId: node.id,
      source: "linear",
      kind: "issue",
      title: stripHtmlToText(
        `${node.identifier ? `[${node.identifier}] ` : ""}${node.title || "Linear Issue"}`,
        300
      ),
      description: stripHtmlToText(node.description || "", 1200),
      startAt,
      endAt: null,
      allDay: Boolean(node.dueDate),
      location: node.team?.name ?? null,
      meetingUrl: null,
      sourceUrl: sanitizeSourceUrl(node.url),
      organizer: res.data?.viewer?.name ? stripHtmlToText(res.data.viewer.name, 160) : null,
      status: node.state?.name ?? null,
      completed,
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchJiraLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("jira");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const resources = await fetchIntegrationJson<
    Array<{ id?: string; url?: string; name?: string }>
  >(`${ATLASSIAN_ORIGIN}/oauth/token/accessible-resources`, {
    providerName: "Jira",
    accessToken: ctx.accessToken,
    allowedOrigins: [ATLASSIAN_ORIGIN],
  });

  const site = (Array.isArray(resources) ? resources : []).find((r) => r.id);
  if (!site?.id) return [];

  const searchRes = await fetchIntegrationJson<{
    issues?: Array<{
      id?: string;
      key?: string;
      fields?: {
        summary?: string;
        duedate?: string | null;
        updated?: string;
        status?: { name?: string; statusCategory?: { key?: string } };
      };
    }>;
  }>(
    `${ATLASSIAN_ORIGIN}/ex/jira/${encodeURIComponent(
      site.id
    )}/rest/api/3/search/jql?jql=${encodeURIComponent(
      "assignee = currentUser() ORDER BY updated DESC"
    )}&fields=summary,status,duedate,updated&maxResults=30`,
    {
      providerName: "Jira",
      accessToken: ctx.accessToken,
      allowedOrigins: [ATLASSIAN_ORIGIN],
    }
  );

  const out: UnifiedCalendarItem[] = [];
  for (const iss of searchRes.issues ?? []) {
    if (!iss.id) continue;
    const startAt = normalizeDateOnlyToIso(iss.fields?.duedate ?? iss.fields?.updated);
    if (!startAt || !isWithinWindow(startAt, startMs, endMs)) continue;

    const catKey = iss.fields?.status?.statusCategory?.key;
    out.push({
      id: `jira:${iss.id}`,
      externalId: iss.id,
      source: "jira",
      kind: "issue",
      title: stripHtmlToText(
        `${iss.key ? `[${iss.key}] ` : ""}${iss.fields?.summary || "Jira Issue"}`,
        300
      ),
      description: "",
      startAt,
      endAt: null,
      allDay: Boolean(iss.fields?.duedate),
      location: site.name ?? null,
      meetingUrl: null,
      sourceUrl: sanitizeSourceUrl(
        site.url && iss.key ? `${site.url.replace(/\/$/, "")}/browse/${iss.key}` : site.url
      ),
      organizer: null,
      status: iss.fields?.status?.name ?? null,
      completed: catKey === "done",
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchGitHubLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("github");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const issues = await fetchIntegrationJson<
    Array<{
      id?: number;
      number?: number;
      title?: string;
      body?: string | null;
      html_url?: string;
      updated_at?: string;
      state?: string;
      user?: { login?: string };
      repository?: { full_name?: string };
    }>
  >(`${GITHUB_ORIGIN}/issues?filter=assigned&per_page=25`, {
    providerName: "GitHub",
    accessToken: ctx.accessToken,
    allowedOrigins: [GITHUB_ORIGIN],
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "KogSync-Calendar",
    },
  });

  const out: UnifiedCalendarItem[] = [];
  for (const iss of Array.isArray(issues) ? issues : []) {
    if (!iss.id || !iss.updated_at) continue;
    if (!isWithinWindow(iss.updated_at, startMs, endMs)) continue;
    out.push({
      id: `github:${iss.id}`,
      externalId: String(iss.id),
      source: "github",
      kind: "issue",
      title: stripHtmlToText(`#${iss.number ?? ""} ${iss.title || "GitHub Issue"}`.trim(), 300),
      description: stripHtmlToText(iss.body || "", 1200),
      startAt: iss.updated_at,
      endAt: null,
      allDay: true,
      location: iss.repository?.full_name ?? null,
      meetingUrl: null,
      sourceUrl: sanitizeSourceUrl(iss.html_url),
      organizer: iss.user?.login ?? null,
      status: iss.state ?? "open",
      completed: iss.state === "closed",
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchGitLabLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("gitlab");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const issues = await fetchIntegrationJson<
    Array<{
      id?: number;
      iid?: number;
      title?: string;
      description?: string | null;
      web_url?: string;
      due_date?: string | null;
      updated_at?: string;
      state?: string;
      author?: { name?: string };
    }>
  >(`${GITLAB_ORIGIN}/api/v4/issues?scope=assigned_to_me&per_page=25`, {
    providerName: "GitLab",
    accessToken: ctx.accessToken,
    allowedOrigins: [GITLAB_ORIGIN],
  });

  const out: UnifiedCalendarItem[] = [];
  for (const iss of Array.isArray(issues) ? issues : []) {
    if (!iss.id) continue;
    const startAt = normalizeDateOnlyToIso(iss.due_date ?? iss.updated_at);
    if (!startAt || !isWithinWindow(startAt, startMs, endMs)) continue;
    out.push({
      id: `gitlab:${iss.id}`,
      externalId: String(iss.id),
      source: "gitlab",
      kind: "issue",
      title: stripHtmlToText(`#${iss.iid ?? iss.id} ${iss.title || "GitLab Issue"}`, 300),
      description: stripHtmlToText(iss.description || "", 1200),
      startAt,
      endAt: null,
      allDay: Boolean(iss.due_date),
      location: null,
      meetingUrl: null,
      sourceUrl: sanitizeSourceUrl(iss.web_url),
      organizer: iss.author?.name ? stripHtmlToText(iss.author.name, 160) : null,
      status: iss.state ?? "opened",
      completed: iss.state === "closed",
      editable: false,
      ...meta,
    });
  }
  return out;
}

async function fetchTeamsLive(ctx: LiveProviderFetchContext): Promise<UnifiedCalendarItem[]> {
  const meta = getProviderMeta("microsoft-teams");
  const startMs = Date.parse(ctx.windowStartIso);
  const endMs = Date.parse(ctx.windowEndIso);

  const chatsRes = await fetchIntegrationJson<{
    value?: Array<{
      id?: string;
      topic?: string | null;
      webUrl?: string;
      lastUpdatedDateTime?: string;
      lastMessagePreview?: {
        body?: { content?: string };
        createdDateTime?: string;
        from?: { user?: { displayName?: string } };
      };
    }>;
  }>(`${GRAPH_ORIGIN}/v1.0/me/chats?$expand=lastMessagePreview&$top=15`, {
    providerName: "Microsoft Teams",
    accessToken: ctx.accessToken,
    allowedOrigins: [GRAPH_ORIGIN],
  });

  const out: UnifiedCalendarItem[] = [];
  for (const c of chatsRes.value ?? []) {
    if (!c.id) continue;
    const ts = c.lastMessagePreview?.createdDateTime ?? c.lastUpdatedDateTime ?? null;
    if (!ts || !isWithinWindow(ts, startMs, endMs)) continue;
    out.push({
      id: `microsoft-teams:${c.id}`,
      externalId: c.id,
      source: "microsoft-teams",
      kind: "meeting",
      title: stripHtmlToText(c.topic || "Teams Chat", 300) || "Teams Chat",
      description: stripHtmlToText(c.lastMessagePreview?.body?.content || "", 1200),
      startAt: ts,
      endAt: null,
      allDay: false,
      location: "Microsoft Teams",
      meetingUrl: sanitizeSourceUrl(c.webUrl),
      sourceUrl: sanitizeSourceUrl(c.webUrl),
      organizer: c.lastMessagePreview?.from?.user?.displayName ?? null,
      status: null,
      completed: false,
      editable: false,
      ...meta,
    });
  }
  return out;
}

const LIVE_FETCHERS: Record<
  CalendarProviderId,
  (ctx: LiveProviderFetchContext) => Promise<UnifiedCalendarItem[]>
> = {
  "google-calendar": fetchGoogleCalendarLive,
  "outlook-calendar": fetchOutlookCalendarLive,
  "google-meet": fetchGoogleMeetLive,
  zoom: fetchZoomLive,
  "microsoft-teams": fetchTeamsLive,
  asana: fetchAsanaLive,
  clickup: fetchClickUpLive,
  trello: fetchTrelloLive,
  linear: fetchLinearLive,
  jira: fetchJiraLive,
  github: fetchGitHubLive,
  gitlab: fetchGitLabLive,
};

export async function fetchCalendarItemsForProvider(
  ctx: LiveProviderFetchContext
): Promise<UnifiedCalendarItem[]> {
  const fetcher = LIVE_FETCHERS[ctx.providerId];
  if (!fetcher) {
    throw new IntegrationApiError({
      message: `Unsupported calendar provider: ${ctx.providerId}`,
      status: 400,
      providerName: ctx.providerId,
    });
  }
  return fetcher(ctx);
}
