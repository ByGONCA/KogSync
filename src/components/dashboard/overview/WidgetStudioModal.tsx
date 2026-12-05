"use client";

import React, { useState } from "react";
import {
  Activity,
  BarChart3,
  CalendarDays,
  CircleDot,
  Filter,
  Gauge,
  Grid3X3,
  Layers,
  LayoutGrid,
  PieChart,
  Radar,
  ScatterChart,
  Table2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { WidgetChartRenderer } from "./WidgetChartRenderer";
import {
  WIDGET_ACCENT_HEX,
  WIDGET_ACCENT_PALETTE,
  type FinanceSummaryWidgetData,
  type MetricSnapshot,
  type OverviewCategory,
  type OverviewWidget,
  type WidgetAccent,
  type WidgetConfig,
  type WidgetDataSource,
  type WidgetType,
  type WorkspaceLiveMetrics,
  type WorkspaceOverviewStats,
} from "./types";

interface WidgetStudioModalProps {
  open: boolean;
  editingWidget: OverviewWidget | null;
  defaultCategory?: OverviewCategory;
  overviewTabs?: { id: string; label: string }[];
  snapshots: MetricSnapshot[];
  stats: WorkspaceOverviewStats;
  financeData?: FinanceSummaryWidgetData | null;
  liveMetrics?: WorkspaceLiveMetrics | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    title: string;
    subtitle: string | null;
    widget_type: WidgetType;
    data_source: WidgetDataSource;
    span: 1 | 2 | 3 | 4;
    config: WidgetConfig;
  }) => Promise<void>;
}

const CHART_TYPES: {
  id: WidgetType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "kpi", label: "KPI Card", icon: Activity },
  { id: "area", label: "Area / Line", icon: Layers },
  { id: "bar", label: "Bar Chart", icon: BarChart3 },
  { id: "stacked_bar", label: "Stacked Bar", icon: BarChart3 },
  { id: "donut", label: "Donut Ring", icon: PieChart },
  { id: "radar", label: "Radar Spider", icon: Radar },
  { id: "heatmap", label: "Heatmap", icon: Grid3X3 },
  { id: "funnel", label: "Funnel", icon: Filter },
  { id: "gauge", label: "Target Gauge", icon: Gauge },
  { id: "scatter", label: "Scatter Plot", icon: ScatterChart },
  { id: "treemap", label: "Treemap", icon: LayoutGrid },
  { id: "table", label: "Leaderboard", icon: Table2 },
  { id: "revenue_calendar", label: "Revenue Calendar", icon: CalendarDays },
];

const TEAM_PRESETS: {
  name: string;
  title: string;
  subtitle: string;
  widget_type: WidgetType;
  span: 1 | 2 | 3 | 4;
  accent: WidgetAccent;
  labels: string;
  values: string;
  seriesName: string;
  unit: string;
}[] = [
  {
    name: "Team Velocity",
    title: "Sprint Team Velocity",
    subtitle: "Story points delivered per sprint",
    widget_type: "bar",
    span: 2,
    accent: "blue",
    labels: "Sprint 1, Sprint 2, Sprint 3, Sprint 4, Sprint 5",
    values: "34, 42, 39, 51, 58",
    seriesName: "Points",
    unit: "pts",
  },
  {
    name: "Team Radar",
    title: "Engineering & Product Balance",
    subtitle: "Team capability across 6 pillars",
    widget_type: "radar",
    span: 2,
    accent: "iris",
    labels: "Frontend, Backend, Infra, Design, QA, Docs",
    values: "90, 84, 78, 88, 72, 85",
    seriesName: "Team Score",
    unit: "%",
  },
  {
    name: "Revenue Funnel",
    title: "Workspace Adoption Funnel",
    subtitle: "Signups to active weekly teams",
    widget_type: "funnel",
    span: 2,
    accent: "amber",
    labels: "Visitors, Signups, Created Workspace, Active Team",
    values: "4200, 1180, 640, 390",
    seriesName: "Users",
    unit: "",
  },
  {
    name: "Budget Treemap",
    title: "Team Resource Allocation",
    subtitle: "Share of effort by initiative",
    widget_type: "treemap",
    span: 2,
    accent: "emerald",
    labels: "Core App, Synapse AI, Security, Growth",
    values: "45, 25, 18, 12",
    seriesName: "Allocation",
    unit: "%",
  },
  {
    name: "Engineering Health",
    title: "Engineering Pipeline & Errors",
    subtitle: "PRs, sprint tickets, and unresolved alerts",
    widget_type: "bar",
    span: 2,
    accent: "iris",
    labels: "Open PRs, Linear Issues, Jira Tickets, Sentry Errors, Active Flags",
    values: "8, 14, 11, 3, 9",
    seriesName: "Items",
    unit: "",
  },
];

