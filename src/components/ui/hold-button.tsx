"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface HoldButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Called once the user holds the button for the full `holdDuration`. */
  onConfirm?: () => void | Promise<void>;
  /** Duration in milliseconds required to trigger confirmation. Defaults to 850ms. */
  holdDuration?: number;
  /** Tailwind classes for the full-button translucent fill bar. */
  progressClassName?: string;
  /** Tailwind classes for the crisp bottom progress indicator bar. */
  barClassName?: string;
  /** Stop pointer/click event propagation (useful inside clickable cards). */
  stopPropagation?: boolean;
}

const DEFAULT_HOLD_DURATION_MS = 850;

export const HoldButton = React.forwardRef<HTMLButtonElement, HoldButtonProps>(
  (
    {
      className,
      children,
      onConfirm,
      holdDuration = DEFAULT_HOLD_DURATION_MS,
      progressClassName = "bg-rose-500/20 dark:bg-rose-500/25",
      barClassName = "bg-rose-500",
      stopPropagation = false,
      disabled,
      type = "button",
      title = "Hold to confirm",
      onClick,
      onPointerDown,
      onPointerUp,
      onPointerLeave,
      onPointerCancel,
      onKeyDown,
      onKeyUp,
      onBlur,
      ...props
    },
    forwardedRef
  ) => {
    const internalRef = React.useRef<HTMLButtonElement | null>(null);
    const fillRef = React.useRef<HTMLSpanElement | null>(null);
    const barRef = React.useRef<HTMLSpanElement | null>(null);
    const rafRef = React.useRef<number | null>(null);
    const resetTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const holdingRef = React.useRef(false);
    const [isHolding, setIsHolding] = React.useState(false);

    const setButtonRef = React.useCallback(
      (node: HTMLButtonElement | null) => {
        internalRef.current = node;
        if (typeof forwardedRef === "function") {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef]
    );

    const setBarsTransform = React.useCallback(
      (scaleX: number, transition: string) => {
        const value = `scaleX(${scaleX})`;
        if (fillRef.current) {
          fillRef.current.style.transition = transition;
          fillRef.current.style.transform = value;
        }
        if (barRef.current) {
          barRef.current.style.transition = transition;
          barRef.current.style.transform = value;
        }
      },
      []
    );

    const stopAnimation = React.useCallback(() => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    }, []);

    const cancelHold = React.useCallback(() => {
      if (!holdingRef.current) return;
      holdingRef.current = false;
      setIsHolding(false);
      stopAnimation();
      setBarsTransform(0, "transform 160ms cubic-bezier(0.23, 1, 0.32, 1)");
    }, [setBarsTransform, stopAnimation]);

    const completeHold = React.useCallback(() => {
      holdingRef.current = false;
      setIsHolding(false);
      stopAnimation();

      if (onConfirm) {
        void onConfirm();
      } else if (type === "submit") {
        internalRef.current?.form?.requestSubmit();
      }

      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = setTimeout(() => {
        setBarsTransform(0, "transform 180ms ease-out");
      }, 180);
    }, [onConfirm, setBarsTransform, stopAnimation, type]);

    const startHold = React.useCallback(() => {
      if (disabled || holdingRef.current) return;
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }

      holdingRef.current = true;
      setIsHolding(true);
      const startTime = performance.now();
      const duration = Math.max(holdDuration, 100);

      setBarsTransform(0, "none");

      const tick = (now: number) => {
        if (!holdingRef.current) return;
        const progress = Math.min((now - startTime) / duration, 1);
        setBarsTransform(progress, "none");
        if (progress >= 1) {
          completeHold();
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    }, [completeHold, disabled, holdDuration, setBarsTransform]);

    React.useEffect(() => {
      if (disabled) {
        cancelHold();
      }
    }, [disabled, cancelHold]);

    React.useEffect(() => {
      return () => {
        stopAnimation();
        if (resetTimerRef.current !== null) {
          clearTimeout(resetTimerRef.current);
        }
      };
    }, [stopAnimation]);

    return (
      <button
        ref={setButtonRef}
        type={type}
        disabled={disabled}
        title={title}
        aria-pressed={isHolding}
        aria-description="Press and hold Space or Enter to confirm"
        data-holding={isHolding ? "true" : "false"}
        onClick={(e) => {
          // Confirmation is driven exclusively by completing the hold gesture.
          e.preventDefault();
          if (stopPropagation) {
            e.stopPropagation();
          }
          onClick?.(e);
        }}
        onPointerDown={(e) => {
          if (stopPropagation) {
            e.stopPropagation();
          }
          if (e.button === 0) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore in synthetic/test environments without active pointer
            }
            startHold();
          }
          onPointerDown?.(e);
        }}
        onPointerUp={(e) => {
          try {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // Ignore
          }
          cancelHold();
          onPointerUp?.(e);
        }}
        onPointerLeave={(e) => {
          // If pointer is captured, allow slight drift on small buttons until pointerUp
          try {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              onPointerLeave?.(e);
              return;
            }
          } catch {
            // Ignore
          }
          cancelHold();
          onPointerLeave?.(e);
        }}
        onPointerCancel={(e) => {
          cancelHold();
          onPointerCancel?.(e);
        }}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            if (!e.repeat) {
              startHold();
            }
          }
          onKeyDown?.(e);
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            cancelHold();
          }
          onKeyUp?.(e);
        }}
        onBlur={(e) => {
          cancelHold();
          onBlur?.(e);
        }}
        className={cn(
          "relative isolate overflow-hidden select-none touch-none transition-transform duration-150 ease-out motion-reduce:transform-none motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/70 focus-visible:ring-offset-1",
          isHolding && "scale-[0.98]",
          className
        )}
        {...props}
      >
        <span
          ref={fillRef}
          aria-hidden="true"
          style={{ transform: "scaleX(0)" }}
          className={cn(
            "pointer-events-none absolute inset-0 -z-10 origin-left will-change-transform",
            progressClassName
          )}
        />
        <span
          ref={barRef}
          aria-hidden="true"
          style={{ transform: "scaleX(0)" }}
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[2px] origin-left will-change-transform",
            barClassName
          )}
        />
        {children}
      </button>
    );
  }
);

HoldButton.displayName = "HoldButton";
