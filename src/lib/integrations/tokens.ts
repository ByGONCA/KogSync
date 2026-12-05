import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { decryptToken, encryptToken } from "@/lib/crypto";
import {
  isTokenExpiredOrExpiring,
  refreshOAuthTokenWithLock,
} from "@/lib/integrations/oauth";

function maskToken(raw: string): string {
  if (raw.length <= 8) return "••••";
  return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
}

export type ResolvedIntegrationToken =
  | {
      ok: true;
      integrationId: string;
      authType: string;
      accessToken: string;
      hasRefreshToken: boolean;
      config: Record<string, string>;
      ownerUserId: string | null;
      syncCursor: string | null;
      lastSyncedAt?: string | null;
      syncStatus?: string | null;
      refresh: () => Promise<
        | { ok: true; accessToken: string }
        | { ok: false; reconnectRequired: boolean; error: string }
      >;
    }
  | {
      ok: false;
      statusCode: number;
      reconnectRequired: boolean;
      error: string;
    };

/**
 * Loads, decrypts, and proactively refreshes (with distributed lock) the
 * credential for a workspace integration.
 */
export async function getValidIntegrationToken(params: {
  supabase: SupabaseClient<Database>;
  workspaceId: string;
  providerId: string;
}): Promise<ResolvedIntegrationToken> {
  const { supabase, workspaceId, providerId } = params;

  const { data: integration } = await supabase
    .from("workspace_integrations")
    .select("id, auth_type, config, token_expires_at, updated_by, sync_cursor, last_synced_at, sync_status")
    .eq("workspace_id", workspaceId)
    .eq("provider_id", providerId)
    .maybeSingle();

  if (!integration) {
    return {
      ok: false,
      statusCode: 404,
      reconnectRequired: false,
      error: "Integration is not connected",
    };
  }

  const { data: secretRow } = await supabase
    .from("workspace_integration_secrets")
    .select("encrypted_access_token, encrypted_refresh_token, encrypted_webhook_secret")
    .eq("integration_id", integration.id)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  const encrypted =
    integration.auth_type === "webhook"
      ? secretRow?.encrypted_webhook_secret
      : secretRow?.encrypted_access_token;

  if (!encrypted) {
    return {
      ok: false,
      statusCode: 404,
      reconnectRequired: true,
      error: "Missing stored credential. Please reconnect.",
    };
  }

  let plainToken: string;
  let plainRefresh: string | null = null;
  try {
    plainToken = decryptToken(encrypted);
    plainRefresh = secretRow?.encrypted_refresh_token
      ? decryptToken(secretRow.encrypted_refresh_token)
      : null;
  } catch {
    return {
      ok: false,
      statusCode: 500,
      reconnectRequired: true,
      error: "Stored credential could not be decrypted. Please reconnect.",
    };
  }

  const rawConfig = integration.config;
  const config: Record<string, string> = {};
  if (rawConfig && typeof rawConfig === "object" && !Array.isArray(rawConfig)) {
    for (const [k, v] of Object.entries(rawConfig)) {
      if (typeof v === "string") config[k] = v;
    }
  }

  const performRefresh = async (): Promise<
    | { ok: true; accessToken: string }
    | { ok: false; reconnectRequired: boolean; error: string }
  > => {
    const now = new Date().toISOString();
    if (!plainRefresh) {
      await supabase
        .from("workspace_integrations")
        .update({
          status: "expired",
          last_error: "Access token expired. Please reconnect.",
          updated_at: now,
        })
        .eq("id", integration.id)
        .eq("workspace_id", workspaceId);
      return {
        ok: false,
        reconnectRequired: true,
        error: "Access token expired. Please reconnect.",
      };
    }

    const refreshed = await refreshOAuthTokenWithLock({
      workspaceId,
      providerId,
      refreshToken: plainRefresh,
      extraConfig: config,
      distributedLock: {
        acquire: async (lockOwner) => {
          const { data: locked } = await supabase.rpc(
            "acquire_integration_refresh_lock",
            {
              p_workspace_id: workspaceId,
              p_provider_id: providerId,
              p_lock_owner: lockOwner,
              p_ttl_seconds: 30,
            }
          );
          return Boolean(locked);
        },
        release: async (lockOwner) => {
          await supabase.rpc("release_integration_refresh_lock", {
            p_workspace_id: workspaceId,
            p_provider_id: providerId,
            p_lock_owner: lockOwner,
          });
        },
        readLatestToken: async () => {
          const { data: latestInt } = await supabase
            .from("workspace_integrations")
            .select("token_expires_at")
            .eq("id", integration.id)
            .eq("workspace_id", workspaceId)
            .maybeSingle();
          const { data: latestSec } = await supabase
            .from("workspace_integration_secrets")
            .select("encrypted_access_token, encrypted_refresh_token")
            .eq("integration_id", integration.id)
            .eq("workspace_id", workspaceId)
            .maybeSingle();
          if (!latestSec?.encrypted_access_token) return null;
          try {
            return {
              accessToken: decryptToken(latestSec.encrypted_access_token),
              refreshToken: latestSec.encrypted_refresh_token
                ? decryptToken(latestSec.encrypted_refresh_token)
                : null,
              tokenExpiresAt: latestInt?.token_expires_at ?? null,
            };
          } catch {
            return null;
          }
        },
      },
      onRefreshed: async (outcome) => {
        if (!outcome.accessToken) return;
        const ts = new Date().toISOString();
        const { error: secUpdateErr } = await supabase
          .from("workspace_integration_secrets")
          .update({
            encrypted_access_token: encryptToken(outcome.accessToken),
            encrypted_refresh_token: outcome.refreshToken
              ? encryptToken(outcome.refreshToken)
              : secretRow?.encrypted_refresh_token ?? null,
            updated_at: ts,
          })
          .eq("integration_id", integration.id)
          .eq("workspace_id", workspaceId);
        if (secUpdateErr) {
          throw new Error("Failed to persist refreshed credentials");
        }

        const { error: intUpdateErr } = await supabase
          .from("workspace_integrations")
          .update({
            token_hint: maskToken(outcome.accessToken),
            token_expires_at: outcome.tokenExpiresAt ?? null,
            ...(outcome.scopes ? { scopes: outcome.scopes } : {}),
            updated_at: ts,
          })
          .eq("id", integration.id)
          .eq("workspace_id", workspaceId);
        if (intUpdateErr) {
          throw new Error("Failed to update integration token metadata");
        }
      },
    });

    if (!refreshed.ok || !refreshed.accessToken) {
      if (refreshed.reconnectRequired) {
        await supabase
          .from("workspace_integration_secrets")
          .update({
            encrypted_access_token: null,
            encrypted_refresh_token: null,
            updated_at: now,
          })
          .eq("integration_id", integration.id)
          .eq("workspace_id", workspaceId);
      }
      await supabase
        .from("workspace_integrations")
        .update({
          // Only demote status on permanent auth revocation; preserve "connected" on transient 5xx/timeouts.
          ...(refreshed.reconnectRequired ? { status: "expired" as const } : {}),
          last_error: (refreshed.error || "Token refresh failed").slice(0, 500),
          updated_at: now,
        })
        .eq("id", integration.id)
        .eq("workspace_id", workspaceId);

      return {
        ok: false,
        reconnectRequired: Boolean(refreshed.reconnectRequired),
        error: refreshed.error || "Token refresh failed.",
      };
    }

    plainToken = refreshed.accessToken;
    if (refreshed.refreshToken) {
      plainRefresh = refreshed.refreshToken;
    }
    return { ok: true, accessToken: plainToken };
  };

  if (
    integration.auth_type === "oauth2" &&
    isTokenExpiredOrExpiring(integration.token_expires_at)
  ) {
    const refreshAttempt = await performRefresh();
    if (!refreshAttempt.ok) {
      return {
        ok: false,
        statusCode: refreshAttempt.reconnectRequired ? 401 : 422,
        reconnectRequired: refreshAttempt.reconnectRequired,
        error: refreshAttempt.error,
      };
    }
  }

  return {
    ok: true,
    integrationId: integration.id,
    authType: integration.auth_type,
    accessToken: plainToken,
    hasRefreshToken: Boolean(plainRefresh),
    config,
    ownerUserId: integration.updated_by ?? null,
    syncCursor: integration.sync_cursor ?? null,
    lastSyncedAt: integration.last_synced_at ?? null,
    syncStatus: integration.sync_status ?? null,
    refresh: performRefresh,
  };
}
