import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { canAccessTarget, getWorkspaceAccessContext, hasPermission } from "@/lib/rbac";

const ReconcileActionSchema = z.object({
  primaryItemId: z.string().uuid(),
  linkedItemId: z.string().uuid(),
  status: z.enum(["linked", "ignored"]),
  matchReason: z.string().trim().min(1).max(120).default("manual"),
});

export async function POST(req: Request) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const access = await getWorkspaceAccessContext();
    if (!access.workspace || !access.membership) {
      return NextResponse.json(
        { error: access.error === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: access.error === "Unauthorized" ? 401 : 404 }
      );
    }

    if (
      !access.isOwner &&
      !hasPermission(access, "finance:sync") &&
      !hasPermission(access, "manage:widgets")
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const rate = await checkDistributedRateLimit(
      `finance-reconcile:${access.workspace.id}:${access.membership.user_id}`,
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
    const parsed = ReconcileActionSchema.safeParse(body);
    if (!parsed.success || parsed.data.primaryItemId === parsed.data.linkedItemId) {
      return NextResponse.json({ error: "Invalid reconciliation payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: itemCheck, error: itemErr } = await supabase
      .from("workspace_integration_items")
      .select("id, provider_id, visibility")
      .eq("workspace_id", access.workspace.id)
      .in("id", [parsed.data.primaryItemId, parsed.data.linkedItemId]);

    if (itemErr || (itemCheck?.length ?? 0) !== 2) {
      return NextResponse.json(
        { error: "One or both items do not belong to this workspace" },
        { status: 404 }
      );
    }

    const unauthorizedItem = itemCheck?.find(
      (item) =>
        !canAccessTarget(access, "integration", item.provider_id) ||
        (!access.isOwner && item.visibility !== "workspace")
    );
    if (unauthorizedItem) {
      return NextResponse.json(
        { error: "You do not have permission to reconcile one or both items" },
        { status: 403 }
      );
    }

    const { data, error } = await supabase
      .from("workspace_finance_reconciliations")
      .upsert(
        {
          workspace_id: access.workspace.id,
          primary_item_id: parsed.data.primaryItemId,
          linked_item_id: parsed.data.linkedItemId,
          status: parsed.data.status,
          match_reason: parsed.data.matchReason,
          confidence: 1.0,
          created_by: access.membership.user_id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,primary_item_id,linked_item_id" }
      )
      .select("id, primary_item_id, linked_item_id, status, match_reason, confidence")
      .single();

    if (error) {
      logger.error("Failed to save reconciliation link", { error: error.message });
      return NextResponse.json({ error: "Failed to save reconciliation" }, { status: 500 });
    }

    return NextResponse.json({ reconciliation: data });
  } catch (err) {
    logger.error("Unexpected error in POST /api/finance/reconcile", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
