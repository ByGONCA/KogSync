import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { encryptToken } from "@/lib/crypto";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit } from "@/lib/security";
import { INTEGRATION_BY_ID, INTEGRATION_CATALOG } from "@/lib/integrations/catalog";
import {
  getIntegrationScopes,
  getOAuthCredentials,
  hashOAuthState,
} from "@/lib/integrations/oauth";
import { verifyIntegrationConnection } from "@/lib/integrations/verify";

function maskToken(raw: string): string {
  if (raw.length <= 8) return "••••";
  return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
}

const ALLOWED_OAUTH_ERROR_CODES = new Set([
  "access_denied",
  "invalid_scope",
  "server_error",
  "temporarily_unavailable",
]);

function mapOAuthProviderError(rawCode: string): string {
  const normalized = rawCode.trim().toLowerCase();
  if (normalized === "access_denied") {
    return "Authorization was cancelled or denied.";
  }
  if (normalized === "invalid_scope") {
    return "Requested permissions were rejected by the provider.";
  }
  if (ALLOWED_OAUTH_ERROR_CODES.has(normalized)) {
    return "The provider could not complete authorization. Please try again.";
  }
  return "Authorization was cancelled or failed.";
}

const ALLOWED_REDIRECT_PATHS = new Set([
  "/settings/integrations",
  "/emails",
  "/inbox",
]);

