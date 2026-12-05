import crypto from "node:crypto";
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { Database } from "@/types/database";

interface RateLimitEntry {
  timestamps: number[];
}

const MAX_LOCAL_RATE_LIMIT_ENTRIES = 10_000;
const rateLimitStore = new Map<string, RateLimitEntry>();
let cachedRateLimitClient: SupabaseClient<Database> | null = null;
let cachedRateLimitClientKey = "";

function getRateLimitServiceClient(
  supabaseUrl: string,
  supabaseServiceKey: string
): SupabaseClient<Database> {
  const cacheKey = `${supabaseUrl}:${supabaseServiceKey}`;
  if (!cachedRateLimitClient || cachedRateLimitClientKey !== cacheKey) {
    cachedRateLimitClient = createSupabaseClient<Database>(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    cachedRateLimitClientKey = cacheKey;
  }
  return cachedRateLimitClient;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Extract the most trustworthy client IP from request headers.
 * Prefers Cloudflare's verified header when origin verification is configured,
 * then x-real-ip, then the rightmost x-forwarded-for hop.
 */
export function getTrustedClientIpFromHeaders(headers: Headers): string {
  if (process.env.CLOUDFLARE_ORIGIN_VERIFY_SECRET?.trim()) {
    const cfIp = headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "unknown";
}

/**
 * Sliding-window rate limiter (in-memory, bounded) for local/test environments.
 */
export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
  now = Date.now()
): RateLimitResult {
  const cutoff = now - windowMs;
  const entry = rateLimitStore.get(key);
  const recent = entry ? entry.timestamps.filter((t) => t > cutoff) : [];

  if (recent.length >= maxAttempts) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateLimitStore.set(key, { timestamps: recent });
    return { allowed: false, retryAfterSeconds };
  }

  // Prevent unbounded memory growth in long-lived instances
  if (rateLimitStore.size >= MAX_LOCAL_RATE_LIMIT_ENTRIES && !rateLimitStore.has(key)) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey) rateLimitStore.delete(oldestKey);
  }

  recent.push(now);
  rateLimitStore.set(key, { timestamps: recent });
  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Distributed rate limiter for serverless/edge production deployments.
 * Priority: Upstash Redis REST -> Supabase PostgreSQL RPC -> bounded local fallback.
 */
