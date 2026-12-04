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

function isSandboxEnv(ctx: ProviderSyncContext, envFlag: string | undefined): boolean {
  const cfg = (ctx.config.environment || "").trim().toLowerCase();
  if (cfg === "sandbox") return true;
  if (cfg === "live") return false;
  return envFlag === "true";
}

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
  const [ordersRes, productsRes, customersRes] = await Promise.allSettled([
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
        customer?: { first_name?: string; last_name?: string; email?: string };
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
    fetchIntegrationJson<{
      customers?: Array<{
        id?: number;
        first_name?: string;
        last_name?: string;
        email?: string;
        orders_count?: number;
        total_spent?: string;
        currency?: string;
        updated_at?: string;
      }>;
    }>(`${origin}/admin/api/2025-01/customers.json?limit=15`, {
      providerName: "Shopify",
      accessToken: "",
      allowedOrigins: [origin],
      useSafeOutboundFetch: true,
      headers: { "X-Shopify-Access-Token": ctx.accessToken },
    }),
  ]);

  if (ordersRes.status === "rejected" && productsRes.status === "rejected") {
    throw ordersRes.reason;
  }

  const items: NormalizedIntegrationItem[] = [];
  const warnings: string[] = [];

  if (ordersRes.status === "fulfilled") {
    for (const o of ordersRes.value.orders ?? []) {
      if (!o.id) continue;
      const cur = (o.currency || "USD").toUpperCase();
      const totalNum = o.total_price ? Number(o.total_price) : null;
      const customerName = o.customer
        ? [o.customer.first_name, o.customer.last_name].filter(Boolean).join(" ") || o.customer.email || null
        : null;
      items.push({
        externalId: `order:${o.id}`,
        resourceType: "order",
        title: stripHtmlToText(`Order ${o.name || o.id}`, 500),
        excerpt: stripHtmlToText(
          `${o.financial_status || "pending"} · ${o.total_price || "0.00"} ${cur}${
            customerName ? ` · ${customerName}` : ""
          }`,
          1200
        ),
        sourceUrl: sanitizeSourceUrl(`${origin}/admin/orders/${encodeURIComponent(String(o.id))}`),
        authorOrSender: customerName ? stripHtmlToText(customerName, 320) : null,
        occurredAt: o.updated_at ?? o.created_at ?? null,
        visibility: "workspace",
        metadata: {
          status: (o.financial_status || "pending").toLowerCase(),
          financialStatus: o.financial_status ?? null,
          fulfillmentStatus: o.fulfillment_status ?? null,
          currency: cur,
          amountDecimal: totalNum !== null && Number.isFinite(totalNum) ? totalNum : null,
          direction: "inflow",
          subType: "order",
          counterparty: customerName,
        },
      });
    }
  }

  if (productsRes.status === "fulfilled") {
    for (const p of productsRes.value.products ?? []) {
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
        metadata: { status: p.status ?? null, subType: "product" },
      });
    }
  }

  if (customersRes.status === "fulfilled") {
    for (const c of customersRes.value.customers ?? []) {
      if (!c.id) continue;
      const name = [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || `Customer ${c.id}`;
      const cur = (c.currency || "USD").toUpperCase();
      const spent = c.total_spent ? Number(c.total_spent) : null;
      items.push({
        externalId: `customer:${c.id}`,
        resourceType: "document",
        title: stripHtmlToText(`Customer: ${name}`, 500),
        excerpt: stripHtmlToText(
          `${c.orders_count ?? 0} orders${spent !== null ? ` · Total spent ${spent.toFixed(2)} ${cur}` : ""}`,
          1200
        ),
        sourceUrl: sanitizeSourceUrl(`${origin}/admin/customers/${encodeURIComponent(String(c.id))}`),
        authorOrSender: stripHtmlToText(name, 320),
        occurredAt: c.updated_at ?? null,
        visibility: "workspace",
        metadata: {
          currency: cur,
          amountDecimal: spent !== null && Number.isFinite(spent) ? spent : null,
          subType: "contact",
          counterparty: name,
        },
      });
    }
  } else {
    warnings.push("customers");
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning:
      warnings.length > 0
        ? `Partial Shopify sync: reconnect to grant ${warnings.join(", ")} scope.`
        : undefined,
  };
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

  const baseOrigin = isSandboxEnv(ctx, process.env.QUICKBOOKS_SANDBOX)
    ? "https://sandbox-quickbooks.api.intuit.com"
    : "https://quickbooks.api.intuit.com";

  const invQuery =
    "SELECT Id, DocNumber, TotalAmt, Balance, TxnDate, DueDate, CustomerRef, CurrencyRef, MetaData FROM Invoice ORDERBY MetaData.LastUpdatedTime DESC MAXRESULTS 20";
  const payQuery =
    "SELECT Id, TotalAmt, TxnDate, CustomerRef, CurrencyRef, MetaData FROM Payment ORDERBY MetaData.LastUpdatedTime DESC MAXRESULTS 15";
  const billQuery =
    "SELECT Id, DocNumber, TotalAmt, Balance, TxnDate, DueDate, VendorRef, CurrencyRef, MetaData FROM Bill ORDERBY MetaData.LastUpdatedTime DESC MAXRESULTS 15";

  const [invRes, payRes, billRes] = await Promise.allSettled([
    fetchIntegrationJson<{
      QueryResponse?: {
        Invoice?: Array<{
          Id?: string;
          DocNumber?: string;
          TotalAmt?: number;
          Balance?: number;
          TxnDate?: string;
          DueDate?: string;
          CustomerRef?: { name?: string };
          CurrencyRef?: { value?: string };
          MetaData?: { LastUpdatedTime?: string };
        }>;
      };
    }>(`${baseOrigin}/v3/company/${encodeURIComponent(realmId)}/query?query=${encodeURIComponent(invQuery)}`, {
      providerName: "QuickBooks",
      accessToken: ctx.accessToken,
      allowedOrigins: [baseOrigin],
    }),
    fetchIntegrationJson<{
      QueryResponse?: {
        Payment?: Array<{
          Id?: string;
          TotalAmt?: number;
          TxnDate?: string;
          CustomerRef?: { name?: string };
          CurrencyRef?: { value?: string };
          MetaData?: { LastUpdatedTime?: string };
        }>;
      };
    }>(`${baseOrigin}/v3/company/${encodeURIComponent(realmId)}/query?query=${encodeURIComponent(payQuery)}`, {
      providerName: "QuickBooks",
      accessToken: ctx.accessToken,
      allowedOrigins: [baseOrigin],
    }),
    fetchIntegrationJson<{
      QueryResponse?: {
        Bill?: Array<{
          Id?: string;
          DocNumber?: string;
          TotalAmt?: number;
          Balance?: number;
          TxnDate?: string;
          DueDate?: string;
          VendorRef?: { name?: string };
          CurrencyRef?: { value?: string };
          MetaData?: { LastUpdatedTime?: string };
        }>;
      };
    }>(`${baseOrigin}/v3/company/${encodeURIComponent(realmId)}/query?query=${encodeURIComponent(billQuery)}`, {
      providerName: "QuickBooks",
      accessToken: ctx.accessToken,
      allowedOrigins: [baseOrigin],
    }),
  ]);

  if (invRes.status === "rejected") {
    throw invRes.reason;
  }

  const items: NormalizedIntegrationItem[] = [];
  for (const inv of invRes.value.QueryResponse?.Invoice ?? []) {
    if (!inv.Id) continue;
    const cur = (inv.CurrencyRef?.value || "USD").toUpperCase();
    const balance = typeof inv.Balance === "number" ? inv.Balance : 0;
    const status = balance <= 0 ? "paid" : "open";
    const counterparty = inv.CustomerRef?.name || null;
    items.push({
      externalId: `qb:${realmId}:${inv.Id}`,
      resourceType: "invoice",
      title: stripHtmlToText(`QuickBooks Invoice ${inv.DocNumber || inv.Id}`, 500),
      excerpt: stripHtmlToText(
        `Total: ${inv.TotalAmt ?? 0} ${cur} · Balance: ${balance} ${cur}${
          counterparty ? ` · ${counterparty}` : ""
        }`,
        1200
      ),
      sourceUrl: "https://qbo.intuit.com/app/invoices",
      authorOrSender: counterparty ? stripHtmlToText(counterparty, 320) : null,
      occurredAt: inv.MetaData?.LastUpdatedTime ?? inv.TxnDate ?? null,
      visibility: "workspace",
      metadata: {
        realmId,
        currency: cur,
        amountDecimal: typeof inv.TotalAmt === "number" ? inv.TotalAmt : null,
        balanceDue: balance,
        status,
        direction: "inflow",
        subType: "invoice",
        dueAt: inv.DueDate ?? null,
        counterparty,
      },
    });
  }

  if (payRes.status === "fulfilled") {
    for (const pay of payRes.value.QueryResponse?.Payment ?? []) {
      if (!pay.Id) continue;
      const cur = (pay.CurrencyRef?.value || "USD").toUpperCase();
      const counterparty = pay.CustomerRef?.name || null;
      items.push({
        externalId: `qb-pay:${realmId}:${pay.Id}`,
        resourceType: "transaction",
        title: stripHtmlToText(`QuickBooks Payment ${pay.Id}`, 500),
        excerpt: stripHtmlToText(
          `Received ${pay.TotalAmt ?? 0} ${cur}${counterparty ? ` from ${counterparty}` : ""}`,
          1200
        ),
        sourceUrl: "https://qbo.intuit.com/app/sales",
        authorOrSender: counterparty ? stripHtmlToText(counterparty, 320) : null,
        occurredAt: pay.MetaData?.LastUpdatedTime ?? pay.TxnDate ?? null,
        visibility: "workspace",
        metadata: {
          realmId,
          currency: cur,
          amountDecimal: typeof pay.TotalAmt === "number" ? pay.TotalAmt : null,
          status: "paid",
          direction: "inflow",
          subType: "payment",
          counterparty,
        },
      });
    }
  }

  if (billRes.status === "fulfilled") {
    for (const bill of billRes.value.QueryResponse?.Bill ?? []) {
      if (!bill.Id) continue;
      const cur = (bill.CurrencyRef?.value || "USD").toUpperCase();
      const balance = typeof bill.Balance === "number" ? bill.Balance : 0;
      const counterparty = bill.VendorRef?.name || null;
      items.push({
        externalId: `qb-bill:${realmId}:${bill.Id}`,
        resourceType: "invoice",
        title: stripHtmlToText(`QuickBooks Bill ${bill.DocNumber || bill.Id}`, 500),
        excerpt: stripHtmlToText(
          `Total: ${bill.TotalAmt ?? 0} ${cur} · Balance: ${balance} ${cur}${
            counterparty ? ` · ${counterparty}` : ""
          }`,
          1200
        ),
        sourceUrl: "https://qbo.intuit.com/app/bills",
        authorOrSender: counterparty ? stripHtmlToText(counterparty, 320) : null,
        occurredAt: bill.MetaData?.LastUpdatedTime ?? bill.TxnDate ?? null,
        visibility: "workspace",
        metadata: {
          realmId,
          currency: cur,
          amountDecimal: typeof bill.TotalAmt === "number" ? bill.TotalAmt : null,
          balanceDue: balance,
          status: balance <= 0 ? "paid" : "open",
          direction: "outflow",
          subType: "bill",
          dueAt: bill.DueDate ?? null,
          counterparty,
        },
      });
    }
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

  const xeroHeaders = { "Xero-tenant-id": tenant.tenantId };
  const [invoicesRes, contactsRes] = await Promise.allSettled([
    fetchIntegrationJson<{
      Invoices?: Array<{
        InvoiceID?: string;
        InvoiceNumber?: string;
        Type?: string;
        Status?: string;
        Total?: number;
        AmountDue?: number;
        CurrencyCode?: string;
        UpdatedDateUTC?: string;
        DateString?: string;
        DueDateString?: string;
        Contact?: { Name?: string };
      }>;
    }>(`${XERO_AUTH_ORIGIN}/api.xro/2.0/Invoices?page=1&order=UpdatedDateUTC%20DESC`, {
      providerName: "Xero",
      accessToken: ctx.accessToken,
      allowedOrigins: [XERO_AUTH_ORIGIN],
      headers: xeroHeaders,
    }),
    fetchIntegrationJson<{
      Contacts?: Array<{
        ContactID?: string;
        Name?: string;
        EmailAddress?: string;
        IsCustomer?: boolean;
        IsSupplier?: boolean;
        UpdatedDateUTC?: string;
      }>;
    }>(`${XERO_AUTH_ORIGIN}/api.xro/2.0/Contacts?page=1`, {
      providerName: "Xero",
      accessToken: ctx.accessToken,
      allowedOrigins: [XERO_AUTH_ORIGIN],
      headers: xeroHeaders,
    }),
  ]);

  if (invoicesRes.status === "rejected") {
    throw invoicesRes.reason;
  }

  const items: NormalizedIntegrationItem[] = [];
  const warnings: string[] = [];

  for (const inv of (invoicesRes.value.Invoices ?? []).slice(0, 20)) {
    if (!inv.InvoiceID) continue;
    const cur = (inv.CurrencyCode || "USD").toUpperCase();
    const counterparty = inv.Contact?.Name || null;
    const isPayable = inv.Type === "ACCPAY";
    items.push({
      externalId: `xero:${inv.InvoiceID}`,
      resourceType: "invoice",
      title: stripHtmlToText(`Xero Invoice ${inv.InvoiceNumber || inv.InvoiceID}`, 500),
      excerpt: stripHtmlToText(
        `${inv.Status || "AUTHORISED"} · ${inv.Total ?? 0} ${cur}${
          counterparty ? ` · ${counterparty}` : ""
        }`,
        1200
      ),
      sourceUrl: "https://go.xero.com/AccountsReceivable/Search.aspx",
      authorOrSender: counterparty ? stripHtmlToText(counterparty, 320) : null,
      occurredAt: inv.UpdatedDateUTC ?? inv.DateString ?? null,
      visibility: "workspace",
      metadata: {
        tenantName: tenant.tenantName ?? null,
        status: (inv.Status || "open").toLowerCase(),
        currency: cur,
        amountDecimal: typeof inv.Total === "number" ? inv.Total : null,
        balanceDue: typeof inv.AmountDue === "number" ? inv.AmountDue : null,
        direction: isPayable ? "outflow" : "inflow",
        subType: isPayable ? "bill" : "invoice",
        dueAt: inv.DueDateString ?? null,
        counterparty,
      },
    });
  }

  if (contactsRes.status === "fulfilled") {
    for (const c of (contactsRes.value.Contacts ?? []).slice(0, 15)) {
      if (!c.ContactID || !c.Name) continue;
      items.push({
        externalId: `xero-contact:${c.ContactID}`,
        resourceType: "document",
        title: stripHtmlToText(`Xero Contact: ${c.Name}`, 500),
        excerpt: stripHtmlToText(
          `${c.IsCustomer ? "Customer" : c.IsSupplier ? "Supplier" : "Contact"}${
            c.EmailAddress ? ` · ${c.EmailAddress}` : ""
          }`,
          1200
        ),
        sourceUrl: "https://go.xero.com/Contacts",
        authorOrSender: stripHtmlToText(c.Name, 320),
        occurredAt: c.UpdatedDateUTC ?? null,
        visibility: "workspace",
        metadata: { subType: "contact", counterparty: c.Name },
      });
    }
  } else {
    warnings.push("contacts");
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning:
      warnings.length > 0
        ? `Partial Xero sync: reconnect to grant ${warnings.join(", ")} scope.`
        : undefined,
  };
}
