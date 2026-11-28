import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { computeContentHash } from "@/lib/crypto";
import type { Json } from "@/types/database";
import {
  CreateWhiteboardSchema,
  DEFAULT_BOARD_DATA,
  normalizeBoardData,
} from "@/lib/whiteboards/validation";

const WHITEBOARD_SELECT =
  "id, title, category, starred, visibility, board_data, element_count, created_by, created_at, updated_at";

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
      `whiteboards-read:${workspace.id}:${userId}`,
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
    const starredOnly = url.searchParams.get("starred") === "true";
    const queryText = (url.searchParams.get("q") ?? "").trim().slice(0, 120);

    const supabase = await createClient();
    let dbQuery = supabase
      .from("workspace_whiteboards")
      .select(WHITEBOARD_SELECT)
      .eq("workspace_id", workspace.id)
      .order("updated_at", { ascending: false })
      .limit(60);

    if (membership.role !== "owner") {
      dbQuery = dbQuery.or(`visibility.eq.workspace,created_by.eq.${userId}`);
    }
    if (starredOnly) {
      dbQuery = dbQuery.eq("starred", true);
    }
    if (queryText) {
      const safePattern = `%${queryText.replace(/[%_\\]/g, "\\$&")}%`;
      dbQuery = dbQuery.or(`title.ilike.${safePattern},category.ilike.${safePattern}`);
    }

    const { data, error } = await dbQuery;
    if (error) {
      logger.error("Failed to list whiteboards", { error: error.message });
      return NextResponse.json({ error: "Failed to load whiteboards" }, { status: 500 });
    }

    const whiteboards = (data ?? []).map((row) => ({
      ...row,
      board_data: normalizeBoardData(row.board_data),
    }));

    return NextResponse.json({ whiteboards });
  } catch (err) {
    logger.error("Unexpected error in GET /api/whiteboards", {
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
      `whiteboards-write:${workspace.id}:${userId}`,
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
    const parsed = CreateWhiteboardSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid whiteboard payload" }, { status: 400 });
    }

    const boardData = parsed.data.boardData ?? DEFAULT_BOARD_DATA;
    const contentHash = computeContentHash(JSON.stringify(boardData));

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_whiteboards")
      .insert({
        workspace_id: workspace.id,
        created_by: userId,
        title: parsed.data.title,
        category: parsed.data.category,
        starred: parsed.data.starred,
        visibility: parsed.data.visibility,
        board_data: boardData as unknown as Json,
        content_hash: contentHash,
        element_count: boardData.elements.length,
      })
      .select(WHITEBOARD_SELECT)
      .single();

    if (error || !data) {
      logger.error("Failed to create whiteboard", { error: error?.message });
      return NextResponse.json({ error: "Failed to create whiteboard" }, { status: 500 });
    }

    return NextResponse.json(
      {
        whiteboard: {
          ...data,
          board_data: normalizeBoardData(data.board_data),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    logger.error("Unexpected error in POST /api/whiteboards", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
