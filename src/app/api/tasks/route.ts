import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import {
  CreateTaskSchema,
  TASK_PRIORITIES,
  TASK_SELECT_COLUMNS,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/tasks/validation";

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
      `tasks-read:${workspace.id}:${userId}`,
      120,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const url = new URL(req.url);
    const statusParam = url.searchParams.get("status");
    const priorityParam = url.searchParams.get("priority");
    const rawQueryText = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    // Strip PostgREST .or() logic-tree metacharacters to prevent filter injection or parse errors.
    const queryText = rawQueryText.replace(/[,().*"]/g, " ").trim();
    const limitParam = Number.parseInt(url.searchParams.get("limit") ?? "100", 10);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 100;

    const supabase = await createClient();
    let dbQuery = supabase
      .from("tasks")
      .select(TASK_SELECT_COLUMNS)
      .eq("workspace_id", workspace.id)
      .order("updated_at", { ascending: false })
      .limit(limit);

    if (membership.role !== "owner") {
      dbQuery = dbQuery.or(
        `visibility.eq.workspace,created_by.eq.${userId},assignee_id.eq.${userId}`
      );
    }

    if (statusParam && (TASK_STATUSES as readonly string[]).includes(statusParam)) {
      dbQuery = dbQuery.eq("status", statusParam as TaskStatus);
    }

    if (priorityParam && (TASK_PRIORITIES as readonly string[]).includes(priorityParam)) {
      dbQuery = dbQuery.eq("priority", priorityParam as TaskPriority);
    }

    if (queryText) {
      const safePattern = `%${queryText.replace(/[%_\\]/g, "\\$&")}%`;
      dbQuery = dbQuery.or(`title.ilike.${safePattern},description.ilike.${safePattern}`);
    }

    const { data, error } = await dbQuery;
    if (error) {
      logger.error("Failed to list tasks", { error: error.message });
      return NextResponse.json({ error: "Failed to load tasks" }, { status: 500 });
    }

    return NextResponse.json({ tasks: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/tasks", {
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

    const body = await req.json().catch(() => null);
    const parsed = CreateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid task payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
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
    const { data, error } = await supabase
      .from("tasks")
      .insert({
        workspace_id: workspace.id,
        created_by: userId,
        assignee_id: parsed.data.assigneeId ?? null,
        title: parsed.data.title,
        description: parsed.data.description,
        status: parsed.data.status,
        priority: parsed.data.priority,
        due_at: parsed.data.dueAt ?? null,
        completed_at: parsed.data.status === "done" ? nowIso : null,
        visibility: parsed.data.visibility,
        ai_indexable: parsed.data.aiIndexable,
        source_type: parsed.data.sourceType,
        source_id: parsed.data.sourceId ?? null,
        tags: parsed.data.tags,
      })
      .select(TASK_SELECT_COLUMNS)
      .single();

    if (error) {
      logger.error("Failed to create task", { error: error.message });
      return NextResponse.json({ error: "Failed to create task" }, { status: 500 });
    }

    return NextResponse.json({ task: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/tasks", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