export async function checkDistributedRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
  options?: { failClosedInProd?: boolean }
): Promise<RateLimitResult> {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (upstashUrl && upstashToken) {
    try {
      const bucketKey = `rl:${key}`;
      const res = await fetch(`${upstashUrl.replace(/\/$/, "")}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", bucketKey],
          ["EXPIRE", bucketKey, windowSeconds, "NX"],
          ["TTL", bucketKey],
        ]),
        signal: AbortSignal.timeout(3_000),
        cache: "no-store",
      });

      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const count = Number(data?.[0]?.result ?? 1);
        const ttl = Math.max(1, Number(data?.[2]?.result ?? windowSeconds));
        if (count > maxAttempts) {
          return { allowed: false, retryAfterSeconds: ttl };
        }
        return { allowed: true, retryAfterSeconds: 0 };
      }
    } catch {
      // Fall through to PostgreSQL RPC / local fallback
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (
    supabaseUrl &&
    supabaseServiceKey &&
    !supabaseUrl.includes("placeholder.supabase.co") &&
    process.env.NODE_ENV !== "test"
  ) {
    try {
      const client = getRateLimitServiceClient(supabaseUrl, supabaseServiceKey);
      const { data, error } = await client.rpc("check_rate_limit_rpc", {
        p_key: key.slice(0, 256),
        p_max_attempts: maxAttempts,
        p_window_seconds: windowSeconds,
      });

      if (!error && Array.isArray(data) && data[0]) {
        return {
          allowed: Boolean(data[0].allowed),
          retryAfterSeconds: Number(data[0].retry_after_seconds ?? 0),
        };
      }
    } catch {
      // Fall through to local fallback
    }
  }

  const isProd =
    process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  if (process.env.NODE_ENV !== "test") {
    logger.warn("Distributed rate limit store unavailable; using local fallback", {
      keyPrefix: key.split(":")[0],
      failClosedInProd: Boolean(options?.failClosedInProd),
      isProd,
    });
  }

  if (isProd && options?.failClosedInProd) {
    return { allowed: false, retryAfterSeconds: windowSeconds };
  }

  return checkRateLimit(key, maxAttempts, windowMs);
}

/**
 * Verifies same-origin for mutating API requests to defend against CSRF.
 */
export function verifySameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const secFetchSite = req.headers.get("sec-fetch-site");
  const isProd =
    process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";

  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (isProd && originUrl.protocol !== "https:") {
        return false;
      }

      if (isProd) {
        const appUrl = getEnv().NEXT_PUBLIC_APP_URL?.trim();
        if (appUrl && !appUrl.includes("localhost") && !appUrl.includes("127.0.0.1")) {
          try {
            const canonicalOrigin = new URL(appUrl).origin.toLowerCase();
            if (originUrl.origin.toLowerCase() === canonicalOrigin) {
              return true;
            }
          } catch {
            // Fall through to host header check if NEXT_PUBLIC_APP_URL is malformed
          }
        }

        // Only trust x-forwarded-host in production when Cloudflare origin secret is configured
        const trustForwardedHost = Boolean(process.env.CLOUDFLARE_ORIGIN_VERIFY_SECRET?.trim());
        const hostHeader = trustForwardedHost
          ? req.headers.get("x-forwarded-host") || req.headers.get("host")
          : req.headers.get("host");
        const host = (hostHeader || "").split(",")[0]?.trim();
        if (!host) return false;
        return originUrl.host.toLowerCase() === host.toLowerCase();
      }

      const forwardedHost = req.headers.get("x-forwarded-host");
      const host = (forwardedHost || req.headers.get("host") || "").split(",")[0]?.trim();
      if (!host) return false;
      return originUrl.host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  }

  if (secFetchSite) {
    return secFetchSite === "same-origin";
  }

  // Allow headerless unit-test requests in test environment only
  return process.env.NODE_ENV === "test";
}

/**
 * Enforces AAL2 when the user has a verified MFA factor enrolled.
 */
export async function requireAal2IfEnrolled(
  supabase: SupabaseClient<Database>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) {
    return { ok: false, error: "Unable to verify multi-factor authentication level." };
  }
  if (data.nextLevel === "aal2" && data.currentLevel !== "aal2") {
    return {
      ok: false,
      error: "Multi-factor authentication verification (AAL2) is required for this action.",
    };
  }
  return { ok: true };
}

/**
 * Verifies a Cloudflare Turnstile token server-side when TURNSTILE_SECRET_KEY is configured.
 * Fails closed in production if REQUIRE_TURNSTILE=true or TURNSTILE_SECRET_KEY is set.
 */
export async function verifyTurnstileToken(
  token: string | null | undefined,
  remoteIp?: string
): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    if (
      (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") &&
      process.env.REQUIRE_TURNSTILE === "true"
    ) {
      return false;
    }
    return true;
  }

  if (!token || typeof token !== "string" || token.length > 2048) {
    return false;
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: token,
    });
    if (remoteIp) {
      body.set("remoteip", remoteIp);
    }

    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });

    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return Boolean(data?.success);
  } catch {
    return false;
  }
}

/**
 * Checks if a password appears in known data breaches using HaveIBeenPwned's
 * free k-anonymity API (sends only the first 5 chars of the SHA-1 hash).
 * Fails open on network/timeout errors so auth is never blocked by third-party downtime.
 */
export async function isPasswordBreached(password: string): Promise<boolean> {
  if (!password || process.env.HIBP_DISABLE === "true") return false;

  const sha1 = crypto.createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);

  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: {
        "Add-Padding": "true",
        "User-Agent": "KogSync-Password-Check",
      },
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });

    if (!res.ok) return false;
    const text = await res.text();
    for (const line of text.split("\n")) {
      const [hashSuffix, countStr] = line.trim().split(":");
      if (hashSuffix === suffix && Number(countStr) > 0) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Verifies the user's current password against Supabase Auth using a stateless
 * client so active browser session cookies are never mutated or rotated.
 */
export async function verifyCurrentPassword(
  email: string | undefined,
  password: string
): Promise<boolean> {
  if (!email || !password) return false;
  const { NEXT_PUBLIC_SUPABASE_URL, activeSupabaseKey } = getEnv();

  const stateless = createSupabaseClient(NEXT_PUBLIC_SUPABASE_URL, activeSupabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await stateless.auth.signInWithPassword({
    email,
    password,
  });

  return !error && Boolean(data.user);
}

/**
 * Returns true if an IPv4 or IPv6 address is loopback, private, link-local,
 * carrier-grade NAT, or otherwise non-routable (SSRF protection).
 */
function parseIpv6Hextets(ip: string): number[] | null {
  let addr = ip;
  const lastColon = addr.lastIndexOf(":");
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes(".")) {
    const ipv4Part = addr.slice(lastColon + 1);
    if (net.isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split(".").map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parts = addr.split("::");
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 && missing !== 0) return null;
  if (parts.length === 2 && missing < 1) return null;

  const full = [...left, ...Array(missing).fill("0"), ...right];
  if (full.length !== 8) return null;
  const hextets = full.map((h) => Number.parseInt(h, 16));
  if (hextets.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return hextets;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const withoutZone = rawIp.trim().toLowerCase().split("%")[0] ?? "";
  if (!withoutZone) return true;

  const version = net.isIP(withoutZone);
  if (version === 4) {
    const parts = withoutZone.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b, c] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol)
    if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
    if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
    if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  if (version === 6) {
    const h = parseIpv6Hextets(withoutZone);
    if (!h) return true;

    // ::/96 (unspecified ::, loopback ::1, IPv4-compatible ::127.0.0.1)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      return true;
    }
    // ::ffff:0:0/96 (IPv4-mapped IPv6)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
      const ipv4 = `${h[6] >> 8}.${h[6] & 0xff}.${h[7] >> 8}.${h[7] & 0xff}`;
      return isPrivateOrReservedIp(ipv4);
    }
    // 64:ff9b::/96 & 64:ff9b:1::/48 (NAT64)
    if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
    // 100::/64 (discard)
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
    // 2001::/32 (Teredo) & 2001:db8::/32 (documentation)
    if (h[0] === 0x2001 && (h[1] === 0 || h[1] === 0x0db8)) return true;
    // 2002::/16 (6to4)
    if (h[0] === 0x2002) return true;
    // fc00::/7 (ULA)
    if ((h[0] & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (link-local)
    if ((h[0] & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (multicast)
    if ((h[0] & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

export interface PinnedOutboundTarget {
  url: URL;
  pinnedIp: string;
  family: 4 | 6;
}

/**
 * Validates an outbound integration/webhook URL against SSRF vectors and
 * resolves + pins the public IP address to prevent DNS rebinding (TOCTOU).
 */
export async function resolveAndPinOutboundUrl(
  rawUrl: string,
  options?: { allowHttpInDev?: boolean; skipDnsLookup?: boolean }
): Promise<PinnedOutboundTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format");
  }

  const isDev = process.env.NODE_ENV !== "production";
  const allowHttp = Boolean(options?.allowHttpInDev && isDev);
  if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
    throw new Error("Outbound URLs must use HTTPS");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Outbound URLs must not contain embedded credentials");
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!hostname || hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new Error("Private or local hostnames are not permitted");
  }

  const literalVersion = net.isIP(hostname);
  if (literalVersion !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error("Private or reserved IP addresses are not permitted");
    }
    return {
      url: parsed,
      pinnedIp: hostname,
      family: literalVersion === 6 ? 6 : 4,
    };
  }

  if (options?.skipDnsLookup) {
    return { url: parsed, pinnedIp: "", family: 4 };
  }

  const records = await dns.lookup(hostname, { all: true });
  if (records.length === 0) {
    throw new Error("Could not resolve target hostname");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error("Target hostname resolves to a private or reserved IP address");
    }
  }

  const primary = records[0];
  return {
    url: parsed,
    pinnedIp: primary.address,
    family: primary.family === 6 ? 6 : 4,
  };
}

/**
 * Validates an outbound integration/webhook URL against SSRF vectors.
 * Enforces HTTPS, rejects embedded credentials, and blocks private/metadata IPs.
 */
export async function validateOutboundUrl(
  rawUrl: string,
  options?: { allowHttpInDev?: boolean; skipDnsLookup?: boolean }
): Promise<URL> {
  const { url } = await resolveAndPinOutboundUrl(rawUrl, options);
  return url;
}

const DEFAULT_MAX_RESPONSE_BYTES = 512 * 1024; // 512 KB

/**
 * Reads a fetch Response body up to `maxBytes` to prevent memory-exhaustion DoS.
 */
export async function readBoundedResponseText(
  res: Response,
  maxBytes = DEFAULT_MAX_RESPONSE_BYTES
): Promise<string> {
  const contentLength = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error("Upstream response exceeds maximum allowed size");
  }

  if (!res.body) {
    return "";
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("Upstream response exceeds maximum allowed size");
      }
      chunks.push(value);
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

export async function executePinnedRequest(
  target: PinnedOutboundTarget,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const isHttps = target.url.protocol === "https:";
  const transport = isHttps ? https : http;
  const headers: Record<string, string> = {};
  if (init.headers) {
    const h = new Headers(init.headers);
    h.forEach((value, key) => {
      headers[key] = value;
    });
  }
  if (!headers.host) {
    headers.host = target.url.host;
  }

  const bodyData =
    typeof init.body === "string" || Buffer.isBuffer(init.body) || init.body instanceof Uint8Array
      ? init.body
      : init.body instanceof URLSearchParams
        ? init.body.toString()
        : undefined;

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      reject(err);
    };

    const req = transport.request(
      {
        protocol: target.url.protocol,
        hostname: target.url.hostname,
        port: target.url.port
          ? Number(target.url.port)
          : isHttps
            ? 443
            : 80,
        path: `${target.url.pathname}${target.url.search}`,
        method: init.method ?? "GET",
        headers,
        servername: isHttps ? target.url.hostname : undefined,
        lookup: target.pinnedIp
          ? (_host, opts, cb) => {
              if (opts && (opts as { all?: boolean }).all) {
                (
                  cb as unknown as (
                    err: null,
                    res: Array<{ address: string; family: number }>
                  ) => void
                )(null, [{ address: target.pinnedIp, family: target.family }]);
                return;
              }
              cb(null, target.pinnedIp, target.family);
            }
          : undefined,
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 500;
        const respHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (typeof v === "string") respHeaders.set(k, v);
          else if (Array.isArray(v)) respHeaders.set(k, v.join(", "));
        }

        if (status >= 300 && status < 400) {
          res.resume();
          if (!settled) {
            settled = true;
            clearTimeout(deadline);
            resolve(new Response(null, { status, headers: respHeaders }));
          }
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > DEFAULT_MAX_RESPONSE_BYTES) {
            res.destroy();
            req.destroy();
            fail(new Error("Upstream response exceeds maximum allowed size"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          const body =
            status === 204 || status === 304 ? null : Buffer.concat(chunks);
          resolve(new Response(body, { status, headers: respHeaders }));
        });
        res.on("error", (err) => fail(err));
      }
    );

    const deadline = setTimeout(() => {
      req.destroy(new Error("Outbound request timed out"));
    }, timeoutMs);

    req.on("timeout", () => {
      req.destroy(new Error("Outbound request timed out"));
    });
    req.on("error", (err) => fail(err));

    if (init.signal) {
      if (init.signal.aborted) {
        const abortErr = new Error("Outbound request aborted");
        req.destroy(abortErr);
        fail(abortErr);
        return;
      }
      init.signal.addEventListener(
        "abort",
        () => {
          const abortErr = new Error("Outbound request aborted");
          req.destroy(abortErr);
          fail(abortErr);
        },
        { once: true }
      );
    }

    if (bodyData !== undefined) {
      req.write(bodyData);
    }
    req.end();
  });
}

/**
 * Executes an outbound HTTP request with SSRF validation, DNS-pinned IP
 * connection (preserving TLS SNI & cert validation for the original hostname),
 * manual redirect verification, and strict timeouts.
 */
export async function safeOutboundFetch(
  rawUrl: string,
  init: RequestInit = {},
  options?: {
    allowHttpInDev?: boolean;
    skipDnsLookup?: boolean;
    allowRedirects?: boolean;
    maxRedirects?: number;
    timeoutMs?: number;
  }
): Promise<Response> {
  const maxRedirects = options?.maxRedirects ?? 3;
  const timeoutMs = options?.timeoutMs ?? 8000;
  let currentTarget = await resolveAndPinOutboundUrl(rawUrl, {
    allowHttpInDev: options?.allowHttpInDev,
    skipDnsLookup: options?.skipDnsLookup,
  });

  const useMockedFetch =
    Boolean(options?.skipDnsLookup) || process.env.NODE_ENV === "test";

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = useMockedFetch
      ? await fetch(currentTarget.url.toString(), {
          ...init,
          redirect: "manual",
          signal: init.signal ?? AbortSignal.timeout(timeoutMs),
          cache: "no-store",
        })
      : await executePinnedRequest(currentTarget, init, timeoutMs);

    const isRedirect = res.status >= 300 && res.status < 400;
    if (!isRedirect) {
      return res;
    }

    if (!options?.allowRedirects) {
      throw new Error("Outbound redirects are not permitted");
    }

    if (hop === maxRedirects) {
      throw new Error("Too many outbound redirects");
    }

    const location = res.headers.get("location");
    if (!location) {
      throw new Error("Redirect response missing Location header");
    }

    const nextTargetUrl = new URL(location, currentTarget.url).toString();
    currentTarget = await resolveAndPinOutboundUrl(nextTargetUrl, {
      allowHttpInDev: options?.allowHttpInDev,
      skipDnsLookup: options?.skipDnsLookup,
    });
  }

  throw new Error("Outbound request failed");
}

/**
 * Computes an HMAC-SHA256 webhook signature header (`v1=<hex>`) over `${timestamp}.${payload}`.
 */
export function signWebhookPayload(
  payload: string,
  secret: string,
  timestampSeconds: number
): string {
  const mac = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${payload}`, "utf8")
    .digest("hex");
  return `v1=${mac}`;
}

/**
 * Constant-time verification of an HMAC-SHA256 webhook signature and replay window.
 */
export function verifyWebhookSignature(
  payload: string,
  secret: string,
  signatureHeader: string,
  timestampSeconds: number,
  maxSkewSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  if (!secret || !signatureHeader || !Number.isFinite(timestampSeconds)) {
    return false;
  }
  if (Math.abs(nowSeconds - timestampSeconds) > maxSkewSeconds) {
    return false;
  }

  const expected = signWebhookPayload(payload, secret, timestampSeconds);
  const providedBuf = Buffer.from(signatureHeader.trim(), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}
