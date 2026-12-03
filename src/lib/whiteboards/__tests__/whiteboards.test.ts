import { describe, expect, it } from "vitest";
import {
  buildSketchShapePath,
  getBoardBounds,
  getFrameChildrenIds,
  resolveConnectorEndpoints,
  translateElement,
} from "../geometry";
import { instantiateTemplate, WHITEBOARD_TEMPLATES } from "../templates";
import {
  resolveCanvasTheme,
  resolveContrastingInk,
  resolveFrameStyle,
  resolveShapeTextColor,
} from "../settings";
import {
  arrangeClusteredElements,
  computeFrameViewport,
  extractSynthesizableElements,
  getOrderedFrames,
  toggleElementVote,
} from "../facilitation";
import { CreateWhiteboardSchema, WhiteboardDataSchema } from "../validation";
import type { ConnectorElement, FrameElement, StickyElement } from "../types";

describe("whiteboards validation", () => {
  it("accepts valid whiteboard creation payloads", () => {
    const res = CreateWhiteboardSchema.safeParse({
      title: "Architecture QBR",
      category: "Engineering",
      starred: true,
    });
    expect(res.success).toBe(true);
  });

  it("rejects unsafe SVG data URLs in image elements", () => {
    const res = WhiteboardDataSchema.safeParse({
      viewport: { x: 0, y: 0, zoom: 1 },
      gridVisible: true,
      elements: [
        {
          id: "img-1",
          type: "image",
          zIndex: 1,
          x: 0,
          y: 0,
          width: 200,
          height: 150,
          src: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
          alt: "bad",
        },
      ],
    });
    expect(res.success).toBe(false);
  });

  it("accepts safe PNG data URLs in image elements", () => {
    const res = WhiteboardDataSchema.safeParse({
      viewport: { x: 0, y: 0, zoom: 1 },
      gridVisible: true,
      elements: [
        {
          id: "img-2",
          type: "image",
          zIndex: 1,
          x: 10,
          y: 20,
          width: 200,
          height: 150,
          src: "data:image/png;base64,iVBORw0KGgo=",
          alt: "ok",
        },
      ],
    });
    expect(res.success).toBe(true);
  });
});

describe("whiteboards geometry & templates", () => {
  it("generates deterministic Excalidraw-style sketch paths", () => {
    const p1 = buildSketchShapePath("rectangle", 10, 20, 140, 80, "shape-seed-1");
    const p2 = buildSketchShapePath("rectangle", 10, 20, 140, 80, "shape-seed-1");
    expect(p1).toBe(p2);
    expect(p1.startsWith("M ")).toBe(true);
  });

  it("detects frame children and translates elements cleanly", () => {
    const frame: FrameElement = {
      id: "f1",
      type: "frame",
      zIndex: 1,
      x: 100,
      y: 100,
      width: 300,
      height: 250,
      title: "Sprint",
      backgroundColor: "#fff",
      borderColor: "#ccc",
    };
    const inside: StickyElement = {
      id: "s1",
      type: "sticky",
      zIndex: 2,
      x: 150,
      y: 150,
      width: 120,
      height: 120,
      text: "Inside",
      color: "yellow",
      fontSize: 14,
    };
    const outside: StickyElement = {
      id: "s2",
      type: "sticky",
      zIndex: 3,
      x: 500,
      y: 500,
      width: 120,
      height: 120,
      text: "Outside",
      color: "blue",
      fontSize: 14,
    };

    expect(getFrameChildrenIds(frame, [frame, inside, outside])).toEqual(["s1"]);
    const moved = translateElement(inside, 25, -10) as StickyElement;
    expect(moved.x).toBe(175);
    expect(moved.y).toBe(140);
  });

  it("resolves snapped connector endpoints between attached elements", () => {
    const s1: StickyElement = {
      id: "a",
      type: "sticky",
      zIndex: 1,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      text: "A",
      color: "blue",
      fontSize: 14,
    };
    const s2: StickyElement = {
      id: "b",
      type: "sticky",
      zIndex: 2,
      x: 300,
      y: 0,
      width: 100,
      height: 100,
      text: "B",
      color: "green",
      fontSize: 14,
    };
    const conn: ConnectorElement = {
      id: "c1",
      type: "connector",
      zIndex: 3,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      fromId: "a",
      toId: "b",
      strokeColor: "#000",
      strokeWidth: 2,
      arrowEnd: "arrow",
      lineStyle: "solid",
      curveStyle: "straight",
      roughStyle: "clean",
    };

    const map = new Map([
      ["a", s1],
      ["b", s2],
    ]);
    const pts = resolveConnectorEndpoints(conn, map);
    expect(pts).toEqual({ x1: 100, y1: 50, x2: 300, y2: 50 });
    expect(getBoardBounds([s1, s2]).width).toBe(400);
  });

  it("deep-clones templates without mutating originals", () => {
    const original = WHITEBOARD_TEMPLATES.find((t) => t.id === "qbr")!;
    const copy = instantiateTemplate("qbr");
    copy.data.elements[0].zIndex = 9999;
    expect(original.data.elements[0].zIndex).not.toBe(9999);
  });
});

