import { afterEach, describe, expect, it, vi } from "vitest";
import {
  syncQuickBooks,
  syncShopify,
  syncXero,
} from "@/lib/integrations/providers/commerce_accounting";
import * as security from "@/lib/security";

describe("Batch 5: E-commerce & Accounting Integrations (Shopify, QuickBooks, Xero)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("syncs Shopify orders and products via safeOutboundFetch and rejects invalid domains", async () => {
    await expect(
      syncShopify({ accessToken: "shpat_1", cursor: null, config: { shopDomain: "evil.com" } })
    ).rejects.toMatchObject({ status: 400 });

    vi.spyOn(security, "safeOutboundFetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            orders: [{ id: 101, name: "#1001", financial_status: "paid", total_price: "99.00", currency: "USD" }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ products: [{ id: 201, title: "Pro Plan", status: "active" }] }),
          { status: 200 }
        )
      );

    const res = await syncShopify({
      accessToken: "shpat_1",
      cursor: null,
      config: { shopDomain: "acme-store.myshopify.com" },
    });
    expect(res.items.map((i) => i.resourceType)).toEqual(["order", "document"]);
  });

  it("syncs QuickBooks invoices using realmId", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          QueryResponse: {
            Invoice: [{ Id: "42", DocNumber: "1042", TotalAmt: 500, Balance: 0, CurrencyRef: { value: "USD" } }],
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const res = await syncQuickBooks({
      accessToken: "qb-tok",
      cursor: null,
      config: { realmId: "9130350000" },
    });
    expect(res.items[0].resourceType).toBe("invoice");
    expect(res.items[0].excerpt).toContain("500 USD");
  });

  it("syncs Xero invoices with Xero-tenant-id resolved from /connections", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ tenantId: "ten-1", tenantName: "Acme Ltd" }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            Invoices: [{ InvoiceID: "inv-9", InvoiceNumber: "INV-9", Status: "PAID", Total: 250, CurrencyCode: "GBP" }],
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await syncXero({ accessToken: "xero-tok", cursor: null, config: {} });
    expect(res.items[0].title).toBe("Xero Invoice INV-9");
    const invHeaders = (fetchMock.mock.calls[1]?.[1]?.headers ?? {}) as Record<string, string>;
    expect(invHeaders["Xero-tenant-id"]).toBe("ten-1");
  });
});
