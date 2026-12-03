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
    const supabase = await createClient();

    if (parsed.data.boardData !== undefined) {
      const { data: existingRow, error: existingErr } = await supabase
        .from("workspace_whiteboards")
        .select("board_data")
        .eq("id", id)
        .eq("workspace_id", workspace.id)
        .maybeSingle();

      if (existingErr) {
        logger.error("Failed to fetch whiteboard before update", { error: existingErr.message });
        return NextResponse.json({ error: "Failed to update whiteboard" }, { status: 500 });
      }
      if (!existingRow) {
        return NextResponse.json({ error: "Whiteboard not found" }, { status: 404 });
      }

      const existingBoard = normalizeBoardData(existingRow.board_data);
      const existingVotesById = new Map<string, string[]>(
        existingBoard.elements.map((el) => [
          el.id,
          Array.isArray(el.votes) ? el.votes : [],
        ])
      );

      let userVoteCount = 0;
      const sanitizedElements = parsed.data.boardData.elements.map((el) => {
        const isVotable =
          el.type === "sticky" || el.type === "card" || el.type === "shape";
        if (!isVotable) {
          if ("votes" in el && el.votes !== undefined) {
            const copy = { ...el };
            delete copy.votes;
            return copy;
          }
          return el;
        }

        const storedVotes = existingVotesById.get(el.id) ?? [];
        const otherVotes = storedVotes.filter((uid) => uid !== membership.user_id);
        const wantsSelfVote =
          Array.isArray(el.votes) && el.votes.includes(membership.user_id);

        const nextVotes = [...otherVotes];
        if (wantsSelfVote && userVoteCount < 5 && nextVotes.length < 50) {
          nextVotes.push(membership.user_id);
          userVoteCount += 1;
        }
        return nextVotes.length > 0 ? { ...el, votes: nextVotes } : { ...el, votes: undefined };
      });

      const sanitizedBoardData = {
        ...parsed.data.boardData,
        elements: sanitizedElements,
      };
      updates.board_data = sanitizedBoardData as unknown as Json;
      updates.element_count = sanitizedBoardData.elements.length;
      updates.content_hash = computeContentHash(JSON.stringify(sanitizedBoardData));
    }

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
