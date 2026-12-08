import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";

import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";

const UuidSchema = z.string().uuid();
const MESSAGE_COLUMNS =
  "id, thread_id, role, content, scope_label, agent_id, model_id, provider_id, usage, sources, created_at";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { workspace, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `ai-thread-read:${workspace.id}`,
      120,
      60_000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests. Please wait." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid thread ID" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("ai_messages")
      .select(MESSAGE_COLUMNS)
      .eq("workspace_id", workspace.id)
      .eq("thread_id", id)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) {
      logger.error("Failed to fetch thread messages", { error: error.message, threadId: id });
      return NextResponse.json({ error: "Failed to load messages" }, { status: 500 });
    }

    return NextResponse.json({ messages: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/ai/threads/[id]", {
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
    const { workspace, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(`ai-thread-delete:${workspace.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many delete requests. Please wait." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid thread ID" }, { status: 400 });
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from("ai_threads")
      .delete()
      .eq("id", id)
      .eq("workspace_id", workspace.id);

    if (error) {
      logger.error("Failed to delete ai_thread", { error: error.message, threadId: id });
      return NextResponse.json({ error: "Failed to delete thread" }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/ai/threads/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