export function WidgetStudioModal({
  open,
  editingWidget,
  defaultCategory = "overview",
  overviewTabs = [{ id: "overview", label: "Overview" }],
  snapshots,
  stats,
  financeData,
  liveMetrics,
  onClose,
  onSave,
}: WidgetStudioModalProps) {
  const [title, setTitle] = useState(editingWidget?.title ?? "Team Velocity");
  const [subtitle, setSubtitle] = useState(
    editingWidget?.subtitle ?? "Custom team graphic synced to workspace"
  );
  const [category, setCategory] = useState<OverviewCategory>(
    editingWidget?.config?.category ?? defaultCategory
  );
  const [widgetType, setWidgetType] = useState<WidgetType>(
    editingWidget?.widget_type ?? "bar"
  );
  const [dataSource, setDataSource] = useState<WidgetDataSource>(
    editingWidget?.data_source ?? "custom"
  );
  const [metricKey, setMetricKey] = useState(
    editingWidget?.config?.metricKey ?? "sync_and_queries"
  );
  const [span, setSpan] = useState<1 | 2 | 3 | 4>(editingWidget?.span ?? 2);
  const [accent, setAccent] = useState<WidgetAccent>(
    editingWidget?.config?.accent ?? "emerald"
  );
  const [customColor, setCustomColor] = useState<string>(
    editingWidget?.config?.customColor ?? ""
  );
  const [secondaryColor, setSecondaryColor] = useState<string>(
    editingWidget?.config?.secondaryColor ?? ""
  );
  const [labelsInput, setLabelsInput] = useState(
    (editingWidget?.config?.labels ?? ["Mon", "Tue", "Wed", "Thu", "Fri"]).join(", ")
  );
  const [seriesName, setSeriesName] = useState(
    editingWidget?.config?.series?.[0]?.name ?? "Primary"
  );
  const [valuesInput, setValuesInput] = useState(
    (editingWidget?.config?.series?.[0]?.values ?? [28, 44, 39, 62, 74]).join(", ")
  );
  const [unit, setUnit] = useState(editingWidget?.config?.unit ?? "");
  const [target, setTarget] = useState(String(editingWidget?.config?.target ?? 100));
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const parsedLabels = labelsInput
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const parsedValues = valuesInput
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => !Number.isNaN(n));

  const builtConfig: WidgetConfig = {
    category,
    accent,
    customColor: customColor.trim() || undefined,
    secondaryColor: secondaryColor.trim() || undefined,
    unit,
    target: Number(target) || 100,
    metricKey: dataSource === "live_workspace" || dataSource === "finance_live" ? metricKey : undefined,
    labels: parsedLabels.length > 0 ? parsedLabels : ["A", "B", "C"],
    series: [
      {
        name: seriesName.trim() || "Series",
        values: parsedValues.length > 0 ? parsedValues : [10, 20, 30],
        color: accent,
        hex: customColor.trim() || undefined,
      },
    ],
  };

  const previewWidget: OverviewWidget = {
    id: editingWidget?.id ?? "preview",
    workspace_id: editingWidget?.workspace_id ?? "preview",
    title: title || "Untitled Widget",
    subtitle: subtitle || null,
    widget_type: widgetType,
    data_source: dataSource,
    span,
    position: 0,
    config: builtConfig,
    created_at: "",
    updated_at: "",
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onSave({
        id: editingWidget?.id,
        title: title.trim(),
        subtitle: subtitle.trim() || null,
        widget_type: widgetType,
        data_source: dataSource,
        span,
        config: builtConfig,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingWidget ? "Customize Widget" : "Widget & Graphic Studio"}
      className="kogsync-scrim-enter fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        className="kogsync-tab-enter w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-fg-default">
              {editingWidget ? "Customize Widget" : "Widget & Graphic Studio"}
            </h2>
            <p className="text-[11px] text-fg-muted mt-0.5">
              Build custom charts, team graphics, or bind live workspace telemetry.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close studio"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-5 gap-5 p-5">
          {/* Left Configuration Column */}
          <div className="lg:col-span-3 space-y-4">
            {!editingWidget && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle mb-2">
                  Quick Team Templates
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TEAM_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        setTitle(p.title);
                        setSubtitle(p.subtitle);
                        setWidgetType(p.widget_type);
                        setSpan(p.span);
                        setAccent(p.accent);
                        setDataSource("custom");
                        setLabelsInput(p.labels);
                        setValuesInput(p.values);
                        setSeriesName(p.seriesName);
                        setUnit(p.unit);
                      }}
                      className="rounded-lg border border-border-subtle bg-elevated px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default transition cursor-pointer"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1">
                  Widget Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default focus:border-brand-primary/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1">
                  Subtitle
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default focus:border-brand-primary/60 focus:outline-none"
                />
              </div>
            </div>

            {/* Chart Type Selector (12 types) */}
            <div>
              <label className="block text-[11px] font-medium text-fg-muted mb-1.5">
                Graphic / Chart Type (13 available)
              </label>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                {CHART_TYPES.map((ct) => {
                  const Icon = ct.icon;
                  const active = widgetType === ct.id;
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => setWidgetType(ct.id)}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition cursor-pointer ${
                        active
                          ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                          : "border-border-subtle bg-elevated text-fg-muted hover:text-fg-default"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{ct.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Category / Tab Selector */}
            <div>
              <label className="block text-[11px] font-medium text-fg-muted mb-1">
                Dashboard Category
              </label>
              <div className="flex flex-wrap gap-1.5">
                {overviewTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategory(tab.id)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      category === tab.id
                        ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                        : "border-border-subtle bg-elevated text-fg-muted hover:text-fg-default"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Data Source & Layout */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1">
                  Data Source
                </label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDataSource("live_workspace")}
                    className={`flex-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      dataSource === "live_workspace"
                        ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                        : "border-border-subtle bg-elevated text-fg-muted"
                    }`}
                  >
                    Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDataSource("finance_live");
                      if (!metricKey.startsWith("finance_")) {
                        setMetricKey("finance_volume_by_provider");
                      }
                    }}
                    className={`flex-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      dataSource === "finance_live"
                        ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                        : "border-border-subtle bg-elevated text-fg-muted"
                    }`}
                  >
                    Live Finance
                  </button>
                  <button
                    type="button"
                    onClick={() => setDataSource("custom")}
                    className={`flex-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      dataSource === "custom"
                        ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                        : "border-border-subtle bg-elevated text-fg-muted"
                    }`}
                  >
                    Custom
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1">
                  Grid Width
                </label>
                <div className="flex gap-1.5">
                  {([1, 2, 3, 4] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSpan(s)}
                      className={`flex-1 rounded-xl border py-1.5 text-xs font-medium transition cursor-pointer ${
                        span === s
                          ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                          : "border-border-subtle bg-elevated text-fg-muted"
                      }`}
                    >
                      {s} col{s > 1 ? "s" : ""}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {dataSource === "live_workspace" ? (
              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1">
                  Live Workspace Metric
                </label>
                <select
                  value={metricKey}
                  onChange={(e) => setMetricKey(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default focus:outline-none"
                >
                  <option value="sync_and_queries">Workspace &amp; Integration Activity</option>
                  <option value="workspace_knowledge_mix">Workspace Content Mix</option>
                  <option value="integration_activity">Connected Integration Activity</option>
                  <option value="workspace_activity_heatmap">Weekly Activity Heatmap</option>
                  <option value="workspace_pipeline_funnel">Workspace Pipeline Funnel</option>
                  <option value="workspace_leaderboard">Workspace Breakdown</option>
                  <option value="live_integrations">Connected Integrations</option>
                  <option value="live_members">Active Workspace Team Members</option>
                  <option value="live_widgets">Active Overview Widgets</option>
                  <option value="index_health">Workspace Index Health (%)</option>
                </select>
              </div>
            ) : dataSource === "finance_live" ? (
              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1">
                  Live Finance Metric
                </label>
                <select
                  value={metricKey}
                  onChange={(e) => setMetricKey(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default focus:outline-none"
                >
                  <option value="finance_volume_by_provider">Volume by Connected Provider</option>
                  <option value="finance_currency_totals">Invoiced vs. Settled by Currency</option>
                  <option value="finance_pnl_cashflow">Gross vs. Net Cashflow (P&amp;L)</option>
                  <option value="finance_mrr_arr">Recurring Revenue (MRR &amp; ARR)</option>
                  <option value="finance_cashflow_forecast">30 / 60 / 90-Day Cashflow Forecast</option>
                  <option value="finance_open_balance">Open Balance vs. Invoiced Total</option>
                  <option value="finance_activity_counts">Synced Invoices, Transactions &amp; Orders</option>
                </select>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-border-subtle bg-elevated/50 p-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-medium text-fg-muted mb-1">
                      Series Name
                    </label>
                    <input
                      type="text"
                      value={seriesName}
                      onChange={(e) => setSeriesName(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-fg-default focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-fg-muted mb-1">
                      Unit (e.g. %, pts, $)
                    </label>
                    <input
                      type="text"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-fg-default focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-fg-muted mb-1">
                      Target (for Gauge)
                    </label>
                    <input
                      type="number"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-fg-default focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-fg-muted mb-1">
                    Labels (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={labelsInput}
                    onChange={(e) => setLabelsInput(e.target.value)}
                    className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-fg-default focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-fg-muted mb-1">
                    Values (comma-separated numbers)
                  </label>
                  <input
                    type="text"
                    value={valuesInput}
                    onChange={(e) => setValuesInput(e.target.value)}
                    className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs font-mono text-fg-default focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Color Accent + Custom Hex Pickers */}
            <div className="space-y-2.5 rounded-xl border border-border-subtle bg-elevated/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-fg-muted">Color Theme</span>
                <div className="flex flex-wrap items-center gap-2">
                  {WIDGET_ACCENT_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setAccent(c);
                        setCustomColor("");
                      }}
                      title={c}
                      style={{ backgroundColor: WIDGET_ACCENT_HEX[c] }}
                      className={`h-6 w-6 rounded-full cursor-pointer flex items-center justify-center ${
                        accent === c && !customColor
                          ? "ring-2 ring-fg-default ring-offset-2 ring-offset-surface"
                          : "opacity-80 hover:opacity-100"
                      }`}
                    >
                      {accent === c && !customColor && (
                        <CircleDot className="h-3 w-3 text-[#060608]" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-border-subtle">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-fg-muted">Primary Custom Hex</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={customColor || WIDGET_ACCENT_HEX[accent]}
                      onChange={(e) => setCustomColor(e.target.value)}
                      className="h-6 w-7 cursor-pointer rounded border border-border-subtle bg-transparent p-0"
                    />
                    <input
                      type="text"
                      value={customColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      placeholder={WIDGET_ACCENT_HEX[accent]}
                      className="w-20 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-[11px] font-mono text-fg-default focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-fg-muted">Secondary Hex</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={secondaryColor || "#a78bfa"}
                      onChange={(e) => setSecondaryColor(e.target.value)}
                      className="h-6 w-7 cursor-pointer rounded border border-border-subtle bg-transparent p-0"
                    />
                    <input
                      type="text"
                      value={secondaryColor}
                      onChange={(e) => setSecondaryColor(e.target.value)}
                      placeholder="#a78bfa"
                      className="w-20 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-[11px] font-mono text-fg-default focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Live Preview Column */}
          <div className="lg:col-span-2 flex flex-col justify-between rounded-2xl border border-border-subtle bg-elevated/60 p-4">
            <div>
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Live Preview
                </span>
                <span className="rounded-md border border-border-subtle bg-surface px-2 py-0.5 text-[10px] text-fg-muted">
                  {dataSource === "live_workspace"
                    ? "Live Workspace"
                    : dataSource === "finance_live"
                    ? "Live Finance"
                    : "Custom"}
                </span>
              </div>

              <div className="surface-card rounded-xl border border-border-subtle p-4">
                <div className="mb-3">
                  <h3 className="text-xs font-semibold text-fg-default truncate">
                    {title || "Untitled Widget"}
                  </h3>
                  {subtitle && (
                    <p className="text-[11px] text-fg-subtle truncate">{subtitle}</p>
                  )}
                </div>
                <WidgetChartRenderer
                  widget={previewWidget}
                  snapshots={snapshots}
                  stats={stats}
                  financeData={financeData}
                  liveMetrics={liveMetrics}
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={saving || !title.trim()}
              >
                {saving ? "Saving..." : editingWidget ? "Save Changes" : "Add to Overview"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
