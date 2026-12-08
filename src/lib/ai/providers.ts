import { iterateSseEvents } from "./sse";
import {
  AI_PROVIDER_LABELS,
  AiProviderError,
  type AiChatMessage,
  type AiInferenceRequest,
  type AiProviderId,
  type AiStreamEvent,
  type AiUsage,
} from "./types";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_TOKENS = 4096;

interface ProviderHttpSpec {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/**
 * Anthropic requires alternating user/assistant messages starting with `user`.
 * Consecutive messages of the same role are merged cleanly.
 */
function normalizeAnthropicMessages(
  messages: AiChatMessage[]
): Array<{ role: "user" | "assistant"; content: string }> {
  const normalized: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const msg of messages) {
    if (!msg.content.trim()) continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === msg.role) {
      prev.content = `${prev.content}\n\n${msg.content}`;
    } else {
      normalized.push({ role: msg.role, content: msg.content });
    }
  }
  while (normalized.length > 0 && normalized[0].role !== "user") {
    normalized.shift();
  }
  return normalized;
}

function buildProviderHttpSpec(req: AiInferenceRequest): ProviderHttpSpec {
  const maxTokens = req.maxTokens ?? DEFAULT_MAX_TOKENS;

  switch (req.providerId) {
    case "openai": {
      const usesCompletionTokens = /^(o1|o3|o4|gpt-5|gpt-6)/i.test(req.modelId);
      const isOSeriesReasoning = /^(o1|o3|o4)/i.test(req.modelId);
      return {
        url: "https://api.openai.com/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${req.apiKey}`,
        },
        body: {
          model: req.modelId,
          messages: [
            { role: "system", content: req.systemPrompt },
            ...req.messages.map((m) => ({ role: m.role, content: m.content })),
          ],
          ...(usesCompletionTokens
            ? { max_completion_tokens: maxTokens }
            : { max_tokens: maxTokens }),
          ...(!isOSeriesReasoning && typeof req.temperature === "number"
            ? { temperature: req.temperature }
            : {}),
          stream: true,
          stream_options: { include_usage: true },
        },
      };
    }

    case "anthropic":
      return {
        url: "https://api.anthropic.com/v1/messages",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": req.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: {
          model: req.modelId,
          system: req.systemPrompt,
          messages: normalizeAnthropicMessages(req.messages),
          max_tokens: maxTokens,
          ...(typeof req.temperature === "number" ? { temperature: req.temperature } : {}),
          stream: true,
        },
      };

    case "google-gemini":
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          req.modelId
        )}:streamGenerateContent?alt=sse`,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": req.apiKey,
        },
        body: {
          systemInstruction: {
            parts: [{ text: req.systemPrompt }],
          },
          contents: req.messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          generationConfig: {
            maxOutputTokens: maxTokens,
            ...(typeof req.temperature === "number" ? { temperature: req.temperature } : {}),
          },
        },
      };

    case "mistral":
      return {
        url: "https://api.mistral.ai/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${req.apiKey}`,
        },
        body: {
          model: req.modelId,
          messages: [
            { role: "system", content: req.systemPrompt },
            ...req.messages.map((m) => ({ role: m.role, content: m.content })),
          ],
          max_tokens: maxTokens,
          ...(typeof req.temperature === "number" ? { temperature: req.temperature } : {}),
          stream: true,
        },
      };

    case "deepseek":
      return {
        url: "https://api.deepseek.com/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${req.apiKey}`,
        },
        body: {
          model: req.modelId,
          messages: [
            { role: "system", content: req.systemPrompt },
            ...req.messages.map((m) => ({ role: m.role, content: m.content })),
          ],
          max_tokens: maxTokens,
          ...(typeof req.temperature === "number" ? { temperature: req.temperature } : {}),
          stream: true,
          stream_options: { include_usage: true },
        },
      };

    case "grok":
      return {
        url: "https://api.x.ai/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${req.apiKey}`,
        },
        body: {
          model: req.modelId,
          messages: [
            { role: "system", content: req.systemPrompt },
            ...req.messages.map((m) => ({ role: m.role, content: m.content })),
          ],
          max_tokens: maxTokens,
          ...(typeof req.temperature === "number" ? { temperature: req.temperature } : {}),
          stream: true,
          stream_options: { include_usage: true },
        },
      };

    case "vercel-ai":
      return {
        url: "https://ai-gateway.vercel.sh/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${req.apiKey}`,
        },
        body: {
          model: req.modelId,
          messages: [
            { role: "system", content: req.systemPrompt },
            ...req.messages.map((m) => ({ role: m.role, content: m.content })),
          ],
          max_tokens: maxTokens,
          ...(typeof req.temperature === "number" ? { temperature: req.temperature } : {}),
          stream: true,
          stream_options: { include_usage: true },
        },
      };
  }
}

