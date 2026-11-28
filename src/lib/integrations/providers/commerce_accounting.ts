import {
  fetchIntegrationJson,
  IntegrationApiError,
  sanitizeSourceUrl,
  stripHtmlToText,
} from "@/lib/integrations/http";
import { isValidShopifyDomain } from "@/lib/integrations/oauth";
import type {
  NormalizedIntegrationItem,
  ProviderSyncContext,
  SyncBatchResult,
} from "@/lib/integrations/types";

const XERO_AUTH_ORIGIN = "https://api.xero.com";

// ── Shopify ─────────────────────────────────────────────────────────────────
export async function syncShopify(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const domain = (ctx.config.shopDomain || "").trim().toLowerCase();
  if (!domain || !isValidShopifyDomain(domain)) {
    throw new IntegrationApiError({
      message: "A valid *.myshopify.com domain is required.",
      status: 400,
      providerName: "Shopify",
    });
  }

  const origin = `https://${domain}`;
  const [ordersRes, productsRes] = await Promise.all([
    fetchIntegrationJson<{
      orders?: Array<{
        id?: number;
        name?: string;
        financial_status?: string;
        fulfillment_status?: string | null;
        total_price?: string;
        currency?: string;
        updated_at?: string;
        created_at?: string;
      }>;
    }>(`${origin}/admin/api/2025-01/orders.json?status=any&limit=15`, {
      providerName: "Shopify",
      accessToken: "",
      allowedOrigins: [origin],
      useSafeOutboundFetch: true,
      headers: { "X-Shopify-Access-Token": ctx.accessToken },
    }),
    fetchIntegrationJson<{
      products?: Array<{
        id?: number;
        title?: string;
        status?: string;
        product_type?: string;
        updated_at?: string;
        handle?: string;
      }>;
    }>(`${origin}/admin/api/2025-01/products.json?limit=15`, {
      providerName: "Shopify",
      accessToken: "",
      allowedOrigins: [origin],
      useSafeOutboundFetch: true,
      headers: { "X-Shopify-Access-Token": ctx.accessToken },
    }),
  ]);

  const items: NormalizedIntegrationItem[] = [];
  for (const o of ordersRes.orders ?? []) {
    if (!o.id) continue;
    items.push({
      externalId: `order:${o.id}`,
      resourceType: "order",
      title: stripHtmlToText(`Order ${o.name || o.id}`, 500),
      excerpt: stripHtmlToText(
        `${o.financial_status || "pending"} · ${o.total_price || "0.00"} ${o.currency || ""}`,
        1200
      ),
      sourceUrl: sanitizeSourceUrl(`${origin}/admin/orders/${encodeURIComponent(String(o.id))}`),
      authorOrSender: null,
      occurredAt: o.updated_at ?? o.created_at ?? null,
      visibility: "workspace",
      metadata: {
        financialStatus: o.financial_status ?? null,
        fulfillmentStatus: o.fulfillment_status ?? null,
      },
    });
  }

  for (const p of productsRes.products ?? []) {
    if (!p.id) continue;
    items.push({
      externalId: `product:${p.id}`,
      resourceType: "document",
      title: stripHtmlToText(p.title || `Product ${p.id}`, 500),
      excerpt: stripHtmlToText(
        `${p.status || "active"}${p.product_type ? ` · ${p.product_type}` : ""}`,
        1200
      ),
      sourceUrl: sanitizeSourceUrl(`${origin}/admin/products/${encodeURIComponent(String(p.id))}`),
      authorOrSender: null,
      occurredAt: p.updated_at ?? null,
      visibility: "workspace",
      metadata: { status: p.status ?? null },
    });
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── QuickBooks Online ───────────────────────────────────────────────────────
export async function syncQuickBooks(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const realmId = (ctx.config.realmId || "").trim();
  if (!realmId || !/^[a-zA-Z0-9_-]{4,64}$/.test(realmId)) {
    throw new IntegrationApiError({
      message: "Missing or invalid QuickBooks Company ID (realmId). Please reconnect.",
      status: 400,
      providerName: "QuickBooks",
      reconnectRequired: true,
    });
  }

  const baseOrigin =
    process.env.QUICKBOOKS_SANDBOX === "true"
      ? "https://sandbox-quickbooks.api.intuit.com"
      : "https://quickbooks.api.intuit.com";

  const sqlQuery =
    "SELECT Id, DocNumber, TotalAmt, Balance, TxnDate, CurrencyRef, MetaData FROM Invoice ORDERBY MetaData.LastUpdatedTime DESC MAXRESULTS 20";
  const res = await fetchIntegrationJson<{
    QueryResponse?: {
      Invoice?: Array<{
        Id?: string;
        DocNumber?: string;
        TotalAmt?: number;
        Balance?: number;
        TxnDate?: string;
        CurrencyRef?: { value?: string };
        MetaData?: { LastUpdatedTime?: string };
      }>;
    };
  }>(
    `${baseOrigin}/v3/company/${encodeURIComponent(realmId)}/query?query=${encodeURIComponent(
      sqlQuery
    )}`,
    {
      providerName: "QuickBooks",
      accessToken: ctx.accessToken,
      allowedOrigins: [baseOrigin],
    }
  );

  const items: NormalizedIntegrationItem[] = [];
  for (const inv of res.QueryResponse?.Invoice ?? []) {
    if (!inv.Id) continue;
    const cur = inv.CurrencyRef?.value || "USD";
    items.push({
      externalId: `qb:${realmId}:${inv.Id}`,
      resourceType: "invoice",
      title: stripHtmlToText(`QuickBooks Invoice ${inv.DocNumber || inv.Id}`, 500),
      excerpt: stripHtmlToText(
        `Total: ${inv.TotalAmt ?? 0} ${cur} · Balance: ${inv.Balance ?? 0} ${cur}`,
        1200
      ),
      sourceUrl: "https://qbo.intuit.com/app/invoices",
      authorOrSender: null,
      occurredAt: inv.MetaData?.LastUpdatedTime ?? inv.TxnDate ?? null,
      visibility: "workspace",
      metadata: { realmId, currency: cur },
    });
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── Xero ────────────────────────────────────────────────────────────────────
export async function syncXero(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const connections = await fetchIntegrationJson<
    Array<{ tenantId?: string; tenantName?: string }>
  >(`${XERO_AUTH_ORIGIN}/connections`, {
    providerName: "Xero",
    accessToken: ctx.accessToken,
    allowedOrigins: [XERO_AUTH_ORIGIN],
  });

  const tenant = Array.isArray(connections) ? connections.find((c) => c.tenantId) : undefined;
  if (!tenant?.tenantId) {
    throw new IntegrationApiError({
      message: "No Xero organization authorized. Please reconnect.",
      status: 403,
      providerName: "Xero",
      permissionDenied: true,
    });
  }

  const invoicesRes = await fetchIntegrationJson<{
    Invoices?: Array<{
      InvoiceID?: string;
      InvoiceNumber?: string;
      Status?: string;
      Total?: number;
      CurrencyCode?: string;
      UpdatedDateUTC?: string;
      DateString?: string;
    }>;
  }>(`${XERO_AUTH_ORIGIN}/api.xro/2.0/Invoices?page=1&order=UpdatedDateUTC%20DESC`, {
    providerName: "Xero",
    accessToken: ctx.accessToken,
    allowedOrigins: [XERO_AUTH_ORIGIN],
    headers: { "Xero-tenant-id": tenant.tenantId },
  });

  const items: NormalizedIntegrationItem[] = [];
  for (const inv of (invoicesRes.Invoices ?? []).slice(0, 20)) {
    if (!inv.InvoiceID) continue;
    items.push({
      externalId: `xero:${inv.InvoiceID}`,
      resourceType: "invoice",
      title: stripHtmlToText(`Xero Invoice ${inv.InvoiceNumber || inv.InvoiceID}`, 500),
      excerpt: stripHtmlToText(
        `${inv.Status || "AUTHORISED"} · ${inv.Total ?? 0} ${inv.CurrencyCode || ""}`,
        1200
      ),
      sourceUrl: "https://go.xero.com/AccountsReceivable/Search.aspx",
      authorOrSender: null,
      occurredAt: inv.UpdatedDateUTC ?? inv.DateString ?? null,
      visibility: "workspace",
      metadata: { tenantName: tenant.tenantName ?? null, status: inv.Status ?? null },
    });
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}
