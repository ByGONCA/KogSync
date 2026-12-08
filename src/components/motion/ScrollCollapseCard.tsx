"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { ScrollReveal } from "./ScrollReveal";

interface ScrollCollapseCardProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  interactive?: boolean;
}

/**
 * Motion-only card wrapper that reveals on scroll and optionally adds
 * pointer-gated subtle press feedback without altering borders or colors.
 */
export function ScrollCollapseCard({
  children,
  className,
  delayMs = 0,
  interactive = false,
}: ScrollCollapseCardProps) {
  return (
    <ScrollReveal delayMs={delayMs} className={className}>
      <div
        className={cn(
          interactive &&
            "transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100"
        )}
      >
        {children}
      </div>
    </ScrollReveal>
  );
}
