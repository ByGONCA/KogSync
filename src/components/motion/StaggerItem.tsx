"use client";

import React from "react";
import { ScrollReveal } from "./ScrollReveal";

interface StaggerItemProps {
  children: React.ReactNode;
  index?: number;
  stepMs?: number;
  className?: string;
}

/**
 * Staggered entrance item capped at 240ms total delay so group reveals
 * stay within the snappy 0.15s-0.35s perception budget.
 */
export function StaggerItem({
  children,
  index = 0,
  stepMs = 45,
  className,
}: StaggerItemProps) {
  const delayMs = Math.min(index * stepMs, 240);
  return (
    <ScrollReveal delayMs={delayMs} className={className}>
      {children}
    </ScrollReveal>
  );
}
