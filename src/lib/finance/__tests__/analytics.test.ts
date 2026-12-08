import { describe, expect, it } from "vitest";
import { computeFinanceAnalytics } from "@/lib/finance/analytics";

describe("Finance Intelligence Engine (Reconciliation, FX, P&L, Forecast)", () => {
  const nowMs = Date.parse("2026-12-04T12:00:00Z");

  it("reconciles overlapping Shopify order and Stripe transaction without double-counting", () => {
    const res = computeFinanceAnalytics({
      nowMs,
      primaryCurrency: "USD",
      fxRatesToPrimary: { USD: 1 },
      fxEnabled: true,
      existingLinks: [],
      items: [
        {
          id: "item-shopify-1",
          provider_id: "shopify",
          external_id: "order:1001",
          resource_type: "order",
          title: "Order #1001",
          excerpt: "paid · 150.00 USD",
          source_url: null,
          author_or_sender: "Alice",
          occurred_at: "2026-12-03T10:00:00Z",
          metadata: { currency: "USD", amountDecimal: 150, status: "paid", direction: "inflow", subType: "order" },
        },
        {
          id: "item-stripe-1",
          provider_id: "stripe",
          external_id: "txn:ch_1",
          resource_type: "transaction",
          title: "Stripe charge",
          excerpt: "available · 150.00 USD",
          source_url: null,
          author_or_sender: null,
          occurred_at: "2026-12-03T10:05:00Z",
          metadata: { currency: "USD", amountDecimal: 150, status: "available", direction: "inflow", subType: "payment" },
        },
      ],
    });

    expect(res.counts.reconciledDuplicates).toBe(1);
    expect(res.linkedItemIds).toEqual(["item-stripe-1"]);
    expect(res.pnlByCurrency[0].grossInflow).toBe(150);
  });

  it("computes multi-currency totals, FX conversion, P&L, MRR/ARR, forecast, and overdue alerts", () => {
    const res = computeFinanceAnalytics({
      nowMs,
      primaryCurrency: "USD",
      fxRatesToPrimary: { USD: 1, EUR: 1.1 },
      fxEnabled: true,
      existingLinks: [],
      items: [
        {
          id: "inv-overdue",
          provider_id: "quickbooks",
          external_id: "qb:1",
          resource_type: "invoice",
          title: "QB Invoice #1",
          excerpt: "open",
          source_url: null,
          author_or_sender: "Client A",
          occurred_at: "2026-11-15T00:00:00Z",
          metadata: {
            currency: "USD",
            amountDecimal: 500,
            balanceDue: 500,
            status: "open",
            direction: "inflow",
            subType: "invoice",
            dueAt: "2026-11-24T00:00:00Z",
          },
        },
        {
          id: "inv-upcoming-eur",
          provider_id: "xero",
          external_id: "xero:2",
          resource_type: "invoice",
          title: "Xero Invoice #2",
          excerpt: "open",
          source_url: null,
          author_or_sender: "Client B",
          occurred_at: "2026-12-01T00:00:00Z",
          metadata: {
            currency: "EUR",
            amountDecimal: 100,
            balanceDue: 100,
            status: "open",
            direction: "inflow",
            subType: "invoice",
            dueAt: "2026-12-20T00:00:00Z",
          },
        },
        {
          id: "bill-1",
          provider_id: "quickbooks",
          external_id: "qb-bill:1",
          resource_type: "invoice",
          title: "QB Bill #1",
          excerpt: "vendor",
          source_url: null,
          author_or_sender: "Cloud Host",
          occurred_at: "2026-12-02T00:00:00Z",
          metadata: {
            currency: "USD",
            amountDecimal: 200,
            balanceDue: 0,
            status: "paid",
            direction: "outflow",
            subType: "bill",
          },
        },
        {
          id: "sub-1",
          provider_id: "stripe",
          external_id: "sub:1",
          resource_type: "invoice",
          title: "Stripe Sub",
          excerpt: "active",
          source_url: null,
          author_or_sender: null,
          occurred_at: "2026-12-01T00:00:00Z",
          metadata: {
            currency: "USD",
            amountDecimal: 100,
            status: "active",
            direction: "inflow",
            subType: "subscription",
          },
        },
      ],
    });

    // Multi-currency preserved
    expect(res.totalsByCurrency.map((c) => c.currency).sort()).toEqual(["EUR", "USD"]);
    // Converted collective P&L: 500 + 100(sub) + 110(EUR->USD) = 710 inflow; 200 outflow; 510 net
    expect(res.convertedSummary?.grossInflow).toBe(710);
    expect(res.convertedSummary?.totalOutflow).toBe(200);
    expect(res.convertedSummary?.netCashflow).toBe(510);
    // MRR / ARR
    expect(res.mrrArr.mrr).toBe(100);
    expect(res.mrrArr.arr).toBe(1200);
    // 30d forecast = 110 (EUR upcoming) + 100 (MRR)
    expect(res.forecast.days30).toBe(210);
    // Overdue
    expect(res.overdueInvoices).toHaveLength(1);
    expect(res.overdueInvoices[0].daysOverdue).toBe(10);
  });
});
