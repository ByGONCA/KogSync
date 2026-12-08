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

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA",
  "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);

function minorToDecimal(amount: number | undefined, currency: string | undefined): number | null {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  const cur = (currency || "USD").toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(cur)) return Math.round(amount);
  return Number((amount / 100).toFixed(2));
}

function formatMinorAmount(amount: number | undefined, currency: string | undefined): string {
  const dec = minorToDecimal(amount, currency);
  if (dec === null) return "";
  const cur = (currency || "USD").toUpperCase();
  return ZERO_DECIMAL_CURRENCIES.has(cur) ? `${dec} ${cur}` : `${dec.toFixed(2)} ${cur}`;
}

function isSandboxEnv(ctx: ProviderSyncContext, envFlag: string | undefined): boolean {
  const cfg = (ctx.config.environment || "").trim().toLowerCase();
  if (cfg === "sandbox") return true;
  if (cfg === "live") return false;
  return envFlag === "true";
}

// ── Stripe ──────────────────────────────────────────────────────────────────
export async function syncStripe(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const [invoicesRes, txRes, subsRes, payoutsRes] = await Promise.allSettled([
    fetchIntegrationJson<{
      data?: Array<{
        id?: string;
        number?: string | null;
        status?: string | null;
        amount_due?: number;
        amount_remaining?: number;
        currency?: string;
        created?: number;
        due_date?: number | null;
        customer_name?: string | null;
        customer_email?: string | null;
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
    fetchIntegrationJson<{
      data?: Array<{
        id?: string;
        status?: string;
        created?: number;
        currency?: string;
        items?: {
          data?: Array<{
            price?: { unit_amount?: number | null; currency?: string | null; recurring?: { interval?: string } | null };
          }>;
        };
      }>;
    }>(`${STRIPE_ORIGIN}/v1/subscriptions?limit=15`, {
      providerName: "Stripe",
      accessToken: ctx.accessToken,
      allowedOrigins: [STRIPE_ORIGIN],
    }),
    fetchIntegrationJson<{
      data?: Array<{
        id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        created?: number;
        arrival_date?: number;
      }>;
    }>(`${STRIPE_ORIGIN}/v1/payouts?limit=15`, {
      providerName: "Stripe",
      accessToken: ctx.accessToken,
      allowedOrigins: [STRIPE_ORIGIN],
    }),
  ]);

  if (invoicesRes.status === "rejected" && txRes.status === "rejected") {
    throw invoicesRes.reason;
  }

  const items: NormalizedIntegrationItem[] = [];
  const warnings: string[] = [];

  if (invoicesRes.status === "fulfilled") {
    for (const inv of invoicesRes.value.data ?? []) {
      if (!inv.id) continue;
      const cur = (inv.currency || "USD").toUpperCase();
      const amt = formatMinorAmount(inv.amount_due, cur);
      const counterparty = inv.customer_name || inv.customer_email || null;
      items.push({
        externalId: `inv:${inv.id}`,
        resourceType: "invoice",
        title: stripHtmlToText(`Stripe Invoice ${inv.number || inv.id}`, 500),
        excerpt: stripHtmlToText(
          `${inv.status || "open"}${amt ? ` · ${amt}` : ""}${counterparty ? ` · ${counterparty}` : ""}`,
          1200
        ),
        sourceUrl: sanitizeSourceUrl(inv.hosted_invoice_url),
        authorOrSender: counterparty ? stripHtmlToText(counterparty, 320) : null,
        occurredAt:
          typeof inv.created === "number" && inv.created > 0
            ? new Date(inv.created * 1000).toISOString()
            : null,
        visibility: "workspace",
        metadata: {
          status: inv.status ?? "open",
          currency: cur,
          amountMinor: typeof inv.amount_due === "number" ? inv.amount_due : null,
          amountDecimal: minorToDecimal(inv.amount_due, cur),
          balanceDue: minorToDecimal(inv.amount_remaining ?? (inv.status === "paid" ? 0 : inv.amount_due), cur),
          direction: "inflow",
          subType: "invoice",
          dueAt:
            typeof inv.due_date === "number" && inv.due_date > 0
              ? new Date(inv.due_date * 1000).toISOString()
              : null,
          counterparty,
        },
      });
    }
  } else {
    warnings.push("invoices");
  }

  if (txRes.status === "fulfilled") {
    for (const tx of txRes.value.data ?? []) {
      if (!tx.id) continue;
      const cur = (tx.currency || "USD").toUpperCase();
      const amt = formatMinorAmount(tx.amount, cur);
      const isOutflow = typeof tx.amount === "number" && tx.amount < 0;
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
        sourceUrl: sanitizeSourceUrl("https://dashboard.stripe.com/balance/overview"),
        authorOrSender: null,
        occurredAt:
          typeof tx.created === "number" && tx.created > 0
            ? new Date(tx.created * 1000).toISOString()
            : null,
        visibility: "workspace",
        metadata: {
          type: tx.type ?? null,
          status: tx.status ?? "available",
          currency: cur,
          amountMinor: typeof tx.amount === "number" ? tx.amount : null,
          amountDecimal: minorToDecimal(tx.amount, cur),
          direction: isOutflow ? "outflow" : "inflow",
          subType: "payment",
        },
      });
    }
  } else {
    warnings.push("balance transactions");
  }

  if (subsRes.status === "fulfilled") {
    for (const sub of subsRes.value.data ?? []) {
      if (!sub.id) continue;
      const firstPrice = sub.items?.data?.[0]?.price;
      const cur = (firstPrice?.currency || sub.currency || "USD").toUpperCase();
      const minor = firstPrice?.unit_amount ?? undefined;
      const amt = formatMinorAmount(minor, cur);
      const interval = firstPrice?.recurring?.interval;
      items.push({
        externalId: `sub:${sub.id}`,
        resourceType: "invoice",
        title: stripHtmlToText(`Stripe Subscription ${sub.id}`, 500),
        excerpt: stripHtmlToText(
          `${sub.status || "active"}${amt ? ` · ${amt}${interval ? `/${interval}` : ""}` : ""}`,
          1200
        ),
        sourceUrl: sanitizeSourceUrl(`https://dashboard.stripe.com/subscriptions/${encodeURIComponent(sub.id)}`),
        authorOrSender: null,
        occurredAt:
          typeof sub.created === "number" && sub.created > 0
            ? new Date(sub.created * 1000).toISOString()
            : null,
        visibility: "workspace",
        metadata: {
          status: sub.status ?? "active",
          currency: cur,
          amountMinor: typeof minor === "number" ? minor : null,
          amountDecimal: minorToDecimal(minor, cur),
          direction: "inflow",
          subType: "subscription",
        },
      });
    }
  }

  if (payoutsRes.status === "fulfilled") {
    for (const po of payoutsRes.value.data ?? []) {
      if (!po.id) continue;
      const cur = (po.currency || "USD").toUpperCase();
      const amt = formatMinorAmount(po.amount, cur);
      items.push({
        externalId: `po:${po.id}`,
        resourceType: "transaction",
        title: stripHtmlToText(`Stripe Payout ${po.id}`, 500),
        excerpt: stripHtmlToText(`${po.status || "paid"}${amt ? ` · ${amt}` : ""}`, 1200),
        sourceUrl: sanitizeSourceUrl(`https://dashboard.stripe.com/payouts/${encodeURIComponent(po.id)}`),
        authorOrSender: null,
        occurredAt:
          typeof po.created === "number" && po.created > 0
            ? new Date(po.created * 1000).toISOString()
            : null,
        visibility: "workspace",
        metadata: {
          status: po.status ?? "paid",
          currency: cur,
          amountMinor: typeof po.amount === "number" ? po.amount : null,
          amountDecimal: minorToDecimal(po.amount, cur),
          direction: "outflow",
          subType: "payout",
        },
      });
    }
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning:
      warnings.length > 0
        ? `Partial Stripe sync: key lacked permission for ${warnings.join(", ")}.`
        : undefined,
  };
}

