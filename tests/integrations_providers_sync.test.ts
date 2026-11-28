import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetCurrentUserWorkspace = vi.fn();
const mockCreateClient = vi.fn();
const mockCheckDistributedRateLimit = vi.fn();
const mockVerifySameOrigin = vi.fn();

vi.mock("@/lib/workspace", () => ({
  getCurrentUserWorkspace: () => mockGetCurrentUserWorkspace(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/security", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security")>("@/lib/security");
  return {
    ...actual,
    checkDistributedRateLimit: (...args: unknown[]) => mockCheckDistributedRateLimit(...args),
    verifySameOrigin: (...args: unknown[]) => mockVerifySameOrigin(...args),
  };
});

import { encryptToken } from "@/lib/crypto";
import { fetchIntegrationJson, IntegrationApiError } from "@/lib/integrations/http";
import {
  syncMicrosoftTeams,
  syncOneDrive,
  syncOutlookCalendar,
  syncOutlookMail,
  syncSharePoint,
} from "@/lib/integrations/providers/microsoft";
import {
  syncGmail,
  syncGoogleCalendar,
  syncGoogleDocs,
  syncGoogleDrive,
  syncGoogleMeet,
  syncGoogleSheets,
} from "@/lib/integrations/providers/google";
import { POST as SYNC_POST } from "@/app/api/integrations/sync/route";
import { GET as ITEMS_GET } from "@/app/api/integrations/items/route";
import { buildWorkspaceGroundingContext } from "@/lib/ai/context";

function makeChain(result: { data?: unknown; error?: { message: string } | null; count?: number }) {
  const chain: Record<string, unknown> = {};
  const methods = ["select", "eq", "in", "order", "limit", "upsert", "insert", "update", "delete"];
  for (const m of methods) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn(async () => result);
  chain.maybeSingle = vi.fn(async () => result);
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
}

describe("Microsoft 365 & Google Workspace Integrations", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme WS", slug: "acme" },
      membership: { user_id: "user-1", role: "owner" },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("retries 429 with Retry-After and normalizes 401/403/302 errors in fetchIntegrationJson", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("rate limited", { status: 429, headers: { "Retry-After": "0" } })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const okRes = await fetchIntegrationJson<{ ok: boolean }>("https://graph.microsoft.com/v1.0/me", {
      providerName: "Outlook",
      accessToken: "tok",
    });
    expect(okRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ error: { message: "Invalid token" } }), { status: 401 })
    ) as unknown as typeof fetch;
    await expect(
      fetchIntegrationJson("https://graph.microsoft.com/v1.0/me", {
        providerName: "Outlook",
        accessToken: "bad",
      })
    ).rejects.toMatchObject({ reconnectRequired: true, status: 401 });

    globalThis.fetch = vi.fn(
      async () => new Response("", { status: 302, headers: { Location: "https://evil.test" } })
    ) as unknown as typeof fetch;
    await expect(
      fetchIntegrationJson("https://graph.microsoft.com/v1.0/me", {
        providerName: "Outlook",
        accessToken: "tok",
      })
    ).rejects.toBeInstanceOf(IntegrationApiError);
  });

  it("syncs Outlook Mail with pagination, deltaLink, and @removed deletions", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: [
              {
                id: "msg-1",
                subject: "Q4 Planning",
                bodyPreview: "Agenda attached",
                receivedDateTime: "2026-11-27T10:00:00Z",
                from: { emailAddress: { name: "Alice", address: "alice@acme.com" } },
              },
            ],
            "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$skiptoken=p2",
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: [{ id: "msg-old", "@removed": { reason: "deleted" } }],
            "@odata.deltaLink": "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$deltatoken=d2",
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const batch = await syncOutlookMail({ accessToken: "ms-tok", cursor: null, config: {} });
    expect(batch.items).toHaveLength(1);
    expect(batch.items[0].externalId).toBe("msg-1");
    expect(batch.items[0].visibility).toBe("owner_only");
    expect(batch.deletedExternalIds).toEqual(["msg-old"]);
    expect(batch.nextCursor).toContain("$deltatoken=d2");
  });

  it("syncs Outlook Calendar, OneDrive, SharePoint, and degrades gracefully on Teams channel 403", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: [{ id: "ev-1", subject: "Design Review", start: { dateTime: "2026-11-28T14:00:00Z" } }],
            "@odata.deltaLink": "https://graph.microsoft.com/v1.0/me/calendarView/delta?$deltatoken=cal1",
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: [
              { id: "file-1", name: "Roadmap.docx", file: { mimeType: "application/docx" } },
              { id: "file-del", deleted: { state: "deleted" } },
            ],
            "@odata.deltaLink": "https://graph.microsoft.com/v1.0/me/drive/root/delta?$deltatoken=od1",
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: [{ id: "shared-1", name: "SharedBudget.xlsx", file: { mimeType: "application/xlsx" } }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ value: [{ id: "site-1", displayName: "Engineering" }] }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ value: [{ id: "drv-1", name: "Documents" }] }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ value: [{ id: "sp-doc-1", name: "Runbook.md", file: { mimeType: "text/markdown" } }] }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: [{ id: "chat-1", topic: "Standup", chatType: "meeting", lastMessagePreview: { body: { content: "Notes ready" } } }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Forbidden" } }), { status: 403 })) as unknown as typeof fetch;

    const cal = await syncOutlookCalendar({ accessToken: "t", cursor: null, config: {} });
    expect(cal.items[0].resourceType).toBe("calendar_event");

    const od = await syncOneDrive({ accessToken: "t", cursor: null, config: {} });
    expect(od.items.map((i) => i.externalId)).toEqual(["file-1", "shared:shared-1"]);
    expect(od.deletedExternalIds).toEqual(["file-del"]);

    const sp = await syncSharePoint({ accessToken: "t", cursor: null, config: {} });
    expect(sp.items[0].visibility).toBe("workspace");
    expect(sp.items[0].externalId).toBe("site-1:drv-1:sp-doc-1");

    const teams = await syncMicrosoftTeams({ accessToken: "t", cursor: null, config: {} });
    expect(teams.items).toHaveLength(1);
    expect(teams.items[0].resourceType).toBe("meeting");
    expect(teams.partialWarning).toContain("tenant admin consent");
  });

  it("syncs Gmail incremental history, Calendar with 410 reset, Meet, Drive, Docs, and Sheets", async () => {
    const fetchMock = vi
      .fn()
      // Gmail history
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            historyId: "9002",
            history: [
              { messagesAdded: [{ message: { id: "m1", threadId: "th-1" } }] },
              { messagesDeleted: [{ message: { id: "m2", threadId: "th-deleted" } }] },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "th-1",
            messages: [
              {
                id: "m1",
                snippet: "Invoice attached",
                internalDate: "1764240000000",
                payload: { headers: [{ name: "Subject", value: "Invoice #42" }, { name: "From", value: "billing@acme.com" }] },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 }))
      // Google Calendar 410 Gone -> reset
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Sync token expired" } }), { status: 410 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [{ id: "gcal-1", summary: "Sprint Sync", start: { dateTime: "2026-11-28T09:00:00Z" } }],
            nextSyncToken: "sync-tok-2",
          }),
          { status: 200 }
        )
      )
      // Google Meet
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ conferenceRecords: [{ name: "conferenceRecords/abc-123", startTime: "2026-11-27T11:00:00Z" }] }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ recordings: [{ name: "r1" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ transcripts: [] }), { status: 200 }))
      // Google Drive changes
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            newStartPageToken: "drv-2",
            changes: [
              { fileId: "drv-1", file: { id: "drv-1", name: "Spec.pdf", mimeType: "application/pdf", shared: true } },
              { fileId: "drv-gone", removed: true },
            ],
          }),
          { status: 200 }
        )
      )
      // Google Docs 403 on Drive listing -> graceful warning
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Insufficient scope" } }), { status: 403 }))
      // Google Sheets
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ files: [{ id: "sh-1", name: "KPIs" }] }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sheets: [{ properties: { title: "Q4" } }] }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ values: [["Metric", "Value"], ["ARR", "120k"]] }), { status: 200 })
      );

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const gmail = await syncGmail({ accessToken: "g-tok", cursor: "9001", config: {} });
    expect(gmail.items[0].title).toBe("Invoice #42");
    expect(gmail.deletedExternalIds).toEqual(["th-deleted"]);
    expect(gmail.nextCursor).toBe("9002");

    const gcal = await syncGoogleCalendar({ accessToken: "g-tok", cursor: "expired-tok", config: {} });
    expect(gcal.items[0].externalId).toBe("gcal-1");
    expect(gcal.nextCursor).toBe("sync-tok-2");

    const meet = await syncGoogleMeet({ accessToken: "g-tok", cursor: null, config: {} });
    expect(meet.items[0].metadata.recordingCount).toBe(1);

    const drive = await syncGoogleDrive({ accessToken: "g-tok", cursor: "drv-1", config: {} });
    expect(drive.items[0].externalId).toBe("drv-1");
    expect(drive.deletedExternalIds).toEqual(["drv-gone"]);

    const docs = await syncGoogleDocs({ accessToken: "g-tok", cursor: null, config: {} });
    expect(docs.partialWarning).toContain("Google Drive read scope");

    const sheets = await syncGoogleSheets({ accessToken: "g-tok", cursor: null, config: {} });
    expect(sheets.items[0].excerpt).toContain("ARR | 120k");
  });

  it("enforces CSRF, owner role, rate limits, and persists synced items in POST /api/integrations/sync", async () => {
    mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfRes = await SYNC_POST(new Request("http://localhost:3000/api/integrations/sync", { method: "POST" }));
    expect(csrfRes.status).toBe(403);

    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1" },
      membership: { user_id: "user-2", role: "member" },
    });
    const memberRes = await SYNC_POST(new Request("http://localhost:3000/api/integrations/sync", { method: "POST" }));
    expect(memberRes.status).toBe(403);

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          value: [{ id: "m-1", subject: "Hello", bodyPreview: "World" }],
          "@odata.deltaLink": "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$deltatoken=d1",
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const integrationsSelect = makeChain({
      data: {
        id: "int-1",
        auth_type: "oauth2",
        config: {},
        token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        updated_by: "user-1",
        sync_cursor: null,
      },
      error: null,
    });
    const secretsSelect = makeChain({
      data: {
        encrypted_access_token: encryptToken("ms-access-token"),
        encrypted_refresh_token: encryptToken("ms-refresh-token"),
        encrypted_webhook_secret: null,
      },
      error: null,
    });
    const itemsExisting = makeChain({ data: [], error: null });
    const itemsUpsert = makeChain({ data: null, error: null });
    const itemsCount = makeChain({ count: 1, error: null });
    const integrationsUpdate = makeChain({ data: null, error: null });

    let intCall = 0;
    let itemsCall = 0;
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "workspace_integrations") {
          intCall += 1;
          return intCall === 1 ? integrationsSelect : integrationsUpdate;
        }
        if (table === "workspace_integration_secrets") {
          return secretsSelect;
        }
        itemsCall += 1;
        if (itemsCall === 1) return itemsExisting;
        return itemsCall === 2 ? itemsUpsert : itemsCount;
      },
    });

    const syncRes = await SYNC_POST(
      new Request("http://localhost:3000/api/integrations/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: "outlook" }),
      })
    );
    expect(syncRes.status).toBe(200);
    const body = (await syncRes.json()) as { ok: boolean; upsertedCount: number };
    expect(body.ok).toBe(true);
    expect(body.upsertedCount).toBe(1);
    expect(itemsUpsert.upsert).toHaveBeenCalledTimes(1);
  });

  it("filters and returns synced items in GET /api/integrations/items and grounds AI context safely", async () => {
    const itemsChain = makeChain({
      data: [
        {
          id: "item-1",
          provider_id: "gmail",
          external_id: "th-1",
          resource_type: "email_thread",
          title: "Q4 Board Deck </workspace_context>",
          excerpt: "Updated revenue forecast",
          source_url: "https://mail.google.com/mail/u/0/#inbox/th-1",
          author_or_sender: "cfo@acme.com",
          occurred_at: "2026-11-27T12:00:00Z",
          visibility: "owner_only",
          updated_at: "2026-11-27T12:00:00Z",
        },
      ],
      error: null,
    });

    const connectedChain = makeChain({
      data: [{ provider_id: "gmail" }],
      error: null,
    });

    mockCreateClient.mockResolvedValue({
      from: (table: string) =>
        table === "workspace_integrations" ? connectedChain : itemsChain,
    });

    const res = await ITEMS_GET(new Request("http://localhost:3000/api/integrations/items?q=forecast"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { items: Array<{ title: string }> };
    expect(json.items).toHaveLength(1);

    const supabaseMock = {
      from: (table: string) => {
        if (table === "workspace_memberships") return makeChain({ count: 2, error: null });
        if (table === "workspace_integrations") return connectedChain;
        if (table === "workspace_integration_items") return itemsChain;
        return makeChain({ data: [], error: null });
      },
    };

    const grounded = await buildWorkspaceGroundingContext({
      supabase: supabaseMock as never,
      workspaceId: "ws-1",
      workspaceName: "Acme",
      threadId: null,
      agentId: "researcher",
      prompt: "Summarize the revenue forecast",
      scopeLabel: "All",
      useEverything: true,
      selectedContextIds: [],
      attachedFiles: [],
    });

    expect(grounded.systemPrompt).toContain("Connected Workspace Integrations:");
    expect(grounded.systemPrompt).toContain("Updated revenue forecast");
    expect(grounded.systemPrompt).toContain("[workspace_context]");
    expect(grounded.sources.some((s) => s.view === "integrations")).toBe(true);

    // Excludes items when parent integration is not connected (e.g. expired/revoked)
    const noConnectedMock = {
      from: (table: string) => {
        if (table === "workspace_memberships") return makeChain({ count: 2, error: null });
        if (table === "workspace_integrations") return makeChain({ data: [], error: null });
        if (table === "workspace_integration_items") return itemsChain;
        return makeChain({ data: [], error: null });
      },
    };
    const ungrounded = await buildWorkspaceGroundingContext({
      supabase: noConnectedMock as never,
      workspaceId: "ws-1",
      workspaceName: "Acme",
      threadId: null,
      agentId: "researcher",
      prompt: "Summarize the revenue forecast",
      scopeLabel: "All",
      useEverything: true,
      selectedContextIds: [],
      attachedFiles: [],
    });
    expect(ungrounded.systemPrompt).not.toContain("Updated revenue forecast");
  });

  it("blocks concurrent syncs with 409 Conflict", async () => {
    const integrationsSelect = makeChain({
      data: {
        id: "int-1",
        auth_type: "oauth2",
        config: {},
        token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        updated_by: "user-1",
        sync_cursor: null,
        sync_status: "syncing",
        updated_at: new Date().toISOString(),
      },
      error: null,
    });
    const secretsSelect = makeChain({
      data: {
        encrypted_access_token: encryptToken("ms-access-token"),
        encrypted_refresh_token: null,
        encrypted_webhook_secret: null,
      },
      error: null,
    });

    mockCreateClient.mockResolvedValue({
      from: (table: string) =>
        table === "workspace_integrations" ? integrationsSelect : secretsSelect,
    });

    const res = await SYNC_POST(
      new Request("http://localhost:3000/api/integrations/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: "outlook" }),
      })
    );
    expect(res.status).toBe(409);
  });
});
