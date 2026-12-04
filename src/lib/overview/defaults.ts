import type { WidgetConfig, WidgetDataSource, WidgetType } from "@/components/dashboard/overview/types";

export interface SeedWidgetInput {
  title: string;
  subtitle: string;
  widget_type: WidgetType;
  data_source: WidgetDataSource;
  span: 1 | 2 | 3 | 4;
  position: number;
  config: WidgetConfig;
}

export const DEFAULT_OVERVIEW_WIDGETS: SeedWidgetInput[] = [
  {
    title: "Team Members",
    subtitle: "Active seats in this workspace",
    widget_type: "kpi",
    data_source: "live_workspace",
    span: 1,
    position: 0,
    config: {
      accent: "emerald",
      metricKey: "live_members",
      deltaLabel: "Live workspace data",
      labels: ["W1", "W2", "W3", "W4", "W5", "W6", "Now"],
      series: [{ name: "Members", values: [1, 1, 1, 1, 1, 1, 1], color: "emerald" }],
    },
  },
  {
    title: "Active Widgets",
    subtitle: "Custom graphics on this board",
    widget_type: "kpi",
    data_source: "live_workspace",
    span: 1,
    position: 1,
    config: {
      accent: "iris",
      metricKey: "live_widgets",
      deltaLabel: "Persisted in Supabase",
      labels: ["W1", "W2", "W3", "W4", "W5", "W6", "Now"],
      series: [{ name: "Widgets", values: [3, 4, 5, 6, 7, 8, 9], color: "iris" }],
    },
  },
  {
    title: "Connected Integrations",
    subtitle: "Active external connections & synced items",
    widget_type: "kpi",
    data_source: "live_workspace",
    span: 1,
    position: 2,
    config: {
      accent: "emerald",
      metricKey: "live_integrations",
      unit: "",
    },
  },
  {
    title: "Index Health",
    subtitle: "Workspace readiness & sync status",
    widget_type: "gauge",
    data_source: "live_workspace",
    span: 1,
    position: 3,
    config: {
      accent: "teal",
      metricKey: "index_health",
      target: 100,
      unit: "%",
    },
  },
  {
    title: "Workspace & Integration Activity",
    subtitle: "Weekly native items vs. synced integration events",
    widget_type: "area",
    data_source: "live_workspace",
    span: 2,
    position: 4,
    config: {
      accent: "emerald",
      metricKey: "sync_and_queries",
      range: "30D",
    },
  },
  {
    title: "Workspace Content Mix",
    subtitle: "Pages, tasks, whiteboards, calendar & synced items",
    widget_type: "donut",
    data_source: "live_workspace",
    span: 2,
    position: 5,
    config: {
      accent: "teal",
      metricKey: "workspace_knowledge_mix",
    },
  },
  {
    title: "Connected Integration Activity",
    subtitle: "Synced records by connected provider",
    widget_type: "bar",
    data_source: "live_workspace",
    span: 2,
    position: 6,
    config: {
      accent: "iris",
      metricKey: "integration_activity",
    },
  },
  {
    title: "Workspace Pipeline Funnel",
    subtitle: "Total items to completed tasks & AI threads",
    widget_type: "funnel",
    data_source: "live_workspace",
    span: 2,
    position: 7,
    config: {
      accent: "amber",
      metricKey: "workspace_pipeline_funnel",
    },
  },
  {
    title: "Weekly Activity Heatmap",
    subtitle: "Real workspace & integration activity (20 weeks)",
    widget_type: "heatmap",
    data_source: "live_workspace",
    span: 2,
    position: 8,
    config: {
      accent: "emerald",
      metricKey: "workspace_activity_heatmap",
    },
  },
  {
    title: "Workspace Breakdown",
    subtitle: "Top active modules & integrations",
    widget_type: "table",
    data_source: "live_workspace",
    span: 2,
    position: 9,
    config: {
      accent: "blue",
      metricKey: "workspace_leaderboard",
    },
  },
];

export interface SeedSnapshotInput {
  metric_key: string;
  period_label: string;
  period_order: number;
  value: number;
  secondary_value: number | null;
}

export const DEFAULT_METRIC_SNAPSHOTS: SeedSnapshotInput[] = [
  { metric_key: "sync_and_queries", period_label: "Jan", period_order: 1, value: 2200, secondary_value: 1400 },
  { metric_key: "sync_and_queries", period_label: "Feb", period_order: 2, value: 3100, secondary_value: 2100 },
  { metric_key: "sync_and_queries", period_label: "Mar", period_order: 3, value: 6200, secondary_value: 4400 },
  { metric_key: "sync_and_queries", period_label: "Apr", period_order: 4, value: 5600, secondary_value: 4100 },
  { metric_key: "sync_and_queries", period_label: "May", period_order: 5, value: 5100, secondary_value: 3900 },
  { metric_key: "sync_and_queries", period_label: "Jun", period_order: 6, value: 5900, secondary_value: 4600 },
  { metric_key: "sync_and_queries", period_label: "Jul", period_order: 7, value: 3800, secondary_value: 2900 },
  { metric_key: "sync_and_queries", period_label: "Aug", period_order: 8, value: 2900, secondary_value: 2300 },
  { metric_key: "sync_and_queries", period_label: "Sep", period_order: 9, value: 6800, secondary_value: 5200 },
  { metric_key: "sync_and_queries", period_label: "Oct", period_order: 10, value: 7400, secondary_value: 5800 },
  { metric_key: "sync_and_queries", period_label: "Nov", period_order: 11, value: 8600, secondary_value: 6700 },
  { metric_key: "sync_and_queries", period_label: "Dec", period_order: 12, value: 9400, secondary_value: 7300 },
];
