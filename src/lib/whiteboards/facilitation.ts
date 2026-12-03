import { getElementBounds } from "./geometry";
import type {
  FrameElement,
  WhiteboardElement,
  WhiteboardViewport,
} from "./types";

export interface ClusterGroupInput {
  title: string;
  itemIds: string[];
}

export interface SynthesizableElementInput {
  id: string;
  type: "sticky" | "card" | "text" | "shape";
  text: string;
}

const FRAME_COLORS = [
  { bg: "rgba(59, 130, 246, 0.08)", border: "#3b82f6" },
  { bg: "rgba(16, 185, 129, 0.08)", border: "#10b981" },
  { bg: "rgba(168, 85, 247, 0.08)", border: "#a855f7" },
  { bg: "rgba(245, 158, 11, 0.08)", border: "#f59e0b" },
  { bg: "rgba(236, 72, 153, 0.08)", border: "#ec4899" },
  { bg: "rgba(14, 165, 233, 0.08)", border: "#0ea5e9" },
] as const;

/**
 * Sorts frames in natural reading order (banded top-to-bottom, then left-to-right).
 */
export function getOrderedFrames(elements: WhiteboardElement[]): FrameElement[] {
  return elements
    .filter((el): el is FrameElement => el.type === "frame")
    .slice()
    .sort((a, b) => {
      const bandA = Math.floor(a.y / 120);
      const bandB = Math.floor(b.y / 120);
      if (bandA !== bandB) return bandA - bandB;
      if (a.x !== b.x) return a.x - b.x;
      if (a.y !== b.y) return a.y - b.y;
      return a.id.localeCompare(b.id);
    });
}

/**
 * Computes a viewport `{ x, y, zoom }` that centers and fits a frame inside the canvas.
 */
export function computeFrameViewport(
  frame: Pick<FrameElement, "x" | "y" | "width" | "height">,
  canvasWidth: number,
  canvasHeight: number,
  padding = 72
): WhiteboardViewport {
  const safeW = Math.max(240, canvasWidth);
  const safeH = Math.max(240, canvasHeight);
  const availW = Math.max(120, safeW - padding * 2);
  const availH = Math.max(120, safeH - padding * 2);
  const rawZoom = Math.min(availW / Math.max(frame.width, 40), availH / Math.max(frame.height, 40));
  const zoom = Math.min(Math.max(Number(rawZoom.toFixed(3)), 0.15), 2.5);
  const centerX = frame.x + frame.width / 2;
  const centerY = frame.y + frame.height / 2;
  return {
    zoom,
    x: safeW / 2 - centerX * zoom,
    y: safeH / 2 - centerY * zoom,
  };
}

