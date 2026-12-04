"use client";

import React, { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { gsap } from "./gsap";

export type ScrollRevealVariant = "up" | "left" | "right" | "scale";

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  variant?: ScrollRevealVariant;
  /**
   * When true (default), items reset off-screen and re-animate directionally
   * (from above when scrolling up, from below when scrolling down).
   */
  repeat?: boolean;
}

type ObserverEntryHandler = (entry: IntersectionObserverEntry) => void;

interface SharedObserverBucket {
  observer: IntersectionObserver;
  handlers: Map<Element, ObserverEntryHandler>;
}

const SHARED_OBSERVERS = new WeakMap<object, SharedObserverBucket>();
const WINDOW_ROOT_KEY = {};

function findScrollParent(el: HTMLElement): HTMLElement | null {
  let parent = el.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const overflowY = window.getComputedStyle(parent).overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      parent.scrollHeight > parent.clientHeight
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function getSharedObserver(root: HTMLElement | null): SharedObserverBucket {
  const key = root ?? WINDOW_ROOT_KEY;
  const existing = SHARED_OBSERVERS.get(key);
  if (existing) return existing;

  const handlers = new Map<Element, ObserverEntryHandler>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const handler = handlers.get(entry.target);
        if (handler) handler(entry);
      }
    },
    {
      root,
      threshold: 0.02,
      rootMargin: "0px 0px -4px 0px",
    }
  );

  const bucket = { observer, handlers };
  SHARED_OBSERVERS.set(key, bucket);
  return bucket;
}

function getHiddenVars(variant: ScrollRevealVariant, direction: "above" | "below") {
  if (variant === "left") return { x: -12, y: 0, scale: 1, opacity: 0 };
  if (variant === "right") return { x: 12, y: 0, scale: 1, opacity: 0 };
  if (variant === "scale") return { x: 0, y: 0, scale: 0.97, opacity: 0 };
  return {
    x: 0,
    y: direction === "above" ? -10 : 10,
    scale: 1,
    opacity: 0,
  };
}

/**
 * High-performance GSAP viewport-triggered reveal using a shared IntersectionObserver
 * per scroll container, zero forced reflows on mount, and GPU-composited transforms.
 * Falls back to static/instant rendering when Reduce Motion is enabled.
 */
export function ScrollReveal({
  children,
  className,
  delayMs = 0,
  variant = "up",
  repeat = true,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const { reduceMotion } = useTheme();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      gsap.killTweensOf(el);
      gsap.set(el, { clearProps: "all" });
      initializedRef.current = false;
      return;
    }

    const scrollRoot = findScrollParent(el);
    const { observer, handlers } = getSharedObserver(scrollRoot);

    const handleEntry: ObserverEntryHandler = (entry) => {
      const rootTop = entry.rootBounds?.top ?? 0;
      const dir = entry.boundingClientRect.top < rootTop ? "above" : "below";

      if (!initializedRef.current) {
        initializedRef.current = true;
        if (entry.isIntersecting) {
          return;
        }
        gsap.set(el, { ...getHiddenVars(variant, dir), force3D: true });
        return;
      }

      if (entry.isIntersecting) {
        gsap.fromTo(
          el,
          { ...getHiddenVars(variant, dir), force3D: true },
          {
            x: 0,
            y: 0,
            scale: 1,
            opacity: 1,
            duration: 0.28,
            delay: Math.min(delayMs, 90) / 1000,
            ease: "power2.out",
            force3D: true,
            overwrite: "auto",
          }
        );
        if (!repeat) {
          observer.unobserve(el);
          handlers.delete(el);
        }
      } else if (repeat) {
        // Reset off-screen instantly instead of running hidden exit tweens during fast scroll.
        gsap.killTweensOf(el);
        gsap.set(el, { ...getHiddenVars(variant, dir), force3D: true });
      }
    };

    handlers.set(el, handleEntry);
    observer.observe(el);

    return () => {
      observer.unobserve(el);
      handlers.delete(el);
      gsap.killTweensOf(el);
    };
  }, [variant, repeat, delayMs, reduceMotion]);

  return (
    <div ref={ref} className={cn(className)}>
      {children}
    </div>
  );
}
