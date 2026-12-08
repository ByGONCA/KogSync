"use client";

import React, { useMemo, useState } from "react";
import { BarChart3, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { WidgetChartRenderer } from "@/components/dashboard/overview/WidgetChartRenderer";
import {
  WIDGET_ACCENT_HEX,
  WIDGET_ACCENT_PALETTE,
  type MetricSnapshot,
  type OverviewWidget,
  type WidgetAccent,
  type WidgetType,
  type WorkspaceOverviewStats,
} from "@/components/dashboard/overview/types";
import type { PageBlock } from "@/lib/knowledge/page-blocks";

type WidgetBlock = Extract<PageBlock, { type: "widget" }>;

interface PageWidgetBlockProps {
  block: WidgetBlock;
  onChange: (updated: WidgetBlock) => void;
  snapshots?: MetricSnapshot[];
  stats?: WorkspaceOverviewStats;
}

const DEFAULT_SNAPSHOTS: MetricSnapshot[] = [
  { id: "s1", metric_key: "sync_and_queries", period_label: "W1", period_order: 1, value: 18, secondary_value: 12 },
  { id: "s2", metric_key: "sync_and_queries", period_label: "W2", period_order: 2, value: 27, secondary_value: 19 },
  { id: "s3", metric_key: "sync_and_queries", period_label: "W3", period_order: 3, value: 34, secondary_value: 25 },
  { id: "s4", metric_key: "sync_and_queries", period_label: "W4", period_order: 4, value: 49, secondary_value: 31 },
  { id: "s5", metric_key: "sync_and_queries", period_label: "Now", period_order: 5, value: 64, secondary_value: 42 },
];

const DEFAULT_STATS: WorkspaceOverviewStats = {
  member_count: 1,
  owner_count: 1,
  widget_count: 4,
  snapshot_count: 12,
  workspace_created_at: null,
};

const WIDGET_TYPE_OPTIONS: { value: WidgetType; label: string }[] = [
  { value: "kpi", label: "KPI Card" },
  { value: "area", label: "Area Chart" },
  { value: "bar", label: "Bar Chart" },
  { value: "donut", label: "Donut Chart" },
  { value: "gauge", label: "Gauge" },
  { value: "table", label: "Metric Table" },
];

const LIVE_METRIC_OPTIONS = [
  { value: "live_members", label: "Team Members" },
  { value: "live_widgets", label: "Active Widgets" },
  { value: "index_health", label: "Workspace Readiness" },
  { value: "sync_and_queries", label: "Context Activity" },
];

export function PageWidgetBlock({
  block,
  onChange,
  snapshots = DEFAULT_SNAPSHOTS,
  stats = DEFAULT_STATS,
}: PageWidgetBlockProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(block.title);
  const [subtitle, setSubtitle] = useState(block.subtitle ?? "");
  const [widgetType, setWidgetType] = useState<WidgetType>(block.widgetType);
  const [dataSource, setDataSource] = useState<"custom" | "live_workspace">(
    block.dataSource === "live_workspace" ? "live_workspace" : "custom"
  );
  const [metricKey, setMetricKey] = useState(block.config.metricKey ?? "live_members");
  const [accent, setAccent] = useState<WidgetAccent>(block.config.accent ?? "emerald");
  const [deltaLabel, setDeltaLabel] = useState(block.config.deltaLabel ?? "");
  const [labelsInput, setLabelsInput] = useState(
    (block.config.labels ?? ["W1", "W2", "W3", "W4", "Now"]).join(", ")
  );
  const [valuesInput, setValuesInput] = useState(
    (block.config.series?.[0]?.values ?? [24, 38, 45, 62, 78]).join(", ")
  );

  const overviewWidget: OverviewWidget = useMemo(
    () => ({
      id: block.id,
      workspace_id: "page-embed",
      title: block.title,
      subtitle: block.subtitle ?? null,
      widget_type: block.widgetType,
      data_source: block.dataSource,
      span: 2,
      position: 0,
      config: block.config,
      created_at: "",
      updated_at: "",
    }),
    [block]
  );

  const openEditor = () => {
    setTitle(block.title);
    setSubtitle(block.subtitle ?? "");
    setWidgetType(block.widgetType);
    setDataSource(block.dataSource === "live_workspace" ? "live_workspace" : "custom");
    setMetricKey(block.config.metricKey ?? "live_members");
    setAccent(block.config.accent ?? "emerald");
    setDeltaLabel(block.config.deltaLabel ?? "");
    setLabelsInput((block.config.labels ?? ["W1", "W2", "W3", "W4", "Now"]).join(", "));
    setValuesInput((block.config.series?.[0]?.values ?? [24, 38, 45, 62, 78]).join(", "));
    setEditing(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLabels = labelsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);
    const parsedValues = valuesInput
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n))
      .slice(0, 12);

    onChange({
      ...block,
      title: title.trim() || "Widget",
      subtitle: subtitle.trim() || undefined,
      widgetType,
      dataSource,
      config: {
        ...block.config,
        accent,
        deltaLabel: deltaLabel.trim() || undefined,
        ...(dataSource === "live_workspace"
          ? { metricKey }
          : {
              labels: parsedLabels.length > 0 ? parsedLabels : ["W1", "W2", "W3"],
              series: [
                {
                  name: title.trim() || "Value",
                  values: parsedValues.length > 0 ? parsedValues : [10, 25, 40],
                  color: accent,
                },
              ],
            }),
      },
    });
    setEditing(false);
  };

  return (
    <div className="rounded-xl border border-border-subtle bg-elevated/80 p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 strokeWidth={1.5} className="h-3.5 w-3.5 text-fg-muted shrink-0" />
            <h4 className="truncate text-sm font-semibold text-fg-default">{block.title}</h4>
          </div>
          {block.subtitle && (
            <p className="mt-0.5 truncate text-xs text-fg-muted">{block.subtitle}</p>
          )}
        </div>
        <Button
          type="button"
          variant="tertiary"
          size="sm"
          onClick={openEditor}
          className="h-7 px-2 text-xs text-fg-muted hover:text-fg-default shrink-0"
        >
          <SlidersHorizontal strokeWidth={1.5} className="h-3.5 w-3.5" />
          <span>Configure</span>
        </Button>
      </div>

      <div className="min-h-[140px]">
        <WidgetChartRenderer
          widget={overviewWidget}
          snapshots={snapshots}
          stats={stats}
        />
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Configure Page Widget</DialogTitle>
            <DialogDescription>
              Customize chart type, appearance, and data for this embedded widget.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={80}
                  className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Subtitle</label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  maxLength={120}
                  placeholder="Optional description"
                  className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Widget Type</label>
                <select
                  value={widgetType}
                  onChange={(e) => setWidgetType(e.target.value as WidgetType)}
                  className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                >
                  {WIDGET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Data Source</label>
                <select
                  value={dataSource}
                  onChange={(e) =>
                    setDataSource(e.target.value === "live_workspace" ? "live_workspace" : "custom")
                  }
                  className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                >
                  <option value="custom">Custom Series</option>
                  <option value="live_workspace">Live Workspace Metric</option>
                </select>
              </div>
            </div>

            {dataSource === "live_workspace" ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Workspace Metric
                </label>
                <select
                  value={metricKey}
                  onChange={(e) => setMetricKey(e.target.value)}
                  className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                >
                  {LIVE_METRIC_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">
                    Labels (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={labelsInput}
                    onChange={(e) => setLabelsInput(e.target.value)}
                    placeholder="W1, W2, W3, W4"
                    className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">
                    Values (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={valuesInput}
                    onChange={(e) => setValuesInput(e.target.value)}
                    placeholder="12, 24, 38, 52"
                    className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Accent</label>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {WIDGET_ACCENT_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAccent(c)}
                      aria-label={`Accent ${c}`}
                      className={`h-6 w-6 rounded-full border cursor-pointer ${
                        accent === c ? "ring-2 ring-fg-default ring-offset-2 ring-offset-surface" : "border-border-subtle"
                      }`}
                      style={{ backgroundColor: WIDGET_ACCENT_HEX[c] }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Delta Label</label>
                <input
                  type="text"
                  value={deltaLabel}
                  onChange={(e) => setDeltaLabel(e.target.value)}
                  maxLength={40}
                  placeholder="+12% this month"
                  className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-sm text-fg-default focus:border-border-strong focus:outline-none"
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit">Apply</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
