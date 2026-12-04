"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Info,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/theme/ThemeProvider";
import { gsap } from "@/components/motion";
import type { InboxItem } from "@/components/dashboard/InboxView";

export type ToastTone = "success" | "error" | "warning" | "info";

export interface ToastNotification {
  id: string;
  title: string;
  message?: string;
  tone: ToastTone;
  durationMs: number;
  createdAt: number;
}

interface NotifyInput {
  title: string;
  message?: string;
  tone?: ToastTone;
  durationMs?: number;
}

interface NotificationContextValue {
  toasts: ToastNotification[];
  notify: (input: NotifyInput) => string;
  dismissToast: (id: string) => void;
  pauseToast: (id: string) => void;
  resumeToast: (id: string) => void;
  inboxItems: InboxItem[];
  dismissedInboxIds: Set<string>;
  openInboxItem: (item: InboxItem) => void;
  dismissInboxItem: (id: string) => void;
  markInboxRead: (id: string, read?: boolean) => void;
  markAllInboxRead: () => void;
}

const NotificationContext = createContext<NotificationContextValue>({
  toasts: [],
  notify: () => "",
  dismissToast: () => {},
  pauseToast: () => {},
  resumeToast: () => {},
  inboxItems: [],
  dismissedInboxIds: new Set(),
  openInboxItem: () => {},
  dismissInboxItem: () => {},
  markInboxRead: () => {},
  markAllInboxRead: () => {},
});

interface NotificationProviderProps {
  children: React.ReactNode;
  inboxItems: InboxItem[];
  onUpdateInboxItems: React.Dispatch<React.SetStateAction<InboxItem[]>>;
  onNavigateView?: (viewId: "settings" | "notes" | "dashboard") => void;
}