function extractSafeUpstreamHint(rawText: string): string {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const errObj =
      (parsed.error as Record<string, unknown> | undefined) ??
      (Array.isArray(parsed) ? ((parsed[0] as Record<string, unknown>)?.error as Record<string, unknown> | undefined) : undefined);
    const msg =
      (typeof errObj?.message === "string" && errObj.message) ||
      (typeof parsed.message === "string" && parsed.message) ||
      "";
    return msg.toLowerCase();
  } catch {
    return rawText.slice(0, 400).toLowerCase();
  }
}

export function normalizeUpstreamHttpError(
  providerId: AiProviderId,
  status: number,
  rawBody: string
): AiProviderError {
  const label = AI_PROVIDER_LABELS[providerId];
  const hint = extractSafeUpstreamHint(rawBody);

  if (status === 401) {
    return new AiProviderError({
      code: "invalid_credentials",
      status: 401,
      providerId,
      message: `${label} rejected the configured API key. Please verify it in Settings.`,
    });
  }

  if (status === 403) {
    return new AiProviderError({
      code: "forbidden",
      status: 403,
      providerId,
      message: `${label} denied access for this API key or selected model.`,
    });
  }

  if (status === 402) {
    return new AiProviderError({
      code: "quota_exceeded",
      status: 402,
      providerId,
      message: `${label} account balance or quota has been exhausted.`,
    });
  }

  if (status === 429) {
    const isQuota =
      /quota|billing|insufficient_quota|credit|balance|exceeded your current quota/.test(hint);
    return new AiProviderError({
      code: isQuota ? "quota_exceeded" : "rate_limited",
      status: 429,
      providerId,
      message: isQuota
        ? `${label} quota or billing limit has been reached.`
        : `${label} rate limit reached. Please wait a moment and try again.`,
    });
  }

  if (
    status === 413 ||
    /context_length|context length|maximum context|too many tokens|token limit|prompt is too long/.test(
      hint
    )
  ) {
    return new AiProviderError({
      code: "context_length_exceeded",
      status: 400,
      providerId,
      message: `The prompt and selected workspace context exceed ${label}'s context window for this model.`,
    });
  }

  if (
    status === 404 ||
    (status === 400 && /model|not found|does not exist|unsupported model/.test(hint))
  ) {
    return new AiProviderError({
      code: "invalid_model",
      status: 400,
      providerId,
      message: `The selected model is unavailable or unsupported by ${label}.`,
    });
  }

  if (status >= 500) {
    return new AiProviderError({
      code: "provider_unavailable",
      status: 502,
      providerId,
      message: `${label} is temporarily unavailable (HTTP ${status}).`,
    });
  }

  return new AiProviderError({
    code: "provider_unavailable",
    status: 502,
    providerId,
    message: `${label} request failed (HTTP ${status}).`,
  });
}

