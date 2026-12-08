export interface DonutSegmentLayout {
  label: string;
  value: number;
  pct: number;
  displayPct: number;
  color: string;
  segLen: number;
  segOffset: number;
}

export interface ComputeDonutSegmentsInput {
  values: number[];
  labels: string[];
  colors: string[];
  circumference: number;
  capGap?: number;
  minDash?: number;
}

/**
 * Computes non-overlapping SVG donut arc lengths and offsets with rounded-cap clearance,
 * plus largest-remainder integer percentages that sum to 100%.
 */
export function computeDonutSegments({
  values,
  labels,
  colors,
  circumference,
  capGap = 3.8,
  minDash = 0.2,
}: ComputeDonutSegmentsInput): DonutSegmentLayout[] {
  const safeValues = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = safeValues.reduce((sum, v) => sum + v, 0);

  if (safeValues.length === 0 || total <= 0) {
    return safeValues.map((val, idx) => ({
      label: labels[idx] ?? `Item ${idx + 1}`,
      value: val,
      pct: 0,
      displayPct: 0,
      color: colors[idx] ?? "#10b981",
      segLen: 0,
      segOffset: 0,
    }));
  }

  const rawPcts = safeValues.map((v) => (v / total) * 100);
  const displayPcts = roundPercentagesTo100(rawPcts);

  const activeIndices = safeValues
    .map((v, idx) => (v > 0 ? idx : -1))
    .filter((idx) => idx !== -1);

  const slotLens = new Array<number>(safeValues.length).fill(0);
  let effCapGap = 0;
  let effMinDash = 0;

  if (activeIndices.length === 1) {
    slotLens[activeIndices[0]] = circumference;
  } else if (activeIndices.length > 1) {
    const k = activeIndices.length;
    const desiredMinSlot = capGap + minDash;
    const scale = k * desiredMinSlot > circumference ? circumference / (k * desiredMinSlot) : 1;
    effCapGap = capGap * scale;
    effMinDash = minDash * scale;
    const minSlot = effCapGap + effMinDash;

    for (const idx of activeIndices) {
      slotLens[idx] = (rawPcts[idx] / 100) * circumference;
    }

    // Water-filling: guarantee every positive slice gets at least minSlot while preserving sum === circumference.
    for (let pass = 0; pass < k; pass++) {
      let deficit = 0;
      let surplus = 0;
      for (const idx of activeIndices) {
        if (slotLens[idx] < minSlot) {
          deficit += minSlot - slotLens[idx];
          slotLens[idx] = minSlot;
        } else if (slotLens[idx] > minSlot) {
          surplus += slotLens[idx] - minSlot;
        }
      }
      if (deficit <= 1e-9 || surplus <= 1e-9) break;
      for (const idx of activeIndices) {
        if (slotLens[idx] > minSlot) {
          slotLens[idx] -= deficit * ((slotLens[idx] - minSlot) / surplus);
        }
      }
    }
  }

  let runningOffset = 0;
  return safeValues.map((val, idx) => {
    const slot = slotLens[idx];
    const segLen =
      val <= 0
        ? 0
        : activeIndices.length === 1
          ? circumference
          : Math.max(effMinDash, slot - effCapGap);
    const segOffset =
      val <= 0
        ? runningOffset
        : activeIndices.length === 1
          ? 0
          : runningOffset + effCapGap / 2;
    runningOffset += slot;

    return {
      label: labels[idx] ?? `Item ${idx + 1}`,
      value: val,
      pct: rawPcts[idx],
      displayPct: displayPcts[idx],
      color: colors[idx] ?? "#10b981",
      segLen,
      segOffset,
    };
  });
}

function roundPercentagesTo100(rawPcts: number[]): number[] {
  const floors = rawPcts.map((p) => Math.floor(p));
  const remaining = Math.max(0, 100 - floors.reduce((sum, v) => sum + v, 0));
  const order = rawPcts
    .map((p, idx) => ({ idx, frac: p - floors[idx], val: p }))
    .sort((a, b) => b.frac - a.frac || b.val - a.val || a.idx - b.idx);

  const result = [...floors];
  for (let i = 0; i < remaining && i < order.length; i++) {
    result[order[i].idx] += 1;
  }
  return result;
}
