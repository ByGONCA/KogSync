import { describe, expect, it } from "vitest";
import {
  buildSketchShapePath,
  getBoardBounds,
  getFrameChildrenIds,
  resolveConnectorEndpoints,
  translateElement,
} from "../geometry";
import { instantiateTemplate, WHITEBOARD_TEMPLATES } from "../templates";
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
