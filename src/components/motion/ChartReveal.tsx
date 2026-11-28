"use client";

import React, { useRef } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { gsap, useGSAP } from "./gsap";

export type ChartAnimationKind =
  | "kpi"
  | "area"
  | "bar"
  | "stacked_bar"
  | "donut"
  | "gauge"
  | "radar"
  | "scatter"
  | "heatmap"
  | "funnel"
  | "treemap";

interface ChartRevealProps {
  children: React.ReactNode;
  chartType: ChartAnimationKind | string;
  className?: string;
}

/**
 * GSAP-powered diverse chart entrance wrapper when Reduce Motion is off,
 * falling back to lightweight static/opacity rendering when Reduce Motion is on.
 */
export function ChartReveal({
  children,
  chartType,
  className,
}: ChartRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { reduceMotion } = useTheme();

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;

      if (reduceMotion) {
        gsap.set(el, { clearProps: "all" });
        return;
      }

      const mm = gsap.matchMedia();
      mm.add(
        {
          reduce: "(prefers-reduced-motion: reduce)",
          motion: "(prefers-reduced-motion: no-preference)",
        },
        (context) => {
          const { reduce } = context.conditions as { reduce: boolean };
          if (reduce) {
            gsap.fromTo(
              el,
              { opacity: 0 },
              { opacity: 1, duration: 0.18, ease: "power1.out", clearProps: "opacity" }
            );
            return;
          }

          switch (chartType) {
            case "area":
              gsap.fromTo(
                el,
                { clipPath: "inset(0 100% 0 0)", opacity: 0.4 },
                {
                  clipPath: "inset(0 0% 0 0)",
                  opacity: 1,
                  duration: 0.65,
                  ease: "power3.out",
                  clearProps: "clipPath,opacity",
                }
              );
              break;
            case "bar":
            case "stacked_bar":
              gsap.fromTo(
                el,
                { scaleY: 0.14, opacity: 0, transformOrigin: "bottom center" },
                {
                  scaleY: 1,
                  opacity: 1,
                  duration: 0.56,
                  ease: "expo.out",
                  clearProps: "transform,opacity",
                }
              );
              break;
            case "donut":
            case "gauge":
              gsap.fromTo(
                el,
                {
                  scale: 0.84,
                  rotation: -14,
                  opacity: 0,
                  transformOrigin: "center center",
                },
                {
                  scale: 1,
                  rotation: 0,
                  opacity: 1,
                  duration: 0.6,
                  ease: "back.out(1.25)",
                  clearProps: "transform,opacity",
                }
              );
              break;
            case "radar":
            case "scatter":
              gsap.fromTo(
                el,
                { scale: 0.82, opacity: 0, transformOrigin: "center center" },
                {
                  scale: 1,
                  opacity: 1,
                  duration: 0.52,
                  ease: "back.out(1.3)",
                  clearProps: "transform,opacity",
                }
              );
              break;
            case "heatmap":
            case "funnel":
            case "treemap":
              gsap.fromTo(
                el,
                { x: -16, scale: 0.96, opacity: 0 },
                {
                  x: 0,
                  scale: 1,
                  opacity: 1,
                  duration: 0.52,
                  ease: "expo.out",
                  clearProps: "transform,opacity",
                }
              );
              break;
            case "kpi":
            default:
              gsap.fromTo(
                el,
                { y: 12, scale: 0.95, opacity: 0 },
                {
                  y: 0,
                  scale: 1,
                  opacity: 1,
                  duration: 0.48,
                  ease: "expo.out",
                  clearProps: "transform,opacity",
                }
              );
              break;
          }
        }
      );
    },
    { scope: ref, dependencies: [chartType, reduceMotion] }
  );

  return (
    <div ref={ref} className={cn(className)}>
      {children}
    </div>
  );
}
