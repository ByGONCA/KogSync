import type { AiProviderId, AiUsage } from "./types";

/**
 * 1 credit = 1,000,000 micro-credits (exact integer BIGINT accounting).
 */
export const MICROCREDITS_PER_CREDIT = 1_000_000n;

export const PRICING_REGISTRY_VERSION = "2026-11-28.v1";

/**
 * Default internal conversion: 100,000,000 micro-credits (= 100 credits) per $1.00 USD
 * (i.e., 1 credit = $0.01 USD). Configurable via AI_MICROCREDITS_PER_USD.
 */
export const DEFAULT_MICROCREDITS_PER_USD = 100_000_000n;

export function getMicrocreditsPerUsd(): bigint {
  const raw = process.env.AI_MICROCREDITS_PER_USD?.trim();
  if (raw && /^[1-9][0-9]*$/.test(raw)) {
    return BigInt(raw);
  }
  return DEFAULT_MICROCREDITS_PER_USD;
}

/**
 * Model pricing in micro-USD per 1,000,000 tokens (1 USD = 1,000,000 micro-USD).
 * Using integer micro-USD ensures all intermediate conversions use exact BigInt math.
 */
export interface ModelPricingSpec {
  inputMicroUsdPer1M: bigint;
  outputMicroUsdPer1M: bigint;
  cachedInputMicroUsdPer1M?: bigint;
  reasoningMicroUsdPer1M?: bigint;
  deprecated?: boolean;
}

export interface VerifiedModelPricing {
  pricingVersion: string;
  spec: ModelPricingSpec;
  rateSnapshot: {
    inputMicroUsdPer1M: string;
    outputMicroUsdPer1M: string;
    cachedInputMicroUsdPer1M?: string;
    reasoningMicroUsdPer1M?: string;
  };
}

/**
 * Central, configurable internal model pricing registry.
 * Unknown models return `null` (never fabricated).
 */
