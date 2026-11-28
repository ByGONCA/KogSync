import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { Database, Json } from "@/types/database";
import type { AiFundingMode, AiProviderId, AiUsage } from "./types";

let cachedServiceClient: SupabaseClient<Database> | null = null;

function getServiceClient(): SupabaseClient<Database> | null {
  if (cachedServiceClient) return cachedServiceClient;
  const env = getEnv();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey || url.includes("placeholder.supabase.co")) {
    return null;
  }
  cachedServiceClient = createSupabaseClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return cachedServiceClient;
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

function toSafeRpcInt(value: bigint): number {
  if (value > MAX_SAFE_BIGINT || value < MIN_SAFE_BIGINT) {
    throw new RangeError("Microcredit value exceeds safe integer range");
  }
  return Number(value);
}

/**
 * Resolves platform-owned API credentials for `kogsync_credits` mode strictly from
 * server environment variables (`src/lib/env.ts`). Never falls back to workspace BYOK keys.
 */
export function resolvePlatformApiKey(providerId: AiProviderId): string | null {
  const env = getEnv();
  const map: Record<AiProviderId, string | undefined> = {
    openai: env.OPENAI_API_KEY,
    anthropic: env.ANTHROPIC_API_KEY,
    "google-gemini": env.GEMINI_API_KEY,
    mistral: env.MISTRAL_API_KEY,
    deepseek: env.DEEPSEEK_API_KEY,
    grok: env.GROK_API_KEY,
    "vercel-ai": env.AI_GATEWAY_API_KEY,
  };
  const key = map[providerId]?.trim();
  return key && key.length > 0 ? key : null;
}

export interface ReserveCreditsResult {
  ok: boolean;
  errorCode?: string | null;
  reservationId?: string | null;
  availableMicrocredits: number;
  reservedMicrocredits: number;
}

export async function reserveAiCredits(params: {
  workspaceId: string;
  userId: string;
  executionId: string;
  idempotencyKey: string;
  providerId: AiProviderId;
  modelId: string;
  estimatedMicrocredits: bigint;
  leaseSeconds?: number;
  metadata?: Record<string, unknown>;
  client?: SupabaseClient<Database>;
}): Promise<ReserveCreditsResult> {
  const client = params.client ?? getServiceClient();
  if (!client) {
    return {
      ok: false,
      errorCode: "accounting_unavailable",
      availableMicrocredits: 0,
      reservedMicrocredits: 0,
    };
  }

  let estimatedNum: number;
  try {
    estimatedNum = toSafeRpcInt(params.estimatedMicrocredits);
  } catch {
    return {
      ok: false,
      errorCode: "invalid_reservation_amount",
      availableMicrocredits: 0,
      reservedMicrocredits: 0,
    };
  }

  const { data, error } = await client.rpc("reserve_ai_credits", {
    p_workspace_id: params.workspaceId,
    p_user_id: params.userId,
    p_execution_id: params.executionId,
    p_idempotency_key: params.idempotencyKey,
    p_provider_id: params.providerId,
    p_model_id: params.modelId,
    p_estimated_microcredits: estimatedNum,
    p_lease_seconds: params.leaseSeconds ?? 90,
    p_metadata: (params.metadata ?? {}) as Json,
  });

  if (error || !Array.isArray(data) || !data[0]) {
    logger.error("reserve_ai_credits RPC failed", { error: error?.message });
    return {
      ok: false,
      errorCode: "accounting_error",
      availableMicrocredits: 0,
      reservedMicrocredits: 0,
    };
  }

  const row = data[0];
  return {
    ok: Boolean(row.ok),
    errorCode: row.error_code,
    reservationId: row.reservation_id,
    availableMicrocredits: Number(row.available_credits ?? 0),
    reservedMicrocredits: Number(row.reserved_credits ?? 0),
  };
}

export async function heartbeatAiReservation(
  executionId: string,
  leaseSeconds = 90,
  clientOverride?: SupabaseClient<Database>
): Promise<boolean> {
  const client = clientOverride ?? getServiceClient();
  if (!client) return false;
  const { data, error } = await client.rpc("heartbeat_ai_credit_reservation", {
    p_execution_id: executionId,
    p_lease_seconds: leaseSeconds,
  });
  if (error) {
    logger.warn("heartbeat_ai_credit_reservation failed", {
      executionId,
      error: error.message,
    });
    return false;
  }
  return Boolean(data);
}

