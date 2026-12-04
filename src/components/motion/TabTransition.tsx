"use client";

import React, { useRef } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { gsap, useGSAP } from "./gsap";

interface TabTransitionProps {
  children: React.ReactNode;
  transitionKey: string | number;
  className?: string;
  duration?: number;
}

/**
 * GSAP-powered view and tab entrance wrapper when Reduce Motion is off,
 * falling back to lightweight CSS opacity transition when Reduce Motion is on.
 */
export function TabTransition({
  children,
  transitionKey,
  className,
  duration = 0.48,
}: TabTransitionProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { reduceMotion } = useTheme();

  useGSAP(
    () => {
      const el = containerRef.current;
      if (!el) return;

      if (reduceMotion) {
        gsap.set(el, { clearProps: "all" });
        return;
      }

      gsap.fromTo(
        el,
        { y: 10, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration,
          ease: "expo.out",
          clearProps: "transform,opacity",
          overwrite: "auto",
        }
      );
    },
    { scope: containerRef, dependencies: [transitionKey, reduceMotion] }
  );

  return (
    <div
      ref={containerRef}
      key={reduceMotion ? String(transitionKey) : undefined}
      className={cn(
        reduceMotion && "kogsync-fade-enter",
        className
      )}
    >
      {children}
    </div>
  );
}
