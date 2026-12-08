"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface SmoothScrollProviderProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

/**
 * Provides smooth momentum scrolling for scroll containers while respecting
 * user reduced-motion preferences.
 */
export function SmoothScrollProvider({
  children,
  className,
  ...props
}: SmoothScrollProviderProps) {
  return (
    <div className={cn("kogsync-smooth-scroll", className)} {...props}>
      {children}
    </div>
  );
}
