import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit } from "@/lib/security";
import {
  canAccessTarget,
  FINANCE_PROVIDER_IDS,
  getWorkspaceAccessContext,
} from "@/lib/rbac";

const ItemsQuerySchema = z.object({
  providerId: z.string().trim().min(2).max(64).optional(),
  resourceType: z
    .enum([
      "email_thread",
      "calendar_event",
      "meeting",
      "chat_message",
      "document",
      "spreadsheet",
      "issue",
      "pull_request",
      "task",
      "design",
      "analytics",
      "transaction",
      "order",
      "invoice",
      "webhook_event",
    ])
    .optional(),
  category: z.enum(["finance"]).optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export async function GET(req: Request) {
  try {
    const access = await getWorkspaceAccessContext();
    if (!access.workspace || !access.membership) {
      return NextResponse.json(
        { error: access.error === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: access.error === "Unauthorized" ? 401 : 404 }
      );
    }
    const { workspace, membership } = access;

    const rate = await checkDistributedRateLimit(
      `integrations-items:${workspace.id}:${membership.user_id}`,
      60,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const url = new URL(req.url);
    const parsed = ItemsQuerySchema.safeParse({
      providerId: url.searchParams.get("providerId") ?? undefined,
      resourceType: url.searchParams.get("resourceType") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      limit: url.searchParams.get("limit") ?? 25,
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid query parameters" }, { status: 400 });
    }

    const financeSet = new Set<string>(FINANCE_PROVIDER_IDS);
    const financeResourceTypes = new Set(["invoice", "transaction", "order"]);
    const canAccessInvoicesModule = canAccessTarget(access, "module", "invoices");
    const isExplicitFinanceQuery =
      parsed.data.category === "finance" ||
      (parsed.data.providerId ? financeSet.has(parsed.data.providerId) : false) ||
      (parsed.data.resourceType ? financeResourceTypes.has(parsed.data.resourceType) : false);

    if (isExplicitFinanceQuery && !canAccessInvoicesModule) {
      return NextResponse.json(
        { error: "You do not have permission to view Finance & Invoices" },
        { status: 403 }
      );
    }

    const supabase = await createClient();
    const { data: connectedRows, error: connErr } = await supabase
      .from("workspace_integrations")
      .select("provider_id")
      .eq("workspace_id", workspace.id)
      .eq("status", "connected")
      .limit(50);

    if (connErr) {
      logger.error("Failed to verify connected integrations", { error: connErr.message });
      return NextResponse.json({ error: "Failed to load integration items" }, { status: 500 });
    }

    const connectedProviderIds = (connectedRows ?? [])
      .map((r) => r.provider_id)
      .filter((id) => {
        if (parsed.data.category === "finance") return financeSet.has(id);
        if (!canAccessInvoicesModule && financeSet.has(id)) return false;
        return true;
      });
    if (connectedProviderIds.length === 0) {
      return NextResponse.json({ items: [] });
    }
    if (parsed.data.providerId && !connectedProviderIds.includes(parsed.data.providerId)) {
      return NextResponse.json({ items: [] });
    }

    let query = supabase
      .from("workspace_integration_items")
      .select(
        "id, provider_id, external_id, resource_type, title, excerpt, source_url, author_or_sender, occurred_at, metadata, visibility, updated_at"
      )
      .eq("workspace_id", workspace.id)
      .in("provider_id", connectedProviderIds)
      .order("occurred_at", { ascending: false, nullsFirst: false })
      .limit(parsed.data.limit);

    if (parsed.data.providerId) {
      query = query.eq("provider_id", parsed.data.providerId);
    }

    if (parsed.data.resourceType) {
      query = query.eq("resource_type", parsed.data.resourceType);
    }

    if (membership.role !== "owner") {
      query = query.eq("visibility", "workspace");
    }

    let usedDbFilter = false;
    if (parsed.data.q && typeof (query as unknown as { or?: unknown }).or === "function") {
      const safeQuery = parsed.data.q.replace(/[,().%_\\]/g, " ").trim();
      if (safeQuery) {
        query = query.or(
          `title.ilike.%${safeQuery}%,excerpt.ilike.%${safeQuery}%,author_or_sender.ilike.%${safeQuery}%`
        );
      }
      usedDbFilter = true;
    }

    const { data, error } = await query;
    if (error) {
      logger.error("Failed to fetch integration items", { error: error.message });
      return NextResponse.json({ error: "Failed to load integration items" }, { status: 500 });
    }

    let items = (data ?? []).filter((item) => {
      if (!financeSet.has(item.provider_id)) return true;
      if (!canAccessInvoicesModule) return false;
      if (item.resource_type === "invoice") return canAccessTarget(access, "finance_tab", "invoices");
      if (item.resource_type === "transaction") return canAccessTarget(access, "finance_tab", "transactions");
      if (item.resource_type === "order") return canAccessTarget(access, "finance_tab", "orders");
      return true;
    });
    if (parsed.data.q && !usedDbFilter) {
      const needle = parsed.data.q.toLowerCase();
      items = items
        .filter(
          (item) =>
            item.title.toLowerCase().includes(needle) ||
            item.excerpt.toLowerCase().includes(needle) ||
            (item.author_or_sender?.toLowerCase().includes(needle) ?? false)
        )
        .slice(0, parsed.data.limit);
    }

    return NextResponse.json({ items });
  } catch (err) {
    logger.error("Unexpected error in GET /api/integrations/items", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
