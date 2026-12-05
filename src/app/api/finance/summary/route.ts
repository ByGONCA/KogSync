import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import {
  canAccessTarget,
  FINANCE_PROVIDER_IDS,
  getWorkspaceAccessContext,
  hasPermission,
} from "@/lib/rbac";
import { computeFinanceAnalytics } from "@/lib/finance/analytics";
import { getFxRatesToTarget, type FxMode } from "@/lib/finance/fx";

const FinanceSettingsUpdateSchema = z.object({
  primaryCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  showMultiCurrency: z.boolean().optional(),
  defaultRange: z.enum(["7D", "30D", "90D", "1Y"]).optional(),
  monthlyRevenueTarget: z.number().min(0).max(1_000_000_000).nullable().optional(),
  fxMode: z.enum(["auto", "manual", "off"]).optional(),
  manualFxRates: z
    .record(z.string().regex(/^[A-Z]{3}$/), z.number().positive().max(1_000_000))
    .refine((obj) => Object.keys(obj).length <= 30, { message: "Too many FX rate overrides" })
    .optional(),
  autoSyncIntervalMinutes: z
    .union([z.literal(0), z.literal(15), z.literal(60), z.literal(360), z.literal(1440)])
    .optional(),
});

export async function GET() {
  try {
    const access = await getWorkspaceAccessContext();
    if (!access.workspace || !access.membership) {
      return NextResponse.json(
        { error: access.error === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: access.error === "Unauthorized" ? 401 : 404 }
      );
    }

    if (!canAccessTarget(access, "module", "invoices")) {
      return NextResponse.json(
        { error: "You do not have permission to view Finance & Invoices" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `finance-summary:${access.workspace.id}:${access.membership.user_id}`,
      60,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const allowedProviders = FINANCE_PROVIDER_IDS.filter((pid) =>
      canAccessTarget(access, "integration", pid)
    );

    const supabase = await createClient();
    const [integrationsRes, settingsRes, reconRes] = await Promise.all([
      supabase
        .from("workspace_integrations")
        .select(
          "provider_id, status, sync_status, last_synced_at, synced_item_count, last_sync_error, auto_sync_enabled, next_sync_at, config"
        )
        .eq("workspace_id", access.workspace.id)
        .in("provider_id", [...FINANCE_PROVIDER_IDS])
        .limit(50),
      supabase
        .from("workspace_finance_settings")
        .select(
          "primary_currency, show_multi_currency, default_range, monthly_revenue_target, fx_mode, manual_fx_rates, auto_sync_interval_minutes"
        )
        .eq("workspace_id", access.workspace.id)
        .maybeSingle(),
      supabase
        .from("workspace_finance_reconciliations")
        .select("primary_item_id, linked_item_id, match_reason, confidence, status")
        .eq("workspace_id", access.workspace.id)
        .limit(200),
    ]);

    if (integrationsRes.error) {
      logger.error("Failed to load finance integrations", { error: integrationsRes.error.message });
      return NextResponse.json({ error: "Failed to load finance summary" }, { status: 500 });
    }

    const visibleIntegrations = (integrationsRes.data ?? []).filter((row) =>
      allowedProviders.includes(row.provider_id as (typeof FINANCE_PROVIDER_IDS)[number])
    );
    const connectedProviders = visibleIntegrations
      .filter((r) => r.status === "connected")
      .map((r) => r.provider_id);

    let rawItems: Array<{
      id: string;
      provider_id: string;
      external_id: string;
      resource_type: string;
      title: string;
      excerpt: string;
      source_url: string | null;
      author_or_sender: string | null;
      occurred_at: string | null;
      metadata: unknown;
      visibility: string;
      updated_at: string;
    }> = [];

    if (connectedProviders.length > 0) {
      let itemQuery = supabase
        .from("workspace_integration_items")
        .select(
          "id, provider_id, external_id, resource_type, title, excerpt, source_url, author_or_sender, occurred_at, metadata, visibility, updated_at"
        )
        .eq("workspace_id", access.workspace.id)
        .in("provider_id", connectedProviders)
        .order("occurred_at", { ascending: false, nullsFirst: false })
        .limit(200);

      if (!access.isOwner) {
        itemQuery = itemQuery.eq("visibility", "workspace");
      }

      const itemsRes = await itemQuery;
      if (itemsRes.error) {
        logger.error("Failed to load finance items", { error: itemsRes.error.message });
        return NextResponse.json({ error: "Failed to load finance items" }, { status: 500 });
      }
      rawItems = (itemsRes.data ?? []).filter((item) => {
        if (item.resource_type === "invoice") {
          return canAccessTarget(access, "finance_tab", "invoices");
        }
        if (item.resource_type === "transaction") {
          return canAccessTarget(access, "finance_tab", "transactions");
        }
        if (item.resource_type === "order") {
          return canAccessTarget(access, "finance_tab", "orders");
        }
        return canAccessTarget(access, "finance_tab", "all");
      });
    }

    const settings = settingsRes.data ?? {
      primary_currency: "USD",
      show_multi_currency: true,
      default_range: "30D",
      monthly_revenue_target: null,
      fx_mode: "auto",
      manual_fx_rates: {},
      auto_sync_interval_minutes: 60,
    };

    const fxMode = (settings.fx_mode as FxMode) || "auto";
    const manualRates =
      settings.manual_fx_rates &&
      typeof settings.manual_fx_rates === "object" &&
      !Array.isArray(settings.manual_fx_rates)
        ? (settings.manual_fx_rates as Record<string, number>)
        : {};

    const fxRates = await getFxRatesToTarget({
      supabase,
      targetCurrency: settings.primary_currency,
      fxMode,
      manualRates,
    });

    const analytics = computeFinanceAnalytics({
      items: rawItems,
      existingLinks: reconRes.data ?? [],
      primaryCurrency: settings.primary_currency,
      fxRatesToPrimary: fxRates,
      fxEnabled: fxMode !== "off",
    });

    return NextResponse.json({
      providers: visibleIntegrations.map((row) => ({
        providerId: row.provider_id,
        status: row.status,
        syncStatus: row.sync_status,
        lastSyncedAt: row.last_synced_at,
        syncedItemCount: row.synced_item_count,
        lastSyncError: row.last_sync_error,
        autoSyncEnabled: row.auto_sync_enabled,
        nextSyncAt: row.next_sync_at,
        environment:
          row.config && typeof row.config === "object" && !Array.isArray(row.config)
            ? ((row.config as Record<string, unknown>).environment ?? "live")
            : "live",
      })),
      allowedProviders,
      settings,
      ...analytics,
      items: rawItems.slice(0, 75),
      permissions: {
        canSync: access.isOwner || hasPermission(access, "finance:sync"),
        canManageWidgets: access.isOwner || hasPermission(access, "manage:widgets"),
        canManageIntegrations: access.isOwner || hasPermission(access, "manage:integrations"),
      },
    });
  } catch (err) {
    logger.error("Unexpected error in GET /api/finance/summary", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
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

    if (!access.isOwner && !hasPermission(access, "manage:widgets")) {
      return NextResponse.json(
        { error: "Missing permission to update finance settings" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `finance-settings:${access.workspace.id}:${access.membership.user_id}`,
      30,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = FinanceSettingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid finance settings payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_finance_settings")
      .upsert(
        {
          workspace_id: access.workspace.id,
          ...(parsed.data.primaryCurrency !== undefined
            ? { primary_currency: parsed.data.primaryCurrency }
            : {}),
          ...(parsed.data.showMultiCurrency !== undefined
            ? { show_multi_currency: parsed.data.showMultiCurrency }
            : {}),
          ...(parsed.data.defaultRange !== undefined
            ? { default_range: parsed.data.defaultRange }
            : {}),
          ...(parsed.data.monthlyRevenueTarget !== undefined
            ? { monthly_revenue_target: parsed.data.monthlyRevenueTarget }
            : {}),
          ...(parsed.data.fxMode !== undefined ? { fx_mode: parsed.data.fxMode } : {}),
          ...(parsed.data.manualFxRates !== undefined
            ? { manual_fx_rates: parsed.data.manualFxRates }
            : {}),
          ...(parsed.data.autoSyncIntervalMinutes !== undefined
            ? { auto_sync_interval_minutes: parsed.data.autoSyncIntervalMinutes }
            : {}),
          updated_by: access.membership.user_id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id" }
      )
      .select(
        "primary_currency, show_multi_currency, default_range, monthly_revenue_target, fx_mode, manual_fx_rates, auto_sync_interval_minutes"
      )
      .single();

    if (error) {
      logger.error("Failed to save finance settings", { error: error.message });
      return NextResponse.json({ error: "Failed to save finance settings" }, { status: 500 });
    }

    return NextResponse.json({ settings: data });
  } catch (err) {
    logger.error("Unexpected error in PUT /api/finance/summary", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
