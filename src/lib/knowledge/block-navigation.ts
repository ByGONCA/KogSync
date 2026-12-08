import type { PageBlock } from "./page-blocks";

/**
 * Computes the 0-based column offset of the cursor within its current line
 * (based on explicit newlines) and checks if there are any explicit newlines
 * before or after the selection.
 */
export function getLineColumnInfo(value: string, selectionStart: number): {
  columnInLine: number;
  hasNewlineBefore: boolean;
  hasNewlineAfter: boolean;
} {
  const prevNewline = value.lastIndexOf("\n", Math.max(0, selectionStart - 1));
  const nextNewline = value.indexOf("\n", selectionStart);
  return {
    columnInLine: prevNewline === -1 ? selectionStart : selectionStart - prevNewline - 1,
    hasNewlineBefore: prevNewline !== -1,
    hasNewlineAfter: nextNewline !== -1,
  };
}

/**
 * Determines whether the textarea's cursor is currently on the first or last
 * visual line, accounting for both explicit `\n` breaks and soft word-wrapping.
 */
export function isCursorOnEdgeLine(
  el: HTMLTextAreaElement,
  edge: "first" | "last"
): boolean {
  const value = el.value;
  const pos = edge === "first" ? el.selectionStart : el.selectionEnd;

  if (edge === "first" && value.lastIndexOf("\n", Math.max(0, pos - 1)) !== -1) {
    return false;
  }
  if (edge === "last" && value.indexOf("\n", pos) !== -1) {
    return false;
  }

  if (typeof window === "undefined" || typeof document === "undefined") {
    return true;
  }

  const style = window.getComputedStyle(el);
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4 || 20;
  const paddingTop = parseFloat(style.paddingTop) || 0;
  const paddingBottom = parseFloat(style.paddingBottom) || 0;
  const contentHeight = el.scrollHeight - paddingTop - paddingBottom;

  // Fast path: single-line textarea is always on both first and last line.
  if (contentHeight <= lineHeight * 1.45) {
    return true;
  }

  // Mirror measurement for soft-wrapped multi-line blocks.
  const mirror = document.createElement("div");
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.top = "-9999px";
  mirror.style.left = "-9999px";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordBreak = style.wordBreak || "normal";
  mirror.style.overflowWrap = style.overflowWrap || "break-word";
  mirror.style.boxSizing = style.boxSizing;
  mirror.style.width = `${el.clientWidth}px`;
  mirror.style.paddingLeft = style.paddingLeft;
  mirror.style.paddingRight = style.paddingRight;
  mirror.style.fontFamily = style.fontFamily;
  mirror.style.fontSize = style.fontSize;
  mirror.style.fontWeight = style.fontWeight;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.style.lineHeight = style.lineHeight;

  const beforeText = value.slice(0, pos);
  const afterText = value.slice(pos) || "\u200b";

  mirror.appendChild(document.createTextNode(beforeText));
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  mirror.appendChild(document.createTextNode(afterText));

  document.body.appendChild(mirror);
  const markerTop = marker.offsetTop;
  const totalHeight = mirror.scrollHeight;
  document.body.removeChild(mirror);

  if (edge === "first") {
    return markerTop < lineHeight * 0.9;
  }
  return totalHeight - (markerTop + lineHeight) < lineHeight * 0.6;
}

/**
 * Places the cursor on the first or last line of `target`, preserving
 * `preferredColumn` where possible.
 */
export function placeCursorAtEdgeLine(
  target: HTMLTextAreaElement,
  edge: "first" | "last",
  preferredColumn: number
): void {
  const val = target.value;
  let offset = 0;
  if (edge === "first") {
    const firstNl = val.indexOf("\n");
    const lineLen = firstNl === -1 ? val.length : firstNl;
    offset = Math.min(Math.max(0, preferredColumn), lineLen);
  } else {
    const lastNl = val.lastIndexOf("\n");
    const lineStart = lastNl === -1 ? 0 : lastNl + 1;
    const lineLen = val.length - lineStart;
    offset = lineStart + Math.min(Math.max(0, preferredColumn), lineLen);
  }
  target.focus();
  target.setSelectionRange(offset, offset);
}

/**
 * Finds the nearest adjacent block index that has a focusable editor input,
 * skipping non-text blocks like dividers, tables, databases, and widgets.
 */
export function findAdjacentEditableBlockIndex(
  blocks: PageBlock[],
  currentIndex: number,
  dir: -1 | 1,
  hasInput: (blockId: string) => boolean
): number {
  let i = currentIndex + dir;
  while (i >= 0 && i < blocks.length) {
    const candidate = blocks[i];
    if (candidate && hasInput(candidate.id)) {
      return i;
    }
    i += dir;
  }
  return -1;
}