function mergeUsage(current: AiUsage | undefined, next: AiUsage | undefined): AiUsage | undefined {
  if (!next) return current;
  const merged: AiUsage = {
    inputTokens: next.inputTokens ?? current?.inputTokens,
    outputTokens: next.outputTokens ?? current?.outputTokens,
    cachedInputTokens: next.cachedInputTokens ?? current?.cachedInputTokens,
    reasoningTokens: next.reasoningTokens ?? current?.reasoningTokens,
    totalTokens: next.totalTokens ?? current?.totalTokens,
    inputIncludesCache: next.inputIncludesCache ?? current?.inputIncludesCache,
    raw: next.raw ?? current?.raw,
  };
  if (
    merged.totalTokens === undefined &&
    merged.inputTokens !== undefined &&
    merged.outputTokens !== undefined
  ) {
    merged.totalTokens = merged.inputTokens + merged.outputTokens;
  }
  return merged;
}

function parseOpenAiCompatibleChunk(
  providerId: AiProviderId,
  data: string
): { delta?: string; usage?: AiUsage; done?: boolean } {
  if (data === "[DONE]") {
    return { done: true };
  }

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(data) as Record<string, unknown>;
  } catch {
    throw new AiProviderError({
      code: "malformed_response",
      status: 502,
      providerId,
      message: `${AI_PROVIDER_LABELS[providerId]} returned a malformed stream chunk.`,
    });
  }

  if (obj.error) {
    const errMsg = extractSafeUpstreamHint(data);
    if (/quota|billing/.test(errMsg)) {
      throw new AiProviderError({
        code: "quota_exceeded",
        status: 429,
        providerId,
        message: `${AI_PROVIDER_LABELS[providerId]} quota or billing limit has been reached.`,
      });
    }
    throw new AiProviderError({
      code: "stream_interrupted",
      status: 502,
      providerId,
      message: `${AI_PROVIDER_LABELS[providerId]} stream interrupted by upstream error.`,
    });
  }

  const choices = Array.isArray(obj.choices) ? obj.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const deltaObj = first?.delta as Record<string, unknown> | undefined;
  const delta = typeof deltaObj?.content === "string" ? deltaObj.content : undefined;

  let usage: AiUsage | undefined;
  if (obj.usage && typeof obj.usage === "object") {
    const u = obj.usage as Record<string, unknown>;
    const promptDetails = u.prompt_tokens_details as Record<string, unknown> | undefined;
    const completionDetails = u.completion_tokens_details as Record<string, unknown> | undefined;
    const cachedInputTokens =
      typeof promptDetails?.cached_tokens === "number"
        ? promptDetails.cached_tokens
        : typeof u.prompt_cache_hit_tokens === "number"
          ? u.prompt_cache_hit_tokens
          : undefined;
    const reasoningTokens =
      typeof completionDetails?.reasoning_tokens === "number"
        ? completionDetails.reasoning_tokens
        : undefined;

    const completionTokens =
      typeof u.completion_tokens === "number" ? u.completion_tokens : undefined;
    // OpenAI-compatible completion_tokens includes reasoning_tokens; separate them to avoid double-billing
    const nonReasoningOutputTokens =
      completionTokens !== undefined &&
      reasoningTokens !== undefined &&
      reasoningTokens <= completionTokens
        ? completionTokens - reasoningTokens
        : completionTokens;

    usage = {
      inputTokens: typeof u.prompt_tokens === "number" ? u.prompt_tokens : undefined,
      outputTokens: nonReasoningOutputTokens,
      cachedInputTokens,
      reasoningTokens,
      totalTokens: typeof u.total_tokens === "number" ? u.total_tokens : undefined,
      inputIncludesCache: true,
      raw: u,
    };
  }

  return { delta, usage };
}

