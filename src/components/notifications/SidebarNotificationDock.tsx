"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Bell, RefreshCw, ShieldCheck, Sparkles, X } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { gsap } from "@/components/motion";
import type { InboxItem } from "@/components/dashboard/InboxView";
import {
  ToastToneIcon,
  useNotifications,
  type ToastNotification,
} from "./NotificationProvider";

type DeckEntry =
  | { kind: "toast"; id: string; toast: ToastNotification }
  | { kind: "inbox"; id: string; item: InboxItem };

function DeckCard({
  entry,
  depth,
  deckHovered,
}: {
  entry: DeckEntry;
  depth: number;
  deckHovered: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const barTweenRef = useRef<gsap.core.Tween | null>(null);
  const { reduceMotion } = useTheme();
  const {
    dismissToast,
    pauseToast,
    resumeToast,
    openInboxItem,
    dismissInboxItem,
  } = useNotifications();

  const isFront = depth === 0;

  // Entrance animation
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    if (reduceMotion) {
      gsap.set(el, { clearProps: "all" });
      return;
    }
    gsap.fromTo(
      el,
      { y: 16, opacity: 0, scale: 0.94, force3D: true },
      {
        y: 0,
        opacity: 1,
        scale: 1,
        duration: 0.28,
        ease: "expo.out",
        force3D: true,
      }
    );
    return () => {
      gsap.killTweensOf(el);
    };
  }, [reduceMotion]);

  // Toast countdown bar
  useEffect(() => {
    if (entry.kind !== "toast" || !barRef.current || reduceMotion) return;
    barTweenRef.current = gsap.fromTo(
      barRef.current,
      { scaleX: 1 },
      {
        scaleX: 0,
        duration: entry.toast.durationMs / 1000,
        ease: "none",
      }
    );
    return () => {
      barTweenRef.current?.kill();
    };
  }, [entry, reduceMotion]);

  // Pause/resume toast countdown when hovering deck
  useEffect(() => {
    if (entry.kind !== "toast") return;
    if (deckHovered) {
      pauseToast(entry.toast.id);
      barTweenRef.current?.pause();
    } else {
      resumeToast(entry.toast.id);
      barTweenRef.current?.resume();
    }
  }, [deckHovered, entry, pauseToast, resumeToast]);

  // Fan-out / stack transform based on depth & hover state
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;

    const restY = depth === 0 ? 0 : depth === 1 ? -8 : -15;
    const restScale = depth === 0 ? 1 : depth === 1 ? 0.955 : 0.91;
    const restOpacity = depth === 0 ? 1 : depth === 1 ? 0.9 : 0.78;
    const hoverY = depth === 0 ? 0 : depth === 1 ? -42 : -80;
    const hoverScale = depth === 0 ? 1 : depth === 1 ? 0.965 : 0.93;
    const hoverRot = depth === 0 ? 0 : depth === 1 ? -1.4 : 1.8;

    const targetY = deckHovered ? hoverY : restY;
    const targetScale = deckHovered ? hoverScale : restScale;
    const targetRot = deckHovered ? hoverRot : 0;
    const targetOpacity = deckHovered ? 1 : restOpacity;

    if (reduceMotion) {
      el.style.transform = `translate3d(0, ${targetY}px, 0) scale(${targetScale})`;
      el.style.opacity = String(targetOpacity);
      return;
    }

    gsap.to(el, {
      y: targetY,
      scale: targetScale,
      rotation: targetRot,
      opacity: targetOpacity,
      duration: 0.28,
      ease: "expo.out",
      force3D: true,
      overwrite: "auto",
    });
  }, [depth, deckHovered, reduceMotion]);

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    const finish = () => {
      if (entry.kind === "toast") {
        dismissToast(entry.toast.id);
      } else {
        dismissInboxItem(entry.item.id);
      }
    };

    if (!reduceMotion && cardRef.current) {
      gsap.to(cardRef.current, {
        x: -16,
        opacity: 0,
        scale: 0.94,
        duration: 0.16,
        ease: "power2.in",
        force3D: true,
        onComplete: finish,
      });
    } else {
      finish();
    }
  };

  const handlePrimaryClick = () => {
    if (entry.kind === "inbox") {
      openInboxItem(entry.item);
    }
  };

  const zIndexClass = depth === 0 ? "z-30" : depth === 1 ? "z-20" : "z-10";
  const positionClass = isFront ? "relative" : "absolute inset-x-0 top-0";
  const cardSurfaceClass =
    "rounded-2xl border border-border-subtle bg-surface/95 backdrop-blur-xl shadow-[0_14px_34px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.06)]";

  if (entry.kind === "toast") {
    const { toast } = entry;

    return (
      <div
        ref={cardRef}
        role="status"
        aria-live="polite"
        style={{ transformOrigin: "bottom center" }}
        className={`${positionClass} ${zIndexClass} ${cardSurfaceClass} overflow-hidden p-3 ${
          reduceMotion ? "transition-transform duration-150" : ""
        }`}
      >
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-fg-default">
            <ToastToneIcon tone={toast.tone} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-1.5">
              <p className="truncate text-xs font-semibold text-fg-default">
                {toast.title}
              </p>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={handleDismiss}
                className="shrink-0 rounded-md p-0.5 text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
              >
                <X strokeWidth={1.6} className="h-3.5 w-3.5" />
              </button>
            </div>
            {isFront && toast.message && (
              <p className="mt-0.5 text-[11px] leading-snug text-fg-muted line-clamp-2">
                {toast.message}
              </p>
            )}
          </div>
        </div>
        {isFront && (
          <div
            ref={barRef}
            className="absolute bottom-0 left-0 right-0 h-0.5 origin-left bg-fg-default/55"
          />
        )}
      </div>
    );
  }

  const { item } = entry;
  const Icon =
    item.category === "security"
      ? ShieldCheck
      : item.category === "memory"
        ? Sparkles
        : RefreshCw;

  return (
    <div
      ref={cardRef}
      role="button"
      tabIndex={0}
      onClick={handlePrimaryClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handlePrimaryClick();
        }
      }}
      style={{ transformOrigin: "bottom center" }}
      className={`${positionClass} ${zIndexClass} ${cardSurfaceClass} p-3 hover:border-border-strong cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-strong ${
        reduceMotion ? "transition-transform duration-150" : ""
      }`}
    >
      <div className="flex items-start gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-fg-default">
          <Icon strokeWidth={1.6} className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {item.unread && (
                <span
                  aria-label="Unread"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-fg-default"
                />
              )}
              <span className="truncate text-xs font-semibold text-fg-default">
                {item.title}
              </span>
            </div>
            <button
              type="button"
              aria-label={`Dismiss "${item.title}"`}
              onClick={handleDismiss}
              className="shrink-0 rounded-md p-0.5 text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
            >
              <X strokeWidth={1.6} className="h-3.5 w-3.5" />
            </button>
          </div>

          {isFront && (
            <>
              <p className="mt-1 text-[11px] leading-snug text-fg-muted line-clamp-2">
                {item.summary}
              </p>
              <div className="mt-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openInboxItem(item);
                  }}
                  className="rounded-lg bg-fg-default px-2.5 py-1 text-[11px] font-semibold text-canvas hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="rounded-lg bg-elevated px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:text-fg-default transition-colors cursor-pointer"
                >
                  Later
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface SidebarNotificationDockProps {
  collapsed: boolean;
}

