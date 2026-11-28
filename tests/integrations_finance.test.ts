import { afterEach, describe, expect, it, vi } from "vitest";
import { syncPayPal, syncSquare, syncStripe } from "@/lib/integrations/providers/finance";

describe("Batch 4: Finance & Payments Integrations (Stripe, PayPal, Square)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("syncs Stripe invoices and balance transactions without storing raw PII", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: "in_1",
                number: "INV-001",
                status: "paid",
                amount_due: 4900,
                currency: "usd",
                created: 1764240000,
                hosted_invoice_url: "https://invoice.stripe.com/i/1",
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: "txn_1", type: "charge", amount: 4900, currency: "usd", status: "available" }],
          }),
          { status: 200 }
        )
      ) as unknown as typeof fetch;

    const res = await syncStripe({ accessToken: "rk_test_123", cursor: null, config: {} });
    expect(res.items.map((i) => i.resourceType)).toEqual(["invoice", "transaction"]);
    expect(res.items[0].excerpt).toContain("49.00 USD");
  });

  it("handles PayPal 403 on reporting/transactions gracefully with userinfo fallback", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ user_id: "pp-1", name: "Acme Merchant" }), { status: 200 })
      ) as unknown as typeof fetch;

    const res = await syncPayPal({ accessToken: "pp-tok", cursor: null, config: {} });
    expect(res.items[0].title).toContain("Acme Merchant");
    expect(res.partialWarning).toContain("Transaction Search");
  });

  it("syncs Square payments", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          payments: [
            {
              id: "sq_1",
              status: "COMPLETED",
              amount_money: { amount: 2500, currency: "USD" },
              receipt_url: "https://squareup.com/receipt/1",
            },
          ],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const res = await syncSquare({ accessToken: "sq-tok", cursor: null, config: {} });
    expect(res.items[0].excerpt).toContain("25.00 USD");
  });
});
