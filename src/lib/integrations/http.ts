import { readBoundedResponseText, safeOutboundFetch } from "@/lib/security";

export class IntegrationApiError extends Error {
  readonly status: number;
  readonly providerName: string;
  readonly reconnectRequired: boolean;
  readonly permissionDenied: boolean;
  readonly rateLimited: boolean;
  readonly retryAfterSeconds: number | null;
  readonly cursorExpired: boolean;

  constructor(params: {
    message: string;
    status: number;
    providerName: string;
    reconnectRequired?: boolean;
    permissionDenied?: boolean;
    rateLimited?: boolean;
    retryAfterSeconds?: number | null;
    cursorExpired?: boolean;
  }) {
    super(params.message);
    this.name = "IntegrationApiError";
    this.status = params.status;
    this.providerName = params.providerName;
    this.reconnectRequired = Boolean(params.reconnectRequired);
    this.permissionDenied = Boolean(params.permissionDenied);
    this.rateLimited = Boolean(params.rateLimited);
    this.retryAfterSeconds = params.retryAfterSeconds ?? null;
    this.cursorExpired = Boolean(params.cursorExpired);
  }
}

export interface IntegrationFetchOptions {
  providerName: string;
  accessToken: string;
  authScheme?: "Bearer" | "Bot" | "Basic" | "Raw";
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  maxResponseBytes?: number;
  allowedOrigins?: string[];
  useSafeOutboundFetch?: boolean;
  /** Retry non-idempotent methods (POST/PUT/PATCH/DELETE). Default: false. */
  retryNonIdempotent?: boolean;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB per page
const MAX_RETRY_DELAY_MS = 4_000;

/**
 * Validates that an external link uses http: or https: and has no credentials.
 */
export function sanitizeSourceUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Strips script/style blocks, HTML tags, and control chars for safe plain-text excerpts.
 */
export function stripHtmlToText(text: string | null | undefined, max = 1400): string {
  if (!text) return "";
  return text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\u0000-\u001F\u007F\u00AD\u034F\u200B-\u200F\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseRetryAfterMs(headerVal: string | null, attempt: number): number {
  if (headerVal) {
    const secs = Number(headerVal);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(Math.max(250, secs * 1000), MAX_RETRY_DELAY_MS);
    }
  }
  const base = 400 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 150);
  return Math.min(base + jitter, MAX_RETRY_DELAY_MS);
}

function validateProviderRequestUrl(
  rawUrl: string,
  providerName: string,
  allowedOrigins?: string[]
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new IntegrationApiError({
      message: `${providerName} request URL is invalid.`,
      status: 400,
      providerName,
    });
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new IntegrationApiError({
      message: `${providerName} requests must use HTTPS without embedded credentials.`,
      status: 400,
      providerName,
    });
  }
  if (allowedOrigins && allowedOrigins.length > 0 && !allowedOrigins.includes(parsed.origin)) {
    throw new IntegrationApiError({
      message: `${providerName} request origin is not permitted.`,
      status: 400,
      providerName,
    });
  }
  return parsed;
}

/**
 * Resilient, bounded JSON HTTP client for official integration APIs.
 * - Enforces HTTPS (and optional origin allowlist) and manual redirect rejection
 * - Retries 429 (honoring Retry-After) and transient 5xx with exponential backoff
 * - Normalizes 401/403/410/429 into IntegrationApiError without leaking tokens
 */
export async function fetchIntegrationJson<T = Record<string, unknown>>(
  url: string,
  options: IntegrationFetchOptions
): Promise<T> {
  const validatedUrl = validateProviderRequestUrl(
    url,
    options.providerName,
    options.allowedOrigins
  );
  const method = (options.method ?? "GET").toUpperCase();
  const isIdempotent = method === "GET" || method === "HEAD" || method === "OPTIONS";
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries =
    isIdempotent || options.retryNonIdempotent
      ? (options.maxRetries ?? DEFAULT_MAX_RETRIES)
      : 0;
  const maxBytes = options.maxResponseBytes ?? DEFAULT_MAX_BYTES;
  const scheme = options.authScheme ?? "Bearer";
  const authHeader = options.accessToken
    ? scheme === "Raw"
      ? options.accessToken
      : `${scheme} ${options.accessToken}`
    : null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let res: Response;
    let rawText: string;
    try {
      const requestInit: RequestInit = {
        method: options.method ?? "GET",
        headers: {
          Accept: "application/json",
          ...(authHeader ? { Authorization: authHeader } : {}),
          ...options.headers,
        },
        body: options.body,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      };

      res = options.useSafeOutboundFetch
        ? await safeOutboundFetch(validatedUrl.toString(), requestInit, {
            allowRedirects: false,
            timeoutMs,
          })
        : await fetch(validatedUrl.toString(), requestInit);

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        throw new IntegrationApiError({
          message: `${options.providerName} returned an unexpected redirect (${res.status}).`,
          status: res.status,
          providerName: options.providerName,
        });
      }

      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        const delayMs = parseRetryAfterMs(res.headers.get("retry-after"), attempt);
        await res.body?.cancel().catch(() => {});
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      rawText = await readBoundedResponseText(res, maxBytes);
    } catch (err) {
      if (err instanceof IntegrationApiError) throw err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, parseRetryAfterMs(null, attempt)));
        continue;
      }
      throw new IntegrationApiError({
        message: `${options.providerName} request timed out or failed: ${
          err instanceof Error ? err.message : "network error"
        }`,
        status: 504,
        providerName: options.providerName,
      });
    }

    let parsed: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const apiErrObj =
        parsed && typeof parsed.error === "object" && parsed.error !== null
          ? (parsed.error as Record<string, unknown>)
          : null;
      const errMsg =
        (typeof apiErrObj?.message === "string" && apiErrObj.message) ||
        (typeof parsed?.error_description === "string" && parsed.error_description) ||
        (typeof parsed?.error === "string" && parsed.error) ||
        `${options.providerName} API error (HTTP ${res.status})`;

      const retryAfterRaw = res.headers.get("retry-after");
      const retryAfterSeconds =
        retryAfterRaw && Number.isFinite(Number(retryAfterRaw))
          ? Math.max(1, Math.ceil(Number(retryAfterRaw)))
          : null;

      throw new IntegrationApiError({
        message: errMsg.slice(0, 300),
        status: res.status,
        providerName: options.providerName,
        reconnectRequired: res.status === 401,
        permissionDenied: res.status === 403,
        rateLimited: res.status === 429,
        retryAfterSeconds,
        cursorExpired: res.status === 410,
      });
    }

    if (parsed === null) {
      if (res.ok && rawText.trim() === "") {
        return {} as T;
      }
      throw new IntegrationApiError({
        message: `${options.providerName} returned an invalid or non-JSON response.`,
        status: 502,
        providerName: options.providerName,
      });
    }

    return parsed as T;
  }

  throw new IntegrationApiError({
    message: `${options.providerName} request failed after retries.`,
    status: 503,
    providerName: options.providerName,
  });
}
