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

const MAX_PAGES_PER_SYNC = 3;
const GMAIL_ORIGIN = "https://gmail.googleapis.com";
const GOOGLEAPIS_ORIGIN = "https://www.googleapis.com";
const MEET_ORIGIN = "https://meet.googleapis.com";
const DOCS_ORIGIN = "https://docs.googleapis.com";
const SHEETS_ORIGIN = "https://sheets.googleapis.com";

const MEET_RECORD_NAME_RE = /^conferenceRecords\/[A-Za-z0-9_-]+$/;

interface GmailThreadList {
  threads?: Array<{ id?: string; snippet?: string; historyId?: string }>;
  nextPageToken?: string;
}

interface GmailThreadDetail {
  id?: string;
  historyId?: string;
  messages?: Array<{
    id?: string;
    snippet?: string;
    internalDate?: string;
    payload?: {
      headers?: Array<{ name?: string; value?: string }>;
    };
  }>;
}

interface GmailHistoryResponse {
  history?: Array<{
    id?: string;
    messagesAdded?: Array<{ message?: { id?: string; threadId?: string } }>;
    messagesDeleted?: Array<{ message?: { id?: string; threadId?: string } }>;
  }>;
  historyId?: string;
  nextPageToken?: string;
}

function getGmailHeader(
  headers: Array<{ name?: string; value?: string }> | undefined,
  name: string
): string | null {
  const target = name.toLowerCase();
  const match = headers?.find((h) => h.name?.toLowerCase() === target);
  return match?.value ?? null;
}

