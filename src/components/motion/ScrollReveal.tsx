"use client";

import React, { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { gsap, useGSAP } from "./gsap";

export type ScrollRevealVariant = "up" | "left" | "right" | "scale";

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  variant?: ScrollRevealVariant;
  /**
   * When true, items animate out when leaving the viewport and re-animate
   * directionally (from above when scrolling up, from below when scrolling down).
   */
  repeat?: boolean;
}

/**
 * GSAP-powered viewport-triggered reveal when Reduce Motion is off,
 * falling back to instant/lightweight rendering when Reduce Motion is on.
 */
export function ScrollReveal({
  children,
  className,
  delayMs = 0,
  variant = "up",
  repeat = false,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const hasEnteredRef = useRef(false);
  const { reduceMotion } = useTheme();

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;

      if (reduceMotion || typeof IntersectionObserver === "undefined") {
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

          const getFromVars = (direction: "above" | "below") => {
            if (reduce) return { opacity: 0 };
            if (variant === "left") return { x: -16, opacity: 0 };
            if (variant === "right") return { x: 16, opacity: 0 };
            if (variant === "scale") return { scale: 0.96, opacity: 0 };
            return {
              y: direction === "above" ? -14 : 14,
              opacity: 0,
            };
          };

          const rect = el.getBoundingClientRect();
          const initiallyInView =
            rect.top < window.innerHeight && rect.bottom > 0;
          if (!initiallyInView) {
            gsap.set(el, getFromVars(rect.top < 0 ? "above" : "below"));
          }

          const observer = new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                if (entry.isIntersecting) {
                  const dir =
                    entry.boundingClientRect.top < 0 ? "above" : "below";
                  if (!hasEnteredRef.current || repeat) {
                    hasEnteredRef.current = true;
                    gsap.fromTo(
                      el,
                      getFromVars(dir),
                      {
                        x: 0,
                        y: 0,
                        scale: 1,
                        opacity: 1,
                        duration: reduce ? 0.18 : 0.48,
                        delay: Math.min(delayMs, 200) / 1000,
                        ease: "expo.out",
                        clearProps: "transform,opacity",
                        overwrite: "auto",
                      }
                    );
                  }
                  if (!repeat) {
                    observer.disconnect();
                  }
                } else if (repeat) {
                  const dir =
                    entry.boundingClientRect.top < 0 ? "above" : "below";
                  gsap.to(el, {
                    ...getFromVars(dir),
                    duration: reduce ? 0.14 : 0.24,
                    ease: "power2.in",
                    overwrite: "auto",
                  });
                }
              }
            },
            { threshold: 0.04, rootMargin: "0px 0px -10px 0px" }
          );

          observer.observe(el);
          return () => observer.disconnect();
        }
      );
    },
    { scope: ref, dependencies: [variant, repeat, delayMs, reduceMotion] }
  );

  useEffect(() => {
    return () => {
      if (ref.current) {
        gsap.killTweensOf(ref.current);
      }
    };
  }, []);

  return (
    <div ref={ref} className={cn(className)}>
      {children}
    </div>
  );
}
