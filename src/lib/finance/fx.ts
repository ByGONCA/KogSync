import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

const FX_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
let cachedFxAdmin: SupabaseClient<Database> | null = null;
let cachedFxAdminKey = "";

function getFxAdminClient(): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const cacheKey = `${url}:${serviceKey}`;
  if (!cachedFxAdmin || cachedFxAdminKey !== cacheKey) {
    cachedFxAdmin = createSupabaseClient<Database>(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedFxAdminKey = cacheKey;
  }
  return cachedFxAdmin;
}

export type FxMode = "auto" | "manual" | "off";

/**
 * Returns a map of `FROM_CURRENCY -> rate_to_target` such that
 * `amountInFrom * rates[fromCurrency] = amountInTarget`.
 */
export async function getFxRatesToTarget(params: {
  supabase: SupabaseClient<Database>;
  targetCurrency: string;
  fxMode: FxMode;
  manualRates?: Record<string, number>;
}): Promise<Record<string, number>> {
  const target = params.targetCurrency.toUpperCase();
  if (!/^[A-Z]{3}$/.test(target)) {
    return {};
  }
  const result: Record<string, number> = { [target]: 1 };

  if (params.fxMode === "off") {
    return result;
  }

  if (params.manualRates) {
    for (const [cur, rate] of Object.entries(params.manualRates)) {
      if (/^[A-Z]{3}$/.test(cur) && typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
        result[cur] = rate;
      }
    }
  }

  if (params.fxMode === "manual") {
    return result;
  }

  // Check cached rates where quote_currency = target
  const { data: cached } = await params.supabase
    .from("fx_rate_cache")
    .select("base_currency, rate, fetched_at")
    .eq("quote_currency", target)
    .limit(50);

  const now = Date.now();
  let hasFreshCache = false;
  for (const row of cached ?? []) {
    if (typeof row.rate === "number" && row.rate > 0) {
      if (!result[row.base_currency]) {
        result[row.base_currency] = row.rate;
      }
      const age = now - Date.parse(row.fetched_at);
      if (!Number.isNaN(age) && age < FX_CACHE_TTL_MS) {
        hasFreshCache = true;
      }
    }
  }

  if (hasFreshCache) {
    return result;
  }

  // Fetch fresh rates from Frankfurter (ECB reference rates, HTTPS-only)
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const resFrom = await fetch(
      `https://api.frankfurter.app/latest?from=${encodeURIComponent(target)}`,
      { signal: controller.signal, cache: "no-store" }
    ).finally(() => clearTimeout(timeout));

    if (resFrom.ok) {
      const fromData = (await resFrom.json()) as {
        rates?: Record<string, number>;
      };
      const rowsToCache: Array<{
        base_currency: string;
        quote_currency: string;
        rate: number;
        fetched_at: string;
      }> = [];
      const fetchedAt = new Date().toISOString();

      for (const [quote, targetToQuote] of Object.entries(fromData.rates ?? {})) {
        if (/^[A-Z]{3}$/.test(quote) && typeof targetToQuote === "number" && targetToQuote > 0) {
          const quoteToTarget = Number((1 / targetToQuote).toFixed(8));
          if (!(params.manualRates && params.manualRates[quote])) {
            result[quote] = quoteToTarget;
          }
          rowsToCache.push({
            base_currency: quote,
            quote_currency: target,
            rate: quoteToTarget,
            fetched_at: fetchedAt,
          });
        }
      }

      if (rowsToCache.length > 0) {
        const fxAdmin = getFxAdminClient();
        if (fxAdmin) {
          await fxAdmin
            .from("fx_rate_cache")
            .upsert(rowsToCache, { onConflict: "base_currency,quote_currency" });
        }
      }
    }
  } catch {
    // Graceful fallback to cached/manual rates if offline
  }

  return result;
}

export function convertToTargetCurrency(
  amount: number,
  fromCurrency: string,
  targetCurrency: string,
  ratesToTarget: Record<string, number>
): number | null {
  const from = fromCurrency.toUpperCase();
  const target = targetCurrency.toUpperCase();
  if (from === target) return Number(amount.toFixed(2));
  const rate = ratesToTarget[from];
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return Number((amount * rate).toFixed(2));
}
