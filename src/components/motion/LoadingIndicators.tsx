"use client";

import React, { useRef } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { gsap, useGSAP } from "./gsap";

interface ProgressBarProps {
  value: number;
  max?: number;
  showLabel?: boolean;
  className?: string;
}

/**
 * GSAP-eased progress bar when Reduce Motion is off; CSS width/transition when on.
 */
export function ProgressBar({
  value,
  max = 100,
  showLabel = true,
  className,
}: ProgressBarProps) {
  const fillRef = useRef<HTMLDivElement>(null);
  const { reduceMotion } = useTheme();
  const pct = Math.max(0, Math.min(100, Math.round((value / Math.max(1, max)) * 100)));

  useGSAP(
    () => {
      if (!fillRef.current || reduceMotion) return;
      gsap.to(fillRef.current, {
        scaleX: pct / 100,
        duration: 0.45,
        ease: "expo.out",
        overwrite: "auto",
      });
    },
    { dependencies: [pct, reduceMotion] }
  );

  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-elevated">
        <div
          ref={fillRef}
          className={cn(
            "h-full w-full origin-left rounded-full bg-fg-default",
            reduceMotion && "transition-transform duration-150 ease-out"
          )}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
      {showLabel && (
        <span className="text-[11px] font-medium text-fg-muted tabular-nums">
          {pct}%
        </span>
      )}
    </div>
  );
}

interface FastSpinnerProps {
  className?: string;
}

/**
 * GSAP-driven fast-spinning (600ms) indicator when Reduce Motion is off;
 * CSS spin when Reduce Motion is on.
 */
export function FastSpinner({ className }: FastSpinnerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const { reduceMotion } = useTheme();

  useGSAP(
    () => {
      if (!ref.current || reduceMotion) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.to(ref.current, {
          rotation: 360,
          duration: 0.6,
          ease: "none",
          repeat: -1,
        });
      });
    },
    { scope: ref, dependencies: [reduceMotion] }
  );

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn(
        "inline-block h-3.5 w-3.5 shrink-0 rounded-full border-[1.75px] border-border-strong border-t-fg-default",
        reduceMotion && "animate-[spin_900ms_linear_infinite]",
        className
      )}
    />
  );
}

interface TextShimmerProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Directional highlight shimmer over loading/thinking copy (e.g. "Thinking...").
 */
export function TextShimmer({ children, className }: TextShimmerProps) {
  const { reduceMotion } = useTheme();
  return (
    <span
      className={cn(
        reduceMotion ? "text-fg-muted" : "kogsync-text-shimmer inline-block",
        className
      )}
    >
      {children}
    </span>
  );
}

interface ShimmerSkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

/**
 * GSAP-powered left-to-right light-sweep skeleton when Reduce Motion is off;
 * lightweight CSS pulse when Reduce Motion is on.
 */
export function ShimmerSkeleton({ className, ...props }: ShimmerSkeletonProps) {
  const sweepRef = useRef<HTMLSpanElement>(null);
  const { reduceMotion } = useTheme();

  useGSAP(
    () => {
      if (!sweepRef.current || reduceMotion) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          sweepRef.current,
          { xPercent: -100 },
          {
            xPercent: 100,
            duration: 1.45,
            ease: "power1.inOut",
            repeat: -1,
          }
        );
      });
    },
    { scope: sweepRef, dependencies: [reduceMotion] }
  );

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative overflow-hidden rounded-md bg-elevated",
        reduceMotion && "animate-pulse",
        className
      )}
      {...props}
    >
      {!reduceMotion && (
        <span
          ref={sweepRef}
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/65 dark:via-white/15 to-transparent"
        />
      )}
    </div>
  );
}

interface IndeterminateBarProps {
  className?: string;
}

/**
 * GSAP-powered smooth sliding indeterminate progress bar when Reduce Motion is off;
 * static subtle bar when Reduce Motion is on.
 */
export function IndeterminateBar({ className }: IndeterminateBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const { reduceMotion } = useTheme();

  useGSAP(
    () => {
      if (!barRef.current || reduceMotion) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          barRef.current,
          { xPercent: -110 },
          {
            xPercent: 320,
            duration: 1.6,
            ease: "power2.inOut",
            repeat: -1,
          }
        );
      });
    },
    { scope: barRef, dependencies: [reduceMotion] }
  );

  return (
    <div
      aria-hidden="true"
      className={cn("relative h-0.5 w-full overflow-hidden bg-border-subtle", className)}
    >
      <div
        ref={barRef}
        className={cn(
          "absolute inset-y-0 rounded-full bg-fg-default",
          reduceMotion ? "inset-x-0 opacity-40" : "w-1/3"
        )}
      />
    </div>
  );
}

export interface ProgressChecklistStep {
  id: string;
  label: string;
  status: "done" | "active" | "pending";
}

interface ProgressChecklistProps {
  steps: ProgressChecklistStep[];
  className?: string;
}

/**
 * Multi-step progress checklist with completion checkmarks and active spinner.
 */
export function ProgressChecklist({ steps, className }: ProgressChecklistProps) {
  return (
    <ul className={cn("space-y-2", className)}>
      {steps.map((step) => (
        <li key={step.id} className="flex items-center gap-2.5 text-xs">
          {step.status === "done" ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-status-success text-white">
              <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
            </span>
          ) : step.status === "active" ? (
            <FastSpinner className="h-4 w-4" />
          ) : (
            <span className="h-4 w-4 shrink-0 rounded-full border border-border-strong" />
          )}
          <span
            className={cn(
              "transition-colors duration-150",
              step.status === "pending" ? "text-fg-subtle" : "text-fg-default font-medium"
            )}
          >
            {step.label}
          </span>
        </li>
      ))}
    </ul>
  );
}
