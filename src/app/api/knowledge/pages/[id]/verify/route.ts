import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { VerifyPageSchema } from "@/lib/knowledge/stage3";

const UuidSchema = z.string().uuid();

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
    const parsed = VerifyPageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid verification payload" }, { status: 400 });
    }

    const now = new Date();
    const verifiedAt = parsed.data.clear ? null : now.toISOString();
    const verifiedBy = parsed.data.clear ? null : membership.user_id;
    const verifiedUntil = parsed.data.clear
      ? null
      : new Date(now.getTime() + parsed.data.durationDays * 86_400_000).toISOString();

    const supabase = await createClient();
    let updateQuery = supabase
      .from("knowledge_pages")
      .update({
        verified_at: verifiedAt,
        verified_by: verifiedBy,
        verified_until: verifiedUntil,
        updated_at: now.toISOString(),
      })
      .eq("id", id)
      .eq("workspace_id", workspace.id);

    if (membership.role !== "owner") {
      updateQuery = updateQuery.or(
        `visibility.eq.workspace,created_by.eq.${membership.user_id}`
      );
    }

    const { data, error } = await updateQuery
      .select("id, verified_at, verified_by, verified_until, updated_at")
      .maybeSingle();

    if (error) {
      logger.error("Failed to verify page", { error: error.message });
      return NextResponse.json({ error: "Failed to verify page" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    return NextResponse.json({ page: data });
  } catch (err) {
    logger.error("Unexpected error in POST /api/knowledge/pages/[id]/verify", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
