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

  const entryId = entry.id;
  const entryKind = entry.kind;
  const toastDurationMs = entry.kind === "toast" ? entry.toast.durationMs : 0;

  // Entrance animation (runs once on mount)
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    if (reduceMotion) {
      gsap.set(el, { clearProps: "all" });
      return;
    }
    gsap.fromTo(
      el,
      { y: 12, opacity: 0, scale: 0.96, force3D: true },
      {
        y: 0,
        opacity: 1,
        scale: 1,
        duration: 0.22,
        ease: "expo.out",
        force3D: true,
        overwrite: "auto",
      }
    );
    return () => {
      gsap.killTweensOf(el);
    };
  }, [reduceMotion]);

  // Toast countdown bar
  useEffect(() => {
    if (entryKind !== "toast" || !barRef.current || reduceMotion) return;
    barTweenRef.current = gsap.fromTo(
      barRef.current,
      { scaleX: 1 },
      {
        scaleX: 0,
        duration: toastDurationMs / 1000,
        ease: "none",
      }
    );
    return () => {
      barTweenRef.current?.kill();
    };
  }, [entryId, entryKind, toastDurationMs, reduceMotion]);

  // Pause/resume toast countdown when hovering deck
  useEffect(() => {
    if (entryKind !== "toast") return;
    if (deckHovered) {
      pauseToast(entryId);
      barTweenRef.current?.pause();
    } else {
      resumeToast(entryId);
      barTweenRef.current?.resume();
    }
  }, [deckHovered, entryId, entryKind, pauseToast, resumeToast]);

  const restY = depth === 0 ? 0 : depth === 1 ? -7 : -13;
  const restScale = depth === 0 ? 1 : depth === 1 ? 0.96 : 0.92;
  const restOpacity = depth === 0 ? 1 : depth === 1 ? 0.92 : 0.8;
  const hoverY = depth === 0 ? 0 : depth === 1 ? -18 : -34;
  const hoverScale = depth === 0 ? 1 : depth === 1 ? 0.97 : 0.94;
  const hoverRot = depth === 0 ? 0 : depth === 1 ? -1 : 1.2;

  const targetY = deckHovered ? hoverY : restY;
  const targetScale = deckHovered ? hoverScale : restScale;
  const targetRot = deckHovered ? hoverRot : 0;
  const targetOpacity = deckHovered ? 1 : restOpacity;
  const stackStyle: React.CSSProperties = {
    transformOrigin: "bottom center",
    transform: `translate3d(0, ${targetY}px, 0) scale(${targetScale}) rotate(${targetRot}deg)`,
    opacity: targetOpacity,
    transition: reduceMotion
      ? "opacity 150ms ease"
      : "transform 220ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms cubic-bezier(0.16, 1, 0.3, 1)",
  };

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
  const toneBorderClass =
    entry.kind === "toast"
      ? entry.toast.tone === "error"
        ? "border-rose-500/40"
        : entry.toast.tone === "warning"
          ? "border-amber-500/40"
          : entry.toast.tone === "success"
            ? "border-emerald-500/35"
            : "border-border-subtle"
      : "border-border-subtle";
  const cardSurfaceClass =
    `rounded-2xl border ${toneBorderClass} bg-white dark:bg-[#0d0d10] shadow-[0_12px_28px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.06)]`;

  if (entry.kind === "toast") {
    const { toast } = entry;
    const barToneClass =
      toast.tone === "error"
        ? "bg-rose-500/80"
        : toast.tone === "warning"
          ? "bg-amber-500/80"
          : toast.tone === "success"
            ? "bg-emerald-500/80"
            : "bg-fg-default/55";

    return (
      <div
        ref={cardRef}
        role={toast.tone === "error" ? "alert" : "status"}
        aria-live={toast.tone === "error" ? "assertive" : "polite"}
        style={stackStyle}
        className={`${positionClass} ${zIndexClass} ${cardSurfaceClass} overflow-hidden p-3`}
      >
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-fg-default">
            <ToastToneIcon tone={toast.tone} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-1.5">
              <p className="break-words text-xs font-semibold leading-snug text-fg-default">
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
              <p className="mt-0.5 break-words text-[11px] leading-snug text-fg-muted">
                {toast.message}
              </p>
            )}
          </div>
        </div>
        {isFront && (
          <div
            ref={barRef}
            className={`absolute bottom-0 left-0 right-0 h-0.5 origin-left ${barToneClass}`}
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
      style={stackStyle}
      className={`${positionClass} ${zIndexClass} ${cardSurfaceClass} p-3 hover:border-border-strong cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-strong`}
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-fg-default">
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
  const { toasts, inboxItems, dismissedInboxIds } = useNotifications();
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
        {(collapsedOpen || toasts.length > 0) && (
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
      className={`relative w-full pb-2 ${deckEntries.length > 1 ? "pt-9" : "pt-1"}`}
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
    </div>
  );
}
