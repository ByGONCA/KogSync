import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { CreateShareLinkSchema } from "@/lib/knowledge/stage3";
import { hashShareToken } from "@/lib/knowledge/share-token";

const UuidSchema = z.string().uuid();

const SHARE_SELECT =
  "id, workspace_id, resource_type, resource_id, created_by, label, access_level, expires_at, revoked_at, last_accessed_at, created_at";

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
      return NextResponse.json({ error: "Invalid page ID" }, { status: 400 });
    }

    const supabase = await createClient();
    let pageQuery = supabase
      .from("knowledge_pages")
      .select("id")
      .eq("id", id)
      .eq("workspace_id", workspace.id);
    if (membership.role !== "owner") {
      pageQuery = pageQuery.or(
        `visibility.eq.workspace,created_by.eq.${membership.user_id}`
      );
    }
    const { data: page, error: pageErr } = await pageQuery.maybeSingle();
    if (pageErr) {
      return NextResponse.json({ error: "Failed to verify page" }, { status: 500 });
    }
    if (!page) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    const { data, error } = await supabase
      .from("resource_share_links")
      .select(SHARE_SELECT)
      .eq("workspace_id", workspace.id)
      .eq("resource_type", "page")
      .eq("resource_id", id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      logger.error("Failed to list share links", { error: error.message });
      return NextResponse.json({ error: "Failed to load share links" }, { status: 500 });
    }

    return NextResponse.json({ links: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/knowledge/pages/[id]/shares", {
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
      `knowledge-share:${workspace.id}:${membership.user_id}`,
      30,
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

    const body = await req.json().catch(() => ({}));
    const parsed = CreateShareLinkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid share link payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: page, error: pageErr } = await supabase
      .from("knowledge_pages")
      .select("id, visibility, created_by")
      .eq("id", id)
      .eq("workspace_id", workspace.id)
      .maybeSingle();

    if (pageErr || !page) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    if (
      page.visibility === "owner_only" &&
      page.created_by !== membership.user_id &&
      membership.role !== "owner"
    ) {
      return NextResponse.json(
        { error: "Only the page creator or workspace owner can share private pages" },
        { status: 403 }
      );
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = hashShareToken(rawToken);
    const expiresAt = new Date(
      Date.now() + parsed.data.expiresInHours * 3_600_000
    ).toISOString();

    const { data, error } = await supabase
      .from("resource_share_links")
      .insert({
        workspace_id: workspace.id,
        resource_type: "page",
        resource_id: id,
        created_by: membership.user_id,
        token_hash: tokenHash,
        label: parsed.data.label,
        access_level: parsed.data.accessLevel,
        expires_at: expiresAt,
      })
      .select(SHARE_SELECT)
      .single();

    if (error) {
      logger.error("Failed to create share link", { error: error.message });
      return NextResponse.json({ error: "Failed to create share link" }, { status: 500 });
    }

    return NextResponse.json(
      {
        link: data,
        sharePath: `/share/${rawToken}`,
      },
      { status: 201 }
    );
  } catch (err) {
    logger.error("Unexpected error in POST /api/knowledge/pages/[id]/shares", {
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
      `knowledge-share:${workspace.id}:${membership.user_id}`,
      30,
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
    const linkId = url.searchParams.get("linkId");
    if (!UuidSchema.safeParse(id).success || !UuidSchema.safeParse(linkId).success) {
      return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
    }

    const supabase = await createClient();
    let revokeQuery = supabase
      .from("resource_share_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", linkId!)
      .eq("resource_id", id)
      .eq("workspace_id", workspace.id);

    if (membership.role !== "owner") {
      revokeQuery = revokeQuery.eq("created_by", membership.user_id);
    }

    const { data, error } = await revokeQuery.select("id, revoked_at").maybeSingle();
    if (error) {
      logger.error("Failed to revoke share link", { error: error.message });
      return NextResponse.json({ error: "Failed to revoke share link" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Share link not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, link: data });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/knowledge/pages/[id]/shares", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
