import crypto from "node:crypto";
import { NextResponse } from "next/server";

export const maxDuration = 60;
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { decryptToken } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { buildWorkspaceGroundingContext } from "@/lib/ai/context";
import {
  FALLBACK_MODELS_BY_PROVIDER,
  validateModelForProvider,
} from "@/lib/ai/models";
import { runProviderInference, streamProviderInference } from "@/lib/ai/providers";
import {
  calculateActualUsageCharge,
  estimateReservationMicrocredits,
  getVerifiedModelPricing,
  type VerifiedModelPricing,
} from "@/lib/ai/pricing";
import {
  heartbeatAiReservation,
  recordAiUsageExecution,
  releaseAiReservation,
  reserveAiCredits,
  resolvePlatformApiKey,
  settleAiReservationWithRetry,
} from "@/lib/ai/credits";
import {
  AI_PROVIDER_IDS,
  AI_PROVIDER_LABELS,
  AiProviderError,
  type AiProviderId,
  type AiUsage,
} from "@/lib/ai/types";
import type { Json } from "@/types/database";

const THREAD_COLUMNS =
  "id, workspace_id, created_by, title, agent_id, use_everything, selected_context_ids, created_at, updated_at";
const MESSAGE_COLUMNS =
  "id, thread_id, workspace_id, role, content, scope_label, agent_id, sources, provider_id, model_id, usage, created_at";

const AgentIdSchema = z.enum(["core", "researcher", "summarizer", "architect"]);
const ProviderIdSchema = z.enum(AI_PROVIDER_IDS);
const FundingModeSchema = z.enum(["kogsync_credits", "byok"]);

const SendMessageSchema = z.object({
  threadId: z.string().uuid().nullable().optional(),
  prompt: z.string().trim().min(1).max(4000),
  agentId: AgentIdSchema.default("core"),
  providerId: z.union([ProviderIdSchema, z.literal("auto")]),
  modelId: z.string().trim().min(1).max(160),
  fundingMode: FundingModeSchema.default("byok"),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  stream: z.boolean().default(true),
  useEverything: z.boolean().default(true),
  selectedContextIds: z.array(z.string().max(200)).max(50).default([]),
  scopeLabel: z.string().trim().max(160).default("All"),
  attachedFiles: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        content: z.string().max(12000).optional(),
      })
    )
    .max(10)
    .default([]),
});

function formatSseEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function sanitizeMessageUsage(usage?: AiUsage): Json | null {
  if (!usage) return null;
  return {
    ...(typeof usage.inputTokens === "number" ? { inputTokens: usage.inputTokens } : {}),
    ...(typeof usage.outputTokens === "number" ? { outputTokens: usage.outputTokens } : {}),
    ...(typeof usage.cachedInputTokens === "number"
      ? { cachedInputTokens: usage.cachedInputTokens }
      : {}),
    ...(typeof usage.reasoningTokens === "number"
      ? { reasoningTokens: usage.reasoningTokens }
      : {}),
    ...(typeof usage.totalTokens === "number" ? { totalTokens: usage.totalTokens } : {}),
  } as Json;
}

