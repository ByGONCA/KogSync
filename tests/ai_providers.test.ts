import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAllModelCaches,
  discoverProviderModels,
  validateModelForProvider,
} from "@/lib/ai/models";
import { runProviderInference, streamProviderInference } from "@/lib/ai/providers";
import { AiProviderError, type AiProviderId } from "@/lib/ai/types";

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

describe("AI Providers & Model Discovery (Mocked Upstream)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearAllModelCaches();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("distinguishes Vercel AI Gateway vendor/model IDs from direct provider IDs", () => {
    expect(validateModelForProvider("openai", "gpt-4o")).toBeNull();
    expect(validateModelForProvider("openai", "openai/gpt-4o")).toMatch(/gateway/i);
    expect(validateModelForProvider("vercel-ai", "openai/gpt-4o")).toBeNull();
    expect(validateModelForProvider("vercel-ai", "gpt-4o")).toMatch(/vendor\/model/i);
    expect(validateModelForProvider("anthropic", "claude-sonnet-4-20250514")).toBeNull();
  });

  it("constructs provider-specific requests and parses SSE streams for all 5 providers", async () => {
    const cases: Array<{
      providerId: AiProviderId;
      modelId: string;
      expectedUrl: string;
      expectedHeader: [string, string];
      sseChunks: string[];
      expectedText: string;
      expectedTotalTokens: number;
    }> = [
      {
        providerId: "openai",
        modelId: "gpt-6.2-astra",
        expectedUrl: "https://api.openai.com/v1/chat/completions",
        expectedHeader: ["Authorization", "Bearer sk-openai-test"],
        sseChunks: [
          'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"OpenAI"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}\n\n',
          "data: [DONE]\n\n",
        ],
        expectedText: "Hello OpenAI",
        expectedTotalTokens: 15,
      },
      {
        providerId: "anthropic",
        modelId: "claude-opus-5-5",
        expectedUrl: "https://api.anthropic.com/v1/messages",
        expectedHeader: ["x-api-key", "sk-ant-test"],
        sseChunks: [
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello Claude"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":8}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ],
        expectedText: "Hello Claude",
        expectedTotalTokens: 20,
      },
      {
        providerId: "google-gemini",
        modelId: "gemini-4-argon",
        expectedUrl:
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse",
        expectedHeader: ["x-goog-api-key", "AIza-gemini-test"],
        sseChunks: [
          'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}],"usageMetadata":{"promptTokenCount":9,"candidatesTokenCount":4,"totalTokenCount":13}}\n\n',
        ],
        expectedText: "Hello Gemini",
        expectedTotalTokens: 13,
      },
      {
        providerId: "mistral",
        modelId: "mistral-large-latest",
        expectedUrl: "https://api.mistral.ai/v1/chat/completions",
        expectedHeader: ["Authorization", "Bearer mistral-test"],
        sseChunks: [
          'data: {"choices":[{"delta":{"content":"Hello Mistral"}}],"usage":{"prompt_tokens":7,"completion_tokens":3,"total_tokens":10}}\n\n',
          "data: [DONE]\n\n",
        ],
        expectedText: "Hello Mistral",
        expectedTotalTokens: 10,
      },
      {
        providerId: "deepseek",
        modelId: "deepseek-v4-pro",
        expectedUrl: "https://api.deepseek.com/chat/completions",
        expectedHeader: ["Authorization", "Bearer sk-deepseek-test"],
        sseChunks: [
          'data: {"choices":[{"delta":{"content":"Hello DeepSeek"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":8,"completion_tokens":4,"total_tokens":12}}\n\n',
          "data: [DONE]\n\n",
        ],
        expectedText: "Hello DeepSeek",
        expectedTotalTokens: 12,
      },
      {
        providerId: "grok",
        modelId: "grok-4.7",
        expectedUrl: "https://api.x.ai/v1/chat/completions",
        expectedHeader: ["Authorization", "Bearer xai-grok-test"],
        sseChunks: [
          'data: {"choices":[{"delta":{"content":"Hello Grok"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":6,"completion_tokens":3,"total_tokens":9}}\n\n',
          "data: [DONE]\n\n",
        ],
        expectedText: "Hello Grok",
        expectedTotalTokens: 9,
      },
      {
        providerId: "vercel-ai",
        modelId: "anthropic/claude-opus-5.5",
        expectedUrl: "https://ai-gateway.vercel.sh/v1/chat/completions",
        expectedHeader: ["Authorization", "Bearer vck-gateway-test"],
        sseChunks: [
          'data: {"choices":[{"delta":{"content":"Hello Gateway"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":6,"total_tokens":17}}\n\n',
          "data: [DONE]\n\n",
        ],
        expectedText: "Hello Gateway",
        expectedTotalTokens: 17,
      },
    ];

    for (const tc of cases) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toBe(tc.expectedUrl);
        const headers = (init?.headers ?? {}) as Record<string, string>;
        expect(headers[tc.expectedHeader[0]]).toBe(tc.expectedHeader[1]);

        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (tc.providerId === "anthropic") {
          expect(body.system).toBe("System prompt");
          expect(headers["anthropic-version"]).toBe("2023-06-01");
        } else if (tc.providerId === "google-gemini") {
          expect(body.systemInstruction).toEqual({ parts: [{ text: "System prompt" }] });
        } else {
          expect(body.model).toBe(tc.modelId);
          if (tc.providerId === "openai") {
            expect(body.max_completion_tokens).toBe(4096);
            expect(body.max_tokens).toBeUndefined();
          }
        }

        return makeSseResponse(tc.sseChunks);
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const apiKey = tc.expectedHeader[1].replace(/^Bearer\s+/, "");
      const res = await runProviderInference({
        providerId: tc.providerId,
        modelId: tc.modelId,
        apiKey,
        systemPrompt: "System prompt",
        messages: [{ role: "user", content: "Hi" }],
      });

      expect(res.content).toBe(tc.expectedText);
      expect(res.usage?.totalTokens).toBe(tc.expectedTotalTokens);
    }
  });

  it("discovers and prioritizes newest flagship chat models from provider /models endpoints", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.openai.com")) {
        return Response.json({
          data: [
            { id: "gpt-4o" },
            { id: "gpt-6.2-astra" },
            { id: "text-embedding-3-large" },
            { id: "tts-1" },
          ],
        });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return Response.json({
          models: [
            {
              name: "models/gemini-3.8-flash",
              displayName: "Gemini 3.8 Flash",
              supportedGenerationMethods: ["generateContent"],
            },
            {
              name: "models/gemini-4-argon",
              displayName: "Gemini 4 Argon",
              supportedGenerationMethods: ["generateContent"],
            },
            {
              name: "models/lyria-3.5",
              displayName: "Lyria 3.5",
              supportedGenerationMethods: ["generateContent"],
            },
            {
              name: "models/embedding-001",
              supportedGenerationMethods: ["embedContent"],
            },
          ],
        });
      }
      if (url.includes("ai-gateway.vercel.sh")) {
        return Response.json({
          data: [
            { id: "openai/gpt-6.2-astra", type: "language" },
            { id: "openai/gpt-6.2-astra-batch", type: "language" },
            { id: "openai/text-embedding-3-large", type: "embedding" },
          ],
        });
      }
      return Response.json({ data: [] });
    }) as unknown as typeof fetch;

    const openaiModels = await discoverProviderModels("ws-1", "openai", "sk-test");
    expect(openaiModels.source).toBe("live");
    expect(openaiModels.models.map((m) => m.id)).toEqual(["gpt-6.2-astra", "gpt-4o"]);

    const geminiModels = await discoverProviderModels("ws-1", "google-gemini", "AIza-test");
    expect(geminiModels.source).toBe("live");
    expect(geminiModels.models.map((m) => m.id)).toEqual(["gemini-4-argon", "gemini-3.8-flash"]);

    const gatewayModels = await discoverProviderModels("ws-1", "vercel-ai", "vck-test");
    expect(gatewayModels.source).toBe("live");
    expect(gatewayModels.models.map((m) => m.id)).toEqual(["openai/gpt-6.2-astra"]);
  });

  it("normalizes 401, 403, 429 rate-limit/quota, 404 invalid-model, 413 context-length, 503 outage, malformed SSE, and abort", async () => {
    const errorCases: Array<{
      status: number;
      body: string;
      expectedCode: AiProviderError["code"];
    }> = [
      { status: 401, body: '{"error":{"message":"Invalid API key"}}', expectedCode: "invalid_credentials" },
      { status: 402, body: '{"error":{"message":"Insufficient Balance"}}', expectedCode: "quota_exceeded" },
      { status: 403, body: '{"error":{"message":"Forbidden"}}', expectedCode: "forbidden" },
      { status: 429, body: '{"error":{"message":"Rate limit exceeded"}}', expectedCode: "rate_limited" },
      { status: 429, body: '{"error":{"message":"You exceeded your current quota"}}', expectedCode: "quota_exceeded" },
      { status: 404, body: '{"error":{"message":"Model not found"}}', expectedCode: "invalid_model" },
      { status: 413, body: '{"error":{"message":"maximum context length exceeded"}}', expectedCode: "context_length_exceeded" },
      { status: 503, body: '{"error":{"message":"Service unavailable"}}', expectedCode: "provider_unavailable" },
    ];

    for (const ec of errorCases) {
      globalThis.fetch = vi.fn(
        async () => new Response(ec.body, { status: ec.status })
      ) as unknown as typeof fetch;

      await expect(
        runProviderInference({
          providerId: "openai",
          modelId: "gpt-4o",
          apiKey: "sk-secret-key-should-never-leak",
          systemPrompt: "sys",
          messages: [{ role: "user", content: "hi" }],
        })
      ).rejects.toMatchObject({ code: ec.expectedCode });
    }

    // Malformed SSE chunk
    globalThis.fetch = vi.fn(async () =>
      makeSseResponse(["data: {not-valid-json\n\n"])
    ) as unknown as typeof fetch;
    await expect(
      runProviderInference({
        providerId: "mistral",
        modelId: "mistral-large-latest",
        apiKey: "mistral-secret",
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      })
    ).rejects.toMatchObject({ code: "malformed_response" });

    // Network failure
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(
      runProviderInference({
        providerId: "vercel-ai",
        modelId: "openai/gpt-4o",
        apiKey: "vck-secret",
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      })
    ).rejects.toMatchObject({ code: "network_error" });

    // Gemini promptFeedback.blockReason handling
    globalThis.fetch = vi.fn(async () =>
      makeSseResponse(['data: {"promptFeedback":{"blockReason":"SAFETY"}}\n\n'])
    ) as unknown as typeof fetch;
    await expect(
      runProviderInference({
        providerId: "google-gemini",
        modelId: "gemini-3.8-flash",
        apiKey: "AIza-secret",
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      })
    ).rejects.toMatchObject({ code: "forbidden" });

    // Gemini thought: true parts are filtered from visible output
    globalThis.fetch = vi.fn(async () =>
      makeSseResponse([
        'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"Internal reasoning..."},{"text":"Final Answer"}]}}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"thoughtsTokenCount":20,"totalTokenCount":35}}\n\n',
      ])
    ) as unknown as typeof fetch;
    const gemThoughtRes = await runProviderInference({
      providerId: "google-gemini",
      modelId: "gemini-4-argon",
      apiKey: "AIza-secret",
      systemPrompt: "sys",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(gemThoughtRes.content).toBe("Final Answer");
    expect(gemThoughtRes.usage?.reasoningTokens).toBe(20);
    expect(gemThoughtRes.usage?.outputTokens).toBe(5);

    // OpenAI reasoning_tokens are separated from completion_tokens (no double-charge)
    globalThis.fetch = vi.fn(async () =>
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Solved"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":150,"total_tokens":250,"completion_tokens_details":{"reasoning_tokens":50}}}\n\n',
        "data: [DONE]\n\n",
      ])
    ) as unknown as typeof fetch;
    const oaiReasonRes = await runProviderInference({
      providerId: "openai",
      modelId: "o3",
      apiKey: "sk-secret",
      systemPrompt: "sys",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(oaiReasonRes.usage?.outputTokens).toBe(100);
    expect(oaiReasonRes.usage?.reasoningTokens).toBe(50);
    expect(oaiReasonRes.usage?.inputIncludesCache).toBe(true);

    // Caller cancellation
    const controller = new AbortController();
    controller.abort();
    const iter = streamProviderInference(
      {
        providerId: "anthropic",
        modelId: "claude-sonnet-4-20250514",
        apiKey: "sk-ant-secret",
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      },
      controller.signal
    );
    await expect(iter.next()).rejects.toMatchObject({ code: "aborted" });
  });
});