describe("whiteboards UI theme & contrast", () => {
  it("adapts dark neutral ink on dark canvases and light ink on light canvases", () => {
    expect(resolveContrastingInk("#0f172a", true)).toBe("#f1f5f9");
    expect(resolveContrastingInk("#475569", true)).toBe("#cbd5e1");
    expect(resolveContrastingInk("#f8fafc", false)).toBe("#0f172a");
    expect(resolveContrastingInk("#2563eb", true)).toBe("#2563eb");
  });

  it("computes legible shape text color from fill luminance", () => {
    expect(resolveShapeTextColor("#ffffff", true)).toBe("#0f172a");
    expect(resolveShapeTextColor("#eff6ff", true)).toBe("#0f172a");
    expect(resolveShapeTextColor("#1e293b", false)).toBe("#f8fafc");
    expect(resolveShapeTextColor("transparent", true)).toBe("#f1f5f9");
    expect(resolveShapeTextColor("transparent", false)).toBe("#0f172a");
  });

  it("adapts legacy light-only frame fills on dark canvases", () => {
    const darkTheme = resolveCanvasTheme("obsidian", "dark");
    const adapted = resolveFrameStyle(
      "rgba(255,255,255,0.55)",
      "rgba(148,163,184,0.35)",
      darkTheme
    );
    expect(adapted.backgroundColor).toBe(darkTheme.frameBg);
    expect(adapted.borderColor).toBe(darkTheme.frameBorder);
  });
});

