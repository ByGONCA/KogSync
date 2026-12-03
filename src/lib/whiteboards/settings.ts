export type WhiteboardGridStyle = "dots" | "lines" | "cross" | "none";
export type WhiteboardGridSize = "compact" | "normal" | "spacious";
export type WhiteboardGridOpacity = "subtle" | "medium" | "strong";
export type WhiteboardCanvasBackground =
  | "auto"
  | "paper"
  | "warm"
  | "slate"
  | "obsidian";

export interface WhiteboardUiSettings {
  gridStyle: WhiteboardGridStyle;
  gridSize: WhiteboardGridSize;
  gridOpacity: WhiteboardGridOpacity;
  canvasBackground: WhiteboardCanvasBackground;
  showMinimap: boolean;
  dockCompact: boolean;
  snapToGrid: boolean;
}

export const DEFAULT_WHITEBOARD_UI_SETTINGS: WhiteboardUiSettings = {
  gridStyle: "dots",
  gridSize: "normal",
  gridOpacity: "medium",
  canvasBackground: "auto",
  showMinimap: true,
  dockCompact: false,
  snapToGrid: false,
};

export const GRID_SIZE_PX: Record<WhiteboardGridSize, number> = {
  compact: 16,
  normal: 24,
  spacious: 32,
};

export interface ResolvedCanvasTheme {
  isDark: boolean;
  bgHex: string;
  dotColor: string;
  lineColor: string;
  frameBg: string;
  frameBorder: string;
  frameTitleColor: string;
  defaultInk: string;
  defaultSecondaryInk: string;
}

export function mergeWhiteboardUiSettings(
  partial?: Partial<WhiteboardUiSettings> | null
): WhiteboardUiSettings {
  return {
    ...DEFAULT_WHITEBOARD_UI_SETTINGS,
    ...(partial ?? {}),
  };
}

export function resolveCanvasTheme(
  canvasBackground: WhiteboardCanvasBackground,
  appTheme: "light" | "dark"
): ResolvedCanvasTheme {
  const effectiveDark =
    canvasBackground === "auto"
      ? appTheme === "dark"
      : canvasBackground === "slate" || canvasBackground === "obsidian";

  switch (canvasBackground) {
    case "paper":
      return {
        isDark: false,
        bgHex: "#f8fafc",
        dotColor: "rgba(100, 116, 139, 0.34)",
        lineColor: "rgba(148, 163, 184, 0.22)",
        frameBg: "rgba(255, 255, 255, 0.72)",
        frameBorder: "rgba(148, 163, 184, 0.38)",
        frameTitleColor: "#475569",
        defaultInk: "#0f172a",
        defaultSecondaryInk: "#475569",
      };
    case "warm":
      return {
        isDark: false,
        bgHex: "#faf8f5",
        dotColor: "rgba(120, 113, 108, 0.32)",
        lineColor: "rgba(168, 162, 158, 0.22)",
        frameBg: "rgba(255, 255, 255, 0.75)",
        frameBorder: "rgba(168, 162, 158, 0.4)",
        frameTitleColor: "#57534e",
        defaultInk: "#1c1917",
        defaultSecondaryInk: "#57534e",
      };
    case "slate":
      return {
        isDark: true,
        bgHex: "#0f172a",
        dotColor: "rgba(148, 163, 184, 0.24)",
        lineColor: "rgba(148, 163, 184, 0.12)",
        frameBg: "rgba(30, 41, 59, 0.52)",
        frameBorder: "rgba(148, 163, 184, 0.22)",
        frameTitleColor: "#94a3b8",
        defaultInk: "#f1f5f9",
        defaultSecondaryInk: "#94a3b8",
      };
    case "obsidian":
      return {
        isDark: true,
        bgHex: "#09090b",
        dotColor: "rgba(161, 161, 170, 0.22)",
        lineColor: "rgba(161, 161, 170, 0.11)",
        frameBg: "rgba(24, 24, 27, 0.62)",
        frameBorder: "rgba(161, 161, 170, 0.2)",
        frameTitleColor: "#a1a1aa",
        defaultInk: "#f4f4f5",
        defaultSecondaryInk: "#a1a1aa",
      };
    case "auto":
    default:
      return effectiveDark
        ? {
            isDark: true,
            bgHex: "#09090b",
            dotColor: "rgba(161, 161, 170, 0.22)",
            lineColor: "rgba(161, 161, 170, 0.11)",
            frameBg: "rgba(24, 24, 27, 0.62)",
            frameBorder: "rgba(161, 161, 170, 0.2)",
            frameTitleColor: "#a1a1aa",
            defaultInk: "#f4f4f5",
            defaultSecondaryInk: "#a1a1aa",
          }
        : {
            isDark: false,
            bgHex: "#f8fafc",
            dotColor: "rgba(100, 116, 139, 0.34)",
            lineColor: "rgba(148, 163, 184, 0.22)",
            frameBg: "rgba(255, 255, 255, 0.72)",
            frameBorder: "rgba(148, 163, 184, 0.38)",
            frameTitleColor: "#475569",
            defaultInk: "#0f172a",
            defaultSecondaryInk: "#475569",
          };
  }
}

