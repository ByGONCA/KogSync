import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { DEFAULT_METRIC_SNAPSHOTS, DEFAULT_OVERVIEW_WIDGETS } from "@/lib/overview/defaults";
import { INTEGRATION_CATALOG } from "@/lib/integrations/catalog";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import type { Json } from "@/types/database";

const WIDGET_COLUMNS =
  "id, workspace_id, created_by, title, subtitle, widget_type, data_source, span, position, config, created_at, updated_at";
const SNAPSHOT_COLUMNS =
  "id, workspace_id, metric_key, period_label, period_order, value, secondary_value, metadata, recorded_at";

const WidgetTypeSchema = z.enum([
  "kpi",
  "area",
  "bar",
  "stacked_bar",
  "donut",
  "radar",
  "heatmap",
  "funnel",
  "gauge",
  "scatter",
  "treemap",
  "table",
  "revenue_calendar",
]);

const CreateWidgetSchema = z.object({
  title: z.string().trim().min(1).max(80),
  subtitle: z.string().trim().max(140).nullable().optional(),
  widget_type: WidgetTypeSchema,
  data_source: z.enum(["live_workspace", "finance_live", "custom"]).default("custom"),
  span: z.number().int().min(1).max(4).default(2),
  config: z
    .record(z.string().max(64), z.unknown())
    .refine((v) => Object.keys(v).length <= 50 && JSON.stringify(v).length <= 16384, {
      message: "Widget config exceeds maximum allowed size",
    })
    .default({}),
});

const BatchActionSchema = z.union([
  z.object({
    orderedIds: z.array(z.string().uuid()).min(1).max(50),
  }),
  z.object({
    reset: z.literal(true),
  }),
]);

// Prevents duplicate seeding when React Strict Mode or concurrent requests hit GET simultaneously
const seedingLocks = new Map<string, Promise<void>>();