// ── PayPal ──────────────────────────────────────────────────────────────────
export async function syncPayPal(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const baseOrigin = isSandboxEnv(ctx, process.env.PAYPAL_SANDBOX)
    ? "https://api-m.sandbox.paypal.com"
    : "https://api-m.paypal.com";

  const end = new Date();
  const start = new Date(end.getTime() - 29 * 24 * 60 * 60 * 1000);
  const items: NormalizedIntegrationItem[] = [];
  let permissionWarning: string | undefined;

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
      const cur = (info.transaction_amount?.currency_code || "USD").toUpperCase();
      const valNum = info.transaction_amount?.value ? Number(info.transaction_amount.value) : null;
      const amt = valNum !== null && Number.isFinite(valNum) ? `${valNum.toFixed(2)} ${cur}` : "";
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
        metadata: {
          status: info.transaction_status === "S" ? "paid" : (info.transaction_status ?? "pending"),
          currency: cur,
          amountDecimal: valNum !== null && Number.isFinite(valNum) ? valNum : null,
          direction: valNum !== null && valNum < 0 ? "outflow" : "inflow",
          subType: "payment",
        },
      });
    }

    const invRes = await fetchIntegrationJson<{
      items?: Array<{
        id?: string;
        status?: string;
        detail?: {
          invoice_number?: string;
          invoice_date?: string;
          currency_code?: string;
          payment_term?: { due_date?: string };
        };
        amount?: { currency_code?: string; value?: string };
        due_amount?: { currency_code?: string; value?: string };
      }>;
    }>(`${baseOrigin}/v2/invoicing/invoices?page_size=15`, {
      providerName: "PayPal",
      accessToken: ctx.accessToken,
      allowedOrigins: [baseOrigin],
    }).catch(() => null);

    for (const inv of invRes?.items ?? []) {
      if (!inv.id) continue;
      const cur = (inv.amount?.currency_code || inv.detail?.currency_code || "USD").toUpperCase();
      const valNum = inv.amount?.value ? Number(inv.amount.value) : null;
      const dueNum = inv.due_amount?.value ? Number(inv.due_amount.value) : null;
      items.push({
        externalId: `pp-inv:${inv.id}`,
        resourceType: "invoice",
        title: stripHtmlToText(
          `PayPal Invoice ${inv.detail?.invoice_number || inv.id}`,
          500
        ),
        excerpt: stripHtmlToText(
          `${inv.status || "SENT"}${valNum !== null ? ` · ${valNum.toFixed(2)} ${cur}` : ""}`,
          1200
        ),
        sourceUrl: "https://www.paypal.com/invoice/manage",
        authorOrSender: null,
        occurredAt: inv.detail?.invoice_date ?? null,
        visibility: "workspace",
        metadata: {
          status: (inv.status || "open").toLowerCase(),
          currency: cur,
          amountDecimal: valNum !== null && Number.isFinite(valNum) ? valNum : null,
          balanceDue: dueNum !== null && Number.isFinite(dueNum) ? dueNum : null,
          direction: "inflow",
          subType: "invoice",
          dueAt: inv.detail?.payment_term?.due_date ?? null,
        },
      });
    }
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
          metadata: { subType: "identity" },
        });
      }
      permissionWarning =
        "Synced PayPal identity; transaction history requires the PayPal Transaction Search scope.";
    } else {
      throw err;
    }
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning: permissionWarning,
  };
}

