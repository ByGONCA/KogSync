"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Unlink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FastSpinner, ScrollReveal, ShimmerSkeleton } from "@/components/motion";
import { WidgetChartRenderer } from "@/components/dashboard/overview/WidgetChartRenderer";
import { WidgetStudioModal } from "@/components/dashboard/overview/WidgetStudioModal";
import { RevenueCalendarWidget } from "./RevenueCalendarWidget";
import type {
  FinanceSummaryWidgetData,
  MetricSnapshot,
  OverviewPayload,
  OverviewWidget,
  WidgetConfig,
  WidgetDataSource,
  WidgetType,
  WorkspaceOverviewStats,
} from "@/components/dashboard/overview/types";

interface FinanceProviderSummary {
  providerId: string;
  status: string;
  syncStatus: string;
  lastSyncedAt: string | null;
  syncedItemCount: number;
  lastSyncError: string | null;
  autoSyncEnabled?: boolean;
  environment: string;
}

interface FinanceItem {
  id: string;
  provider_id: string;
  external_id: string;
  resource_type: string;
  title: string;
  excerpt: string;
  source_url: string | null;
  author_or_sender: string | null;
  occurred_at: string | null;
  metadata: Record<string, unknown> | null;
}

interface FinanceSettings {
  primary_currency: string;
  show_multi_currency: boolean;
  default_range: "7D" | "30D" | "90D" | "1Y";
  monthly_revenue_target: number | null;
  fx_mode: "auto" | "manual" | "off";
  auto_sync_interval_minutes: 0 | 15 | 60 | 360 | 1440;
}

interface OverdueInvoiceItem {
  id: string;
  providerId: string;
  title: string;
  currency: string;
  balanceDue: number;
  dueAt: string;
  daysOverdue: number;
  sourceUrl: string | null;
}

interface ReconciliationPair {
  primaryItemId: string;
  linkedItemId: string;
  matchReason: string;
  confidence: number;
  isManual: boolean;
}

interface FinanceSummaryResponse extends FinanceSummaryWidgetData {
  providers: FinanceProviderSummary[];
  allowedProviders: string[];
  settings: FinanceSettings;
  convertedSummary: {
    currency: string;
    grossInflow: number;
    totalOutflow: number;
    netCashflow: number;
    openBalance: number;
    profitMarginPct: number;
    unconvertedCurrencies: string[];
  } | null;
  overdueInvoices: OverdueInvoiceItem[];
  reconciliations: ReconciliationPair[];
  linkedItemIds: string[];
  items: FinanceItem[];
  permissions: {
    canSync: boolean;
    canManageWidgets: boolean;
    canManageIntegrations: boolean;
  };
}

const PROVIDER_META: Record<string, { name: string; logo: string; darkInvert?: boolean }> = {
  stripe: { name: "Stripe", logo: "/Logos/stripe.svg" },
  paypal: { name: "PayPal", logo: "/Logos/paypal.svg" },
  square: { name: "Square", logo: "/Logos/square.svg", darkInvert: true },
  shopify: { name: "Shopify", logo: "/Logos/shopify.svg" },
  quickbooks: { name: "QuickBooks", logo: "/Logos/quickbooks.svg" },
  xero: { name: "Xero", logo: "/Logos/xero.svg" },
};

const SPAN_CLASS: Record<1 | 2 | 3 | 4, string> = {
  1: "lg:col-span-1",
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
};

