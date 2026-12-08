import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { CreateApprovalSchema, DecideApprovalSchema } from "@/lib/knowledge/stage3";

const UuidSchema = z.string().uuid();

const APPROVAL_SELECT =
  "id, workspace_id, page_id, requested_by, reviewer_id, status, decision_note, decided_at, created_at, updated_at";

async function verifyPageReadable(
  supabase: Awaited<ReturnType<typeof createClient>>,
  pageId: string,
  workspaceId: string,
  userId: string,
  role: string
) {
  let q = supabase
    .from("knowledge_pages")
    .select("id, visibility, created_by")
    .eq("id", pageId)
    .eq("workspace_id", workspaceId);
  if (role !== "owner") {
    q = q.or(`visibility.eq.workspace,created_by.eq.${userId}`);
  }
  const { data } = await q.maybeSingle();
  return data;
}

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
    const page = await verifyPageReadable(
      supabase,
      id,
      workspace.id,
      membership.user_id,
      membership.role
    );
    if (!page) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    const { data, error } = await supabase
      .from("page_approvals")
      .select(APPROVAL_SELECT)
      .eq("workspace_id", workspace.id)
      .eq("page_id", id)
      .order("created_at", { ascending: false })
      .limit(40);

    if (error) {
      logger.error("Failed to list page approvals", { error: error.message });
      return NextResponse.json({ error: "Failed to load approvals" }, { status: 500 });
    }

    return NextResponse.json({ approvals: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/knowledge/pages/[id]/approvals", {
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
    const parsed = CreateApprovalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid approval request" }, { status: 400 });
    }

    const supabase = await createClient();
    const page = await verifyPageReadable(
      supabase,
      id,
      workspace.id,
      membership.user_id,
      membership.role
    );
    if (!page) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    if (parsed.data.reviewerId) {
      const { data: reviewerMember, error: memberErr } = await supabase
        .from("workspace_memberships")
        .select("user_id")
        .eq("workspace_id", workspace.id)
        .eq("user_id", parsed.data.reviewerId)
        .maybeSingle();
      if (memberErr) {
        return NextResponse.json({ error: "Failed to validate reviewer" }, { status: 500 });
      }
      if (!reviewerMember) {
        return NextResponse.json(
          { error: "Reviewer must be a member of this workspace" },
          { status: 400 }
        );
      }
    }

    const { data, error } = await supabase
      .from("page_approvals")
      .insert({
        workspace_id: workspace.id,
        page_id: id,
        requested_by: membership.user_id,
        reviewer_id: parsed.data.reviewerId ?? null,
        status: "pending",
        decision_note: parsed.data.decisionNote,
      })
      .select(APPROVAL_SELECT)
      .single();

    if (error) {
      logger.error("Failed to create page approval", { error: error.message });
      return NextResponse.json({ error: "Failed to request approval" }, { status: 500 });
    }

    return NextResponse.json({ approval: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/knowledge/pages/[id]/approvals", {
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
    const parsed = DecideApprovalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid decision payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const page = await verifyPageReadable(
      supabase,
      id,
      workspace.id,
      membership.user_id,
      membership.role
    );
    if (!page) {
      return NextResponse.json({ error: "Page not found" }, { status: 404 });
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("page_approvals")
      .select("id, reviewer_id, requested_by, status")
      .eq("id", parsed.data.approvalId)
      .eq("page_id", id)
      .eq("workspace_id", workspace.id)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json({ error: "Failed to load approval" }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: "Approval request not found" }, { status: 404 });
    }
    if (existing.status !== "pending") {
      return NextResponse.json(
        { error: "Approval decision has already been recorded" },
        { status: 409 }
      );
    }

    const canDecide =
      membership.role === "owner" ||
      existing.reviewer_id === membership.user_id ||
      (existing.reviewer_id === null && existing.requested_by !== membership.user_id);
    if (!canDecide) {
      return NextResponse.json(
        { error: "Only an assigned reviewer or workspace owner can record a decision" },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from("page_approvals")
      .update({
        status: parsed.data.status,
        decision_note: parsed.data.decisionNote,
        reviewer_id: existing.reviewer_id ?? membership.user_id,
        decided_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", parsed.data.approvalId)
      .eq("workspace_id", workspace.id)
      .eq("status", "pending")
      .select(APPROVAL_SELECT)
      .maybeSingle();

    if (error) {
      logger.error("Failed to record approval decision", { error: error.message });
      return NextResponse.json({ error: "Failed to record decision" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json(
        { error: "Approval decision has already been recorded" },
        { status: 409 }
      );
    }

    return NextResponse.json({ approval: data });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/knowledge/pages/[id]/approvals", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
