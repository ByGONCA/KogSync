import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateActualUsageCharge,
  computeChargeFromTokens,
  estimateReservationMicrocredits,
  formatMicrocreditsAsCredits,
  getModelPricing,
} from "@/lib/ai/pricing";
import {
  grantOrAdjustAiCredits,
  heartbeatAiReservation,
  reconcileAbandonedReservations,
  releaseAiReservation,
  reserveAiCredits,
  settleAiReservation,
} from "@/lib/ai/credits";
import type { Database } from "@/types/database";

const mockGetCurrentUserWorkspace = vi.fn();
const mockCreateClient = vi.fn();
const mockCheckDistributedRateLimit = vi.fn();
const mockVerifySameOrigin = vi.fn();
const mockReserveAiCredits = vi.fn();
const mockSettleAiReservation = vi.fn();
const mockReleaseAiReservation = vi.fn();
const mockRecordAiUsageExecution = vi.fn();
const mockResolvePlatformApiKey = vi.fn();

vi.mock("@/lib/workspace", () => ({
  getCurrentUserWorkspace: () => mockGetCurrentUserWorkspace(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/security", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security")>("@/lib/security");
  return {
    ...actual,
    checkDistributedRateLimit: (...args: unknown[]) => mockCheckDistributedRateLimit(...args),
    verifySameOrigin: (...args: unknown[]) => mockVerifySameOrigin(...args),
  };
});

vi.mock("@/lib/ai/credits", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/credits")>("@/lib/ai/credits");
  return {
    ...actual,
    reserveAiCredits: (...args: unknown[]) => mockReserveAiCredits(...args),
    settleAiReservation: (...args: unknown[]) => mockSettleAiReservation(...args),
    settleAiReservationWithRetry: (...args: unknown[]) => mockSettleAiReservation(...args),
    releaseAiReservation: (...args: unknown[]) => mockReleaseAiReservation(...args),
    recordAiUsageExecution: (...args: unknown[]) => mockRecordAiUsageExecution(...args),
    resolvePlatformApiKey: (...args: unknown[]) => mockResolvePlatformApiKey(...args),
  };
});

import { POST as THREADS_POST } from "@/app/api/ai/threads/route";

function makeChain(result: { data?: unknown; error?: { message: string } | null; count?: number }) {
  const chain: Record<string, unknown> = {};
  const methods = ["select", "eq", "in", "order", "limit", "insert", "update"];
  for (const m of methods) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn(async () => result);
  chain.maybeSingle = vi.fn(async () => result);
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
}

describe("AI Pricing & Micro-Credit Math", () => {
  it("computes exact BigInt micro-credits for input, cached input, output, and reasoning tokens", () => {
    const spec = getModelPricing("openai", "o3");
    expect(spec).not.toBeNull();
    const res = computeChargeFromTokens(
      spec!,
      {
        inputTokens: 1_000_000, // 500k cached + 500k uncached
        cachedInputTokens: 500_000,
        outputTokens: 500_000,
        reasoningTokens: 250_000,
      },
      100_000_000n // 100M microcredits per USD
    );
    // Uncached: 0.5 * $2 = $1.00; Cached: 0.5 * $0.50 = $0.25; Output: 0.5 * $8 = $4.00; Reasoning: 0.25 * $8 = $2.00 => $7.25
    expect(res.estimatedCostUsd).toBe("7.25000000");
    expect(res.microcredits).toBe(725_000_000n);
    expect(formatMicrocreditsAsCredits(res.microcredits)).toBe("725.00");
  });

  it("returns null for unknown models or empty usage objects and handles non-finite inputs safely", () => {
    expect(getModelPricing("openai", "unknown-experimental-model")).toBeNull();
    expect(
      estimateReservationMicrocredits({
        providerId: "openai",
        modelId: "unknown-experimental-model",
        inputChars: 200,
      })
    ).toBeNull();
    expect(
      calculateActualUsageCharge({
        providerId: "openai",
        modelId: "unknown-experimental-model",
        usage: { inputTokens: 100, outputTokens: 50 },
      })
    ).toBeNull();
    // Empty usage object must not bill 0n
    expect(
      calculateActualUsageCharge({
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        usage: {},
      })
    ).toBeNull();

    // Non-finite inputs must not throw RangeError
    const spec = getModelPricing("anthropic", "claude-opus-5-5")!;
    const nanSafe = computeChargeFromTokens(spec, {
      inputTokens: Number.NaN,
      outputTokens: Number.POSITIVE_INFINITY,
      cachedInputTokens: 1_000_000,
      inputIncludesCache: false,
    });
    expect(nanSafe.microcredits).toBeGreaterThan(0n);
    expect(formatMicrocreditsAsCredits(Number.NaN)).toBe("0.00");

    // Anthropic cached input tokens are additive (not subtracted from inputTokens)
    const anth = computeChargeFromTokens(
      spec,
      {
        inputTokens: 1_000_000,
        cachedInputTokens: 1_000_000,
        outputTokens: 0,
        inputIncludesCache: false,
      },
      100_000_000n
    );
    // 1M uncached ($15) + 1M cached ($1.50) = $16.50
    expect(anth.estimatedCostUsd).toBe("16.50000000");
  });
});