export function NotificationProvider({
  children,
  inboxItems,
  onUpdateInboxItems,
  onNavigateView,
}: NotificationProviderProps) {
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const [dismissedInboxIds, setDismissedInboxIds] = useState<Set<string>>(() => new Set());
  const [selectedInboxItem, setSelectedInboxItem] = useState<InboxItem | null>(null);
  const { reduceMotion } = useTheme();
  const scrimRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  const timersRef = useRef<
    Map<string, { timer: ReturnType<typeof setTimeout>; remaining: number; startedAt: number }>
  >(new Map());

  const dismissToast = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (entry) {
      clearTimeout(entry.timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleTimer = useCallback(
    (id: string, durationMs: number) => {
      const existing = timersRef.current.get(id);
      if (existing) clearTimeout(existing.timer);
      const startedAt = Date.now();
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      timersRef.current.set(id, { timer, remaining: durationMs, startedAt });
    },
    []
  );

  const pauseToast = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    const elapsed = Date.now() - entry.startedAt;
    entry.remaining = Math.max(400, entry.remaining - elapsed);
  }, []);

  const resumeToast = useCallback(
    (id: string) => {
      const entry = timersRef.current.get(id);
      if (!entry) return;
      scheduleTimer(id, entry.remaining);
    },
    [scheduleTimer]
  );

  const lastToastRef = useRef<{ key: string; at: number; id: string } | null>(null);

  const notify = useCallback(
    ({ title, message, tone = "success", durationMs }: NotifyInput) => {
      const resolvedDuration =
        durationMs ?? (tone === "error" || tone === "warning" ? 5000 : 3400);
      const dedupeKey = `${tone}:${title}:${message ?? ""}`;
      const now = Date.now();
      if (
        lastToastRef.current &&
        lastToastRef.current.key === dedupeKey &&
        now - lastToastRef.current.at < 800
      ) {
        return lastToastRef.current.id;
      }

      const id = `toast-${now}-${Math.random().toString(36).slice(2, 7)}`;
      lastToastRef.current = { key: dedupeKey, at: now, id };
      const next: ToastNotification = {
        id,
        title,
        message,
        tone,
        durationMs: resolvedDuration,
        createdAt: now,
      };
      setToasts((prev) => [...prev.slice(-3), next]);
      scheduleTimer(id, resolvedDuration);
      return id;
    },
    [scheduleTimer]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const entry of timers.values()) {
        clearTimeout(entry.timer);
      }
      timers.clear();
    };
  }, []);

  const markInboxRead = useCallback(
    (id: string, read = true) => {
      onUpdateInboxItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, unread: !read } : item))
      );
      setSelectedInboxItem((prev) =>
        prev && prev.id === id ? { ...prev, unread: !read } : prev
      );
    },
    [onUpdateInboxItems]
  );

  const markAllInboxRead = useCallback(() => {
    onUpdateInboxItems((prev) => prev.map((item) => ({ ...item, unread: false })));
    setSelectedInboxItem((prev) => (prev ? { ...prev, unread: false } : null));
  }, [onUpdateInboxItems]);

  const dismissInboxItem = useCallback((id: string) => {
    setDismissedInboxIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    setSelectedInboxItem((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const openInboxItem = useCallback(
    (item: InboxItem) => {
      setSelectedInboxItem(item);
      if (item.unread) {
        markInboxRead(item.id, true);
      }
    },
    [markInboxRead]
  );

  const closeModal = useCallback(() => {
    if (!reduceMotion && modalRef.current && scrimRef.current) {
      gsap.to(scrimRef.current, {
        opacity: 0,
        duration: 0.16,
        ease: "power2.in",
      });
      gsap.to(modalRef.current, {
        opacity: 0,
        scale: 0.96,
        y: 8,
        duration: 0.16,
        ease: "power2.in",
        force3D: true,
        onComplete: () => setSelectedInboxItem(null),
      });
    } else {
      setSelectedInboxItem(null);
    }
  }, [reduceMotion]);

  // Animate centered modal open
  useEffect(() => {
    if (!selectedInboxItem || !modalRef.current || !scrimRef.current) return;
    if (reduceMotion) {
      gsap.set([scrimRef.current, modalRef.current], { clearProps: "all" });
      return;
    }
    gsap.fromTo(
      scrimRef.current,
      { opacity: 0 },
      { opacity: 1, duration: 0.2, ease: "power2.out" }
    );
    gsap.fromTo(
      modalRef.current,
      { opacity: 0, scale: 0.94, y: 14, force3D: true },
      {
        opacity: 1,
        scale: 1,
        y: 0,
        duration: 0.28,
        ease: "expo.out",
        force3D: true,
        clearProps: "transform",
      }
    );
  }, [selectedInboxItem, reduceMotion]);

  // Close modal on Escape
  useEffect(() => {
    if (!selectedInboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedInboxItem, closeModal]);

  const CategoryIcon =
    selectedInboxItem?.category === "security"
      ? ShieldCheck
      : selectedInboxItem?.category === "memory"
        ? Sparkles
        : RefreshCw;

  return (
    <NotificationContext.Provider
      value={{
        toasts,
        notify,
        dismissToast,
        pauseToast,
        resumeToast,
        inboxItems,
        dismissedInboxIds,
        openInboxItem,
        dismissInboxItem,
        markInboxRead,
        markAllInboxRead,
      }}
    >
      {children}

      {/* Mobile-only floating toast fallback (desktop uses SidebarNotificationDock) */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="md:hidden fixed bottom-3 left-3 right-3 z-50 flex flex-col gap-2 pointer-events-none"
        >
          {toasts.slice(-2).map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border bg-[#f8f9fb] dark:bg-[#14161b] p-3 shadow-xl ${
                toast.tone === "error"
                  ? "border-rose-500/40"
                  : toast.tone === "warning"
                    ? "border-amber-500/40"
                    : toast.tone === "success"
                      ? "border-emerald-500/35"
                      : "border-border-subtle"
              }`}
            >
              <div className="mt-0.5 shrink-0">
                <ToastToneIcon tone={toast.tone} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-fg-default">{toast.title}</p>
                {toast.message && (
                  <p className="mt-0.5 text-[11px] leading-snug text-fg-muted line-clamp-2">
                    {toast.message}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
                className="shrink-0 rounded-md p-0.5 text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
              >
                <X strokeWidth={1.6} className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Centered Inbox Notification Detail Modal */}
      {selectedInboxItem && (
        <div
          ref={scrimRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="inbox-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={closeModal}
        >
          <div
            ref={modalRef}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-border-strong/70 bg-[#f8f9fb] dark:bg-[#14161b] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)]"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-fg-default">
                  <CategoryIcon strokeWidth={1.6} className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
                      {selectedInboxItem.tag}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-fg-subtle">
                      <Clock strokeWidth={1.6} className="h-3 w-3" />
                      {selectedInboxItem.time}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-fg-muted">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          selectedInboxItem.unread ? "bg-fg-default" : "bg-fg-subtle/40"
                        }`}
                      />
                      {selectedInboxItem.unread ? "Unread" : "Read"}
                    </span>
                  </div>
                  <h2
                    id="inbox-modal-title"
                    className="mt-2 text-base font-semibold tracking-tight text-fg-default"
                  >
                    {selectedInboxItem.title}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close notification modal"
                onClick={closeModal}
                className="rounded-lg p-1.5 text-fg-subtle hover:bg-elevated hover:text-fg-default transition-colors cursor-pointer"
              >
                <X strokeWidth={1.6} className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="px-5 pb-5 space-y-3">
              <div className="rounded-xl border border-border-subtle bg-elevated/45 p-4 text-xs leading-relaxed text-fg-default">
                {selectedInboxItem.summary}
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-xl border border-border-subtle bg-elevated/25 px-3.5 py-2.5 text-[11px]">
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-fg-subtle">
                    Category
                  </span>
                  <span className="mt-0.5 block font-medium capitalize text-fg-default">
                    {selectedInboxItem.category}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-fg-subtle">
                    Received
                  </span>
                  <span className="mt-0.5 block font-medium text-fg-default">
                    {selectedInboxItem.time}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-fg-subtle">
                    Reference
                  </span>
                  <span className="mt-0.5 block font-mono text-fg-muted">
                    #{selectedInboxItem.id}
                  </span>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-elevated/25 px-5 py-3.5">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    markInboxRead(selectedInboxItem.id, selectedInboxItem.unread)
                  }
                >
                  <Check strokeWidth={1.6} className="h-3.5 w-3.5" />
                  <span>{selectedInboxItem.unread ? "Mark read" : "Mark unread"}</span>
                </Button>
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  onClick={() => dismissInboxItem(selectedInboxItem.id)}
                >
                  <Trash2 strokeWidth={1.6} className="h-3.5 w-3.5" />
                  <span>Dismiss</span>
                </Button>
              </div>
              <div className="flex items-center gap-2">
                {onNavigateView && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const target =
                        selectedInboxItem.category === "security"
                          ? "settings"
                          : selectedInboxItem.category === "memory"
                            ? "notes"
                            : "dashboard";
                      setSelectedInboxItem(null);
                      onNavigateView(target);
                    }}
                  >
                    <span>
                      Open{" "}
                      {selectedInboxItem.category === "security"
                        ? "Settings"
                        : selectedInboxItem.category === "memory"
                          ? "Pages"
                          : "Overview"}
                    </span>
                    <ArrowUpRight strokeWidth={1.6} className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={closeModal}
                >
                  Done
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationContext);
}

export function ToastToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === "error") {
    return <AlertCircle strokeWidth={1.6} className="h-4 w-4 shrink-0 text-rose-500" />;
  }
  if (tone === "warning") {
    return <AlertTriangle strokeWidth={1.6} className="h-4 w-4 shrink-0 text-amber-500" />;
  }
  if (tone === "info") {
    return <Info strokeWidth={1.6} className="h-4 w-4 shrink-0 text-fg-muted" />;
  }
  return <CheckCircle2 strokeWidth={1.6} className="h-4 w-4 shrink-0 text-emerald-500" />;
}
