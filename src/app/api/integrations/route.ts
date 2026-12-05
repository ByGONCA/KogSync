import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { decryptToken, encryptToken } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import {
  checkDistributedRateLimit,
  validateOutboundUrl,
  verifySameOrigin,
} from "@/lib/security";
import { INTEGRATION_BY_ID } from "@/lib/integrations/catalog";
import { getOAuthReadinessMap, revokeProviderToken } from "@/lib/integrations/oauth";
import { verifyIntegrationConnection } from "@/lib/integrations/verify";

const UpsertIntegrationSchema = z.object({
  providerId: z.string().trim().min(2).max(64),
  secret: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v === "" ? undefined : v))
    .refine((v) => v === undefined || v.length >= 6, {
      message: "Credential must be at least 6 characters",
    }),
  config: z
    .record(z.string().min(1).max(40), z.string().trim().max(500))
    .refine((rec) => Object.keys(rec).length <= 10, {
      message: "Too many configuration fields",
    })
    .optional(),
  verify: z.boolean().optional(),
});

const UpdateConfigSchema = z.object({
  providerId: z.string().trim().min(2).max(64),
  config: z
    .record(z.string().min(1).max(40), z.string().trim().max(500))
    .refine((rec) => Object.keys(rec).length <= 10, {
      message: "Too many configuration fields",
    }),
});

const DeleteIntegrationSchema = z.object({
  providerId: z.string().trim().min(2).max(64),
});

async function sanitizeAndValidateConfig(
  catalogItem: NonNullable<ReturnType<typeof INTEGRATION_BY_ID.get>>,
  rawConfig: Record<string, string> | undefined
): Promise<{ ok: true; cleanConfig: Record<string, string> } | { ok: false; error: string }> {
  const allowedFieldKeys = new Set((catalogItem.configFields ?? []).map((f) => f.key));
  const cleanConfig: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawConfig ?? {})) {
    if (allowedFieldKeys.has(k) && v.trim()) {
      cleanConfig[k] = v.trim();
    }
  }

  if (
    cleanConfig.defaultVisibility &&
    cleanConfig.defaultVisibility !== "workspace" &&
    cleanConfig.defaultVisibility !== "owner_only"
  ) {
    return { ok: false, error: "Visibility must be 'workspace' or 'owner_only'" };
  }

  for (const field of catalogItem.configFields ?? []) {
    if (field.required && !cleanConfig[field.key]?.trim()) {
      return { ok: false, error: `${field.label} is required` };
    }
  }

  try {
    if (catalogItem.authMode === "webhook") {
      await validateOutboundUrl(cleanConfig.webhookUrl ?? "", { allowHttpInDev: true });
    } else if (
      (catalogItem.id === "posthog" ||
        catalogItem.id === "gitlab" ||
        catalogItem.id === "sentry") &&
      cleanConfig.host
    ) {
      await validateOutboundUrl(cleanConfig.host);
    }
  } catch (urlErr) {
    return {
      ok: false,
      error: urlErr instanceof Error ? urlErr.message : "Invalid URL",
    };
  }

  return { ok: true, cleanConfig };
}

function maskSecret(raw: string): string {
  if (raw.length <= 8) return "••••";
  return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
}

