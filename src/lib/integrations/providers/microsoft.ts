import {
  fetchIntegrationJson,
  IntegrationApiError,
  sanitizeSourceUrl,
  stripHtmlToText,
} from "@/lib/integrations/http";
import { mapWithConcurrency } from "@/lib/integrations/concurrency";
import type {
  NormalizedIntegrationItem,
  ProviderSyncContext,
  SyncBatchResult,
} from "@/lib/integrations/types";
import { decodeHtmlEntities, sanitizeEmailHtml } from "@/lib/emails/sanitize";
import type {
  EmailActionType,
  EmailAttachmentMeta,
  EmailFolderFilter,
  EmailMessageDetail,
  EmailThreadSummary,
} from "@/lib/emails/types";

const GRAPH_ORIGIN = "https://graph.microsoft.com";
const GRAPH_BASE = `${GRAPH_ORIGIN}/v1.0`;
const MAX_PAGES_PER_SYNC = 3;

interface GraphPagedResponse<T> {
  value?: T[];
  "@odata.nextLink"?: string;
  "@odata.deltaLink"?: string;
}

interface GraphEmail {
  id?: string;
  conversationId?: string;
  subject?: string;
  bodyPreview?: string;
  receivedDateTime?: string;
  webLink?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  "@removed"?: { reason?: string };
}

interface GraphCalendarEvent {
  id?: string;
  subject?: string;
  bodyPreview?: string;
  webLink?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  organizer?: { emailAddress?: { name?: string; address?: string } };
  location?: { displayName?: string };
  isOnlineMeeting?: boolean;
  "@removed"?: { reason?: string };
}

interface GraphTeam {
  id?: string;
  displayName?: string;
  description?: string;
  webUrl?: string;
}

interface GraphChannel {
  id?: string;
  displayName?: string;
  description?: string;
  webUrl?: string;
}

interface GraphChat {
  id?: string;
  topic?: string | null;
  chatType?: string;
  webUrl?: string;
  lastUpdatedDateTime?: string;
  lastMessagePreview?: {
    body?: { content?: string };
    createdDateTime?: string;
    from?: { user?: { displayName?: string } };
  };
}

interface GraphDriveItem {
  id?: string;
  name?: string;
  webUrl?: string;
  lastModifiedDateTime?: string;
  size?: number;
  file?: { mimeType?: string };
  folder?: { childCount?: number };
  deleted?: { state?: string };
  "@removed"?: { reason?: string };
  lastModifiedBy?: { user?: { displayName?: string; email?: string } };
  parentReference?: { path?: string; driveId?: string };
}

interface GraphSite {
  id?: string;
  displayName?: string;
  name?: string;
  webUrl?: string;
  lastModifiedDateTime?: string;
}

function isValidGraphUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === "https:" &&
      parsed.origin === GRAPH_ORIGIN &&
      !parsed.username &&
      !parsed.password &&
      parsed.pathname.startsWith("/v1.0/")
    );
  } catch {
    return false;
  }
}

async function fetchGraphDeltaPages<T extends { id?: string }>(
  initialUrl: string,
  accessToken: string,
  providerName: string,
  extraHeaders?: Record<string, string>
): Promise<{ entries: T[]; nextCursor: string | null }> {
  const entries: T[] = [];
  let nextUrl: string | undefined = initialUrl;
  let nextCursor: string | null = null;
  let pages = 0;

  while (nextUrl && pages < MAX_PAGES_PER_SYNC) {
    if (!isValidGraphUrl(nextUrl)) {
      throw new IntegrationApiError({
        message: `${providerName} returned an invalid pagination URL.`,
        status: 502,
        providerName,
      });
    }
    const page: GraphPagedResponse<T> = await fetchIntegrationJson<GraphPagedResponse<T>>(
      nextUrl,
      {
        providerName,
        accessToken,
        allowedOrigins: [GRAPH_ORIGIN],
        headers: extraHeaders,
      }
    );
    if (Array.isArray(page.value)) {
      entries.push(...page.value);
    }
    if (typeof page["@odata.deltaLink"] === "string" && isValidGraphUrl(page["@odata.deltaLink"])) {
      nextCursor = page["@odata.deltaLink"];
      nextUrl = undefined;
    } else if (typeof page["@odata.nextLink"] === "string" && isValidGraphUrl(page["@odata.nextLink"])) {
      nextUrl = page["@odata.nextLink"];
      nextCursor = nextUrl;
    } else {
      nextUrl = undefined;
    }
    pages += 1;
  }

  return { entries, nextCursor };
}