describe("whiteboards Stage 2 facilitation & power-ups", () => {
  const voterA = "11111111-1111-4111-8111-111111111111";

  it("orders frames in reading order and computes centered frame viewport", () => {
    const f1: FrameElement = {
      id: "f1",
      type: "frame",
      zIndex: 1,
      x: 500,
      y: 20,
      width: 400,
      height: 300,
      title: "Second in row",
      backgroundColor: "#fff",
      borderColor: "#000",
    };
    const f2: FrameElement = {
      id: "f2",
      type: "frame",
      zIndex: 2,
      x: 40,
      y: 40,
      width: 400,
      height: 300,
      title: "First in row",
      backgroundColor: "#fff",
      borderColor: "#000",
    };
    const f3: FrameElement = {
      id: "f3",
      type: "frame",
      zIndex: 3,
      x: 10,
      y: 420,
      width: 400,
      height: 300,
      title: "Second row",
      backgroundColor: "#fff",
      borderColor: "#000",
    };

    const ordered = getOrderedFrames([f1, f3, f2]);
    expect(ordered.map((f) => f.id)).toEqual(["f2", "f1", "f3"]);

    const vp = computeFrameViewport(f2, 1200, 800);
    expect(vp.zoom).toBeGreaterThan(0.15);
    expect(vp.zoom).toBeLessThanOrEqual(2.5);
  });

  it("toggles dot-votes and enforces per-user vote budget", () => {
    const stickies: StickyElement[] = Array.from({ length: 6 }, (_, i) => ({
      id: `s-${i}`,
      type: "sticky",
      zIndex: i + 1,
      x: i * 100,
      y: 0,
      width: 140,
      height: 120,
      text: `Idea ${i}`,
      color: "yellow",
      fontSize: 14,
    }));

    let elements: Array<StickyElement> = stickies;
    for (let i = 0; i < 5; i += 1) {
      const res = toggleElementVote(elements, `s-${i}`, voterA, 5);
      expect(res.outcome).toBe("added");
      elements = res.elements as StickyElement[];
    }

    const overLimit = toggleElementVote(elements, "s-5", voterA, 5);
    expect(overLimit.outcome).toBe("limit_reached");

    const removed = toggleElementVote(elements, "s-0", voterA, 5);
    expect(removed.outcome).toBe("removed");
  });

  it("extracts synthesizable elements and arranges clusters into frames", () => {
    const s1: StickyElement = {
      id: "s1",
      type: "sticky",
      zIndex: 1,
      x: 0,
      y: 0,
      width: 180,
      height: 140,
      text: "Improve onboarding",
      color: "yellow",
      fontSize: 14,
    };
    const s2: StickyElement = {
      id: "s2",
      type: "sticky",
      zIndex: 2,
      x: 200,
      y: 0,
      width: 180,
      height: 140,
      text: "Add keyboard shortcuts",
      color: "blue",
      fontSize: 14,
    };

    const extracted = extractSynthesizableElements([s1, s2]);
    expect(extracted).toHaveLength(2);

    const arranged = arrangeClusteredElements(
      [s1, s2],
      [{ title: "UX Wins", itemIds: ["s1", "s2"] }],
      { x: 100, y: 100 }
    );
    expect(arranged.createdFrameIds).toHaveLength(1);
    expect(arranged.elements.some((el) => el.type === "frame" && el.title === "UX Wins")).toBe(
      true
    );
  });

  it("validates linkedObject and votes on WhiteboardDataSchema", () => {
    const res = WhiteboardDataSchema.safeParse({
      elements: [
        {
          id: "c1",
          type: "card",
          zIndex: 1,
          x: 0,
          y: 0,
          width: 240,
          height: 120,
          cardType: "Task",
          title: "Launch Stage 2",
          subtitle: "Whiteboard embed",
          linkedObject: { kind: "task", id: voterA },
          votes: [voterA],
        },
      ],
      viewport: { x: 0, y: 0, zoom: 1 },
      gridVisible: true,
    });
    expect(res.success).toBe(true);
  });

  it("handles 2-column clustering for >= 4 items, deduplicates IDs, and ignores non-text elements", () => {
    const stickies: StickyElement[] = Array.from({ length: 4 }, (_, i) => ({
      id: `s-${i}`,
      type: "sticky",
      zIndex: i + 1,
      x: 0,
      y: 0,
      width: 160,
      height: 120,
      text: `Item ${i}`,
      color: "yellow",
      fontSize: 14,
    }));
    const frame: FrameElement = {
      id: "f-ignore",
      type: "frame",
      zIndex: 0,
      x: 0,
      y: 0,
      width: 300,
      height: 200,
      title: "Ignored",
      backgroundColor: "#ffffff",
      borderColor: "#000000",
    };

    expect(extractSynthesizableElements([frame, ...stickies])).toHaveLength(4);

    const arranged = arrangeClusteredElements(
      [frame, ...stickies],
      [
        { title: "Group A", itemIds: ["s-0", "s-1", "s-2", "s-3", "s-0"] },
        { title: "Duplicate Group", itemIds: ["s-0"] },
      ],
      { x: 100, y: 100 }
    );

    expect(arranged.createdFrameIds).toHaveLength(1);
    const movedItems = arranged.elements.filter((el) => el.type === "sticky");
    expect(movedItems).toHaveLength(4);
    // 2 columns: s-0 and s-1 have different x coordinates
    expect((movedItems[0] as StickyElement).x).not.toBe((movedItems[1] as StickyElement).x);
  });
});
