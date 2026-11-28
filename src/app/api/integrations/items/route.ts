import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";

const ItemsQuerySchema = z.object({
  providerId: z.string().trim().min(2).max(64).optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export async function GET(req: Request) {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const url = new URL(req.url);
    const parsed = ItemsQuerySchema.safeParse({
      providerId: url.searchParams.get("providerId") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      limit: url.searchParams.get("limit") ?? 25,
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid query parameters" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: connectedRows, error: connErr } = await supabase
      .from("workspace_integrations")
      .select("provider_id")
      .eq("workspace_id", workspace.id)
      .eq("status", "connected");

    if (connErr) {
      logger.error("Failed to verify connected integrations", { error: connErr.message });
      return NextResponse.json({ error: "Failed to load integration items" }, { status: 500 });
    }

    const connectedProviderIds = (connectedRows ?? []).map((r) => r.provider_id);
    if (connectedProviderIds.length === 0) {
      return NextResponse.json({ items: [] });
    }
    if (parsed.data.providerId && !connectedProviderIds.includes(parsed.data.providerId)) {
      return NextResponse.json({ items: [] });
    }

    let query = supabase
      .from("workspace_integration_items")
      .select(
        "id, provider_id, external_id, resource_type, title, excerpt, source_url, author_or_sender, occurred_at, visibility, updated_at"
      )
      .eq("workspace_id", workspace.id)
      .in("provider_id", connectedProviderIds)
      .order("occurred_at", { ascending: false, nullsFirst: false })
      .limit(parsed.data.limit);

    if (parsed.data.providerId) {
      query = query.eq("provider_id", parsed.data.providerId);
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

    let items = data ?? [];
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
