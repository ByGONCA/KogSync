export type WhiteboardToolId =
  | "select"
  | "hand"
  | "sticky"
  | "text"
  | "rect"
  | "rounded"
  | "ellipse"
  | "diamond"
  | "connector"
  | "pen"
  | "eraser"
  | "frame"
  | "card"
  | "image";

export type StickyColorId =
  | "yellow"
  | "blue"
  | "green"
  | "purple"
  | "pink"
  | "orange"
  | "gray";

export interface StickyPaletteEntry {
  id: StickyColorId;
  label: string;
  bg: string;
  border: string;
  text: string;
  swatch: string;
}

export const STICKY_PALETTE: Record<StickyColorId, StickyPaletteEntry> = {
  yellow: {
    id: "yellow",
    label: "Amber",
    bg: "#fef08a",
    border: "#eab308",
    text: "#1e1b09",
    swatch: "#facc15",
  },
  blue: {
    id: "blue",
    label: "Sky",
    bg: "#bfdbfe",
    border: "#60a5fa",
    text: "#0c1b33",
    swatch: "#60a5fa",
  },
  green: {
    id: "green",
    label: "Mint",
    bg: "#bbf7d0",
    border: "#4ade80",
    text: "#0a2815",
    swatch: "#4ade80",
  },
  purple: {
    id: "purple",
    label: "Lavender",
    bg: "#ddd6fe",
    border: "#a78bfa",
    text: "#1d1136",
    swatch: "#a78bfa",
  },
  pink: {
    id: "pink",
    label: "Rose",
    bg: "#fecdd3",
    border: "#fb7185",
    text: "#2e0d15",
    swatch: "#fb7185",
  },
  orange: {
    id: "orange",
    label: "Peach",
    bg: "#fed7aa",
    border: "#fb923c",
    text: "#2c1406",
    swatch: "#fb923c",
  },
  gray: {
    id: "gray",
    label: "Slate",
    bg: "#e4e4e7",
    border: "#a1a1aa",
    text: "#18181b",
    swatch: "#a1a1aa",
  },
};

export const STROKE_COLORS = [
  "#0f172a",
  "#475569",
  "#2563eb",
  "#059669",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#db2777",
  "#f8fafc",
] as const;

export const FILL_COLORS = [
  "transparent",
  "#ffffff",
  "#eff6ff",
  "#ecfdf5",
  "#fefce8",
  "#f5f3ff",
  "#fff1f2",
  "#1e293b",
] as const;

export type StrokeRoughStyle = "clean" | "sketch";
export type ShapeKind = "rectangle" | "rounded" | "ellipse" | "diamond";
export type LineStyle = "solid" | "dashed";
export type CurveStyle = "straight" | "curved" | "elbow";
export type ArrowEndStyle = "arrow" | "none" | "dot";
export type CardType = "Note" | "Task" | "Metric" | "Spec" | "Contact";
export type CardStatusTone = "success" | "info" | "warning" | "neutral";
export type LinkedObjectKind = "task" | "page" | "calendar";

export interface LinkedWorkspaceObject {
  kind: LinkedObjectKind;
  id: string;
}

interface BaseElement {
  id: string;
  zIndex: number;
  locked?: boolean;
  votes?: string[];
}

export interface FrameElement extends BaseElement {
  type: "frame";
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  backgroundColor: string;
  borderColor: string;
}

export interface StickyElement extends BaseElement {
  type: "sticky";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: StickyColorId;
  fontSize: number;
}

export interface TextElement extends BaseElement {
  type: "text";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontSize: number;
  fontWeight: "normal" | "semibold" | "bold";
  color: string;
  align: "left" | "center" | "right";
}

export interface ShapeElement extends BaseElement {
  type: "shape";
  shapeKind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  roughStyle: StrokeRoughStyle;
  lineStyle: LineStyle;
  text: string;
  fontSize: number;
}

export interface ConnectorElement extends BaseElement {
  type: "connector";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeColor: string;
  strokeWidth: number;
  arrowEnd: ArrowEndStyle;
  lineStyle: LineStyle;
  curveStyle: CurveStyle;
  roughStyle: StrokeRoughStyle;
  fromId?: string;
  toId?: string;
  label?: string;
}

export interface PathPoint {
  x: number;
  y: number;
}

export interface PathElement extends BaseElement {
  type: "path";
  points: PathPoint[];
  strokeColor: string;
  strokeWidth: number;
  opacity: number;
}

export interface CardElement extends BaseElement {
  type: "card";
  x: number;
  y: number;
  width: number;
  height: number;
  cardType: CardType;
  title: string;
  subtitle: string;
  status?: string;
  statusTone?: CardStatusTone;
  linkedObject?: LinkedWorkspaceObject;
}

export interface ImageElement extends BaseElement {
  type: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  alt: string;
}

export type WhiteboardElement =
  | FrameElement
  | StickyElement
  | TextElement
  | ShapeElement
  | ConnectorElement
  | PathElement
  | CardElement
  | ImageElement;

export interface WhiteboardViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface WhiteboardData {
  elements: WhiteboardElement[];
  viewport: WhiteboardViewport;
  gridVisible: boolean;
}

export interface WhiteboardRecord {
  id: string;
  title: string;
  category: string;
  starred: boolean;
  visibility: "owner_only" | "workspace";
  board_data: WhiteboardData;
  element_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface WhiteboardTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  data: WhiteboardData;
}