export async function GET(
  req: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  const appUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  let redirectTarget = "/settings/integrations";
  const redirectWithError = (msg: string) =>
    NextResponse.redirect(
      `${appUrl}${redirectTarget}?oauth_error=${encodeURIComponent(msg)}`
    );

  try {
    const reqUrl = new URL(req.url);
    const providerErr = reqUrl.searchParams.get("error");
    if (providerErr) {
      return redirectWithError(mapOAuthProviderError(providerErr));
    }

    const code = reqUrl.searchParams.get("code")?.trim();
    const rawState = reqUrl.searchParams.get("state")?.trim();
    if (!code || !rawState) {
      return redirectWithError("Missing OAuth authorization code or state.");
    }

    const { workspace, membership } = await getCurrentUserWorkspace();
    if (!workspace || !membership || membership.role !== "owner") {
      return redirectWithError("Workspace owner authentication required.");
    }

    const rate = await checkDistributedRateLimit(
      `oauth-callback:${workspace.id}`,
      30,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return redirectWithError(`Too many requests. Try again in ${rate.retryAfterSeconds}s.`);
    }

    const item = INTEGRATION_BY_ID.get(provider);
    const creds = getOAuthCredentials(provider);
    if (!item || !creds) {
      return redirectWithError("OAuth provider is not configured.");
    }

    const supabase = await createClient();
    const stateHash = hashOAuthState(rawState);

    // Atomically consume single-use OAuth state in one DELETE ... RETURNING query
    const { data: stateRow, error: stateErr } = await supabase
      .from("oauth_states")
      .delete()
      .eq("state_hash", stateHash)
      .eq("workspace_id", workspace.id)
      .eq("user_id", membership.user_id)
      .eq("provider_id", provider)
      .select("state_hash, code_verifier, redirect_after, extra_config, expires_at")
      .maybeSingle();

    if (stateErr || !stateRow) {
      return redirectWithError("Invalid or expired OAuth state.");
    }

    if (stateRow.redirect_after && ALLOWED_REDIRECT_PATHS.has(stateRow.redirect_after)) {
      redirectTarget = stateRow.redirect_after;
    }

    if (new Date(stateRow.expires_at).getTime() < Date.now()) {
      return redirectWithError("OAuth session expired. Please try again.");
    }

    const extraConfig = {
      ...((stateRow.extra_config ?? {}) as Record<string, string>),
    };
    const realmId = reqUrl.searchParams.get("realmId")?.trim();
    if (provider === "quickbooks" && realmId && /^[a-zA-Z0-9_-]{4,64}$/.test(realmId)) {
      extraConfig.realmId = realmId;
    }
    const tokenUrl =
      typeof creds.spec.tokenUrl === "function"
        ? creds.spec.tokenUrl(extraConfig)
        : creds.spec.tokenUrl;

    const formParams = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${appUrl}/api/integrations/oauth/${provider}/callback`,
    });

    if (creds.spec.usePkce) {
      formParams.set("code_verifier", stateRow.code_verifier);
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    };

    if (creds.spec.tokenAuthMethod === "basic") {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
      headers.Authorization = `Basic ${basic}`;
    } else {
      formParams.set("client_id", creds.clientId);
      formParams.set("client_secret", creds.clientSecret);
    }

    const tokenRes = await fetch(tokenUrl, {
      method: "POST",
      headers,
      body: formParams.toString(),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    const tokenJson = (await tokenRes.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    const accessToken =
      typeof tokenJson?.access_token === "string" ? tokenJson.access_token : "";

    if (!tokenRes.ok || !accessToken) {
      const oauthErrCode =
        typeof tokenJson?.error === "string" ? tokenJson.error : undefined;
      const oauthErrDesc =
        typeof tokenJson?.error_description === "string"
          ? tokenJson.error_description.slice(0, 200)
          : undefined;
      logger.warn("OAuth token exchange failed", {
        provider,
        status: tokenRes.status,
        oauthErrCode,
        oauthErrDesc,
      });
      const aadMatch = oauthErrDesc?.match(/AADSTS\d+/);
      const detail = aadMatch?.[0] || oauthErrCode;
      return redirectWithError(
        detail
          ? `Failed to exchange OAuth code for ${item.name} (${detail}).`
          : `Failed to exchange OAuth code for ${item.name}.`
      );
    }

    const refreshToken =
      typeof tokenJson?.refresh_token === "string" ? tokenJson.refresh_token : null;
    const expiresIn =
      typeof tokenJson?.expires_in === "number" && Number.isFinite(tokenJson.expires_in)
        ? tokenJson.expires_in
        : null;
    const tokenExpiresAt =
      expiresIn !== null
        ? new Date(Date.now() + expiresIn * 1000).toISOString()
        : null;

    const grantedScopeStr =
      typeof tokenJson?.scope === "string" ? tokenJson.scope : "";
    const grantedScopes = grantedScopeStr
      ? grantedScopeStr.split(/[\s,]+/).filter(Boolean)
      : getIntegrationScopes(provider);

    const check = await verifyIntegrationConnection(provider, accessToken, extraConfig);
    const now = new Date().toISOString();
    const nextStatus = check.ok
      ? "connected"
      : check.reconnectRequired
        ? "expired"
        : "error";

    const rawBundle = extraConfig.bundleEcosystem;
    const bundleEcosystem =
      (rawBundle === "google_workspace" || rawBundle === "microsoft365") &&
      item.ecosystem === rawBundle
        ? rawBundle
        : null;
    const cleanConfig = { ...extraConfig };
    delete cleanConfig.bundleEcosystem;

    const targetItems = bundleEcosystem
      ? INTEGRATION_CATALOG.filter((c) => c.ecosystem === bundleEcosystem)
      : [item];

    const perTargetChecks = bundleEcosystem
      ? await Promise.all(
          targetItems.map(async (target) => ({
            target,
            check:
              target.id === provider
                ? check
                : await verifyIntegrationConnection(target.id, accessToken, cleanConfig),
          }))
        )
      : [{ target: item, check }];

    const encryptedAccess = encryptToken(accessToken);
    const encryptedRefresh = refreshToken ? encryptToken(refreshToken) : null;
    const hint = maskToken(accessToken);

    const { data: upsertedRows, error: upsertErr } = await supabase
      .from("workspace_integrations")
      .upsert(
        perTargetChecks.map(({ target, check: itemCheck }) => ({
          workspace_id: workspace.id,
          provider_id: target.id,
          auth_type: "oauth2" as const,
          status: itemCheck.ok
            ? ("connected" as const)
            : itemCheck.reconnectRequired
              ? ("expired" as const)
              : ("error" as const),
          display_label: itemCheck.displayLabel ?? target.name,
          external_account_id: itemCheck.externalAccountId ?? null,
          scopes: grantedScopes,
          token_hint: hint,
          config: cleanConfig,
          token_expires_at: tokenExpiresAt,
          last_verified_at: now,
          last_error: itemCheck.ok
            ? null
            : (itemCheck.error || "Verification failed").slice(0, 500),
          sync_status: "idle" as const,
          last_sync_error: null,
          updated_by: membership.user_id,
          updated_at: now,
        })),
        { onConflict: "workspace_id,provider_id" }
      )
      .select("id");

    if (upsertErr || !upsertedRows || upsertedRows.length === 0) {
      logger.error("Failed to save OAuth integration", {
        provider,
        error: upsertErr?.message,
      });
      return redirectWithError("Failed to save OAuth connection.");
    }

    const secretPayloads = upsertedRows.map((row) => ({
      integration_id: row.id,
      workspace_id: workspace.id,
      encrypted_access_token: encryptedAccess,
      encrypted_refresh_token: encryptedRefresh,
      updated_at: now,
    }));

    const { error: secErr } = await supabase
      .from("workspace_integration_secrets")
      .upsert(secretPayloads, { onConflict: "integration_id" });

    if (secErr) {
      logger.error("Failed to store OAuth tokens", {
        provider,
        error: secErr.message,
      });
      await supabase
        .from("workspace_integrations")
        .delete()
        .in(
          "id",
          upsertedRows.map((r) => r.id)
        )
        .eq("workspace_id", workspace.id);
      return redirectWithError("Failed to store encrypted OAuth tokens.");
    }

    if (!check.ok) {
      return redirectWithError(
        check.error || `${item.name} connected, but initial verification failed.`
      );
    }

    return NextResponse.redirect(
      `${appUrl}${redirectTarget}?connected=${encodeURIComponent(bundleEcosystem ?? provider)}`
    );
  } catch (err) {
    logger.error("Unexpected error in OAuth callback", {
      provider,
      error: err instanceof Error ? err.message : String(err),
    });
    return redirectWithError("OAuth callback failed.");
  }
}
