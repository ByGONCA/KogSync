export type WidgetType =
  | "kpi"
  | "area"
  | "bar"
  | "stacked_bar"
  | "donut"
  | "radar"
  | "heatmap"
  | "funnel"
  | "gauge"
  | "scatter"
  | "treemap"
  | "table";

export type WidgetDataSource = "live_workspace" | "custom";

export type WidgetAccent = "silver" | "emerald" | "amber" | "iris" | "rose" | "teal" | "blue";

export type OverviewRange = "1D" | "7D" | "30D" | "90D" | "1Y" | "3M" | "6M" | "12M";

export type OverviewCategory = string;

export interface WidgetSeries {
  name: string;
  values: number[];
  color?: WidgetAccent;
  hex?: string;
}

export interface WidgetConfig {
  category?: OverviewCategory;
  accent?: WidgetAccent;
  customColor?: string;
  secondaryColor?: string;
  metricKey?: string;
  range?: OverviewRange;
  unit?: string;
  target?: number;
  deltaLabel?: string;
  labels?: string[];
  series?: WidgetSeries[];
  // For scatter: x, y, size, label
  points?: { x: number; y: number; size?: number; label: string }[];
}

export interface OverviewWidget {
  id: string;
  workspace_id: string;
  title: string;
  subtitle: string | null;
  widget_type: WidgetType;
  data_source: WidgetDataSource;
  span: 1 | 2 | 3 | 4;
  position: number;
  config: WidgetConfig;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceOverviewStats {
  member_count: number;
  owner_count: number;
  widget_count: number;
  snapshot_count: number;
  workspace_created_at: string | null;
}

export interface MetricSnapshot {
  id: string;
  metric_key: string;
  period_label: string;
  period_order: number;
  value: number;
  secondary_value: number | null;
}

export interface OverviewPayload {
  widgets: OverviewWidget[];
  snapshots: MetricSnapshot[];
  stats: WorkspaceOverviewStats;
}

export const WIDGET_ACCENT_HEX: Record<WidgetAccent, string> = {
  silver: "#e4e4e7",
  emerald: "#10b981",
  amber: "#f59e0b",
  iris: "#a78bfa",
  rose: "#fb7185",
  teal: "#2dd4bf",
  blue: "#60a5fa",
};

export const WIDGET_ACCENT_PALETTE: WidgetAccent[] = [
  "emerald",
  "silver",
  "amber",
  "iris",
  "teal",
  "rose",
  "blue",
];
