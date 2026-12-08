import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database";
import { computeContentHash } from "@/lib/crypto";
import { humanizeIntegrationError } from "@/lib/integrations/humanize-error";
import { logger } from "@/lib/logger";
import { IntegrationApiError, sanitizeSourceUrl } from "@/lib/integrations/http";
import { getValidIntegrationToken } from "@/lib/integrations/tokens";
import type {
  NormalizedIntegrationItem,
  ProviderSyncContext,
  SyncBatchResult,
} from "@/lib/integrations/types";
import {
  syncMicrosoftTeams,
  syncOneDrive,
  syncOutlookCalendar,
  syncOutlookMail,
  syncSharePoint,
} from "@/lib/integrations/providers/microsoft";
import {
  syncGmail,
  syncGoogleCalendar,
  syncGoogleDocs,
  syncGoogleDrive,
  syncGoogleMeet,
  syncGoogleSheets,
} from "@/lib/integrations/providers/google";
import {
  syncDiscord,
  syncSlack,
  syncZoom,
} from "@/lib/integrations/providers/communication";
import {
  syncFigma,
  syncGitHub,
  syncGitLab,
  syncJira,
  syncLinear,
  syncPostHog,
  syncSentry,
} from "@/lib/integrations/providers/engineering";
import {
  syncAsana,
  syncClickUp,
  syncTrello,
} from "@/lib/integrations/providers/project_management";
import {
  syncPayPal,
  syncSquare,
  syncStripe,
} from "@/lib/integrations/providers/finance";
import {
  syncQuickBooks,
  syncShopify,
  syncXero,
} from "@/lib/integrations/providers/commerce_accounting";

export type ProviderSyncFn = (ctx: ProviderSyncContext) => Promise<SyncBatchResult>;

const SYNC_ADAPTERS: Record<string, ProviderSyncFn> = {
  outlook: syncOutlookMail,
  "outlook-calendar": syncOutlookCalendar,
  "microsoft-teams": syncMicrosoftTeams,
  onedrive: syncOneDrive,
  sharepoint: syncSharePoint,
  gmail: syncGmail,
  "google-calendar": syncGoogleCalendar,
  "google-meet": syncGoogleMeet,
  "google-drive": syncGoogleDrive,
  "google-docs": syncGoogleDocs,
  "google-sheets": syncGoogleSheets,
  slack: syncSlack,
  discord: syncDiscord,
  zoom: syncZoom,
  github: syncGitHub,
  gitlab: syncGitLab,
  linear: syncLinear,
  jira: syncJira,
  figma: syncFigma,
  sentry: syncSentry,
  posthog: syncPostHog,
  asana: syncAsana,
  clickup: syncClickUp,
  trello: syncTrello,
  stripe: syncStripe,
  paypal: syncPayPal,
  square: syncSquare,
  shopify: syncShopify,
  quickbooks: syncQuickBooks,
  xero: syncXero,
};

export function registerSyncAdapter(providerId: string, fn: ProviderSyncFn): void {
  SYNC_ADAPTERS[providerId] = fn;
}

export function isSyncSupportedProvider(providerId: string): boolean {
  return Object.prototype.hasOwnProperty.call(SYNC_ADAPTERS, providerId);
}

export interface SyncOutcome {
  ok: boolean;
  statusCode: number;
  providerId: string;
  syncStatus: "synced" | "error";
  syncedItemCount?: number;
  lastSyncedAt?: string;
  upsertedCount?: number;
  deletedCount?: number;
  warning?: string;
  reconnectRequired?: boolean;
  permissionDenied?: boolean;
  error?: string;
}

function normalizeIsoTimestamp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

