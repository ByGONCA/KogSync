import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { CreateFollowupSchema, UpdateFollowupSchema } from "@/lib/emails/stage4";

const UuidSchema = z.string().uuid();

const FOLLOWUP_SELECT =
  "id, workspace_id, user_id, provider, thread_id, thread_subject, kind, remind_at, draft_id, status, note, created_at, updated_at";

export async function GET() {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `email-followups-read:${workspace.id}:${membership.user_id}`,
      120,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("email_followups")
      .select(FOLLOWUP_SELECT)
      .eq("workspace_id", workspace.id)
      .eq("user_id", membership.user_id)
      .order("remind_at", { ascending: true })
      .limit(100);

    if (error) {
      logger.error("Failed to list email followups", { error: error.message });
      return NextResponse.json({ error: "Failed to load follow-ups" }, { status: 500 });
    }

    return NextResponse.json({ followups: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/emails/followups", {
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
      `email-followups-write:${workspace.id}:${membership.user_id}`,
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
    const parsed = CreateFollowupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid follow-up payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    if (parsed.data.draftId) {
      let draftQuery = supabase
        .from("email_drafts")
        .select("id")
        .eq("id", parsed.data.draftId)
        .eq("workspace_id", workspace.id);
      if (membership.role !== "owner") {
        draftQuery = draftQuery.or(
          `visibility.eq.workspace,created_by.eq.${membership.user_id},reviewer_id.eq.${membership.user_id}`
        );
      }
      const { data: draftRow, error: draftErr } = await draftQuery.maybeSingle();
      if (draftErr) {
        logger.error("Failed to verify draft reference", { error: draftErr.message });
        return NextResponse.json({ error: "Failed to verify draft reference" }, { status: 500 });
      }
      if (!draftRow) {
        return NextResponse.json({ error: "Referenced draft not found" }, { status: 404 });
      }
    }

    const { data, error } = await supabase
      .from("email_followups")
      .insert({
        workspace_id: workspace.id,
        user_id: membership.user_id,
        provider: parsed.data.provider,
        thread_id: parsed.data.threadId,
        thread_subject: parsed.data.threadSubject,
        kind: parsed.data.kind,
        remind_at: parsed.data.remindAt,
        draft_id: parsed.data.draftId ?? null,
        note: parsed.data.note,
      })
      .select(FOLLOWUP_SELECT)
      .single();

    if (error) {
      logger.error("Failed to create email followup", { error: error.message });
      return NextResponse.json({ error: "Failed to schedule follow-up" }, { status: 500 });
    }

    return NextResponse.json({ followup: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/emails/followups", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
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
      `email-followups-write:${workspace.id}:${membership.user_id}`,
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
      return NextResponse.json({ error: "Invalid follow-up ID" }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateFollowupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid follow-up update" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("email_followups")
      .select("id, status")
      .eq("id", id!)
      .eq("workspace_id", workspace.id)
      .eq("user_id", membership.user_id)
      .maybeSingle();

    if (fetchErr) {
      logger.error("Failed to load email followup", { error: fetchErr.message });
      return NextResponse.json({ error: "Failed to load follow-up" }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: "Follow-up not found" }, { status: 404 });
    }

    if (parsed.data.status !== undefined) {
      const isTerminal = existing.status === "cancelled" || existing.status === "dismissed";
      if (isTerminal && parsed.data.status !== "scheduled") {
        return NextResponse.json(
          { error: "Dismissed or cancelled follow-ups can only be rescheduled" },
          { status: 409 }
        );
      }
      if (isTerminal && parsed.data.status === "scheduled" && !parsed.data.remindAt) {
        return NextResponse.json(
          { error: "Rescheduling requires a new reminder time" },
          { status: 400 }
        );
      }
    }

    const { data, error } = await supabase
      .from("email_followups")
      .update({
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.remindAt !== undefined ? { remind_at: parsed.data.remindAt } : {}),
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id!)
      .eq("workspace_id", workspace.id)
      .eq("user_id", membership.user_id)
      .select(FOLLOWUP_SELECT)
      .maybeSingle();

    if (error) {
      logger.error("Failed to update email followup", { error: error.message });
      return NextResponse.json({ error: "Failed to update follow-up" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Follow-up not found" }, { status: 404 });
    }

    return NextResponse.json({ followup: data });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/emails/followups", {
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
      `email-followups-write:${workspace.id}:${membership.user_id}`,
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
      return NextResponse.json({ error: "Invalid follow-up ID" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("email_followups")
      .delete()
      .eq("id", id!)
      .eq("workspace_id", workspace.id)
      .eq("user_id", membership.user_id)
      .select("id")
      .maybeSingle();

    if (error) {
      logger.error("Failed to delete email followup", { error: error.message });
      return NextResponse.json({ error: "Failed to delete follow-up" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Follow-up not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: data.id });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/emails/followups", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
