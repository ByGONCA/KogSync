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
    title: "Context Queries",
    subtitle: "Synapse & semantic lookups",
    widget_type: "kpi",
    data_source: "live_workspace",
    span: 1,
    position: 2,
    config: {
      accent: "emerald",
      metricKey: "sync_and_queries",
      deltaLabel: "12M trajectory",
      unit: "",
    },
  },
  {
    title: "Index Health",
    subtitle: "Workspace readiness target",
    widget_type: "gauge",
    data_source: "live_workspace",
    span: 1,
    position: 3,
    config: {
      accent: "teal",
      metricKey: "index_health",
      target: 100,
      unit: "%",
      labels: ["Health"],
      series: [{ name: "Health", values: [94], color: "teal" }],
    },
  },
  {
    title: "Knowledge Sync vs. Context Retrieval",
    subtitle: "Monthly workspace chunks & query volume",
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
    title: "Memory Distribution",
    subtitle: "Breakdown by workspace knowledge layer",
    widget_type: "donut",
    data_source: "custom",
    span: 2,
    position: 5,
    config: {
      accent: "teal",
      labels: ["Native Notes", "Vector Chunks", "Decisions & Specs", "Meeting Logs"],
      series: [{ name: "Share", values: [42, 28, 18, 12], color: "teal" }],
    },
  },
  {
    title: "Team Capability Radar",
    subtitle: "Cross-functional workspace coverage",
    widget_type: "radar",
    data_source: "custom",
    span: 2,
    position: 6,
    config: {
      accent: "iris",
      labels: ["Architecture", "Product", "Docs", "Velocity", "Security", "Ops"],
      series: [
        { name: "Current", values: [88, 76, 82, 79, 94, 72], color: "iris" },
        { name: "Target", values: [95, 85, 90, 88, 95, 85], color: "teal" },
      ],
    },
  },
  {
    title: "Knowledge Pipeline Funnel",
    subtitle: "Capture to verified synthesis",
    widget_type: "funnel",
    data_source: "custom",
    span: 2,
    position: 7,
    config: {
      accent: "amber",
      labels: ["Captured Notes", "Chunked & Embedded", "Linked in Graph", "Cited by Synapse"],
      series: [{ name: "Items", values: [1280, 1040, 760, 490], color: "amber" }],
    },
  },
  {
    title: "Weekly Activity Heatmap",
    subtitle: "Workspace contribution density (10 weeks)",
    widget_type: "heatmap",
    data_source: "custom",
    span: 2,
    position: 8,
    config: {
      accent: "emerald",
      labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      series: [
        { name: "Activity", values: [3, 6, 8, 5, 9, 2, 1, 4, 7, 9, 6, 8, 3, 2, 5, 8, 7, 9, 6, 4, 2, 6, 9, 8, 7, 10, 3, 2, 4, 7, 9, 8, 6, 2, 1], color: "emerald" },
      ],
    },
  },
  {
    title: "Team Output Leaderboard",
    subtitle: "Top workspace knowledge areas",
    widget_type: "table",
    data_source: "custom",
    span: 2,
    position: 9,
    config: {
      accent: "blue",
      unit: "pts",
      labels: ["Core Platform", "Design System", "Security & RLS", "Docs & Onboarding"],
      series: [
        { name: "Score", values: [96, 88, 94, 79], color: "blue" },
        { name: "Delta", values: [12, 8, 5, 14], color: "emerald" },
      ],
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
