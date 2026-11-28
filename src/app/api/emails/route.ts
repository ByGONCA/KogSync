import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { IntegrationApiError } from "@/lib/integrations/http";
import { getOAuthReadinessMap } from "@/lib/integrations/oauth";
import { getValidIntegrationToken } from "@/lib/integrations/tokens";
import {
  fetchGmailFolderCounts,
  fetchGmailThreadsPage,
  sendGmailMessage,
} from "@/lib/integrations/providers/google";
import {
  fetchOutlookFolderCounts,
  fetchOutlookMessagesPage,
  sendOutlookMessage,
} from "@/lib/integrations/providers/microsoft";
import type {
  EmailFeedResponse,
  EmailFolderFilter,
  EmailProviderId,
  EmailProviderStatus,
  EmailThreadSummary,
} from "@/lib/emails/types";

const EmailsQuerySchema = z.object({
  provider: z.enum(["all", "gmail", "outlook"]).default("all"),
  folder: z.enum(["inbox", "starred", "sent", "drafts", "archive"]).default("inbox"),
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  hasAttachments: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  from: z.string().trim().max(120).optional(),
  to: z.string().trim().max(120).optional(),
  domain: z.string().trim().max(120).optional(),
  dateRange: z.enum(["any", "7d", "30d", "90d"]).default("any"),
  q: z.string().trim().max(160).optional(),
  gmailCursor: z.string().trim().max(500).optional(),
  outlookCursor: z.string().trim().max(2000).optional(),
});

const SendEmailSchema = z.object({
  provider: z.enum(["gmail", "outlook"]),
  to: z.string().trim().email("Enter a valid recipient email address").max(320),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  bodyText: z.string().trim().min(1, "Message body is required").max(20_000),
  threadId: z.string().trim().max(256).regex(/^[A-Za-z0-9_=-]+$/).optional(),
  inReplyTo: z.string().trim().max(320).optional(),
  replyToMessageId: z.string().trim().max(256).regex(/^[A-Za-z0-9_=-]+$/).optional(),
});

async function withAutoRefresh<T>(
  tokenRes: Extract<Awaited<ReturnType<typeof getValidIntegrationToken>>, { ok: true }>,
  fn: (accessToken: string) => Promise<T>
): Promise<T> {
  try {
    return await fn(tokenRes.accessToken);
  } catch (err) {
    if (err instanceof IntegrationApiError && err.reconnectRequired && tokenRes.hasRefreshToken) {
      const refreshed = await tokenRes.refresh();
      if (refreshed.ok) {
        return await fn(refreshed.accessToken);
      }
    }
    throw err;
  }
}

