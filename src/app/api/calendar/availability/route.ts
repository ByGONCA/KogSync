import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { CreateAvailabilityBlockSchema } from "@/lib/emails/stage4";

const UuidSchema = z.string().uuid();
const DateWindowSchema = z
  .object({
    start: z.string().datetime({ offset: true }),
    end: z.string().datetime({ offset: true }),
  })
  .refine((v) => Date.parse(v.end) >= Date.parse(v.start), {
    message: "Invalid availability window",
  });

const AVAILABILITY_SELECT =
  "id, workspace_id, user_id, block_type, title, room_name, start_at, end_at, all_day, created_at, updated_at";

export async function GET(req: Request) {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `calendar-avail-read:${workspace.id}:${membership.user_id}`,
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
    const defaultStart = new Date(now.getTime() - 24 * 3_600_000).toISOString();
    const defaultEnd = new Date(now.getTime() + 30 * 86_400_000).toISOString();
    const parsed = DateWindowSchema.safeParse({
      start: url.searchParams.get("start") ?? defaultStart,
      end: url.searchParams.get("end") ?? defaultEnd,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid availability window" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_availability_blocks")
      .select(AVAILABILITY_SELECT)
      .eq("workspace_id", workspace.id)
      .gte("end_at", parsed.data.start)
      .lte("start_at", parsed.data.end)
      .order("start_at", { ascending: true })
      .limit(100);

    if (error) {
      logger.error("Failed to list availability blocks", { error: error.message });
      return NextResponse.json({ error: "Failed to load availability" }, { status: 500 });
    }

    return NextResponse.json({ blocks: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/calendar/availability", {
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

    const rate = await checkDistributedRateLimit(
      `calendar-avail-write:${workspace.id}:${membership.user_id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = CreateAvailabilityBlockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid availability payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_availability_blocks")
      .insert({
        workspace_id: workspace.id,
        user_id: membership.user_id,
        block_type: parsed.data.blockType,
        title: parsed.data.title,
        room_name: parsed.data.roomName ?? null,
        start_at: parsed.data.startAt,
        end_at: parsed.data.endAt,
        all_day: parsed.data.allDay,
      })
      .select(AVAILABILITY_SELECT)
      .single();

    if (error) {
      logger.error("Failed to create availability block", { error: error.message });
      return NextResponse.json({ error: "Failed to save availability" }, { status: 500 });
    }

    return NextResponse.json({ block: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/calendar/availability", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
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
      `calendar-avail-write:${workspace.id}:${membership.user_id}`,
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
    const id = url.searchParams.get("id");
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid availability block ID" }, { status: 400 });
    }

    const supabase = await createClient();
    let delQuery = supabase
      .from("workspace_availability_blocks")
      .delete()
      .eq("id", id!)
      .eq("workspace_id", workspace.id);

    if (membership.role !== "owner") {
      delQuery = delQuery.eq("user_id", membership.user_id);
    }

    const { data, error } = await delQuery.select("id").maybeSingle();
    if (error) {
      logger.error("Failed to delete availability block", { error: error.message });
      return NextResponse.json({ error: "Failed to delete availability block" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Availability block not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: data.id });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/calendar/availability", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
