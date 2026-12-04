"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { Workspace } from "@/types/database";
import type { DashboardSubTab, OverviewTab } from "./types";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import { ScrollReveal, ShimmerSkeleton } from "@/components/motion";
import {
  resolveWidgetIntegrationLogos,
  WidgetChartRenderer,
} from "./overview/WidgetChartRenderer";
import { WidgetStudioModal } from "./overview/WidgetStudioModal";
import type {
  FinanceSummaryWidgetData,
  MetricSnapshot,
  OverviewPayload,
  OverviewRange,
  OverviewWidget,
  WidgetConfig,
  WidgetDataSource,
  WidgetType,
  WorkspaceLiveMetrics,
  WorkspaceOverviewStats,
} from "./overview/types";

interface AnalyticsViewProps {
  workspace: Workspace | null;
  workspaceError?: string;
  activeSubTab?: DashboardSubTab;
  editMode?: boolean;
  range?: OverviewRange;
  refreshTick?: number;
  onExitEditMode?: () => void;
  overviewTabs?: OverviewTab[];
  onSelectView?: (view: "notes" | "memory") => void;
}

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

export function AnalyticsView({
  workspaceError,
  activeSubTab = "overview",
  editMode = false,
  range = "30D",
  refreshTick = 0,
  onExitEditMode,
  overviewTabs = [{ id: "overview", label: "Overview" }],
}: AnalyticsViewProps) {
  const [widgets, setWidgets] = useState<OverviewWidget[]>([]);
  const [snapshots, setSnapshots] = useState<MetricSnapshot[]>([]);
  const [stats, setStats] = useState<WorkspaceOverviewStats>(DEFAULT_STATS);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [editingWidget, setEditingWidget] = useState<OverviewWidget | null>(null);
  const [financeData, setFinanceData] = useState<FinanceSummaryWidgetData | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<WorkspaceLiveMetrics | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/finance/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setFinanceData(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const activeCategory = String(activeSubTab || "overview");
  const activeCategoryLabel =
    overviewTabs.find((t) => t.id === activeCategory)?.label ?? "Overview";

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/overview/widgets", { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Failed to load overview (${res.status})`);
      }
      const data = (await res.json()) as OverviewPayload;
      setWidgets(data.widgets ?? []);
      setSnapshots(data.snapshots ?? []);
      setStats(data.stats ?? DEFAULT_STATS);
      setLiveMetrics(data.liveMetrics ?? null);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : "Failed to load overview");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, refreshTick]);

  const visibleWidgets = useMemo(
    () =>
      widgets.filter((w) => {
        const cat = w.config?.category ?? "overview";
        return cat === activeCategory;
      }),
    [widgets, activeCategory]
  );

  const handleSaveWidget = async (payload: {
    id?: string;
    title: string;
    subtitle: string | null;
    widget_type: WidgetType;
    data_source: WidgetDataSource;
    span: 1 | 2 | 3 | 4;
    config: WidgetConfig;
  }) => {
    if (payload.id) {
      const res = await fetch(`/api/overview/widgets/${payload.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const { widget } = (await res.json()) as { widget: OverviewWidget };
        setWidgets((prev) => prev.map((w) => (w.id === widget.id ? widget : w)));
      }
    } else {
      const res = await fetch("/api/overview/widgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const { widget } = (await res.json()) as { widget: OverviewWidget };
        setWidgets((prev) => [...prev, widget]);
        setStats((s) => ({ ...s, widget_count: s.widget_count + 1 }));
      }
    }
  };

  const handleDeleteWidget = async (id: string) => {
    const prev = widgets;
    setWidgets((cur) => cur.filter((w) => w.id !== id));
    const res = await fetch(`/api/overview/widgets/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setWidgets(prev);
    } else {
      setStats((s) => ({ ...s, widget_count: Math.max(0, s.widget_count - 1) }));
    }
  };

  const handleDuplicateWidget = async (w: OverviewWidget) => {
    await handleSaveWidget({
      title: `${w.title} (Copy)`,
      subtitle: w.subtitle,
      widget_type: w.widget_type,
      data_source: w.data_source,
      span: w.span,
      config: w.config,
    });
  };

  const handleCycleSpan = async (w: OverviewWidget) => {
    const nextSpan = ((w.span % 4) + 1) as 1 | 2 | 3 | 4;
    setWidgets((prev) =>
      prev.map((item) => (item.id === w.id ? { ...item, span: nextSpan } : item))
    );
    await fetch(`/api/overview/widgets/${w.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ span: nextSpan }),
    });
  };

  const handleMoveWidget = async (widgetId: string, direction: -1 | 1) => {
    const visibleIdx = visibleWidgets.findIndex((w) => w.id === widgetId);
    const targetVisibleIdx = visibleIdx + direction;
    if (visibleIdx < 0 || targetVisibleIdx < 0 || targetVisibleIdx >= visibleWidgets.length) {
      return;
    }

    const swapTargetId = visibleWidgets[targetVisibleIdx].id;
    const idxA = widgets.findIndex((w) => w.id === widgetId);
    const idxB = widgets.findIndex((w) => w.id === swapTargetId);
    if (idxA < 0 || idxB < 0) return;

    const reordered = [...widgets];
    const temp = reordered[idxA];
    reordered[idxA] = reordered[idxB];
    reordered[idxB] = temp;
    setWidgets(reordered);

    await fetch("/api/overview/widgets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: reordered.map((w) => w.id) }),
    });
  };

  const handleResetDefaults = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/overview/widgets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as { widgets: OverviewWidget[] };
        setWidgets(data.widgets ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full px-6 py-5 md:px-8 space-y-5">
      {/* Edit Mode Banner (only shown when editing) */}
      {editMode && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-primary/30 bg-brand-primary/10 px-3 py-1.5">
          <span className="text-xs font-semibold text-brand-primary">
            Editing · {activeCategoryLabel}
          </span>
          <span className="text-[11px] text-fg-muted hidden sm:inline">
            Rename or add categories above, or customize widgets below
          </span>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingWidget(null);
              setStudioOpen(true);
            }}
            className="ml-1"
          >
            <Plus />
            <span>Add Widget</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleResetDefaults}
          >
            <RotateCcw />
            <span>Reset</span>
          </Button>
          {onExitEditMode && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onExitEditMode}
            >
              Done
            </Button>
          )}
        </div>
      )}

      {(workspaceError || fetchError) && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-[13px] text-amber-500">
          <strong>Notice:</strong> {workspaceError || fetchError}
        </div>
      )}

      {/* Dynamic 4-Column Widget Grid */}
      {loading && widgets.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <ShimmerSkeleton
              key={idx}
              className={`h-36 rounded-xl border border-border-subtle bg-elevated/60 ${
                idx >= 4 ? "lg:col-span-2 h-56" : ""
              }`}
            />
          ))}
        </div>
      ) : visibleWidgets.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl border border-border-subtle px-6 py-14 text-center">
          <p className="text-sm font-medium text-fg-default">
            No widgets in {activeCategoryLabel} yet
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            {editMode
              ? "Add a custom chart or live telemetry widget to this tab."
              : "Switch on Edit mode in the top bar to add widgets to this tab."}
          </p>
          {editMode && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingWidget(null);
                setStudioOpen(true);
              }}
              className="mt-4"
            >
              <Plus />
              <span>Add Widget to {activeCategoryLabel}</span>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {visibleWidgets.map((widget, idx) => (
            <ScrollReveal
              key={widget.id}
              variant={(["up", "scale", "left"] as const)[idx % 3]}
              repeat
              delayMs={(idx % 4) * 45}
              className={SPAN_CLASS[widget.span] ?? "lg:col-span-2"}
            >
            <div
              className={`surface-card relative flex h-full flex-col rounded-xl border p-4 ${
                editMode
                  ? "border-brand-primary/35 ring-1 ring-brand-primary/10"
                  : ""
              }`}
            >
              {/* Widget Header */}
              <div className="mb-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-xs font-semibold text-fg-default">
                    {widget.title}
                  </h2>
                  {widget.subtitle && (
                    <p className="mt-0.5 truncate text-[11px] text-fg-subtle">
                      {widget.subtitle}
                    </p>
                  )}
                </div>

                {/* Corner Integration Logos (when not editing) */}
                {!editMode && (() => {
                  const logos = resolveWidgetIntegrationLogos(widget, financeData, liveMetrics);
                  if (logos.length === 0) return null;
                  return (
                    <div
                      className="flex items-center -space-x-1.5 shrink-0 pt-0.5"
                      title={logos.map((l) => l.name).join(", ")}
                    >
                      {logos.slice(0, 3).map((logo) => (
                        <span
                          key={logo.providerId}
                          className="flex h-6 w-6 items-center justify-center rounded-full border border-border-subtle bg-elevated p-1 shadow-xs"
                        >
                          <img
                            src={logo.logoSrc}
                            alt={logo.name}
                            className={`h-3.5 w-3.5 object-contain ${
                              logo.darkInvert ? "dark:invert" : ""
                            }`}
                          />
                        </span>
                      ))}
                      {logos.length > 3 && (
                        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border-subtle bg-elevated text-[9px] font-semibold text-fg-muted">
                          +{logos.length - 3}
                        </span>
                      )}
                    </div>
                  );
                })()}

                {/* Controls appear ONLY in Edit Mode */}
                {editMode && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveWidget(widget.id, -1)}
                      disabled={idx === 0}
                      title="Move earlier"
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-border-subtle bg-surface text-fg-muted hover:text-fg-default disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveWidget(widget.id, 1)}
                      disabled={idx === visibleWidgets.length - 1}
                      title="Move later"
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-border-subtle bg-surface text-fg-muted hover:text-fg-default disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCycleSpan(widget)}
                      title="Resize width (1–4 cols)"
                      className="h-6 rounded-md border border-border-subtle bg-surface px-1.5 font-mono text-[10px] font-medium text-fg-muted hover:text-fg-default cursor-pointer"
                    >
                      {widget.span}w
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateWidget(widget)}
                      title="Duplicate widget"
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-border-subtle bg-surface text-fg-muted hover:text-fg-default cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingWidget(widget);
                        setStudioOpen(true);
                      }}
                      title="Edit widget"
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-border-subtle bg-surface text-fg-muted hover:text-fg-default cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <HoldButton
                      type="button"
                      onConfirm={() => handleDeleteWidget(widget.id)}
                      title="Hold to delete widget"
                      aria-label={`Delete ${widget.title}`}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-surface text-fg-muted hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </HoldButton>
                  </div>
                )}
              </div>

              {/* Dynamic Chart / Graphic */}
              <WidgetChartRenderer
                widget={widget}
                snapshots={snapshots}
                stats={stats}
                rangeOverride={range}
                financeData={financeData}
                liveMetrics={liveMetrics}
              />
            </div>
            </ScrollReveal>
          ))}
        </div>
      )}

      {studioOpen && (
        <WidgetStudioModal
          key={editingWidget?.id ?? `new-${activeCategory}`}
          open={studioOpen}
          editingWidget={editingWidget}
          defaultCategory={activeCategory}
          overviewTabs={overviewTabs}
          snapshots={snapshots}
          stats={stats}
          financeData={financeData}
          liveMetrics={liveMetrics}
          onClose={() => {
            setStudioOpen(false);
            setEditingWidget(null);
          }}
          onSave={handleSaveWidget}
        />
      )}
    </div>
  );
}