export async function GET(req: Request) {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can access connected mailboxes" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `emails-read:${workspace.id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const url = new URL(req.url);
    const parsed = EmailsQuerySchema.safeParse({
      provider: url.searchParams.get("provider") ?? "all",
      folder: url.searchParams.get("folder") ?? "inbox",
      unreadOnly: url.searchParams.get("unreadOnly") ?? undefined,
      hasAttachments: url.searchParams.get("hasAttachments") ?? undefined,
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
      domain: url.searchParams.get("domain") ?? undefined,
      dateRange: url.searchParams.get("dateRange") ?? "any",
      q: url.searchParams.get("q") ?? undefined,
      gmailCursor: url.searchParams.get("gmailCursor") ?? undefined,
      outlookCursor: url.searchParams.get("outlookCursor") ?? undefined,
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid email query parameters" }, { status: 400 });
    }

    const {
      provider,
      folder,
      unreadOnly,
      hasAttachments,
      from,
      to,
      domain,
      dateRange,
      q,
      gmailCursor,
      outlookCursor,
    } = parsed.data;
    const oauthReady = getOAuthReadinessMap();
    const supabase = await createClient();

    const { data: connRows, error: connErr } = await supabase
      .from("workspace_integrations")
      .select("provider_id, status, display_label, external_account_id")
      .eq("workspace_id", workspace.id)
      .in("provider_id", ["gmail", "outlook"]);

    if (connErr) {
      logger.error("Failed to query email integrations", { error: connErr.message });
      return NextResponse.json({ error: "Failed to load mailbox connections" }, { status: 500 });
    }

    const connMap = new Map(
      (connRows ?? []).map((row) => [row.provider_id as EmailProviderId, row])
    );

    const makeBaseStatus = (p: EmailProviderId): EmailProviderStatus => {
      const row = connMap.get(p);
      const candidates = [row?.display_label, row?.external_account_id].filter(
        (v): v is string => Boolean(v && v.trim())
      );
      const emailCandidate = candidates.find((v) => v.includes("@"));
      const readableCandidate = candidates.find((v) => !/^[0-9a-f]{15,}$/i.test(v));
      return {
        provider: p,
        connected: row?.status === "connected",
        accountLabel: emailCandidate || readableCandidate || null,
        oauthConfigured: Boolean(oauthReady[p]),
        reconnectRequired: row?.status === "expired",
      };
    };

    const providers: EmailFeedResponse["providers"] = {
      gmail: makeBaseStatus("gmail"),
      outlook: makeBaseStatus("outlook"),
    };

    const isInitialLoad = !gmailCursor && !outlookCursor;
    const shouldFetchGmail =
      providers.gmail.connected &&
      (provider === "all" || provider === "gmail") &&
      (isInitialLoad || Boolean(gmailCursor));
    const shouldFetchOutlook =
      providers.outlook.connected &&
      (provider === "all" || provider === "outlook") &&
      (isInitialLoad || Boolean(outlookCursor));

    const [gmailOutcome, outlookOutcome, gmailCountsOutcome, outlookCountsOutcome] =
      await Promise.allSettled([
        shouldFetchGmail
          ? (async () => {
              const tokenRes = await getValidIntegrationToken({
                supabase,
                workspaceId: workspace.id,
                providerId: "gmail",
              });
              if (!tokenRes.ok) {
                providers.gmail.reconnectRequired = tokenRes.reconnectRequired;
                providers.gmail.error = tokenRes.error;
                return { items: [] as EmailThreadSummary[], nextCursor: null as string | null };
              }
              const res = await withAutoRefresh(tokenRes, (accessToken) =>
                fetchGmailThreadsPage({
                  accessToken,
                  pageToken: gmailCursor ?? null,
                  folder,
                  unreadOnly,
                  hasAttachments,
                  from,
                  to,
                  domain,
                  dateRange,
                  q,
                  maxResults: 20,
                })
              );
              return { items: res.items, nextCursor: res.nextPageToken };
            })()
          : Promise.resolve({ items: [] as EmailThreadSummary[], nextCursor: null as string | null }),

        shouldFetchOutlook
          ? (async () => {
              const tokenRes = await getValidIntegrationToken({
                supabase,
                workspaceId: workspace.id,
                providerId: "outlook",
              });
              if (!tokenRes.ok) {
                providers.outlook.reconnectRequired = tokenRes.reconnectRequired;
                providers.outlook.error = tokenRes.error;
                return { items: [] as EmailThreadSummary[], nextCursor: null as string | null };
              }
              const res = await withAutoRefresh(tokenRes, (accessToken) =>
                fetchOutlookMessagesPage({
                  accessToken,
                  nextLink: outlookCursor ?? null,
                  folder,
                  unreadOnly,
                  hasAttachments,
                  from,
                  to,
                  domain,
                  dateRange,
                  q,
                  top: 25,
                })
              );
              return { items: res.items, nextCursor: res.nextLink };
            })()
          : Promise.resolve({ items: [] as EmailThreadSummary[], nextCursor: null as string | null }),

        isInitialLoad && providers.gmail.connected && (provider === "all" || provider === "gmail")
          ? (async () => {
              const tokenRes = await getValidIntegrationToken({
                supabase,
                workspaceId: workspace.id,
                providerId: "gmail",
              });
              return tokenRes.ok
                ? withAutoRefresh(tokenRes, (accessToken) => fetchGmailFolderCounts(accessToken))
                : {};
            })()
          : Promise.resolve({} as Partial<Record<EmailFolderFilter, number>>),

        isInitialLoad && providers.outlook.connected && (provider === "all" || provider === "outlook")
          ? (async () => {
              const tokenRes = await getValidIntegrationToken({
                supabase,
                workspaceId: workspace.id,
                providerId: "outlook",
              });
              return tokenRes.ok
                ? withAutoRefresh(tokenRes, (accessToken) => fetchOutlookFolderCounts(accessToken))
                : {};
            })()
          : Promise.resolve({} as Partial<Record<EmailFolderFilter, number>>),
      ]);

    const mergedItems: EmailThreadSummary[] = [];
    let nextGmailCursor: string | null = null;
    let nextOutlookCursor: string | null = null;

    if (gmailOutcome.status === "fulfilled") {
      mergedItems.push(...gmailOutcome.value.items);
      nextGmailCursor = gmailOutcome.value.nextCursor;
    } else {
      const err = gmailOutcome.reason;
      if (err instanceof IntegrationApiError) {
        providers.gmail.reconnectRequired = err.reconnectRequired;
        providers.gmail.rateLimited = err.rateLimited;
        providers.gmail.error = err.message;
      } else {
        providers.gmail.error = "Unable to fetch Gmail threads right now.";
      }
    }

    if (outlookOutcome.status === "fulfilled") {
      mergedItems.push(...outlookOutcome.value.items);
      nextOutlookCursor = outlookOutcome.value.nextCursor;
    } else {
      const err = outlookOutcome.reason;
      if (err instanceof IntegrationApiError) {
        providers.outlook.reconnectRequired = err.reconnectRequired;
        providers.outlook.rateLimited = err.rateLimited;
        providers.outlook.error = err.message;
      } else {
        providers.outlook.error = "Unable to fetch Outlook messages right now.";
      }
    }

    mergedItems.sort((a, b) => {
      const ta = a.receivedAt ? Date.parse(a.receivedAt) : 0;
      const tb = b.receivedAt ? Date.parse(b.receivedAt) : 0;
      return tb - ta;
    });

    const folderCounts: Partial<Record<EmailFolderFilter, number>> = {};
    if (isInitialLoad) {
      const addCounts = (src: Partial<Record<EmailFolderFilter, number>>) => {
        for (const [k, v] of Object.entries(src) as Array<[EmailFolderFilter, number]>) {
          if (typeof v === "number") {
            folderCounts[k] = (folderCounts[k] ?? 0) + v;
          }
        }
      };
      if (gmailCountsOutcome.status === "fulfilled") addCounts(gmailCountsOutcome.value);
      if (outlookCountsOutcome.status === "fulfilled") addCounts(outlookCountsOutcome.value);
    }

    const response: EmailFeedResponse = {
      items: mergedItems,
      cursors: {
        gmail: nextGmailCursor,
        outlook: nextOutlookCursor,
      },
      hasMore: Boolean(nextGmailCursor || nextOutlookCursor),
      ...(isInitialLoad ? { folderCounts } : {}),
      providers,
    };

    return NextResponse.json(response);
  } catch (err) {
    logger.error("Unexpected error in GET /api/emails", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can send emails" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `emails-send:${workspace.id}`,
      30,
      15 * 60 * 1000,
      { failClosedInProd: true }
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many send requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = SendEmailSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid email payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const tokenRes = await getValidIntegrationToken({
      supabase,
      workspaceId: workspace.id,
      providerId: parsed.data.provider,
    });

    if (!tokenRes.ok) {
      return NextResponse.json(
        { ok: false, reconnectRequired: tokenRes.reconnectRequired, error: tokenRes.error },
        { status: tokenRes.statusCode }
      );
    }

    if (parsed.data.provider === "gmail") {
      const result = await withAutoRefresh(tokenRes, (accessToken) =>
        sendGmailMessage({
          accessToken,
          to: parsed.data.to,
          subject: parsed.data.subject,
          bodyText: parsed.data.bodyText,
          threadId: parsed.data.threadId,
          inReplyTo: parsed.data.inReplyTo,
        })
      );
      return NextResponse.json({ ok: true, result });
    }

    await withAutoRefresh(tokenRes, (accessToken) =>
      sendOutlookMessage({
        accessToken,
        to: parsed.data.to,
        subject: parsed.data.subject,
        bodyText: parsed.data.bodyText,
        replyToMessageId: parsed.data.replyToMessageId,
      })
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof IntegrationApiError) {
      return NextResponse.json(
        {
          ok: false,
          reconnectRequired: err.reconnectRequired,
          rateLimited: err.rateLimited,
          error: err.message,
        },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
      );
    }
    logger.error("Unexpected error in POST /api/emails", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
