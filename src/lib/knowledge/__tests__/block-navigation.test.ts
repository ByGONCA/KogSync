import { describe, expect, it } from "vitest";
import {
  findAdjacentEditableBlockIndex,
  getLineColumnInfo,
  placeCursorAtEdgeLine,
} from "@/lib/knowledge/block-navigation";
import type { PageBlock } from "@/lib/knowledge/page-blocks";

describe("block-navigation helpers", () => {
  it("computes columnInLine and newline boundaries accurately", () => {
    expect(getLineColumnInfo("Hello world", 5)).toEqual({
      columnInLine: 5,
      hasNewlineBefore: false,
      hasNewlineAfter: false,
    });
    expect(getLineColumnInfo("Line one\nLine two", 13)).toEqual({
      columnInLine: 4,
      hasNewlineBefore: true,
      hasNewlineAfter: false,
    });
    expect(getLineColumnInfo("A\nB\nC", 2)).toEqual({
      columnInLine: 0,
      hasNewlineBefore: true,
      hasNewlineAfter: true,
    });
  });

  it("skips non-editable blocks when searching for adjacent editable block", () => {
    const blocks: PageBlock[] = [
      { id: "p1", type: "paragraph", text: "Top" },
      { id: "d1", type: "divider" },
      { id: "p2", type: "paragraph", text: "Bottom" },
    ];
    const hasInput = (id: string) => id === "p1" || id === "p2";
    expect(findAdjacentEditableBlockIndex(blocks, 0, 1, hasInput)).toBe(2);
    expect(findAdjacentEditableBlockIndex(blocks, 2, -1, hasInput)).toBe(0);
    expect(findAdjacentEditableBlockIndex(blocks, 0, -1, hasInput)).toBe(-1);
  });

  it("places cursor on first or last line preserving preferred column", () => {
    const fakeEl = {
      value: "First line\nLast",
      selectionStart: 0,
      selectionEnd: 0,
      focus: () => {},
      setSelectionRange: (s: number, e: number) => {
        fakeEl.selectionStart = s;
        fakeEl.selectionEnd = e;
      },
    } as unknown as HTMLTextAreaElement;

    placeCursorAtEdgeLine(fakeEl, "first", 5);
    expect(fakeEl.selectionStart).toBe(5);

    placeCursorAtEdgeLine(fakeEl, "last", 10);
    expect(fakeEl.selectionStart).toBe(15); // clamped to "Last" end
  });
});
