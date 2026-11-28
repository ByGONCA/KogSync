import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import {
  extractPlainExcerpt,
  getUtf8ByteLength,
  hasForbiddenDataUri,
  PAGE_CONTENT_MAX_BYTES,
} from "@/lib/knowledge/page-blocks";

const CreatePageSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(160),
  folderId: z.string().uuid().nullable().optional(),
  excerpt: z.string().trim().max(600).optional(),
  content: z
    .string()
    .max(PAGE_CONTENT_MAX_BYTES)
    .refine((val) => getUtf8ByteLength(val) <= PAGE_CONTENT_MAX_BYTES, {
      message: "Page content exceeds maximum size limit",
    })
    .refine((val) => !hasForbiddenDataUri(val), {
      message: "Embedded base64/data URIs are not permitted",
    })
    .optional(),
});

export async function POST(req: Request) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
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
    const parsed = CreatePageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid page payload" }, { status: 400 });
    }

    const content =
      parsed.data.content ??
      `# ${parsed.data.title}\n\nWorkspace page ready for notes and documentation.`;
    const excerpt =
      parsed.data.excerpt ?? extractPlainExcerpt(content, 240);

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("knowledge_pages")
      .insert({
        ...(parsed.data.id ? { id: parsed.data.id } : {}),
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