export const MODEL_PRICING_TABLE: Record<string, ModelPricingSpec> = {
  // OpenAI
  "openai:gpt-6.2-astra": { inputMicroUsdPer1M: 5_000_000n, outputMicroUsdPer1M: 15_000_000n, cachedInputMicroUsdPer1M: 1_250_000n },
  "openai:gpt-6.2-sol": { inputMicroUsdPer1M: 3_000_000n, outputMicroUsdPer1M: 12_000_000n, cachedInputMicroUsdPer1M: 750_000n },
  "openai:gpt-6.1-terra": { inputMicroUsdPer1M: 2_500_000n, outputMicroUsdPer1M: 10_000_000n, cachedInputMicroUsdPer1M: 625_000n },
  "openai:gpt-5.5": { inputMicroUsdPer1M: 2_000_000n, outputMicroUsdPer1M: 8_000_000n, cachedInputMicroUsdPer1M: 500_000n },
  "openai:gpt-4.1": { inputMicroUsdPer1M: 2_000_000n, outputMicroUsdPer1M: 8_000_000n, cachedInputMicroUsdPer1M: 500_000n },
  "openai:gpt-4o": { inputMicroUsdPer1M: 2_500_000n, outputMicroUsdPer1M: 10_000_000n, cachedInputMicroUsdPer1M: 1_250_000n },
  "openai:gpt-4o-mini": { inputMicroUsdPer1M: 150_000n, outputMicroUsdPer1M: 600_000n, cachedInputMicroUsdPer1M: 75_000n },
  "openai:o3": { inputMicroUsdPer1M: 2_000_000n, outputMicroUsdPer1M: 8_000_000n, cachedInputMicroUsdPer1M: 500_000n, reasoningMicroUsdPer1M: 8_000_000n },

  // Anthropic
  "anthropic:claude-opus-5-5": { inputMicroUsdPer1M: 15_000_000n, outputMicroUsdPer1M: 75_000_000n, cachedInputMicroUsdPer1M: 1_500_000n },
  "anthropic:claude-sonnet-5-5": { inputMicroUsdPer1M: 3_000_000n, outputMicroUsdPer1M: 15_000_000n, cachedInputMicroUsdPer1M: 300_000n },
  "anthropic:claude-fable-5-2": { inputMicroUsdPer1M: 10_000_000n, outputMicroUsdPer1M: 50_000_000n, cachedInputMicroUsdPer1M: 1_000_000n },
  "anthropic:claude-haiku-5-5": { inputMicroUsdPer1M: 800_000n, outputMicroUsdPer1M: 4_000_000n, cachedInputMicroUsdPer1M: 80_000n },

  // Google Gemini
  "google-gemini:gemini-4-argon": { inputMicroUsdPer1M: 1_250_000n, outputMicroUsdPer1M: 10_000_000n, cachedInputMicroUsdPer1M: 312_500n, reasoningMicroUsdPer1M: 10_000_000n },
  "google-gemini:gemini-4-carbon": { inputMicroUsdPer1M: 2_500_000n, outputMicroUsdPer1M: 15_000_000n, cachedInputMicroUsdPer1M: 625_000n, reasoningMicroUsdPer1M: 15_000_000n },
  "google-gemini:gemini-4-hydrogen": { inputMicroUsdPer1M: 500_000n, outputMicroUsdPer1M: 3_000_000n, cachedInputMicroUsdPer1M: 125_000n, reasoningMicroUsdPer1M: 3_000_000n },
  "google-gemini:gemini-3.8-flash": { inputMicroUsdPer1M: 150_000n, outputMicroUsdPer1M: 600_000n, cachedInputMicroUsdPer1M: 37_500n },

  // Mistral
  "mistral:mistral-large-latest": { inputMicroUsdPer1M: 2_000_000n, outputMicroUsdPer1M: 6_000_000n },
  "mistral:mistral-medium-latest": { inputMicroUsdPer1M: 400_000n, outputMicroUsdPer1M: 2_000_000n },
  "mistral:mistral-small-latest": { inputMicroUsdPer1M: 100_000n, outputMicroUsdPer1M: 300_000n },
  "mistral:codestral-latest": { inputMicroUsdPer1M: 300_000n, outputMicroUsdPer1M: 900_000n },

  // DeepSeek
  "deepseek:deepseek-v4-pro": { inputMicroUsdPer1M: 1_000_000n, outputMicroUsdPer1M: 4_000_000n, cachedInputMicroUsdPer1M: 250_000n, reasoningMicroUsdPer1M: 4_000_000n },
  "deepseek:deepseek-flash": { inputMicroUsdPer1M: 270_000n, outputMicroUsdPer1M: 1_100_000n, cachedInputMicroUsdPer1M: 70_000n },

  // Grok (xAI)
  "grok:grok-4.7": { inputMicroUsdPer1M: 3_000_000n, outputMicroUsdPer1M: 15_000_000n, cachedInputMicroUsdPer1M: 750_000n, reasoningMicroUsdPer1M: 15_000_000n },
  "grok:grok-4.3-latest": { inputMicroUsdPer1M: 2_000_000n, outputMicroUsdPer1M: 10_000_000n, cachedInputMicroUsdPer1M: 500_000n },

  // Vercel AI Gateway
  "vercel-ai:openai/gpt-6.2-astra": { inputMicroUsdPer1M: 5_000_000n, outputMicroUsdPer1M: 15_000_000n, cachedInputMicroUsdPer1M: 1_250_000n },
  "vercel-ai:anthropic/claude-opus-5.5": { inputMicroUsdPer1M: 15_000_000n, outputMicroUsdPer1M: 75_000_000n, cachedInputMicroUsdPer1M: 1_500_000n },
  "vercel-ai:anthropic/claude-sonnet-5.5": { inputMicroUsdPer1M: 3_000_000n, outputMicroUsdPer1M: 15_000_000n, cachedInputMicroUsdPer1M: 300_000n },
  "vercel-ai:google/gemini-4-argon": { inputMicroUsdPer1M: 1_250_000n, outputMicroUsdPer1M: 10_000_000n, cachedInputMicroUsdPer1M: 312_500n },
  "vercel-ai:deepseek/deepseek-v4-pro": { inputMicroUsdPer1M: 1_000_000n, outputMicroUsdPer1M: 4_000_000n, cachedInputMicroUsdPer1M: 250_000n },
  "vercel-ai:mistral/mistral-large-4": { inputMicroUsdPer1M: 2_000_000n, outputMicroUsdPer1M: 6_000_000n },
};

