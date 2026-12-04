import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { DEFAULT_METRIC_SNAPSHOTS, DEFAULT_OVERVIEW_WIDGETS } from "@/lib/overview/defaults";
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

export async function GET() {
  try {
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

    // Fetch live workspace stats via secure RPC
    const { data: statsData, error: statsErr } = await supabase.rpc(
      "get_workspace_overview_stats",
      { target_workspace_id: workspace.id }
    );

    if (statsErr) {
      logger.warn("get_workspace_overview_stats RPC error", { error: statsErr.message });
    }

    return NextResponse.json({
      widgets,
      snapshots,
      stats: statsData ?? {
        member_count: 1,
        owner_count: 1,
        widget_count: widgets.length,
        snapshot_count: snapshots.length,
        workspace_created_at: workspace.created_at,
      },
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
