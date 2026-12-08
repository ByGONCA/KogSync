import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import type { Database } from "@/types/database";
import {
  CreateEmailDraftSchema,
  DRAFT_STATUSES,
  UpdateEmailDraftSchema,
  type EmailDraftStatus,
} from "@/lib/emails/stage4";

const UuidSchema = z.string().uuid();

const DRAFT_SELECT =
  "id, workspace_id, created_by, reviewer_id, provider, thread_id, to_addresses, cc_addresses, subject, body_text, status, approval_note, approved_by, approved_at, sent_at, visibility, ai_indexable, created_at, updated_at";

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
      `email-drafts-read:${workspace.id}:${membership.user_id}`,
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
    const statusParam = url.searchParams.get("status");

    const supabase = await createClient();
    let q = supabase
      .from("email_drafts")
      .select(DRAFT_SELECT)
      .eq("workspace_id", workspace.id)
      .order("updated_at", { ascending: false })
      .limit(60);

    if (membership.role !== "owner") {
      q = q.or(
        `visibility.eq.workspace,created_by.eq.${membership.user_id},reviewer_id.eq.${membership.user_id}`
      );
    }
    if (statusParam !== null) {
      if (!(DRAFT_STATUSES as readonly string[]).includes(statusParam)) {
        return NextResponse.json({ error: "Invalid draft status filter" }, { status: 400 });
      }
      q = q.eq("status", statusParam as EmailDraftStatus);
    }

    const { data, error } = await q;
    if (error) {
      logger.error("Failed to list email drafts", { error: error.message });
      return NextResponse.json({ error: "Failed to load shared drafts" }, { status: 500 });
    }

    return NextResponse.json({ drafts: data ?? [] });
  } catch (err) {
    logger.error("Unexpected error in GET /api/emails/drafts", {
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
      `email-drafts-write:${workspace.id}:${membership.user_id}`,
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
    const parsed = CreateEmailDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid email draft payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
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
      .from("email_drafts")
      .insert({
        workspace_id: workspace.id,
        created_by: membership.user_id,
        reviewer_id: parsed.data.reviewerId ?? null,
        provider: parsed.data.provider,
        thread_id: parsed.data.threadId ?? null,
        to_addresses: parsed.data.toAddresses,
        cc_addresses: parsed.data.ccAddresses,
        subject: parsed.data.subject,
        body_text: parsed.data.bodyText,
        status: parsed.data.requestApproval ? "pending_approval" : "draft",
        approval_note: parsed.data.approvalNote,
        visibility: parsed.data.visibility,
        ai_indexable: parsed.data.aiIndexable,
      })
      .select(DRAFT_SELECT)
      .single();

    if (error) {
      logger.error("Failed to create shared email draft", { error: error.message });
      return NextResponse.json({ error: "Failed to save draft" }, { status: 500 });
    }

    return NextResponse.json({ draft: data }, { status: 201 });
  } catch (err) {
    logger.error("Unexpected error in POST /api/emails/drafts", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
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
      `email-drafts-write:${workspace.id}:${membership.user_id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid draft ID" }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateEmailDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid draft update" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    let existingQuery = supabase
      .from("email_drafts")
      .select("id, created_by, reviewer_id, status, visibility")
      .eq("id", id!)
      .eq("workspace_id", workspace.id);

    if (membership.role !== "owner") {
      existingQuery = existingQuery.or(
        `created_by.eq.${membership.user_id},reviewer_id.eq.${membership.user_id}`
      );
    }

    const { data: existing, error: fetchErr } = await existingQuery.maybeSingle();
    if (fetchErr) {
      return NextResponse.json({ error: "Failed to load draft" }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    }

    if (existing.status === "sent") {
      return NextResponse.json(
        { error: "Sent drafts cannot be modified" },
        { status: 409 }
      );
    }

    const isOwnerOrCreator =
      membership.role === "owner" || existing.created_by === membership.user_id;

    const hasContentOrRecipientEdit =
      parsed.data.subject !== undefined ||
      parsed.data.bodyText !== undefined ||
      parsed.data.toAddresses !== undefined ||
      parsed.data.ccAddresses !== undefined ||
      parsed.data.reviewerId !== undefined;

    if (!isOwnerOrCreator && (parsed.data.visibility !== undefined || parsed.data.aiIndexable !== undefined)) {
      return NextResponse.json(
        { error: "Only the draft creator or workspace owner can change visibility or AI access" },
        { status: 403 }
      );
    }

    if (!isOwnerOrCreator && hasContentOrRecipientEdit) {
      return NextResponse.json(
        { error: "Only the draft creator or workspace owner can edit draft content or recipients" },
        { status: 403 }
      );
    }

    if (
      parsed.data.reviewerId === null &&
      membership.role !== "owner" &&
      (existing.status === "pending_approval" ||
        existing.status === "approved" ||
        existing.status === "changes_requested")
    ) {
      return NextResponse.json(
        { error: "Reviewer cannot be removed while draft is in review or approved" },
        { status: 409 }
      );
    }

    if (parsed.data.reviewerId) {
      const { data: reviewerMember, error: reviewerErr } = await supabase
        .from("workspace_memberships")
        .select("user_id")
        .eq("workspace_id", workspace.id)
        .eq("user_id", parsed.data.reviewerId)
        .maybeSingle();
      if (reviewerErr) {
        logger.error("Failed to verify draft reviewer", { error: reviewerErr.message });
        return NextResponse.json({ error: "Failed to verify reviewer" }, { status: 500 });
      }
      if (!reviewerMember) {
        return NextResponse.json(
          { error: "Reviewer must be a member of this workspace" },
          { status: 400 }
        );
      }
    }

    const effectiveReviewerId =
      parsed.data.reviewerId !== undefined ? parsed.data.reviewerId : existing.reviewer_id;

    if (existing.status === "cancelled" && parsed.data.status !== undefined && parsed.data.status !== "draft") {
      return NextResponse.json(
        { error: "Cancelled drafts must be reopened to draft before transitioning" },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const patch: Database["public"]["Tables"]["email_drafts"]["Update"] = {
      updated_at: nowIso,
    };

    if (existing.status === "approved" && hasContentOrRecipientEdit) {
      if (parsed.data.status === "approved" || parsed.data.status === "sent") {
        return NextResponse.json(
          { error: "Editing an approved draft requires re-approval before sending" },
          { status: 409 }
        );
      }
      if (parsed.data.status === undefined) {
        patch.status = effectiveReviewerId ? "pending_approval" : "draft";
      }
      patch.approved_by = null;
      patch.approved_at = null;
    }

    if (parsed.data.status !== undefined) {
      const nextStatus = parsed.data.status;
      if (nextStatus === "approved" || nextStatus === "changes_requested") {
        const canApprove =
          membership.role === "owner" ||
          existing.reviewer_id === membership.user_id ||
          (existing.reviewer_id === null && existing.created_by !== membership.user_id);
        if (!canApprove) {
          return NextResponse.json(
            { error: "Only an assigned reviewer or workspace owner can approve this draft" },
            { status: 403 }
          );
        }
        if (nextStatus === "approved") {
          patch.approved_by = membership.user_id;
          patch.approved_at = nowIso;
        } else {
          patch.approved_by = null;
          patch.approved_at = null;
        }
      } else if (nextStatus === "draft" || nextStatus === "pending_approval") {
        patch.approved_by = null;
        patch.approved_at = null;
      }

      if (nextStatus === "sent") {
        if (hasContentOrRecipientEdit) {
          return NextResponse.json(
            { error: "Cannot edit draft content or recipients while marking as sent" },
            { status: 409 }
          );
        }
        if (existing.status === "changes_requested" || existing.status === "cancelled") {
          return NextResponse.json(
            { error: "Draft cannot be sent from its current state" },
            { status: 409 }
          );
        }
        if (effectiveReviewerId && existing.status !== "approved") {
          return NextResponse.json(
            { error: "Draft must be approved by the reviewer before sending" },
            { status: 409 }
          );
        }
        patch.sent_at = nowIso;
      }

      patch.status = nextStatus;
    }

    if (parsed.data.subject !== undefined) patch.subject = parsed.data.subject;
    if (parsed.data.bodyText !== undefined) patch.body_text = parsed.data.bodyText;
    if (parsed.data.toAddresses !== undefined) patch.to_addresses = parsed.data.toAddresses;
    if (parsed.data.ccAddresses !== undefined) patch.cc_addresses = parsed.data.ccAddresses;
    if (parsed.data.reviewerId !== undefined) patch.reviewer_id = parsed.data.reviewerId;
    if (parsed.data.approvalNote !== undefined) patch.approval_note = parsed.data.approvalNote;
    if (parsed.data.visibility !== undefined) patch.visibility = parsed.data.visibility;
    if (parsed.data.aiIndexable !== undefined) patch.ai_indexable = parsed.data.aiIndexable;

    const { data, error } = await supabase
      .from("email_drafts")
      .update(patch)
      .eq("id", id!)
      .eq("workspace_id", workspace.id)
      .select(DRAFT_SELECT)
      .maybeSingle();

    if (error) {
      logger.error("Failed to update shared email draft", { error: error.message });
      return NextResponse.json({ error: "Failed to update draft" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    }

    return NextResponse.json({ draft: data });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/emails/drafts", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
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
      `email-drafts-write:${workspace.id}:${membership.user_id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid draft ID" }, { status: 400 });
    }

    const supabase = await createClient();
    let delQuery = supabase
      .from("email_drafts")
      .delete()
      .eq("id", id!)
      .eq("workspace_id", workspace.id);
    if (membership.role !== "owner") {
      delQuery = delQuery.eq("created_by", membership.user_id);
    }

    const { data, error } = await delQuery.select("id").maybeSingle();
    if (error) {
      logger.error("Failed to delete email draft", { error: error.message });
      return NextResponse.json({ error: "Failed to delete draft" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: data.id });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/emails/drafts", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
