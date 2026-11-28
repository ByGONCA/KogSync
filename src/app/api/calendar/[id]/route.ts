import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { sanitizeSourceUrl } from "@/lib/integrations/http";
import type { Database } from "@/types/database";

const UuidSchema = z.string().uuid();

const UpdateCalendarItemSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    description: z.string().trim().max(4000).optional(),
    status: z.enum(["scheduled", "completed", "cancelled"]).optional(),
    startAt: z.string().datetime({ offset: true }).optional(),
    endAt: z.string().datetime({ offset: true }).nullable().optional(),
    allDay: z.boolean().optional(),
    location: z.string().trim().max(300).nullable().optional(),
    meetingUrl: z.string().trim().max(1024).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, "At least one field is required");

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const rate = await checkDistributedRateLimit(
      `calendar-write:${workspace.id}:${membership.user_id}`,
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
    const rawId = id.startsWith("native:") ? id.slice(7) : id;
    if (!UuidSchema.safeParse(rawId).success) {
      return NextResponse.json({ error: "Invalid calendar item ID" }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateCalendarItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const patch: Database["public"]["Tables"]["workspace_calendar_items"]["Update"] = {
      updated_at: new Date().toISOString(),
    };
    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.description !== undefined) patch.description = parsed.data.description;
    if (parsed.data.status !== undefined) patch.status = parsed.data.status;
    if (parsed.data.startAt !== undefined) patch.start_at = parsed.data.startAt;
    if (parsed.data.endAt !== undefined) patch.end_at = parsed.data.endAt;
    if (parsed.data.allDay !== undefined) patch.all_day = parsed.data.allDay;
    if (parsed.data.location !== undefined) patch.location = parsed.data.location || null;
    if (parsed.data.meetingUrl !== undefined) {
      if (parsed.data.meetingUrl) {
        const safe = sanitizeSourceUrl(parsed.data.meetingUrl);
        if (!safe) {
          return NextResponse.json({ error: "Invalid meeting URL" }, { status: 400 });
        }
        patch.meeting_url = safe;
      } else {
        patch.meeting_url = null;
      }
    }

    const supabase = await createClient();
    let updateQuery = supabase
      .from("workspace_calendar_items")
      .update(patch)
      .eq("id", rawId)
      .eq("workspace_id", workspace.id);
    if (membership.role !== "owner") {
      updateQuery = updateQuery.eq("created_by", membership.user_id);
    }
    const { data, error } = await updateQuery
      .select("id, status, updated_at")
      .maybeSingle();

    if (error) {
      logger.error("Failed to update calendar item", { error: error.message });
      return NextResponse.json({ error: "Failed to update item" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Calendar item not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, item: data });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/calendar/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const rate = await checkDistributedRateLimit(
      `calendar-write:${workspace.id}:${membership.user_id}`,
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
    const rawId = id.startsWith("native:") ? id.slice(7) : id;
    if (!UuidSchema.safeParse(rawId).success) {
      return NextResponse.json({ error: "Invalid calendar item ID" }, { status: 400 });
    }

    const supabase = await createClient();
    let deleteQuery = supabase
      .from("workspace_calendar_items")
      .delete()
      .eq("id", rawId)
      .eq("workspace_id", workspace.id);
    if (membership.role !== "owner") {
      deleteQuery = deleteQuery.eq("created_by", membership.user_id);
    }
    const { data, error } = await deleteQuery
      .select("id")
      .maybeSingle();

    if (error) {
      logger.error("Failed to delete calendar item", { error: error.message });
      return NextResponse.json({ error: "Failed to delete item" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Calendar item not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/calendar/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
