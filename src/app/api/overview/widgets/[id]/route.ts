import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import type { Json, TablesUpdate } from "@/types/database";

const UuidSchema = z.string().uuid();
const WIDGET_COLUMNS =
  "id, workspace_id, created_by, title, subtitle, widget_type, data_source, span, position, config, created_at, updated_at";

const UpdateWidgetSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  subtitle: z.string().trim().max(140).nullable().optional(),
  widget_type: z
    .enum([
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
    ])
    .optional(),
  data_source: z.enum(["live_workspace", "custom"]).optional(),
  span: z.number().int().min(1).max(4).optional(),
  position: z.number().int().min(0).max(10000).optional(),
  config: z
    .record(z.string().max(64), z.unknown())
    .refine((v) => Object.keys(v).length <= 50 && JSON.stringify(v).length <= 16384, {
      message: "Widget config exceeds maximum allowed size",
    })
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid widget ID" }, { status: 400 });
    }
    const body = await request.json().catch(() => null);
    const parsed = UpdateWidgetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid widget update payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const updatePayload: TablesUpdate<"dashboard_widgets"> = {
      updated_at: new Date().toISOString(),
    };
    if (parsed.data.title !== undefined) updatePayload.title = parsed.data.title;
    if (parsed.data.subtitle !== undefined) updatePayload.subtitle = parsed.data.subtitle;
    if (parsed.data.widget_type !== undefined) updatePayload.widget_type = parsed.data.widget_type;
    if (parsed.data.data_source !== undefined) updatePayload.data_source = parsed.data.data_source;
    if (parsed.data.span !== undefined) updatePayload.span = parsed.data.span;
    if (parsed.data.position !== undefined) updatePayload.position = parsed.data.position;
    if (parsed.data.config !== undefined) {
      updatePayload.config = parsed.data.config as unknown as Json;
    }

    const { data: updated, error: updateError } = await supabase
      .from("dashboard_widgets")
      .update(updatePayload)
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .select(WIDGET_COLUMNS)
      .maybeSingle();

    if (updateError) {
      logger.error("Failed to update widget", { id, error: updateError.message });
      return NextResponse.json({ error: "Failed to update widget" }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: "Widget not found" }, { status: 404 });
    }

    return NextResponse.json({ widget: updated });
  } catch (err) {
    logger.error("PATCH /api/overview/widgets/[id] error", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid widget ID" }, { status: 400 });
    }

    const supabase = await createClient();

    const { data: deleted, error: deleteError } = await supabase
      .from("dashboard_widgets")
      .delete()
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .select("id")
      .maybeSingle();

    if (deleteError) {
      logger.error("Failed to delete widget", { id, error: deleteError.message });
      return NextResponse.json({ error: "Failed to delete widget" }, { status: 500 });
    }
    if (!deleted) {
      return NextResponse.json({ error: "Widget not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("DELETE /api/overview/widgets/[id] error", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