function parseAnthropicEvent(
  eventName: string | undefined,
  data: string
): { delta?: string; usage?: AiUsage; done?: boolean } {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(data) as Record<string, unknown>;
  } catch {
    throw new AiProviderError({
      code: "malformed_response",
      status: 502,
      providerId: "anthropic",
      message: "Anthropic returned a malformed stream event.",
    });
  }

  const type = (typeof obj.type === "string" ? obj.type : eventName) ?? "";

  if (type === "error") {
    const errMsg = extractSafeUpstreamHint(data);
    if (/overloaded|rate_limit/.test(errMsg)) {
      throw new AiProviderError({
        code: "rate_limited",
        status: 429,
        providerId: "anthropic",
        message: "Anthropic rate limit or capacity limit reached.",
      });
    }
    throw new AiProviderError({
      code: "stream_interrupted",
      status: 502,
      providerId: "anthropic",
      message: "Anthropic stream interrupted by upstream error.",
    });
  }

  if (type === "message_start") {
    const msg = obj.message as Record<string, unknown> | undefined;
    const u = msg?.usage as Record<string, unknown> | undefined;
    if (u && typeof u.input_tokens === "number") {
      return {
        usage: {
          inputTokens: u.input_tokens,
          cachedInputTokens:
            typeof u.cache_read_input_tokens === "number" ? u.cache_read_input_tokens : undefined,
          inputIncludesCache: false,
          raw: u,
        },
      };
    }
    return {};
  }

  if (type === "content_block_delta") {
    const deltaObj = obj.delta as Record<string, unknown> | undefined;
    if (deltaObj?.type === "text_delta" && typeof deltaObj.text === "string") {
      return { delta: deltaObj.text };
    }
    return {};
  }

  if (type === "message_delta") {
    const u = obj.usage as Record<string, unknown> | undefined;
    if (u && typeof u.output_tokens === "number") {
      return { usage: { outputTokens: u.output_tokens } };
    }
    return {};
  }

  if (type === "message_stop") {
    return { done: true };
  }

  return {};
}

function parseGoogleGeminiChunk(data: string): { delta?: string; usage?: AiUsage } {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(data) as Record<string, unknown>;
  } catch {
    throw new AiProviderError({
      code: "malformed_response",
      status: 502,
      providerId: "google-gemini",
      message: "Google Gemini returned a malformed stream chunk.",
    });
  }

  if (obj.error) {
    throw new AiProviderError({
      code: "stream_interrupted",
      status: 502,
      providerId: "google-gemini",
      message: "Google Gemini stream interrupted by upstream error.",
    });
  }

  const promptFeedback = obj.promptFeedback as Record<string, unknown> | undefined;
  if (typeof promptFeedback?.blockReason === "string" && promptFeedback.blockReason) {
    throw new AiProviderError({
      code: "forbidden",
      status: 403,
      providerId: "google-gemini",
      message: `Google Gemini blocked the request (${promptFeedback.blockReason}).`,
    });
  }

  const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
  const first = candidates[0] as Record<string, unknown> | undefined;
  const content = first?.content as Record<string, unknown> | undefined;
  const parts = Array.isArray(content?.parts) ? content.parts : [];

  let deltaText = "";
  for (const part of parts) {
    const p = part as Record<string, unknown>;
    if (p.thought !== true && typeof p.text === "string") {
      deltaText += p.text;
    }
  }

  let usage: AiUsage | undefined;
  if (obj.usageMetadata && typeof obj.usageMetadata === "object") {
    const u = obj.usageMetadata as Record<string, unknown>;
    usage = {
      inputTokens: typeof u.promptTokenCount === "number" ? u.promptTokenCount : undefined,
      outputTokens:
        typeof u.candidatesTokenCount === "number" ? u.candidatesTokenCount : undefined,
      cachedInputTokens:
        typeof u.cachedContentTokenCount === "number" ? u.cachedContentTokenCount : undefined,
      reasoningTokens:
        typeof u.thoughtsTokenCount === "number" ? u.thoughtsTokenCount : undefined,
      totalTokens: typeof u.totalTokenCount === "number" ? u.totalTokenCount : undefined,
      inputIncludesCache: true,
      raw: u,
    };
  }

  return {
    delta: deltaText.length > 0 ? deltaText : undefined,
    usage,
  };
}

/**
 * Streams real inference events from any of KogSync's 5 configured AI providers.
 * Uses provider-specific request formats, SSE parsers, and normalized errors.
 */
