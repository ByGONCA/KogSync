import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import type { Json } from "@/types/database";
import { CreateDatabaseSchema } from "@/lib/knowledge/stage3";

const DB_SELECT =
  "id, workspace_id, page_id, created_by, title, columns, default_view, ai_indexable, created_at, updated_at";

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
      `knowledge-read:${workspace.id}:${membership.user_id}`,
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
    const pageId = url.searchParams.get("pageId");
    if (pageId !== null && !z.string().uuid().safeParse(pageId).success) {
      return NextResponse.json({ error: "Invalid pageId parameter" }, { status: 400 });
    }

    const supabase = await createClient();
    let q = supabase
      .from("knowledge_databases")
      .select(DB_SELECT)
      .eq("workspace_id", workspace.id)
      .order("updated_at", { ascending: false })
      .limit(50);

    if (pageId) {
      q = q.eq("page_id", pageId);
    }

    const { data, error } = await q;
    if (error) {
      logger.error("Failed to list knowledge databases", { error: error.message });
      return NextResponse.json({ error: "Failed to load databases" }, { status: 500 });
    }

    return NextResponse.json({ databases: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/knowledge/databases", {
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
      `knowledge-write:${workspace.id}:${membership.user_id}`,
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
    const parsed = CreateDatabaseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid database payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    if (parsed.data.pageId) {
      let pageCheck = supabase
        .from("knowledge_pages")
        .select("id")
        .eq("id", parsed.data.pageId)
        .eq("workspace_id", workspace.id);
      if (membership.role !== "owner") {
        pageCheck = pageCheck.or(
          `visibility.eq.workspace,created_by.eq.${membership.user_id}`
        );
      }
      const { data: targetPage, error: pageErr } = await pageCheck.maybeSingle();
      if (pageErr) {
        logger.error("Failed to verify target page for database", { error: pageErr.message });
        return NextResponse.json({ error: "Failed to verify page" }, { status: 500 });
      }
      if (!targetPage) {
        return NextResponse.json({ error: "Target page not found" }, { status: 404 });
      }
    }

    const { data, error } = await supabase
      .from("knowledge_databases")
      .insert({
        workspace_id: workspace.id,
        page_id: parsed.data.pageId ?? null,
        created_by: membership.user_id,
        title: parsed.data.title,
        columns: parsed.data.columns as unknown as Json,
        default_view: parsed.data.defaultView,
      })
      .select(DB_SELECT)
      .single();

    if (error) {
      logger.error("Failed to create knowledge database", { error: error.message });
      return NextResponse.json({ error: "Failed to create database" }, { status: 500 });
    }

    return NextResponse.json({ database: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/knowledge/databases", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