export async function settleAiReservation(params: {
  executionId: string;
  actualMicrocredits: bigint;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
  client?: SupabaseClient<Database>;
}): Promise<{
  ok: boolean;
  errorCode?: string | null;
  chargedMicrocredits: number;
  releasedMicrocredits: number;
  availableMicrocredits: number;
  reservedMicrocredits: number;
}> {
  const client = params.client ?? getServiceClient();
  if (!client) {
    return {
      ok: false,
      errorCode: "accounting_unavailable",
      chargedMicrocredits: 0,
      releasedMicrocredits: 0,
      availableMicrocredits: 0,
      reservedMicrocredits: 0,
    };
  }

  let actualNum: number;
  try {
    actualNum = toSafeRpcInt(params.actualMicrocredits);
  } catch {
    return {
      ok: false,
      errorCode: "invalid_charge_amount",
      chargedMicrocredits: 0,
      releasedMicrocredits: 0,
      availableMicrocredits: 0,
      reservedMicrocredits: 0,
    };
  }

  const { data, error } = await client.rpc("settle_ai_credit_reservation", {
    p_execution_id: params.executionId,
    p_actual_microcredits: actualNum,
    p_idempotency_key: params.idempotencyKey,
    p_metadata: (params.metadata ?? {}) as Json,
  });

  if (error || !Array.isArray(data) || !data[0]) {
    logger.error("settle_ai_credit_reservation RPC failed", {
      executionId: params.executionId,
      error: error?.message,
    });
    return {
      ok: false,
      errorCode: "accounting_error",
      chargedMicrocredits: 0,
      releasedMicrocredits: 0,
      availableMicrocredits: 0,
      reservedMicrocredits: 0,
    };
  }

  const row = data[0];
  if (!row.ok) {
    logger.warn("settle_ai_credit_reservation returned failure", {
      executionId: params.executionId,
      errorCode: row.error_code,
    });
  }
  return {
    ok: Boolean(row.ok),
    errorCode: row.error_code,
    chargedMicrocredits: Number(row.charged_microcredits ?? 0),
    releasedMicrocredits: Number(row.released_microcredits ?? 0),
    availableMicrocredits: Number(row.available_credits ?? 0),
    reservedMicrocredits: Number(row.reserved_credits ?? 0),
  };
}

export async function settleAiReservationWithRetry(
  params: Parameters<typeof settleAiReservation>[0],
  maxAttempts = 3
): ReturnType<typeof settleAiReservation> {
  const backoffMs = [150, 400];
  let lastResult = await settleAiReservation(params);
  for (let attempt = 1; attempt < maxAttempts; attempt++) {
    if (lastResult.ok || lastResult.errorCode !== "accounting_error") {
      return lastResult;
    }
    const delay = backoffMs[attempt - 1] ?? 400;
    await new Promise((resolve) => setTimeout(resolve, delay));
    lastResult = await settleAiReservation(params);
  }
  return lastResult;
}

export async function releaseAiReservation(params: {
  executionId: string;
  idempotencyKey: string;
  reason: string;
  metadata?: Record<string, unknown>;
  requireExpired?: boolean;
  client?: SupabaseClient<Database>;
}): Promise<{ ok: boolean; releasedMicrocredits: number; availableMicrocredits: number }> {
  const client = params.client ?? getServiceClient();
  if (!client) {
    return { ok: false, releasedMicrocredits: 0, availableMicrocredits: 0 };
  }

  const { data, error } = await client.rpc("release_ai_credit_reservation", {
    p_execution_id: params.executionId,
    p_idempotency_key: params.idempotencyKey,
    p_reason: params.reason,
    p_metadata: (params.metadata ?? {}) as Json,
    p_require_expired: params.requireExpired ?? false,
  });

  if (error || !Array.isArray(data) || !data[0]) {
    logger.error("release_ai_credit_reservation RPC failed", {
      executionId: params.executionId,
      error: error?.message,
    });
    return { ok: false, releasedMicrocredits: 0, availableMicrocredits: 0 };
  }

  if (!data[0].ok) {
    logger.warn("release_ai_credit_reservation returned ok=false", {
      executionId: params.executionId,
      reason: params.reason,
    });
  }

  return {
    ok: Boolean(data[0].ok),
    releasedMicrocredits: Number(data[0].released_microcredits ?? 0),
    availableMicrocredits: Number(data[0].available_credits ?? 0),
  };
}

export async function grantOrAdjustAiCredits(params: {
  workspaceId: string;
  actorUserId: string | null;
  entryType: "grant" | "refund" | "adjustment" | "expiration";
  amountMicrocredits: bigint;
  idempotencyKey: string;
  executionId?: string | null;
  metadata?: Record<string, unknown>;
  client?: SupabaseClient<Database>;
}): Promise<{ ok: boolean; errorCode?: string | null; availableMicrocredits: number }> {
  const client = params.client ?? getServiceClient();
  if (!client) {
    return { ok: false, errorCode: "accounting_unavailable", availableMicrocredits: 0 };
  }

  let amountNum: number;
  try {
    amountNum = toSafeRpcInt(params.amountMicrocredits);
  } catch {
    return { ok: false, errorCode: "invalid_amount", availableMicrocredits: 0 };
  }

  const { data, error } = await client.rpc("grant_or_adjust_ai_credits", {
    p_workspace_id: params.workspaceId,
    p_actor_user_id: params.actorUserId,
    p_entry_type: params.entryType,
    p_amount_microcredits: amountNum,
    p_idempotency_key: params.idempotencyKey,
    p_execution_id: params.executionId ?? null,
    p_metadata: (params.metadata ?? {}) as Json,
  });

  if (error || !Array.isArray(data) || !data[0]) {
    logger.error("grant_or_adjust_ai_credits RPC failed", { error: error?.message });
    return { ok: false, errorCode: "accounting_error", availableMicrocredits: 0 };
  }

  return {
    ok: Boolean(data[0].ok),
    errorCode: data[0].error_code,
    availableMicrocredits: Number(data[0].available_credits ?? 0),
  };
}