export function getGridOpacityMultiplier(opacity: WhiteboardGridOpacity): number {
  switch (opacity) {
    case "subtle":
      return 0.55;
    case "strong":
      return 1.55;
    case "medium":
    default:
      return 1;
  }
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if ([r, g, b].some(Number.isNaN)) return null;
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].some(Number.isNaN)) return null;
    return [r, g, b];
  }
  return null;
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Ensures neutral dark/light inks remain legible when the canvas background is
 * switched between light and dark modes (e.g., #0f172a text on #09090b canvas).
 */
export function resolveContrastingInk(color: string, isDarkCanvas: boolean): string {
  const rgb = parseHexRgb(color);
  if (!rgb) return color;
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const isNeutral = max - min <= 42;
  if (!isNeutral) return color;

  const lum = relativeLuminance(r, g, b);
  if (isDarkCanvas && lum < 0.22) {
    return lum < 0.05 ? "#f1f5f9" : "#cbd5e1";
  }
  if (!isDarkCanvas && lum > 0.72) {
    return "#0f172a";
  }
  return color;
}

/**
 * Computes legible text color inside a shape based on its fill color and canvas theme.
 */
export function resolveShapeTextColor(
  fillColor: string,
  isDarkCanvas: boolean
): string {
  if (!fillColor || fillColor === "transparent") {
    return isDarkCanvas ? "#f1f5f9" : "#0f172a";
  }
  const rgb = parseHexRgb(fillColor);
  if (!rgb) {
    return isDarkCanvas ? "#f1f5f9" : "#0f172a";
  }
  const lum = relativeLuminance(rgb[0], rgb[1], rgb[2]);
  return lum > 0.42 ? "#0f172a" : "#f8fafc";
}

/**
 * Adapts legacy light-only frame fills (e.g. rgba(255,255,255,0.55)) to dark canvases.
 */
export function resolveFrameStyle(
  backgroundColor: string,
  borderColor: string,
  theme: ResolvedCanvasTheme
): { backgroundColor: string; borderColor: string } {
  const isLegacyLightFill =
    backgroundColor.includes("255,255,255") ||
    backgroundColor.includes("255, 255, 255") ||
    backgroundColor.includes("248,250,252");

  if (theme.isDark && isLegacyLightFill) {
    return {
      backgroundColor: theme.frameBg,
      borderColor: theme.frameBorder,
    };
  }
  if (!theme.isDark && isLegacyLightFill) {
    return {
      backgroundColor: theme.frameBg,
      borderColor: borderColor || theme.frameBorder,
    };
  }
  return { backgroundColor, borderColor };
}
