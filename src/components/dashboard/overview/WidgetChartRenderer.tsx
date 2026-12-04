"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Plug, Plus } from "lucide-react";
import { ChartReveal } from "@/components/motion";
import { RevenueCalendarWidget } from "@/components/dashboard/finance/RevenueCalendarWidget";
import { INTEGRATION_CATALOG } from "@/lib/integrations/catalog";
import {
  WIDGET_ACCENT_HEX,
  WIDGET_ACCENT_PALETTE,
  type FinanceSummaryWidgetData,
  type MetricSnapshot,
  type OverviewRange,
  type OverviewWidget,
  type WidgetAccent,
  type WidgetConfig,
  type WidgetSeries,
  type WorkspaceConnectedIntegration,
  type WorkspaceLiveMetrics,
  type WorkspaceOverviewStats,
} from "./types";

interface WidgetChartRendererProps {
  widget: OverviewWidget;
  snapshots: MetricSnapshot[];
  stats: WorkspaceOverviewStats;
  rangeOverride?: OverviewRange;
  financeData?: FinanceSummaryWidgetData | null;
  liveMetrics?: WorkspaceLiveMetrics | null;
}

export function resolveWidgetIntegrationLogos(
  widget: OverviewWidget,
  financeData?: FinanceSummaryWidgetData | null,
  liveMetrics?: WorkspaceLiveMetrics | null
): WorkspaceConnectedIntegration[] {
  const catalogById = new Map(INTEGRATION_CATALOG.map((c) => [c.id, c]));
  const toLogo = (providerId: string): WorkspaceConnectedIntegration | null => {
    const cat = catalogById.get(providerId);
    if (!cat) return null;
    return {
      providerId: cat.id,
      name: cat.name,
      logoSrc: cat.logoSrc,
      darkInvert: cat.darkInvert,
      category: cat.category,
      itemCount: 0,
    };
  };

  // 1. Explicit providerId / providerIds configured on the widget
  const explicitIds: string[] = [];
  if (typeof widget.config?.providerId === "string" && widget.config.providerId.trim()) {
    explicitIds.push(widget.config.providerId.trim());
  }
  if (Array.isArray(widget.config?.providerIds)) {
    for (const pid of widget.config.providerIds) {
      if (typeof pid === "string" && pid.trim() && !explicitIds.includes(pid.trim())) {
        explicitIds.push(pid.trim());
      }
    }
  }
  if (explicitIds.length > 0) {
    return explicitIds
      .map(toLogo)
      .filter((x): x is WorkspaceConnectedIntegration => x !== null);
  }

  // 2. Finance-specific widgets show the active finance integration symbol(s)
  if (widget.data_source === "finance_live") {
    const financeIds = new Set(["stripe", "paypal", "square", "shopify", "quickbooks", "xero"]);
    const connected = (liveMetrics?.connectedIntegrations ?? []).filter((c) =>
      financeIds.has(c.providerId)
    );
    if (connected.length > 0) return connected;
    return (financeData?.volumeByProvider ?? [])
      .filter((p) => p.total > 0)
      .map((p) => toLogo(p.providerId))
      .filter((x): x is WorkspaceConnectedIntegration => x !== null);
  }

  return [];
}

function getSeriesColor(
  series: WidgetSeries | undefined,
  idx: number,
  fallback: WidgetAccent,
  cfg?: WidgetConfig
): string {
  if (series?.hex) return series.hex;
  if (idx === 0 && cfg?.customColor) return cfg.customColor;
  if (idx === 1 && cfg?.secondaryColor) return cfg.secondaryColor;
  const accent =
    series?.color ??
    (idx === 0 ? fallback : WIDGET_ACCENT_PALETTE[(idx + 2) % WIDGET_ACCENT_PALETTE.length]);
  return WIDGET_ACCENT_HEX[accent] ?? WIDGET_ACCENT_HEX.emerald;
}

