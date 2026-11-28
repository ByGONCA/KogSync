export const AI_PROVIDER_IDS = [
  "openai",
  "anthropic",
  "google-gemini",
  "mistral",
  "deepseek",
  "grok",
  "vercel-ai",
] as const;

export type AiProviderId = (typeof AI_PROVIDER_IDS)[number];

export type AiFundingMode = "kogsync_credits" | "byok";

export interface AiModelInfo {
  id: string;
  label: string;
  providerId: AiProviderId;
  contextWindow?: number;
}

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
  /** True when inputTokens already includes cachedInputTokens (OpenAI/Gemini/DeepSeek). False for Anthropic. */
  inputIncludesCache?: boolean;
  /** Optional model identifier returned by the upstream provider response. */
  responseModel?: string;
  raw?: Record<string, unknown>;
}

export interface AiInferenceRequest {
  providerId: AiProviderId;
  modelId: string;
  apiKey: string;
  systemPrompt: string;
  messages: AiChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export type AiStreamEvent =
  | { type: "delta"; text: string }
  | { type: "usage"; usage: AiUsage }
  | { type: "done"; usage?: AiUsage };

export type AiNormalizedErrorCode =
  | "not_configured"
  | "invalid_credentials"
  | "forbidden"
  | "rate_limited"
  | "quota_exceeded"
  | "provider_unavailable"
  | "network_error"
  | "timeout"
  | "invalid_model"
  | "context_length_exceeded"
  | "malformed_response"
  | "stream_interrupted"
  | "aborted";

export class AiProviderError extends Error {
  readonly code: AiNormalizedErrorCode;
  readonly status: number;
  readonly providerId: AiProviderId;

  constructor(params: {
    code: AiNormalizedErrorCode;
    status: number;
    providerId: AiProviderId;
    message: string;
  }) {
    super(params.message);
    this.name = "AiProviderError";
    this.code = params.code;
    this.status = params.status;
    this.providerId = params.providerId;
  }
}

export const AI_PROVIDER_LABELS: Record<AiProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  "google-gemini": "Google Gemini",
  mistral: "Mistral AI",
  deepseek: "DeepSeek",
  grok: "Grok (xAI)",
  "vercel-ai": "Vercel AI Gateway",
};