export async function GET(request?: Request) {
  try {
    const rawRange = request ? new URL(request.url).searchParams.get("range") : null;
    const range: "1D" | "7D" | "30D" | "90D" | "1Y" =
      rawRange === "1D" ||
      rawRange === "7D" ||
      rawRange === "30D" ||
      rawRange === "90D" ||
      rawRange === "1Y"
        ? rawRange
        : "30D";
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `overview-read:${workspace.id}:${membership.user_id}`,
      60,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const supabase = await createClient();

    // Fetch widgets & snapshots in parallel
    const [widgetsRes, snapshotsRes] = await Promise.all([
      supabase
        .from("dashboard_widgets")
        .select(WIDGET_COLUMNS)
        .eq("workspace_id", workspace.id)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(50),
      supabase
        .from("workspace_metric_snapshots")
        .select(SNAPSHOT_COLUMNS)
        .eq("workspace_id", workspace.id)
        .order("period_order", { ascending: true })
        .limit(100),
    ]);

    if (widgetsRes.error) {
      logger.error("Failed to fetch dashboard_widgets", { error: widgetsRes.error.message });
      return NextResponse.json({ error: "Failed to load dashboard widgets" }, { status: 500 });
    }

    let widgets = widgetsRes.data ?? [];
    let snapshots = snapshotsRes.data ?? [];

    // Seed baseline metric snapshots if empty
    if (snapshots.length === 0) {
      const seedSnapshots = DEFAULT_METRIC_SNAPSHOTS.map((s) => ({
        ...s,
        workspace_id: workspace.id,
      }));
      const { data: insertedSnapshots, error: snapInsertErr } = await supabase
        .from("workspace_metric_snapshots")
        .upsert(seedSnapshots, { onConflict: "workspace_id,metric_key,period_label" })
        .select(SNAPSHOT_COLUMNS);
      if (!snapInsertErr && insertedSnapshots) {
        snapshots = insertedSnapshots;
      }
    }

    // Seed starter widgets on first load if workspace has none (with concurrency lock)
    if (widgets.length === 0) {
      let lock = seedingLocks.get(workspace.id);
      if (!lock) {
        lock = (async () => {
          const { count } = await supabase
            .from("dashboard_widgets")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", workspace.id);
          if ((count ?? 0) === 0) {
            const seedWidgets = DEFAULT_OVERVIEW_WIDGETS.map((w) => ({
              workspace_id: workspace.id,
              title: w.title,
              subtitle: w.subtitle,
              widget_type: w.widget_type,
              data_source: w.data_source,
              span: w.span,
              position: w.position,
              config: w.config as unknown as Json,
            }));
            await supabase.from("dashboard_widgets").insert(seedWidgets);
          }
        })().finally(() => {
          seedingLocks.delete(workspace.id);
        });
        seedingLocks.set(workspace.id, lock);
      }
      await lock;

      const { data: refetched, error: refetchErr } = await supabase
        .from("dashboard_widgets")
        .select(WIDGET_COLUMNS)
        .eq("workspace_id", workspace.id)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(50);

      if (refetchErr) {
        logger.error("Failed to fetch seeded widgets", { error: refetchErr.message });
        return NextResponse.json({ error: "Failed to load dashboard widgets" }, { status: 500 });
      }
      widgets = refetched ?? [];
    }

    // Fetch live workspace stats & real activity/integration telemetry in parallel
    const now = new Date();
    const offsetFromMonday = (now.getDay() + 6) % 7;
    const currentMonday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - offsetFromMonday
    );
    const windowStart = new Date(
      currentMonday.getFullYear(),
      currentMonday.getMonth(),
      currentMonday.getDate() - 19 * 7
    );
    const windowStartMs = windowStart.getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    const safeQuery = <T,>(promise: PromiseLike<T>): Promise<T | null> =>
      Promise.resolve(promise).catch(() => null);

    const [
      statsRes,
      pagesRes,
      tasksRes,
      boardsRes,
      calRes,
      threadsRes,
      integrationsRes,
      itemsRes,
    ] = await Promise.all([
      safeQuery(
        supabase.rpc("get_workspace_overview_stats", { target_workspace_id: workspace.id })
      ),
      safeQuery(
        supabase
          .from("knowledge_pages")
          .select("updated_at")
          .eq("workspace_id", workspace.id)
          .order("updated_at", { ascending: false })
          .limit(300)
      ),
      safeQuery(
        supabase
          .from("tasks")
          .select("status, updated_at")
          .eq("workspace_id", workspace.id)
          .order("updated_at", { ascending: false })
          .limit(300)
      ),
      safeQuery(
        supabase
          .from("workspace_whiteboards")
          .select("updated_at")
          .eq("workspace_id", workspace.id)
          .order("updated_at", { ascending: false })
          .limit(200)
      ),
      safeQuery(
        supabase
          .from("workspace_calendar_items")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", workspace.id)
      ),
      safeQuery(
        supabase
          .from("ai_threads")
          .select("updated_at")
          .eq("workspace_id", workspace.id)
          .order("updated_at", { ascending: false })
          .limit(200)
      ),
      safeQuery(
        supabase
          .from("workspace_integrations")
          .select("provider_id")
          .eq("workspace_id", workspace.id)
          .eq("status", "connected")
          .limit(50)
      ),
      safeQuery(
        supabase
          .from("workspace_integration_items")
          .select("provider_id, occurred_at, updated_at")
          .eq("workspace_id", workspace.id)
          .order("updated_at", { ascending: false })
          .limit(500)
      ),
    ]);

    if (statsRes?.error) {
      logger.warn("get_workspace_overview_stats RPC error", { error: statsRes.error.message });
    }

    const pagesRows = Array.isArray(pagesRes?.data) ? pagesRes.data : [];
    const tasksRows = Array.isArray(tasksRes?.data) ? tasksRes.data : [];
    const boardsRows = Array.isArray(boardsRes?.data) ? boardsRes.data : [];
    const threadsRows = Array.isArray(threadsRes?.data) ? threadsRes.data : [];
    const connectedRows = Array.isArray(integrationsRes?.data) ? integrationsRes.data : [];
    const itemRows = Array.isArray(itemsRes?.data) ? itemsRes.data : [];

    const dailyActivity = Array.from({ length: 140 }, () => 0);

    const nowMs = now.getTime();
    const bucketCount = range === "7D" ? 7 : range === "1Y" ? 12 : 6;
    const rangeSpanMs =
      range === "1D"
        ? 1 * dayMs
        : range === "7D"
          ? 7 * dayMs
          : range === "30D"
            ? 30 * dayMs
            : range === "90D"
              ? 90 * dayMs
              : 365 * dayMs;
    const rangeStartMs = nowMs - rangeSpanMs;
    const bucketSpanMs = rangeSpanMs / bucketCount;
    const bucketWorkspace = Array.from({ length: bucketCount }, () => 0);
    const bucketIntegration = Array.from({ length: bucketCount }, () => 0);

    const inRange = (iso: string | null | undefined) => {
      if (!iso) return false;
      const ms = new Date(iso).getTime();
      return Number.isFinite(ms) && ms >= rangeStartMs && ms <= nowMs;
    };

    const recordTimestamp = (iso: string | null | undefined, kind: "workspace" | "integration") => {
      if (!iso) return;
      const ms = new Date(iso).getTime();
      if (!Number.isFinite(ms)) return;
      if (ms >= windowStartMs) {
        const dayIdx = Math.floor((ms - windowStartMs) / dayMs);
        if (dayIdx >= 0 && dayIdx < 140) {
          dailyActivity[dayIdx] += 1;
        }
      }
      if (ms >= rangeStartMs && ms <= nowMs) {
        const idx = Math.min(
          bucketCount - 1,
          Math.max(0, Math.floor((ms - rangeStartMs) / bucketSpanMs))
        );
        if (kind === "workspace") bucketWorkspace[idx] += 1;
        else bucketIntegration[idx] += 1;
      }
    };

    for (const r of pagesRows) recordTimestamp(r.updated_at, "workspace");
    for (const r of tasksRows) recordTimestamp(r.updated_at, "workspace");
    for (const r of boardsRows) recordTimestamp(r.updated_at, "workspace");
    for (const r of threadsRows) recordTimestamp(r.updated_at, "workspace");

    const itemCountByProvider = new Map<string, number>();
    let rangeIntegrationItems = 0;
    for (const r of itemRows) {
      const ts = r.occurred_at ?? r.updated_at;
      if (inRange(ts)) {
        rangeIntegrationItems += 1;
        itemCountByProvider.set(r.provider_id, (itemCountByProvider.get(r.provider_id) ?? 0) + 1);
      }
      recordTimestamp(ts, "integration");
    }

    const catalogById = new Map(INTEGRATION_CATALOG.map((c) => [c.id, c]));
    const connectedIntegrations = connectedRows.map((row) => {
      const cat = catalogById.get(row.provider_id);
      return {
        providerId: row.provider_id,
        name: cat?.name ?? row.provider_id,
        logoSrc: cat?.logoSrc ?? `/Logos/${row.provider_id}.svg`,
        darkInvert: cat?.darkInvert,
        category: cat?.category ?? "productivity",
        itemCount: itemCountByProvider.get(row.provider_id) ?? 0,
      };
    });

    const hourFmt = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
    const weekdayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short" });
    const shortDateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
    const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short" });

    const activityTrend = Array.from({ length: bucketCount }, (_, i) => {
      const bucketEnd = new Date(rangeStartMs + (i + 1) * bucketSpanMs);
      const label =
        range === "1D"
          ? i === bucketCount - 1
            ? "Now"
            : hourFmt.format(bucketEnd)
          : range === "7D"
            ? weekdayFmt.format(bucketEnd)
            : range === "1Y"
              ? monthFmt.format(bucketEnd)
              : shortDateFmt.format(bucketEnd);
      return {
        label,
        workspaceCount: bucketWorkspace[i],
        integrationCount: bucketIntegration[i],
      };
    });

    const pagesInRange = pagesRows.filter((r) => inRange(r.updated_at));
    const tasksInRange = tasksRows.filter((r) => inRange(r.updated_at));
    const boardsInRange = boardsRows.filter((r) => inRange(r.updated_at));
    const threadsInRange = threadsRows.filter((r) => inRange(r.updated_at));

    const liveMetrics = {
      counts: {
        pages: pagesInRange.length,
        tasks: tasksInRange.length,
        tasksDone: tasksInRange.filter((t) => t.status === "done").length,
        whiteboards: boardsInRange.length,
        calendar: calRes?.count ?? 0,
        aiThreads: threadsInRange.length,
        integrationItems: rangeIntegrationItems,
      },
      dailyActivity,
      connectedIntegrations,
      activityTrend,
    };

    return NextResponse.json({
      widgets,
      snapshots,
      stats: statsRes?.data ?? {
        member_count: 1,
        owner_count: 1,
        widget_count: widgets.length,
        snapshot_count: snapshots.length,
        workspace_created_at: workspace.created_at,
      },
      liveMetrics,
    });
  } catch (err) {
    logger.error("GET /api/overview/widgets unexpected error", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    if (!verifySameOrigin(request)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `overview-write:${workspace.id}:${membership.user_id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = CreateWidgetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid widget payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    const { data: lastWidget } = await supabase
      .from("dashboard_widgets")
      .select("position")
      .eq("workspace_id", workspace.id)
      .order("position", { ascending: false })
      .limit(1);

    const nextPosition = (lastWidget?.[0]?.position ?? -1) + 1;

    const { data: created, error: insertError } = await supabase
      .from("dashboard_widgets")
      .insert({
        workspace_id: workspace.id,
        title: parsed.data.title,
        subtitle: parsed.data.subtitle ?? null,
        widget_type: parsed.data.widget_type,
        data_source: parsed.data.data_source,
        span: parsed.data.span,
        position: nextPosition,
        config: parsed.data.config as unknown as Json,
      })
      .select(WIDGET_COLUMNS)
      .single();

    if (insertError) {
      logger.error("Failed to create widget", { error: insertError.message });
      return NextResponse.json({ error: "Failed to create widget" }, { status: 500 });
    }

    return NextResponse.json({ widget: created }, { status: 201 });
  } catch (err) {
    logger.error("POST /api/overview/widgets unexpected error", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    if (!verifySameOrigin(request)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `overview-write:${workspace.id}:${membership.user_id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = BatchActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid batch payload" }, { status: 400 });
    }

    const supabase = await createClient();

    if ("reset" in parsed.data) {
      if (membership.role !== "owner") {
        return NextResponse.json(
          { error: "Only workspace owners can reset workspace widgets" },
          { status: 403 }
        );
      }
      const { error: delErr } = await supabase
        .from("dashboard_widgets")
        .delete()
        .eq("workspace_id", workspace.id);
      if (delErr) {
        logger.error("Failed to reset widgets", { error: delErr.message });
        return NextResponse.json({ error: "Failed to reset widgets" }, { status: 500 });
      }
      const seedWidgets = DEFAULT_OVERVIEW_WIDGETS.map((w) => ({
        workspace_id: workspace.id,
        title: w.title,
        subtitle: w.subtitle,
        widget_type: w.widget_type,
        data_source: w.data_source,
        span: w.span,
        position: w.position,
        config: w.config as unknown as Json,
      }));
      const { data: inserted, error: insErr } = await supabase
        .from("dashboard_widgets")
        .insert(seedWidgets)
        .select(WIDGET_COLUMNS);
      if (insErr) {
        logger.error("Failed to insert starter widgets", { error: insErr.message });
        return NextResponse.json({ error: "Failed to reset widgets" }, { status: 500 });
      }
      return NextResponse.json({ widgets: inserted ?? [] });
    }

    // Batch reorder positions via single-trip RPC
    const { error: reorderErr } = await supabase.rpc("reorder_dashboard_widgets", {
      p_workspace_id: workspace.id,
      p_ordered_ids: parsed.data.orderedIds,
    });
    if (reorderErr) {
      logger.error("Failed to reorder widgets", { error: reorderErr.message });
      return NextResponse.json({ error: "Failed to reorder widgets" }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("PATCH /api/overview/widgets unexpected error", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
