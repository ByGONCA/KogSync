import { after, NextResponse } from "next/server";
import { createClient as createAdminClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, getTrustedClientIpFromHeaders } from "@/lib/security";
import { mapWithConcurrency } from "@/lib/integrations/concurrency";
import { syncWorkspaceIntegration } from "@/lib/integrations/sync";
import {
  isSupportedWebhookProvider,
  verifyProviderWebhookSignature,
} from "@/lib/integrations/webhooks";

export const maxDuration = 60;

let cachedWebhookAdmin: SupabaseClient<Database> | null = null;
let cachedWebhookAdminKey = "";

function getAdminClient(): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const cacheKey = `${url}:${serviceKey}`;
  if (!cachedWebhookAdmin || cachedWebhookAdminKey !== cacheKey) {
    cachedWebhookAdmin = createAdminClient<Database>(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedWebhookAdminKey = cacheKey;
  }
  return cachedWebhookAdmin;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider } = await context.params;
    if (!isSupportedWebhookProvider(provider)) {
      return NextResponse.json({ error: "Unsupported webhook provider" }, { status: 404 });
    }

    const ip = getTrustedClientIpFromHeaders(req.headers);
    const rate = await checkDistributedRateLimit(`webhook:${provider}:${ip}`, 240, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Too many webhook requests" }, { status: 429 });
    }

    const rawBody = await req.text();
    if (rawBody.length > 512_000) {
      return NextResponse.json({ error: "Webhook payload too large" }, { status: 413 });
    }

    const sigCheck = verifyProviderWebhookSignature({
      provider,
      rawBody,
      headers: req.headers,
      requestUrl: req.url,
    });
    if (!sigCheck.valid) {
      logger.warn("Rejected invalid provider webhook signature", {
        provider,
        reason: sigCheck.reason,
      });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getAdminClient();
    if (!admin) {
      return NextResponse.json({ error: "Webhook processing unavailable" }, { status: 503 });
    }

    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawBody || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ error: "Invalid webhook JSON payload" }, { status: 400 });
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Malformed webhook JSON" }, { status: 400 });
    }

    let externalAccountHint: string | null = null;
    if (provider === "stripe" && typeof payload.account === "string") {
      externalAccountHint = payload.account;
    } else if (provider === "shopify") {
      const domain = req.headers.get("x-shopify-shop-domain")?.trim().toLowerCase() ?? "";
      if (/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) {
        externalAccountHint = domain;
      }
    } else if (provider === "square" && typeof payload.merchant_id === "string") {
      externalAccountHint = payload.merchant_id;
    } else if (provider === "quickbooks" && Array.isArray(payload.eventNotifications)) {
      const first = payload.eventNotifications[0] as Record<string, unknown> | undefined;
      if (typeof first?.realmId === "string") externalAccountHint = first.realmId;
    } else if (provider === "xero" && Array.isArray(payload.events)) {
      const first = payload.events[0] as Record<string, unknown> | undefined;
      if (typeof first?.tenantId === "string") externalAccountHint = first.tenantId;
    }

    // Fail closed: never broadcast-sync across arbitrary workspaces if account hint is missing
    if (!externalAccountHint) {
      return NextResponse.json({ received: true, synced: 0 }, { status: 202 });
    }

    const { data: targets, error: lookupErr } = await admin
      .from("workspace_integrations")
      .select("workspace_id, updated_by")
      .eq("provider_id", provider)
      .eq("status", "connected")
      .eq("external_account_id", externalAccountHint)
      .limit(5);
    if (lookupErr) {
      logger.error("Failed to resolve webhook integration targets", {
        provider,
        error: lookupErr.message,
      });
      return NextResponse.json({ error: "Lookup failed" }, { status: 500 });
    }

    const validTargets = (targets ?? []).filter((t) => Boolean(t.updated_by));
    if (validTargets.length > 0) {
      after(async () => {
        try {
          await mapWithConcurrency(validTargets, 5, async (target) => {
            await syncWorkspaceIntegration({
              supabase: admin,
              workspaceId: target.workspace_id,
              providerId: provider,
              userId: target.updated_by!,
            });
          });
        } catch (bgErr) {
          logger.error("Background webhook sync failed", {
            provider,
            error: bgErr instanceof Error ? bgErr.message : String(bgErr),
          });
        }
      });
    }

    return NextResponse.json({ received: true, queued: validTargets.length }, { status: 202 });
  } catch (err) {
    logger.error("Unexpected error in provider webhook handler", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
