import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { verifySameOrigin } from "@/lib/security";

const CreatePageSchema = z.object({
  title: z.string().trim().min(1).max(160),
  folderId: z.string().uuid().nullable().optional(),
  excerpt: z.string().trim().max(600).optional(),
  content: z.string().max(150000).optional(),
});

export async function POST(req: Request) {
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

    const body = await req.json().catch(() => null);
    const parsed = CreatePageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid page payload" }, { status: 400 });
    }

    const excerpt =
      parsed.data.excerpt ?? "Workspace page ready for notes and documentation.";
    const content = parsed.data.content ?? `# ${parsed.data.title}\n\n${excerpt}`;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("knowledge_pages")
      .insert({
        workspace_id: workspace.id,
        title: parsed.data.title,
        folder_id: parsed.data.folderId ?? null,
        excerpt,
        content,
        starred: false,
      })
      .select("id, title, folder_id, excerpt, content, starred, updated_at")
      .single();

    if (error || !data) {
      logger.error("Failed to create page", { error: error?.message });
      return NextResponse.json({ error: "Failed to create page" }, { status: 500 });
    }

    return NextResponse.json({ page: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/knowledge/pages", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