export async function syncWorkspaceIntegration(params: {
  supabase: SupabaseClient<Database>;
  workspaceId: string;
  providerId: string;
  userId: string;
}): Promise<SyncOutcome> {
  const { supabase, workspaceId, providerId, userId } = params;
  const adapter = SYNC_ADAPTERS[providerId];
  if (!adapter) {
    return {
      ok: false,
      statusCode: 400,
      providerId,
      syncStatus: "error",
      error: `Sync is not supported for ${providerId}.`,
    };
  }

  const tokenRes = await getValidIntegrationToken({ supabase, workspaceId, providerId });
  if (!tokenRes.ok) {
    return {
      ok: false,
      statusCode: tokenRes.statusCode,
      providerId,
      syncStatus: "error",
      reconnectRequired: tokenRes.reconnectRequired,
      error: tokenRes.error,
    };
  }

  if (tokenRes.lastSyncedAt && tokenRes.syncStatus !== "syncing") {
    const elapsedMs = Date.now() - Date.parse(tokenRes.lastSyncedAt);
    const cooldownMs = 60_000;
    if (Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < cooldownMs) {
      const retryAfter = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      return {
        ok: false,
        statusCode: 429,
        providerId,
        syncStatus: "error",
        error: `Sync cooldown active. Try again in ${retryAfter}s.`,
      };
    }
  }

  let lockAcquired = false;
  if (typeof supabase.rpc === "function") {
    const { data: rpcLocked, error: rpcErr } = await supabase.rpc(
      "acquire_integration_sync_lock",
      {
        p_workspace_id: workspaceId,
        p_provider_id: providerId,
        p_stale_seconds: 90,
      }
    );
    if (!rpcErr && typeof rpcLocked === "boolean") {
      if (!rpcLocked) {
        return {
          ok: false,
          statusCode: 409,
          providerId,
          syncStatus: "error",
          error: "Synchronization is already in progress. Please wait.",
        };
      }
      lockAcquired = true;
    }
  }

  if (!lockAcquired) {
    const { data: currentInt } = await supabase
      .from("workspace_integrations")
      .select("sync_status, updated_at")
      .eq("id", tokenRes.integrationId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();

    if (
      currentInt?.sync_status === "syncing" &&
      currentInt.updated_at &&
      Date.now() - Date.parse(currentInt.updated_at) < 90_000
    ) {
      return {
        ok: false,
        statusCode: 409,
        providerId,
        syncStatus: "error",
        error: "Synchronization is already in progress. Please wait.",
      };
    }

    const startedAt = new Date().toISOString();
    await supabase
      .from("workspace_integrations")
      .update({ sync_status: "syncing", last_sync_error: null, updated_at: startedAt })
      .eq("id", tokenRes.integrationId)
      .eq("workspace_id", workspaceId);
  }

  let activeToken = tokenRes.accessToken;
  let batch: SyncBatchResult;

  try {
    batch = await adapter({
      accessToken: activeToken,
      authType: tokenRes.authType,
      cursor: tokenRes.syncCursor,
      config: tokenRes.config,
    });
  } catch (err) {
    if (
      err instanceof IntegrationApiError &&
      err.reconnectRequired &&
      tokenRes.authType === "oauth2" &&
      tokenRes.hasRefreshToken
    ) {
      const refreshed = await tokenRes.refresh();
      if (!refreshed.ok) {
        await supabase
          .from("workspace_integrations")
          .update({
            sync_status: "error",
            last_sync_error: (refreshed.error || "Token refresh failed").slice(0, 500),
            updated_at: new Date().toISOString(),
          })
          .eq("id", tokenRes.integrationId)
          .eq("workspace_id", workspaceId);
        return {
          ok: false,
          statusCode: refreshed.reconnectRequired ? 401 : 422,
          providerId,
          syncStatus: "error",
          reconnectRequired: refreshed.reconnectRequired,
          error: refreshed.error,
        };
      }
      activeToken = refreshed.accessToken;
      try {
        batch = await adapter({
          accessToken: activeToken,
          authType: tokenRes.authType,
          cursor: tokenRes.syncCursor,
          config: tokenRes.config,
        });
      } catch (retryErr) {
        return await recordSyncFailure({
          supabase,
          integrationId: tokenRes.integrationId,
          workspaceId,
          providerId,
          err: retryErr,
        });
      }
    } else {
      return await recordSyncFailure({
        supabase,
        integrationId: tokenRes.integrationId,
        workspaceId,
        providerId,
        err,
      });
    }
  }

  const now = new Date().toISOString();
  let upsertedCount = 0;

  // Deduplicate batch.items by externalId to avoid PostgreSQL ON CONFLICT 21000 errors
  const dedupedMap = new Map<string, NormalizedIntegrationItem>();
  for (const item of batch.items) {
    const extId = item.externalId.slice(0, 512);
    if (extId) dedupedMap.set(extId, item);
  }
  const dedupedItems = Array.from(dedupedMap.values());

  if (dedupedItems.length > 0) {
    const ownerId = tokenRes.ownerUserId || userId;
    const rows = dedupedItems.map((item) => {
      const occurredAt = normalizeIsoTimestamp(item.occurredAt);
      return {
        workspace_id: workspaceId,
        integration_id: tokenRes.integrationId,
        provider_id: providerId,
        external_id: item.externalId.slice(0, 512),
        resource_type: item.resourceType,
        title: (item.title || "Untitled").slice(0, 512),
        excerpt: item.excerpt.slice(0, 8000),
        source_url: sanitizeSourceUrl(item.sourceUrl)?.slice(0, 2048) ?? null,
        author_or_sender: item.authorOrSender ? item.authorOrSender.slice(0, 320) : null,
        occurred_at: occurredAt,
        content_hash: computeContentHash(
          `${item.title}\n${item.excerpt}\n${occurredAt ?? ""}`
        ),
        metadata: item.metadata as unknown as Json,
        owner_user_id: ownerId,
        visibility: item.visibility,
        updated_at: now,
      };
    });

    // Skip unchanged rows by comparing content_hash against existing records (chunked to avoid 414 URI Too Long)
    const externalIds = rows.map((r) => r.external_id);
    const existingMap = new Map<string, string>();
    for (let i = 0; i < externalIds.length; i += 100) {
      const chunk = externalIds.slice(i, i + 100);
      const { data: existingHashes } = await supabase
        .from("workspace_integration_items")
        .select("external_id, content_hash")
        .eq("integration_id", tokenRes.integrationId)
        .eq("workspace_id", workspaceId)
        .in("external_id", chunk);

      for (const row of existingHashes ?? []) {
        existingMap.set(row.external_id, row.content_hash);
      }
    }
    const changedRows = rows.filter(
      (row) => existingMap.get(row.external_id) !== row.content_hash
    );

    if (changedRows.length > 0) {
      const { error: upsertErr } = await supabase
        .from("workspace_integration_items")
        .upsert(changedRows, { onConflict: "integration_id,external_id" });

      if (upsertErr) {
        logger.error("Failed to persist synced integration items", {
          providerId,
          error: upsertErr.message,
        });
        return await recordSyncFailure({
          supabase,
          integrationId: tokenRes.integrationId,
          workspaceId,
          providerId,
          err: new Error("Failed to store synchronized items."),
        });
      }
    }
    upsertedCount = changedRows.length;
  }

  let deletedCount = 0;
  if (batch.deletedExternalIds.length > 0) {
    const uniqueDeleted = Array.from(new Set(batch.deletedExternalIds));
    for (let i = 0; i < uniqueDeleted.length; i += 100) {
      const chunk = uniqueDeleted.slice(i, i + 100);
      const { error: delErr } = await supabase
        .from("workspace_integration_items")
        .delete()
        .eq("integration_id", tokenRes.integrationId)
        .eq("workspace_id", workspaceId)
        .in("external_id", chunk);
      if (delErr) {
        logger.error("Failed to delete removed integration items", {
          providerId,
          error: delErr.message,
        });
        return await recordSyncFailure({
          supabase,
          integrationId: tokenRes.integrationId,
          workspaceId,
          providerId,
          err: new Error("Failed to remove deleted items."),
        });
      }
      deletedCount += chunk.length;
    }
  }

  const { count } = await supabase
    .from("workspace_integration_items")
    .select("id", { count: "exact", head: true })
    .eq("integration_id", tokenRes.integrationId)
    .eq("workspace_id", workspaceId);

  const syncedItemCount = typeof count === "number" ? count : upsertedCount;

  const { error: finalUpdateErr } = await supabase
    .from("workspace_integrations")
    .update({
      status: "connected",
      last_error: null,
      sync_status: "synced",
      last_synced_at: now,
      sync_cursor: batch.nextCursor,
      last_sync_error: batch.partialWarning ? batch.partialWarning.slice(0, 500) : null,
      synced_item_count: syncedItemCount,
      updated_at: now,
    })
    .eq("id", tokenRes.integrationId)
    .eq("workspace_id", workspaceId);

  if (finalUpdateErr) {
    logger.error("Failed to finalize integration sync state", {
      providerId,
      error: finalUpdateErr.message,
    });
    return await recordSyncFailure({
      supabase,
      integrationId: tokenRes.integrationId,
      workspaceId,
      providerId,
      err: new Error("Failed to save synchronization checkpoint."),
    });
  }

  return {
    ok: true,
    statusCode: 200,
    providerId,
    syncStatus: "synced",
    syncedItemCount,
    lastSyncedAt: now,
    upsertedCount,
    deletedCount,
    warning: batch.partialWarning,
  };
}

async function recordSyncFailure(params: {
  supabase: SupabaseClient<Database>;
  integrationId: string;
  workspaceId: string;
  providerId: string;
  err: unknown;
}): Promise<SyncOutcome> {
  const { supabase, integrationId, workspaceId, providerId, err } = params;
  const now = new Date().toISOString();
  const isApiErr = err instanceof IntegrationApiError;
  const rawMsg = err instanceof Error ? err.message : "Synchronization failed.";
  const msg = humanizeIntegrationError(
    rawMsg,
    providerId,
    isApiErr ? err.status : undefined
  ).slice(0, 500);

  const reconnectRequired = isApiErr ? err.reconnectRequired : false;
  const permissionDenied = isApiErr ? err.permissionDenied : false;

  await supabase
    .from("workspace_integrations")
    .update({
      ...(reconnectRequired ? { status: "expired" } : {}),
      sync_status: "error",
      last_sync_error: msg,
      updated_at: now,
    })
    .eq("id", integrationId)
    .eq("workspace_id", workspaceId);

  return {
    ok: false,
    statusCode: isApiErr ? err.status : 500,
    providerId,
    syncStatus: "error",
    reconnectRequired,
    permissionDenied,
    error: msg,
  };
}
