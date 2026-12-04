import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { logger } from "@/lib/logger";
import { FINANCE_PROVIDER_IDS } from "@/lib/rbac-shared";
import { syncWorkspaceIntegration } from "@/lib/integrations/sync";
import { verifyCronSecret } from "@/lib/integrations/webhooks";

export async function POST(req: Request) {
  try {
    if (!verifyCronSecret(req.headers.get("authorization"), process.env.CRON_SECRET)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) {
      return NextResponse.json({ error: "Service configuration missing" }, { status: 503 });
    }

    const admin = createAdminClient<Database>(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const nowIso = new Date().toISOString();
    const { data: dueRows, error: dueErr } = await admin
      .from("workspace_integrations")
      .select("id, workspace_id, provider_id, updated_by")
      .eq("status", "connected")
      .eq("auto_sync_enabled", true)
      .in("provider_id", [...FINANCE_PROVIDER_IDS])
      .or(`next_sync_at.is.null,next_sync_at.lte.${nowIso}`)
      .limit(25);

    if (dueErr) {
      logger.error("Failed to query due scheduled syncs", { error: dueErr.message });
      return NextResponse.json({ error: "Query failed" }, { status: 500 });
    }

    const results: Array<{ workspaceId: string; providerId: string; ok: boolean }> = [];
    for (const row of dueRows ?? []) {
      if (!row.updated_by) continue;
      const outcome = await syncWorkspaceIntegration({
        supabase: admin,
        workspaceId: row.workspace_id,
        providerId: row.provider_id,
        userId: row.updated_by,
      });

      const { data: finSettings } = await admin
        .from("workspace_finance_settings")
        .select("auto_sync_interval_minutes")
        .eq("workspace_id", row.workspace_id)
        .maybeSingle();

      const intervalMin = finSettings?.auto_sync_interval_minutes ?? 60;
      const nextSyncAt =
        intervalMin > 0 ? new Date(Date.now() + intervalMin * 60 * 1000).toISOString() : null;

      await admin
        .from("workspace_integrations")
        .update({ next_sync_at: nextSyncAt, auto_sync_enabled: intervalMin > 0 })
        .eq("id", row.id);

      results.push({
        workspaceId: row.workspace_id,
        providerId: row.provider_id,
        ok: outcome.ok,
      });
    }

    return NextResponse.json({ processed: results.length, results });
  } catch (err) {
    logger.error("Unexpected error in scheduled sync", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