function resolveWidgetData(
  widget: OverviewWidget,
  snapshots: MetricSnapshot[],
  stats: WorkspaceOverviewStats,
  rangeOverride?: OverviewRange,
  financeData?: FinanceSummaryWidgetData | null,
  liveMetrics?: WorkspaceLiveMetrics | null
) {
  const cfg = widget.config ?? {};
  const accent: WidgetAccent = cfg.accent ?? "emerald";
  const range: OverviewRange = rangeOverride ?? cfg.range ?? "30D";
  const unit = cfg.unit ?? "";

  // Auto-upgrade legacy seeded "custom" default widgets to live backend metrics
  const LEGACY_TITLE_TO_LIVE_KEY: Record<string, string> = {
    "Memory Distribution": "workspace_knowledge_mix",
    "Team Capability Radar": "workspace_capability_radar",
    "Knowledge Pipeline Funnel": "workspace_pipeline_funnel",
    "Weekly Activity Heatmap": "workspace_activity_heatmap",
    "Team Output Leaderboard": "workspace_leaderboard",
    "Context Queries": "live_integrations",
    "Knowledge Sync vs. Context Retrieval": "sync_and_queries",
  };
  const legacyLiveKey =
    widget.data_source === "custom" ? LEGACY_TITLE_TO_LIVE_KEY[widget.title] : undefined;
  const effectiveSource = legacyLiveKey ? "live_workspace" : widget.data_source;
  const effectiveMetricKey = legacyLiveKey ?? cfg.metricKey;

  if (effectiveSource === "finance_live") {
    const key = effectiveMetricKey ?? "finance_volume_by_provider";
    const fData = financeData ?? {
      totalsByCurrency: [],
      volumeByProvider: [],
      counts: { invoices: 0, transactions: 0, orders: 0, total: 0 },
    };

    const financeConnectedCount = (liveMetrics?.connectedIntegrations ?? []).filter((c) =>
      ["stripe", "paypal", "square", "shopify", "quickbooks", "xero"].includes(c.providerId)
    ).length;

    if (fData.counts.total === 0 && financeConnectedCount === 0 && widget.widget_type !== "revenue_calendar") {
      return {
        labels: [],
        series: [{ name: "Volume", values: [], color: accent }],
        unit,
        target: cfg.target ?? 100,
        deltaLabel: "No finance integrations",
        accent,
        emptyState: {
          kind: "integration" as const,
          title: "Connect a finance integration",
          description: "Link Stripe, PayPal, Square, Shopify, QuickBooks, or Xero to stream live revenue metrics.",
          href: "/settings/integrations",
          ctaLabel: "Connect integration",
        },
      };
    }

    if (key === "finance_volume_by_provider") {
      const labels =
        fData.volumeByProvider.length > 0
          ? fData.volumeByProvider.map((p) => p.providerId.toUpperCase())
          : ["Stripe", "PayPal", "Square", "Shopify", "QuickBooks", "Xero"];
      const values =
        fData.volumeByProvider.length > 0
          ? fData.volumeByProvider.map((p) => p.total)
          : [0, 0, 0, 0, 0, 0];
      return {
        labels,
        series: [{ name: "Volume", values, color: accent }],
        unit: unit || (fData.totalsByCurrency[0]?.currency ? ` ${fData.totalsByCurrency[0].currency}` : ""),
        target: cfg.target ?? 10000,
        deltaLabel: `${fData.counts.total} synced items`,
        accent,
      };
    }

    if (key === "finance_open_balance") {
      const primary = fData.totalsByCurrency[0];
      const open = primary?.openBalance ?? 0;
      const invoiced = primary?.invoicedTotal ?? 0;
      return {
        labels: ["Open Balance", "Invoiced Total"],
        series: [{ name: primary?.currency ?? "USD", values: [open, invoiced], color: accent }],
        unit: unit || (primary?.currency ? ` ${primary.currency}` : ""),
        target: cfg.target ?? Math.max(invoiced, 1000),
        deltaLabel: `${fData.counts.invoices} invoices`,
        accent,
      };
    }

    if (key === "finance_activity_counts") {
      return {
        labels: ["Invoices", "Transactions", "Orders"],
        series: [
          {
            name: "Records",
            values: [fData.counts.invoices, fData.counts.transactions, fData.counts.orders],
            color: accent,
          },
        ],
        unit,
        target: cfg.target ?? 50,
        deltaLabel: `${fData.counts.total} total records`,
        accent,
      };
    }

    if (key === "finance_pnl_cashflow") {
      const pnlRows =
        fData.pnlByCurrency && fData.pnlByCurrency.length > 0
          ? fData.pnlByCurrency
          : [{ currency: "USD", grossInflow: 0, totalOutflow: 0, netCashflow: 0, profitMarginPct: 0 }];
      return {
        labels: pnlRows.map((p) => p.currency),
        series: [
          { name: "Gross Inflow", values: pnlRows.map((p) => p.grossInflow), color: accent },
          { name: "Outflow", values: pnlRows.map((p) => p.totalOutflow), color: "rose" as WidgetAccent },
          { name: "Net Cashflow", values: pnlRows.map((p) => p.netCashflow), color: "teal" as WidgetAccent },
        ],
        unit,
        target: cfg.target ?? 10000,
        deltaLabel: `${pnlRows[0]?.profitMarginPct ?? 0}% margin`,
        accent,
      };
    }

    if (key === "finance_mrr_arr") {
      const m = fData.mrrArr ?? { mrr: 0, arr: 0, activeSubscriptions: 0, currency: "USD" };
      return {
        labels: ["MRR", "ARR"],
        series: [{ name: m.currency, values: [m.mrr, m.arr], color: accent }],
        unit: unit || ` ${m.currency}`,
        target: cfg.target ?? Math.max(m.arr, 1000),
        deltaLabel: `${m.activeSubscriptions} active subs`,
        accent,
      };
    }

    if (key === "finance_cashflow_forecast") {
      const fc = fData.forecast ?? { currency: "USD", days30: 0, days60: 0, days90: 0 };
      return {
        labels: ["30 Days", "60 Days", "90 Days"],
        series: [{ name: `Projected (${fc.currency})`, values: [fc.days30, fc.days60, fc.days90], color: accent }],
        unit: unit || ` ${fc.currency}`,
        target: cfg.target ?? Math.max(fc.days90, 1000),
        deltaLabel: "Open invoices + MRR",
        accent,
      };
    }

    // finance_currency_totals
    const curRows =
      fData.totalsByCurrency.length > 0
        ? fData.totalsByCurrency
        : [{ currency: "USD", invoicedTotal: 0, openBalance: 0, settledVolume: 0, orderVolume: 0, payoutVolume: 0 }];
    return {
      labels: curRows.map((c) => c.currency),
      series: [
        { name: "Invoiced", values: curRows.map((c) => c.invoicedTotal), color: accent },
        { name: "Settled", values: curRows.map((c) => c.settledVolume), color: "teal" as WidgetAccent },
      ],
      unit,
      target: cfg.target ?? 10000,
      deltaLabel: `${curRows.length} currenc${curRows.length === 1 ? "y" : "ies"}`,
      accent,
    };
  }

  if (effectiveSource === "live_workspace") {
    const key = effectiveMetricKey ?? "sync_and_queries";

    if (key === "live_members") {
      const count = stats.member_count;
      return {
        labels: ["Now"],
        series: [{ name: "Members", values: [count], color: accent }],
        unit,
        target: cfg.target ?? 10,
        deltaLabel: `${stats.owner_count} owner${stats.owner_count === 1 ? "" : "s"} · Live Workspace`,
        accent,
      };
    }

    if (key === "live_widgets") {
      const count = stats.widget_count;
      return {
        labels: ["Active"],
        series: [{ name: "Widgets", values: [count], color: accent }],
        unit,
        target: cfg.target ?? 16,
        deltaLabel: `${liveMetrics?.counts.pages ?? 0} pages · ${liveMetrics?.counts.tasks ?? 0} tasks`,
        accent,
      };
    }

    if (key === "index_health") {
      const totalItems = liveMetrics
        ? liveMetrics.counts.pages +
          liveMetrics.counts.tasks +
          liveMetrics.counts.whiteboards +
          liveMetrics.counts.integrationItems
        : stats.widget_count;
      const connectedCount = liveMetrics?.connectedIntegrations.length ?? 0;
      const health = Math.min(100, 60 + Math.min(25, totalItems * 2) + Math.min(15, connectedCount * 5));
      return {
        labels: ["Health"],
        series: [{ name: "Index Health", values: [health], color: accent }],
        unit: "%",
        target: cfg.target ?? 100,
        deltaLabel: `${connectedCount} connected · ${totalItems} indexed items`,
        accent,
      };
    }

    if (key === "live_integrations") {
      const connected = liveMetrics?.connectedIntegrations ?? [];
      const syncedTotal = liveMetrics?.counts.integrationItems ?? 0;
      if (connected.length === 0) {
        return {
          labels: ["Now"],
          series: [{ name: "Connected", values: [0], color: accent }],
          unit,
          target: cfg.target ?? 5,
          deltaLabel: "No integrations connected",
          accent,
          emptyState: {
            kind: "integration" as const,
            title: "No integrations connected",
            description: "Connect GitHub, Linear, Stripe, or Google Workspace to sync live context.",
            href: "/settings/integrations",
            ctaLabel: "Connect integration",
          },
        };
      }
      return {
        labels: connected.map((c) => c.name),
        series: [{ name: "Connected", values: [connected.length], color: accent }],
        unit,
        target: cfg.target ?? 5,
        deltaLabel: `${syncedTotal} synced items across ${connected.length} app${connected.length === 1 ? "" : "s"}`,
        accent,
      };
    }

    if (key === "integration_activity") {
      const connected = liveMetrics?.connectedIntegrations ?? [];
      if (connected.length === 0) {
        return {
          labels: [],
          series: [{ name: "Items", values: [], color: accent }],
          unit,
          target: cfg.target ?? 10,
          deltaLabel: "No integrations connected",
          accent,
          emptyState: {
            kind: "integration" as const,
            title: "Connect an integration",
            description: "Sync PRs, issues, invoices, or emails to visualize live provider activity.",
            href: "/settings/integrations",
            ctaLabel: "Connect integration",
          },
        };
      }
      return {
        labels: connected.map((c) => c.name),
        series: [{ name: "Synced Items", values: connected.map((c) => c.itemCount), color: accent }],
        unit,
        target: cfg.target ?? 50,
        deltaLabel: `${liveMetrics?.counts.integrationItems ?? 0} total synced`,
        accent,
      };
    }

    if (key === "workspace_knowledge_mix") {
      const c = liveMetrics?.counts;
      const entries = [
        { label: "Pages", val: c?.pages ?? 0 },
        { label: "Tasks", val: c?.tasks ?? 0 },
        { label: "Whiteboards", val: c?.whiteboards ?? 0 },
        { label: "Calendar", val: c?.calendar ?? 0 },
        { label: "AI Threads", val: c?.aiThreads ?? 0 },
        { label: "Synced Items", val: c?.integrationItems ?? 0 },
      ].filter((e) => e.val > 0);
      if (entries.length === 0) {
        return {
          labels: [],
          series: [{ name: "Items", values: [], color: accent }],
          unit,
          target: cfg.target ?? 10,
          deltaLabel: "Workspace is empty",
          accent,
          emptyState: {
            kind: "workspace" as const,
            title: "No workspace items yet",
            description: "Create a knowledge page, task, or whiteboard to see your content mix.",
            href: "/pages",
            ctaLabel: "Create a page",
          },
        };
      }
      return {
        labels: entries.map((e) => e.label),
        series: [{ name: "Items", values: entries.map((e) => e.val), color: accent }],
        unit,
        target: cfg.target ?? 50,
        deltaLabel: `${entries.reduce((s, e) => s + e.val, 0)} total items`,
        accent,
      };
    }

    if (key === "workspace_pipeline_funnel") {
      const c = liveMetrics?.counts;
      const total =
        (c?.pages ?? 0) +
        (c?.tasks ?? 0) +
        (c?.whiteboards ?? 0) +
        (c?.integrationItems ?? 0);
      if (total === 0) {
        return {
          labels: [],
          series: [{ name: "Items", values: [], color: accent }],
          unit,
          target: cfg.target ?? 10,
          deltaLabel: "No pipeline activity",
          accent,
          emptyState: {
            kind: "workspace" as const,
            title: "Start building your workspace",
            description: "Add pages, tasks, or connect an integration to track your workflow funnel.",
            href: "/tasks",
            ctaLabel: "Create a task",
          },
        };
      }
      return {
        labels: ["Total Items", "Pages & Boards", "AI Threads", "Done Tasks"],
        series: [
          {
            name: "Count",
            values: [
              total,
              (c?.pages ?? 0) + (c?.whiteboards ?? 0),
              c?.aiThreads ?? 0,
              c?.tasksDone ?? 0,
            ],
            color: accent,
          },
        ],
        unit,
        target: cfg.target ?? total,
        deltaLabel: `${c?.tasksDone ?? 0} completed tasks`,
        accent,
      };
    }

    if (key === "workspace_activity_heatmap") {
      const activity = liveMetrics?.dailyActivity ?? [];
      return {
        labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        series: [
          {
            name: "Activity",
            values: activity.length > 0 ? activity : Array.from({ length: 140 }, () => 0),
            color: accent,
          },
        ],
        unit,
        target: cfg.target ?? 10,
        deltaLabel: "20-week live activity",
        accent,
      };
    }

    if (key === "workspace_capability_radar") {
      const c = liveMetrics?.counts;
      const total =
        (c?.pages ?? 0) +
        (c?.tasks ?? 0) +
        (c?.whiteboards ?? 0) +
        (c?.calendar ?? 0) +
        (c?.aiThreads ?? 0) +
        (c?.integrationItems ?? 0);
      if (total === 0) {
        return {
          labels: [],
          series: [{ name: "Coverage", values: [], color: accent }],
          unit,
          target: cfg.target ?? 10,
          deltaLabel: "No workspace coverage yet",
          accent,
          emptyState: {
            kind: "workspace" as const,
            title: "No workspace activity yet",
            description: "Create pages, tasks, whiteboards, or connect integrations to map workspace coverage.",
            href: "/pages",
            ctaLabel: "Create a page",
          },
        };
      }
      return {
        labels: ["Pages", "Tasks", "Boards", "Calendar", "AI", "Sync"],
        series: [
          {
            name: "Current",
            values: [
              c?.pages ?? 0,
              c?.tasks ?? 0,
              c?.whiteboards ?? 0,
              c?.calendar ?? 0,
              c?.aiThreads ?? 0,
              c?.integrationItems ?? 0,
            ],
            color: accent,
          },
        ],
        unit,
        target: cfg.target ?? 10,
        deltaLabel: `${total} total items`,
        accent,
      };
    }

    if (key === "workspace_leaderboard") {
      const c = liveMetrics?.counts;
      const rows = [
        { label: "Knowledge Pages", val: c?.pages ?? 0 },
        { label: "Workspace Tasks", val: c?.tasks ?? 0 },
        { label: "Whiteboards", val: c?.whiteboards ?? 0 },
        { label: "AI Threads", val: c?.aiThreads ?? 0 },
        ...(liveMetrics?.connectedIntegrations ?? []).map((i) => ({
          label: i.name,
          val: i.itemCount,
        })),
      ]
        .filter((r) => r.val > 0)
        .sort((a, b) => b.val - a.val)
        .slice(0, 6);

      if (rows.length === 0) {
        return {
          labels: [],
          series: [{ name: "Items", values: [], color: accent }],
          unit,
          target: cfg.target ?? 10,
          deltaLabel: "No workspace items",
          accent,
          emptyState: {
            kind: "workspace" as const,
            title: "Nothing tracked yet",
            description: "Create a page or connect an integration to rank your top workspace sources.",
            href: "/pages",
            ctaLabel: "Create a page",
          },
        };
      }

      return {
        labels: rows.map((r) => r.label),
        series: [{ name: "Items", values: rows.map((r) => r.val), color: accent }],
        unit,
        target: cfg.target ?? 50,
        deltaLabel: `${rows.length} active sources`,
        accent,
      };
    }

    if (liveMetrics && liveMetrics.activityTrend.length > 0) {
      const hasActivity = liveMetrics.activityTrend.some(
        (t) => t.workspaceCount > 0 || t.integrationCount > 0
      );
      if (!hasActivity) {
        return {
          labels: [],
          series: [{ name: "Activity", values: [], color: accent }],
          unit,
          target: cfg.target ?? 25,
          deltaLabel: "No activity recorded yet",
          accent,
          emptyState: {
            kind: "workspace" as const,
            title: "No activity recorded yet",
            description: "Create a page, task, or connect an integration to see your 6-week activity trend.",
            href: "/pages",
            ctaLabel: "Create a page",
          },
        };
      }
      return {
        labels: liveMetrics.activityTrend.map((t) => t.label),
        series: [
          {
            name: "Workspace Items",
            values: liveMetrics.activityTrend.map((t) => t.workspaceCount),
            color: accent,
            hex: cfg.customColor,
          },
          {
            name: "Synced Integration Events",
            values: liveMetrics.activityTrend.map((t) => t.integrationCount),
            color: "iris" as WidgetAccent,
            hex: cfg.secondaryColor,
          },
        ],
        unit,
        target: cfg.target ?? 25,
        deltaLabel: "Last 6 weeks (live)",
        accent,
      };
    }

    const rows = snapshots
      .filter((s) => s.metric_key === "sync_and_queries")
      .sort((a, b) => a.period_order - b.period_order);
    const sliceCount =
      range === "1D"
        ? 6
        : range === "7D"
          ? 7
          : range === "30D"
            ? 8
            : range === "90D" || range === "3M"
              ? 3
              : range === "6M"
                ? 6
                : rows.length;
    const sliced = rows.slice(-sliceCount);
    const bucketLabels: Record<string, string[]> = {
      "1D": ["00:00", "04:00", "08:00", "12:00", "16:00", "Now"],
      "7D": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      "30D": ["D1", "D5", "D10", "D15", "D20", "D24", "D28", "Today"],
    };

    if (sliced.length > 0) {
      const customLabels = bucketLabels[range];
      return {
        labels: sliced.map((r, i) =>
          customLabels ? customLabels[i] ?? r.period_label : r.period_label
        ),
        series: [
          {
            name: "Synced Chunks",
            values: sliced.map((r) => Number(r.value)),
            color: accent,
            hex: cfg.customColor,
          },
          {
            name: "Synapse Queries",
            values: sliced.map((r) =>
              Number(r.secondary_value ?? Math.round(Number(r.value) * 0.75))
            ),
            color: "iris" as WidgetAccent,
            hex: cfg.secondaryColor,
          },
        ],
        unit,
        target: cfg.target ?? 10000,
        deltaLabel: cfg.deltaLabel ?? `${range} live snapshots`,
        accent,
      };
    }
  }

  if (!cfg.series || cfg.series.length === 0) {
    return {
      labels: [],
      series: [{ name: widget.title, values: [], color: accent }],
      unit,
      target: cfg.target ?? 100,
      deltaLabel: "No data configured",
      accent,
      emptyState: {
        kind: "workspace" as const,
        title: "No data connected",
        description: "Edit this widget in Overview Edit Mode or connect an integration to populate it.",
        href: "/settings/integrations",
        ctaLabel: "Connect integration",
      },
    };
  }

  const labels = cfg.labels && cfg.labels.length > 0 ? cfg.labels : cfg.series[0].values.map((_, i) => `#${i + 1}`);
  const series = cfg.series;

  return {
    labels,
    series,
    unit,
    target: cfg.target ?? 100,
    deltaLabel: cfg.deltaLabel ?? "Custom dataset",
    accent,
    points: cfg.points,
  };
}