function safeEpochMsToIso(rawMs: string | undefined): string | null {
  if (!rawMs) return null;
  const num = Number(rawMs);
  if (!Number.isFinite(num) || num <= 0) return null;
  const d = new Date(num);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function fetchGmailThreadItem(
  threadId: string,
  accessToken: string
): Promise<NormalizedIntegrationItem | null> {
  const detail = await fetchIntegrationJson<GmailThreadDetail>(
    `${GMAIL_ORIGIN}/gmail/v1/users/me/threads/${encodeURIComponent(
      threadId
    )}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
    { providerName: "Gmail", accessToken, allowedOrigins: [GMAIL_ORIGIN] }
  );
  const messages = detail.messages ?? [];
  const latest = messages[messages.length - 1];
  if (!latest) return null;

  const subject = getGmailHeader(latest.payload?.headers, "Subject") || "(No subject)";
  const from = getGmailHeader(latest.payload?.headers, "From");
  const occurredAt = safeEpochMsToIso(latest.internalDate);

  return {
    externalId: threadId,
    resourceType: "email_thread",
    title: stripHtmlToText(subject, 500) || "(No subject)",
    excerpt: stripHtmlToText(latest.snippet, 1400),
    sourceUrl: sanitizeSourceUrl(
      `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(threadId)}`
    ),
    authorOrSender: from ? stripHtmlToText(from, 320) : null,
    occurredAt,
    visibility: "owner_only",
    metadata: {
      messageCount: messages.length,
      historyId: detail.historyId ?? null,
    },
  };
}

export async function syncGmail(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const items: NormalizedIntegrationItem[] = [];
  const deletedExternalIds: string[] = [];

  if (ctx.cursor) {
    try {
      const touchedThreadIds = new Set<string>();
      const candidateDeletedThreadIds = new Set<string>();
      let pageToken: string | undefined;
      let latestHistoryId = ctx.cursor;
      let pages = 0;
      let truncated = false;

      while (pages < MAX_PAGES_PER_SYNC) {
        const u = new URL(`${GMAIL_ORIGIN}/gmail/v1/users/me/history`);
        u.searchParams.set("startHistoryId", ctx.cursor);
        u.searchParams.set("maxResults", "50");
        if (pageToken) u.searchParams.set("pageToken", pageToken);

        const historyRes = await fetchIntegrationJson<GmailHistoryResponse>(u.toString(), {
          providerName: "Gmail",
          accessToken: ctx.accessToken,
          allowedOrigins: [GMAIL_ORIGIN],
        });
        if (historyRes.historyId) latestHistoryId = historyRes.historyId;

        for (const h of historyRes.history ?? []) {
          for (const added of h.messagesAdded ?? []) {
            if (added.message?.threadId) touchedThreadIds.add(added.message.threadId);
          }
          for (const del of h.messagesDeleted ?? []) {
            if (del.message?.threadId) candidateDeletedThreadIds.add(del.message.threadId);
          }
        }

        if (!historyRes.nextPageToken) break;
        pageToken = historyRes.nextPageToken;
        pages += 1;
        if (pages >= MAX_PAGES_PER_SYNC) truncated = true;
      }

      const addedList = Array.from(touchedThreadIds);
      if (addedList.length > 20) truncated = true;

      const addedSlice = addedList.slice(0, 20);
      for (const tid of addedSlice) {
        candidateDeletedThreadIds.delete(tid);
      }

      const addedResults = await mapWithConcurrency(addedSlice, 4, (tid) =>
        fetchGmailThreadItem(tid, ctx.accessToken)
      );
      for (const res of addedResults) {
        if (res.status === "rejected") throw res.reason;
        if (res.value) items.push(res.value);
      }

      // Only delete threads if Gmail confirms the thread no longer exists (404)
      const deletedCandidates = Array.from(candidateDeletedThreadIds).slice(0, 20);
      const deletedResults = await mapWithConcurrency(deletedCandidates, 4, async (tid) => {
        try {
          return { tid, item: await fetchGmailThreadItem(tid, ctx.accessToken), deleted: false };
        } catch (err) {
          if (err instanceof IntegrationApiError && err.status === 404) {
            return { tid, item: null, deleted: true };
          }
          throw err;
        }
      });
      for (const res of deletedResults) {
        if (res.status === "rejected") throw res.reason;
        if (res.value.deleted) deletedExternalIds.push(res.value.tid);
        else if (res.value.item) items.push(res.value.item);
      }

      return {
        items,
        deletedExternalIds,
        nextCursor: truncated ? ctx.cursor : latestHistoryId,
      };
    } catch (err) {
      if (!(err instanceof IntegrationApiError && (err.status === 404 || err.status === 400))) {
        throw err;
      }
      // Expired/invalid historyId -> fall through to fresh initial thread list
    }
  }

  const profile = await fetchIntegrationJson<{ historyId?: string }>(
    `${GMAIL_ORIGIN}/gmail/v1/users/me/profile`,
    { providerName: "Gmail", accessToken: ctx.accessToken, allowedOrigins: [GMAIL_ORIGIN] }
  );

  const list = await fetchIntegrationJson<GmailThreadList>(
    `${GMAIL_ORIGIN}/gmail/v1/users/me/threads?maxResults=15`,
    { providerName: "Gmail", accessToken: ctx.accessToken, allowedOrigins: [GMAIL_ORIGIN] }
  );

  const initialIds = (list.threads ?? []).map((t) => t.id).filter((id): id is string => Boolean(id));
  const initialResults = await mapWithConcurrency(initialIds, 4, (tid) =>
    fetchGmailThreadItem(tid, ctx.accessToken)
  );
  for (const res of initialResults) {
    if (res.status === "rejected") throw res.reason;
    if (res.value) items.push(res.value);
  }

  return {
    items,
    deletedExternalIds,
    nextCursor: profile.historyId ?? null,
  };
}

interface GoogleCalendarEvent {
  id?: string;
  status?: string;
  summary?: string;
  description?: string;
  htmlLink?: string;
  location?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  organizer?: { displayName?: string; email?: string };
}

interface GoogleCalendarListResponse {
  items?: GoogleCalendarEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

export async function syncGoogleCalendar(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const buildUrl = (pageToken?: string, syncToken?: string) => {
    const u = new URL(`${GOOGLEAPIS_ORIGIN}/calendar/v3/calendars/primary/events`);
    u.searchParams.set("maxResults", "50");
    if (syncToken) {
      u.searchParams.set("syncToken", syncToken);
    } else {
      const now = Date.now();
      u.searchParams.set("singleEvents", "true");
      u.searchParams.set("timeMin", new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString());
      u.searchParams.set("timeMax", new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString());
    }
    if (pageToken) u.searchParams.set("pageToken", pageToken);
    return u.toString();
  };

  const fetchAllPages = async (syncToken?: string) => {
    const all: GoogleCalendarEvent[] = [];
    let pageToken: string | undefined;
    let nextSyncToken: string | null = null;
    let pages = 0;

    while (pages < MAX_PAGES_PER_SYNC) {
      const res = await fetchIntegrationJson<GoogleCalendarListResponse>(
        buildUrl(pageToken, syncToken),
        {
          providerName: "Google Calendar",
          accessToken: ctx.accessToken,
          allowedOrigins: [GOOGLEAPIS_ORIGIN],
        }
      );
      if (Array.isArray(res.items)) all.push(...res.items);
      if (res.nextSyncToken) nextSyncToken = res.nextSyncToken;
      if (!res.nextPageToken) break;
      pageToken = res.nextPageToken;
      pages += 1;
    }

    return { all, nextSyncToken };
  };

  let result: { all: GoogleCalendarEvent[]; nextSyncToken: string | null };
  try {
    result = await fetchAllPages(ctx.cursor ?? undefined);
  } catch (err) {
    if (err instanceof IntegrationApiError && err.cursorExpired) {
      result = await fetchAllPages(undefined);
    } else {
      throw err;
    }
  }

  const items: NormalizedIntegrationItem[] = [];
  const deletedExternalIds: string[] = [];

  for (const ev of result.all) {
    if (!ev.id) continue;
    if (ev.status === "cancelled") {
      deletedExternalIds.push(ev.id);
      continue;
    }
    const startVal = ev.start?.dateTime ?? ev.start?.date ?? null;
    const endVal = ev.end?.dateTime ?? ev.end?.date ?? null;
    const loc = ev.location ? `Location: ${ev.location}. ` : "";
    items.push({
      externalId: ev.id,
      resourceType: "calendar_event",
      title: stripHtmlToText(ev.summary || "Calendar Event", 500) || "Calendar Event",
      excerpt: stripHtmlToText(
        `${loc}${startVal ? `Time: ${startVal}. ` : ""}${ev.description || ""}`,
        1400
      ),
      sourceUrl: sanitizeSourceUrl(ev.htmlLink),
      authorOrSender: ev.organizer?.displayName || ev.organizer?.email || null,
      occurredAt: startVal,
      visibility: "owner_only",
      metadata: {
        start: startVal,
        end: endVal,
      },
    });
  }

  return {
    items,
    deletedExternalIds,
    nextCursor: result.nextSyncToken ?? ctx.cursor,
  };
}

interface MeetConferenceRecord {
  name?: string;
  startTime?: string;
  endTime?: string;
  space?: string;
}

interface MeetListResponse {
  conferenceRecords?: MeetConferenceRecord[];
}

export async function syncGoogleMeet(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const res = await fetchIntegrationJson<MeetListResponse>(
    `${MEET_ORIGIN}/v2/conferenceRecords?pageSize=20`,
    { providerName: "Google Meet", accessToken: ctx.accessToken, allowedOrigins: [MEET_ORIGIN] }
  );

  const items: NormalizedIntegrationItem[] = [];
  for (const rec of res.conferenceRecords ?? []) {
    if (!rec.name || !MEET_RECORD_NAME_RE.test(rec.name)) continue;
    let recordingCount = 0;
    let transcriptCount = 0;
    try {
      const [recRes, trRes] = await Promise.all([
        fetchIntegrationJson<{ recordings?: Array<{ name?: string }> }>(
          `${MEET_ORIGIN}/v2/${rec.name}/recordings`,
          { providerName: "Google Meet", accessToken: ctx.accessToken, allowedOrigins: [MEET_ORIGIN] }
        ),
        fetchIntegrationJson<{ transcripts?: Array<{ name?: string }> }>(
          `${MEET_ORIGIN}/v2/${rec.name}/transcripts`,
          { providerName: "Google Meet", accessToken: ctx.accessToken, allowedOrigins: [MEET_ORIGIN] }
        ),
      ]);
      recordingCount = recRes.recordings?.length ?? 0;
      transcriptCount = trRes.transcripts?.length ?? 0;
    } catch (err) {
      if (!(err instanceof IntegrationApiError && (err.permissionDenied || err.status === 404))) {
        throw err;
      }
    }

    const shortId = rec.name.split("/").pop() || rec.name;
    items.push({
      externalId: rec.name,
      resourceType: "meeting",
      title: `Google Meet (${shortId})`.slice(0, 500),
      excerpt: `Conference ${rec.startTime || ""} · ${recordingCount} recording(s), ${transcriptCount} transcript(s)`,
      sourceUrl: "https://meet.google.com/",
      authorOrSender: null,
      occurredAt: rec.startTime ?? null,
      visibility: "owner_only",
      metadata: {
        space: rec.space ?? null,
        endTime: rec.endTime ?? null,
        recordingCount,
        transcriptCount,
      },
    });
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
  };
}

interface DriveFile {
  id?: string;
  name?: string;
  mimeType?: string;
  webViewLink?: string;
  modifiedTime?: string;
  trashed?: boolean;
  shared?: boolean;
  owners?: Array<{ displayName?: string; emailAddress?: string }>;
}

interface DriveFileListResponse {
  files?: DriveFile[];
  nextPageToken?: string;
}

interface DriveChangesResponse {
  changes?: Array<{
    fileId?: string;
    removed?: boolean;
    file?: DriveFile;
  }>;
  nextPageToken?: string;
  newStartPageToken?: string;
}

export async function syncGoogleDrive(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const items: NormalizedIntegrationItem[] = [];
  const deletedExternalIds: string[] = [];

  if (ctx.cursor) {
    try {
      const changesRes = await fetchIntegrationJson<DriveChangesResponse>(
        `${GOOGLEAPIS_ORIGIN}/drive/v3/changes?pageToken=${encodeURIComponent(
          ctx.cursor
        )}&includeRemoved=true&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,webViewLink,modifiedTime,trashed,shared,owners(displayName,emailAddress)))`,
        {
          providerName: "Google Drive",
          accessToken: ctx.accessToken,
          allowedOrigins: [GOOGLEAPIS_ORIGIN],
        }
      );

      for (const ch of changesRes.changes ?? []) {
        const id = ch.fileId || ch.file?.id;
        if (!id) continue;
        if (ch.removed || ch.file?.trashed) {
          deletedExternalIds.push(id);
          continue;
        }
        if (!ch.file) continue;
        items.push({
          externalId: id,
          resourceType: "document",
          title: stripHtmlToText(ch.file.name || "Untitled Drive file", 500) || "Untitled Drive file",
          excerpt: `${ch.file.mimeType || "Drive file"}${ch.file.shared ? " (Shared)" : ""}`,
          sourceUrl: sanitizeSourceUrl(ch.file.webViewLink),
          authorOrSender:
            ch.file.owners?.[0]?.displayName || ch.file.owners?.[0]?.emailAddress || null,
          occurredAt: ch.file.modifiedTime ?? null,
          visibility: "owner_only",
          metadata: {
            mimeType: ch.file.mimeType ?? null,
            shared: Boolean(ch.file.shared),
          },
        });
      }

      return {
        items,
        deletedExternalIds,
        nextCursor: changesRes.newStartPageToken ?? changesRes.nextPageToken ?? ctx.cursor,
      };
    } catch (err) {
      if (!(err instanceof IntegrationApiError && (err.cursorExpired || err.status === 404 || err.status === 400))) {
        throw err;
      }
      // Expired/invalid pageToken -> fall through to fresh full list
    }
  }

  const [startTokenRes, filesRes] = await Promise.all([
    fetchIntegrationJson<{ startPageToken?: string }>(
      `${GOOGLEAPIS_ORIGIN}/drive/v3/changes/startPageToken?supportsAllDrives=true`,
      {
        providerName: "Google Drive",
        accessToken: ctx.accessToken,
        allowedOrigins: [GOOGLEAPIS_ORIGIN],
      }
    ),
    fetchIntegrationJson<DriveFileListResponse>(
      `${GOOGLEAPIS_ORIGIN}/drive/v3/files?q=trashed%3Dfalse&pageSize=35&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime,shared,owners(displayName,emailAddress))`,
      {
        providerName: "Google Drive",
        accessToken: ctx.accessToken,
        allowedOrigins: [GOOGLEAPIS_ORIGIN],
      }
    ),
  ]);

  for (const f of filesRes.files ?? []) {
    if (!f.id) continue;
    items.push({
      externalId: f.id,
      resourceType: "document",
      title: stripHtmlToText(f.name || "Untitled Drive file", 500) || "Untitled Drive file",
      excerpt: `${f.mimeType || "Drive file"}${f.shared ? " (Shared)" : ""}`,
      sourceUrl: sanitizeSourceUrl(f.webViewLink),
      authorOrSender: f.owners?.[0]?.displayName || f.owners?.[0]?.emailAddress || null,
      occurredAt: f.modifiedTime ?? null,
      visibility: "owner_only",
      metadata: {
        mimeType: f.mimeType ?? null,
        shared: Boolean(f.shared),
      },
    });
  }

  return {
    items,
    deletedExternalIds,
    nextCursor: startTokenRes.startPageToken ?? null,
  };
}

interface GoogleDocResponse {
  documentId?: string;
  title?: string;
  body?: {
    content?: Array<{
      paragraph?: {
        elements?: Array<{ textRun?: { content?: string } }>;
      };
    }>;
  };
}

export async function syncGoogleDocs(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const items: NormalizedIntegrationItem[] = [];
  let partialWarning: string | undefined;

  let docFiles: DriveFile[] = [];
  try {
    const filesRes = await fetchIntegrationJson<DriveFileListResponse>(
      `${GOOGLEAPIS_ORIGIN}/drive/v3/files?q=mimeType%3D'application%2Fvnd.google-apps.document'%20and%20trashed%3Dfalse&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,webViewLink,modifiedTime,owners(displayName,emailAddress))`,
      { providerName: "Google Docs", accessToken: ctx.accessToken, allowedOrigins: [GOOGLEAPIS_ORIGIN] }
    );
    docFiles = filesRes.files ?? [];
  } catch (err) {
    if (err instanceof IntegrationApiError && err.permissionDenied) {
      partialWarning =
        "Listing Google Docs requires Google Drive read scope; connect Google Drive or pass a specific document ID.";
      return { items, deletedExternalIds: [], nextCursor: null, partialWarning };
    }
    throw err;
  }

  const docResults = await mapWithConcurrency(
    docFiles.slice(0, 10).filter((f): f is DriveFile & { id: string } => Boolean(f.id)),
    4,
    async (f): Promise<NormalizedIntegrationItem> => {
      let excerpt = "Google Doc";
      try {
        const doc = await fetchIntegrationJson<GoogleDocResponse>(
          `${DOCS_ORIGIN}/v1/documents/${encodeURIComponent(f.id)}`,
          { providerName: "Google Docs", accessToken: ctx.accessToken, allowedOrigins: [DOCS_ORIGIN] }
        );
        const chunks: string[] = [];
        for (const block of doc.body?.content ?? []) {
          for (const el of block.paragraph?.elements ?? []) {
            if (el.textRun?.content) chunks.push(el.textRun.content);
          }
          if (chunks.join("").length >= 1600) break;
        }
        const extracted = stripHtmlToText(chunks.join(""), 1400);
        if (extracted) excerpt = extracted;
      } catch (err) {
        if (!(err instanceof IntegrationApiError && (err.permissionDenied || err.status === 404))) {
          throw err;
        }
      }

      return {
        externalId: f.id,
        resourceType: "document",
        title: stripHtmlToText(f.name || "Untitled Document", 500) || "Untitled Document",
        excerpt,
        sourceUrl: sanitizeSourceUrl(
          f.webViewLink ?? `https://docs.google.com/document/d/${encodeURIComponent(f.id)}/edit`
        ),
        authorOrSender: f.owners?.[0]?.displayName || f.owners?.[0]?.emailAddress || null,
        occurredAt: f.modifiedTime ?? null,
        visibility: "owner_only",
        metadata: {
          mimeType: "application/vnd.google-apps.document",
        },
      };
    }
  );
  for (const res of docResults) {
    if (res.status === "rejected") throw res.reason;
    items.push(res.value);
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning,
  };
}