export async function syncOutlookMail(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const defaultUrl = `${GRAPH_BASE}/me/mailFolders/inbox/messages/delta?$select=id,conversationId,subject,bodyPreview,from,receivedDateTime,webLink&$top=25`;
  const initialUrl = isValidGraphUrl(ctx.cursor) ? ctx.cursor : defaultUrl;

  let res: { entries: GraphEmail[]; nextCursor: string | null };
  try {
    res = await fetchGraphDeltaPages<GraphEmail>(initialUrl, ctx.accessToken, "Outlook");
  } catch (err) {
    if (err instanceof IntegrationApiError && err.cursorExpired) {
      res = await fetchGraphDeltaPages<GraphEmail>(defaultUrl, ctx.accessToken, "Outlook");
    } else {
      throw err;
    }
  }

  const items: NormalizedIntegrationItem[] = [];
  const deletedExternalIds: string[] = [];

  for (const msg of res.entries) {
    if (!msg.id) continue;
    if (msg["@removed"]) {
      deletedExternalIds.push(msg.id);
      continue;
    }
    const senderName = msg.from?.emailAddress?.name || msg.from?.emailAddress?.address || null;
    items.push({
      externalId: msg.id,
      resourceType: "email_thread",
      title: stripHtmlToText(msg.subject || "(No subject)", 500) || "(No subject)",
      excerpt: stripHtmlToText(msg.bodyPreview, 1200),
      sourceUrl: sanitizeSourceUrl(msg.webLink),
      authorOrSender: senderName ? stripHtmlToText(senderName, 320) : null,
      occurredAt: msg.receivedDateTime ?? null,
      visibility: "owner_only",
      metadata: {
        conversationId: msg.conversationId ?? null,
        senderEmail: msg.from?.emailAddress?.address ?? null,
      },
    });
  }

  return {
    items,
    deletedExternalIds,
    nextCursor: res.nextCursor ?? ctx.cursor,
  };
}

export async function syncOutlookCalendar(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const now = Date.now();
  const startIso = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  const endIso = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  const defaultUrl = `${GRAPH_BASE}/me/calendarView/delta?startDateTime=${encodeURIComponent(
    startIso
  )}&endDateTime=${encodeURIComponent(
    endIso
  )}&$select=id,subject,bodyPreview,start,end,organizer,location,isOnlineMeeting,webLink&$top=25`;

  const initialUrl = isValidGraphUrl(ctx.cursor) ? ctx.cursor : defaultUrl;
  const utcHeader = { Prefer: 'outlook.timezone="UTC"' };

  let res: { entries: GraphCalendarEvent[]; nextCursor: string | null };
  try {
    res = await fetchGraphDeltaPages<GraphCalendarEvent>(
      initialUrl,
      ctx.accessToken,
      "Outlook Calendar",
      utcHeader
    );
  } catch (err) {
    if (err instanceof IntegrationApiError && err.cursorExpired) {
      res = await fetchGraphDeltaPages<GraphCalendarEvent>(
        defaultUrl,
        ctx.accessToken,
        "Outlook Calendar",
        utcHeader
      );
    } else {
      throw err;
    }
  }

  const items: NormalizedIntegrationItem[] = [];
  const deletedExternalIds: string[] = [];

  for (const ev of res.entries) {
    if (!ev.id) continue;
    if (ev["@removed"]) {
      deletedExternalIds.push(ev.id);
      continue;
    }
    const organizer =
      ev.organizer?.emailAddress?.name || ev.organizer?.emailAddress?.address || null;
    const startIsoVal = ev.start?.dateTime ? `${ev.start.dateTime.replace(/Z$/, "")}Z` : null;
    const endIsoVal = ev.end?.dateTime ? `${ev.end.dateTime.replace(/Z$/, "")}Z` : null;
    const windowStr = [startIsoVal, endIsoVal].filter(Boolean).join(" → ");
    const loc = ev.location?.displayName ? `Location: ${ev.location.displayName}. ` : "";
    items.push({
      externalId: ev.id,
      resourceType: "calendar_event",
      title: stripHtmlToText(ev.subject || "Calendar Event", 500) || "Calendar Event",
      excerpt: stripHtmlToText(
        `${loc}${windowStr ? `Time: ${windowStr}. ` : ""}${ev.bodyPreview || ""}`,
        1200
      ),
      sourceUrl: sanitizeSourceUrl(ev.webLink),
      authorOrSender: organizer ? stripHtmlToText(organizer, 320) : null,
      occurredAt: startIsoVal,
      visibility: "owner_only",
      metadata: {
        start: startIsoVal,
        end: endIsoVal,
        isOnlineMeeting: Boolean(ev.isOnlineMeeting),
      },
    });
  }

  return {
    items,
    deletedExternalIds,
    nextCursor: res.nextCursor ?? ctx.cursor,
  };
}

