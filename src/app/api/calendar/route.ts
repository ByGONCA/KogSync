import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { INTEGRATION_BY_ID } from "@/lib/integrations/catalog";
import { IntegrationApiError, sanitizeSourceUrl } from "@/lib/integrations/http";
import { getOAuthReadinessMap } from "@/lib/integrations/oauth";
import { getValidIntegrationToken } from "@/lib/integrations/tokens";
import { fetchCalendarItemsForProvider } from "@/lib/calendar/live-providers";
import {
  CALENDAR_PROVIDER_IDS,
  type CalendarFeedResponse,
  type CalendarProviderId,
  type CalendarProviderStatus,
  type UnifiedCalendarItem,
} from "@/lib/calendar/types";

const MAX_WINDOW_MS = 95 * 24 * 60 * 60 * 1000;

const CalendarQuerySchema = z.object({
  start: z.string().datetime({ offset: true }),
  end: z.string().datetime({ offset: true }),
});

const CreateCalendarItemSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(300),
  description: z.string().trim().max(4000).default(""),
  itemType: z.enum(["event", "task", "reminder"]).default("event"),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }).nullable().optional(),
  allDay: z.boolean().default(false),
  location: z.string().trim().max(300).nullable().optional(),
  meetingUrl: z.string().trim().max(1024).nullable().optional(),
  visibility: z.enum(["owner_only", "workspace"]).default("workspace"),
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
    const userId = membership.user_id;

    const rate = await checkDistributedRateLimit(
      `calendar-read:${workspace.id}:${userId}`,
      90,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const url = new URL(req.url);
    const now = new Date();
    const defaultStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const defaultEnd = new Date(now.getFullYear(), now.getMonth() + 1, 7, 23, 59, 59).toISOString();

    const parsed = CalendarQuerySchema.safeParse({
      start: url.searchParams.get("start") ?? defaultStart,
      end: url.searchParams.get("end") ?? defaultEnd,
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid calendar date window" }, { status: 400 });
    }

    const startMs = Date.parse(parsed.data.start);
    const endMs = Date.parse(parsed.data.end);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs || endMs - startMs > MAX_WINDOW_MS) {
      return NextResponse.json(
        { error: "Calendar date window must be between 0 and 95 days" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const oauthReady = getOAuthReadinessMap();

    let nativeQuery = supabase
      .from("workspace_calendar_items")
      .select(
        "id, title, description, item_type, status, start_at, end_at, all_day, location, meeting_url, visibility, created_by"
      )
      .eq("workspace_id", workspace.id)
      .gte("start_at", parsed.data.start)
      .lte("start_at", parsed.data.end);

    if (membership.role !== "owner") {
      nativeQuery = nativeQuery.or(`visibility.eq.workspace,created_by.eq.${userId}`);
    }

    const [connRes, nativeRes] = await Promise.all([
      supabase
        .from("workspace_integrations")
        .select("provider_id, status, display_label, external_account_id, config")
        .eq("workspace_id", workspace.id)
        .in("provider_id", [...CALENDAR_PROVIDER_IDS])
        .limit(50),
      nativeQuery.order("start_at", { ascending: true }).limit(200),
    ]);

    if (connRes.error) {
      logger.error("Failed to query calendar integrations", { error: connRes.error.message });
      return NextResponse.json({ error: "Failed to load calendar connections" }, { status: 500 });
    }

    const connMap = new Map(
      (connRes.data ?? []).map((r) => [r.provider_id as CalendarProviderId, r])
    );

    const providers: CalendarProviderStatus[] = CALENDAR_PROVIDER_IDS.map((pid) => {
      const cat = INTEGRATION_BY_ID.get(pid);
      const row = connMap.get(pid);
      const candidates = [row?.display_label, row?.external_account_id].filter(
        (v): v is string => Boolean(v && v.trim())
      );
      const emailCandidate = candidates.find((v) => v.includes("@"));
      const readableCandidate = candidates.find((v) => !/^[0-9a-f]{15,}$/i.test(v));
      return {
        providerId: pid,
        name: cat?.name ?? pid,
        category: cat?.category ?? "Integrations",
        logoSrc: cat?.logoSrc ?? "/Logos/google-calendar.svg",
        darkInvert: cat?.darkInvert,
        authMode: cat?.authMode ?? "oauth2",
        connected: row?.status === "connected",
        oauthConfigured: Boolean(oauthReady[pid]),
        reconnectRequired: row?.status === "expired",
        accountLabel: emailCandidate || readableCandidate || null,
        itemCount: 0,
      };
    });

    const mergedItems: UnifiedCalendarItem[] = [];

    // 1. Native KogSync calendar items (events, tasks, reminders)
    if (!nativeRes.error && Array.isArray(nativeRes.data)) {
      for (const row of nativeRes.data) {
        if (row.status === "cancelled") continue;
        mergedItems.push({
          id: `native:${row.id}`,
          externalId: row.id,
          source: "native",
          kind: row.item_type === "task" ? "task" : row.item_type === "reminder" ? "reminder" : "event",
          title: row.title,
          description: row.description ?? "",
          startAt: row.start_at,
          endAt: row.end_at,
          allDay: row.all_day,
          location: row.location,
          meetingUrl: sanitizeSourceUrl(row.meeting_url),
          sourceUrl: null,
          organizer: null,
          status: row.status,
          completed: row.status === "completed",
          editable: row.created_by === userId || membership.role === "owner",
          providerName: "KogSync",
          providerLogoSrc: null,
        });
      }
    } else if (nativeRes.error) {
      // Non-fatal if migration hasn't been applied yet in local dev
      logger.warn("Native calendar query skipped", { error: nativeRes.error.message });
    }

    // 2. Live on-demand fetch from all connected external providers (parallel, zero DB writes)
    if (membership.role === "owner") {
      const connectedProviders = providers.filter((p) => p.connected);
      const liveResults = await Promise.allSettled(
        connectedProviders.map(async (p) => {
          const tokenRes = await getValidIntegrationToken({
            supabase,
            workspaceId: workspace.id,
            providerId: p.providerId,
          });
          if (!tokenRes.ok) {
            p.reconnectRequired = tokenRes.reconnectRequired;
            p.error = tokenRes.error;
            return [] as UnifiedCalendarItem[];
          }
          const rawConfig = connMap.get(p.providerId)?.config;
          const config: Record<string, string> = {};
          if (rawConfig && typeof rawConfig === "object" && !Array.isArray(rawConfig)) {
            for (const [k, v] of Object.entries(rawConfig)) {
              if (typeof v === "string") config[k] = v;
            }
          }
          const items = await withAutoRefresh(tokenRes, (accessToken) =>
            fetchCalendarItemsForProvider({
              providerId: p.providerId,
              accessToken,
              authType: tokenRes.authType,
              config,
              windowStartIso: parsed.data.start,
              windowEndIso: parsed.data.end,
            })
          );
          p.itemCount = items.length;
          return items;
        })
      );

      liveResults.forEach((outcome, idx) => {
        const providerStatus = connectedProviders[idx];
        if (outcome.status === "fulfilled") {
          mergedItems.push(...outcome.value);
        } else {
          const err = outcome.reason;
          if (err instanceof IntegrationApiError) {
            providerStatus.reconnectRequired = err.reconnectRequired;
            providerStatus.rateLimited = err.rateLimited;
            providerStatus.error = err.message;
          } else {
            providerStatus.error = `Unable to fetch ${providerStatus.name} right now.`;
          }
        }
      });
    }

    mergedItems.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));

    const payload: CalendarFeedResponse = {
      items: mergedItems,
      providers,
      window: {
        start: parsed.data.start,
        end: parsed.data.end,
      },
      fetchedAt: new Date().toISOString(),
    };

    return NextResponse.json(payload);
  } catch (err) {
    logger.error("Unexpected error in GET /api/calendar", {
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
    const userId = membership.user_id;

    const rate = await checkDistributedRateLimit(
      `calendar-write:${workspace.id}:${userId}`,
      40,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = CreateCalendarItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid calendar item payload" },
        { status: 400 }
      );
    }

    const {
      title,
      description,
      itemType,
      startAt,
      endAt,
      allDay,
      location,
      meetingUrl,
      visibility,
    } = parsed.data;

    if (endAt && Date.parse(endAt) < Date.parse(startAt)) {
      return NextResponse.json(
        { error: "End time must be after start time" },
        { status: 400 }
      );
    }

    const safeMeetingUrl = meetingUrl ? sanitizeSourceUrl(meetingUrl) : null;
    if (meetingUrl && !safeMeetingUrl) {
      return NextResponse.json({ error: "Meeting URL must be a valid http(s) URL" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_calendar_items")
      .insert({
        workspace_id: workspace.id,
        created_by: userId,
        title,
        description,
        item_type: itemType,
        status: "scheduled",
        start_at: startAt,
        end_at: endAt ?? null,
        all_day: allDay,
        location: location || null,
        meeting_url: safeMeetingUrl,
        visibility,
      })
      .select(
        "id, title, description, item_type, status, start_at, end_at, all_day, location, meeting_url"
      )
      .single();

    if (error || !data) {
      logger.error("Failed to create calendar item", { error: error?.message });
      return NextResponse.json({ error: "Failed to save calendar item" }, { status: 500 });
    }

    const created: UnifiedCalendarItem = {
      id: `native:${data.id}`,
      externalId: data.id,
      source: "native",
      kind:
        data.item_type === "task"
          ? "task"
          : data.item_type === "reminder"
            ? "reminder"
            : "event",
      title: data.title,
      description: data.description,
      startAt: data.start_at,
      endAt: data.end_at,
      allDay: data.all_day,
      location: data.location,
      meetingUrl: data.meeting_url,
      sourceUrl: null,
      organizer: null,
      status: data.status,
      completed: data.status === "completed",
      editable: true,
      providerName: "KogSync",
      providerLogoSrc: null,
    };

    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/calendar", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