interface GoogleSheetResponse {
  spreadsheetId?: string;
  properties?: { title?: string };
  sheets?: Array<{ properties?: { title?: string } }>;
}

export async function syncGoogleSheets(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const items: NormalizedIntegrationItem[] = [];
  let partialWarning: string | undefined;

  let sheetFiles: DriveFile[] = [];
  try {
    const filesRes = await fetchIntegrationJson<DriveFileListResponse>(
      `${GOOGLEAPIS_ORIGIN}/drive/v3/files?q=mimeType%3D'application%2Fvnd.google-apps.spreadsheet'%20and%20trashed%3Dfalse&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,webViewLink,modifiedTime,owners(displayName,emailAddress))`,
      { providerName: "Google Sheets", accessToken: ctx.accessToken, allowedOrigins: [GOOGLEAPIS_ORIGIN] }
    );
    sheetFiles = filesRes.files ?? [];
  } catch (err) {
    if (err instanceof IntegrationApiError && err.permissionDenied) {
      partialWarning =
        "Listing Google Sheets requires Google Drive read scope; connect Google Drive to enumerate spreadsheets.";
      return { items, deletedExternalIds: [], nextCursor: null, partialWarning };
    }
    throw err;
  }

  const sheetResults = await mapWithConcurrency(
    sheetFiles.slice(0, 10).filter((f): f is DriveFile & { id: string } => Boolean(f.id)),
    4,
    async (f): Promise<NormalizedIntegrationItem> => {
      let excerpt = "Google Spreadsheet";
      let sheetNames: string[] = [];
      try {
        const meta = await fetchIntegrationJson<GoogleSheetResponse>(
          `${SHEETS_ORIGIN}/v4/spreadsheets/${encodeURIComponent(f.id)}?includeGridData=false`,
          { providerName: "Google Sheets", accessToken: ctx.accessToken, allowedOrigins: [SHEETS_ORIGIN] }
        );
        sheetNames = (meta.sheets ?? [])
          .map((s) => s.properties?.title)
          .filter((t): t is string => Boolean(t));

        if (sheetNames[0]) {
          const quotedTab = `'${sheetNames[0].replace(/'/g, "''")}'`;
          const range = `${quotedTab}!A1:H10`;
          const valuesRes = await fetchIntegrationJson<{ values?: string[][] }>(
            `${SHEETS_ORIGIN}/v4/spreadsheets/${encodeURIComponent(
              f.id
            )}/values/${encodeURIComponent(range)}`,
            { providerName: "Google Sheets", accessToken: ctx.accessToken, allowedOrigins: [SHEETS_ORIGIN] }
          );
          const rowsText = (valuesRes.values ?? []).map((row) => row.join(" | ")).join("\n");
          if (rowsText) {
            excerpt = stripHtmlToText(`Tabs: ${sheetNames.join(", ")}. Preview: ${rowsText}`, 1400);
          }
        }
      } catch (err) {
        if (!(err instanceof IntegrationApiError && (err.permissionDenied || err.status === 404))) {
          throw err;
        }
      }

      return {
        externalId: f.id,
        resourceType: "spreadsheet",
        title: stripHtmlToText(f.name || "Untitled Spreadsheet", 500) || "Untitled Spreadsheet",
        excerpt,
        sourceUrl: sanitizeSourceUrl(
          f.webViewLink ?? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(f.id)}/edit`
        ),
        authorOrSender: f.owners?.[0]?.displayName || f.owners?.[0]?.emailAddress || null,
        occurredAt: f.modifiedTime ?? null,
        visibility: "owner_only",
        metadata: {
          sheetCount: sheetNames.length,
          tabs: sheetNames.slice(0, 10).join(", "),
        },
      };
    }
  );
  for (const res of sheetResults) {
    if (res.status === "rejected") throw res.reason;
    items.push(res.value);
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning,
  };
}

// ── Live On-Demand Gmail API Helpers (Zero DB Storage) ───────────────────────

interface GmailPart {
  mimeType?: string;
  filename?: string;
  body?: { size?: number; data?: string };
  parts?: GmailPart[];
}

interface GmailFullMessage {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart & {
    headers?: Array<{ name?: string; value?: string }>;
  };
}

interface GmailFullThread {
  id?: string;
  messages?: GmailFullMessage[];
}

function parseEmailAddressHeader(raw: string | null): {
  name: string;
  email: string | null;
} {
  if (!raw) return { name: "Unknown sender", email: null };
  const cleaned = stripHtmlToText(raw, 320);
  const angleMatch = cleaned.match(/^(.*?)\s*<([^<>@\s]+@[^<>@\s]+)>$/);
  if (angleMatch) {
    const name = angleMatch[1].replace(/^["']|["']$/g, "").trim();
    const email = angleMatch[2].trim();
    return { name: name || email, email };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return { name: cleaned, email: cleaned };
  }
  return { name: cleaned || "Unknown sender", email: null };
}

function decodeBase64Url(data: string | undefined): string {
  if (!data) return "";
  try {
    const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(normalized, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function extractGmailParts(
  part: GmailPart | undefined,
  acc: { html: string[]; text: string[]; attachments: EmailAttachmentMeta[] },
  depth = 0
) {
  if (!part || depth > 20) return;
  const mime = (part.mimeType || "").toLowerCase();
  if (part.filename && part.filename.trim().length > 0) {
    acc.attachments.push({
      name: part.filename.trim().slice(0, 180),
      mimeType: mime || "application/octet-stream",
      size: typeof part.body?.size === "number" ? part.body.size : null,
    });
  } else if (mime === "text/html" && part.body?.data) {
    acc.html.push(decodeBase64Url(part.body.data));
  } else if (mime === "text/plain" && part.body?.data) {
    acc.text.push(decodeBase64Url(part.body.data));
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      extractGmailParts(child, acc, depth + 1);
    }
  }
}

export async function fetchGmailThreadsPage(params: {
  accessToken: string;
  pageToken?: string | null;
  folder?: EmailFolderFilter;
  unreadOnly?: boolean;
  hasAttachments?: boolean;
  from?: string;
  to?: string;
  domain?: string;
  dateRange?: "any" | "7d" | "30d" | "90d";
  q?: string;
  maxResults?: number;
}): Promise<{ items: EmailThreadSummary[]; nextPageToken: string | null }> {
  const {
    accessToken,
    pageToken,
    folder = "inbox",
    unreadOnly = false,
    hasAttachments = false,
    from,
    to,
    domain,
    dateRange = "any",
    q,
    maxResults = 20,
  } = params;
  const url = new URL(`${GMAIL_ORIGIN}/gmail/v1/users/me/threads`);
  url.searchParams.set("maxResults", String(Math.min(Math.max(maxResults, 1), 30)));

  if (folder === "inbox") url.searchParams.append("labelIds", "INBOX");
  else if (folder === "starred") url.searchParams.append("labelIds", "STARRED");
  else if (folder === "sent") url.searchParams.append("labelIds", "SENT");
  else if (folder === "drafts") url.searchParams.append("labelIds", "DRAFT");

  if (unreadOnly) {
    url.searchParams.append("labelIds", "UNREAD");
  }

  const queryParts: string[] = [];
  if (folder === "archive") {
    queryParts.push("-in:inbox -in:trash -in:spam -in:drafts");
  }
  if (from && from.trim()) {
    queryParts.push(`from:(${from.trim().replace(/[()"]/g, " ").slice(0, 120)})`);
  }
  if (to && to.trim()) {
    queryParts.push(`to:(${to.trim().replace(/[()"]/g, " ").slice(0, 120)})`);
  }
  if (domain && domain.trim()) {
    const cleanDomain = domain.trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9.-]/g, "");
    if (cleanDomain) queryParts.push(`from:@${cleanDomain}`);
  }
  if (dateRange === "7d") queryParts.push("newer_than:7d");
  else if (dateRange === "30d") queryParts.push("newer_than:30d");
  else if (dateRange === "90d") queryParts.push("newer_than:90d");
  if (hasAttachments) queryParts.push("has:attachment");
  if (q && q.trim()) {
    queryParts.push(q.trim().slice(0, 160));
  }
  if (queryParts.length > 0) {
    url.searchParams.set("q", queryParts.join(" "));
  }
  if (pageToken) {
    url.searchParams.set("pageToken", pageToken);
  }

  const list = await fetchIntegrationJson<GmailThreadList>(url.toString(), {
    providerName: "Gmail",
    accessToken,
    allowedOrigins: [GMAIL_ORIGIN],
  });

  const ids = (list.threads ?? []).map((t) => t.id).filter((id): id is string => Boolean(id));
  if (ids.length === 0) {
    return { items: [], nextPageToken: list.nextPageToken ?? null };
  }

  const details = await mapWithConcurrency(ids, 5, async (tid) => {
    const detail = await fetchIntegrationJson<GmailFullThread>(
      `${GMAIL_ORIGIN}/gmail/v1/users/me/threads/${encodeURIComponent(
        tid
      )}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
      { providerName: "Gmail", accessToken, allowedOrigins: [GMAIL_ORIGIN] }
    );
    const messages = detail.messages ?? [];
    const latest = messages[messages.length - 1];
    if (!latest) return null;

    const subject = getGmailHeader(latest.payload?.headers, "Subject") || "(No subject)";
    const fromRaw = getGmailHeader(latest.payload?.headers, "From");
    const { name: fromName, email: fromEmail } = parseEmailAddressHeader(fromRaw);
    const allLabels = new Set(messages.flatMap((m) => m.labelIds ?? []));

    const summary: EmailThreadSummary = {
      id: tid,
      provider: "gmail",
      subject: decodeHtmlEntities(stripHtmlToText(subject, 300)) || "(No subject)",
      snippet: decodeHtmlEntities(stripHtmlToText(latest.snippet, 300)),
      fromName,
      fromEmail,
      receivedAt: safeEpochMsToIso(latest.internalDate),
      isUnread: allLabels.has("UNREAD"),
      isStarred: allLabels.has("STARRED"),
      hasAttachments: false,
      messageCount: messages.length,
      webUrl: sanitizeSourceUrl(
        `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(tid)}`
      ),
    };
    return summary;
  });

  const items: EmailThreadSummary[] = [];
  for (const res of details) {
    if (res.status === "rejected") throw res.reason;
    if (res.value) items.push(res.value);
  }

  return {
    items,
    nextPageToken: list.nextPageToken ?? null,
  };
}

export async function fetchGmailFolderCounts(
  accessToken: string
): Promise<Partial<Record<EmailFolderFilter, number>>> {
  const labelMap: Array<{ folder: EmailFolderFilter; labelId: string }> = [
    { folder: "inbox", labelId: "INBOX" },
    { folder: "starred", labelId: "STARRED" },
    { folder: "sent", labelId: "SENT" },
    { folder: "drafts", labelId: "DRAFT" },
  ];
  const results = await Promise.allSettled([
    ...labelMap.map(async ({ folder, labelId }) => {
      const res = await fetchIntegrationJson<{ threadsTotal?: number; messagesTotal?: number }>(
        `${GMAIL_ORIGIN}/gmail/v1/users/me/labels/${encodeURIComponent(labelId)}`,
        { providerName: "Gmail", accessToken, allowedOrigins: [GMAIL_ORIGIN] }
      );
      const count =
        typeof res.threadsTotal === "number"
          ? res.threadsTotal
          : typeof res.messagesTotal === "number"
            ? res.messagesTotal
            : 0;
      return { folder, count };
    }),
    (async () => {
      const res = await fetchIntegrationJson<{ resultSizeEstimate?: number }>(
        `${GMAIL_ORIGIN}/gmail/v1/users/me/threads?q=${encodeURIComponent(
          "-in:inbox -in:trash -in:spam -in:drafts"
        )}&maxResults=1`,
        { providerName: "Gmail", accessToken, allowedOrigins: [GMAIL_ORIGIN] }
      );
      return {
        folder: "archive" as EmailFolderFilter,
        count: typeof res.resultSizeEstimate === "number" ? res.resultSizeEstimate : 0,
      };
    })(),
  ]);
  const counts: Partial<Record<EmailFolderFilter, number>> = {};
  for (const r of results) {
    if (r.status === "fulfilled") {
      counts[r.value.folder] = r.value.count;
    }
  }
  return counts;
}

export async function fetchGmailThreadDetail(params: {
  accessToken: string;
  threadId: string;
}): Promise<EmailMessageDetail[]> {
  const { accessToken, threadId } = params;
  const thread = await fetchIntegrationJson<GmailFullThread>(
    `${GMAIL_ORIGIN}/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=full`,
    { providerName: "Gmail", accessToken, allowedOrigins: [GMAIL_ORIGIN] }
  );

  return (thread.messages ?? []).map((msg, idx) => {
    const headers = msg.payload?.headers;
    const { name: fromName, email: fromEmail } = parseEmailAddressHeader(
      getGmailHeader(headers, "From")
    );
    const toRaw = getGmailHeader(headers, "To") || "";
    const ccRaw = getGmailHeader(headers, "Cc") || "";
    const messageIdHeader = getGmailHeader(headers, "Message-ID");

    const acc = { html: [] as string[], text: [] as string[], attachments: [] as EmailAttachmentMeta[] };
    extractGmailParts(msg.payload, acc);

    const rawHtml = acc.html.join("\n").trim();
    const sanitizedHtml = rawHtml
      ? sanitizeEmailHtml(rawHtml, 200_000, { allowRichEmailLayout: true })
      : null;
    const plainText = acc.text.join("\n").trim().slice(0, 20_000);
    const bodyText =
      plainText ||
      (sanitizedHtml ? decodeHtmlEntities(stripHtmlToText(sanitizedHtml, 20_000)) : "") ||
      decodeHtmlEntities(stripHtmlToText(msg.snippet, 2000));

    return {
      id: msg.id || `${threadId}-${idx}`,
      fromName,
      fromEmail,
      to: toRaw ? toRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20) : [],
      cc: ccRaw ? ccRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20) : [],
      sentAt: safeEpochMsToIso(msg.internalDate),
      bodyHtml: sanitizedHtml,
      bodyText,
      attachments: acc.attachments.slice(0, 20),
      messageIdHeader,
    };
  });
}

export async function performGmailThreadAction(params: {
  accessToken: string;
  threadId: string;
  action: EmailActionType;
}): Promise<void> {
  const { accessToken, threadId, action } = params;
  const encodedId = encodeURIComponent(threadId);

  if (action === "trash") {
    await fetchIntegrationJson(`${GMAIL_ORIGIN}/gmail/v1/users/me/threads/${encodedId}/trash`, {
      providerName: "Gmail",
      accessToken,
      method: "POST",
      allowedOrigins: [GMAIL_ORIGIN],
    });
    return;
  }

  const body: { addLabelIds?: string[]; removeLabelIds?: string[] } = {};
  if (action === "mark_read") body.removeLabelIds = ["UNREAD"];
  else if (action === "mark_unread") body.addLabelIds = ["UNREAD"];
  else if (action === "star") body.addLabelIds = ["STARRED"];
  else if (action === "unstar") body.removeLabelIds = ["STARRED"];
  else if (action === "archive") body.removeLabelIds = ["INBOX"];

  await fetchIntegrationJson(`${GMAIL_ORIGIN}/gmail/v1/users/me/threads/${encodedId}/modify`, {
    providerName: "Gmail",
    accessToken,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    allowedOrigins: [GMAIL_ORIGIN],
  });
}

function sanitizeMimeHeader(val: string): string {
  return val.replace(/[\r\n\0]+/g, " ").trim();
}

export async function sendGmailMessage(params: {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
  threadId?: string;
  inReplyTo?: string | null;
}): Promise<{ id?: string; threadId?: string }> {
  const { accessToken, to, subject, bodyText, threadId, inReplyTo } = params;
  const lines = [
    `To: ${sanitizeMimeHeader(to)}`,
    `Subject: ${sanitizeMimeHeader(subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
  ];
  if (inReplyTo) {
    const safeReplyId = sanitizeMimeHeader(inReplyTo);
    lines.push(`In-Reply-To: ${safeReplyId}`);
    lines.push(`References: ${safeReplyId}`);
  }
  lines.push("", bodyText);

  const raw = Buffer.from(lines.join("\r\n"), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  return fetchIntegrationJson<{ id?: string; threadId?: string }>(
    `${GMAIL_ORIGIN}/gmail/v1/users/me/messages/send`,
    {
      providerName: "Gmail",
      accessToken,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        raw,
        ...(threadId ? { threadId } : {}),
      }),
      allowedOrigins: [GMAIL_ORIGIN],
    }
  );
}
