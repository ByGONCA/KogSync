import {
  fetchIntegrationJson,
  IntegrationApiError,
  sanitizeSourceUrl,
  stripHtmlToText,
} from "@/lib/integrations/http";
import type {
  NormalizedIntegrationItem,
  ProviderSyncContext,
  SyncBatchResult,
} from "@/lib/integrations/types";

const STRIPE_ORIGIN = "https://api.stripe.com";
const SQUARE_ORIGIN = "https://connect.squareup.com";

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA",
  "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);

function formatMinorAmount(amount: number | undefined, currency: string | undefined): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "";
  const cur = (currency || "usd").toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(cur)) {
    return `${Math.round(amount)} ${cur}`;
  }
  return `${(amount / 100).toFixed(2)} ${cur}`;
}

// ── Stripe ──────────────────────────────────────────────────────────────────
export async function syncStripe(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const [invoicesRes, txRes] = await Promise.all([
    fetchIntegrationJson<{
      data?: Array<{
        id?: string;
        number?: string | null;
        status?: string | null;
        amount_due?: number;
        currency?: string;
        created?: number;
        hosted_invoice_url?: string | null;
      }>;
    }>(`${STRIPE_ORIGIN}/v1/invoices?limit=15`, {
      providerName: "Stripe",
      accessToken: ctx.accessToken,
      allowedOrigins: [STRIPE_ORIGIN],
    }),
    fetchIntegrationJson<{
      data?: Array<{
        id?: string;
        type?: string;
        amount?: number;
        currency?: string;
        status?: string;
        created?: number;
        description?: string | null;
      }>;
    }>(`${STRIPE_ORIGIN}/v1/balance_transactions?limit=15`, {
      providerName: "Stripe",
      accessToken: ctx.accessToken,
      allowedOrigins: [STRIPE_ORIGIN],
    }),
  ]);

  const items: NormalizedIntegrationItem[] = [];
  for (const inv of invoicesRes.data ?? []) {
    if (!inv.id) continue;
    const amt = formatMinorAmount(inv.amount_due, inv.currency);
    items.push({
      externalId: `inv:${inv.id}`,
      resourceType: "invoice",
      title: stripHtmlToText(`Stripe Invoice ${inv.number || inv.id}`, 500),
      excerpt: stripHtmlToText(`${inv.status || "open"}${amt ? ` · ${amt}` : ""}`, 1200),
      sourceUrl: sanitizeSourceUrl(inv.hosted_invoice_url),
      authorOrSender: null,
      occurredAt:
        typeof inv.created === "number" && inv.created > 0
          ? new Date(inv.created * 1000).toISOString()
          : null,
      visibility: "workspace",
      metadata: { status: inv.status ?? null, currency: inv.currency ?? null },
    });
  }

  for (const tx of txRes.data ?? []) {
    if (!tx.id) continue;
    const amt = formatMinorAmount(tx.amount, tx.currency);
    items.push({
      externalId: `txn:${tx.id}`,
      resourceType: "transaction",
      title: stripHtmlToText(`Stripe ${tx.type || "transaction"} (${tx.id})`, 500),
      excerpt: stripHtmlToText(
        `${tx.status || "available"}${amt ? ` · ${amt}` : ""}${
          tx.description ? ` · ${tx.description}` : ""
        }`,
        1200
      ),
      sourceUrl: sanitizeSourceUrl(`https://dashboard.stripe.com/balance/overview`),
      authorOrSender: null,
      occurredAt:
        typeof tx.created === "number" && tx.created > 0
          ? new Date(tx.created * 1000).toISOString()
          : null,
      visibility: "workspace",
      metadata: { type: tx.type ?? null, currency: tx.currency ?? null },
    });
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── PayPal ──────────────────────────────────────────────────────────────────
export async function syncPayPal(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const baseOrigin =
    process.env.PAYPAL_SANDBOX === "true"
      ? "https://api-m.sandbox.paypal.com"
      : "https://api-m.paypal.com";

  const end = new Date();
  const start = new Date(end.getTime() - 29 * 24 * 60 * 60 * 1000);
  const items: NormalizedIntegrationItem[] = [];

  try {
    const txRes = await fetchIntegrationJson<{
      transaction_details?: Array<{
        transaction_info?: {
          transaction_id?: string;
          transaction_status?: string;
          transaction_initiation_date?: string;
          transaction_amount?: { currency_code?: string; value?: string };
          transaction_subject?: string;
        };
      }>;
    }>(
      `${baseOrigin}/v1/reporting/transactions?start_date=${encodeURIComponent(
        start.toISOString()
      )}&end_date=${encodeURIComponent(end.toISOString())}&page_size=20`,
      {
        providerName: "PayPal",
        accessToken: ctx.accessToken,
        allowedOrigins: [baseOrigin],
      }
    );

    for (const entry of txRes.transaction_details ?? []) {
      const info = entry.transaction_info;
      if (!info?.transaction_id) continue;
      const amt = info.transaction_amount
        ? `${info.transaction_amount.value || "0"} ${info.transaction_amount.currency_code || "USD"}`
        : "";
      items.push({
        externalId: `pp:${info.transaction_id}`,
        resourceType: "transaction",
        title: stripHtmlToText(info.transaction_subject || `PayPal ${info.transaction_id}`, 500),
        excerpt: stripHtmlToText(
          `${info.transaction_status || "S"}${amt ? ` · ${amt}` : ""}`,
          1200
        ),
        sourceUrl: "https://www.paypal.com/activity",
        authorOrSender: null,
        occurredAt: info.transaction_initiation_date ?? null,
        visibility: "workspace",
        metadata: { status: info.transaction_status ?? null },
      });
    }

    return { items, deletedExternalIds: [], nextCursor: null };
  } catch (err) {
    if (err instanceof IntegrationApiError && err.permissionDenied) {
      const user = await fetchIntegrationJson<{ user_id?: string; name?: string }>(
        `${baseOrigin}/v1/identity/oauth2/userinfo?schema=paypalv1.1`,
        { providerName: "PayPal", accessToken: ctx.accessToken, allowedOrigins: [baseOrigin] }
      );
      if (user.user_id || user.name) {
        items.push({
          externalId: `pp-user:${user.user_id || user.name}`,
          resourceType: "transaction",
          title: stripHtmlToText(`PayPal: ${user.name || user.user_id}`, 500),
          excerpt: "Connected PayPal merchant identity",
          sourceUrl: "https://www.paypal.com/",
          authorOrSender: user.name ? stripHtmlToText(user.name, 320) : null,
          occurredAt: null,
          visibility: "owner_only",
          metadata: {},
        });
      }
      return {
        items,
        deletedExternalIds: [],
        nextCursor: null,
        partialWarning:
          "Synced PayPal identity; transaction history requires the PayPal Transaction Search scope.",
      };
    }
    throw err;
  }
}

// ── Square ──────────────────────────────────────────────────────────────────
export async function syncSquare(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const res = await fetchIntegrationJson<{
    payments?: Array<{
      id?: string;
      status?: string;
      created_at?: string;
      receipt_url?: string;
      amount_money?: { amount?: number; currency?: string };
    }>;
  }>(`${SQUARE_ORIGIN}/v2/payments?limit=20`, {
    providerName: "Square",
    accessToken: ctx.accessToken,
    allowedOrigins: [SQUARE_ORIGIN],
    headers: { "Square-Version": "2024-11-20" },
  });

  const items: NormalizedIntegrationItem[] = [];
  for (const p of res.payments ?? []) {
    if (!p.id) continue;
    const amt = formatMinorAmount(p.amount_money?.amount, p.amount_money?.currency);
    items.push({
      externalId: `sq:${p.id}`,
      resourceType: "transaction",
      title: stripHtmlToText(`Square Payment ${p.id}`, 500),
      excerpt: stripHtmlToText(`${p.status || "COMPLETED"}${amt ? ` · ${amt}` : ""}`, 1200),
      sourceUrl: sanitizeSourceUrl(p.receipt_url),
      authorOrSender: null,
      occurredAt: p.created_at ?? null,
      visibility: "workspace",
      metadata: { status: p.status ?? null, currency: p.amount_money?.currency ?? null },
    });
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}
