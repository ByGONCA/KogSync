import { AI_PROVIDER_LABELS, AiProviderError, type AiModelInfo, type AiProviderId } from "./types";

const MODEL_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_MODEL_CACHE_ENTRIES = 200;
const DISCOVERY_TIMEOUT_MS = 8000;

interface ModelCacheEntry {
  models: AiModelInfo[];
  source: "live" | "fallback";
  fetchedAt: number;
}

const modelCache = new Map<string, ModelCacheEntry>();

/**
 * Fallback model list ordered with the latest flagship / general-purpose
 * models first. Used only when live provider model discovery is temporarily
 * unreachable (never used when credentials are invalid).
 */
export const FALLBACK_MODELS_BY_PROVIDER: Record<AiProviderId, AiModelInfo[]> = {
  openai: [
    { id: "gpt-6.2-astra", label: "GPT-6.2 Astra", providerId: "openai" },
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", providerId: "openai" },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", providerId: "openai" },
    { id: "gpt-5.5", label: "GPT-5.5", providerId: "openai" },
    { id: "gpt-4.1", label: "GPT-4.1", providerId: "openai" },
    { id: "o3", label: "o3", providerId: "openai" },
  ],
  anthropic: [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", providerId: "anthropic" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", providerId: "anthropic" },
    { id: "claude-fable-5-2", label: "Claude Fable 5.2", providerId: "anthropic" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", providerId: "anthropic" },
  ],
  "google-gemini": [
    { id: "gemini-4-argon", label: "Gemini 4 Argon", providerId: "google-gemini" },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon", providerId: "google-gemini" },
    { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", providerId: "google-gemini" },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", providerId: "google-gemini" },
  ],
  mistral: [
    { id: "mistral-large-latest", label: "Mistral Large 4", providerId: "mistral" },
    { id: "mistral-medium-latest", label: "Mistral Medium 3.5", providerId: "mistral" },
    { id: "mistral-small-latest", label: "Mistral Small 4", providerId: "mistral" },
    { id: "codestral-latest", label: "Codestral", providerId: "mistral" },
  ],
  deepseek: [
    { id: "deepseek-v4-pro", label: "DeepSeek-V4-Pro", providerId: "deepseek" },
    { id: "deepseek-flash", label: "DeepSeek-V4-Flash", providerId: "deepseek" },
  ],
  grok: [
    { id: "grok-4.7", label: "Grok 4.7", providerId: "grok" },
    { id: "grok-4.3-latest", label: "Grok 4.3", providerId: "grok" },
  ],
  "vercel-ai": [
    { id: "openai/gpt-6.2-astra", label: "openai/gpt-6.2-astra", providerId: "vercel-ai" },
    { id: "anthropic/claude-opus-5.5", label: "anthropic/claude-opus-5.5", providerId: "vercel-ai" },
    { id: "anthropic/claude-sonnet-5.5", label: "anthropic/claude-sonnet-5.5", providerId: "vercel-ai" },
    { id: "google/gemini-4-argon", label: "google/gemini-4-argon", providerId: "vercel-ai" },
    { id: "deepseek/deepseek-v4-pro", label: "deepseek/deepseek-v4-pro", providerId: "vercel-ai" },
    { id: "mistral/mistral-large-4", label: "mistral/mistral-large-4", providerId: "vercel-ai" },
  ],
};

export function invalidateModelCache(workspaceId: string, providerId?: AiProviderId): void {
  if (providerId) {
    modelCache.delete(`${workspaceId}:${providerId}`);
    return;
  }
  const prefix = `${workspaceId}:`;
  for (const key of modelCache.keys()) {
    if (key.startsWith(prefix)) {
      modelCache.delete(key);
    }
  }
}

export function clearAllModelCaches(): void {
  modelCache.clear();
}

/**
 * Validates that a model identifier is syntactically valid and matches the
 * naming conventions of the target provider (distinguishing Vercel AI Gateway
 * `vendor/model` IDs from direct-provider IDs).
 */
