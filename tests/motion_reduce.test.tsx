import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { THEME_INIT_SCRIPT } from "@/lib/theme-script";

let mockReduceMotion = false;

vi.mock("@/components/theme/ThemeProvider", () => ({
  useTheme: () => ({
    theme: "dark",
    setTheme: vi.fn(),
    toggleTheme: vi.fn(),
    density: "comfortable",
    setDensity: vi.fn(),
    reduceMotion: mockReduceMotion,
    setReduceMotion: vi.fn(),
  }),
}));

import {
  ShimmerSkeleton,
  FastSpinner,
  IndeterminateBar,
  TextShimmer,
  ProgressBar,
  TabTransition,
  ChartReveal,
} from "@/components/motion";

describe("Motion & Reduce Motion Behavior", () => {
  beforeEach(() => {
    mockReduceMotion = false;
  });

  it("renders GSAP-ready markup when Reduce Motion is disabled", () => {
    mockReduceMotion = false;

    const skeletonHtml = renderToStaticMarkup(<ShimmerSkeleton className="h-10 w-full" />);
    expect(skeletonHtml).not.toContain("animate-pulse");
    expect(skeletonHtml).toContain("bg-gradient-to-r");

    const spinnerHtml = renderToStaticMarkup(<FastSpinner />);
    expect(spinnerHtml).not.toContain("animate-spin");

    const barHtml = renderToStaticMarkup(<IndeterminateBar />);
    expect(barHtml).toContain("w-1/3");
    expect(barHtml).not.toContain("animate-pulse");

    const textHtml = renderToStaticMarkup(<TextShimmer>Thinking...</TextShimmer>);
    expect(textHtml).toContain("kogsync-text-shimmer");
    expect(textHtml).not.toContain("animate-pulse");

    const progressHtml = renderToStaticMarkup(<ProgressBar value={50} />);
    expect(progressHtml).not.toContain("transition-transform");

    const tabHtml = renderToStaticMarkup(
      <TabTransition transitionKey="tab-1">Content</TabTransition>
    );
    expect(tabHtml).not.toContain("kogsync-fade-enter");

    const chartHtml = renderToStaticMarkup(
      <ChartReveal chartType="bar">Chart</ChartReveal>
    );
    expect(chartHtml).not.toContain("kogsync-fade-enter");
  });

  it("renders normal CSS/Tailwind animations when Reduce Motion is enabled", () => {
    mockReduceMotion = true;

    const skeletonHtml = renderToStaticMarkup(<ShimmerSkeleton className="h-10 w-full" />);
    expect(skeletonHtml).toContain("animate-pulse");
    expect(skeletonHtml).not.toContain("bg-gradient-to-r");

    const spinnerHtml = renderToStaticMarkup(<FastSpinner />);
    expect(spinnerHtml).toContain("animate-spin");

    const barHtml = renderToStaticMarkup(<IndeterminateBar />);
    expect(barHtml).toContain("animate-pulse");
    expect(barHtml).toContain("inset-x-0");
    expect(barHtml).not.toContain("w-1/3");

    const textHtml = renderToStaticMarkup(<TextShimmer>Thinking...</TextShimmer>);
    expect(textHtml).toContain("animate-pulse");
    expect(textHtml).not.toContain("kogsync-text-shimmer");

    const progressHtml = renderToStaticMarkup(<ProgressBar value={50} />);
    expect(progressHtml).toContain("transition-transform");

    const tabHtml = renderToStaticMarkup(
      <TabTransition transitionKey="tab-1">Content</TabTransition>
    );
    expect(tabHtml).toContain("kogsync-fade-enter");

    const chartHtml = renderToStaticMarkup(
      <ChartReveal chartType="bar">Chart</ChartReveal>
    );
    expect(chartHtml).toContain("kogsync-fade-enter");
  });

  it("initializes data-reduce-motion in THEME_INIT_SCRIPT with OS fallback", () => {
    expect(THEME_INIT_SCRIPT).toContain("kogsync-reduce-motion");
    expect(THEME_INIT_SCRIPT).toContain("prefers-reduced-motion: reduce");
    expect(THEME_INIT_SCRIPT).toContain("dataset.reduceMotion");
  });
});
