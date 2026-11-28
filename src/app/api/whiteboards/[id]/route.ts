import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { computeContentHash } from "@/lib/crypto";
import type { Database, Json } from "@/types/database";
import {
  normalizeBoardData,
  UpdateWhiteboardSchema,
} from "@/lib/whiteboards/validation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const WHITEBOARD_SELECT =
  "id, title, category, starred, visibility, board_data, element_count, created_by, created_at, updated_at";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Invalid whiteboard ID" }, { status: 400 });
    }

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `whiteboards-read:${workspace.id}:${membership.user_id}`,
      180,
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
      .from("workspace_whiteboards")
      .select(WHITEBOARD_SELECT)
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .maybeSingle();

    if (error) {
      logger.error("Failed to fetch whiteboard", { error: error.message });
      return NextResponse.json({ error: "Failed to load whiteboard" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Whiteboard not found" }, { status: 404 });
    }

    return NextResponse.json({
      whiteboard: {
        ...data,
        board_data: normalizeBoardData(data.board_data),
      },
    });
  } catch (err) {
    logger.error("Unexpected error in GET /api/whiteboards/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Invalid whiteboard ID" }, { status: 400 });
    }

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `whiteboards-write:${workspace.id}:${membership.user_id}`,
      180,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateWhiteboardSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid whiteboard update" }, { status: 400 });
    }

    const updates: Database["public"]["Tables"]["workspace_whiteboards"]["Update"] = {
      updated_at: new Date().toISOString(),
    };
    if (parsed.data.title !== undefined) updates.title = parsed.data.title;
    if (parsed.data.category !== undefined) updates.category = parsed.data.category;
    if (parsed.data.starred !== undefined) updates.starred = parsed.data.starred;
    if (parsed.data.visibility !== undefined) updates.visibility = parsed.data.visibility;
    if (parsed.data.boardData !== undefined) {
      updates.board_data = parsed.data.boardData as unknown as Json;
      updates.element_count = parsed.data.boardData.elements.length;
      updates.content_hash = computeContentHash(JSON.stringify(parsed.data.boardData));
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_whiteboards")
      .update(updates)
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .select(WHITEBOARD_SELECT)
      .maybeSingle();

    if (error) {
      logger.error("Failed to update whiteboard", { error: error.message });
      return NextResponse.json({ error: "Failed to update whiteboard" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Whiteboard not found" }, { status: 404 });
    }

    return NextResponse.json({
      whiteboard: {
        ...data,
        board_data: normalizeBoardData(data.board_data),
      },
    });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/whiteboards/[id]", {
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

    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Invalid whiteboard ID" }, { status: 400 });
    }

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `whiteboards-write:${workspace.id}:${membership.user_id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from("workspace_whiteboards")
      .delete()
      .eq("id", id)
      .eq("workspace_id", workspace.id);

    if (error) {
      logger.error("Failed to delete whiteboard", { error: error.message });
      return NextResponse.json({ error: "Failed to delete whiteboard" }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/whiteboards/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