export async function GET() {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can view integration settings" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations:list:get:${membership.user_id}`,
      120,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_integrations")
      .select(
        "id, provider_id, auth_type, status, display_label, external_account_id, scopes, token_hint, config, token_expires_at, last_verified_at, last_error, sync_status, last_synced_at, last_sync_error, synced_item_count, updated_at"
      )
      .eq("workspace_id", workspace.id)
      .limit(50);

    if (error) {
      logger.error("Failed to fetch workspace integrations", { error: error.message });
      return NextResponse.json({ error: "Failed to load integrations" }, { status: 500 });
    }

    return NextResponse.json({
      integrations: data ?? [],
      oauthReady: getOAuthReadinessMap(),
    });
  } catch (err) {
    logger.error("Unexpected error in GET /api/integrations", {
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

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can manage integrations" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations-write:${workspace.id}`,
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
    const parsed = UpsertIntegrationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid integration payload" },
        { status: 400 }
      );
    }

    const catalogItem = INTEGRATION_BY_ID.get(parsed.data.providerId);
    if (!catalogItem || catalogItem.isAiProvider) {
      return NextResponse.json({ error: "Unsupported integration provider" }, { status: 400 });
    }

    if (catalogItem.authMode === "oauth2") {
      return NextResponse.json(
        { error: `${catalogItem.name} requires OAuth 2.0 authentication.` },
        { status: 400 }
      );
    }

    const cfgRes = await sanitizeAndValidateConfig(catalogItem, parsed.data.config);
    if (!cfgRes.ok) {
      return NextResponse.json({ error: cfgRes.error }, { status: 400 });
    }
    const cleanConfig = cfgRes.cleanConfig;

    let plainSecret = parsed.data.secret?.trim() ?? "";
    let generatedSecret: string | undefined;
    if (catalogItem.authMode === "webhook") {
      if (!plainSecret) {
        plainSecret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
        generatedSecret = plainSecret;
      }
    } else if (!plainSecret) {
      return NextResponse.json(
        { error: `${catalogItem.keyLabel || "Credential"} is required` },
        { status: 400 }
      );
    }

    const encryptedSecret = encryptToken(plainSecret);
    const tokenHint = maskSecret(plainSecret);
    const now = new Date().toISOString();

    let status: "connected" | "error" = "connected";
    let displayLabel: string | null = null;
    let externalAccountId: string | null = null;
    let lastVerifiedAt: string | null = null;
    let lastError: string | null = null;

    if (parsed.data.verify !== false && catalogItem.authMode !== "webhook") {
      const check = await verifyIntegrationConnection(
        catalogItem.id,
        plainSecret,
        cleanConfig
      );
      lastVerifiedAt = now;
      if (check.ok) {
        displayLabel = check.displayLabel ?? null;
        externalAccountId = check.externalAccountId ?? null;
      } else {
        status = "error";
        lastError = (check.error || "Verification failed").slice(0, 500);
      }
    }

    const authType = catalogItem.authMode === "webhook" ? "webhook" : "api_key";
    const supabase = await createClient();

    const { data: upserted, error: upsertErr } = await supabase
      .from("workspace_integrations")
      .upsert(
        {
          workspace_id: workspace.id,
          provider_id: catalogItem.id,
          auth_type: authType,
          status,
          display_label: displayLabel,
          external_account_id: externalAccountId,
          scopes: catalogItem.scopes ?? [],
          token_hint: tokenHint,
          config: cleanConfig,
          last_verified_at: lastVerifiedAt,
          last_error: lastError,
          updated_by: membership.user_id,
          updated_at: now,
        },
        { onConflict: "workspace_id,provider_id" }
      )
      .select(
        "id, provider_id, auth_type, status, display_label, external_account_id, scopes, token_hint, config, token_expires_at, last_verified_at, last_error, updated_at"
      )
      .single();

    if (upsertErr || !upserted) {
      logger.error("Failed to upsert workspace integration", {
        error: upsertErr?.message,
        providerId: catalogItem.id,
      });
      return NextResponse.json({ error: "Failed to save integration" }, { status: 500 });
    }

    const { error: secErr } = await supabase
      .from("workspace_integration_secrets")
      .upsert(
        {
          integration_id: upserted.id,
          workspace_id: workspace.id,
          encrypted_access_token: authType === "webhook" ? null : encryptedSecret,
          encrypted_webhook_secret: authType === "webhook" ? encryptedSecret : null,
          updated_at: now,
        },
        { onConflict: "integration_id" }
      );

    if (secErr) {
      logger.error("Failed to save integration secret", {
        error: secErr.message,
        providerId: catalogItem.id,
      });
      await supabase
        .from("workspace_integrations")
        .delete()
        .eq("id", upserted.id)
        .eq("workspace_id", workspace.id);
      return NextResponse.json({ error: "Failed to store integration secret" }, { status: 500 });
    }

    return NextResponse.json({
      integration: upserted,
      ...(generatedSecret ? { generatedSecret } : {}),
    });
  } catch (err) {
    logger.error("Unexpected error in POST /api/integrations", {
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

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can disconnect integrations" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations-write:${workspace.id}`,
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
    const parsed = DeleteIntegrationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
    }

    const supabase = await createClient();

    // Best-effort upstream provider token revocation before deleting local records
    let providerRevoked = false;
    const { data: existing } = await supabase
      .from("workspace_integrations")
      .select("id, auth_type")
      .eq("workspace_id", workspace.id)
      .eq("provider_id", parsed.data.providerId)
      .maybeSingle();

    if (existing?.id && existing.auth_type === "oauth2") {
      const { data: secretRow } = await supabase
        .from("workspace_integration_secrets")
        .select("encrypted_access_token, encrypted_refresh_token")
        .eq("integration_id", existing.id)
        .eq("workspace_id", workspace.id)
        .maybeSingle();

      let accessToken: string | null = null;
      let refreshToken: string | null = null;
      try {
        accessToken = secretRow?.encrypted_access_token
          ? decryptToken(secretRow.encrypted_access_token)
          : null;
      } catch {
        accessToken = null;
      }
      try {
        refreshToken = secretRow?.encrypted_refresh_token
          ? decryptToken(secretRow.encrypted_refresh_token)
          : null;
      } catch {
        refreshToken = null;
      }

      const rev = await revokeProviderToken(
        parsed.data.providerId,
        accessToken,
        refreshToken
      );
      providerRevoked = rev.revoked;
    }

    const { error } = await supabase
      .from("workspace_integrations")
      .delete()
      .eq("workspace_id", workspace.id)
      .eq("provider_id", parsed.data.providerId);

    if (error) {
      logger.error("Failed to disconnect integration", { error: error.message });
      return NextResponse.json({ error: "Failed to disconnect integration" }, { status: 500 });
    }

    return NextResponse.json({ ok: true, providerRevoked });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/integrations", {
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

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can update integration configuration" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations-write:${workspace.id}`,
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
    const parsed = UpdateConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid configuration payload" },
        { status: 400 }
      );
    }

    const catalogItem = INTEGRATION_BY_ID.get(parsed.data.providerId);
    if (!catalogItem || catalogItem.isAiProvider) {
      return NextResponse.json({ error: "Unsupported integration provider" }, { status: 400 });
    }

    const cfgRes = await sanitizeAndValidateConfig(catalogItem, parsed.data.config);
    if (!cfgRes.ok) {
      return NextResponse.json({ error: cfgRes.error }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: updated, error: updateErr } = await supabase
      .from("workspace_integrations")
      .update({
        config: cfgRes.cleanConfig,
        updated_by: membership.user_id,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", workspace.id)
      .eq("provider_id", catalogItem.id)
      .select(
        "id, provider_id, auth_type, status, display_label, external_account_id, scopes, token_hint, config, token_expires_at, last_verified_at, last_error, sync_status, last_synced_at, last_sync_error, synced_item_count, updated_at"
      )
      .maybeSingle();

    if (updateErr) {
      logger.error("Failed to update integration config", {
        error: updateErr.message,
        providerId: catalogItem.id,
      });
      return NextResponse.json({ error: "Failed to save configuration" }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: "Integration is not connected" }, { status: 404 });
    }

    return NextResponse.json({ integration: updated });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/integrations", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
