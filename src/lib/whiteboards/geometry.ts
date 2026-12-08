import type {
  ConnectorElement,
  FrameElement,
  PathPoint,
  ShapeKind,
  WhiteboardElement,
} from "./types";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function hashStringToSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number): () => number {
  let a = seed || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getElementBounds(el: WhiteboardElement): Rect {
  if (el.type === "connector") {
    const minX = Math.min(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxX = Math.max(el.x1, el.x2);
    const maxY = Math.max(el.y1, el.y2);
    return {
      x: minX - 8,
      y: minY - 8,
      width: Math.max(16, maxX - minX + 16),
      height: Math.max(16, maxY - minY + 16),
    };
  }
  if (el.type === "path") {
    if (el.points.length === 0) return { x: 0, y: 0, width: 1, height: 1 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(6, el.strokeWidth);
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(12, maxX - minX + pad * 2),
      height: Math.max(12, maxY - minY + pad * 2),
    };
  }
  return { x: el.x, y: el.y, width: el.width, height: el.height };
}

export function getBoardBounds(elements: WhiteboardElement[]): Rect {
  if (elements.length === 0) {
    return { x: -400, y: -300, width: 800, height: 600 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

/**
 * Returns IDs of elements whose center lies inside the given frame.
 */
export function getFrameChildrenIds(
  frame: FrameElement,
  elements: WhiteboardElement[]
): string[] {
  const ids: string[] = [];
  for (const el of elements) {
    if (el.id === frame.id || el.type === "frame") continue;
    const b = getElementBounds(el);
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    if (
      cx >= frame.x &&
      cx <= frame.x + frame.width &&
      cy >= frame.y &&
      cy <= frame.y + frame.height
    ) {
      ids.push(el.id);
    }
  }
  return ids;
}

/**
 * Generates an Excalidraw-inspired deterministic hand-drawn SVG path for a shape.
 */
export function buildSketchShapePath(
  shapeKind: ShapeKind,
  x: number,
  y: number,
  w: number,
  h: number,
  seedId: string
): string {
  const rng = createRng(hashStringToSeed(seedId));
  const jitter = (amt: number) => (rng() - 0.5) * amt;

  const wobbleLine = (x1: number, y1: number, x2: number, y2: number, move: boolean) => {
    const mx = (x1 + x2) / 2 + jitter(3.2);
    const my = (y1 + y2) / 2 + jitter(3.2);
    const ex = x2 + jitter(1.6);
    const ey = y2 + jitter(1.6);
    const prefix = move ? `M ${x1 + jitter(1.2)} ${y1 + jitter(1.2)} ` : "";
    return `${prefix}Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  };

  if (shapeKind === "ellipse") {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w / 2;
    const ry = h / 2;
    const steps = 16;
    const pts: PathPoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({
        x: cx + Math.cos(a) * rx + jitter(2.2),
        y: cy + Math.sin(a) * ry + jitter(2.2),
      });
    }
    return buildSmoothClosedPath(pts);
  }

  if (shapeKind === "diamond") {
    const top = { x: x + w / 2, y };
    const right = { x: x + w, y: y + h / 2 };
    const bottom = { x: x + w / 2, y: y + h };
    const left = { x, y: y + h / 2 };
    return [
      wobbleLine(top.x, top.y, right.x, right.y, true),
      wobbleLine(right.x, right.y, bottom.x, bottom.y, false),
      wobbleLine(bottom.x, bottom.y, left.x, left.y, false),
      wobbleLine(left.x, left.y, top.x, top.y, false),
    ].join(" ");
  }

  if (shapeKind === "rounded") {
    const r = Math.min(18, w * 0.2, h * 0.2);
    return [
      `M ${(x + r + jitter(1)).toFixed(1)} ${(y + jitter(1)).toFixed(1)}`,
      wobbleLine(x + r, y, x + w - r, y, false),
      `Q ${(x + w).toFixed(1)} ${y.toFixed(1)} ${(x + w).toFixed(1)} ${(y + r).toFixed(1)}`,
      wobbleLine(x + w, y + r, x + w, y + h - r, false),
      `Q ${(x + w).toFixed(1)} ${(y + h).toFixed(1)} ${(x + w - r).toFixed(1)} ${(y + h).toFixed(1)}`,
      wobbleLine(x + w - r, y + h, x + r, y + h, false),
      `Q ${x.toFixed(1)} ${(y + h).toFixed(1)} ${x.toFixed(1)} ${(y + h - r).toFixed(1)}`,
      wobbleLine(x, y + h - r, x, y + r, false),
      `Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)}`,
    ].join(" ");
  }

  // rectangle
  return [
    wobbleLine(x, y, x + w, y, true),
    wobbleLine(x + w, y, x + w, y + h, false),
    wobbleLine(x + w, y + h, x, y + h, false),
    wobbleLine(x, y + h, x, y, false),
  ].join(" ");
}

function buildSmoothClosedPath(pts: PathPoint[]): string {
  if (pts.length < 3) return "";
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = (prev.x + curr.x) / 2;
    const my = (prev.y + curr.y) / 2;
    d += ` Q ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  return `${d} Z`;
}

export function buildSmoothFreehandPath(points: PathPoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.5).toFixed(1)} ${(p.y + 0.5).toFixed(1)}`;
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export function getEdgeAnchor(el: WhiteboardElement, targetX: number, targetY: number): PathPoint {
  const b = getElementBounds(el);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const dx = targetX - cx;
  const dy = targetY - cy;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return { x: cx, y: cy };

  if (Math.abs(dx) / Math.max(1, b.width) > Math.abs(dy) / Math.max(1, b.height)) {
    return {
      x: dx >= 0 ? b.x + b.width : b.x,
      y: cy,
    };
  }
  return {
    x: cx,
    y: dy >= 0 ? b.y + b.height : b.y,
  };
}

export function resolveConnectorEndpoints(
  conn: ConnectorElement,
  elementMap: Map<string, WhiteboardElement>
): { x1: number; y1: number; x2: number; y2: number } {
  const fromEl = conn.fromId ? elementMap.get(conn.fromId) : undefined;
  const toEl = conn.toId ? elementMap.get(conn.toId) : undefined;

  let x1 = conn.x1;
  let y1 = conn.y1;
  let x2 = conn.x2;
  let y2 = conn.y2;

  if (fromEl && toEl) {
    const b2 = getElementBounds(toEl);
    const b1 = getElementBounds(fromEl);
    const p1 = getEdgeAnchor(fromEl, b2.x + b2.width / 2, b2.y + b2.height / 2);
    const p2 = getEdgeAnchor(toEl, b1.x + b1.width / 2, b1.y + b1.height / 2);
    x1 = p1.x;
    y1 = p1.y;
    x2 = p2.x;
    y2 = p2.y;
  } else if (fromEl) {
    const p1 = getEdgeAnchor(fromEl, x2, y2);
    x1 = p1.x;
    y1 = p1.y;
  } else if (toEl) {
    const p2 = getEdgeAnchor(toEl, x1, y1);
    x2 = p2.x;
    y2 = p2.y;
  }

  return { x1, y1, x2, y2 };
}

export function buildConnectorSvgPath(
  conn: ConnectorElement,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { d: string; angle: number } {
  if (conn.curveStyle === "elbow") {
    const mx = (x1 + x2) / 2;
    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${mx.toFixed(1)} ${y1.toFixed(1)} L ${mx.toFixed(1)} ${y2.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    const angle = x2 >= mx ? 0 : Math.PI;
    return { d, angle };
  }

  if (conn.curveStyle === "curved") {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const cx1 = x1 + dx * 0.5;
    const cy1 = y1;
    const cx2 = x2 - dx * 0.5;
    const cy2 = y2;
    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    const angle = Math.atan2(y2 - cy2, x2 - cx2 || dx || 0.001);
    return { d, angle: Number.isNaN(angle) ? Math.atan2(dy, dx) : angle };
  }

  // straight (with optional sketch wobble)
  if (conn.roughStyle === "sketch") {
    const rng = createRng(hashStringToSeed(conn.id));
    const mx = (x1 + x2) / 2 + (rng() - 0.5) * 8;
    const my = (y1 + y2) / 2 + (rng() - 0.5) * 8;
    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    return { d, angle: Math.atan2(y2 - my, x2 - mx) };
  }

  const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  return { d, angle: Math.atan2(y2 - y1, x2 - x1) };
}

export function findSnapTarget(
  x: number,
  y: number,
  elements: WhiteboardElement[],
  threshold = 26
): { elementId: string; point: PathPoint } | null {
  let best: { elementId: string; point: PathPoint; dist: number } | null = null;
  for (const el of elements) {
    if (el.type === "connector" || el.type === "path" || el.type === "frame") continue;
    const b = getElementBounds(el);
    if (
      x >= b.x - threshold &&
      x <= b.x + b.width + threshold &&
      y >= b.y - threshold &&
      y <= b.y + b.height + threshold
    ) {
      const anchor = getEdgeAnchor(el, x, y);
      const dist = Math.hypot(anchor.x - x, anchor.y - y);
      if (!best || dist < best.dist) {
        best = { elementId: el.id, point: anchor, dist };
      }
    }
  }
  return best ? { elementId: best.elementId, point: best.point } : null;
}

export function translateElement(
  el: WhiteboardElement,
  dx: number,
  dy: number
): WhiteboardElement {
  if (el.type === "connector") {
    return {
      ...el,
      x1: el.x1 + dx,
      y1: el.y1 + dy,
      x2: el.x2 + dx,
      y2: el.y2 + dy,
    };
  }
  if (el.type === "path") {
    return {
      ...el,
      points: el.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    };
  }
  return {
    ...el,
    x: el.x + dx,
    y: el.y + dy,
  };
}
