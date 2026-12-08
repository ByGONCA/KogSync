import { convertToTargetCurrency } from "./fx";

export interface FinanceLedgerItemInput {
  id: string;
  provider_id: string;
  external_id: string;
  resource_type: string;
  title: string;
  excerpt: string;
  source_url: string | null;
  author_or_sender: string | null;
  occurred_at: string | null;
  metadata: unknown;
}

export interface ReconciliationRecordInput {
  primary_item_id: string;
  linked_item_id: string;
  match_reason: string;
  confidence: number;
  status: string;
}

export interface CurrencyTotals {
  currency: string;
  invoicedTotal: number;
  openBalance: number;
  settledVolume: number;
  orderVolume: number;
  payoutVolume: number;
}

export interface CurrencyPnl {
  currency: string;
  grossInflow: number;
  totalOutflow: number;
  netCashflow: number;
  profitMarginPct: number;
}

export interface OverdueInvoiceSummary {
  id: string;
  providerId: string;
  title: string;
  currency: string;
  balanceDue: number;
  dueAt: string;
  daysOverdue: number;
  sourceUrl: string | null;
}

export interface ReconciliationPair {
  primaryItemId: string;
  linkedItemId: string;
  matchReason: string;
  confidence: number;
  isManual: boolean;
}

export interface DailyRevenueEntry {
  date: string; // YYYY-MM-DD
  total: number;
  byProvider: Record<string, number>;
}

export interface FinanceAnalyticsResult {
  totalsByCurrency: CurrencyTotals[];
  pnlByCurrency: CurrencyPnl[];
  convertedSummary: {
    currency: string;
    grossInflow: number;
    totalOutflow: number;
    netCashflow: number;
    openBalance: number;
    profitMarginPct: number;
    unconvertedCurrencies: string[];
  } | null;
  mrrArr: {
    mrr: number;
    arr: number;
    activeSubscriptions: number;
    currency: string;
  };
  forecast: {
    currency: string;
    days30: number;
    days60: number;
    days90: number;
  };
  overdueInvoices: OverdueInvoiceSummary[];
  reconciliations: ReconciliationPair[];
  linkedItemIds: string[];
  dailyRevenue: DailyRevenueEntry[];
  volumeByProvider: Array<{ providerId: string; total: number }>;
  counts: {
    invoices: number;
    transactions: number;
    orders: number;
    total: number;
    reconciledDuplicates: number;
  };
}