export async function syncMicrosoftTeams(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const items: NormalizedIntegrationItem[] = [];
  let partialWarning: string | undefined;

  const chatsRes = await fetchIntegrationJson<GraphPagedResponse<GraphChat>>(
    `${GRAPH_BASE}/me/chats?$expand=lastMessagePreview&$top=20`,
    { providerName: "Microsoft Teams", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
  );

  for (const chat of chatsRes.value ?? []) {
    if (!chat.id) continue;
    const preview = stripHtmlToText(chat.lastMessagePreview?.body?.content, 1200);
    const isMeetingChat = chat.chatType === "meeting";
    items.push({
      externalId: `chat:${chat.id}`,
      resourceType: isMeetingChat ? "meeting" : "chat_message",
      title:
        stripHtmlToText(
          chat.topic || (isMeetingChat ? "Teams Meeting Chat" : `${chat.chatType || "Teams"} chat`),
          500
        ) || "Teams chat",
      excerpt: preview || (isMeetingChat ? "Teams meeting chat thread" : "Teams chat thread"),
      sourceUrl: sanitizeSourceUrl(chat.webUrl),
      authorOrSender: chat.lastMessagePreview?.from?.user?.displayName
        ? stripHtmlToText(chat.lastMessagePreview.from.user.displayName, 320)
        : null,
      occurredAt: chat.lastMessagePreview?.createdDateTime ?? chat.lastUpdatedDateTime ?? null,
      visibility: "owner_only",
      metadata: {
        chatType: chat.chatType ?? null,
      },
    });
  }

  try {
    const teamsRes = await fetchIntegrationJson<GraphPagedResponse<GraphTeam>>(
      `${GRAPH_BASE}/me/joinedTeams?$top=10`,
      { providerName: "Microsoft Teams", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
    );
    for (const team of (teamsRes.value ?? []).slice(0, 5)) {
      if (!team.id) continue;
      const channelsRes = await fetchIntegrationJson<GraphPagedResponse<GraphChannel>>(
        `${GRAPH_BASE}/teams/${encodeURIComponent(team.id)}/channels?$top=10`,
        { providerName: "Microsoft Teams", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
      );
      for (const ch of channelsRes.value ?? []) {
        if (!ch.id) continue;
        items.push({
          externalId: `channel:${team.id}:${ch.id}`,
          resourceType: "chat_message",
          title:
            stripHtmlToText(
              `${team.displayName || "Team"} / #${ch.displayName || "channel"}`,
              500
            ) || "Teams channel",
          excerpt: stripHtmlToText(
            ch.description || `Teams channel in ${team.displayName || "team"}`,
            1200
          ),
          sourceUrl: sanitizeSourceUrl(ch.webUrl ?? team.webUrl),
          authorOrSender: null,
          occurredAt: null,
          visibility: "owner_only",
          metadata: {
            teamId: team.id,
            channelId: ch.id,
          },
        });
      }
    }
  } catch (err) {
    if (err instanceof IntegrationApiError && err.permissionDenied) {
      partialWarning =
        "Synced Teams chats; channel access requires additional tenant admin consent.";
    } else {
      throw err;
    }
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning,
  };
}

export async function syncOneDrive(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const defaultUrl = `${GRAPH_BASE}/me/drive/root/delta?$select=id,name,webUrl,lastModifiedDateTime,size,file,folder,deleted,lastModifiedBy,parentReference&$top=50`;
  const initialUrl = isValidGraphUrl(ctx.cursor) ? ctx.cursor : defaultUrl;

  let res: { entries: GraphDriveItem[]; nextCursor: string | null };
  try {
    res = await fetchGraphDeltaPages<GraphDriveItem>(initialUrl, ctx.accessToken, "OneDrive");
  } catch (err) {
    if (err instanceof IntegrationApiError && err.cursorExpired) {
      res = await fetchGraphDeltaPages<GraphDriveItem>(defaultUrl, ctx.accessToken, "OneDrive");
    } else {
      throw err;
    }
  }

  const items: NormalizedIntegrationItem[] = [];
  const deletedExternalIds: string[] = [];

  for (const driveItem of res.entries) {
    if (!driveItem.id) continue;
    if (driveItem["@removed"] || driveItem.deleted) {
      deletedExternalIds.push(driveItem.id);
      continue;
    }
    if (driveItem.folder) continue;
    const parentPath = driveItem.parentReference?.path ?? "";
    items.push({
      externalId: driveItem.id,
      resourceType: "document",
      title: stripHtmlToText(driveItem.name || "Untitled file", 500) || "Untitled file",
      excerpt: stripHtmlToText(
        `${driveItem.file?.mimeType || "File"}${parentPath ? ` in ${parentPath}` : ""}`,
        1200
      ),
      sourceUrl: sanitizeSourceUrl(driveItem.webUrl),
      authorOrSender:
        driveItem.lastModifiedBy?.user?.displayName ||
        driveItem.lastModifiedBy?.user?.email ||
        null,
      occurredAt: driveItem.lastModifiedDateTime ?? null,
      visibility: "owner_only",
      metadata: {
        mimeType: driveItem.file?.mimeType ?? null,
        size: driveItem.size ?? null,
      },
    });
  }

  let partialWarning: string | undefined;
  try {
    const sharedRes = await fetchIntegrationJson<GraphPagedResponse<GraphDriveItem>>(
      `${GRAPH_BASE}/me/drive/sharedWithMe?$top=20&$select=id,name,webUrl,lastModifiedDateTime,size,file,folder,lastModifiedBy`,
      { providerName: "OneDrive", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
    );
    for (const sharedItem of sharedRes.value ?? []) {
      if (!sharedItem.id || sharedItem.folder) continue;
      items.push({
        externalId: `shared:${sharedItem.id}`,
        resourceType: "document",
        title: stripHtmlToText(sharedItem.name || "Shared file", 500) || "Shared file",
        excerpt: stripHtmlToText(`Shared OneDrive file · ${sharedItem.file?.mimeType || "File"}`, 1200),
        sourceUrl: sanitizeSourceUrl(sharedItem.webUrl),
        authorOrSender:
          sharedItem.lastModifiedBy?.user?.displayName ||
          sharedItem.lastModifiedBy?.user?.email ||
          null,
        occurredAt: sharedItem.lastModifiedDateTime ?? null,
        visibility: "owner_only",
        metadata: {
          mimeType: sharedItem.file?.mimeType ?? null,
          shared: true,
        },
      });
    }
  } catch (err) {
    if (err instanceof IntegrationApiError && err.permissionDenied) {
      partialWarning = "Synced personal OneDrive files; shared-with-me listing was denied.";
    } else {
      throw err;
    }
  }

  return {
    items,
    deletedExternalIds,
    nextCursor: res.nextCursor ?? ctx.cursor,
    partialWarning,
  };
}

export async function syncSharePoint(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const sitesRes = await fetchIntegrationJson<GraphPagedResponse<GraphSite>>(
    `${GRAPH_BASE}/sites?search=*&$top=10&$select=id,displayName,name,webUrl,lastModifiedDateTime`,
    { providerName: "SharePoint", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
  );

  let sites = sitesRes.value ?? [];
  if (sites.length === 0) {
    try {
      const rootSite = await fetchIntegrationJson<GraphSite>(
        `${GRAPH_BASE}/sites/root?$select=id,displayName,name,webUrl,lastModifiedDateTime`,
        { providerName: "SharePoint", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
      );
      if (rootSite.id) sites = [rootSite];
    } catch (err) {
      if (!(err instanceof IntegrationApiError && (err.permissionDenied || err.status === 404))) {
        throw err;
      }
    }
  }

  const items: NormalizedIntegrationItem[] = [];
  let deniedCount = 0;

  const siteResults = await mapWithConcurrency(
    sites.slice(0, 5).filter((s): s is typeof sites[number] & { id: string } => Boolean(s.id)),
    3,
    async (site) => {
      const siteItems: NormalizedIntegrationItem[] = [];
      const siteName = site.displayName || site.name || "SharePoint Site";
      try {
        const drivesRes = await fetchIntegrationJson<GraphPagedResponse<{ id?: string; name?: string }>>(
          `${GRAPH_BASE}/sites/${encodeURIComponent(site.id)}/drives?$top=5&$select=id,name`,
          { providerName: "SharePoint", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
        );
        const drives = (drivesRes.value ?? []).slice(0, 3).filter((d): d is { id: string; name?: string } => Boolean(d.id));
        const driveResults = await mapWithConcurrency(drives, 3, async (drv) => {
          const children = await fetchIntegrationJson<GraphPagedResponse<GraphDriveItem>>(
            `${GRAPH_BASE}/drives/${encodeURIComponent(drv.id)}/root/children?$top=20&$select=id,name,webUrl,lastModifiedDateTime,size,file,folder,lastModifiedBy`,
            { providerName: "SharePoint", accessToken: ctx.accessToken, allowedOrigins: [GRAPH_ORIGIN] }
          );
          const drvItems: NormalizedIntegrationItem[] = [];
          for (const file of children.value ?? []) {
            if (!file.id || file.folder) continue;
            drvItems.push({
              externalId: `${site.id}:${drv.id}:${file.id}`,
              resourceType: "document",
              title: stripHtmlToText(file.name || "SharePoint Document", 500) || "SharePoint Document",
              excerpt: stripHtmlToText(
                `Site: ${siteName}${drv.name ? ` / ${drv.name}` : ""} · ${file.file?.mimeType || "Document"}`,
                1200
              ),
              sourceUrl: sanitizeSourceUrl(file.webUrl ?? site.webUrl),
              authorOrSender: file.lastModifiedBy?.user?.displayName ?? null,
              occurredAt: file.lastModifiedDateTime ?? site.lastModifiedDateTime ?? null,
              visibility: "workspace",
              metadata: {
                siteId: site.id,
                siteName,
                driveName: drv.name ?? null,
                mimeType: file.file?.mimeType ?? null,
              },
            });
          }
          return drvItems;
        });
        for (const dr of driveResults) {
          if (dr.status === "rejected") throw dr.reason;
          siteItems.push(...dr.value);
        }
      } catch (err) {
        if (err instanceof IntegrationApiError && err.permissionDenied) {
          deniedCount += 1;
          return siteItems;
        }
        throw err;
      }
      return siteItems;
    }
  );
  for (const sr of siteResults) {
    if (sr.status === "rejected") throw sr.reason;
    items.push(...sr.value);
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    ...(deniedCount > 0 && items.length === 0
      ? { partialWarning: "Access to SharePoint document libraries was denied (403)." }
      : {}),
  };
}

// ── Live On-Demand Outlook Graph API Helpers (Zero DB Storage) ───────────────

interface GraphFullEmail extends GraphEmail {
  isRead?: boolean;
  hasAttachments?: boolean;
  flag?: { flagStatus?: string };
  toRecipients?: Array<{ emailAddress?: { name?: string; address?: string } }>;
  ccRecipients?: Array<{ emailAddress?: { name?: string; address?: string } }>;
  body?: { contentType?: string; content?: string };
  internetMessageId?: string;
  attachments?: Array<{ name?: string; contentType?: string; size?: number; isInline?: boolean }>;
}

const OUTLOOK_MESSAGES_PATH_RE =
  /^\/v1\.0\/me\/(?:mailFolders\/(?:inbox|sentitems|drafts|archive)\/)?messages$/i;

function isValidOutlookPaginationUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (!isValidGraphUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    return OUTLOOK_MESSAGES_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export async function fetchOutlookMessagesPage(params: {
  accessToken: string;
  nextLink?: string | null;
  folder?: EmailFolderFilter;
  unreadOnly?: boolean;
  hasAttachments?: boolean;
  from?: string;
  to?: string;
  domain?: string;
  dateRange?: "any" | "7d" | "30d" | "90d";
  q?: string;
  top?: number;
}): Promise<{ items: EmailThreadSummary[]; nextLink: string | null }> {
  const {
    accessToken,
    nextLink,
    folder = "inbox",
    unreadOnly = false,
    hasAttachments = false,
    from,
    to,
    domain,
    dateRange = "any",
    q,
    top = 25,
  } = params;

  const hasSearchTerms = Boolean(
    (q && q.trim()) || (from && from.trim()) || (to && to.trim()) || (domain && domain.trim())
  );

  let targetUrl: string;
  const extraHeaders: Record<string, string> = {};

  if (nextLink) {
    if (!isValidOutlookPaginationUrl(nextLink)) {
      throw new IntegrationApiError({
        message: "Outlook pagination cursor is invalid.",
        status: 400,
        providerName: "Outlook",
      });
    }
    targetUrl = nextLink;
    if (hasSearchTerms) {
      extraHeaders.ConsistencyLevel = "eventual";
    }
  } else {
    const basePath =
      folder === "sent"
        ? `${GRAPH_BASE}/me/mailFolders/sentitems/messages`
        : folder === "drafts"
          ? `${GRAPH_BASE}/me/mailFolders/drafts/messages`
          : folder === "archive"
            ? `${GRAPH_BASE}/me/mailFolders/archive/messages`
            : folder === "starred"
              ? `${GRAPH_BASE}/me/messages`
              : `${GRAPH_BASE}/me/mailFolders/inbox/messages`;

    const u = new URL(basePath);
    u.searchParams.set(
      "$select",
      "id,conversationId,subject,bodyPreview,from,receivedDateTime,isRead,hasAttachments,flag,webLink"
    );
    u.searchParams.set("$top", String(Math.min(Math.max(top, 1), 30)));

    const daysAgo =
      dateRange === "7d" ? 7 : dateRange === "30d" ? 30 : dateRange === "90d" ? 90 : 0;

    if (hasSearchTerms) {
      const kql: string[] = [];
      if (q && q.trim()) kql.push(q.trim().replace(/["\\]/g, " ").slice(0, 120));
      if (from && from.trim()) kql.push(`from:${from.trim().replace(/["\\]/g, " ").slice(0, 80)}`);
      if (to && to.trim()) kql.push(`to:${to.trim().replace(/["\\]/g, " ").slice(0, 80)}`);
      if (domain && domain.trim()) {
        const cleanDomain = domain.trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9.-]/g, "");
        if (cleanDomain) kql.push(`from:${cleanDomain}`);
      }
      if (hasAttachments) kql.push("hasAttachments:true");
      if (daysAgo > 0) {
        const cutoff = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
        kql.push(`received>=${cutoff}`);
      }
      u.searchParams.set("$search", `"${kql.join(" ")}"`);
      extraHeaders.ConsistencyLevel = "eventual";
    } else {
      u.searchParams.set("$orderby", "receivedDateTime desc");
      const filters: string[] = [];
      if (folder === "starred") {
        filters.push("flag/flagStatus eq 'flagged'");
      }
      if (unreadOnly) {
        filters.push("isRead eq false");
      }
      if (hasAttachments) {
        filters.push("hasAttachments eq true");
      }
      if (daysAgo > 0) {
        const cutoffIso = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
        filters.push(`receivedDateTime ge ${cutoffIso}`);
      }
      if (filters.length > 0) {
        u.searchParams.set("$filter", filters.join(" and "));
      }
    }
    targetUrl = u.toString();
  }

  const page = await fetchIntegrationJson<GraphPagedResponse<GraphFullEmail>>(targetUrl, {
    providerName: "Outlook",
    accessToken,
    allowedOrigins: [GRAPH_ORIGIN],
    headers: extraHeaders,
  });

  const items: EmailThreadSummary[] = [];
  for (const msg of page.value ?? []) {
    if (!msg.id) continue;
    const fromEmail = msg.from?.emailAddress?.address ?? null;
    const fromName = msg.from?.emailAddress?.name || fromEmail || "Unknown sender";
    items.push({
      id: msg.id,
      provider: "outlook",
      subject: stripHtmlToText(msg.subject || "(No subject)", 300) || "(No subject)",
      snippet: stripHtmlToText(msg.bodyPreview, 300),
      fromName: stripHtmlToText(fromName, 160),
      fromEmail,
      receivedAt: msg.receivedDateTime ?? null,
      isUnread: msg.isRead === false,
      isStarred: msg.flag?.flagStatus === "flagged",
      hasAttachments: Boolean(msg.hasAttachments),
      messageCount: 1,
      webUrl: sanitizeSourceUrl(msg.webLink),
    });
  }

  const rawNext = page["@odata.nextLink"];
  return {
    items,
    nextLink: isValidGraphUrl(rawNext) ? rawNext : null,
  };
}

export async function fetchOutlookFolderCounts(
  accessToken: string
): Promise<Partial<Record<EmailFolderFilter, number>>> {
  const folderMap: Array<{ folder: EmailFolderFilter; graphFolder: string }> = [
    { folder: "inbox", graphFolder: "inbox" },
    { folder: "sent", graphFolder: "sentitems" },
    { folder: "drafts", graphFolder: "drafts" },
    { folder: "archive", graphFolder: "archive" },
  ];
  const results = await Promise.allSettled(
    folderMap.map(async ({ folder, graphFolder }) => {
      const res = await fetchIntegrationJson<{ totalItemCount?: number }>(
        `${GRAPH_BASE}/me/mailFolders/${graphFolder}?$select=totalItemCount`,
        { providerName: "Outlook", accessToken, allowedOrigins: [GRAPH_ORIGIN] }
      );
      return {
        folder,
        count: typeof res.totalItemCount === "number" ? res.totalItemCount : 0,
      };
    })
  );
  const counts: Partial<Record<EmailFolderFilter, number>> = {};
  for (const r of results) {
    if (r.status === "fulfilled") {
      counts[r.value.folder] = r.value.count;
    }
  }
  return counts;
}

function mapGraphEmailToDetail(msg: GraphFullEmail, fallbackId: string): EmailMessageDetail {
  const fromEmail = msg.from?.emailAddress?.address ?? null;
  const fromName = msg.from?.emailAddress?.name || fromEmail || "Unknown sender";
  const isHtml = (msg.body?.contentType || "").toLowerCase() === "html";
  const rawContent = msg.body?.content ?? "";
  const bodyHtml =
    isHtml && rawContent
      ? sanitizeEmailHtml(rawContent, 200_000, { allowRichEmailLayout: true })
      : null;
  const bodyText = isHtml
    ? decodeHtmlEntities(stripHtmlToText(bodyHtml || rawContent, 20_000))
    : rawContent.slice(0, 20_000);

  const attachments: EmailAttachmentMeta[] = (msg.attachments ?? [])
    .filter((a) => Boolean(a.name) && !a.isInline)
    .slice(0, 20)
    .map((a) => ({
      name: String(a.name).slice(0, 180),
      mimeType: a.contentType || "application/octet-stream",
      size: typeof a.size === "number" ? a.size : null,
    }));

  return {
    id: msg.id || fallbackId,
    fromName: stripHtmlToText(fromName, 160),
    fromEmail,
    to: (msg.toRecipients ?? [])
      .map((r) => r.emailAddress?.address || r.emailAddress?.name || "")
      .filter(Boolean)
      .slice(0, 20),
    cc: (msg.ccRecipients ?? [])
      .map((r) => r.emailAddress?.address || r.emailAddress?.name || "")
      .filter(Boolean)
      .slice(0, 20),
    sentAt: msg.receivedDateTime ?? null,
    bodyHtml,
    bodyText,
    attachments,
    messageIdHeader: msg.internetMessageId ?? null,
  };
}

export async function fetchOutlookMessageDetail(params: {
  accessToken: string;
  messageId: string;
}): Promise<EmailMessageDetail[]> {
  const { accessToken, messageId } = params;
  const msg = await fetchIntegrationJson<GraphFullEmail>(
    `${GRAPH_BASE}/me/messages/${encodeURIComponent(
      messageId
    )}?$select=id,conversationId,subject,from,toRecipients,ccRecipients,receivedDateTime,body,hasAttachments,internetMessageId,webLink&$expand=attachments($select=name,contentType,size,isInline)`,
    {
      providerName: "Outlook",
      accessToken,
      allowedOrigins: [GRAPH_ORIGIN],
    }
  );

  if (msg.conversationId && /^[A-Za-z0-9_+=/:-]{4,256}$/.test(msg.conversationId)) {
    try {
      const safeConv = msg.conversationId.replace(/'/g, "''");
      const convUrl = `${GRAPH_BASE}/me/messages?$filter=${encodeURIComponent(
        `conversationId eq '${safeConv}'`
      )}&$select=id,subject,from,toRecipients,ccRecipients,receivedDateTime,body,hasAttachments,internetMessageId,webLink&$expand=attachments($select=name,contentType,size,isInline)&$top=25`;
      const threadPage = await fetchIntegrationJson<GraphPagedResponse<GraphFullEmail>>(convUrl, {
        providerName: "Outlook",
        accessToken,
        allowedOrigins: [GRAPH_ORIGIN],
      });
      const convMessages = (threadPage.value ?? []).filter((m) => Boolean(m.id));
      if (convMessages.length > 1) {
        convMessages.sort((a, b) => {
          const ta = a.receivedDateTime ? Date.parse(a.receivedDateTime) : 0;
          const tb = b.receivedDateTime ? Date.parse(b.receivedDateTime) : 0;
          return ta - tb;
        });
        return convMessages.map((m, idx) => mapGraphEmailToDetail(m, `${messageId}-${idx}`));
      }
    } catch {
      // Fall back to single message if conversation query is not supported
    }
  }

  return [mapGraphEmailToDetail(msg, messageId)];
}

export async function performOutlookMessageAction(params: {
  accessToken: string;
  messageId: string;
  action: EmailActionType;
}): Promise<void> {
  const { accessToken, messageId, action } = params;
  const encodedId = encodeURIComponent(messageId);

  if (action === "trash") {
    await fetchIntegrationJson(`${GRAPH_BASE}/me/messages/${encodedId}/move`, {
      providerName: "Outlook",
      accessToken,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ destinationId: "deleteditems" }),
      allowedOrigins: [GRAPH_ORIGIN],
    });
    return;
  }

  if (action === "archive") {
    await fetchIntegrationJson(`${GRAPH_BASE}/me/messages/${encodedId}/move`, {
      providerName: "Outlook",
      accessToken,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ destinationId: "archive" }),
      allowedOrigins: [GRAPH_ORIGIN],
    });
    return;
  }

  const patchBody =
    action === "mark_read"
      ? { isRead: true }
      : action === "mark_unread"
        ? { isRead: false }
        : action === "star"
          ? { flag: { flagStatus: "flagged" } }
          : { flag: { flagStatus: "notFlagged" } };

  await fetchIntegrationJson(`${GRAPH_BASE}/me/messages/${encodedId}`, {
    providerName: "Outlook",
    accessToken,
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patchBody),
    allowedOrigins: [GRAPH_ORIGIN],
  });
}

export async function sendOutlookMessage(params: {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
  replyToMessageId?: string;
}): Promise<void> {
  const { accessToken, to, subject, bodyText, replyToMessageId } = params;
  if (replyToMessageId) {
    await fetchIntegrationJson(
      `${GRAPH_BASE}/me/messages/${encodeURIComponent(replyToMessageId)}/reply`,
      {
        providerName: "Outlook",
        accessToken,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: bodyText }),
        allowedOrigins: [GRAPH_ORIGIN],
      }
    );
    return;
  }

  await fetchIntegrationJson(`${GRAPH_BASE}/me/sendMail`, {
    providerName: "Outlook",
    accessToken,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        subject,
        body: { contentType: "Text", content: bodyText },
        toRecipients: [{ emailAddress: { address: to } }],
      },
      saveToSentItems: true,
    }),
    allowedOrigins: [GRAPH_ORIGIN],
  });
}
