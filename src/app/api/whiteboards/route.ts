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

const WHITEBOARD_LIST_SELECT =
  "id, title, category, starred, visibility, board_data, element_count, created_by, created_at, updated_at";
const WHITEBOARD_SUMMARY_SELECT =
  "id, title, category, starred, visibility, element_count, created_by, created_at, updated_at";
const WHITEBOARD_SELECT = WHITEBOARD_LIST_SELECT;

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
    const summaryOnly = url.searchParams.get("summary") === "true";
    const beforeCursor = url.searchParams.get("before")?.trim() || "";
    const parsedLimit = Number.parseInt(url.searchParams.get("limit") ?? "24", 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 60) : 24;
    const queryText = (url.searchParams.get("q") ?? "").trim().slice(0, 120);

    const supabase = await createClient();
    const visibilityFilter =
      membership.role !== "owner" ? `visibility.eq.workspace,created_by.eq.${userId}` : null;
    const searchFilter = queryText
      ? `title.ilike.%${queryText.replace(/[%_\\]/g, "\\$&")}%,category.ilike.%${queryText.replace(/[%_\\]/g, "\\$&")}%`
      : null;

    if (summaryOnly) {
      let q = supabase
        .from("workspace_whiteboards")
        .select(WHITEBOARD_SUMMARY_SELECT)
        .eq("workspace_id", workspace.id)
        .order("updated_at", { ascending: false })
        .limit(limit);
      if (beforeCursor) q = q.lt("updated_at", beforeCursor);
      if (visibilityFilter) q = q.or(visibilityFilter);
      if (starredOnly) q = q.eq("starred", true);
      if (searchFilter) q = q.or(searchFilter);

      const { data, error } = await q;
      if (error) {
        logger.error("Failed to list whiteboards", { error: error.message });
        return NextResponse.json({ error: "Failed to load whiteboards" }, { status: 500 });
      }
      return NextResponse.json({ whiteboards: data ?? [] });
    }

    let dbQuery = supabase
      .from("workspace_whiteboards")
      .select(WHITEBOARD_LIST_SELECT)
      .eq("workspace_id", workspace.id)
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (beforeCursor) dbQuery = dbQuery.lt("updated_at", beforeCursor);
    if (visibilityFilter) dbQuery = dbQuery.or(visibilityFilter);
    if (starredOnly) dbQuery = dbQuery.eq("starred", true);
    if (searchFilter) dbQuery = dbQuery.or(searchFilter);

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