// ── Square ──────────────────────────────────────────────────────────────────
export async function syncSquare(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const squareOrigin = isSandboxEnv(ctx, undefined)
    ? "https://connect.squareupsandbox.com"
    : "https://connect.squareup.com";

  const [paymentsRes, locationsRes] = await Promise.allSettled([
    fetchIntegrationJson<{
      payments?: Array<{
        id?: string;
        status?: string;
        created_at?: string;
        receipt_url?: string;
        amount_money?: { amount?: number; currency?: string };
      }>;
    }>(`${squareOrigin}/v2/payments?limit=20`, {
      providerName: "Square",
      accessToken: ctx.accessToken,
      allowedOrigins: [squareOrigin],
      headers: { "Square-Version": "2024-11-20" },
    }),
    fetchIntegrationJson<{
      locations?: Array<{ id?: string; name?: string }>;
    }>(`${squareOrigin}/v2/locations`, {
      providerName: "Square",
      accessToken: ctx.accessToken,
      allowedOrigins: [squareOrigin],
      headers: { "Square-Version": "2024-11-20" },
    }),
  ]);

  if (paymentsRes.status === "rejected") {
    throw paymentsRes.reason;
  }

  const items: NormalizedIntegrationItem[] = [];
  const warnings: string[] = [];

  for (const p of paymentsRes.value.payments ?? []) {
    if (!p.id) continue;
    const cur = (p.amount_money?.currency || "USD").toUpperCase();
    const amt = formatMinorAmount(p.amount_money?.amount, cur);
    items.push({
      externalId: `sq:${p.id}`,
      resourceType: "transaction",
      title: stripHtmlToText(`Square Payment ${p.id}`, 500),
      excerpt: stripHtmlToText(`${p.status || "COMPLETED"}${amt ? ` · ${amt}` : ""}`, 1200),
      sourceUrl: sanitizeSourceUrl(p.receipt_url),
      authorOrSender: null,
      occurredAt: p.created_at ?? null,
      visibility: "workspace",
      metadata: {
        status: (p.status || "completed").toLowerCase(),
        currency: cur,
        amountMinor: typeof p.amount_money?.amount === "number" ? p.amount_money.amount : null,
        amountDecimal: minorToDecimal(p.amount_money?.amount, cur),
        direction: "inflow",
        subType: "payment",
      },
    });
  }

  const primaryLocationId =
    locationsRes.status === "fulfilled" ? locationsRes.value.locations?.[0]?.id : undefined;

  if (primaryLocationId) {
    const invRes = await fetchIntegrationJson<{
      invoices?: Array<{
        id?: string;
        invoice_number?: string;
        status?: string;
        created_at?: string;
        public_url?: string;
        payment_requests?: Array<{
          computed_amount_money?: { amount?: number; currency?: string };
          due_date?: string;
        }>;
      }>;
    }>(`${squareOrigin}/v2/invoices?location_id=${encodeURIComponent(primaryLocationId)}&limit=15`, {
      providerName: "Square",
      accessToken: ctx.accessToken,
      allowedOrigins: [squareOrigin],
      headers: { "Square-Version": "2024-11-20" },
    }).catch(() => {
      warnings.push("invoices");
      return null;
    });

    for (const inv of invRes?.invoices ?? []) {
      if (!inv.id) continue;
      const req0 = inv.payment_requests?.[0];
      const cur = (req0?.computed_amount_money?.currency || "USD").toUpperCase();
      const amt = formatMinorAmount(req0?.computed_amount_money?.amount, cur);
      items.push({
        externalId: `sq-inv:${inv.id}`,
        resourceType: "invoice",
        title: stripHtmlToText(`Square Invoice ${inv.invoice_number || inv.id}`, 500),
        excerpt: stripHtmlToText(`${inv.status || "UNPAID"}${amt ? ` · ${amt}` : ""}`, 1200),
        sourceUrl: sanitizeSourceUrl(inv.public_url),
        authorOrSender: null,
        occurredAt: inv.created_at ?? null,
        visibility: "workspace",
        metadata: {
          status: (inv.status || "open").toLowerCase(),
          currency: cur,
          amountMinor:
            typeof req0?.computed_amount_money?.amount === "number"
              ? req0.computed_amount_money.amount
              : null,
          amountDecimal: minorToDecimal(req0?.computed_amount_money?.amount, cur),
          direction: "inflow",
          subType: "invoice",
          dueAt: req0?.due_date ?? null,
        },
      });
    }
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning:
      warnings.length > 0
        ? `Partial Square sync: reconnect to grant ${warnings.join(", ")} scope.`
        : undefined,
  };
}