export async function* streamProviderInference(
  req: AiInferenceRequest,
  callerSignal?: AbortSignal
): AsyncGenerator<AiStreamEvent> {
  const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      throw new AiProviderError({
        code: "aborted",
        status: 499,
        providerId: req.providerId,
        message: "Request was cancelled.",
      });
    }
    callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const spec = buildProviderHttpSpec(req);
    let res: Response;
    try {
      res = await fetch(spec.url, {
        method: "POST",
        headers: spec.headers,
        body: JSON.stringify(spec.body),
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (err) {
      const isAbort =
        timedOut ||
        callerSignal?.aborted ||
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError");
      if (isAbort) {
        throw new AiProviderError({
          code: timedOut ? "timeout" : "aborted",
          status: timedOut ? 504 : 499,
          providerId: req.providerId,
          message: timedOut
            ? `${AI_PROVIDER_LABELS[req.providerId]} request timed out.`
            : "Request was cancelled.",
        });
      }
      throw new AiProviderError({
        code: "network_error",
        status: 502,
        providerId: req.providerId,
        message: `Network error connecting to ${AI_PROVIDER_LABELS[req.providerId]}.`,
      });
    }

    if (!res.ok) {
      const rawText = await res.text().catch(() => "");
      const rawBody = rawText.length > 16_384 ? rawText.slice(0, 16_384) : rawText;
      throw normalizeUpstreamHttpError(req.providerId, res.status, rawBody);
    }

    if (!res.body) {
      throw new AiProviderError({
        code: "malformed_response",
        status: 502,
        providerId: req.providerId,
        message: `${AI_PROVIDER_LABELS[req.providerId]} returned an empty response stream.`,
      });
    }

    let accumulatedUsage: AiUsage | undefined;
    let emittedText = false;

    try {
      for await (const sse of iterateSseEvents(res.body, controller.signal)) {
        if (!sse.data) continue;

        let parsed: { delta?: string; usage?: AiUsage; done?: boolean };
        if (req.providerId === "anthropic") {
          parsed = parseAnthropicEvent(sse.event, sse.data);
        } else if (req.providerId === "google-gemini") {
          parsed = parseGoogleGeminiChunk(sse.data);
        } else {
          parsed = parseOpenAiCompatibleChunk(req.providerId, sse.data);
        }

        if (parsed.usage) {
          accumulatedUsage = mergeUsage(accumulatedUsage, parsed.usage);
        }

        if (parsed.delta) {
          emittedText = true;
          yield { type: "delta", text: parsed.delta };
        }

        if (parsed.done) {
          break;
        }
      }
    } catch (err) {
      if (err instanceof AiProviderError) throw err;
      const isAbort =
        timedOut ||
        callerSignal?.aborted ||
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError");
      if (isAbort) {
        throw new AiProviderError({
          code: timedOut ? "timeout" : "aborted",
          status: timedOut ? 504 : 499,
          providerId: req.providerId,
          message: timedOut
            ? `${AI_PROVIDER_LABELS[req.providerId]} stream timed out.`
            : "Request was cancelled.",
        });
      }
      throw new AiProviderError({
        code: "stream_interrupted",
        status: 502,
        providerId: req.providerId,
        message: `${AI_PROVIDER_LABELS[req.providerId]} stream was interrupted.`,
      });
    }

    if (!emittedText) {
      throw new AiProviderError({
        code: "malformed_response",
        status: 502,
        providerId: req.providerId,
        message: `${AI_PROVIDER_LABELS[req.providerId]} returned an empty response.`,
      });
    }

    yield { type: "done", usage: accumulatedUsage };
  } finally {
    clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener("abort", onCallerAbort);
    }
  }
}

/**
 * Convenience non-streaming wrapper that collects the full response and usage.
 */
export async function runProviderInference(
  req: AiInferenceRequest,
  callerSignal?: AbortSignal
): Promise<{ content: string; usage?: AiUsage }> {
  let content = "";
  let usage: AiUsage | undefined;

  for await (const event of streamProviderInference(req, callerSignal)) {
    if (event.type === "delta") {
      content += event.text;
    } else if (event.type === "done") {
      usage = event.usage;
    }
  }

  return { content, usage };
}