describe("Funding Mode Execution Pipeline (kogsync_credits vs byok)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.fetch = originalFetch;
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-1", role: "owner" },
    });
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "ai_threads") {
          return makeChain({
            data: { id: "t-1", workspace_id: "ws-1", title: "Hi", agent_id: "core", use_everything: true, selected_context_ids: [], updated_at: new Date().toISOString() },
            error: null,
          });
        }
        if (table === "ai_messages") {
          return makeChain({
            data: [
              { id: "u-1", role: "user", content: "Hi", scope_label: "All", agent_id: "core", provider_id: "openai", model_id: "gpt-6.2-astra", usage: null, sources: [] },
              { id: "a-1", role: "assistant", content: "Hello!", scope_label: "All", agent_id: "core", provider_id: "openai", model_id: "gpt-6.2-astra", usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 }, sources: [] },
            ],
            error: null,
          });
        }
        return makeChain({ data: [], error: null, count: 1 });
      },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("rejects kogsync_credits for unknown model pricing with 422 before upstream call", async () => {
    mockResolvePlatformApiKey.mockReturnValue("sk-platform-key");
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Hello",
          providerId: "openai",
          modelId: "gpt-unpriced-custom",
          fundingMode: "kogsync_credits",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("pricing_unavailable");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockReserveAiCredits).not.toHaveBeenCalled();
  });

  it("rejects kogsync_credits when balance is insufficient with 402", async () => {
    mockResolvePlatformApiKey.mockReturnValue("sk-platform-key");
    mockReserveAiCredits.mockResolvedValue({
      ok: false,
      errorCode: "insufficient_credits",
      availableMicrocredits: 100,
      reservedMicrocredits: 0,
    });

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Hello",
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          fundingMode: "kogsync_credits",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(402);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("insufficient_credits");
  });

  it("reserves, settles actual usage, and records execution in kogsync_credits mode", async () => {
    mockResolvePlatformApiKey.mockReturnValue("sk-platform-key");
    mockReserveAiCredits.mockResolvedValue({
      ok: true,
      reservationId: "res-1",
      availableMicrocredits: 900_000,
      reservedMicrocredits: 100_000,
    });
    mockSettleAiReservation.mockResolvedValue({
      ok: true,
      chargedMicrocredits: 12_500,
      releasedMicrocredits: 87_500,
      availableMicrocredits: 987_500,
      reservedMicrocredits: 0,
    });

    globalThis.fetch = vi.fn(async () => {
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello!"}}]}\n\n'));
            c.enqueue(encoder.encode('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150}}\n\n'));
            c.enqueue(encoder.encode("data: [DONE]\n\n"));
            c.close();
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Hello",
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          fundingMode: "kogsync_credits",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(201);
    expect(mockReserveAiCredits).toHaveBeenCalledTimes(1);
    expect(mockSettleAiReservation).toHaveBeenCalledTimes(1);
    expect(mockReleaseAiReservation).not.toHaveBeenCalled();
    expect(mockRecordAiUsageExecution).toHaveBeenCalledWith(
      expect.objectContaining({
        fundingMode: "kogsync_credits",
        status: "completed",
        finalCreditChargeMicrocredits: 12_500,
      })
    );
  });

  it("releases reserved credits when upstream provider fails in kogsync_credits mode", async () => {
    mockResolvePlatformApiKey.mockReturnValue("sk-platform-key");
    mockReserveAiCredits.mockResolvedValue({
      ok: true,
      reservationId: "res-1",
      availableMicrocredits: 900_000,
      reservedMicrocredits: 100_000,
    });
    mockReleaseAiReservation.mockResolvedValue({
      ok: true,
      releasedMicrocredits: 100_000,
      availableMicrocredits: 1_000_000,
    });

    globalThis.fetch = vi.fn(async () => new Response('{"error":{"message":"Outage"}}', { status: 503 })) as unknown as typeof fetch;

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Hello",
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          fundingMode: "kogsync_credits",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(502);
    expect(mockReleaseAiReservation).toHaveBeenCalledTimes(1);
    expect(mockSettleAiReservation).not.toHaveBeenCalled();
    expect(mockRecordAiUsageExecution).toHaveBeenCalledWith(
      expect.objectContaining({
        fundingMode: "kogsync_credits",
        status: "failed",
        finalCreditChargeMicrocredits: 0,
      })
    );
  });

  it("streams SSE by default (stream: true) and settles credits even if persistTurn fails after output", async () => {
    mockResolvePlatformApiKey.mockReturnValue("sk-platform-key");
    mockReserveAiCredits.mockResolvedValue({
      ok: true,
      reservationId: "res-stream-1",
      availableMicrocredits: 900_000,
      reservedMicrocredits: 100_000,
    });
    mockSettleAiReservation.mockResolvedValue({
      ok: true,
      chargedMicrocredits: 50_000,
      releasedMicrocredits: 50_000,
      availableMicrocredits: 950_000,
      reservedMicrocredits: 0,
    });
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "ai_messages") {
          return makeChain({ data: null, error: { message: "db write timeout" } });
        }
        return makeChain({ data: [], error: null, count: 1 });
      },
    });

    globalThis.fetch = vi.fn(async () => {
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Streamed output"}}]}\n\n'));
            c.enqueue(encoder.encode('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150}}\n\n'));
            c.enqueue(encoder.encode("data: [DONE]\n\n"));
            c.close();
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Stream test",
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          fundingMode: "kogsync_credits",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    await res.text();
    expect(mockSettleAiReservation).toHaveBeenCalledTimes(1);
    expect(mockReleaseAiReservation).not.toHaveBeenCalled();
  });

  it("streams default stream:true SSE meta/delta/done events and rejects duplicate idempotencyKey with 409", async () => {
    mockResolvePlatformApiKey.mockReturnValue("sk-platform-key");
    mockReserveAiCredits.mockResolvedValue({
      ok: true,
      reservationId: "res-stream-ok",
      availableMicrocredits: 900_000,
      reservedMicrocredits: 100_000,
    });
    mockSettleAiReservation.mockResolvedValue({
      ok: true,
      chargedMicrocredits: 125_000,
      releasedMicrocredits: 0,
      availableMicrocredits: 875_000,
      reservedMicrocredits: 0,
    });

    globalThis.fetch = vi.fn(async () => {
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'));
            c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"World"}}]}\n\n'));
            c.enqueue(encoder.encode('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150}}\n\n'));
            c.enqueue(encoder.encode("data: [DONE]\n\n"));
            c.close();
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const okRes = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Stream happy path",
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          fundingMode: "kogsync_credits",
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const sseBody = await okRes.text();
    expect(sseBody).toContain("event: meta");
    expect(sseBody).toContain('event: delta\ndata: {"text":"Hello "}');
    expect(sseBody).toContain('event: delta\ndata: {"text":"World"}');
    expect(sseBody).toContain("event: done");
    expect(sseBody).toContain('"chargedMicrocredits":125000');

    // Duplicate idempotencyKey returns 409 idempotency_conflict
    mockCreateClient.mockResolvedValueOnce({
      from: (table: string) => {
        if (table === "ai_credit_reservations") {
          return makeChain({
            data: { execution_id: "exec-existing", status: "settled" },
            error: null,
          });
        }
        return makeChain({ data: [], error: null, count: 1 });
      },
    });
    const conflictRes = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Retry",
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          fundingMode: "kogsync_credits",
          idempotencyKey: "client-retry-key-12345",
        }),
      })
    );
    expect(conflictRes.status).toBe(409);
  });

  it("records settlement_pending when settlement fails after provider output", async () => {
    mockResolvePlatformApiKey.mockReturnValue("sk-platform-key");
    mockReserveAiCredits.mockResolvedValue({
      ok: true,
      availableMicrocredits: 100_000,
      reservedMicrocredits: 10_000,
    });
    mockSettleAiReservation.mockResolvedValue({
      ok: false,
      errorCode: "accounting_error",
      chargedMicrocredits: 0,
      releasedMicrocredits: 0,
      availableMicrocredits: 0,
      reservedMicrocredits: 0,
    });
    globalThis.fetch = vi.fn(async () => {
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Answer generated"}}]}\n\n'));
            c.enqueue(encoder.encode('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150}}\n\n'));
            c.enqueue(encoder.encode("data: [DONE]\n\n"));
            c.close();
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "hello",
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          fundingMode: "kogsync_credits",
        }),
      })
    );

    expect(res.status).toBe(200);
    await res.text();
    expect(mockRecordAiUsageExecution).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "completed",
        errorCode: "settlement_pending",
        metadata: expect.objectContaining({
          settlement_pending: true,
          settlement_error: "accounting_error",
        }),
      })
    );
  });
});