export function validateModelForProvider(providerId: AiProviderId, modelId: string): string | null {
  const trimmed = modelId.trim();
  if (!trimmed || trimmed.length > 160 || /\s/.test(trimmed)) {
    return "Invalid model identifier.";
  }

  if (providerId === "vercel-ai") {
    if (!/^[a-z0-9._-]+\/[a-z0-9._:-]+$/i.test(trimmed)) {
      return "Vercel AI Gateway models must use the vendor/model format (e.g. openai/gpt-4o).";
    }
    return null;
  }

  if (trimmed.includes("/")) {
    return `Direct ${AI_PROVIDER_LABELS[providerId]} models cannot use gateway vendor/model syntax.`;
  }

  return null;
}

function isOpenAiChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  if (
    /embedding|whisper|tts|dall-e|moderation|realtime|audio|transcribe|image|search|similarity|babbage|davinci|instruct|codex-mini|gpt-live-/.test(
      lower
    )
  ) {
    return false;
  }
  return /^(gpt-6|gpt-5|gpt-4|gpt-3\.5|o1|o3|o4|chatgpt-4o|chat-latest)/.test(lower);
}

function isGeminiChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  return !/(-tts|-image|lyria|robotics|nano-banana|transcribe|computer-use|embedding)/.test(lower);
}

function isMistralChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  return !/embed|moderation|ocr|voxtral|transcribe/.test(lower);
}

function dedupeAndSortModels(providerId: AiProviderId, models: AiModelInfo[]): AiModelInfo[] {
  const seen = new Map<string, AiModelInfo>();
  for (const m of models) {
    if (!seen.has(m.id)) {
      seen.set(m.id, m);
    }
  }
  const priorityIds = FALLBACK_MODELS_BY_PROVIDER[providerId].map((m) => m.id);
  const priorityIndex = new Map(priorityIds.map((id, idx) => [id, idx]));

  return Array.from(seen.values()).sort((a, b) => {
    const pa = priorityIndex.get(a.id);
    const pb = priorityIndex.get(b.id);
    if (pa !== undefined && pb !== undefined) return pa - pb;
    if (pa !== undefined) return -1;
    if (pb !== undefined) return 1;
    return b.id.localeCompare(a.id, undefined, { numeric: true });
  });
}

