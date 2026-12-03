import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import type { Database } from "@/types/database";
import { TASK_SELECT_COLUMNS, UpdateTaskSchema } from "@/lib/tasks/validation";

const UuidSchema = z.string().uuid();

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
    const userId = membership.user_id;

    const rate = await checkDistributedRateLimit(
      `tasks-write:${workspace.id}:${userId}`,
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
      return NextResponse.json({ error: "Invalid task ID" }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    let existingQuery = supabase
      .from("tasks")
      .select("id, created_by, assignee_id, status, completed_at")
      .eq("id", id)
      .eq("workspace_id", workspace.id);

    if (membership.role !== "owner") {
      existingQuery = existingQuery.or(`created_by.eq.${userId},assignee_id.eq.${userId}`);
    }

    const { data: existing, error: existingErr } = await existingQuery.maybeSingle();
    if (existingErr) {
      logger.error("Failed to fetch existing task", { error: existingErr.message });
      return NextResponse.json({ error: "Failed to update task" }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    const canManageGovernance =
      membership.role === "owner" || existing.created_by === userId;

    if (
      !canManageGovernance &&
      (parsed.data.visibility !== undefined ||
        parsed.data.aiIndexable !== undefined ||
        parsed.data.assigneeId !== undefined)
    ) {
      return NextResponse.json(
        { error: "Only the task creator or workspace owner can change visibility, AI access, or assignee" },
        { status: 403 }
      );
    }

    if (parsed.data.assigneeId) {
      const { data: assigneeMember, error: memberErr } = await supabase
        .from("workspace_memberships")
        .select("user_id")
        .eq("workspace_id", workspace.id)
        .eq("user_id", parsed.data.assigneeId)
        .maybeSingle();

      if (memberErr) {
        logger.error("Failed to verify assignee membership", { error: memberErr.message });
        return NextResponse.json({ error: "Failed to validate assignee" }, { status: 500 });
      }
      if (!assigneeMember) {
        return NextResponse.json(
          { error: "Assignee must be a member of this workspace" },
          { status: 400 }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const patch: Database["public"]["Tables"]["tasks"]["Update"] = {
      updated_at: nowIso,
    };

    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.description !== undefined) patch.description = parsed.data.description;
    if (parsed.data.status !== undefined) {
      patch.status = parsed.data.status;
      if (parsed.data.status === "done") {
        patch.completed_at =
          existing.status === "done" && existing.completed_at
            ? existing.completed_at
            : nowIso;
      } else {
        patch.completed_at = null;
      }
    }
    if (parsed.data.priority !== undefined) patch.priority = parsed.data.priority;
    if (parsed.data.dueAt !== undefined) patch.due_at = parsed.data.dueAt;
    if (parsed.data.assigneeId !== undefined) patch.assignee_id = parsed.data.assigneeId;
    if (parsed.data.visibility !== undefined) patch.visibility = parsed.data.visibility;
    if (parsed.data.aiIndexable !== undefined) patch.ai_indexable = parsed.data.aiIndexable;
    if (parsed.data.tags !== undefined) patch.tags = parsed.data.tags;

    const { data, error } = await supabase
      .from("tasks")
      .update(patch)
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .select(TASK_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      logger.error("Failed to update task", { error: error.message });
      return NextResponse.json({ error: "Failed to update task" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    return NextResponse.json({ task: data });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/tasks/[id]", {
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
    const userId = membership.user_id;

    const rate = await checkDistributedRateLimit(
      `tasks-write:${workspace.id}:${userId}`,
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
      return NextResponse.json({ error: "Invalid task ID" }, { status: 400 });
    }

    const supabase = await createClient();
    let deleteQuery = supabase
      .from("tasks")
      .delete()
      .eq("id", id)
      .eq("workspace_id", workspace.id);

    if (membership.role !== "owner") {
      deleteQuery = deleteQuery.eq("created_by", userId);
    }

    const { data, error } = await deleteQuery.select("id").maybeSingle();
    if (error) {
      logger.error("Failed to delete task", { error: error.message });
      return NextResponse.json({ error: "Failed to delete task" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: data.id });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/tasks/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