export function isValidPricingSpec(spec: ModelPricingSpec | null | undefined): spec is ModelPricingSpec {
  if (!spec || spec.deprecated) return false;
  if (spec.inputMicroUsdPer1M <= 0n || spec.outputMicroUsdPer1M <= 0n) return false;
  if (spec.cachedInputMicroUsdPer1M !== undefined && spec.cachedInputMicroUsdPer1M < 0n) return false;
  if (spec.reasoningMicroUsdPer1M !== undefined && spec.reasoningMicroUsdPer1M < 0n) return false;
  return true;
}

export function getModelPricing(providerId: AiProviderId, modelId: string): ModelPricingSpec | null {
  const spec = MODEL_PRICING_TABLE[`${providerId}:${modelId.trim()}`] ?? null;
  return isValidPricingSpec(spec) ? spec : null;
}

export function getVerifiedModelPricing(
  providerId: AiProviderId,
  modelId: string
): VerifiedModelPricing | null {
  const spec = getModelPricing(providerId, modelId);
  if (!spec) return null;
  return {
    pricingVersion: PRICING_REGISTRY_VERSION,
    spec,
    rateSnapshot: {
      inputMicroUsdPer1M: spec.inputMicroUsdPer1M.toString(),
      outputMicroUsdPer1M: spec.outputMicroUsdPer1M.toString(),
      ...(spec.cachedInputMicroUsdPer1M !== undefined
        ? { cachedInputMicroUsdPer1M: spec.cachedInputMicroUsdPer1M.toString() }
        : {}),
      ...(spec.reasoningMicroUsdPer1M !== undefined
        ? { reasoningMicroUsdPer1M: spec.reasoningMicroUsdPer1M.toString() }
        : {}),
    },
  };
}