async function persistTurn(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  workspaceId: string;
  existingThreadId: string | null;
  existingThreadRow: Record<string, unknown> | null;
  input: Omit<z.infer<typeof SendMessageSchema>, "providerId"> & { providerId: AiProviderId };
  assistantContent: string;
  sources: Array<{ label: string; view: string }>;
  usage?: AiUsage;
}) {
  const { supabase, workspaceId, input } = params;
  let threadId = params.existingThreadId;
  let threadRow = params.existingThreadRow;

  if (!threadId) {
    const title =
      input.prompt.length > 56 ? `${input.prompt.slice(0, 56)}…` : input.prompt;
    const { data: created, error: createErr } = await supabase
      .from("ai_threads")
      .insert({
        workspace_id: workspaceId,
        title,
        agent_id: input.agentId,
        use_everything: input.useEverything,
        selected_context_ids: input.selectedContextIds as unknown as Json,
      })
      .select(THREAD_COLUMNS)
      .single();

    if (createErr || !created) {
      throw new Error(createErr?.message || "Failed to create thread");
    }
    threadRow = created;
    threadId = created.id;
  }

  const { data: insertedMessages, error: msgErr } = await supabase
    .from("ai_messages")
    .insert([
      {
        thread_id: threadId,
        workspace_id: workspaceId,
        role: "user",
        content: input.prompt,
        scope_label: input.scopeLabel,
        agent_id: input.agentId,
        sources: [] as unknown as Json,
        provider_id: input.providerId,
        model_id: input.modelId,
        usage: null,
      },
      {
        thread_id: threadId,
        workspace_id: workspaceId,
        role: "assistant",
        content: params.assistantContent,
        scope_label: input.scopeLabel,
        agent_id: input.agentId,
        sources: params.sources as unknown as Json,
        provider_id: input.providerId,
        model_id: input.modelId,
        usage: sanitizeMessageUsage(params.usage),
      },
    ])
    .select(MESSAGE_COLUMNS);

  if (msgErr || !insertedMessages || insertedMessages.length < 2) {
    throw new Error(msgErr?.message || "Failed to save messages");
  }

  const { data: updatedThread, error: threadUpdateErr } = await supabase
    .from("ai_threads")
    .update({
      agent_id: input.agentId,
      use_everything: input.useEverything,
      selected_context_ids: input.selectedContextIds as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq("id", threadId)
    .eq("workspace_id", workspaceId)
    .select(THREAD_COLUMNS)
    .single();

  if (threadUpdateErr) {
    logger.warn("Failed to update ai_threads metadata", {
      threadId,
      error: threadUpdateErr.message,
    });
  }

  const userMessage = insertedMessages.find((m) => m.role === "user") ?? insertedMessages[0];
  const assistantMessage =
    insertedMessages.find((m) => m.role === "assistant") ?? insertedMessages[1];

  return {
    thread: updatedThread ?? threadRow,
    userMessage,
    assistantMessage,
  };
}

export async function GET(req?: Request) {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `ai-threads-read:${workspace.id}:${membership.user_id}`,
      60,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const includeMessages = req
      ? new URL(req.url).searchParams.get("includeMessages") !== "false"
      : true;

    const supabase = await createClient();
    const threadsRes = await supabase
      .from("ai_threads")
      .select(THREAD_COLUMNS)
      .eq("workspace_id", workspace.id)
      .order("updated_at", { ascending: false })
      .limit(40);

    if (threadsRes.error) {
      logger.error("Failed to fetch ai_threads", { error: threadsRes.error.message });
      return NextResponse.json({ error: "Failed to load threads" }, { status: 500 });
    }

    const threadRows = threadsRes.data ?? [];
    const threadIds = threadRows.map((t) => t.id);

    const messagesByThread = new Map<string, Array<Record<string, unknown>>>();
    if (includeMessages && threadIds.length > 0) {
      const messagesRes = await supabase
        .from("ai_messages")
        .select(MESSAGE_COLUMNS)
        .eq("workspace_id", workspace.id)
        .in("thread_id", threadIds)
        .order("created_at", { ascending: false })
        .limit(400);

      if (messagesRes.error) {
        logger.error("Failed to fetch ai_messages", { error: messagesRes.error.message });
        return NextResponse.json({ error: "Failed to load messages" }, { status: 500 });
      }

      for (const msg of (messagesRes.data ?? []).slice().reverse()) {
        const list = messagesByThread.get(msg.thread_id) ?? [];
        list.push(msg);
        messagesByThread.set(msg.thread_id, list);
      }
    }

    const threads = threadRows.map((t) => ({
      ...t,
      messages: messagesByThread.get(t.id) ?? [],
    }));

    return NextResponse.json({ threads });
  } catch (err) {
    logger.error("Unexpected error in GET /api/ai/threads", {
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
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `ai-threads:${workspace.id}:${membership.user_id}`,
      30,
      60 * 1000,
      { failClosedInProd: true }
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many AI requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = SendMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid message payload" },
        { status: 400 }
      );
    }

    const rawInput = parsed.data;
    const includeMessages = req
      ? new URL(req.url).searchParams.get("includeMessages") !== "false"
      : true;

    const supabase = await createClient();

    // Verify existing thread belongs to this workspace before resolving credentials or credits
    let existingThreadRow: Record<string, unknown> | null = null;
    if (rawInput.threadId) {
      const { data: existing } = await supabase
        .from("ai_threads")
        .select(THREAD_COLUMNS)
        .eq("id", rawInput.threadId)
        .eq("workspace_id", workspace.id)
        .maybeSingle();

      if (!existing) {
        return NextResponse.json({ error: "Thread not found" }, { status: 404 });
      }
      existingThreadRow = existing;
    }

    let resolvedProviderId: AiProviderId;
    let resolvedModelId: string;
    let plainApiKey: string;

    if (rawInput.providerId === "auto") {
      if (rawInput.fundingMode === "kogsync_credits") {
        let matched: { providerId: AiProviderId; modelId: string; apiKey: string } | null = null;
        for (const pid of AI_PROVIDER_IDS) {
          const platformKey = resolvePlatformApiKey(pid);
          if (!platformKey) continue;
          const pricedModel = FALLBACK_MODELS_BY_PROVIDER[pid].find(
            (m) => getVerifiedModelPricing(pid, m.id) !== null
          );
          if (pricedModel) {
            matched = { providerId: pid, modelId: pricedModel.id, apiKey: platformKey };
            break;
          }
        }
        if (!matched) {
          return NextResponse.json(
            {
              error: "No AI provider is currently available with KogSync Credits.",
              code: "provider_unavailable_for_credits",
            },
            { status: 422 }
          );
        }
        resolvedProviderId = matched.providerId;
        resolvedModelId = matched.modelId;
        plainApiKey = matched.apiKey;
      } else {
        const { data: credRows, error: credError } = await supabase
          .from("workspace_ai_credentials")
          .select("provider_id, encrypted_key")
          .eq("workspace_id", workspace.id)
          .limit(10);

        if (credError) {
          logger.error("Failed to look up AI credentials for auto routing", {
            error: credError.message,
          });
          return NextResponse.json(
            { error: "Failed to load AI provider configuration" },
            { status: 500 }
          );
        }

        const byokMap = new Map<AiProviderId, string>();
        for (const row of credRows ?? []) {
          if (AI_PROVIDER_IDS.includes(row.provider_id as AiProviderId) && row.encrypted_key) {
            byokMap.set(row.provider_id as AiProviderId, row.encrypted_key);
          }
        }

        let matched: { providerId: AiProviderId; modelId: string; apiKey: string } | null = null;
        for (const pid of AI_PROVIDER_IDS) {
          const encrypted = byokMap.get(pid);
          if (!encrypted) continue;
          try {
            const decrypted = decryptToken(encrypted);
            const defaultModel = FALLBACK_MODELS_BY_PROVIDER[pid][0]?.id;
            if (defaultModel) {
              matched = { providerId: pid, modelId: defaultModel, apiKey: decrypted };
              break;
            }
          } catch {
            // Skip undecryptable credential and try next configured provider
          }
        }

        if (!matched) {
          return NextResponse.json(
            {
              error: "No AI provider is configured for this workspace. Add an API key in Settings.",
              code: "not_configured",
            },
            { status: 422 }
          );
        }
        resolvedProviderId = matched.providerId;
        resolvedModelId = matched.modelId;
        plainApiKey = matched.apiKey;
      }
    } else {
      resolvedProviderId = rawInput.providerId;
      resolvedModelId = rawInput.modelId;

      const modelError = validateModelForProvider(resolvedProviderId, resolvedModelId);
      if (modelError) {
        return NextResponse.json({ error: modelError }, { status: 400 });
      }

      if (rawInput.fundingMode === "kogsync_credits") {
        const platformKey = resolvePlatformApiKey(resolvedProviderId);
        if (!platformKey) {
          return NextResponse.json(
            {
              error: `${AI_PROVIDER_LABELS[resolvedProviderId]} is not currently available with KogSync Credits.`,
              code: "provider_unavailable_for_credits",
            },
            { status: 422 }
          );
        }
        plainApiKey = platformKey;
      } else {
        const { data: credRow, error: credError } = await supabase
          .from("workspace_ai_credentials")
          .select("encrypted_key")
          .eq("workspace_id", workspace.id)
          .eq("provider_id", resolvedProviderId)
          .maybeSingle();

        if (credError) {
          logger.error("Failed to look up AI credential", {
            providerId: resolvedProviderId,
            error: credError.message,
          });
          return NextResponse.json(
            { error: "Failed to load AI provider configuration" },
            { status: 500 }
          );
        }

        if (!credRow?.encrypted_key) {
          return NextResponse.json(
            {
              error: `${AI_PROVIDER_LABELS[resolvedProviderId]} is not configured for this workspace. Add an API key in Settings.`,
              code: "not_configured",
            },
            { status: 422 }
          );
        }

        try {
          plainApiKey = decryptToken(credRow.encrypted_key);
        } catch (decryptErr) {
          logger.error("Failed to decrypt AI credential", {
            providerId: resolvedProviderId,
            error: decryptErr instanceof Error ? decryptErr.message : String(decryptErr),
          });
          return NextResponse.json(
            { error: "Stored AI provider credential could not be decrypted." },
            { status: 500 }
          );
        }
      }
    }

    const input = {
      ...rawInput,
      providerId: resolvedProviderId,
      modelId: resolvedModelId,
    };

    // Prevent duplicate execution if client retries with an existing idempotencyKey
    if (input.idempotencyKey && input.fundingMode === "kogsync_credits") {
      const { data: existingRes } = await supabase
        .from("ai_credit_reservations")
        .select("execution_id, status")
        .eq("workspace_id", workspace.id)
        .eq("idempotency_key", input.idempotencyKey)
        .maybeSingle();

      if (existingRes) {
        return NextResponse.json(
          {
            error: "A request with this idempotency key has already been processed.",
            code: "idempotency_conflict",
            executionId: existingRes.execution_id,
          },
          { status: 409 }
        );
      }
    }

    const grounding = await buildWorkspaceGroundingContext({
      supabase,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      threadId: input.threadId ?? null,
      agentId: input.agentId,
      prompt: input.prompt,
      scopeLabel: input.scopeLabel,
      useEverything: input.useEverything,
      selectedContextIds: input.selectedContextIds,
      attachedFiles: input.attachedFiles,
    });

    const executionId = crypto.randomUUID();
    const idempotencyKey = input.idempotencyKey ?? executionId;
    const startedAt = Date.now();
    const totalInputChars =
      grounding.systemPrompt.length +
      grounding.messages.reduce((sum, m) => sum + m.content.length, 0);

    let reservedMicrocredits = 0n;
    let verifiedPricing: VerifiedModelPricing | null = null;
    if (input.fundingMode === "kogsync_credits") {
      verifiedPricing = getVerifiedModelPricing(input.providerId, input.modelId);
      const estimated = verifiedPricing
        ? estimateReservationMicrocredits({
            providerId: input.providerId,
            modelId: input.modelId,
            inputChars: totalInputChars,
          })
        : null;

      if (!verifiedPricing || estimated === null) {
        return NextResponse.json(
          {
            error: `Pricing is not configured for ${input.modelId} under KogSync Credits.`,
            code: "pricing_unavailable",
          },
          { status: 422 }
        );
      }

      const reserveRes = await reserveAiCredits({
        workspaceId: workspace.id,
        userId: membership.user_id,
        executionId,
        idempotencyKey,
        providerId: input.providerId,
        modelId: input.modelId,
        estimatedMicrocredits: estimated,
        metadata: {
          pricing_version: verifiedPricing.pricingVersion,
          rate_snapshot: verifiedPricing.rateSnapshot,
        },
      });

      if (!reserveRes.ok) {
        if (reserveRes.errorCode === "insufficient_credits") {
          return NextResponse.json(
            {
              error: "Insufficient KogSync credits for this request.",
              code: "insufficient_credits",
              availableMicrocredits: reserveRes.availableMicrocredits,
            },
            { status: 402 }
          );
        }
        if (reserveRes.errorCode === "idempotency_conflict") {
          return NextResponse.json(
            {
              error: "A request with this idempotency key has already been processed.",
              code: "idempotency_conflict",
            },
            { status: 409 }
          );
        }
        return NextResponse.json(
          {
            error: "Unable to reserve KogSync credits right now.",
            code: reserveRes.errorCode ?? "accounting_error",
          },
          { status: 503 }
        );
      }

      reservedMicrocredits = estimated;
    }

    const inferenceReq = {
      providerId: input.providerId as AiProviderId,
      modelId: input.modelId,
      apiKey: plainApiKey,
      systemPrompt: grounding.systemPrompt,
      messages: grounding.messages,
    };

    let accountingFinalized = false;
    const finalizeAccounting = async (outcome: {
      status: "completed" | "failed" | "cancelled" | "timed_out";
      usage?: AiUsage;
      outputChars: number;
      upstreamDispatched?: boolean;
      errorCode?: string;
      threadId?: string | null;
      userMessageId?: string | null;
      assistantMessageId?: string | null;
    }) => {
      if (accountingFinalized) {
        return { finalChargeMicrocredits: 0, estimatedCostUsd: null, settlementPending: false };
      }
      accountingFinalized = true;
      const durationMs = Date.now() - startedAt;
      let finalChargeMicrocredits = 0;
      let estimatedCostUsd: string | null = null;
      let settlementPending = false;
      const executionMetadata: Record<string, unknown> = {};
      let finalErrorCode = outcome.errorCode ?? null;
      const hasOutput = outcome.outputChars > 0;
      const shouldSettle =
        hasOutput ||
        (Boolean(outcome.upstreamDispatched) &&
          (outcome.status === "cancelled" || outcome.status === "timed_out"));

      if (input.fundingMode === "kogsync_credits") {
        if (verifiedPricing) {
          executionMetadata.pricing_version = verifiedPricing.pricingVersion;
          executionMetadata.rate_snapshot = verifiedPricing.rateSnapshot;
        }

        if (shouldSettle) {
          const effectiveUsage: AiUsage = outcome.usage ?? {
            inputTokens: Math.max(1, Math.ceil(totalInputChars / 3)),
            outputTokens: hasOutput ? Math.max(1, Math.ceil(outcome.outputChars / 4)) : 0,
          };
          const actual = calculateActualUsageCharge({
            providerId: input.providerId,
            modelId: input.modelId,
            usage: effectiveUsage,
            pricingSpecOverride: verifiedPricing?.spec ?? null,
          });
          if (actual?.pricingMismatch) {
            executionMetadata.pricing_mismatch = true;
            executionMetadata.resolved_response_model = actual.resolvedResponseModel;
            logger.warn("Provider response model differed from requested pricing model", {
              executionId,
              requestedModel: input.modelId,
              responseModel: actual.resolvedResponseModel,
            });
          }

          const chargeMicro = actual ? actual.microcredits : reservedMicrocredits;
          estimatedCostUsd = actual ? actual.estimatedCostUsd : null;

          const settled = await settleAiReservationWithRetry({
            executionId,
            actualMicrocredits: chargeMicro,
            idempotencyKey,
            metadata: {
              usage_missing: !outcome.usage,
              partial_settlement: outcome.status !== "completed",
              ...(verifiedPricing ? { pricing_version: verifiedPricing.pricingVersion } : {}),
            },
          });
          if (!settled.ok) {
            settlementPending = true;
            executionMetadata.settlement_pending = true;
            executionMetadata.pending_charge_microcredits = chargeMicro.toString();
            executionMetadata.settlement_error = settled.errorCode ?? "accounting_error";
            finalErrorCode = finalErrorCode ?? "settlement_pending";
            logger.error("Credit settlement failed after retries; flagged settlement_pending", {
              executionId,
              errorCode: settled.errorCode,
              pendingChargeMicrocredits: chargeMicro.toString(),
            });
          }
          finalChargeMicrocredits = settled.chargedMicrocredits;
        } else {
          await releaseAiReservation({
            executionId,
            idempotencyKey,
            reason: outcome.errorCode ?? outcome.status,
          });
          finalChargeMicrocredits = 0;
        }
      }

      await recordAiUsageExecution({
        executionId,
        workspaceId: workspace.id,
        userId: membership.user_id,
        threadId: outcome.threadId ?? input.threadId ?? null,
        userMessageId: outcome.userMessageId ?? null,
        assistantMessageId: outcome.assistantMessageId ?? null,
        providerId: input.providerId,
        modelId: input.modelId,
        fundingMode: input.fundingMode,
        status: outcome.status,
        usage: outcome.usage,
        estimatedProviderCostUsd: estimatedCostUsd,
        finalCreditChargeMicrocredits: finalChargeMicrocredits,
        durationMs,
        errorCode: finalErrorCode,
        metadata: executionMetadata,
      });

      return { finalChargeMicrocredits, estimatedCostUsd, settlementPending };
    };

    if (!input.stream) {
      let inferenceResult: { content: string; usage?: AiUsage } | null = null;
      const nonStreamHeartbeat =
        input.fundingMode === "kogsync_credits"
          ? setInterval(() => {
              void heartbeatAiReservation(executionId, 90);
            }, 30_000)
          : null;
      try {
        inferenceResult = await runProviderInference(inferenceReq, req.signal);
      } catch (err) {
        if (err instanceof AiProviderError) {
          await finalizeAccounting({
            status:
              err.code === "aborted"
                ? "cancelled"
                : err.code === "timeout"
                  ? "timed_out"
                  : "failed",
            outputChars: 0,
            errorCode: err.code,
          });
          logger.warn("AI inference failed", {
            providerId: err.providerId,
            code: err.code,
            status: err.status,
          });
          return NextResponse.json(
            { error: err.message, code: err.code },
            { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
          );
        }
        await finalizeAccounting({
          status: "failed",
          outputChars: 0,
          errorCode: "internal_error",
        });
        throw err;
      } finally {
        if (nonStreamHeartbeat) clearInterval(nonStreamHeartbeat);
      }

      try {
        const saved = await persistTurn({
          supabase,
          workspaceId: workspace.id,
          existingThreadId: input.threadId ?? null,
          existingThreadRow,
          input,
          assistantContent: inferenceResult.content,
          sources: grounding.sources,
          usage: inferenceResult.usage,
        });

        const accounting = await finalizeAccounting({
          status: "completed",
          usage: inferenceResult.usage,
          outputChars: inferenceResult.content.length,
          threadId: (saved.thread as { id?: string } | null)?.id ?? input.threadId ?? null,
          userMessageId: saved.userMessage.id,
          assistantMessageId: saved.assistantMessage.id,
        });

        return NextResponse.json(
          {
            executionId,
            fundingMode: input.fundingMode,
            thread: saved.thread,
            userMessage: saved.userMessage,
            assistantMessage: saved.assistantMessage,
            providerId: input.providerId,
            modelId: input.modelId,
            usage: inferenceResult.usage ?? null,
            chargedMicrocredits: accounting.finalChargeMicrocredits,
          },
          { status: 201 }
        );
      } catch (persistErr) {
        await finalizeAccounting({
          status: "completed",
          usage: inferenceResult.usage,
          outputChars: inferenceResult.content.length,
          errorCode: "persistence_failed",
        });
        throw persistErr;
      }
    }

    const streamAbortController = new AbortController();
    const onReqAbort = () => streamAbortController.abort();
    req.signal.addEventListener("abort", onReqAbort, { once: true });
    if (req.signal.aborted) {
      streamAbortController.abort();
    }
    let streamClosed = false;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let collected = "";
        let finalUsage: AiUsage | undefined;
        let upstreamDispatched = false;
        const safeEnqueue = (chunk: Uint8Array) => {
          if (streamClosed) return;
          try {
            controller.enqueue(chunk);
          } catch {
            streamClosed = true;
          }
        };
        const safeClose = () => {
          if (streamClosed) return;
          streamClosed = true;
          try {
            controller.close();
          } catch {
            // Already closed/cancelled
          }
        };

        const heartbeatTimer =
          input.fundingMode === "kogsync_credits"
            ? setInterval(() => {
                void heartbeatAiReservation(executionId, 90);
              }, 30_000)
            : null;

        try {
          safeEnqueue(
            formatSseEvent("meta", {
              executionId,
              fundingMode: input.fundingMode,
              providerId: input.providerId,
              modelId: input.modelId,
              sources: grounding.sources,
            })
          );

          upstreamDispatched = true;
          for await (const evt of streamProviderInference(
            inferenceReq,
            streamAbortController.signal
          )) {
            if (evt.type === "delta") {
              collected += evt.text;
              safeEnqueue(formatSseEvent("delta", { text: evt.text }));
            } else if (evt.type === "done") {
              finalUsage = evt.usage;
            }
          }

          let saved: Awaited<ReturnType<typeof persistTurn>> | null = null;
          try {
            saved = await persistTurn({
              supabase,
              workspaceId: workspace.id,
              existingThreadId: input.threadId ?? null,
              existingThreadRow,
              input,
              assistantContent: collected,
              sources: grounding.sources,
              usage: finalUsage,
            });
          } catch (persistErr) {
            await finalizeAccounting({
              status: "completed",
              usage: finalUsage,
              outputChars: collected.length,
              errorCode: "persistence_failed",
            });
            throw persistErr;
          }

          const accounting = await finalizeAccounting({
            status: "completed",
            usage: finalUsage,
            outputChars: collected.length,
            threadId: (saved.thread as { id?: string } | null)?.id ?? input.threadId ?? null,
            userMessageId: saved.userMessage.id,
            assistantMessageId: saved.assistantMessage.id,
          });

          safeEnqueue(
            formatSseEvent("done", {
              executionId,
              fundingMode: input.fundingMode,
              thread: saved.thread,
              userMessage: saved.userMessage,
              assistantMessage: saved.assistantMessage,
              providerId: input.providerId,
              modelId: input.modelId,
              usage: finalUsage ?? null,
              chargedMicrocredits: accounting.finalChargeMicrocredits,
            })
          );
        } catch (err) {
          if (err instanceof AiProviderError) {
            await finalizeAccounting({
              status:
                err.code === "aborted"
                  ? "cancelled"
                  : err.code === "timeout"
                    ? "timed_out"
                    : "failed",
              usage: finalUsage,
              outputChars: collected.length,
              upstreamDispatched,
              errorCode: err.code,
            });
            if (err.code !== "aborted") {
              logger.warn("Streaming AI inference failed", {
                providerId: err.providerId,
                code: err.code,
                status: err.status,
              });
            }
            safeEnqueue(
              formatSseEvent("error", {
                error: err.message,
                code: err.code,
                status: err.status,
              })
            );
          } else {
            await finalizeAccounting({
              status: "failed",
              usage: finalUsage,
              outputChars: collected.length,
              errorCode: "internal_error",
            });
            logger.error("Unexpected streaming error in POST /api/ai/threads", {
              error: err instanceof Error ? err.message : String(err),
            });
            safeEnqueue(
              formatSseEvent("error", {
                error: "Failed to complete AI response.",
                code: "provider_unavailable",
                status: 500,
              })
            );
          }
        } finally {
          req.signal.removeEventListener("abort", onReqAbort);
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          safeClose();
        }
      },
      cancel() {
        streamClosed = true;
        streamAbortController.abort();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    logger.error("Unexpected error in POST /api/ai/threads", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
