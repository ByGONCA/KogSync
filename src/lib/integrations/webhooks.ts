import { createHmac, timingSafeEqual } from "crypto";

export const SUPPORTED_WEBHOOK_PROVIDERS = [
  "stripe",
  "paypal",
  "square",
  "shopify",
  "quickbooks",
  "xero",
] as const;

export type SupportedWebhookProvider = (typeof SUPPORTED_WEBHOOK_PROVIDERS)[number];

export function isSupportedWebhookProvider(p: string): p is SupportedWebhookProvider {
  return (SUPPORTED_WEBHOOK_PROVIDERS as readonly string[]).includes(p);
}

export function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyCronSecret(authHeader: string | null, expectedSecret: string | undefined): boolean {
  if (!expectedSecret || expectedSecret.length < 16 || !authHeader) return false;
  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) return false;
  const token = authHeader.slice(prefix.length).trim();
  if (!token) return false;
  return safeTimingEqual(token, expectedSecret);
}

export interface WebhookVerifyResult {
  valid: boolean;
  reason?: string;
}

/**
 * Verifies cryptographic HMAC signatures & replay windows for inbound provider webhooks.
 */
export function verifyProviderWebhookSignature(params: {
  provider: SupportedWebhookProvider;
  rawBody: string;
  headers: Headers;
  requestUrl: string;
  nowSeconds?: number;
}): WebhookVerifyResult {
  const { provider, rawBody, headers, requestUrl } = params;
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (provider === "stripe") {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    const sigHeader = headers.get("stripe-signature");
    if (!secret || !sigHeader) return { valid: false, reason: "Missing Stripe webhook secret or signature" };

    const parts = Object.fromEntries(
      sigHeader.split(",").map((kv) => {
        const idx = kv.indexOf("=");
        return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ["", ""];
      })
    );
    const ts = Number(parts.t);
    const v1 = parts.v1;
    if (!Number.isFinite(ts) || !v1) return { valid: false, reason: "Malformed Stripe-Signature header" };
    if (Math.abs(nowSec - ts) > 300) return { valid: false, reason: "Stripe webhook timestamp outside 5m window" };

    const expected = createHmac("sha256", secret).update(`${ts}.${rawBody}`, "utf8").digest("hex");
    return safeTimingEqual(v1, expected) ? { valid: true } : { valid: false, reason: "Invalid Stripe signature" };
  }

  if (provider === "shopify") {
    const secret = process.env.SHOPIFY_CLIENT_SECRET;
    const hmacHeader = headers.get("x-shopify-hmac-sha256");
    if (!secret || !hmacHeader) return { valid: false, reason: "Missing Shopify secret or HMAC header" };
    const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
    return safeTimingEqual(hmacHeader.trim(), expected)
      ? { valid: true }
      : { valid: false, reason: "Invalid Shopify HMAC" };
  }

  if (provider === "square") {
    const secret = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
    const sigHeader = headers.get("x-square-hmacsha256-signature");
    if (!secret || !sigHeader) return { valid: false, reason: "Missing Square signature key or header" };
    const expected = createHmac("sha256", secret).update(`${requestUrl}${rawBody}`, "utf8").digest("base64");
    return safeTimingEqual(sigHeader.trim(), expected)
      ? { valid: true }
      : { valid: false, reason: "Invalid Square HMAC" };
  }

  if (provider === "quickbooks") {
    const secret = process.env.QUICKBOOKS_WEBHOOK_VERIFIER_TOKEN;
    const sigHeader = headers.get("intuit-signature");
    if (!secret || !sigHeader) return { valid: false, reason: "Missing QuickBooks verifier or signature" };
    const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
    return safeTimingEqual(sigHeader.trim(), expected)
      ? { valid: true }
      : { valid: false, reason: "Invalid QuickBooks signature" };
  }

  if (provider === "xero") {
    const secret = process.env.XERO_WEBHOOK_KEY;
    const sigHeader = headers.get("x-xero-signature");
    if (!secret || !sigHeader) return { valid: false, reason: "Missing Xero webhook key or signature" };
    const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
    return safeTimingEqual(sigHeader.trim(), expected)
      ? { valid: true }
      : { valid: false, reason: "Invalid Xero signature" };
  }

  // PayPal
  const secret = process.env.PAYPAL_WEBHOOK_SECRET;
  const sigHeader = headers.get("paypal-transmission-sig");
  const transmissionId = headers.get("paypal-transmission-id");
  const transmissionTime = headers.get("paypal-transmission-time");
  if (!secret || !sigHeader || !transmissionId || !transmissionTime) {
    return { valid: false, reason: "Missing PayPal webhook headers or secret" };
  }
  const expected = createHmac("sha256", secret)
    .update(`${transmissionId}|${transmissionTime}|${rawBody}`, "utf8")
    .digest("base64");
  return safeTimingEqual(sigHeader.trim(), expected)
    ? { valid: true }
    : { valid: false, reason: "Invalid PayPal signature" };
}