const ONE_TRILLION = 1_000_000_000_000n;

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (numerator <= 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

function safeNonNegBigInt(val: number | undefined): bigint {
  if (typeof val !== "number" || !Number.isFinite(val)) return 0n;
  return BigInt(Math.max(0, Math.trunc(val)));
}

/**
 * Exact BigInt conversion from token counts + pricing spec to micro-credits and USD.
 * Zero floating-point arithmetic in credit calculations.
 */
export function computeChargeFromTokens(
  spec: ModelPricingSpec,
  usage: {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
    reasoningTokens?: number;
    inputIncludesCache?: boolean;
  },
  microcreditsPerUsd = getMicrocreditsPerUsd()
): { microcredits: bigint; estimatedCostUsd: string } {
  const rawCached = safeNonNegBigInt(usage.cachedInputTokens);
  const rawInput = safeNonNegBigInt(usage.inputTokens);
  const includesCache = usage.inputIncludesCache !== false;

  const cached = includesCache ? (rawCached > rawInput ? rawInput : rawCached) : rawCached;
  const uncachedInput = includesCache ? rawInput - cached : rawInput;
  const output = safeNonNegBigInt(usage.outputTokens);
  const reasoning = safeNonNegBigInt(usage.reasoningTokens);

  const cachedRate = spec.cachedInputMicroUsdPer1M ?? spec.inputMicroUsdPer1M;
  const reasoningRate = spec.reasoningMicroUsdPer1M ?? spec.outputMicroUsdPer1M;

  // pico-USD = tokens * microUsdPer1M (since 1M tokens = 10^6 and 1 USD = 10^6 micro-USD => 10^12 pico-USD)
  const totalPicoUsd =
    uncachedInput * spec.inputMicroUsdPer1M +
    cached * cachedRate +
    output * spec.outputMicroUsdPer1M +
    reasoning * reasoningRate;

  const microcredits = ceilDiv(totalPicoUsd * microcreditsPerUsd, ONE_TRILLION);

  // Format USD to 8 decimal places using BigInt division
  const costScaled1e8 = ceilDiv(totalPicoUsd, 10_000n);
  const whole = costScaled1e8 / 100_000_000n;
  const frac = (costScaled1e8 % 100_000_000n).toString().padStart(8, "0");

  return {
    microcredits,
    estimatedCostUsd: `${whole}.${frac}`,
  };
}

/**
 * Estimates a conservative pre-execution reservation in micro-credits based on
 * character length (~4 chars/token + overhead) and maxOutputTokens.
 * Returns `null` if the model has no configured pricing.
 */
export function estimateReservationMicrocredits(params: {
  providerId: AiProviderId;
  modelId: string;
  inputChars: number;
  maxOutputTokens?: number;
}): bigint | null {
  const spec = getModelPricing(params.providerId, params.modelId);
  if (!spec) return null;

  // Conservative ~2.5 chars/token estimate to prevent under-reserving on dense code or non-English prompts
  const estimatedInputTokens = Math.max(64, Math.ceil(params.inputChars / 2.5) + 128);
  const maxOutput = Math.max(256, params.maxOutputTokens ?? 4096);

  const { microcredits } = computeChargeFromTokens(spec, {
    inputTokens: estimatedInputTokens,
    outputTokens: maxOutput,
  });

  // Ensure at least 1 micro-credit is reserved for any valid priced execution
  return microcredits > 0n ? microcredits : 1n;
}

export function calculateActualUsageCharge(params: {
  providerId: AiProviderId;
  modelId: string;
  usage?: AiUsage;
  pricingSpecOverride?: ModelPricingSpec | null;
}): {
  microcredits: bigint;
  estimatedCostUsd: string;
  pricingMismatch?: boolean;
  resolvedResponseModel?: string;
} | null {
  const spec =
    params.pricingSpecOverride && isValidPricingSpec(params.pricingSpecOverride)
      ? params.pricingSpecOverride
      : getModelPricing(params.providerId, params.modelId);
  if (!spec || !params.usage) return null;

  const hasInput =
    typeof params.usage.inputTokens === "number" && Number.isFinite(params.usage.inputTokens);
  const hasOutput =
    typeof params.usage.outputTokens === "number" && Number.isFinite(params.usage.outputTokens);
  if (!hasInput && !hasOutput) {
    return null;
  }

  let pricingMismatch = false;
  const responseModel = params.usage.responseModel?.trim();
  if (responseModel && responseModel !== params.modelId.trim()) {
    const responseSpec = getModelPricing(params.providerId, responseModel);
    if (
      !responseSpec ||
      responseSpec.inputMicroUsdPer1M !== spec.inputMicroUsdPer1M ||
      responseSpec.outputMicroUsdPer1M !== spec.outputMicroUsdPer1M
    ) {
      pricingMismatch = true;
    }
  }

  const computed = computeChargeFromTokens(spec, {
    inputTokens: hasInput ? params.usage.inputTokens! : 0,
    outputTokens: hasOutput ? params.usage.outputTokens! : 0,
    cachedInputTokens: params.usage.cachedInputTokens,
    reasoningTokens: params.usage.reasoningTokens,
    inputIncludesCache: params.usage.inputIncludesCache,
  });

  return {
    ...computed,
    ...(pricingMismatch ? { pricingMismatch: true, resolvedResponseModel: responseModel } : {}),
  };
}

export function formatMicrocreditsAsCredits(microcredits: number | bigint): string {
  const val =
    typeof microcredits === "bigint"
      ? microcredits
      : Number.isFinite(microcredits)
        ? BigInt(Math.trunc(microcredits))
        : 0n;
  const negative = val < 0n;
  const abs = negative ? -val : val;
  const whole = abs / MICROCREDITS_PER_CREDIT;
  const frac = (abs % MICROCREDITS_PER_CREDIT).toString().padStart(6, "0").slice(0, 2);
  return `${negative ? "-" : ""}${whole.toLocaleString("en-US")}.${frac}`;
}
