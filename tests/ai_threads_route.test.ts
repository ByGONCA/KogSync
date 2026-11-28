import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetCurrentUserWorkspace = vi.fn();
const mockCreateClient = vi.fn();
const mockCheckDistributedRateLimit = vi.fn();
const mockVerifySameOrigin = vi.fn();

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

import { encryptToken } from "@/lib/crypto";
import { clearAllModelCaches } from "@/lib/ai/models";
import { GET as MODELS_GET } from "@/app/api/ai/models/route";
import { GET as THREADS_GET, POST as THREADS_POST } from "@/app/api/ai/threads/route";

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

describe("AI Models & Threads Routes", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearAllModelCaches();
    vi.clearAllMocks();
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme Workspace", slug: "acme" },
      membership: { user_id: "user-1", role: "owner" },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("enforces auth, CSRF, rate limiting, and model validation", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: null,
      membership: null,
      error: "Unauthorized",
    });
    const unauthRes = await MODELS_GET(new Request("http://localhost:3000/api/ai/models"));
    expect(unauthRes.status).toBe(401);

    mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfRes = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", { method: "POST" })
    );
    expect(csrfRes.status).toBe(403);

    mockCheckDistributedRateLimit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 12 });
    const rateRes = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(rateRes.status).toBe(429);

    const badModelRes = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Hello",
          providerId: "openai",
          modelId: "openai/gpt-4o",
        }),
      })
    );
    expect(badModelRes.status).toBe(400);
  });

  it("returns 422 when selected provider has no configured key and never falls back to mock replies", async () => {
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "workspace_ai_credentials") {
          return makeChain({ data: null, error: null });
        }
        return makeChain({ data: [], error: null });
      },
    });

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Summarize Q4 metrics",
          providerId: "anthropic",
          modelId: "claude-sonnet-4-20250514",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(422);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code).toBe("not_configured");
    expect(body.error).toMatch(/Anthropic is not configured/i);
  });

  it("enforces workspace isolation when referencing an existing threadId", async () => {
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "ai_threads") {
          return makeChain({ data: null, error: null });
        }
        return makeChain({ data: null, error: null });
      },
    });

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: "11111111-1111-4111-8111-111111111111",
          prompt: "Continue thread",
          providerId: "openai",
          modelId: "gpt-4o",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(404);
  });

  it("executes live inference with decrypted workspace key, preserves grounding, and persists metadata", async () => {
    const plainKey = "sk-proj-supersecret-1234567890";
    const encryptedKey = encryptToken(plainKey);
    const insertedMessagePayloads: unknown[] = [];

    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "workspace_ai_credentials") {
          return makeChain({ data: { encrypted_key: encryptedKey }, error: null });
        }
        if (table === "workspace_memberships") {
          return makeChain({ count: 3, error: null });
        }
        if (table === "dashboard_widgets") {
          return makeChain({ data: [{ title: "Revenue ARR", data_source: "stripe" }], error: null });
        }
        if (table === "workspace_metric_snapshots") {
          return makeChain({
            data: [{ period_label: "Nov 2026", value: 420, secondary_value: 95 }],
            error: null,
          });
        }
        if (table === "knowledge_pages") {
          return makeChain({
            data: [
              {
                id: "22222222-2222-4222-8222-222222222222",
                title: "Architecture ADR",
                excerpt: "Multi-tenant RLS",
                content: "All workspace tables enforce strict RLS.",
              },
            ],
            error: null,
          });
        }
        if (table === "ai_threads") {
          return makeChain({
            data: {
              id: "33333333-3333-4333-8333-333333333333",
              workspace_id: "ws-1",
              title: "What is our ARR?",
              agent_id: "core",
              use_everything: true,
              selected_context_ids: [],
              updated_at: new Date().toISOString(),
            },
            error: null,
          });
        }
        if (table === "ai_messages") {
          const chain = makeChain({
            data: [
              {
                id: "msg-u1",
                role: "user",
                content: "What is our ARR?",
                scope_label: "All",
                agent_id: "core",
                provider_id: "openai",
                model_id: "gpt-4o",
                usage: null,
                sources: [],
              },
              {
                id: "msg-a1",
                role: "assistant",
                content: "Your workspace has Revenue ARR configured.",
                scope_label: "All",
                agent_id: "core",
                provider_id: "openai",
                model_id: "gpt-4o",
                usage: { inputTokens: 40, outputTokens: 12, totalTokens: 52 },
                sources: [{ label: "Pages & Notes", view: "notes" }],
              },
            ],
            error: null,
          });
          chain.insert = vi.fn((payload: unknown) => {
            insertedMessagePayloads.push(payload);
            return chain;
          });
          return chain;
        }
        return makeChain({ data: [], error: null });
      },
    });

    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${plainKey}`);
      const reqBody = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      // Grounded workspace context is included in the system prompt
      expect(reqBody.messages[0].content).toContain("Acme Workspace");
      expect(reqBody.messages[0].content).toContain("Architecture ADR");
      expect(reqBody.messages[0].content).toContain("Revenue ARR");

      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(
            encoder.encode(
              'data: {"choices":[{"delta":{"content":"Your workspace has Revenue ARR configured."}}]}\n\n'
            )
          );
          c.enqueue(
            encoder.encode(
              'data: {"choices":[],"usage":{"prompt_tokens":40,"completion_tokens":12,"total_tokens":52}}\n\n'
            )
          );
          c.enqueue(encoder.encode("data: [DONE]\n\n"));
          c.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as unknown as typeof fetch;

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "What is our ARR?",
          providerId: "openai",
          modelId: "gpt-4o",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      providerId: string;
      modelId: string;
      usage: { totalTokens: number };
      assistantMessage: { content: string };
    };
    expect(json.providerId).toBe("openai");
    expect(json.modelId).toBe("gpt-4o");
    expect(json.usage.totalTokens).toBe(52);
    expect(json.assistantMessage.content).toBe("Your workspace has Revenue ARR configured.");
    expect(JSON.stringify(json)).not.toContain(plainKey);
    expect(insertedMessagePayloads.length).toBe(1);
  });

  it("does not persist fake assistant messages when upstream provider fails", async () => {
    const encryptedKey = encryptToken("sk-proj-test-fail");
    const insertMock = vi.fn();

    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "workspace_ai_credentials") {
          return makeChain({ data: { encrypted_key: encryptedKey }, error: null });
        }
        if (table === "ai_messages") {
          const chain = makeChain({ data: [], error: null });
          chain.insert = insertMock;
          return chain;
        }
        return makeChain({ data: [], error: null, count: 1 });
      },
    });

    globalThis.fetch = vi.fn(
      async () =>
        new Response('{"error":{"message":"Invalid API key"}}', { status: 401 })
    ) as unknown as typeof fetch;

    const res = await THREADS_POST(
      new Request("http://localhost:3000/api/ai/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Test failure",
          providerId: "openai",
          modelId: "gpt-4o",
          stream: false,
        }),
      })
    );

    expect(res.status).toBe(401);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("isolates corrupted BYOK keys in GET /api/ai/models and scopes GET /api/ai/threads messages by threadIds", async () => {
    const validEncrypted = encryptToken("sk-proj-valid-key-1234567890");
    mockCreateClient.mockResolvedValueOnce({
      from: () =>
        makeChain({
          data: [
            { provider_id: "openai", encrypted_key: validEncrypted },
            { provider_id: "anthropic", encrypted_key: "corrupted-ciphertext" },
          ],
          error: null,
        }),
    });

    globalThis.fetch = vi.fn(async () =>
      Response.json({ data: [{ id: "gpt-6.2-astra" }] })
    ) as unknown as typeof fetch;

    const modelsRes = await MODELS_GET(new Request("http://localhost:3000/api/ai/models"));
    expect(modelsRes.status).toBe(200);
    const modelsJson = (await modelsRes.json()) as {
      providers: Array<{ providerId: string; configured: boolean; models: unknown[]; error?: string }>;
    };
    const oai = modelsJson.providers.find((p) => p.providerId === "openai");
    const ant = modelsJson.providers.find((p) => p.providerId === "anthropic");
    expect(oai?.models.length).toBe(1);
    expect(ant?.error).toMatch(/could not be decrypted/i);

    const inMock = vi.fn();
    mockCreateClient.mockResolvedValueOnce({
      from: (table: string) => {
        if (table === "ai_threads") {
          return makeChain({
            data: [{ id: "t-1", title: "Latest Thread", updated_at: new Date().toISOString() }],
            error: null,
          });
        }
        const chain = makeChain({
          data: [{ id: "m-1", thread_id: "t-1", role: "user", content: "Hello" }],
          error: null,
        });
        chain.in = vi.fn((...args: unknown[]) => {
          inMock(...args);
          return chain;
        });
        return chain;
      },
    });

    const threadsRes = await THREADS_GET();
    expect(threadsRes.status).toBe(200);
    expect(inMock).toHaveBeenCalledWith("thread_id", ["t-1"]);

    // kogsync_credits mode filters out unpriced models
    process.env.OPENAI_API_KEY = "sk-platform-test";
    mockCreateClient.mockResolvedValueOnce({
      from: () => makeChain({ data: [], error: null }),
    });
    globalThis.fetch = vi.fn(async () =>
      Response.json({
        data: [{ id: "gpt-6.2-astra" }, { id: "gpt-unpriced-custom" }],
      })
    ) as unknown as typeof fetch;
    const creditsModelsRes = await MODELS_GET(
      new Request("http://localhost:3000/api/ai/models?fundingMode=kogsync_credits&refresh=1")
    );
    expect(creditsModelsRes.status).toBe(200);
    const creditsModelsJson = (await creditsModelsRes.json()) as {
      providers: Array<{ providerId: string; models: Array<{ id: string }> }>;
    };
    const creditsOai = creditsModelsJson.providers.find((p) => p.providerId === "openai");
    expect(creditsOai?.models.map((m) => m.id)).toEqual(["gpt-6.2-astra"]);
  });
});
