import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { verifySameOrigin } from "@/lib/security";

const UuidSchema = z.string().uuid();

const UpdatePageSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  folderId: z.string().uuid().nullable().optional(),
  starred: z.boolean().optional(),
  excerpt: z.string().trim().max(600).optional(),
  content: z.string().max(150000).optional(),
});

export async function PATCH(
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

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid page ID" }, { status: 400 });
    }
    const body = await req.json().catch(() => null);
    const parsed = UpdatePageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid page update payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("knowledge_pages")
      .update({
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.folderId !== undefined ? { folder_id: parsed.data.folderId } : {}),
        ...(parsed.data.starred !== undefined ? { starred: parsed.data.starred } : {}),
        ...(parsed.data.excerpt !== undefined ? { excerpt: parsed.data.excerpt } : {}),
        ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .select("id, title, folder_id, excerpt, content, starred, updated_at")
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    return NextResponse.json({ page: data });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/knowledge/pages/[id]", {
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

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid page ID" }, { status: 400 });
    }
    const supabase = await createClient();
    const { error } = await supabase
      .from("knowledge_pages")
      .delete()
      .eq("id", id)
      .eq("workspace_id", workspace.id);

    if (error) {
      logger.error("Failed to delete page", { error: error.message });
      return NextResponse.json({ error: "Failed to delete page" }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/knowledge/pages/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
