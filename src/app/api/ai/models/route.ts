import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { decryptToken } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit } from "@/lib/security";
import { INTEGRATION_BY_ID } from "@/lib/integrations/catalog";
import { discoverProviderModels } from "@/lib/ai/models";
import { resolvePlatformApiKey } from "@/lib/ai/credits";
import { getModelPricing } from "@/lib/ai/pricing";
import {
  AI_PROVIDER_IDS,
  AI_PROVIDER_LABELS,
  AiProviderError,
  type AiFundingMode,
  type AiModelInfo,
  type AiProviderId,
} from "@/lib/ai/types";

export interface ProviderModelsSummary {
  providerId: AiProviderId;
  name: string;
  logoSrc: string;
  darkInvert: boolean;
  configured: boolean;
  models: AiModelInfo[];
  source?: "live" | "fallback";
  error?: string;
}

export async function GET(req: Request) {
  try {
    const { workspace, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const url = new URL(req.url);
    const bypassCache = url.searchParams.get("refresh") === "1";
    const rate = await checkDistributedRateLimit(
      `ai-models:${workspace.id}:${bypassCache ? "refresh" : "read"}`,
      bypassCache ? 10 : 30,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const rawMode = url.searchParams.get("fundingMode");
    const fundingMode: AiFundingMode =
      rawMode === "kogsync_credits" ? "kogsync_credits" : "byok";

    const supabase = await createClient();
    const { data: credRows, error: credError } = await supabase
      .from("workspace_ai_credentials")
      .select("provider_id, encrypted_key")
      .eq("workspace_id", workspace.id)
      .limit(10);

    if (credError) {
      logger.error("Failed to fetch AI credentials for model discovery", {
        error: credError.message,
      });
      return NextResponse.json(
        { error: "Failed to load configured AI providers" },
        { status: 500 }
      );
    }

    const byokByProvider = new Map<AiProviderId, string>();
    for (const row of credRows ?? []) {
      if (AI_PROVIDER_IDS.includes(row.provider_id as AiProviderId) && row.encrypted_key) {
        byokByProvider.set(row.provider_id as AiProviderId, row.encrypted_key);
      }
    }

    const platformConfiguredCount = AI_PROVIDER_IDS.filter(
      (id) => resolvePlatformApiKey(id) !== null
    ).length;

    const providers: ProviderModelsSummary[] = await Promise.all(
      AI_PROVIDER_IDS.map(async (providerId) => {
        const catalogItem = INTEGRATION_BY_ID.get(providerId);
        const base: ProviderModelsSummary = {
          providerId,
          name: catalogItem?.name ?? AI_PROVIDER_LABELS[providerId],
          logoSrc: catalogItem?.logoSrc ?? "",
          darkInvert: Boolean(catalogItem?.darkInvert),
          configured: false,
          models: [],
        };

        let plainKey: string | null = null;
        if (fundingMode === "kogsync_credits") {
          plainKey = resolvePlatformApiKey(providerId);
        } else {
          const encryptedKey = byokByProvider.get(providerId);
          if (encryptedKey) {
            try {
              plainKey = decryptToken(encryptedKey);
            } catch {
              base.configured = true;
              base.error = `Stored ${base.name} credential could not be decrypted. Please re-save it in Settings.`;
              return base;
            }
          }
        }

        if (!plainKey) {
          return base;
        }

        base.configured = true;
        const scopeKey =
          fundingMode === "kogsync_credits" ? "platform" : workspace.id;
        try {
          const result = await discoverProviderModels(scopeKey, providerId, plainKey, {
            bypassCache,
          });
          // In kogsync_credits mode, only expose models that have configured pricing
          base.models =
            fundingMode === "kogsync_credits"
              ? result.models.filter((m) => getModelPricing(providerId, m.id) !== null)
              : result.models;
          base.source = result.source;
          if (result.warning) {
            base.error = result.warning;
          }
        } catch (err) {
          if (err instanceof AiProviderError) {
            base.error = err.message;
          } else {
            base.error = `Unable to load models for ${base.name}.`;
          }
        }

        return base;
      })
    );

    return NextResponse.json({
      fundingMode,
      availability: {
        byokConfigured: byokByProvider.size > 0,
        kogsyncCreditsAvailable: platformConfiguredCount > 0,
      },
      providers,
    });
  } catch (err) {
    logger.error("Unexpected error in GET /api/ai/models", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