const DEFAULT_STATS: WorkspaceOverviewStats = {
  member_count: 1,
  owner_count: 1,
  widget_count: 0,
  snapshot_count: 0,
  workspace_created_at: null,
};

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function FinanceView({ onCountChange }: { onCountChange?: (count: number) => void }) {
  const [summary, setSummary] = useState<FinanceSummaryResponse | null>(null);
  const [widgets, setWidgets] = useState<OverviewWidget[]>([]);
  const [snapshots, setSnapshots] = useState<MetricSnapshot[]>([]);
  const [stats, setStats] = useState<WorkspaceOverviewStats>(DEFAULT_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"all" | "invoice" | "transaction" | "order">("all");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [multiCurrencyView, setMultiCurrencyView] = useState<"both" | "native">("both");

  const [editWidgets, setEditWidgets] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [editingWidget, setEditingWidget] = useState<OverviewWidget | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const [primaryCurrency, setPrimaryCurrency] = useState("USD");
  const [showMultiCurrency, setShowMultiCurrency] = useState(true);
  const [fxMode, setFxMode] = useState<"auto" | "manual" | "off">("auto");
  const [autoSyncInterval, setAutoSyncInterval] = useState<0 | 15 | 60 | 360 | 1440>(60);
  const [monthlyTarget, setMonthlyTarget] = useState("");

  const loadFinance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [finRes, ovRes] = await Promise.all([
        fetch("/api/finance/summary", { cache: "no-store" }),
        fetch("/api/overview/widgets", { cache: "no-store" }),
      ]);

      if (!finRes.ok) {
        const body = await finRes.json().catch(() => ({}));
        throw new Error(body.error || `Failed to load finance (${finRes.status})`);
      }

      const finData = (await finRes.json()) as FinanceSummaryResponse;
      setSummary(finData);
      setPrimaryCurrency(finData.settings.primary_currency);
      setShowMultiCurrency(finData.settings.show_multi_currency);
      setFxMode(finData.settings.fx_mode ?? "auto");
      setAutoSyncInterval(finData.settings.auto_sync_interval_minutes ?? 60);
      setMonthlyTarget(
        finData.settings.monthly_revenue_target !== null
          ? String(finData.settings.monthly_revenue_target)
          : ""
      );
      onCountChange?.(finData.counts.invoices);

      if (ovRes.ok) {
        const ovData = (await ovRes.json()) as OverviewPayload;
        setWidgets(ovData.widgets ?? []);
        setSnapshots(ovData.snapshots ?? []);
        setStats(ovData.stats ?? DEFAULT_STATS);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load finance workspace");
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  const financeWidgets = useMemo(
    () =>
      widgets
        .filter((w) => (w.config?.category ?? "overview") === "finance")
        .sort((a, b) => a.position - b.position),
    [widgets]
  );

  const linkedSet = useMemo(() => new Set(summary?.linkedItemIds ?? []), [summary?.linkedItemIds]);
  const reconByLinkedId = useMemo(
    () => new Map((summary?.reconciliations ?? []).map((r) => [r.linkedItemId, r])),
    [summary?.reconciliations]
  );

  const filteredItems = useMemo(() => {
    const list = summary?.items ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((item) => {
      if (activeTab !== "all" && item.resource_type !== activeTab) return false;
      if (providerFilter !== "all" && item.provider_id !== providerFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.excerpt.toLowerCase().includes(q) ||
        (item.author_or_sender?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [summary?.items, activeTab, providerFilter, search]);

  const handleSyncProvider = async (providerId: string) => {
    setSyncingId(providerId);
    setActionError(null);
    try {
      const res = await fetch("/api/integrations/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setActionError(body.error || `Sync failed for ${providerId}`);
      }
      await loadFinance();
    } finally {
      setSyncingId(null);
    }
  };

  const handleUnlinkDuplicate = async (linkedItemId: string) => {
    const pair = reconByLinkedId.get(linkedItemId);
    if (!pair) return;
    setActionError(null);
    const res = await fetch("/api/finance/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        primaryItemId: pair.primaryItemId,
        linkedItemId: pair.linkedItemId,
        status: "ignored",
        matchReason: pair.matchReason,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setActionError(body.error || "Failed to update reconciliation link");
      return;
    }
    await loadFinance();
  };

  const handleExportCsv = () => {
    const headers = [
      "Provider",
      "Type",
      "Title",
      "Status",
      "Amount",
      "Currency",
      "Reconciled Duplicate",
      "Occurred At",
      "Details",
    ];
    const rows = filteredItems.map((item) => {
      const m = (item.metadata ?? {}) as Record<string, unknown>;
      return [
        item.provider_id,
        item.resource_type,
        item.title,
        typeof m.status === "string" ? m.status : "",
        typeof m.amountDecimal === "number" ? String(m.amountDecimal) : "",
        typeof m.currency === "string" ? m.currency : "",
        linkedSet.has(item.id) ? "yes" : "no",
        item.occurred_at ?? "",
        item.excerpt,
      ]
        .map((c) => escapeCsvCell(String(c)))
        .join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kogsync-finance-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveWidget = async (payload: {
    id?: string;
    title: string;
    subtitle: string | null;
    widget_type: WidgetType;
    data_source: WidgetDataSource;
    span: 1 | 2 | 3 | 4;
    config: WidgetConfig;
  }) => {
    const nextConfig: WidgetConfig = { ...payload.config, category: "finance" };
    const res = payload.id
      ? await fetch(`/api/overview/widgets/${payload.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, config: nextConfig }),
        })
      : await fetch("/api/overview/widgets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, config: nextConfig }),
        });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setActionError(body.error || "Failed to save widget");
      return;
    }
    await loadFinance();
  };

  const handleDeleteWidget = async (id: string) => {
    setWidgets((prev) => prev.filter((w) => w.id !== id));
    const res = await fetch(`/api/overview/widgets/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setActionError("Failed to delete widget");
      await loadFinance();
    }
  };

  const handleMoveWidget = async (id: string, dir: -1 | 1) => {
    const idx = financeWidgets.findIndex((w) => w.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= financeWidgets.length) return;
    const reordered = [...financeWidgets];
    [reordered[idx], reordered[swap]] = [reordered[swap], reordered[idx]];
    const otherWidgets = widgets.filter((w) => (w.config?.category ?? "overview") !== "finance");
    setWidgets([
      ...otherWidgets,
      ...reordered.map((w, i) => ({ ...w, position: i })),
    ]);
    await fetch("/api/overview/widgets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: [...otherWidgets, ...reordered].map((w) => w.id) }),
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setActionError(null);
    try {
      const res = await fetch("/api/finance/summary", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          primaryCurrency: primaryCurrency.trim().toUpperCase() || "USD",
          showMultiCurrency,
          fxMode,
          autoSyncIntervalMinutes: autoSyncInterval,
          monthlyRevenueTarget: monthlyTarget.trim() ? Number(monthlyTarget) : null,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setActionError(body.error || "Failed to save finance preferences");
        return;
      }
      setSettingsOpen(false);
      await loadFinance();
    } finally {
      setSavingSettings(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-[90%] max-w-6xl py-6 space-y-5">
        <ShimmerSkeleton className="h-10 w-64 rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <ShimmerSkeleton className="h-28 rounded-2xl" />
          <ShimmerSkeleton className="h-28 rounded-2xl" />
          <ShimmerSkeleton className="h-28 rounded-2xl" />
          <ShimmerSkeleton className="h-28 rounded-2xl" />
        </div>
        <ShimmerSkeleton className="h-72 rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto w-[90%] max-w-6xl py-10">
        <div className="surface-card rounded-2xl border border-rose-500/30 p-6 text-center space-y-3">
          <Receipt className="h-8 w-8 mx-auto text-rose-400" />
          <p className="text-sm font-medium text-fg-default">{error}</p>
          <Button variant="secondary" size="sm" onClick={loadFinance}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const visibleProviders = summary?.allowedProviders ?? [];
  const providerById = new Map((summary?.providers ?? []).map((p) => [p.providerId, p]));
  const currencyTotals = summary?.totalsByCurrency ?? [];
  const displayTotals =
    summary?.settings.show_multi_currency === false && currencyTotals.length > 0
      ? currencyTotals.filter((c) => c.currency === summary.settings.primary_currency).slice(0, 1)
      : currencyTotals;

  return (
    <div className="mx-auto w-[90%] max-w-6xl py-6 space-y-6">
      {/* Header */}
      <ScrollReveal className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-fg-default">
            Finance &amp; Invoices
          </h1>
          <p className="text-xs text-fg-subtle mt-0.5">
            Reconciled revenue, P&amp;L, recurring subscriptions, and cashflow forecasts across your providers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={multiCurrencyView === "both"}
            onClick={() =>
              setMultiCurrencyView((v) => (v === "both" ? "native" : "both"))
            }
          >
            {multiCurrencyView === "both" ? "Converted + Multi-Currency" : "Multi-Currency Only"}
          </Button>
          <Button variant="secondary" size="sm" onClick={handleExportCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5 mr-1.5" />
            Print / PDF
          </Button>
          {summary?.permissions.canManageWidgets && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setSettingsOpen((v) => !v)}>
                <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5" />
                Preferences
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setEditWidgets((v) => !v)}>
                <Settings2 className="h-3.5 w-3.5 mr-1.5" />
                {editWidgets ? "Done Editing" : "Customize Widgets"}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditingWidget(null);
                  setStudioOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Add Widget
              </Button>
            </>
          )}
        </div>
      </ScrollReveal>

      {actionError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-400">
          {actionError}
        </div>
      )}

      {/* Overdue Invoices Alert Banner */}
      {(summary?.overdueInvoices?.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-fg-default">
                {summary!.overdueInvoices.length} Overdue Invoice
                {summary!.overdueInvoices.length === 1 ? "" : "s"} Requiring Attention
              </p>
              <p className="text-[11px] text-fg-muted mt-0.5">
                {summary!.overdueInvoices
                  .slice(0, 3)
                  .map(
                    (o) =>
                      `${o.title} (${formatCurrency(o.balanceDue, o.currency)}, ${o.daysOverdue}d overdue)`
                  )
                  .join(" · ")}
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setActiveTab("invoice")}>
            Review Invoices
          </Button>
        </div>
      )}

      {/* Workspace Finance Preferences Drawer */}
      {settingsOpen && (
        <form
          onSubmit={handleSaveSettings}
          className="surface-card rounded-2xl border border-border-strong p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label htmlFor="fin-primary-currency" className="block text-[11px] font-medium text-fg-muted mb-1">
              Primary Currency
            </label>
            <input
              id="fin-primary-currency"
              type="text"
              maxLength={3}
              value={primaryCurrency}
              onChange={(e) => setPrimaryCurrency(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default"
            />
          </div>
          <div>
            <label htmlFor="fin-fx-mode" className="block text-[11px] font-medium text-fg-muted mb-1">
              FX Conversion
            </label>
            <select
              id="fin-fx-mode"
              value={fxMode}
              onChange={(e) => setFxMode(e.target.value as "auto" | "manual" | "off")}
              className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default"
            >
              <option value="auto">Auto Daily Rates</option>
              <option value="manual">Manual Rates</option>
              <option value="off">Off (Native Only)</option>
            </select>
          </div>
          <div>
            <label htmlFor="fin-autosync" className="block text-[11px] font-medium text-fg-muted mb-1">
              Auto-Sync Cadence
            </label>
            <select
              id="fin-autosync"
              value={autoSyncInterval}
              onChange={(e) =>
                setAutoSyncInterval(Number(e.target.value) as 0 | 15 | 60 | 360 | 1440)
              }
              className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default"
            >
              <option value={15}>Every 15 min</option>
              <option value={60}>Hourly</option>
              <option value={360}>Every 6 hours</option>
              <option value={1440}>Daily</option>
              <option value={0}>Manual / Webhooks Only</option>
            </select>
          </div>
          <div>
            <label htmlFor="fin-monthly-target" className="block text-[11px] font-medium text-fg-muted mb-1">
              Monthly Target
            </label>
            <input
              id="fin-monthly-target"
              type="number"
              min={0}
              step="0.01"
              placeholder="Optional"
              value={monthlyTarget}
              onChange={(e) => setMonthlyTarget(e.target.value)}
              className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 text-xs text-fg-default cursor-pointer">
              <input
                type="checkbox"
                checked={showMultiCurrency}
                onChange={(e) => setShowMultiCurrency(e.target.checked)}
                className="rounded border-border-subtle"
              />
              Show all currencies
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setSettingsOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingSettings}>
                {savingSettings ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Connected Financial Sources */}
      <ScrollReveal className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {visibleProviders.map((pid) => {
          const meta = PROVIDER_META[pid] ?? { name: pid, logo: "/Logos/webhooks.svg" };
          const state = providerById.get(pid);
          const isConnected = state?.status === "connected";
          const isSyncing = syncingId === pid || state?.syncStatus === "syncing";

          return (
            <div
              key={pid}
              className="surface-card rounded-2xl border border-border-subtle p-3 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={meta.logo}
                    alt={meta.name}
                    className={`h-5 w-5 object-contain shrink-0 ${meta.darkInvert ? "dark:invert" : ""}`}
                  />
                  <span className="text-xs font-medium text-fg-default truncate">{meta.name}</span>
                </div>
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    isConnected ? "bg-emerald-400" : "bg-zinc-500/50"
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-1 text-[10px] text-fg-subtle">
                <span className="truncate">
                  {isConnected ? `${state.syncedItemCount} items` : "Not connected"}
                </span>
                {isConnected && summary?.permissions.canSync ? (
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => handleSyncProvider(pid)}
                    className="inline-flex items-center gap-1 text-fg-muted hover:text-fg-default cursor-pointer"
                  >
                    {isSyncing ? <FastSpinner className="h-3 w-3" /> : <RefreshCw className="h-3 w-3" />}
                    <span>Sync</span>
                  </button>
                ) : (
                  <Link href="/settings/integrations" className="text-brand-primary hover:underline">
                    {isConnected ? "View" : "Connect"}
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </ScrollReveal>

      {/* Collective Converted P&L + MRR/ARR + Forecast Strip */}
      {multiCurrencyView === "both" && summary?.convertedSummary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="surface-card rounded-2xl border border-border-subtle p-4">
            <p className="text-[11px] text-fg-subtle">
              Collective Net Cashflow ({summary.convertedSummary.currency})
            </p>
            <p className="text-lg font-semibold text-emerald-500 dark:text-emerald-400 mt-1">
              {formatCurrency(summary.convertedSummary.netCashflow, summary.convertedSummary.currency)}
            </p>
            <p className="text-[10px] text-fg-subtle mt-0.5">
              {summary.convertedSummary.profitMarginPct}% margin · Inflow{" "}
              {formatCurrency(summary.convertedSummary.grossInflow, summary.convertedSummary.currency)}
            </p>
          </div>
          <div className="surface-card rounded-2xl border border-border-subtle p-4">
            <p className="text-[11px] text-fg-subtle">
              Outflows &amp; Bills ({summary.convertedSummary.currency})
            </p>
            <p className="text-lg font-semibold text-rose-500 dark:text-rose-400 mt-1">
              {formatCurrency(summary.convertedSummary.totalOutflow, summary.convertedSummary.currency)}
            </p>
            <p className="text-[10px] text-fg-subtle mt-0.5">
              Open balance:{" "}
              {formatCurrency(summary.convertedSummary.openBalance, summary.convertedSummary.currency)}
            </p>
          </div>
          <div className="surface-card rounded-2xl border border-border-subtle p-4">
            <p className="text-[11px] text-fg-subtle">
              Recurring MRR / ARR ({summary.mrrArr?.currency ?? "USD"})
            </p>
            <p className="text-lg font-semibold text-fg-default mt-1">
              {formatCurrency(summary.mrrArr?.mrr ?? 0, summary.mrrArr?.currency ?? "USD")}
              <span className="text-xs font-normal text-fg-subtle"> /mo</span>
            </p>
            <p className="text-[10px] text-fg-subtle mt-0.5">
              ARR {formatCurrency(summary.mrrArr?.arr ?? 0, summary.mrrArr?.currency ?? "USD")} ·{" "}
              {summary.mrrArr?.activeSubscriptions ?? 0} active subs
            </p>
          </div>
          <div className="surface-card rounded-2xl border border-border-subtle p-4">
            <p className="text-[11px] text-fg-subtle">
              Cashflow Forecast ({summary.forecast?.currency ?? "USD"})
            </p>
            <p className="text-lg font-semibold text-fg-default mt-1">
              {formatCurrency(summary.forecast?.days30 ?? 0, summary.forecast?.currency ?? "USD")}
              <span className="text-xs font-normal text-fg-subtle"> (30d)</span>
            </p>
            <p className="text-[10px] text-fg-subtle mt-0.5">
              60d {formatCurrency(summary.forecast?.days60 ?? 0, summary.forecast?.currency ?? "USD")} ·
              90d {formatCurrency(summary.forecast?.days90 ?? 0, summary.forecast?.currency ?? "USD")}
            </p>
          </div>
        </div>
      )}

      {/* Multi-Currency Native KPI Cards (Always Available) */}
      {displayTotals.length > 0 && (
        <div className="space-y-3">
          {displayTotals.map((ct) => (
            <div key={ct.currency} className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="surface-card rounded-2xl border border-border-subtle p-4">
                <p className="text-[11px] text-fg-subtle">Invoiced ({ct.currency})</p>
                <p className="text-lg font-semibold text-fg-default mt-1">
                  {formatCurrency(ct.invoicedTotal, ct.currency)}
                </p>
              </div>
              <div className="surface-card rounded-2xl border border-border-subtle p-4">
                <p className="text-[11px] text-fg-subtle">Open Balance ({ct.currency})</p>
                <p className="text-lg font-semibold text-amber-400 mt-1">
                  {formatCurrency(ct.openBalance, ct.currency)}
                </p>
              </div>
              <div className="surface-card rounded-2xl border border-border-subtle p-4">
                <p className="text-[11px] text-fg-subtle">Settled Volume ({ct.currency})</p>
                <p className="text-lg font-semibold text-emerald-400 mt-1">
                  {formatCurrency(ct.settledVolume, ct.currency)}
                </p>
              </div>
              <div className="surface-card rounded-2xl border border-border-subtle p-4">
                <p className="text-[11px] text-fg-subtle">Orders &amp; Payouts ({ct.currency})</p>
                <p className="text-lg font-semibold text-fg-default mt-1">
                  {formatCurrency(ct.orderVolume + ct.payoutVolume, ct.currency)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Customizable Financial Widgets */}
      {financeWidgets.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          {financeWidgets.map((w, idx) => {
            const spanClass = SPAN_CLASS[w.span] ?? "lg:col-span-2";
            return (
              <div
                key={w.id}
                className={`${spanClass} surface-card rounded-2xl border border-border-subtle p-4 flex flex-col gap-3`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-fg-default truncate">{w.title}</h3>
                    {w.subtitle && (
                      <p className="text-[11px] text-fg-subtle truncate">{w.subtitle}</p>
                    )}
                  </div>
                  {editWidgets && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveWidget(w.id, -1)}
                        className="p-1 rounded-lg hover:bg-elevated text-fg-muted disabled:opacity-30 cursor-pointer"
                        title="Move left"
                        aria-label={`Move ${w.title} left`}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === financeWidgets.length - 1}
                        onClick={() => handleMoveWidget(w.id, 1)}
                        className="p-1 rounded-lg hover:bg-elevated text-fg-muted disabled:opacity-30 cursor-pointer"
                        title="Move right"
                        aria-label={`Move ${w.title} right`}
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingWidget(w);
                          setStudioOpen(true);
                        }}
                        className="p-1 rounded-lg hover:bg-elevated text-fg-muted cursor-pointer"
                        title="Edit widget"
                        aria-label={`Edit ${w.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteWidget(w.id)}
                        className="p-1 rounded-lg hover:bg-rose-500/10 text-rose-400 cursor-pointer"
                        title="Remove widget"
                        aria-label={`Remove ${w.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <WidgetChartRenderer
                  widget={w}
                  snapshots={snapshots}
                  stats={stats}
                  financeData={summary}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Revenue Calendar */}
      <div className="surface-card rounded-2xl border border-border-subtle p-4">
        <RevenueCalendarWidget
          dailyRevenue={summary?.dailyRevenue ?? []}
          currency={summary?.settings.primary_currency ?? "USD"}
        />
      </div>

      {/* Filterable Financial Ledger */}
      <div className="surface-card rounded-2xl border border-border-subtle overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-4 py-3 print:hidden">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Financial ledger filter">
            {(
              [
                { id: "all", label: `All (${summary?.counts.total ?? 0})` },
                { id: "invoice", label: `Invoices (${summary?.counts.invoices ?? 0})` },
                { id: "transaction", label: `Transactions (${summary?.counts.transactions ?? 0})` },
                { id: "order", label: `Orders (${summary?.counts.orders ?? 0})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-brand-primary/15 text-brand-primary border border-brand-primary/40"
                    : "text-fg-muted hover:text-fg-default"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by financial provider"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="rounded-xl border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs text-fg-default"
            >
              <option value="all">All Providers</option>
              {visibleProviders.map((pid) => (
                <option key={pid} value={pid}>
                  {PROVIDER_META[pid]?.name ?? pid}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                aria-label="Search financial ledger"
                type="text"
                placeholder="Search ledger..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="rounded-xl border border-border-subtle bg-elevated pl-8 pr-3 py-1.5 text-xs text-fg-default w-44 sm:w-56"
              />
            </div>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Receipt className="h-7 w-7 mx-auto text-fg-subtle" />
            <p className="text-sm font-medium text-fg-default">No financial records yet</p>
            <p className="text-xs text-fg-subtle max-w-md mx-auto">
              Connect Stripe, PayPal, Square, Shopify, QuickBooks, or Xero in{" "}
              <Link href="/settings/integrations" className="text-brand-primary hover:underline">
                Integrations
              </Link>{" "}
              and run a sync to populate your ledger.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border-subtle">
            {filteredItems.map((item) => {
              const meta = PROVIDER_META[item.provider_id];
              const m = (item.metadata ?? {}) as Record<string, unknown>;
              const amountDec = typeof m.amountDecimal === "number" ? m.amountDecimal : null;
              const cur = typeof m.currency === "string" ? m.currency : "USD";
              const status = typeof m.status === "string" ? m.status : null;
              const isLinkedDuplicate = linkedSet.has(item.id);

              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-elevated/40"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {meta && (
                      <img
                        src={meta.logo}
                        alt={meta.name}
                        className={`h-5 w-5 object-contain shrink-0 ${meta.darkInvert ? "dark:invert" : ""}`}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-medium text-fg-default truncate">{item.title}</p>
                        {isLinkedDuplicate && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-600 dark:text-sky-300 shrink-0">
                            <Link2 className="h-2.5 w-2.5" />
                            Reconciled
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-fg-subtle truncate">{item.excerpt}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {isLinkedDuplicate && summary?.permissions.canSync && (
                      <button
                        type="button"
                        onClick={() => handleUnlinkDuplicate(item.id)}
                        className="text-fg-subtle hover:text-fg-default p-1 cursor-pointer"
                        title="Unlink duplicate"
                        aria-label={`Unlink ${item.title}`}
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {status && (
                      <span className="rounded-lg border border-border-subtle bg-elevated px-2 py-0.5 text-[10px] font-medium uppercase text-fg-muted">
                        {status}
                      </span>
                    )}
                    {amountDec !== null && (
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          isLinkedDuplicate ? "line-through text-fg-subtle" : "text-fg-default"
                        }`}
                      >
                        {formatCurrency(amountDec, cur)}
                      </span>
                    )}
                    {item.occurred_at && (
                      <span className="hidden sm:inline text-[11px] text-fg-subtle">
                        {new Date(item.occurred_at).toLocaleDateString()}
                      </span>
                    )}
                    {item.source_url && (
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-fg-subtle hover:text-fg-default"
                        title="Open in provider"
                        aria-label={`Open ${item.title} in provider`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <WidgetStudioModal
        key={editingWidget?.id ?? (studioOpen ? "new-finance" : "closed")}
        open={studioOpen}
        editingWidget={editingWidget}
        defaultCategory="finance"
        overviewTabs={[
          { id: "finance", label: "Finance & Invoices" },
          { id: "overview", label: "Overview" },
        ]}
        snapshots={snapshots}
        stats={stats}
        financeData={summary}
        onClose={() => {
          setStudioOpen(false);
          setEditingWidget(null);
        }}
        onSave={handleSaveWidget}
      />
    </div>
  );
}
