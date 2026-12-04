import { beforeEach, describe, expect, it, vi } from "vitest";
import { IntegrationApiError } from "@/lib/integrations/http";

const mockFetchJson = vi.fn();

vi.mock("@/lib/integrations/http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/integrations/http")>();
  return {
    ...actual,
    fetchIntegrationJson: (...args: unknown[]) => mockFetchJson(...args),
  };
});

import { syncPayPal, syncSquare, syncStripe } from "@/lib/integrations/providers/finance";
import { syncQuickBooks } from "@/lib/integrations/providers/commerce_accounting";

describe("Finance & Accounting Sync Adapters", () => {
  beforeEach(() => {
    mockFetchJson.mockReset();
  });

  it("syncStripe populates structured metadata for invoices, transactions, subscriptions, and payouts", async () => {
    mockFetchJson
      .mockResolvedValueOnce({
        data: [
          {
            id: "in_123",
            number: "INV-001",
            status: "open",
            amount_due: 25050,
            amount_remaining: 25050,
            currency: "usd",
            created: 1733000000,
            customer_name: "Acme Corp",
          },
        ],
      })
      .mockResolvedValueOnce({
        data: [
          {
            id: "txn_1",
            type: "charge",
            amount: 10000,
            currency: "usd",
            status: "available",
            created: 1733000100,
          },
        ],
      })
      .mockResolvedValueOnce({
        data: [
          {
            id: "sub_1",
            status: "active",
            created: 1733000200,
            items: { data: [{ price: { unit_amount: 4900, currency: "usd", recurring: { interval: "month" } } }] },
          },
        ],
      })
      .mockResolvedValueOnce({
        data: [
          {
            id: "po_1",
            amount: 15000,
            currency: "usd",
            status: "paid",
            created: 1733000300,
          },
        ],
      });

    const res = await syncStripe({ accessToken: "rk_test_123", cursor: null, config: {} });
    expect(res.items).toHaveLength(4);
    expect(res.items[0].metadata).toMatchObject({
      currency: "USD",
      amountMinor: 25050,
      amountDecimal: 250.5,
      balanceDue: 250.5,
      status: "open",
      subType: "invoice",
      counterparty: "Acme Corp",
    });
    expect(res.items[3].metadata).toMatchObject({
      subType: "payout",
      direction: "outflow",
      amountDecimal: 150,
    });
  });

  it("syncPayPal uses per-workspace sandbox origin and falls back cleanly on 403", async () => {
    mockFetchJson
      .mockRejectedValueOnce(
        new IntegrationApiError({
          message: "Forbidden",
          status: 403,
          providerName: "PayPal",
          permissionDenied: true,
        })
      )
      .mockResolvedValueOnce({ user_id: "pp_u1", name: "Sandbox Merchant" });

    const res = await syncPayPal({
      accessToken: "pp-token",
      cursor: null,
      config: { environment: "sandbox" },
    });

    expect(mockFetchJson.mock.calls[0][0]).toContain("https://api-m.sandbox.paypal.com");
    expect(res.items[0].externalId).toBe("pp-user:pp_u1");
    expect(res.partialWarning).toContain("Transaction Search");
  });

  it("syncSquare uses sandbox endpoint when configured per-workspace", async () => {
    mockFetchJson
      .mockResolvedValueOnce({
        payments: [
          {
            id: "sq_p1",
            status: "COMPLETED",
            created_at: "2026-12-01T10:00:00Z",
            amount_money: { amount: 4200, currency: "USD" },
          },
        ],
      })
      .mockResolvedValueOnce({ locations: [] });

    const res = await syncSquare({
      accessToken: "sq-token",
      cursor: null,
      config: { environment: "sandbox" },
    });

    expect(mockFetchJson.mock.calls[0][0]).toContain("https://connect.squareupsandbox.com");
    expect(res.items[0].metadata).toMatchObject({
      amountDecimal: 42,
      currency: "USD",
      subType: "payment",
    });
  });

  it("syncQuickBooks respects per-workspace sandbox and syncs invoices, payments, and bills", async () => {
    mockFetchJson
      .mockResolvedValueOnce({
        QueryResponse: {
          Invoice: [
            {
              Id: "10",
              DocNumber: "1001",
              TotalAmt: 500,
              Balance: 125,
              CurrencyRef: { value: "USD" },
              CustomerRef: { name: "Client A" },
            },
          ],
        },
      })
      .mockResolvedValueOnce({ QueryResponse: { Payment: [] } })
      .mockResolvedValueOnce({ QueryResponse: { Bill: [] } });

    const res = await syncQuickBooks({
      accessToken: "qb-token",
      cursor: null,
      config: { realmId: "913035000000", environment: "sandbox" },
    });

    expect(mockFetchJson.mock.calls[0][0]).toContain("https://sandbox-quickbooks.api.intuit.com");
    expect(res.items[0].metadata).toMatchObject({
      amountDecimal: 500,
      balanceDue: 125,
      status: "open",
      counterparty: "Client A",
    });
  });
});