export function SidebarNotificationDock({ collapsed }: SidebarNotificationDockProps) {
  const { toasts, inboxItems, dismissedInboxIds, markAllInboxRead } = useNotifications();
  const [deckHovered, setDeckHovered] = useState(false);
  const [collapsedOpen, setCollapsedOpen] = useState(false);

  const visibleInbox = useMemo(
    () => inboxItems.filter((item) => !dismissedInboxIds.has(item.id) && item.unread),
    [inboxItems, dismissedInboxIds]
  );

  const deckEntries: DeckEntry[] = useMemo(() => {
    const toastEntries: DeckEntry[] = [...toasts]
      .reverse()
      .map((toast) => ({ kind: "toast", id: toast.id, toast }));
    const inboxEntries: DeckEntry[] = visibleInbox.map((item) => ({
      kind: "inbox",
      id: item.id,
      item,
    }));
    return [...toastEntries, ...inboxEntries].slice(0, 3);
  }, [toasts, visibleInbox]);

  const totalBadge = visibleInbox.length + toasts.length;

  if (collapsed) {
    if (totalBadge === 0) return null;
    return (
      <div className="relative w-full flex justify-center pb-2">
        <button
          type="button"
          onClick={() => setCollapsedOpen((v) => !v)}
          aria-label={`Notifications (${totalBadge})`}
          title={`Notifications (${totalBadge})`}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface/80 text-fg-muted hover:border-border-strong hover:text-fg-default cursor-pointer"
        >
          <Bell strokeWidth={1.6} className="h-4 w-4" />
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-fg-default px-1 text-[9px] font-bold text-canvas tabular-nums">
            {totalBadge}
          </span>
        </button>
        {collapsedOpen && (
          <div
            onMouseEnter={() => setDeckHovered(true)}
            onMouseLeave={() => setDeckHovered(false)}
            className="fixed bottom-14 left-16 z-50 w-64 pt-16"
          >
            <div className="relative">
              {deckEntries.map((entry, idx) => (
                <DeckCard
                  key={entry.id}
                  entry={entry}
                  depth={idx}
                  deckHovered={true}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (deckEntries.length === 0) {
    return null;
  }

  return (
    <div
      aria-label="Notifications"
      onMouseEnter={() => setDeckHovered(true)}
      onMouseLeave={() => setDeckHovered(false)}
      className={`relative w-full pb-2 ${deckEntries.length > 1 ? "pt-4" : "pt-1"}`}
    >
      <div className="relative">
        {deckEntries.map((entry, idx) => (
          <DeckCard
            key={entry.id}
            entry={entry}
            depth={idx}
            deckHovered={deckHovered}
          />
        ))}
      </div>

      {visibleInbox.length > 1 && (
        <div className="mt-1.5 flex items-center justify-between px-1">
          <span className="text-[10px] font-medium text-fg-subtle">
            {visibleInbox.length} unread
          </span>
          <button
            type="button"
            onClick={markAllInboxRead}
            className="text-[10px] font-medium text-fg-subtle hover:text-fg-default cursor-pointer"
          >
            Mark all read
          </button>
        </div>
      )}
    </div>
  );
}