async function fetchProviderModelsRaw(
  providerId: AiProviderId,
  apiKey: string
): Promise<AiModelInfo[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);

  try {
    let url = "";
    const headers: Record<string, string> = {};

    switch (providerId) {
      case "openai":
        url = "https://api.openai.com/v1/models";
        headers.Authorization = `Bearer ${apiKey}`;
        break;
      case "anthropic":
        url = "https://api.anthropic.com/v1/models";
        headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
        break;
      case "google-gemini":
        url = "https://generativelanguage.googleapis.com/v1beta/models";
        headers["x-goog-api-key"] = apiKey;
        break;
      case "mistral":
        url = "https://api.mistral.ai/v1/models";
        headers.Authorization = `Bearer ${apiKey}`;
        break;
      case "deepseek":
        url = "https://api.deepseek.com/models";
        headers.Authorization = `Bearer ${apiKey}`;
        break;
      case "grok":
        url = "https://api.x.ai/v1/models";
        headers.Authorization = `Bearer ${apiKey}`;
        break;
      case "vercel-ai":
        url = "https://ai-gateway.vercel.sh/v1/models";
        headers.Authorization = `Bearer ${apiKey}`;
        break;
    }

    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: controller.signal,
      cache: "no-store",
    });

    if (res.status === 401) {
      throw new AiProviderError({
        code: "invalid_credentials",
        status: 401,
        providerId,
        message: `${AI_PROVIDER_LABELS[providerId]} API key was rejected.`,
      });
    }
    if (res.status === 403) {
      throw new AiProviderError({
        code: "forbidden",
        status: 403,
        providerId,
        message: `${AI_PROVIDER_LABELS[providerId]} key lacks permission to list models.`,
      });
    }
    if (!res.ok) {
      throw new AiProviderError({
        code: "provider_unavailable",
        status: res.status >= 500 ? 502 : res.status,
        providerId,
        message: `${AI_PROVIDER_LABELS[providerId]} model discovery returned HTTP ${res.status}.`,
      });
    }

    const rawText = await res.text();
    if (rawText.length > 2_000_000) {
      throw new AiProviderError({
        code: "malformed_response",
        status: 502,
        providerId,
        message: `${AI_PROVIDER_LABELS[providerId]} model list exceeded size limit.`,
      });
    }
    const json = JSON.parse(rawText) as Record<string, unknown>;

    if (providerId === "google-gemini") {
      const items = Array.isArray(json.models) ? json.models : [];
      const parsed: AiModelInfo[] = [];
      for (const raw of items) {
        const obj = raw as Record<string, unknown>;
        const rawName = typeof obj.name === "string" ? obj.name : "";
        const id = rawName.startsWith("models/") ? rawName.slice(7) : rawName;
        const methods = Array.isArray(obj.supportedGenerationMethods)
          ? obj.supportedGenerationMethods
          : [];
        if (!id || !methods.includes("generateContent") || !isGeminiChatModel(id)) continue;
        const label =
          typeof obj.displayName === "string" && obj.displayName.trim()
            ? obj.displayName.trim()
            : id;
        const contextWindow =
          typeof obj.inputTokenLimit === "number" ? obj.inputTokenLimit : undefined;
        parsed.push({ id, label, providerId, contextWindow });
      }
      return dedupeAndSortModels(providerId, parsed);
    }

    const items = Array.isArray(json.data) ? json.data : [];
    const parsed: AiModelInfo[] = [];

    for (const raw of items) {
      const obj = raw as Record<string, unknown>;
      const id = typeof obj.id === "string" ? obj.id.trim() : "";
      if (!id) continue;

      if (providerId === "openai" && !isOpenAiChatModel(id)) continue;
      if (providerId === "mistral" && !isMistralChatModel(id)) continue;
      if (providerId === "vercel-ai") {
        if (!id.includes("/") || id.endsWith("-batch")) continue;
        if (typeof obj.type === "string" && obj.type !== "language") continue;
      }

      const label =
        typeof obj.display_name === "string" && obj.display_name.trim()
          ? obj.display_name.trim()
          : id;
      const contextWindow =
        typeof obj.context_window === "number"
          ? obj.context_window
          : typeof obj.max_context_length === "number"
            ? obj.max_context_length
            : undefined;

      parsed.push({ id, label, providerId, contextWindow });
    }

    return dedupeAndSortModels(providerId, parsed);
  } finally {
    clearTimeout(timer);
  }
}

export interface DiscoverModelsResult {
  models: AiModelInfo[];
  source: "live" | "fallback";
  warning?: string;
}

/**
 * Discovers available models for a configured provider with a 5-minute
 * per-workspace cache. Falls back to curated defaults only on transient
 * upstream discovery errors (never on 401/403 auth failures).
 */
export async function discoverProviderModels(
  workspaceId: string,
  providerId: AiProviderId,
  apiKey: string,
  options?: { bypassCache?: boolean }
): Promise<DiscoverModelsResult> {
  const cacheKey = `${workspaceId}:${providerId}`;
  const now = Date.now();

  if (!options?.bypassCache) {
    const cached = modelCache.get(cacheKey);
    if (cached && now - cached.fetchedAt < MODEL_CACHE_TTL_MS) {
      return { models: cached.models, source: cached.source };
    }
  }

  try {
    const liveModels = await fetchProviderModelsRaw(providerId, apiKey);
    const source: "live" | "fallback" = liveModels.length > 0 ? "live" : "fallback";
    const models = liveModels.length > 0 ? liveModels : FALLBACK_MODELS_BY_PROVIDER[providerId];

    if (modelCache.size >= MAX_MODEL_CACHE_ENTRIES && !modelCache.has(cacheKey)) {
      const oldest = modelCache.keys().next().value;
      if (oldest) modelCache.delete(oldest);
    }
    modelCache.set(cacheKey, { models, source, fetchedAt: now });

    return { models, source };
  } catch (err) {
    if (
      err instanceof AiProviderError &&
      (err.code === "invalid_credentials" || err.code === "forbidden")
    ) {
      throw err;
    }

    return {
      models: FALLBACK_MODELS_BY_PROVIDER[providerId],
      source: "fallback",
      warning:
        err instanceof Error
          ? err.message
          : `Could not refresh ${AI_PROVIDER_LABELS[providerId]} model list.`,
    };
  }
}
