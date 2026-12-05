import { describe, expect, it } from "vitest";
import { computeDonutSegments } from "../donutGeometry";

const CIRCUMFERENCE = 2 * Math.PI * 14;
const CAP_RADIUS = 1.4; // strokeWidth = 2.8 => half = 1.4

function assertNoCapOverlaps(values: number[]) {
  const segs = computeDonutSegments({
    values,
    labels: values.map((_, i) => `S${i}`),
    colors: values.map(() => "#ffffff"),
    circumference: CIRCUMFERENCE,
  });

  const active = segs.filter((s) => s.segLen > 0);
  if (active.length <= 1) return segs;

  for (let i = 0; i < active.length; i++) {
    const curr = active[i];
    const next = active[(i + 1) % active.length];
    const currVisualEnd = curr.segOffset + curr.segLen + CAP_RADIUS;
    const nextVisualStart =
      i + 1 < active.length
        ? next.segOffset - CAP_RADIUS
        : CIRCUMFERENCE + next.segOffset - CAP_RADIUS;

    expect(nextVisualStart - currVisualEnd).toBeGreaterThan(0.5);
  }

  return segs;
}

describe("computeDonutSegments", () => {
  it("prevents rounded-cap overlap for small slices like [4, 1, 35] and sums percentages to 100%", () => {
    const segs = assertNoCapOverlaps([4, 1, 35]);
    expect(segs.reduce((sum, s) => sum + s.displayPct, 0)).toBe(100);
    expect(segs[1].segLen).toBeGreaterThan(0);
  });

  it("prevents overlap when multiple consecutive slices are tiny", () => {
    const segs = assertNoCapOverlaps([1, 1, 1, 97]);
    expect(segs.reduce((sum, s) => sum + s.displayPct, 0)).toBe(100);
  });

  it("skips zero-value slices without drawing dots for them", () => {
    const segs = assertNoCapOverlaps([10, 0, 30]);
    expect(segs[1].segLen).toBe(0);
    expect(segs[1].displayPct).toBe(0);
    expect(segs.reduce((sum, s) => sum + s.displayPct, 0)).toBe(100);
  });

  it("renders a full closed ring when only one slice is positive", () => {
    const segs = computeDonutSegments({
      values: [0, 40, 0],
      labels: ["A", "B", "C"],
      colors: ["#111", "#222", "#333"],
      circumference: CIRCUMFERENCE,
    });
    expect(segs[0].segLen).toBe(0);
    expect(segs[1].segLen).toBeCloseTo(CIRCUMFERENCE, 5);
    expect(segs[1].segOffset).toBe(0);
    expect(segs[1].displayPct).toBe(100);
  });

  it("handles all-zero values gracefully", () => {
    const segs = computeDonutSegments({
      values: [0, 0],
      labels: ["A", "B"],
      colors: ["#111", "#222"],
      circumference: CIRCUMFERENCE,
    });
    expect(segs.every((s) => s.segLen === 0 && s.displayPct === 0)).toBe(true);
  });
});