export function countUserVotes(elements: WhiteboardElement[], voterId: string): number {
  let count = 0;
  for (const el of elements) {
    if (Array.isArray(el.votes) && el.votes.includes(voterId)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Toggles a voter's dot-vote on an element while respecting a per-board vote budget.
 */
export function toggleElementVote(
  elements: WhiteboardElement[],
  targetId: string,
  voterId: string,
  maxVotesPerUser = 5
): {
  elements: WhiteboardElement[];
  outcome: "added" | "removed" | "limit_reached" | "not_found";
} {
  const target = elements.find((el) => el.id === targetId);
  if (!target) {
    return { elements, outcome: "not_found" };
  }

  const currentVotes = Array.isArray(target.votes) ? target.votes : [];
  const alreadyVoted = currentVotes.includes(voterId);

  if (alreadyVoted) {
    const nextVotes = currentVotes.filter((id) => id !== voterId);
    return {
      outcome: "removed",
      elements: elements.map((el) =>
        el.id === targetId ? { ...el, votes: nextVotes } : el
      ),
    };
  }

  if (countUserVotes(elements, voterId) >= maxVotesPerUser || currentVotes.length >= 50) {
    return { elements, outcome: "limit_reached" };
  }

  return {
    outcome: "added",
    elements: elements.map((el) =>
      el.id === targetId ? { ...el, votes: [...currentVotes, voterId] } : el
    ),
  };
}

/**
 * Extracts text-bearing selected elements (capped at 60) for selection-scoped AI synthesis.
 */
export function extractSynthesizableElements(
  elements: WhiteboardElement[]
): SynthesizableElementInput[] {
  const out: SynthesizableElementInput[] = [];
  for (const el of elements) {
    if (out.length >= 60) break;
    if (el.type === "sticky") {
      const text = el.text.trim().slice(0, 1000);
      if (text) out.push({ id: el.id, type: "sticky", text });
    } else if (el.type === "card") {
      const text = [el.title, el.subtitle, el.status]
        .filter(Boolean)
        .join(" — ")
        .trim()
        .slice(0, 1000);
      if (text) out.push({ id: el.id, type: "card", text });
    } else if (el.type === "text") {
      const text = el.text.trim().slice(0, 1000);
      if (text) out.push({ id: el.id, type: "text", text });
    } else if (el.type === "shape") {
      const text = el.text.trim().slice(0, 1000);
      if (text) out.push({ id: el.id, type: "shape", text });
    }
  }
  return out;
}

/**
 * Arranges clustered elements into neat 2-column grids wrapped in labeled FrameElements.
 */
export function arrangeClusteredElements(
  elements: WhiteboardElement[],
  clusters: ClusterGroupInput[],
  anchor: { x: number; y: number }
): { elements: WhiteboardElement[]; createdFrameIds: string[] } {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const positioned = new Map<string, WhiteboardElement>();
  const newFrames: FrameElement[] = [];

  let minZ = 1;
  let maxZ = 1;
  for (const el of elements) {
    if (el.zIndex < minZ) minZ = el.zIndex;
    if (el.zIndex > maxZ) maxZ = el.zIndex;
  }

  let cursorX = anchor.x;
  const startY = anchor.y;
  const colGap = 24;
  const rowGap = 24;
  const framePadX = 28;
  const framePadTop = 52;
  const framePadBottom = 28;
  const frameGap = 48;

  const seenItemIds = new Set<string>();

  clusters.forEach((cluster, clusterIdx) => {
    const validItems = cluster.itemIds
      .filter((id) => {
        if (seenItemIds.has(id)) return false;
        seenItemIds.add(id);
        return true;
      })
      .map((id) => byId.get(id))
      .filter((el): el is WhiteboardElement => Boolean(el && el.type !== "connector" && el.type !== "path" && el.type !== "frame"));

    if (validItems.length === 0) return;

    const cols = validItems.length >= 4 ? 2 : 1;
    let maxItemW = 200;
    let maxItemH = 140;
    for (const item of validItems) {
      const b = getElementBounds(item);
      if (b.width > maxItemW) maxItemW = b.width;
      if (b.height > maxItemH) maxItemH = b.height;
    }

    const rows = Math.ceil(validItems.length / cols);
    const innerW = cols * maxItemW + (cols - 1) * colGap;
    const innerH = rows * maxItemH + (rows - 1) * rowGap;
    const frameW = Math.max(280, innerW + framePadX * 2);
    const frameH = Math.max(220, innerH + framePadTop + framePadBottom);
    const palette = FRAME_COLORS[clusterIdx % FRAME_COLORS.length];

    const uid =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().slice(0, 8)
        : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const frameId = `frame-cluster-${uid}-${clusterIdx}`;
    newFrames.push({
      id: frameId,
      type: "frame",
      x: cursorX,
      y: startY,
      width: frameW,
      height: frameH,
      title: cluster.title.slice(0, 120) || `Cluster ${clusterIdx + 1}`,
      backgroundColor: palette.bg,
      borderColor: palette.border,
      zIndex: minZ - 1 - clusterIdx,
    });

    validItems.forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const nextX = cursorX + framePadX + col * (maxItemW + colGap);
      const nextY = startY + framePadTop + row * (maxItemH + rowGap);
      if ("x" in item && "y" in item) {
        positioned.set(item.id, {
          ...item,
          x: nextX,
          y: nextY,
          zIndex: Math.max(item.zIndex, maxZ + 1),
        });
      }
    });

    cursorX += frameW + frameGap;
  });

  const updated = elements.map((el) => positioned.get(el.id) ?? el);
  return {
    elements: [...newFrames, ...updated],
    createdFrameIds: newFrames.map((f) => f.id),
  };
}
