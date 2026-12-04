import { createHmac } from "crypto";
import { afterEach, describe, expect, it } from "vitest";
import { verifyCronSecret, verifyProviderWebhookSignature } from "@/lib/integrations/webhooks";

describe("Provider Webhook & Cron Verification", () => {
  const origStripe = process.env.STRIPE_WEBHOOK_SECRET;
  const origShopify = process.env.SHOPIFY_CLIENT_SECRET;

  afterEach(() => {
    process.env.STRIPE_WEBHOOK_SECRET = origStripe;
    process.env.SHOPIFY_CLIENT_SECRET = origShopify;
  });

  it("verifies valid Stripe signature within 5m replay window and rejects stale timestamps", () => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret_12345";
    const body = JSON.stringify({ id: "evt_1", type: "invoice.paid" });
    const now = 1_733_300_000;
    const sig = createHmac("sha256", "whsec_test_secret_12345")
      .update(`${now}.${body}`, "utf8")
      .digest("hex");

    const ok = verifyProviderWebhookSignature({
      provider: "stripe",
      rawBody: body,
      headers: new Headers({ "stripe-signature": `t=${now},v1=${sig}` }),
      requestUrl: "https://example.com/api/integrations/webhooks/stripe",
      nowSeconds: now + 30,
    });
    expect(ok.valid).toBe(true);

    const stale = verifyProviderWebhookSignature({
      provider: "stripe",
      rawBody: body,
      headers: new Headers({ "stripe-signature": `t=${now},v1=${sig}` }),
      requestUrl: "https://example.com/api/integrations/webhooks/stripe",
      nowSeconds: now + 400,
    });
    expect(stale.valid).toBe(false);
  });

  it("verifies Shopify HMAC-SHA256 base64 header", () => {
    process.env.SHOPIFY_CLIENT_SECRET = "shopify_secret_abc";
    const body = JSON.stringify({ id: 12345 });
    const hmac = createHmac("sha256", "shopify_secret_abc").update(body, "utf8").digest("base64");

    const ok = verifyProviderWebhookSignature({
      provider: "shopify",
      rawBody: body,
      headers: new Headers({ "x-shopify-hmac-sha256": hmac }),
      requestUrl: "https://example.com/api/integrations/webhooks/shopify",
    });
    expect(ok.valid).toBe(true);
  });

  it("validates CRON_SECRET with constant-time comparison", () => {
    expect(verifyCronSecret("Bearer super-secret-cron-token-123", "super-secret-cron-token-123")).toBe(true);
    expect(verifyCronSecret("Bearer wrong", "super-secret-cron-token-123")).toBe(false);
    expect(verifyCronSecret("Bearer short", "short")).toBe(false);
  });
});