export async function reconcileAbandonedReservations(
  limit = 50,
  clientOverride?: SupabaseClient<Database>
): Promise<number> {
  const client = clientOverride ?? getServiceClient();
  if (!client) return 0;
  const { data, error } = await client.rpc("reconcile_abandoned_ai_reservations", {
    p_limit: limit,
  });
  if (error) {
    logger.error("reconcile_abandoned_ai_reservations failed", { error: error.message });
    return 0;
  }
  return Number(data ?? 0);
}

export async function recordAiUsageExecution(params: {
  executionId: string;
  workspaceId: string;
  userId: string;
  threadId?: string | null;
  userMessageId?: string | null;
  assistantMessageId?: string | null;
  providerId: AiProviderId;
  modelId: string;
  fundingMode: AiFundingMode;
  status: "pending" | "streaming" | "completed" | "failed" | "cancelled" | "timed_out";
  usage?: AiUsage;
  estimatedProviderCostUsd?: string | null;
  finalCreditChargeMicrocredits: number;
  durationMs?: number;
  errorCode?: string | null;
  metadata?: Record<string, unknown>;
  client?: SupabaseClient<Database>;
}): Promise<void> {
  const client = params.client ?? getServiceClient();
  if (!client) return;

  const safeCharge = Number.isFinite(params.finalCreditChargeMicrocredits)
    ? Math.max(0, Math.trunc(params.finalCreditChargeMicrocredits))
    : 0;
  const payload = {
    id: params.executionId,
    workspace_id: params.workspaceId,
    user_id: params.userId,
    thread_id: params.threadId ?? null,
    user_message_id: params.userMessageId ?? null,
    assistant_message_id: params.assistantMessageId ?? null,
    provider_id: params.providerId,
    model_id: params.modelId,
    funding_mode: params.fundingMode,
    status: params.status,
    input_tokens: params.usage?.inputTokens ?? null,
    output_tokens: params.usage?.outputTokens ?? null,
    cached_input_tokens: params.usage?.cachedInputTokens ?? null,
    reasoning_tokens: params.usage?.reasoningTokens ?? null,
    total_tokens: params.usage?.totalTokens ?? null,
    provider_usage: (params.usage?.raw ?? null) as Json | null,
    estimated_provider_cost_usd: params.estimatedProviderCostUsd
      ? Number(params.estimatedProviderCostUsd)
      : null,
    final_credit_charge_microcredits: safeCharge,
    duration_ms: params.durationMs ?? null,
    error_code: params.errorCode ?? null,
    metadata: (params.metadata ?? {}) as Json,
    completed_at:
      params.status === "completed" ||
      params.status === "failed" ||
      params.status === "cancelled" ||
      params.status === "timed_out"
        ? new Date().toISOString()
        : null,
  };

  // Prevent out-of-order writes from overwriting an already completed execution
  const { data: existing } = await client
    .from("ai_usage_executions")
    .select("status")
    .eq("id", params.executionId)
    .maybeSingle();

  if (existing?.status === "completed") {
    return;
  }

  const { error } = await client
    .from("ai_usage_executions")
    .upsert(payload, { onConflict: "id" });

  if (error) {
    logger.error("Failed to record ai_usage_executions", {
      executionId: params.executionId,
      error: error.message,
    });
  }
}

export async function getWorkspaceCreditSummary(
  supabase: SupabaseClient<Database>,
  workspaceId: string
) {
  const [balRes, ledgerRes, execRes] = await Promise.all([
    supabase
      .from("workspace_credit_balances")
      .select(
        "available_credits, reserved_credits, lifetime_granted_credits, lifetime_consumed_credits, updated_at"
      )
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    supabase
      .from("ai_credit_ledger")
      .select(
        "id, execution_id, entry_type, available_delta, reserved_delta, balance_after, reserved_after, created_at"
      )
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(25),
    supabase
      .from("ai_usage_executions")
      .select(
        "id, provider_id, model_id, funding_mode, status, input_tokens, output_tokens, cached_input_tokens, reasoning_tokens, total_tokens, estimated_provider_cost_usd, final_credit_charge_microcredits, duration_ms, created_at"
      )
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  if (balRes.error) {
    throw new Error(`Failed to load credit balance: ${balRes.error.message}`);
  }
  if (ledgerRes.error) {
    throw new Error(`Failed to load credit ledger: ${ledgerRes.error.message}`);
  }
  if (execRes.error) {
    throw new Error(`Failed to load usage executions: ${execRes.error.message}`);
  }

  return {
    balance: balRes.data ?? {
      available_credits: 0,
      reserved_credits: 0,
      lifetime_granted_credits: 0,
      lifetime_consumed_credits: 0,
      updated_at: null,
    },
    ledger: ledgerRes.data ?? [],
    executions: execRes.data ?? [],
  };
}
