import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import type { Json } from "@/types/database";
import {
  CreateRowSchema,
  UpdateDatabaseSchema,
  UpdateRowSchema,
} from "@/lib/knowledge/stage3";

const UuidSchema = z.string().uuid();

const DB_SELECT =
  "id, workspace_id, page_id, created_by, title, columns, default_view, ai_indexable, created_at, updated_at";
const ROW_SELECT =
  "id, workspace_id, database_id, created_by, cells, position, created_at, updated_at";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid database ID" }, { status: 400 });
    }

    const supabase = await createClient();
    const [dbRes, rowsRes] = await Promise.all([
      supabase
        .from("knowledge_databases")
        .select(DB_SELECT)
        .eq("id", id)
        .eq("workspace_id", workspace.id)
        .maybeSingle(),
      supabase
        .from("knowledge_database_rows")
        .select(ROW_SELECT)
        .eq("database_id", id)
        .eq("workspace_id", workspace.id)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(200),
    ]);

    if (dbRes.error || rowsRes.error) {
      logger.error("Failed to load database rows", {
        dbErr: dbRes.error?.message,
        rowsErr: rowsRes.error?.message,
      });
      return NextResponse.json({ error: "Failed to load database" }, { status: 500 });
    }
    if (!dbRes.data) {
      return NextResponse.json({ error: "Database not found" }, { status: 404 });
    }

    return NextResponse.json({ database: dbRes.data, rows: rowsRes.data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/knowledge/databases/[id]/rows", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(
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

    const rate = await checkDistributedRateLimit(
      `knowledge-write:${workspace.id}:${membership.user_id}`,
      90,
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
      return NextResponse.json({ error: "Invalid database ID" }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = CreateRowSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid row payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: db } = await supabase
      .from("knowledge_databases")
      .select("id")
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .maybeSingle();

    if (!db) {
      return NextResponse.json({ error: "Database not found" }, { status: 404 });
    }

    const { data, error } = await supabase
      .from("knowledge_database_rows")
      .insert({
        workspace_id: workspace.id,
        database_id: id,
        created_by: membership.user_id,
        cells: parsed.data.cells as unknown as Json,
        position: parsed.data.position ?? 0,
      })
      .select(ROW_SELECT)
      .single();

    if (error) {
      logger.error("Failed to create database row", { error: error.message });
      return NextResponse.json({ error: "Failed to add row" }, { status: 500 });
    }

    return NextResponse.json({ row: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/knowledge/databases/[id]/rows", {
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

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `knowledge-write:${workspace.id}:${membership.user_id}`,
      90,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { id } = await context.params;
    const url = new URL(req.url);
    const rowId = url.searchParams.get("rowId");
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid database ID" }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const supabase = await createClient();

    // If no rowId query param, update database metadata/defaultView
    if (!rowId) {
      const parsedDb = UpdateDatabaseSchema.safeParse(body);
      if (!parsedDb.success) {
        return NextResponse.json({ error: "Invalid database update" }, { status: 400 });
      }
      const { data, error } = await supabase
        .from("knowledge_databases")
        .update({
          ...(parsedDb.data.title !== undefined ? { title: parsedDb.data.title } : {}),
          ...(parsedDb.data.defaultView !== undefined
            ? { default_view: parsedDb.data.defaultView }
            : {}),
          ...(parsedDb.data.columns !== undefined
            ? { columns: parsedDb.data.columns as unknown as Json }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("workspace_id", workspace.id)
        .select(DB_SELECT)
        .maybeSingle();

      if (error) {
        logger.error("Failed to update database", { error: error.message });
        return NextResponse.json({ error: "Failed to update database" }, { status: 500 });
      }
      if (!data) {
        return NextResponse.json({ error: "Database not found" }, { status: 404 });
      }
      return NextResponse.json({ database: data });
    }

    if (!UuidSchema.safeParse(rowId).success) {
      return NextResponse.json({ error: "Invalid row ID" }, { status: 400 });
    }

    const parsedRow = UpdateRowSchema.safeParse(body);
    if (!parsedRow.success) {
      return NextResponse.json({ error: "Invalid row update" }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("knowledge_database_rows")
      .update({
        ...(parsedRow.data.cells !== undefined
          ? { cells: parsedRow.data.cells as unknown as Json }
          : {}),
        ...(parsedRow.data.position !== undefined ? { position: parsedRow.data.position } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", rowId)
      .eq("database_id", id)
      .eq("workspace_id", workspace.id)
      .select(ROW_SELECT)
      .maybeSingle();

    if (error) {
      logger.error("Failed to update database row", { error: error.message });
      return NextResponse.json({ error: "Failed to update row" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Row not found" }, { status: 404 });
    }

    return NextResponse.json({ row: data });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/knowledge/databases/[id]/rows", {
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

    const rate = await checkDistributedRateLimit(
      `knowledge-write:${workspace.id}:${membership.user_id}`,
      90,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { id } = await context.params;
    const url = new URL(req.url);
    const rowId = url.searchParams.get("rowId");
    if (!UuidSchema.safeParse(id).success || !UuidSchema.safeParse(rowId).success) {
      return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("knowledge_database_rows")
      .delete()
      .eq("id", rowId!)
      .eq("database_id", id)
      .eq("workspace_id", workspace.id)
      .select("id")
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: "Failed to delete row" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Row not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: data.id });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/knowledge/databases/[id]/rows", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