function asMeta(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function asNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function getCurrency(meta: Record<string, unknown>): string | null {
  const raw = meta.currency;
  if (typeof raw === "string" && /^[A-Z]{3}$/.test(raw.toUpperCase())) {
    return raw.toUpperCase();
  }
  return null;
}

/**
 * Detects cross-provider overlapping records (e.g. Shopify order <-> Stripe/PayPal/Square payment,
 * or QuickBooks/Xero invoice <-> payment processor transaction) within +/-48h and exact amount+currency.
 */
export function detectReconciliations(
  items: FinanceLedgerItemInput[],
  existingLinks: ReconciliationRecordInput[]
): {
  pairs: ReconciliationPair[];
  linkedIds: Set<string>;
} {
  const ignoredPairs = new Set<string>();
  const pairs: ReconciliationPair[] = [];
  const linkedIds = new Set<string>();
  const visibleIds = new Set(items.map((i) => i.id));

  for (const link of existingLinks) {
    if (!visibleIds.has(link.primary_item_id) || !visibleIds.has(link.linked_item_id)) {
      continue;
    }
    const key = `${link.primary_item_id}:${link.linked_item_id}`;
    if (link.status === "ignored") {
      ignoredPairs.add(key);
    } else if (link.status === "linked") {
      pairs.push({
        primaryItemId: link.primary_item_id,
        linkedItemId: link.linked_item_id,
        matchReason: link.match_reason,
        confidence: link.confidence,
        isManual: true,
      });
      linkedIds.add(link.linked_item_id);
    }
  }

  const MAX_TIME_DIFF_MS = 48 * 60 * 60 * 1000;
  const primaryCandidates = items.filter(
    (i) => i.resource_type === "order" || i.resource_type === "invoice"
  );
  const txCandidates = items.filter((i) => i.resource_type === "transaction");

  for (const primary of primaryCandidates) {
    const pMeta = asMeta(primary.metadata);
    const pCur = getCurrency(pMeta);
    const pAmt = asNum(pMeta.amountDecimal);
    const pTime = primary.occurred_at ? Date.parse(primary.occurred_at) : NaN;
    if (!pCur || pAmt === null || pAmt <= 0 || Number.isNaN(pTime)) continue;

    for (const tx of txCandidates) {
      if (tx.provider_id === primary.provider_id) continue;
      if (linkedIds.has(tx.id)) continue;

      const pairKey = `${primary.id}:${tx.id}`;
      if (ignoredPairs.has(pairKey)) continue;

      const tMeta = asMeta(tx.metadata);
      const tCur = getCurrency(tMeta);
      const tAmt = asNum(tMeta.amountDecimal);
      const tTime = tx.occurred_at ? Date.parse(tx.occurred_at) : NaN;
      if (tCur !== pCur || tAmt === null || Number.isNaN(tTime)) continue;
      if (tMeta.subType === "payout" || tMeta.direction === "outflow") continue;

      const diffAmt = Math.abs(pAmt - tAmt);
      const diffTime = Math.abs(pTime - tTime);
      if (diffAmt <= 0.01 && diffTime <= MAX_TIME_DIFF_MS) {
        pairs.push({
          primaryItemId: primary.id,
          linkedItemId: tx.id,
          matchReason: `${primary.provider_id}_${primary.resource_type}_to_${tx.provider_id}_payment`,
          confidence: 0.92,
          isManual: false,
        });
        linkedIds.add(tx.id);
        break;
      }
    }
  }

  return { pairs, linkedIds };
}

export function computeFinanceAnalytics(params: {
  items: FinanceLedgerItemInput[];
  existingLinks: ReconciliationRecordInput[];
  primaryCurrency: string;
  fxRatesToPrimary: Record<string, number>;
  fxEnabled: boolean;
  nowMs?: number;
}): FinanceAnalyticsResult {
  const nowMs = params.nowMs ?? Date.now();
  const { pairs, linkedIds } = detectReconciliations(params.items, params.existingLinks);

  const currencyMap = new Map<string, CurrencyTotals>();
  const pnlMap = new Map<string, { inflow: number; outflow: number }>();
  const providerTotals = new Map<string, number>();
  const dailyMap = new Map<string, { total: number; byProvider: Record<string, number> }>();

  let invoices = 0;
  let transactions = 0;
  let orders = 0;
  let mrr = 0;
  let activeSubscriptions = 0;
  let forecast30 = 0;
  let forecast60 = 0;
  let forecast90 = 0;
  const overdueInvoices: OverdueInvoiceSummary[] = [];

  const ensureCur = (cur: string): CurrencyTotals => {
    let entry = currencyMap.get(cur);
    if (!entry) {
      entry = {
        currency: cur,
        invoicedTotal: 0,
        openBalance: 0,
        settledVolume: 0,
        orderVolume: 0,
        payoutVolume: 0,
      };
      currencyMap.set(cur, entry);
    }
    return entry;
  };

  const addPnl = (cur: string, inflowDelta: number, outflowDelta: number) => {
    const curPnl = pnlMap.get(cur) ?? { inflow: 0, outflow: 0 };
    curPnl.inflow = Number((curPnl.inflow + inflowDelta).toFixed(2));
    curPnl.outflow = Number((curPnl.outflow + outflowDelta).toFixed(2));
    pnlMap.set(cur, curPnl);
  };

  for (const item of params.items) {
    if (item.resource_type === "invoice") invoices += 1;
    else if (item.resource_type === "transaction") transactions += 1;
    else if (item.resource_type === "order") orders += 1;

    const meta = asMeta(item.metadata);
    const cur = getCurrency(meta);
    const amount = asNum(meta.amountDecimal);
    const balanceDue = asNum(meta.balanceDue);
    const subType = typeof meta.subType === "string" ? meta.subType : null;
    const status = typeof meta.status === "string" ? meta.status.toLowerCase() : "";
    const dueAt = typeof meta.dueAt === "string" ? meta.dueAt : null;

    // Overdue detection (even if currency conversion is off)
    if (
      item.resource_type === "invoice" &&
      subType !== "bill" &&
      balanceDue !== null &&
      balanceDue > 0 &&
      dueAt
    ) {
      const dueMs = Date.parse(dueAt);
      if (!Number.isNaN(dueMs) && dueMs < nowMs) {
        overdueInvoices.push({
          id: item.id,
          providerId: item.provider_id,
          title: item.title,
          currency: cur ?? params.primaryCurrency,
          balanceDue,
          dueAt,
          daysOverdue: Math.max(1, Math.floor((nowMs - dueMs) / (24 * 60 * 60 * 1000))),
          sourceUrl: item.source_url,
        });
      } else if (!Number.isNaN(dueMs) && dueMs >= nowMs) {
        const convertedDue = cur
          ? convertToTargetCurrency(
              balanceDue,
              cur,
              params.primaryCurrency,
              params.fxRatesToPrimary
            ) ?? (cur === params.primaryCurrency ? balanceDue : 0)
          : 0;
        const daysAhead = (dueMs - nowMs) / (24 * 60 * 60 * 1000);
        if (daysAhead <= 30) forecast30 += convertedDue;
        if (daysAhead <= 60) forecast60 += convertedDue;
        if (daysAhead <= 90) forecast90 += convertedDue;
      }
    }

    // MRR / ARR from active subscriptions
    if (subType === "subscription" && status === "active" && amount !== null && cur) {
      activeSubscriptions += 1;
      const convertedMrr =
        convertToTargetCurrency(amount, cur, params.primaryCurrency, params.fxRatesToPrimary) ??
        (cur === params.primaryCurrency ? amount : 0);
      mrr = Number((mrr + convertedMrr).toFixed(2));
    }

    // Skip linked duplicate records from collective totals & P&L
    if (linkedIds.has(item.id)) continue;
    if (!cur || amount === null) continue;

    const totals = ensureCur(cur);
    const addDailyInflow = (amt: number) => {
      if (!item.occurred_at || amt <= 0) return;
      const ms = Date.parse(item.occurred_at);
      if (Number.isNaN(ms)) return;
      const dateKey = new Date(ms).toISOString().slice(0, 10);
      const converted = params.fxEnabled
        ? convertToTargetCurrency(amt, cur, params.primaryCurrency, params.fxRatesToPrimary)
        : cur === params.primaryCurrency
          ? amt
          : amt;
      const val = converted ?? amt;
      const entry = dailyMap.get(dateKey) ?? { total: 0, byProvider: {} };
      entry.total = Number((entry.total + val).toFixed(2));
      entry.byProvider[item.provider_id] = Number(
        ((entry.byProvider[item.provider_id] ?? 0) + val).toFixed(2)
      );
      dailyMap.set(dateKey, entry);
    };

    if (item.resource_type === "invoice") {
      if (subType === "bill" || meta.direction === "outflow") {
        addPnl(cur, 0, Math.abs(amount));
      } else {
        totals.invoicedTotal = Number((totals.invoicedTotal + amount).toFixed(2));
        if (balanceDue !== null) {
          totals.openBalance = Number((totals.openBalance + Math.max(0, balanceDue)).toFixed(2));
        }
        addPnl(cur, Math.max(0, amount), 0);
        addDailyInflow(Math.max(0, amount));
        providerTotals.set(
          item.provider_id,
          Number(((providerTotals.get(item.provider_id) ?? 0) + Math.max(0, amount)).toFixed(2))
        );
      }
    } else if (item.resource_type === "order") {
      totals.orderVolume = Number((totals.orderVolume + Math.max(0, amount)).toFixed(2));
      addPnl(cur, Math.max(0, amount), 0);
      addDailyInflow(Math.max(0, amount));
      providerTotals.set(
        item.provider_id,
        Number(((providerTotals.get(item.provider_id) ?? 0) + Math.max(0, amount)).toFixed(2))
      );
    } else if (item.resource_type === "transaction") {
      if (subType === "payout") {
        totals.payoutVolume = Number((totals.payoutVolume + Math.abs(amount)).toFixed(2));
      } else if (amount < 0 || meta.direction === "outflow") {
        addPnl(cur, 0, Math.abs(amount));
      } else {
        totals.settledVolume = Number((totals.settledVolume + amount).toFixed(2));
        addPnl(cur, amount, 0);
        addDailyInflow(amount);
        providerTotals.set(
          item.provider_id,
          Number(((providerTotals.get(item.provider_id) ?? 0) + amount).toFixed(2))
        );
      }
    }
  }

  const pnlByCurrency: CurrencyPnl[] = Array.from(pnlMap.entries()).map(([currency, v]) => {
    const net = Number((v.inflow - v.outflow).toFixed(2));
    const margin = v.inflow > 0 ? Number(((net / v.inflow) * 100).toFixed(1)) : 0;
    return {
      currency,
      grossInflow: v.inflow,
      totalOutflow: v.outflow,
      netCashflow: net,
      profitMarginPct: margin,
    };
  });

  let convertedSummary: FinanceAnalyticsResult["convertedSummary"] = null;
  if (params.fxEnabled && pnlByCurrency.length > 0) {
    let convInflow = 0;
    let convOutflow = 0;
    let convOpen = 0;
    const unconverted: string[] = [];

    for (const row of pnlByCurrency) {
      const ci = convertToTargetCurrency(
        row.grossInflow,
        row.currency,
        params.primaryCurrency,
        params.fxRatesToPrimary
      );
      const co = convertToTargetCurrency(
        row.totalOutflow,
        row.currency,
        params.primaryCurrency,
        params.fxRatesToPrimary
      );
      if (ci === null || co === null) {
        unconverted.push(row.currency);
      } else {
        convInflow += ci;
        convOutflow += co;
      }
    }

    for (const tot of currencyMap.values()) {
      const cOpen = convertToTargetCurrency(
        tot.openBalance,
        tot.currency,
        params.primaryCurrency,
        params.fxRatesToPrimary
      );
      if (cOpen !== null) convOpen += cOpen;
    }

    const net = Number((convInflow - convOutflow).toFixed(2));
    convertedSummary = {
      currency: params.primaryCurrency,
      grossInflow: Number(convInflow.toFixed(2)),
      totalOutflow: Number(convOutflow.toFixed(2)),
      netCashflow: net,
      openBalance: Number(convOpen.toFixed(2)),
      profitMarginPct: convInflow > 0 ? Number(((net / convInflow) * 100).toFixed(1)) : 0,
      unconvertedCurrencies: unconverted,
    };
  }

  return {
    totalsByCurrency: Array.from(currencyMap.values()),
    pnlByCurrency,
    convertedSummary,
    mrrArr: {
      mrr,
      arr: Number((mrr * 12).toFixed(2)),
      activeSubscriptions,
      currency: params.primaryCurrency,
    },
    forecast: {
      currency: params.primaryCurrency,
      days30: Number((forecast30 + mrr).toFixed(2)),
      days60: Number((forecast60 + mrr * 2).toFixed(2)),
      days90: Number((forecast90 + mrr * 3).toFixed(2)),
    },
    overdueInvoices: overdueInvoices.sort((a, b) => b.daysOverdue - a.daysOverdue),
    reconciliations: pairs,
    linkedItemIds: Array.from(linkedIds),
    dailyRevenue: Array.from(dailyMap.entries())
      .map(([date, val]) => ({ date, total: val.total, byProvider: val.byProvider }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    volumeByProvider: Array.from(providerTotals.entries()).map(([providerId, total]) => ({
      providerId,
      total,
    })),
    counts: {
      invoices,
      transactions,
      orders,
      total: params.items.length,
      reconciledDuplicates: linkedIds.size,
    },
  };
}