function buildSmoothPath(values: number[], width: number, height: number, maxVal: number): string {
  if (values.length === 0) return "";
  const safeMax = maxVal > 0 ? maxVal : 1;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const pts = values.map((val, idx) => ({
    x: Math.round(idx * step * 10) / 10,
    y: Math.round((height - (val / safeMax) * height) * 10) / 10,
  }));
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = Math.round((p1.x + (p2.x - p0.x) / 6) * 10) / 10;
    const cp1y = Math.round(Math.max(0, Math.min(height, p1.y + (p2.y - p0.y) / 6)) * 10) / 10;
    const cp2x = Math.round((p2.x - (p3.x - p1.x) / 6) * 10) / 10;
    const cp2y = Math.round(Math.max(0, Math.min(height, p2.y - (p3.y - p1.y) / 6)) * 10) / 10;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function formatValue(val: number, unit: string): string {
  const formatted = val.toLocaleString();
  if (!unit) return formatted;
  return unit === "$" ? `$${formatted}` : `${formatted}${unit}`;
}

export function WidgetChartRenderer({
  widget,
  snapshots,
  stats,
  rangeOverride,
  financeData,
  liveMetrics,
}: WidgetChartRendererProps) {
  const data = resolveWidgetData(
    widget,
    snapshots,
    stats,
    rangeOverride,
    financeData,
    liveMetrics
  );
  const primarySeries = data.series[0] ?? { name: "Value", values: [0] };
  const primaryColor = getSeriesColor(primarySeries, 0, data.accent, widget.config);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [gaugeHover, setGaugeHover] = useState(false);

  if ("emptyState" in data && data.emptyState) {
    const empty = data.emptyState;
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border-subtle bg-elevated/35 px-4 py-6 text-center">
        <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-fg-muted">
          {empty.kind === "integration" ? (
            <Plug className="h-4 w-4" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
        </div>
        <p className="text-xs font-semibold text-fg-default">{empty.title}</p>
        <p className="mt-1 max-w-[260px] text-[11px] leading-relaxed text-fg-subtle">
          {empty.description}
        </p>
        <Link
          href={empty.href}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-[11px] font-medium text-fg-default hover:border-border-strong hover:bg-elevated transition-colors"
        >
          {empty.kind === "integration" ? (
            <Plug className="h-3 w-3" />
          ) : (
            <Plus className="h-3 w-3" />
          )}
          {empty.ctaLabel}
        </Link>
      </div>
    );
  }

  // 1. KPI Card with interactive smooth sparkline + area gradient
  if (widget.widget_type === "kpi") {
    const vals = primarySeries.values;
    const activeIdx = hoveredIdx !== null && hoveredIdx < vals.length ? hoveredIdx : vals.length - 1;
    const displayVal = vals[activeIdx] ?? 0;
    const displayLabel =
      hoveredIdx !== null && data.labels[activeIdx]
        ? `${data.labels[activeIdx]} · ${primarySeries.name}`
        : data.deltaLabel;
    const maxVal = Math.max(...vals, 1) * 1.15;
    const sparkW = 112;
    const sparkH = 34;
    const sparkPath = buildSmoothPath(vals, sparkW, sparkH, maxVal);
    const sparkArea = `${sparkPath} L ${sparkW} ${sparkH} L 0 ${sparkH} Z`;
    const sparkGradId = `kpi-grad-${widget.id.replace(/[^a-zA-Z0-9]/g, "")}`;
    const step = vals.length > 1 ? sparkW / (vals.length - 1) : sparkW;
    const dotX = activeIdx * step;
    const dotY = sparkH - ((vals[activeIdx] ?? 0) / maxVal) * sparkH;

    return (
      <ChartReveal chartType="kpi">
      <div className="flex items-end justify-between gap-3 pt-0.5">
        <div className="min-w-0">
          <div className="text-2xl font-bold tracking-tight text-fg-default tabular-nums">
            {formatValue(displayVal, data.unit)}
          </div>
          <div className="mt-1 truncate text-[11px] font-medium text-fg-subtle">
            {displayLabel}
          </div>
        </div>
        <svg
          className="h-9 w-28 shrink-0 overflow-visible cursor-crosshair"
          viewBox={`0 0 ${sparkW} ${sparkH}`}
          fill="none"
          onMouseLeave={() => setHoveredIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const idx = Math.round(ratio * (vals.length - 1));
            setHoveredIdx(idx);
          }}
        >
          <defs>
            <linearGradient id={sparkGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primaryColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={primaryColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={sparkArea} fill={`url(#${sparkGradId})`} />
          <path
            d={sparkPath}
            stroke={primaryColor}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.16}
          />
          <path
            d={sparkPath}
            stroke={primaryColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={dotX} cy={dotY} r={hoveredIdx !== null ? 6 : 4.5} fill={primaryColor} fillOpacity="0.22" />
          <circle
            cx={dotX}
            cy={dotY}
            r={hoveredIdx !== null ? 3.2 : 2.3}
            fill={primaryColor}
          />
        </svg>
      </div>
      </ChartReveal>
    );
  }

  // 2. Area / Multi-Line Chart with Smooth Curves, Soft Gradient Fills & Subtle Gridlines
  if (widget.widget_type === "revenue_calendar") {
    return (
      <RevenueCalendarWidget
        dailyRevenue={financeData?.dailyRevenue ?? []}
        currency={financeData?.totalsByCurrency?.[0]?.currency ?? "USD"}
        compact={widget.span < 3}
      />
    );
  }
  if (widget.widget_type === "area") {
    const chartW = 520;
    const chartH = 150;
    const allVals = data.series.flatMap((s) => s.values);
    const maxVal = Math.max(...allVals, 10) * 1.1;
    const baseGradId = `area-grad-${widget.id.replace(/[^a-zA-Z0-9]/g, "")}`;
    const count = data.labels.length;
    const step = count > 1 ? chartW / (count - 1) : chartW;
    const activeIdx = hoveredIdx !== null && hoveredIdx < count ? hoveredIdx : null;
    const hoverX = activeIdx !== null ? activeIdx * step : 0;
    const tooltipLeftPct = activeIdx !== null && count > 1 ? (activeIdx / (count - 1)) * 100 : 50;

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-fg-subtle">
          {data.series.map((s, idx) => (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: getSeriesColor(s, idx, data.accent),
                  boxShadow: `0 0 8px ${getSeriesColor(s, idx, data.accent)}88`,
                }}
              />
              <span>{s.name}</span>
            </span>
          ))}
        </div>

        <div
          className="relative select-none"
          onMouseLeave={() => setHoveredIdx(null)}
          onMouseMove={(e) => {
            if (count === 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setHoveredIdx(Math.round(ratio * (count - 1)));
          }}
        >
          <ChartReveal chartType="area">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-36 overflow-visible cursor-crosshair"
          >
            <defs>
              {data.series.map((s, idx) => {
                const color = getSeriesColor(s, idx, data.accent);
                return (
                  <linearGradient key={s.name} id={`${baseGradId}-${idx}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={idx === 0 ? "0.24" : "0.14"} />
                    <stop offset="100%" stopColor={color} stopOpacity="0" />
                  </linearGradient>
                );
              })}
            </defs>

            {[0, 37.5, 75, 112.5, 150].map((y) => (
              <line
                key={y}
                x1="0"
                y1={y}
                x2={chartW}
                y2={y}
                stroke="rgba(255,255,255,0.04)"
                strokeDasharray={y === 150 ? undefined : "3 3"}
              />
            ))}

            {data.series.map((s, idx) => {
              const smooth = buildSmoothPath(s.values, chartW, chartH, maxVal);
              const area = `${smooth} L ${chartW} ${chartH} L 0 ${chartH} Z`;
              const color = getSeriesColor(s, idx, data.accent);
              return (
                <g key={s.name}>
                  <path d={area} fill={`url(#${baseGradId}-${idx})`} />
                  <path
                    d={smooth}
                    fill="none"
                    stroke={color}
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.14}
                  />
                  <path
                    d={smooth}
                    fill="none"
                    stroke={color}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

            {activeIdx !== null && (
              <g>
                <line
                  x1={hoverX}
                  y1={0}
                  x2={hoverX}
                  y2={chartH}
                  stroke="currentColor"
                  strokeWidth="1"
                  className="text-border-strong"
                />
                {data.series.map((s, idx) => {
                  const val = s.values[activeIdx] ?? 0;
                  const y = chartH - (val / maxVal) * chartH;
                  const color = getSeriesColor(s, idx, data.accent);
                  return (
                    <g key={s.name}>
                      <circle cx={hoverX} cy={y} r={5.5} fill={color} fillOpacity="0.22" />
                      <circle
                        cx={hoverX}
                        cy={y}
                        r={3.2}
                        fill={color}
                        stroke="var(--bg-surface)"
                        strokeWidth="1.5"
                      />
                    </g>
                  );
                })}
              </g>
            )}
          </svg>
          </ChartReveal>

          {/* Floating Tooltip Card */}
          {activeIdx !== null && (
            <div
              style={{
                left: `${Math.min(72, Math.max(24, tooltipLeftPct))}%`,
                transform: "translateX(-50%)",
              }}
              className="pointer-events-none absolute top-1 z-20 min-w-[196px] rounded-xl border border-border-strong bg-surface/95 px-3 py-2 shadow-xl"
            >
              <div className="mb-1 text-[11px] font-semibold text-fg-default">
                {data.labels[activeIdx]}
              </div>
              <div className="space-y-1">
                {data.series.map((s, idx) => (
                  <div key={s.name} className="flex items-center justify-between gap-4 text-[11px]">
                    <span className="flex items-center gap-1.5 text-fg-muted whitespace-nowrap">
                      <span
                        className="h-1.5 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: getSeriesColor(s, idx, data.accent) }}
                      />
                      <span>{s.name}</span>
                    </span>
                    <span className="font-mono font-semibold text-fg-default tabular-nums whitespace-nowrap">
                      {formatValue(s.values[activeIdx] ?? 0, data.unit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-between text-[10px] text-fg-subtle">
          {data.labels.map((l, idx) => (
            <span
              key={l}
              className={activeIdx === idx ? "font-semibold text-fg-default" : ""}
            >
              {l}
            </span>
          ))}
        </div>
      </div>
    );
  }

  // 3. Bar & 4. Stacked Bar Chart with Hover Highlight + Tooltip
  if (widget.widget_type === "bar" || widget.widget_type === "stacked_bar") {
    const isStacked = widget.widget_type === "stacked_bar";
    const totals = data.labels.map((_, i) =>
      isStacked
        ? data.series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)
        : Math.max(...data.series.map((s) => s.values[i] ?? 0))
    );
    const maxVal = Math.max(...totals, 1);

    return (
      <div className="relative space-y-3">
        {data.series.length > 1 && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-muted">
            {data.series.map((s, idx) => (
              <span key={s.name} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-sm"
                  style={{ backgroundColor: getSeriesColor(s, idx, data.accent) }}
                />
                <span>{s.name}</span>
              </span>
            ))}
          </div>
        )}

        <ChartReveal chartType="bar">
        <div
          className="relative flex h-36 items-end gap-2 pt-2"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {hoveredIdx !== null && data.labels[hoveredIdx] && (
            <div className="pointer-events-none absolute right-0 top-0 z-20 rounded-xl border border-border-strong bg-surface/95 px-2.5 py-1.5 shadow-lg">
              <div className="text-[10px] font-semibold text-fg-default mb-0.5">
                {data.labels[hoveredIdx]}
              </div>
              {data.series.map((s, sIdx) => (
                <div key={s.name} className="flex items-center justify-between gap-2.5 text-[10px]">
                  <span className="flex items-center gap-1 text-fg-muted">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: getSeriesColor(s, sIdx, data.accent) }}
                    />
                    {s.name}
                  </span>
                  <span className="font-mono font-semibold text-fg-default tabular-nums">
                    {formatValue(s.values[hoveredIdx] ?? 0, data.unit)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {data.labels.map((label, colIdx) => {
            const dimmed = hoveredIdx !== null && hoveredIdx !== colIdx;
            return (
              <div
                key={label}
                onMouseEnter={() => setHoveredIdx(colIdx)}
                className={`flex flex-1 flex-col items-center gap-1.5 h-full justify-end min-w-0 cursor-pointer ${
                  dimmed ? "opacity-35" : "opacity-100"
                }`}
              >
                {isStacked ? (
                  <div className="flex w-full max-w-[34px] flex-col-reverse overflow-hidden rounded-t-md h-28 justify-start gap-0.5">
                    {data.series.map((s, sIdx) => {
                      const val = s.values[colIdx] ?? 0;
                      const pct = Math.max(4, Math.round((val / maxVal) * 100));
                      return (
                        <div
                          key={s.name}
                          style={{
                            height: `${pct}%`,
                            backgroundColor: getSeriesColor(s, sIdx, data.accent),
                          }}
                          className="w-full rounded-xs"
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex w-full items-end justify-center gap-1 h-28">
                    {data.series.map((s, sIdx) => {
                      const val = s.values[colIdx] ?? 0;
                      const pct = Math.max(6, Math.round((val / maxVal) * 100));
                      return (
                        <div
                          key={s.name}
                          style={{
                            height: `${pct}%`,
                            backgroundColor: getSeriesColor(s, sIdx, data.accent),
                          }}
                          className="w-full max-w-[22px] rounded-t-md"
                        />
                      );
                    })}
                  </div>
                )}
                <span
                  className={`truncate w-full text-center text-[10px] ${
                    hoveredIdx === colIdx ? "font-semibold text-fg-default" : "text-fg-subtle"
                  }`}
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
        </ChartReveal>
      </div>
    );
  }

  // 5. Donut Chart — Interactive Slice Dimming & Dynamic Center Readout (Image #1 & #2)
  if (widget.widget_type === "donut") {
    const vals = primarySeries.values;
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const segments = vals.reduce<
      { label: string; value: number; pct: number; color: string; offset: number }[]
    >((acc, val, idx) => {
      const pct = (val / total) * 100;
      const offset = acc.length === 0 ? 0 : acc[acc.length - 1].offset + acc[acc.length - 1].pct;
      const color = WIDGET_ACCENT_HEX[WIDGET_ACCENT_PALETTE[idx % WIDGET_ACCENT_PALETTE.length]];
      acc.push({
        label: data.labels[idx] ?? `Item ${idx + 1}`,
        value: val,
        pct,
        color,
        offset,
      });
      return acc;
    }, []);

    const activeSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;
    const radius = 14;
    const circumference = 2 * Math.PI * radius;

    return (
      <div
        className="flex flex-wrap items-center justify-between gap-6 py-1.5"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <ChartReveal chartType="donut">
        <div className="relative flex h-32 w-32 shrink-0 items-center justify-center p-1.5">
          <svg className="h-full w-full -rotate-90 overflow-visible" viewBox="0 0 36 36">
            <circle
              cx="18"
              cy="18"
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="2.8"
            />
            {segments.map((seg, idx) => {
              const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
              const isActive = hoveredIdx === idx;
              const rawLen = (seg.pct / 100) * circumference;
              const capGap = segments.length > 1 ? 3.8 : 0;
              const segLen = Math.max(1, rawLen - capGap);
              const segOffset = (seg.offset / 100) * circumference + capGap / 2;
              return (
                <g key={seg.label} onMouseEnter={() => setHoveredIdx(idx)} className="cursor-pointer">
                  <circle
                    cx="18"
                    cy="18"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isActive ? "3.2" : "2.8"}
                    strokeLinecap="round"
                    strokeDasharray={`${segLen} ${circumference}`}
                    strokeDashoffset={-segOffset}
                    opacity={isDimmed ? 0.22 : 1}
                    style={{
                      filter: isActive ? `drop-shadow(0 0 6px ${seg.color}99)` : undefined,
                    }}
                    className="transition-all duration-150"
                  />
                </g>
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
            <div className="text-sm font-bold leading-tight text-fg-default tabular-nums">
              {activeSeg
                ? formatValue(activeSeg.value, data.unit)
                : formatValue(total, data.unit)}
            </div>
            <div className="w-full truncate text-[9.5px] leading-tight text-fg-subtle mt-0.5">
              {activeSeg ? activeSeg.label : data.unit || "Total"}
            </div>
          </div>
        </div>
        </ChartReveal>

        <div className="flex-1 min-w-[140px] space-y-1">
          {segments.map((seg, idx) => {
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
            const isActive = hoveredIdx === idx;
            return (
              <div
                key={seg.label}
                onMouseEnter={() => setHoveredIdx(idx)}
                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs cursor-pointer ${
                  isActive ? "bg-white/[0.06]" : ""
                } ${isDimmed ? "opacity-40" : "opacity-100"}`}
              >
                <span className="flex items-center gap-2 text-fg-muted truncate">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className={`truncate ${isActive ? "text-fg-default font-medium" : ""}`}>
                    {seg.label}
                  </span>
                </span>
                <span className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
                  <span className="font-semibold text-fg-default">
                    {formatValue(seg.value, data.unit)}
                  </span>
                  <span className="text-fg-subtle w-8 text-right">{Math.round(seg.pct)}%</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 6. Radar / Spider Chart with Interactive Axis Vertices & Tooltip
  if (widget.widget_type === "radar") {
    const n = Math.max(3, data.labels.length);
    const cx = 100;
    const cy = 92;
    const radius = 64;
    const allVals = data.series.flatMap((s) => s.values);
    const maxVal = Math.max(...allVals, 100);

    const coordsAt = (idx: number, val: number) => {
      const angle = (Math.PI * 2 * idx) / n - Math.PI / 2;
      const r = (val / maxVal) * radius;
      return {
        x: cx + r * Math.cos(angle),
        y: cy + r * Math.sin(angle),
      };
    };

    const pointAt = (idx: number, val: number) => {
      const { x, y } = coordsAt(idx, val);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    };

    return (
      <div className="relative flex flex-col items-center gap-2" onMouseLeave={() => setHoveredIdx(null)}>
        {hoveredIdx !== null && data.labels[hoveredIdx] && (
          <div className="pointer-events-none absolute right-0 top-0 z-20 rounded-xl border border-border-strong bg-surface/95 px-2.5 py-1.5 shadow-lg">
            <div className="text-[10px] font-semibold text-fg-default mb-0.5">
              {data.labels[hoveredIdx]}
            </div>
            {data.series.map((s, idx) => (
              <div key={s.name} className="flex items-center justify-between gap-2.5 text-[10px]">
                <span className="flex items-center gap-1 text-fg-muted">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: getSeriesColor(s, idx, data.accent) }}
                  />
                  {s.name}
                </span>
                <span className="font-mono font-semibold text-fg-default tabular-nums">
                  {formatValue(s.values[hoveredIdx] ?? 0, data.unit)}
                </span>
              </div>
            ))}
          </div>
        )}

        <ChartReveal chartType="radar" className="w-full max-w-[240px]">
        <svg viewBox="0 0 200 185" className="w-full max-w-[240px] h-44 overflow-visible">
          {[0.33, 0.66, 1].map((ring) => (
            <polygon
              key={ring}
              points={Array.from({ length: n }, (_, i) => pointAt(i, maxVal * ring)).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="0.8"
              className="text-border-subtle"
            />
          ))}
          {data.labels.map((label, i) => {
            const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
            const lx = cx + (radius + 16) * Math.cos(angle);
            const ly = cy + (radius + 14) * Math.sin(angle);
            const edge = coordsAt(i, maxVal);
            const active = hoveredIdx === i;
            return (
              <g key={label} onMouseEnter={() => setHoveredIdx(i)} className="cursor-pointer">
                <line
                  x1={cx}
                  y1={cy}
                  x2={edge.x}
                  y2={edge.y}
                  stroke="currentColor"
                  strokeWidth={active ? "1.3" : "0.7"}
                  className={active ? "text-fg-default" : "text-border-subtle"}
                />
                <text
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className={`text-[8px] font-medium transition ${
                    active ? "fill-fg-default font-bold" : "fill-fg-subtle"
                  }`}
                >
                  {label}
                </text>
              </g>
            );
          })}
          {data.series.map((s, sIdx) => {
            const color = getSeriesColor(s, sIdx, data.accent);
            const pts = Array.from({ length: n }, (_, i) => pointAt(i, s.values[i] ?? 0)).join(" ");
            return (
              <g key={s.name}>
                <polygon
                  points={pts}
                  fill={color}
                  fillOpacity={0.18}
                  stroke={color}
                  strokeWidth="1.8"
                />
                {Array.from({ length: n }, (_, i) => {
                  const pt = coordsAt(i, s.values[i] ?? 0);
                  const isActive = hoveredIdx === i;
                  return (
                    <circle
                      key={i}
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 4 : 2.3}
                      fill={color}
                      onMouseEnter={() => setHoveredIdx(i)}
                      className="cursor-pointer"
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        </ChartReveal>
        <div className="flex flex-wrap justify-center gap-3 text-[11px] text-fg-muted">
          {data.series.map((s, idx) => (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: getSeriesColor(s, idx, data.accent) }}
              />
              <span>{s.name}</span>
            </span>
          ))}
        </div>
      </div>
    );
  }

  // 7. Minimalist Contribution Heatmap (20x7 Square Matrix + KogSync Color Ramp)
  if (widget.widget_type === "heatmap") {
    const vals = primarySeries.values;
    const maxVal = Math.max(...vals, 0);
    const safeMax = Math.max(maxVal, 1);
    const cols = 20;
    const totalCells = cols * 7;
    const cells = Array.from({ length: totalCells }, (_, i) => {
      if (vals.length === 0) return 0;
      if (vals.length >= totalCells) return vals[i];
      // Expand shorter series across 20 weeks while preserving real values & peak
      if (i >= totalCells - vals.length) {
        return vals[i - (totalCells - vals.length)];
      }
      const base = vals[i % vals.length] ?? 0;
      const wave = ((i * 7 + (i % 5) * 3) % 5) / 4;
      return Math.max(0, Math.round(base * (0.35 + 0.65 * wave)));
    });

    const mixLevels = [0, 22, 46, 72, 100];
    const now = new Date();
    const offsetFromMonday = (now.getDay() + 6) % 7;
    const currentMonday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - offsetFromMonday
    );
    const dateFormatter = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const cellDateLabel = (idx: number) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const weeksAgo = cols - 1 - col;
      const d = new Date(
        currentMonday.getFullYear(),
        currentMonday.getMonth(),
        currentMonday.getDate() - weeksAgo * 7 + row
      );
      return dateFormatter.format(d);
    };
    const cellLevel = (v: number) => {
      if (v <= 0) return 0;
      const ratio = v / safeMax;
      if (ratio >= 0.8) return 4;
      if (ratio >= 0.55) return 3;
      if (ratio >= 0.3) return 2;
      return 1;
    };
    const cellBg = (level: number) =>
      level === 0
        ? "var(--color-elevated)"
        : `color-mix(in srgb, ${primaryColor} ${mixLevels[level]}%, var(--color-elevated))`;

    return (
      <div className="relative space-y-3" onMouseLeave={() => setHoveredIdx(null)}>
        <ChartReveal chartType="heatmap">
          <div
            className="grid gap-1.5"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {cells.map((val, idx) => {
              const level = cellLevel(val);
              const isActive = hoveredIdx === idx;
              const dateLabel = cellDateLabel(idx);
              return (
                <div
                  key={idx}
                  title={`${dateLabel}: ${formatValue(val, data.unit)}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  style={{
                    backgroundColor: cellBg(level),
                    opacity: hoveredIdx !== null && !isActive ? 0.5 : 1,
                  }}
                  className={`aspect-square w-full rounded-[4px] border border-fg-default/[0.06] cursor-pointer transition-transform duration-150 ${
                    isActive ? "ring-1.5 ring-fg-default scale-110" : ""
                  }`}
                />
              );
            })}
          </div>
        </ChartReveal>

        <div className="flex items-center justify-between gap-2 text-[11px] text-fg-subtle">
          <div className="min-h-[18px] flex items-center">
            {hoveredIdx !== null ? (
              <span className="inline-flex items-center gap-1.5 text-fg-default font-medium tabular-nums">
                <span
                  className="h-2 w-2 rounded-[2px]"
                  style={{ backgroundColor: primaryColor }}
                />
                {cellDateLabel(hoveredIdx)}: {formatValue(cells[hoveredIdx], data.unit)}
              </span>
            ) : (
              <span className="tabular-nums">Peak: {formatValue(maxVal, data.unit)}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span>Less</span>
            <div className="flex items-center gap-1">
              {mixLevels.map((_, i) => (
                <span
                  key={i}
                  className="h-3 w-3 rounded-[3px] border border-fg-default/[0.06]"
                  style={{ backgroundColor: cellBg(i) }}
                />
              ))}
            </div>
            <span>More</span>
          </div>
        </div>
      </div>
    );
  }

  // 8. Pipeline Funnel with Hover Dimming & Carry-Over %
  if (widget.widget_type === "funnel") {
    const vals = primarySeries.values;
    const maxVal = Math.max(...vals, 1);
    return (
        <ChartReveal chartType="funnel">
      <div className="space-y-2 pt-1" onMouseLeave={() => setHoveredIdx(null)}>
        {data.labels.map((label, idx) => {
          const val = vals[idx] ?? 0;
          const prevVal = idx > 0 ? vals[idx - 1] ?? val : val;
          const carryPct = prevVal > 0 ? Math.round((val / prevVal) * 100) : 100;
          const pct = Math.max(18, Math.round((val / maxVal) * 100));
          const color = WIDGET_ACCENT_HEX[WIDGET_ACCENT_PALETTE[idx % WIDGET_ACCENT_PALETTE.length]];
          const dimmed = hoveredIdx !== null && hoveredIdx !== idx;
          return (
            <div
              key={label}
              onMouseEnter={() => setHoveredIdx(idx)}
              className={`space-y-1 rounded-lg px-1.5 py-1 cursor-pointer ${
                dimmed ? "opacity-40" : "opacity-100"
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-fg-muted truncate">{label}</span>
                <span className="flex items-center gap-2 font-mono tabular-nums">
                  <span className="font-semibold text-fg-default">
                    {formatValue(val, data.unit)}
                  </span>
                  <span className="text-[10px] text-fg-subtle">
                    {idx === 0 ? "100%" : `${carryPct}% carried`}
                  </span>
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${pct}%`,
                    background: `linear-gradient(90deg, ${color}bb, ${color})`,
                    boxShadow: `0 0 8px ${color}40`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      </ChartReveal>
    );
  }

  // 9. Radial Target Gauge with Hover Tooltip
  if (widget.widget_type === "gauge") {
    const val = primarySeries.values[0] ?? 0;
    const target = data.target || 100;
    const ratio = Math.max(0, Math.min(1, val / target));
    const arcLen = 125.6;
    const remaining = Math.max(0, target - val);
    const gaugeGradId = `gauge-grad-${widget.id.replace(/[^a-zA-Z0-9]/g, "")}`;

    return (
      <div
        className="relative flex flex-col items-center justify-center py-0.5 cursor-pointer"
        onMouseEnter={() => setGaugeHover(true)}
        onMouseLeave={() => setGaugeHover(false)}
      >
        <ChartReveal chartType="gauge">
        <svg viewBox="0 0 100 58" className="w-40 h-22 overflow-visible">
          <defs>
            <linearGradient id={gaugeGradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={primaryColor} stopOpacity="0.65" />
              <stop offset="100%" stopColor={primaryColor} />
            </linearGradient>
          </defs>
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke={`url(#${gaugeGradId})`}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={`${(ratio * arcLen).toFixed(1)} ${arcLen}`}
            opacity={0.07}
          />
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke={`url(#${gaugeGradId})`}
            strokeWidth="8.5"
            strokeLinecap="round"
            strokeDasharray={`${(ratio * arcLen).toFixed(1)} ${arcLen}`}
            opacity={0.16}
          />
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke={`url(#${gaugeGradId})`}
            strokeWidth={gaugeHover ? "6.5" : "5.5"}
            strokeLinecap="round"
            strokeDasharray={`${(ratio * arcLen).toFixed(1)} ${arcLen}`}
          />
          <text
            x="50"
            y="45"
            textAnchor="middle"
            className="fill-fg-default text-[14px] font-bold tabular-nums"
          >
            {formatValue(val, data.unit)}
          </text>
        </svg>
        </ChartReveal>
        <div className="text-[11px] text-fg-subtle">
          {gaugeHover
            ? `${Math.round(ratio * 100)}% of target · ${formatValue(remaining, data.unit)} remaining`
            : `Target: ${formatValue(target, data.unit)} · ${data.deltaLabel}`}
        </div>
      </div>
    );
  }

  // 10. Scatter / Bubble Plot with Hover Highlight & Tooltip
  if (widget.widget_type === "scatter") {
    const pts =
      data.points && data.points.length > 0
        ? data.points
        : data.labels.map((label, i) => ({
            label,
            x: (i + 1) * 18,
            y: primarySeries.values[i] ?? (i + 1) * 15,
            size: 6 + (i % 3) * 3,
          }));
    const maxX = Math.max(...pts.map((p) => p.x), 100);
    const maxY = Math.max(...pts.map((p) => p.y), 100);

    return (
      <div className="relative space-y-2" onMouseLeave={() => setHoveredIdx(null)}>
        {hoveredIdx !== null && pts[hoveredIdx] && (
          <div className="pointer-events-none absolute right-2 top-2 z-20 rounded-xl border border-border-strong bg-surface/95 px-2.5 py-1.5 text-[10px] shadow-lg">
            <div className="font-semibold text-fg-default">{pts[hoveredIdx].label}</div>
            <div className="font-mono text-fg-muted">
              X: {pts[hoveredIdx].x} · Y: {formatValue(pts[hoveredIdx].y, data.unit)}
            </div>
          </div>
        )}

        <ChartReveal chartType="scatter">
        <svg
          viewBox="0 0 260 130"
          className="w-full h-36 rounded-lg border border-border-subtle/60 bg-surface/50 p-2"
        >
          {pts.map((p, idx) => {
            const cx = 16 + (p.x / maxX) * 224;
            const cy = 114 - (p.y / maxY) * 96;
            const color = WIDGET_ACCENT_HEX[WIDGET_ACCENT_PALETTE[idx % WIDGET_ACCENT_PALETTE.length]];
            const dimmed = hoveredIdx !== null && hoveredIdx !== idx;
            const active = hoveredIdx === idx;
            return (
              <circle
                key={p.label}
                cx={cx}
                cy={cy}
                r={active ? (p.size ?? 7) + 2.5 : p.size ?? 7}
                fill={color}
                fillOpacity={dimmed ? 0.2 : 0.78}
                stroke={color}
                strokeWidth={active ? "2.2" : "1.5"}
                onMouseEnter={() => setHoveredIdx(idx)}
                className="cursor-pointer"
              />
            );
          })}
        </svg>
        </ChartReveal>
        <div className="flex flex-wrap gap-2 text-[10px] text-fg-subtle">
          {pts.map((p, idx) => (
            <button
              key={p.label}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              className={`inline-flex items-center gap-1 cursor-pointer transition ${
                hoveredIdx === idx ? "font-semibold text-fg-default" : ""
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor:
                    WIDGET_ACCENT_HEX[WIDGET_ACCENT_PALETTE[idx % WIDGET_ACCENT_PALETTE.length]],
                }}
              />
              {p.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 11. Proportional Treemap with Hover Highlight & Value Reveal
  if (widget.widget_type === "treemap") {
    const vals = primarySeries.values;
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    return (
      <ChartReveal chartType="treemap">
      <div
        className="flex h-36 w-full gap-1.5 overflow-hidden rounded-xl"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {data.labels.map((label, idx) => {
          const val = vals[idx] ?? 0;
          const pct = Math.max(10, Math.round((val / total) * 100));
          const color = WIDGET_ACCENT_HEX[WIDGET_ACCENT_PALETTE[idx % WIDGET_ACCENT_PALETTE.length]];
          const dimmed = hoveredIdx !== null && hoveredIdx !== idx;
          return (
            <div
              key={label}
              onMouseEnter={() => setHoveredIdx(idx)}
              style={{
                flexGrow: Math.max(1, val),
                backgroundColor: color,
                opacity: dimmed ? 0.35 : 1,
              }}
              className="flex flex-col justify-between rounded-lg p-2.5 text-white min-w-[48px] cursor-pointer"
            >
              <span className="truncate text-[11px] font-semibold">{label}</span>
              <div>
                <div className="font-mono text-xs font-bold tabular-nums">{pct}%</div>
                {hoveredIdx === idx && (
                  <div className="font-mono text-[10px] opacity-90">
                    {formatValue(val, data.unit)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </ChartReveal>
    );
  }

  // 12. Ranked Leaderboard / Data Table with Row Highlight
  const rows = data.labels.map((label, idx) => ({
    label,
    value: primarySeries.values[idx] ?? 0,
    delta: data.series[1]?.values[idx],
  }));
  const maxRow = Math.max(...rows.map((r) => r.value), 1);

  return (
    <div className="space-y-1.5" onMouseLeave={() => setHoveredIdx(null)}>
      {rows.map((row, idx) => {
        const dimmed = hoveredIdx !== null && hoveredIdx !== idx;
        return (
          <div
            key={row.label}
            onMouseEnter={() => setHoveredIdx(idx)}
            className={`space-y-1 rounded-lg px-2 py-1 cursor-pointer ${
              hoveredIdx === idx ? "bg-white/[0.06]" : ""
            } ${dimmed ? "opacity-45" : "opacity-100"}`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-fg-default truncate">{row.label}</span>
              <span className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                {row.delta !== undefined && (
                  <span className="text-status-success">+{row.delta}%</span>
                )}
                <span className="text-fg-muted">{formatValue(row.value, data.unit)}</span>
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.round((row.value / maxRow) * 100)}%`,
                  backgroundColor: primaryColor,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