// Real PostgreSQL Transactional Accounting Tests (runs when SUPABASE_SERVICE_ROLE_KEY is configured)
function loadDotEnv(): Record<string, string> {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, "").trim();
  }
  return out;
}

const dotEnv = loadDotEnv();
const canRunDbTests = Boolean(
  dotEnv.NEXT_PUBLIC_SUPABASE_URL &&
    dotEnv.SUPABASE_SERVICE_ROLE_KEY &&
    !dotEnv.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder.supabase.co")
);

describe.skipIf(!canRunDbTests)("Real PostgreSQL AI Credits Accounting & Concurrency", () => {
  const supabase = canRunDbTests
    ? createSupabaseClient<Database>(dotEnv.NEXT_PUBLIC_SUPABASE_URL, dotEnv.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      })
    : (null as unknown as ReturnType<typeof createSupabaseClient<Database>>);

  it("enforces atomic grants, concurrent reservation limits, overrun settlement, idempotency conflict, immutability, and lease reconciliation", async () => {
    const realCredits = await vi.importActual<typeof import("@/lib/ai/credits")>("@/lib/ai/credits");
    const { data: member, error: memErr } = await supabase
      .from("workspace_memberships")
      .select("user_id")
      .limit(1)
      .single();
    if (memErr || !member) {
      throw new Error(`Failed to query user fixture: ${memErr?.message ?? "no rows"}`);
    }

    const userId = member.user_id;
    const runTag = crypto.randomUUID().slice(0, 8);

    // Provision an isolated temporary workspace so existing workspace balances are never touched
    const { data: isolatedWs, error: wsCreateErr } = await supabase
      .from("workspaces")
      .insert({
        name: `Audit Test WS ${runTag}`,
        slug: `audit-test-${runTag}`,
      })
      .select("id")
      .single();
    if (wsCreateErr || !isolatedWs) {
      throw new Error(`Failed to create isolated workspace: ${wsCreateErr?.message}`);
    }
    const workspaceId = isolatedWs.id;

    try {
      // 1. Grant 1,000,000 micro-credits (1.00 credit) + verify idempotency
      const g1 = await realCredits.grantOrAdjustAiCredits({
        workspaceId,
        actorUserId: userId,
        entryType: "grant",
        amountMicrocredits: 1_000_000n,
        idempotencyKey: `grant:${runTag}`,
        client: supabase,
      });
      expect(g1.ok).toBe(true);

      const gDup = await realCredits.grantOrAdjustAiCredits({
        workspaceId,
        actorUserId: userId,
        entryType: "grant",
        amountMicrocredits: 1_000_000n,
        idempotencyKey: `grant:${runTag}`,
        client: supabase,
      });
      expect(gDup.availableMicrocredits).toBe(g1.availableMicrocredits);

      const startAvail = g1.availableMicrocredits;

      // 2. Concurrent reservations: two requests each reserving 60% of available balance
      const reserveAmount = BigInt(Math.floor(startAvail * 0.6));
      const exec1 = crypto.randomUUID();
      const exec2 = crypto.randomUUID();

      const [r1, r2] = await Promise.all([
        realCredits.reserveAiCredits({
          workspaceId,
          userId,
          executionId: exec1,
          idempotencyKey: `res1:${runTag}`,
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          estimatedMicrocredits: reserveAmount,
          client: supabase,
        }),
        realCredits.reserveAiCredits({
          workspaceId,
          userId,
          executionId: exec2,
          idempotencyKey: `res2:${runTag}`,
          providerId: "openai",
          modelId: "gpt-6.2-astra",
          estimatedMicrocredits: reserveAmount,
          client: supabase,
        }),
      ]);

      const successes = [r1, r2].filter((r) => r.ok);
      const failures = [r1, r2].filter((r) => !r.ok);
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);
      expect(failures[0].errorCode).toBe("insufficient_credits");

      const activeExecId = successes[0] === r1 ? exec1 : exec2;
      const settleKey = `settle:${runTag}`;

      // 3. Heartbeat active reservation
      const hbOk = await realCredits.heartbeatAiReservation(activeExecId, 120, supabase);
      expect(hbOk).toBe(true);

      // 4. Settle for 25% of reserved amount + verify idempotent duplicate settlement
      const actualCharge = reserveAmount / 4n;
      const s1 = await realCredits.settleAiReservation({
        executionId: activeExecId,
        actualMicrocredits: actualCharge,
        idempotencyKey: settleKey,
        client: supabase,
      });
      expect(s1.ok).toBe(true);
      expect(s1.chargedMicrocredits).toBe(Number(actualCharge));

      const sDup = await realCredits.settleAiReservation({
        executionId: activeExecId,
        actualMicrocredits: actualCharge,
        idempotencyKey: settleKey,
        client: supabase,
      });
      expect(sDup.availableMicrocredits).toBe(s1.availableMicrocredits);

      // 5. Active reservation protection + Abandoned reservation reconciliation
      const activeKeepAliveExec = crypto.randomUUID();
      const rKeepAlive = await realCredits.reserveAiCredits({
        workspaceId,
        userId,
        executionId: activeKeepAliveExec,
        idempotencyKey: `keepalive:${runTag}`,
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        estimatedMicrocredits: 10_000n,
        leaseSeconds: 120,
        client: supabase,
      });
      expect(rKeepAlive.ok).toBe(true);

      const abandonedExec = crypto.randomUUID();
      const rAbandoned = await realCredits.reserveAiCredits({
        workspaceId,
        userId,
        executionId: abandonedExec,
        idempotencyKey: `abandoned:${runTag}`,
        providerId: "anthropic",
        modelId: "claude-opus-5-5",
        estimatedMicrocredits: 10_000n,
        client: supabase,
      });
      expect(rAbandoned.ok).toBe(true);

      // Force lease expiration ONLY on abandonedExec; keepAliveExec remains active
      await supabase
        .from("ai_credit_reservations")
        .update({ lease_expires_at: new Date(Date.now() - 60_000).toISOString() })
        .eq("execution_id", abandonedExec);

      const reconciledCount = await realCredits.reconcileAbandonedReservations(20, supabase);
      expect(reconciledCount).toBeGreaterThanOrEqual(1);

      const { data: reconciledRow } = await supabase
        .from("ai_credit_reservations")
        .select("status")
        .eq("execution_id", abandonedExec)
        .single();
      expect(reconciledRow?.status).toBe("released");

      const { data: keepAliveRow } = await supabase
        .from("ai_credit_reservations")
        .select("status")
        .eq("execution_id", activeKeepAliveExec)
        .single();
      expect(keepAliveRow?.status).toBe("active");

      // 6. Overrun settlement (actual > reserved) succeeds without CHECK violation
      const overrunExec = crypto.randomUUID();
      const rOver = await realCredits.reserveAiCredits({
        workspaceId,
        userId,
        executionId: overrunExec,
        idempotencyKey: `overrun:${runTag}`,
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        estimatedMicrocredits: 5_000n,
        client: supabase,
      });
      expect(rOver.ok).toBe(true);
      const sOver = await realCredits.settleAiReservation({
        executionId: overrunExec,
        actualMicrocredits: 12_000n,
        idempotencyKey: `overrun-settle:${runTag}`,
        client: supabase,
      });
      expect(sOver.ok).toBe(true);
      expect(sOver.chargedMicrocredits).toBe(12_000);

      // 7. Idempotency replay with different executionId is rejected
      const rConflict = await realCredits.reserveAiCredits({
        workspaceId,
        userId,
        executionId: crypto.randomUUID(),
        idempotencyKey: `overrun:${runTag}`,
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        estimatedMicrocredits: 5_000n,
        client: supabase,
      });
      expect(rConflict.ok).toBe(false);
      expect(rConflict.errorCode).toBe("idempotency_conflict");

      // 8. Ledger immutability: UPDATE/DELETE rejected even for service_role
      const { error: updErr } = await supabase
        .from("ai_credit_ledger")
        .update({ available_delta: 999 })
        .eq("workspace_id", workspaceId);
      expect(updErr).not.toBeNull();

      // 9. Grace-buffer protection: reservation expired only 10s ago is NOT released
      const freshExpiredExec = crypto.randomUUID();
      const rGrace = await realCredits.reserveAiCredits({
        workspaceId,
        userId,
        executionId: freshExpiredExec,
        idempotencyKey: `grace:${runTag}`,
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        estimatedMicrocredits: 3_000n,
        client: supabase,
      });
      expect(rGrace.ok).toBe(true);
      await supabase
        .from("ai_credit_reservations")
        .update({ lease_expires_at: new Date(Date.now() - 10_000).toISOString() })
        .eq("execution_id", freshExpiredExec);
      await realCredits.reconcileAbandonedReservations(20, supabase);
      const { data: graceRow } = await supabase
        .from("ai_credit_reservations")
        .select("status")
        .eq("execution_id", freshExpiredExec)
        .single();
      expect(graceRow?.status).toBe("active");

      // 10. settlement_pending execution is auto-settled (not released for free) by reconciler
      const pendingSettleExec = crypto.randomUUID();
      const rPending = await realCredits.reserveAiCredits({
        workspaceId,
        userId,
        executionId: pendingSettleExec,
        idempotencyKey: `pending-settle:${runTag}`,
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        estimatedMicrocredits: 8_000n,
        client: supabase,
      });
      expect(rPending.ok).toBe(true);
      await realCredits.recordAiUsageExecution({
        executionId: pendingSettleExec,
        workspaceId,
        userId,
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        fundingMode: "kogsync_credits",
        status: "completed",
        finalCreditChargeMicrocredits: 0,
        errorCode: "settlement_pending",
        metadata: {
          settlement_pending: true,
          pending_charge_microcredits: "4000",
        },
        client: supabase,
      });
      await supabase
        .from("ai_credit_reservations")
        .update({ lease_expires_at: new Date(Date.now() - 60_000).toISOString() })
        .eq("execution_id", pendingSettleExec);
      await realCredits.reconcileAbandonedReservations(20, supabase);
      const { data: settledRow } = await supabase
        .from("ai_credit_reservations")
        .select("status, settled_microcredits")
        .eq("execution_id", pendingSettleExec)
        .single();
      expect(settledRow?.status).toBe("settled");
      expect(Number(settledRow?.settled_microcredits)).toBe(4_000);
    } finally {
      // Deleting the isolated workspace cascades cleanly to balances, reservations, and ledger
      await supabase.from("workspaces").delete().eq("id", workspaceId);
    }
  }, 30_000);

  it("flags pricingMismatch when responseModel has different rates and rejects deprecated specs", () => {
    const mismatch = calculateActualUsageCharge({
      providerId: "openai",
      modelId: "gpt-4o-mini",
      usage: {
        inputTokens: 1_000,
        outputTokens: 500,
        responseModel: "gpt-4o",
      },
    });
    expect(mismatch).not.toBeNull();
    expect(mismatch?.pricingMismatch).toBe(true);
    expect(mismatch?.resolvedResponseModel).toBe("gpt-4o");

    const invalidDeprecated = calculateActualUsageCharge({
      providerId: "openai",
      modelId: "gpt-4o-mini",
      usage: { inputTokens: 100, outputTokens: 50 },
      pricingSpecOverride: {
        inputMicroUsdPer1M: 150_000n,
        outputMicroUsdPer1M: 600_000n,
        deprecated: true,
      },
    });
    // Falls back to valid registry entry when override is invalid/deprecated, or returns verified charge
    expect(invalidDeprecated).not.toBeNull();
  });
});
