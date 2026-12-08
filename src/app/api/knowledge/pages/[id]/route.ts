import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { computeContentHash } from "@/lib/crypto";
import {
  extractPlainExcerpt,
  getUtf8ByteLength,
  hasForbiddenDataUri,
  PAGE_CONTENT_MAX_BYTES,
} from "@/lib/knowledge/page-blocks";
import { isValidPageCoverUrl } from "@/lib/knowledge/appearance";

const UuidSchema = z.string().uuid();

const UpdatePageSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  folderId: z.string().uuid().nullable().optional(),
  icon: z.string().trim().max(32).nullable().optional(),
  coverUrl: z
    .string()
    .trim()
    .max(500)
    .refine(isValidPageCoverUrl, { message: "Invalid cover preset or HTTPS image URL" })
    .nullable()
    .optional(),
  starred: z.boolean().optional(),
  visibility: z.enum(["workspace", "owner_only"]).optional(),
  aiIndexable: z.boolean().optional(),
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

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `knowledge-read:${workspace.id}:${membership.user_id}`,
      60,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid page ID" }, { status: 400 });
    }

    const supabase = await createClient();
    let getQuery = supabase
      .from("knowledge_pages")
      .select(
        "id, title, folder_id, icon, cover_url, excerpt, content, starred, visibility, ai_indexable, verified_at, verified_by, verified_until, created_by, updated_at"
      )
      .eq("id", id)
      .eq("workspace_id", workspace.id);
    if (membership.role !== "owner") {
      getQuery = getQuery.or(`visibility.eq.workspace,created_by.eq.${membership.user_id}`);
    }
    const { data, error } = await getQuery.maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    return NextResponse.json({ page: data });
  } catch (err) {
    logger.error("Unexpected error in GET /api/knowledge/pages/[id]", {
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
    let fetchQuery = supabase
      .from("knowledge_pages")
      .select(
        "id, title, folder_id, icon, cover_url, excerpt, content, starred, visibility, ai_indexable, verified_at, verified_by, verified_until, created_by, updated_at"
      )
      .eq("id", id)
      .eq("workspace_id", workspace.id);
    if (membership.role !== "owner") {
      fetchQuery = fetchQuery.or(`visibility.eq.workspace,created_by.eq.${membership.user_id}`);
    }
    const { data: existing, error: fetchError } = await fetchQuery.maybeSingle();

    if (fetchError || !existing) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    const canManageGovernance =
      membership.role === "owner" || existing.created_by === membership.user_id;
    if (
      !canManageGovernance &&
      (parsed.data.visibility !== undefined || parsed.data.aiIndexable !== undefined)
    ) {
      return NextResponse.json(
        { error: "Only the page creator or workspace owner can change visibility or AI access" },
        { status: 403 }
      );
    }

    const nextTitle = parsed.data.title ?? existing.title;
    const nextFolderId =
      parsed.data.folderId !== undefined ? parsed.data.folderId : existing.folder_id;
    const nextIcon = parsed.data.icon !== undefined ? parsed.data.icon : existing.icon;
    const nextCoverUrl =
      parsed.data.coverUrl !== undefined ? parsed.data.coverUrl : existing.cover_url;
    const nextStarred =
      parsed.data.starred !== undefined ? parsed.data.starred : existing.starred;
    const nextVisibility =
      parsed.data.visibility !== undefined ? parsed.data.visibility : existing.visibility;
    const nextAiIndexable =
      parsed.data.aiIndexable !== undefined ? parsed.data.aiIndexable : existing.ai_indexable;
    const nextContent =
      parsed.data.content !== undefined ? parsed.data.content : existing.content;
    const nextExcerpt =
      parsed.data.excerpt !== undefined
        ? parsed.data.excerpt
        : parsed.data.content !== undefined
          ? extractPlainExcerpt(nextContent, 240)
          : existing.excerpt;

    const prevHash = computeContentHash(
      JSON.stringify([
        existing.title,
        existing.folder_id,
        existing.icon,
        existing.cover_url,
        existing.starred,
        existing.visibility,
        existing.ai_indexable,
        existing.excerpt,
        existing.content,
      ])
    );
    const nextHash = computeContentHash(
      JSON.stringify([
        nextTitle,
        nextFolderId,
        nextIcon,
        nextCoverUrl,
        nextStarred,
        nextVisibility,
        nextAiIndexable,
        nextExcerpt,
        nextContent,
      ])
    );

    if (prevHash === nextHash) {
      return NextResponse.json({ page: existing, skipped: true });
    }

    const { data, error } = await supabase
      .from("knowledge_pages")
      .update({
        ...(nextTitle !== existing.title ? { title: nextTitle } : {}),
        ...(nextFolderId !== existing.folder_id ? { folder_id: nextFolderId } : {}),
        ...(nextIcon !== existing.icon ? { icon: nextIcon } : {}),
        ...(nextCoverUrl !== existing.cover_url ? { cover_url: nextCoverUrl } : {}),
        ...(nextStarred !== existing.starred ? { starred: nextStarred } : {}),
        ...(nextVisibility !== existing.visibility ? { visibility: nextVisibility } : {}),
        ...(nextAiIndexable !== existing.ai_indexable ? { ai_indexable: nextAiIndexable } : {}),
        ...(nextExcerpt !== existing.excerpt ? { excerpt: nextExcerpt } : {}),
        ...(nextContent !== existing.content ? { content: nextContent } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .select(
        "id, title, folder_id, icon, cover_url, excerpt, content, starred, visibility, ai_indexable, verified_at, verified_by, verified_until, created_by, updated_at"
      )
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
