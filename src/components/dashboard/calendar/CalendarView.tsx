"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Orbit,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/theme/ThemeProvider";
import { safeHttpUrl } from "@/lib/url";
import {
  IndeterminateBar,
  ScrollReveal,
  ShimmerSkeleton,
  TabTransition,
  gsap,
  useGSAP,
} from "@/components/motion";
import type {
  CalendarFeedResponse,
  CalendarItemKind,
  CalendarViewMode,
  UnifiedCalendarItem,
} from "@/lib/calendar/types";
import type { WorkingWeekSchedule } from "../types";
import { TeamAvailabilityHeader } from "./TeamAvailabilityHeader";

interface CalendarViewProps {
  workingSchedule?: WorkingWeekSchedule;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const HOUR_HEIGHT_PX = 52;
const TIMELINE_HOURS = Array.from({ length: 24 }, (_, i) => i);
const CACHE_TTL_MS = 60_000;
const EVENT_TITLE_PRESETS = [
  "Team sync",
  "Focus block",
  "Design review",
  "Client call",
  "1:1 check-in",
] as const;
const EVENT_TAG_OPTIONS = [
  "Work",
  "Meeting",
  "Focus",
  "Personal",
  "Urgent",
  "Deadline",
] as const;
const DURATION_PRESETS = [
  { label: "30m", mins: 30 },
  { label: "1h", mins: 60 },
  { label: "1.5h", mins: 90 },
  { label: "2h", mins: 120 },
] as const;

const SOURCE_TONE: Record<string, string> = {
  native:
    "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  "google-calendar":
    "border-sky-500/30 bg-sky-500/12 text-sky-700 dark:text-sky-300",
  "outlook-calendar":
    "border-blue-500/30 bg-blue-500/12 text-blue-700 dark:text-blue-300",
  "google-meet":
    "border-teal-500/30 bg-teal-500/12 text-teal-700 dark:text-teal-300",
  zoom: "border-indigo-500/30 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300",
  "microsoft-teams":
    "border-violet-500/30 bg-violet-500/12 text-violet-700 dark:text-violet-300",
  asana: "border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300",
  clickup:
    "border-fuchsia-500/30 bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300",
  trello: "border-cyan-500/30 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300",
  linear:
    "border-slate-500/30 bg-slate-500/12 text-slate-700 dark:text-slate-300",
  jira: "border-blue-600/30 bg-blue-600/12 text-blue-700 dark:text-blue-300",
  github:
    "border-zinc-500/30 bg-zinc-500/12 text-zinc-700 dark:text-zinc-300",
  gitlab:
    "border-orange-500/30 bg-orange-500/12 text-orange-700 dark:text-orange-300",
};

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

function toDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getWindowForMode(anchor: Date, mode: CalendarViewMode): { start: Date; end: Date } {
  if (mode === "day") {
    return { start: startOfDay(anchor), end: endOfDay(anchor) };
  }
  if (mode === "week") {
    const sun = addDays(startOfDay(anchor), -anchor.getDay());
    return { start: sun, end: endOfDay(addDays(sun, 6)) };
  }
  if (mode === "agenda") {
    return { start: startOfDay(anchor), end: endOfDay(addDays(anchor, 21)) };
  }
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = addDays(firstOfMonth, -firstOfMonth.getDay());
  const gridEnd = endOfDay(addDays(gridStart, 41));
  return { start: gridStart, end: gridEnd };
}

function formatTimeShort(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function CalendarView({ workingSchedule }: CalendarViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mode, setMode] = useState<CalendarViewMode>("month");
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [kindFilter, setKindFilter] = useState<"all" | CalendarItemKind>("all");

  const [items, setItems] = useState<UnifiedCalendarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [selectedItem, setSelectedItem] = useState<UnifiedCalendarItem | null>(null);
  const [askMenuOpen, setAskMenuOpen] = useState(false);
  const askMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (askMenuRef.current && !askMenuRef.current.contains(e.target as Node)) {
        setAskMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);
  const [createOpen, setCreateOpen] = useState(false);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(true);
  const rightSidebarRef = React.useRef<HTMLElement>(null);
  const { reduceMotion } = useTheme();

  useGSAP(
    () => {
      const el = rightSidebarRef.current;
      if (!el) return;
      if (reduceMotion) {
        gsap.set(el, { x: 0, opacity: rightSidebarOpen ? 1 : 0 });
        return;
      }
      gsap.to(el, {
        x: rightSidebarOpen ? 0 : 28,
        opacity: rightSidebarOpen ? 1 : 0,
        duration: 0.48,
        ease: "expo.out",
        overwrite: "auto",
      });
    },
    { scope: rightSidebarRef, dependencies: [rightSidebarOpen, reduceMotion] }
  );

  // Create wizard state
  const [createStep, setCreateStep] = useState<1 | 2 | 3>(1);
  const [newTitle, setNewTitle] = useState("");
  const [newTags, setNewTags] = useState<string[]>(["Work"]);
  const [newAllDay, setNewAllDay] = useState(false);
  const [newStart, setNewStart] = useState(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    return toLocalDateTimeInput(d);
  });
  const [newEnd, setNewEnd] = useState(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 2);
    return toLocalDateTimeInput(d);
  });
  const [newLocation, setNewLocation] = useState("");
  const [newMeetingUrl, setNewMeetingUrl] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Drag-to-move & drag-to-resize state for Week / Day views
  const [dragState, setDragState] = useState<{
    itemId: string;
    kind: "move" | "resize";
    dayKey: string;
    startMins: number;
    durationMins: number;
  } | null>(null);
  const timelineGridRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);

  const cacheRef = useRef<Map<string, { data: CalendarFeedResponse; fetchedAtMs: number }>>(
    new Map()
  );

  // OAuth callback feedback
  useEffect(() => {
    const connected = searchParams.get("connected");
    const oauthErr = searchParams.get("oauth_error");
    if (connected) {
      cacheRef.current.clear();
      setBanner({
        kind: "success",
        text: `Connected ${connected}. Live calendar & task items are now streaming.`,
      });
      router.replace("/calendar", { scroll: false });
    } else if (oauthErr) {
      setBanner({ kind: "error", text: oauthErr });
      router.replace("/calendar", { scroll: false });
    }
  }, [searchParams, router]);

  const windowBounds = useMemo(() => getWindowForMode(anchorDate, mode), [anchorDate, mode]);

  const calendarAbortRef = useRef<AbortController | null>(null);

  const loadCalendar = useCallback(
    async (forceRefresh = false) => {
      const startIso = windowBounds.start.toISOString();
      const endIso = windowBounds.end.toISOString();
      const cacheKey = `${startIso}:${endIso}`;
      const cached = cacheRef.current.get(cacheKey);

      if (!forceRefresh && cached && Date.now() - cached.fetchedAtMs < CACHE_TTL_MS) {
        setItems(cached.data.items);
        setLoading(false);
        return;
      }

      calendarAbortRef.current?.abort();
      const controller = new AbortController();
      calendarAbortRef.current = controller;

      if (forceRefresh) setRefreshing(true);
      else if (!cached) setLoading(true);

      try {
        const res = await fetch(
          `/api/calendar?start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`,
          { cache: "no-store", signal: controller.signal }
        );
        const data = (await res.json()) as CalendarFeedResponse & { error?: string };
        if (!res.ok) {
          setBanner({ kind: "error", text: data.error || "Unable to load calendar." });
          return;
        }
        if (cacheRef.current.size >= 30 && !cacheRef.current.has(cacheKey)) {
          const oldest = cacheRef.current.keys().next().value;
          if (oldest) cacheRef.current.delete(oldest);
        }
        cacheRef.current.set(cacheKey, { data, fetchedAtMs: Date.now() });
        setItems(data.items ?? []);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setBanner({ kind: "error", text: "Network error while loading calendar." });
      } finally {
        if (calendarAbortRef.current === controller) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [windowBounds]
  );

  useEffect(() => {
    void loadCalendar(false);
    return () => {
      calendarAbortRef.current?.abort();
    };
  }, [loadCalendar]);

  const handleNavigate = (dir: -1 | 0 | 1) => {
    if (dir === 0) {
      setAnchorDate(new Date());
      return;
    }
    if (mode === "day") setAnchorDate((d) => addDays(d, dir));
    else if (mode === "week") setAnchorDate((d) => addDays(d, dir * 7));
    else if (mode === "agenda") setAnchorDate((d) => addDays(d, dir * 14));
    else setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() + dir, 1));
  };

  const openCreateForDate = (d: Date, startHour = 9) => {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), startHour, 0, 0);
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), startHour + 1, 0, 0);
    setCreateStep(1);
    setNewStart(toLocalDateTimeInput(start));
    setNewEnd(toLocalDateTimeInput(end));
    setNewTitle("");
    setNewTags(["Work"]);
    setNewDescription("");
    setNewLocation("");
    setNewMeetingUrl("");
    setNewAllDay(false);
    setCreateError(null);
    setCreateOpen(true);
  };

  const applyDurationPreset = (mins: number) => {
    const startMs = Date.parse(newStart);
    if (Number.isNaN(startMs)) return;
    setNewAllDay(false);
    setNewEnd(toLocalDateTimeInput(new Date(startMs + mins * 60_000)));
  };

  const toggleTag = (tag: string) => {
    setNewTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createStep < 3) {
      if (createStep === 1 && !newTitle.trim()) {
        setCreateError("Please enter an event title.");
        return;
      }
      setCreateError(null);
      setCreateStep((s) => (s === 1 ? 2 : 3));
      return;
    }
    if (!newTitle.trim()) {
      setCreateError("Title is required.");
      setCreateStep(1);
      return;
    }
    setCreating(true);
    setCreateError(null);

    const tagLine = newTags.length > 0 ? `[${newTags.join(", ")}]` : "";
    const fullDescription = [tagLine, newDescription.trim()].filter(Boolean).join("\n");

    try {
      const startIso = new Date(newStart).toISOString();
      const endIso = !newAllDay && newEnd ? new Date(newEnd).toISOString() : null;
      const res = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: fullDescription,
          itemType: "event",
          startAt: startIso,
          endAt: endIso,
          allDay: newAllDay,
          location: newLocation.trim() || null,
          meetingUrl: newMeetingUrl.trim() || null,
        }),
      });
      const data = (await res.json()) as { item?: UnifiedCalendarItem; error?: string };
      if (!res.ok || !data.item) {
        setCreateError(data.error || "Failed to create event.");
        setCreating(false);
        return;
      }
      cacheRef.current.clear();
      setItems((prev) =>
        [...prev, data.item!].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
      );
      setCreateOpen(false);
    } catch {
      setCreateError("Network error while creating event.");
    } finally {
      setCreating(false);
    }
  };

  const persistMovedOrResizedItem = async (
    item: UnifiedCalendarItem,
    nextDayKey: string,
    nextStartMins: number,
    nextDurationMins: number
  ) => {
    const [y, m, d] = nextDayKey.split("-").map(Number);
    const startH = Math.floor(nextStartMins / 60);
    const startM = nextStartMins % 60;
    const nextStart = new Date(y, (m || 1) - 1, d || 1, startH, startM, 0, 0);
    const nextEnd = new Date(nextStart.getTime() + nextDurationMins * 60_000);
    const startIso = nextStart.toISOString();
    const endIso = nextEnd.toISOString();

    setItems((prev) =>
      prev.map((x) =>
        x.id === item.id ? { ...x, startAt: startIso, endAt: endIso } : x
      )
    );
    cacheRef.current.clear();

    await fetch(`/api/calendar/${encodeURIComponent(item.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startAt: startIso, endAt: endIso }),
    }).catch(() => {});
  };

  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dragSuppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      if (dragSuppressTimerRef.current) {
        clearTimeout(dragSuppressTimerRef.current);
      }
    };
  }, []);

  const startItemDrag = (
    e: React.PointerEvent,
    item: UnifiedCalendarItem,
    kind: "move" | "resize",
    initialDayKey: string,
    initialStartMins: number,
    initialDurationMins: number
  ) => {
    if (!item.editable || item.source !== "native") return;
    e.stopPropagation();
    e.preventDefault();

    dragCleanupRef.current?.();

    const originX = e.clientX;
    const originY = e.clientY;
    let moved = false;
    let latestDayKey = initialDayKey;
    let latestStartMins = initialStartMins;
    let latestDurationMins = initialDurationMins;
    let renderedDayKey = initialDayKey;
    let renderedStartMins = initialStartMins;
    let renderedDurationMins = initialDurationMins;

    const dayKeys = weekDays.map((d) => toDayKey(d));
    const initialDayIdx = dayKeys.indexOf(initialDayKey);
    const gridRect = timelineGridRef.current?.getBoundingClientRect();
    const colWidth =
      gridRect && dayKeys.length > 0 ? (gridRect.width - 64) / dayKeys.length : 140;

    setDragState({
      itemId: item.id,
      kind,
      dayKey: initialDayKey,
      startMins: initialStartMins,
      durationMins: initialDurationMins,
    });

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - originX;
      const dy = ev.clientY - originY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        moved = true;
      }
      const deltaMins = Math.round(((dy / HOUR_HEIGHT_PX) * 60) / 15) * 15;

      if (kind === "move") {
        latestStartMins = Math.max(
          0,
          Math.min(24 * 60 - initialDurationMins, initialStartMins + deltaMins)
        );
        if (dayKeys.length > 1 && initialDayIdx >= 0) {
          const colDelta = Math.round(dx / Math.max(60, colWidth));
          const nextIdx = Math.max(0, Math.min(dayKeys.length - 1, initialDayIdx + colDelta));
          latestDayKey = dayKeys[nextIdx] ?? initialDayKey;
        }
      } else {
        latestDurationMins = Math.max(
          30,
          Math.min(24 * 60 - initialStartMins, initialDurationMins + deltaMins)
        );
      }

      if (
        latestDayKey !== renderedDayKey ||
        latestStartMins !== renderedStartMins ||
        latestDurationMins !== renderedDurationMins
      ) {
        renderedDayKey = latestDayKey;
        renderedStartMins = latestStartMins;
        renderedDurationMins = latestDurationMins;
        setDragState({
          itemId: item.id,
          kind,
          dayKey: latestDayKey,
          startMins: latestStartMins,
          durationMins: latestDurationMins,
        });
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    const handleUp = () => {
      cleanup();
      setDragState(null);

      if (moved) {
        suppressNextClickRef.current = true;
        if (dragSuppressTimerRef.current) clearTimeout(dragSuppressTimerRef.current);
        dragSuppressTimerRef.current = setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 120);
        if (
          latestDayKey !== initialDayKey ||
          latestStartMins !== initialStartMins ||
          latestDurationMins !== initialDurationMins
        ) {
          void persistMovedOrResizedItem(
            item,
            latestDayKey,
            latestStartMins,
            latestDurationMins
          );
        }
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  };

  const handleToggleNativeComplete = async (item: UnifiedCalendarItem) => {
    if (!item.editable || item.source !== "native") return;
    const nextStatus = item.completed ? "scheduled" : "completed";
    setItems((prev) =>
      prev.map((x) =>
        x.id === item.id ? { ...x, completed: !item.completed, status: nextStatus } : x
      )
    );
    if (selectedItem?.id === item.id) {
      setSelectedItem({ ...item, completed: !item.completed, status: nextStatus });
    }
    cacheRef.current.clear();

    await fetch(`/api/calendar/${encodeURIComponent(item.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    }).catch(() => {});
  };

  const handleDeleteNative = async (item: UnifiedCalendarItem) => {
    if (!item.editable || item.source !== "native") return;
    setItems((prev) => prev.filter((x) => x.id !== item.id));
    setSelectedItem(null);
    cacheRef.current.clear();
    await fetch(`/api/calendar/${encodeURIComponent(item.id)}`, {
      method: "DELETE",
    }).catch(() => {});
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;
      return true;
    });
  }, [items, kindFilter]);

  const itemsByDayKey = useMemo(() => {
    const map = new Map<string, UnifiedCalendarItem[]>();
    for (const item of filteredItems) {
      const ms = Date.parse(item.startAt);
      if (Number.isNaN(ms)) continue;
      const key = toDayKey(new Date(ms));
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [filteredItems]);

  const rightPanelItems = useMemo(() => {
    const anchorStartMs = startOfDay(anchorDate).getTime();
    return [...filteredItems]
      .filter((item) => {
        const ms = Date.parse(item.startAt);
        return !Number.isNaN(ms) && ms >= anchorStartMs;
      })
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
      .slice(0, 10);
  }, [filteredItems, anchorDate]);

  const headerTitle = useMemo(() => {
    if (mode === "day") {
      return anchorDate.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
    }
    if (mode === "week") {
      const s = windowBounds.start;
      const e = windowBounds.end;
      const sameMonth = s.getMonth() === e.getMonth();
      return sameMonth
        ? `${s.toLocaleDateString(undefined, { month: "long" })} ${s.getDate()} – ${e.getDate()}, ${e.getFullYear()}`
        : `${s.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${e.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }
    if (mode === "agenda") {
      return "Upcoming 21 Days";
    }
    return anchorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }, [anchorDate, mode, windowBounds]);

  const todayKey = toDayKey(new Date());

  const monthDays = useMemo(() => {
    const firstOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const start = addDays(firstOfMonth, -firstOfMonth.getDay());
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [anchorDate]);

  const weekDays = useMemo(() => {
    if (mode === "day") return [startOfDay(anchorDate)];
    const sun = addDays(startOfDay(anchorDate), -anchorDate.getDay());
    return Array.from({ length: 7 }, (_, i) => addDays(sun, i));
  }, [anchorDate, mode]);

  return (
    <div className="h-full flex flex-col px-4 md:px-5 pt-2.5 pb-3 gap-2.5">
      <TeamAvailabilityHeader />
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleNavigate(0)}
            className="h-8 rounded-xl border border-border-subtle bg-surface px-3 text-xs font-medium text-fg-default hover:bg-elevated cursor-pointer"
          >
            Today
          </button>
          <div className="flex items-center rounded-xl border border-border-subtle bg-surface p-0.5">
            <button
              type="button"
              onClick={() => handleNavigate(-1)}
              aria-label="Previous"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigate(1)}
              aria-label="Next"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-fg-default">
            {headerTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Switcher */}
          <div className="flex items-center rounded-xl border border-border-subtle bg-surface p-0.5 text-xs">
            {(["month", "week", "day"] as CalendarViewMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-2.5 py-1 rounded-lg capitalize font-medium cursor-pointer ${
                  mode === m
                    ? "bg-elevated text-fg-default shadow-xs"
                    : "text-fg-muted hover:text-fg-default"
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => router.push("/settings/integrations")}
            aria-label="Integrations settings"
            title="Integrations settings"
          >
            <Settings className="h-3.5 w-3.5" />
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void loadCalendar(true)}
            disabled={refreshing}
            title="Refresh live feeds"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => openCreateForDate(anchorDate)}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setRightSidebarOpen((v) => !v)}
            aria-label={rightSidebarOpen ? "Collapse right sidebar" : "Expand right sidebar"}
            title={rightSidebarOpen ? "Collapse right sidebar" : "Expand right sidebar"}
          >
            {rightSidebarOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
            banner.kind === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.kind === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main 2-Column Architecture: Calendar Grid + Collapsible Right Sidebar */}
      <div
        className={`flex-1 min-h-0 grid grid-cols-1 transition-[grid-template-columns,gap] duration-[420ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          rightSidebarOpen
            ? "gap-3 lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_300px]"
            : "gap-0 lg:grid-cols-[minmax(0,1fr)_0px]"
        }`}
      >
        <div className="h-full min-h-0 min-w-0 flex flex-col">
      {loading ? (
        <div className="flex-1 min-h-0 flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface overflow-hidden">
          <IndeterminateBar />
          <div className="p-4 flex-1 grid grid-cols-7 gap-2">
            {Array.from({ length: 14 }).map((_, i) => (
              <ShimmerSkeleton key={i} className="h-full rounded-lg" />
            ))}
          </div>
        </div>
      ) : mode === "month" ? (
        <div className="h-full flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface">
          <div className="shrink-0 grid grid-cols-7 border-b border-border-subtle bg-elevated/40">
            {WEEKDAY_SHORT.map((d) => (
              <div
                key={d}
                className="px-2.5 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-fg-subtle"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="flex-1 min-h-0 grid grid-cols-7 grid-rows-6">
            {monthDays.map((day, idx) => {
              const key = toDayKey(day);
              const inMonth = day.getMonth() === anchorDate.getMonth();
              const isToday = key === todayKey;
              const dayItems = itemsByDayKey.get(key) ?? [];
              const visible = dayItems.slice(0, 2);
              const extra = dayItems.length - visible.length;

              return (
                <div
                  key={key}
                  onClick={() => openCreateForDate(day)}
                  className={`group relative min-h-0 overflow-hidden p-1.5 flex flex-col gap-0.5 cursor-pointer transition-colors hover:bg-elevated/30 ${
                    idx >= 7 ? "border-t border-border-subtle" : ""
                  } ${idx % 7 !== 0 ? "border-l border-border-subtle" : ""} ${
                    inMonth ? "bg-surface" : "bg-elevated/25 opacity-60"
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAnchorDate(day);
                        setMode("day");
                      }}
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium cursor-pointer ${
                        isToday
                          ? "bg-brand-primary text-white font-semibold"
                          : "text-fg-default hover:bg-elevated"
                      }`}
                    >
                      {day.getDate()}
                    </button>
                  </div>

                  {/* Centered hover button to add an event on this day */}
                  <div
                    className={`pointer-events-none absolute inset-x-0 flex justify-center transition-opacity duration-150 ${
                      visible.length === 0 ? "top-1/2 -translate-y-1/2" : "bottom-1.5"
                    } opacity-0 group-hover:opacity-100 group-focus-within:opacity-100`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCreateForDate(day);
                      }}
                      className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-elevated/95 px-2.5 py-1 text-[11px] font-medium text-fg-default shadow-xs hover:border-border-strong cursor-pointer"
                    >
                      <Plus className="h-3 w-3 text-brand-primary" />
                      <span>Add</span>
                    </button>
                  </div>

                  <div className="space-y-1">
                    {visible.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedItem(item);
                        }}
                        className={`w-full flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-left text-[11px] truncate cursor-pointer ${
                          SOURCE_TONE[item.source] ?? SOURCE_TONE.native
                        } ${item.completed ? "line-through opacity-60" : ""}`}
                      >
                        {item.providerLogoSrc && (
                          <Image
                            src={item.providerLogoSrc}
                            alt=""
                            width={12}
                            height={12}
                            unoptimized
                            className={`h-3 w-3 shrink-0 object-contain ${
                              item.providerDarkInvert ? "dark:invert" : ""
                            }`}
                          />
                        )}
                        {!item.allDay && (
                          <span className="shrink-0 font-mono text-[10px] opacity-80">
                            {formatTimeShort(item.startAt)}
                          </span>
                        )}
                        <span className="truncate font-medium">{item.title}</span>
                      </button>
                    ))}
                    {extra > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAnchorDate(day);
                          setMode("day");
                        }}
                        className="w-full px-1.5 text-left text-[10px] font-medium text-fg-muted hover:text-fg-default cursor-pointer"
                      >
                        +{extra} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : mode === "week" || mode === "day" ? (
        <div className="h-full flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface">
          {/* Day Headers + All-Day / Tasks Strip */}
          <div
            className={`shrink-0 grid border-b border-border-subtle bg-elevated/30 ${
              mode === "day" ? "grid-cols-[64px_1fr]" : "grid-cols-[64px_repeat(7,minmax(0,1fr))]"
            }`}
          >
            <div className="border-r border-border-subtle p-2 text-[10px] font-medium uppercase text-fg-subtle flex items-end justify-center">
              All day
            </div>
            {weekDays.map((day) => {
              const key = toDayKey(day);
              const isToday = key === todayKey;
              const allDayItems = (itemsByDayKey.get(key) ?? []).filter((x) => x.allDay);
              return (
                <div
                  key={key}
                  className="border-r last:border-r-0 border-border-subtle p-2 space-y-1.5 min-w-0"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-fg-subtle">
                      {WEEKDAY_SHORT[day.getDay()]}
                    </span>
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                        isToday ? "bg-brand-primary text-white" : "text-fg-default"
                      }`}
                    >
                      {day.getDate()}
                    </span>
                  </div>
                  {allDayItems.length > 0 && (
                    <div className="space-y-1">
                      {allDayItems.slice(0, 4).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className={`w-full flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-left text-[11px] truncate cursor-pointer ${
                            SOURCE_TONE[item.source] ?? SOURCE_TONE.native
                          } ${item.completed ? "line-through opacity-60" : ""}`}
                        >
                          {item.providerLogoSrc && (
                            <Image
                              src={item.providerLogoSrc}
                              alt=""
                              width={12}
                              height={12}
                              unoptimized
                              className={`h-3 w-3 shrink-0 object-contain ${
                                item.providerDarkInvert ? "dark:invert" : ""
                              }`}
                            />
                          )}
                          <span className="truncate">{item.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Scrollable Hourly Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div
              ref={timelineGridRef}
              className={`grid relative select-none ${
                mode === "day"
                  ? "grid-cols-[64px_1fr]"
                  : "grid-cols-[64px_repeat(7,minmax(0,1fr))]"
              }`}
              style={{ height: `${24 * HOUR_HEIGHT_PX}px` }}
            >
              {/* Time Axis */}
              <div className="border-r border-border-subtle relative">
                {TIMELINE_HOURS.map((h) => (
                  <div
                    key={h}
                    className="pr-2 text-right text-[10px] font-mono text-fg-subtle"
                    style={{ height: `${HOUR_HEIGHT_PX}px` }}
                  >
                    {h > 0 ? formatHourLabel(h) : ""}
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              {weekDays.map((day) => {
                const key = toDayKey(day);
                const dayName = WEEKDAY_SHORT[day.getDay()];
                const sched = workingSchedule?.[dayName];
                const columnItems = filteredItems.filter((item) => {
                  if (item.allDay) return false;
                  if (dragState && dragState.itemId === item.id) {
                    return dragState.dayKey === key;
                  }
                  const ms = Date.parse(item.startAt);
                  return !Number.isNaN(ms) && toDayKey(new Date(ms)) === key;
                });

                return (
                  <div
                    key={key}
                    className="relative border-r last:border-r-0 border-border-subtle min-w-0"
                  >
                    {TIMELINE_HOURS.map((h) => (
                      <div
                        key={h}
                        onClick={() => openCreateForDate(day, h)}
                        title={`Add event at ${formatHourLabel(h) || "12 AM"}`}
                        className={`group/slot relative border-b border-border-subtle/60 hover:bg-elevated/35 cursor-pointer transition-colors ${
                          sched && !sched.enabled ? "bg-elevated/25" : ""
                        }`}
                        style={{ height: `${HOUR_HEIGHT_PX}px` }}
                      >
                        <span className="pointer-events-none absolute right-1.5 top-1 opacity-0 group-hover/slot:opacity-100 text-[10px] font-medium text-fg-subtle flex items-center gap-0.5">
                          <Plus className="h-2.5 w-2.5" />
                        </span>
                      </div>
                    ))}

                    {columnItems.map((item) => {
                      const s = new Date(item.startAt);
                      const isDraggingThis = dragState?.itemId === item.id;
                      const startMins = isDraggingThis
                        ? dragState.startMins
                        : s.getHours() * 60 + s.getMinutes();
                      const endMs = item.endAt
                        ? Date.parse(item.endAt)
                        : s.getTime() + 45 * 60_000;
                      const durationMins = isDraggingThis
                        ? dragState.durationMins
                        : Math.max(30, Math.round((endMs - s.getTime()) / 60_000));
                      const topPx = (startMins / 60) * HOUR_HEIGHT_PX;
                      const heightPx = Math.max(26, (durationMins / 60) * HOUR_HEIGHT_PX);
                      const canDrag = item.editable && item.source === "native";

                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          onPointerDown={(e) =>
                            canDrag
                              ? startItemDrag(e, item, "move", key, startMins, durationMins)
                              : undefined
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            if (suppressNextClickRef.current) return;
                            setSelectedItem(item);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedItem(item);
                            }
                          }}
                          style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                          className={`group/event absolute left-1 right-1 z-10 overflow-hidden rounded-lg border px-2 py-1 text-left shadow-xs ${
                            canDrag ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                          } ${isDraggingThis ? "ring-2 ring-brand-primary/60 z-20 opacity-90" : ""} ${
                            SOURCE_TONE[item.source] ?? SOURCE_TONE.native
                          } ${item.completed ? "line-through opacity-60" : ""}`}
                        >
                          <div className="flex items-center gap-1 text-[11px] font-semibold truncate">
                            {item.providerLogoSrc && (
                              <Image
                                src={item.providerLogoSrc}
                                alt=""
                                width={12}
                                height={12}
                                unoptimized
                                className={`h-3 w-3 shrink-0 object-contain ${
                                  item.providerDarkInvert ? "dark:invert" : ""
                                }`}
                              />
                            )}
                            <span className="truncate">{item.title}</span>
                          </div>
                          <div className="text-[10px] opacity-80 truncate">
                            {isDraggingThis
                              ? `${Math.floor(startMins / 60) % 12 || 12}:${String(
                                  startMins % 60
                                ).padStart(2, "0")} ${startMins >= 720 ? "PM" : "AM"} · ${durationMins}m`
                              : `${formatTimeShort(item.startAt)}${
                                  item.location ? ` · ${item.location}` : ""
                                }`}
                          </div>

                          {/* Bottom drag-to-resize handle */}
                          {canDrag && (
                            <div
                              onPointerDown={(e) =>
                                startItemDrag(
                                  e,
                                  item,
                                  "resize",
                                  key,
                                  startMins,
                                  durationMins
                                )
                              }
                              title="Drag to adjust duration"
                              className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize flex items-center justify-center opacity-0 group-hover/event:opacity-100"
                            >
                              <span className="h-0.5 w-6 rounded-full bg-current opacity-60" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Agenda View */
        <div className="rounded-2xl border border-border-subtle bg-surface divide-y divide-border-subtle">
          {filteredItems.length === 0 ? (
            <div className="px-6 py-16 text-center text-xs text-fg-muted">
              No events, meetings, or tasks in this window.
            </div>
          ) : (
            Array.from(itemsByDayKey.entries())
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([dayKey, dayItems]) => {
                const labelDate = new Date(`${dayKey}T12:00:00`);
                return (
                  <div key={dayKey} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                        {labelDate.toLocaleDateString(undefined, {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                        {dayKey === todayKey ? " · Today" : ""}
                      </h3>
                      <span className="text-[11px] text-fg-subtle">
                        {dayItems.length} {dayItems.length === 1 ? "item" : "items"}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {dayItems.map((item) => (
                        <div
                          key={item.id}
                          onClick={() => setSelectedItem(item)}
                          className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-elevated/35 px-3 py-2.5 hover:bg-elevated/70 cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {item.editable && item.source === "native" ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleNativeComplete(item);
                                }}
                                aria-label="Toggle complete"
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer ${
                                  item.completed
                                    ? "border-emerald-500 bg-emerald-500 text-white"
                                    : "border-border-strong"
                                }`}
                              >
                                {item.completed && <Check className="h-3 w-3" />}
                              </button>
                            ) : item.providerLogoSrc ? (
                              <Image
                                src={item.providerLogoSrc}
                                alt={item.providerName}
                                width={16}
                                height={16}
                                unoptimized
                                className={`h-4 w-4 shrink-0 object-contain ${
                                  item.providerDarkInvert ? "dark:invert" : ""
                                }`}
                              />
                            ) : (
                              <CalendarIcon className="h-4 w-4 shrink-0 text-fg-subtle" />
                            )}

                            <div className="min-w-0">
                              <div
                                className={`truncate text-xs font-medium text-fg-default ${
                                  item.completed ? "line-through opacity-60" : ""
                                }`}
                              >
                                {item.title}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-fg-subtle truncate">
                                <span>
                                  {item.allDay ? "All day" : formatTimeShort(item.startAt)}
                                </span>
                                <span>· {item.providerName}</span>
                                {item.location && <span>· {item.location}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {safeHttpUrl(item.meetingUrl) && (
                              <a
                                href={safeHttpUrl(item.meetingUrl)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-fg-default hover:bg-elevated"
                              >
                                <Video className="h-3 w-3" />
                                Join
                              </a>
                            )}
                            {safeHttpUrl(item.sourceUrl) && (
                              <a
                                href={safeHttpUrl(item.sourceUrl)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="rounded-lg p-1 text-fg-subtle hover:text-fg-default"
                                title="Open in source app"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
          )}
        </div>
      )}
        </div>

        {/* Right Sidebar: Mini Calendar + Filters + Up Next */}
        <aside
          ref={rightSidebarRef}
          aria-label="Calendar Sidebar"
          aria-hidden={!rightSidebarOpen}
          className={`h-full min-h-0 flex flex-col gap-3 overflow-hidden ${
            rightSidebarOpen ? "" : "pointer-events-none max-lg:hidden"
          }`}
        >
          {/* Mini Month Calendar */}
          <div className="shrink-0 rounded-2xl border border-border-subtle bg-surface p-3">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-fg-default">
                {anchorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setAnchorDate(
                      (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
                    )
                  }
                  aria-label="Previous month"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setAnchorDate(
                      (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
                    )
                  }
                  aria-label="Next month"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-y-1 text-center text-[10px] font-medium text-fg-subtle mb-1">
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-y-1 text-center">
              {monthDays.map((day) => {
                const key = toDayKey(day);
                const inMonth = day.getMonth() === anchorDate.getMonth();
                const isSelected = key === toDayKey(anchorDate);
                const isToday = key === todayKey;
                const hasItems = itemsByDayKey.has(key);

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAnchorDate(day)}
                    className={`relative mx-auto flex h-7 w-7 flex-col items-center justify-center rounded-full text-[11px] font-medium transition cursor-pointer ${
                      isSelected
                        ? "bg-brand-primary text-white font-semibold"
                        : isToday
                          ? "ring-1 ring-brand-primary/60 text-fg-default hover:bg-elevated"
                          : inMonth
                            ? "text-fg-default hover:bg-elevated"
                            : "text-fg-subtle/50 hover:bg-elevated/50"
                    }`}
                  >
                    <span>{day.getDate()}</span>
                    {hasItems && !isSelected && (
                      <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-brand-primary" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Panel Filters & Up Next */}
          <div className="flex-1 min-h-0 flex flex-col gap-2">
            <div className="shrink-0 flex flex-wrap items-center gap-1 rounded-xl border border-border-subtle bg-surface p-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "task", label: "Tasks" },
                  { id: "meeting", label: "Meetings" },
                  { id: "event", label: "Events" },
                  { id: "issue", label: "Issues" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setKindFilter(t.id)}
                  className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                    kindFilter === t.id
                      ? "bg-elevated text-fg-default shadow-xs"
                      : "text-fg-muted hover:text-fg-default"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between px-0.5">
              <span className="text-xs font-semibold text-fg-muted">
                {kindFilter === "all"
                  ? "Up next"
                  : kindFilter === "task"
                    ? "Tasks"
                    : kindFilter === "meeting"
                      ? "Meetings"
                      : kindFilter === "event"
                        ? "Events"
                        : "Issues"}
              </span>
              {rightPanelItems.length > 0 && (
                <span className="font-mono text-[11px] text-fg-subtle">
                  {rightPanelItems.length}
                </span>
              )}
            </div>

            {rightPanelItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border-subtle px-4 py-6 text-center text-xs text-fg-subtle">
                No upcoming items
              </div>
            ) : (
              <TabTransition
                transitionKey={kindFilter}
                className="kogsync-smooth-scroll flex-1 min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden space-y-2"
              >
                {rightPanelItems.map((item, idx) => {
                  const accentBar =
                    item.kind === "meeting"
                      ? "bg-emerald-500"
                      : item.kind === "task"
                        ? "bg-amber-500"
                        : item.kind === "issue"
                          ? "bg-rose-500"
                          : "bg-sky-500";
                  const itemDate = new Date(item.startAt);
                  const dateLabel = Number.isNaN(itemDate.getTime())
                    ? ""
                    : toDayKey(itemDate) === todayKey
                      ? "Today"
                      : itemDate.toLocaleDateString(undefined, {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        });

                  return (
                    <ScrollReveal key={item.id} variant="left" repeat delayMs={Math.min(idx * 25, 150)}>
                    <button
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className="group flex w-full items-stretch gap-2.5 rounded-xl border border-border-subtle bg-surface p-3 text-left transition hover:border-border-strong cursor-pointer"
                    >
                      <span className={`w-1 shrink-0 rounded-full ${accentBar}`} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div
                          className={`truncate text-xs font-semibold text-fg-default group-hover:text-brand-primary transition ${
                            item.completed ? "line-through opacity-60" : ""
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="truncate text-[11px] text-fg-muted">
                          {dateLabel}
                          {!item.allDay && item.startAt ? ` · ${formatTimeShort(item.startAt)}` : " · All day"}
                        </div>
                        <div className="truncate text-[11px] text-fg-subtle">
                          {item.providerName}
                        </div>
                      </div>
                    </button>
                    </ScrollReveal>
                  );
                })}
              </TabTransition>
            )}
          </div>
        </aside>
      </div>

      {/* Item Detail Modal */}
      {selectedItem && (
        <div
          className="kogsync-scrim-enter fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {selectedItem.providerLogoSrc && (
                  <Image
                    src={selectedItem.providerLogoSrc}
                    alt={selectedItem.providerName}
                    width={20}
                    height={20}
                    unoptimized
                    className={`h-5 w-5 shrink-0 object-contain ${
                      selectedItem.providerDarkInvert ? "dark:invert" : ""
                    }`}
                  />
                )}
                <div className="min-w-0">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-fg-subtle">
                    {selectedItem.providerName} · {selectedItem.kind}
                  </span>
                  <h3 className="text-base font-semibold text-fg-default break-words">
                    {selectedItem.title}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="rounded-lg p-1 text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-fg-muted">
              <div className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                <span>
                  {selectedItem.allDay
                    ? new Date(selectedItem.startAt).toLocaleDateString(undefined, {
                        weekday: "long",
                        month: "short",
                        day: "numeric",
                      }) + " (All day)"
                    : `${new Date(selectedItem.startAt).toLocaleString()}${
                        selectedItem.endAt
                          ? ` → ${formatTimeShort(selectedItem.endAt)}`
                          : ""
                      }`}
                </span>
              </div>

              {selectedItem.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                  <span>{selectedItem.location}</span>
                </div>
              )}

              {selectedItem.organizer && (
                <div className="text-[11px] text-fg-subtle">
                  Organizer / Assignee: {selectedItem.organizer}
                </div>
              )}
            </div>

            {selectedItem.description && (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-border-subtle bg-elevated/40 p-3 text-xs leading-relaxed text-fg-muted whitespace-pre-wrap">
                {selectedItem.description}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-subtle">
              <div className="flex items-center gap-2">
                {selectedItem.editable && selectedItem.source === "native" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleToggleNativeComplete(selectedItem)}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>
                        {selectedItem.completed ? "Mark Scheduled" : "Mark Complete"}
                      </span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleDeleteNative(selectedItem)}
                      className="text-rose-500 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </Button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div ref={askMenuRef} className="relative">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-expanded={askMenuOpen}
                    onClick={() => setAskMenuOpen((o) => !o)}
                  >
                    <Orbit className="h-3.5 w-3.5 text-brand-primary" />
                    <span>Ask AI</span>
                    <ChevronDown className="h-3 w-3 text-fg-subtle" />
                  </Button>

                  {askMenuOpen && (
                    <div className="glass-popover absolute bottom-10 right-0 z-30 w-60 rounded-xl border p-1.5 shadow-2xl space-y-0.5">
                      {(
                        [
                          { id: "brief", label: "Prepare meeting brief & agenda" },
                          { id: "actions", label: "Extract action items & next steps" },
                          { id: "followup", label: "Draft follow-up / email" },
                          { id: "open", label: "Open in KogAI" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const timeDesc = selectedItem.allDay
                              ? `${new Date(selectedItem.startAt).toLocaleDateString()} (All day)`
                              : `${new Date(selectedItem.startAt).toLocaleString()}${
                                  selectedItem.endAt
                                    ? ` to ${new Date(selectedItem.endAt).toLocaleTimeString()}`
                                    : ""
                                }`;

                            const contextLines = [
                              `Event: ${selectedItem.title}`,
                              `Provider: ${selectedItem.providerName} (${selectedItem.kind})`,
                              `Time: ${timeDesc}`,
                              selectedItem.organizer ? `Organizer / Assignee: ${selectedItem.organizer}` : null,
                              selectedItem.location ? `Location: ${selectedItem.location}` : null,
                              selectedItem.meetingUrl ? `Meeting Link: ${selectedItem.meetingUrl}` : null,
                              selectedItem.description
                                ? `\nDetails / Agenda:\n${selectedItem.description.slice(0, 4000)}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join("\n");

                            const actionPrompt =
                              opt.id === "brief"
                                ? "Prepare a concise meeting brief and agenda for this event."
                                : opt.id === "actions"
                                  ? "Extract all key action items, deliverables, and next steps for this event."
                                  : opt.id === "followup"
                                    ? "Draft a professional follow-up email to the attendees/organizer regarding this event."
                                    : "";

                            const payload = {
                              kind: "calendar",
                              id: `calendar-${selectedItem.source}-${selectedItem.id}`,
                              label: selectedItem.title,
                              detail: `${selectedItem.providerName} · ${selectedItem.kind}`,
                              content: contextLines,
                              prompt: actionPrompt,
                              strictContext: true,
                              createdAt: Date.now(),
                            };

                            try {
                              window.sessionStorage.setItem(
                                "kogsync_ask_context_handoff",
                                JSON.stringify(payload)
                              );
                            } catch {
                              // ignore storage errors
                            }
                            setAskMenuOpen(false);
                            router.push("/ask");
                          }}
                          className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-fg-default hover:bg-elevated cursor-pointer"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {safeHttpUrl(selectedItem.meetingUrl) && (
                  <a
                    href={safeHttpUrl(selectedItem.meetingUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-primary px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Join Meeting
                  </a>
                )}
                {safeHttpUrl(selectedItem.sourceUrl) && (
                  <a
                    href={safeHttpUrl(selectedItem.sourceUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-fg-default hover:bg-elevated/80"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in {selectedItem.providerName}
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step-by-Step Event Creation Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-2xl grid grid-cols-1 md:grid-cols-[270px_1fr]"
          >
            {/* Left Live Preview Panel */}
            <div className="relative hidden md:flex flex-col justify-center gap-3 border-r border-border-subtle bg-canvas/70 dark:bg-[#0b0c10] p-6 overflow-hidden">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-brand-primary/15 blur-2xl"
              />

              <div className="relative rounded-2xl border border-border-subtle bg-surface/95 p-4 shadow-sm flex items-center gap-3.5">
                {(() => {
                  const previewDate = new Date(newStart);
                  const valid = !Number.isNaN(previewDate.getTime());
                  const monthShort = valid
                    ? previewDate.toLocaleDateString(undefined, { month: "short" }).toUpperCase()
                    : "DAY";
                  const dayNum = valid ? previewDate.getDate() : "--";
                  const fullDate = valid
                    ? previewDate.toLocaleDateString(undefined, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })
                    : "";
                  const startStr = valid ? formatTimeShort(previewDate.toISOString()) : "";
                  const endDate = new Date(newEnd);
                  const endStr =
                    !newAllDay && !Number.isNaN(endDate.getTime())
                      ? formatTimeShort(endDate.toISOString())
                      : "";

                  return (
                    <>
                      <div className="flex h-13 w-12 shrink-0 flex-col overflow-hidden rounded-xl border border-border-subtle bg-elevated text-center">
                        <span className="bg-brand-primary py-0.5 text-[9px] font-bold tracking-wider text-white">
                          {monthShort}
                        </span>
                        <span className="flex flex-1 items-center justify-center text-base font-bold text-fg-default tabular-nums">
                          {dayNum}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
                          Event
                        </div>
                        <div className="truncate text-sm font-semibold text-fg-default">
                          {newTitle.trim() || "Untitled event"}
                        </div>
                        <div className="truncate text-[11px] text-fg-muted">
                          {fullDate}
                          {newAllDay
                            ? " · All day"
                            : startStr
                              ? ` · ${startStr}${endStr ? ` – ${endStr}` : ""}`
                              : ""}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="relative rounded-2xl border border-border-subtle bg-surface/95 p-3.5 space-y-2">
                <div className="text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
                  Tags &amp; Details
                </div>
                {newTags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {newTags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-brand-primary/30 bg-brand-primary/10 px-2 py-0.5 text-[11px] font-medium text-brand-primary"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-fg-subtle">No tags selected</div>
                )}
                {(newLocation.trim() || newMeetingUrl.trim()) && (
                  <div className="pt-1 border-t border-border-subtle/60 text-[11px] text-fg-muted truncate">
                    {newLocation.trim() || newMeetingUrl.trim()}
                  </div>
                )}
              </div>
            </div>

            {/* Right Step Wizard Panel */}
            <div className="flex flex-col justify-between p-6 min-h-[400px]">
              <div className="space-y-5">
                {/* Step Progress Header */}
                <div className="flex items-center justify-between gap-4">
                  <div className="flex flex-1 items-center gap-1.5">
                    {[1, 2, 3].map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => {
                          if (step === 1 || newTitle.trim()) {
                            setCreateError(null);
                            setCreateStep(step as 1 | 2 | 3);
                          }
                        }}
                        aria-label={`Step ${step}`}
                        className={`h-1 flex-1 rounded-full transition cursor-pointer ${
                          createStep >= step ? "bg-brand-primary" : "bg-border-subtle"
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-fg-subtle tabular-nums">
                      {createStep}/3
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreateOpen(false)}
                      className="rounded-lg p-1 text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {createError && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                    {createError}
                  </div>
                )}

                {createStep === 1 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold tracking-tight text-fg-default">
                        Schedule an event
                      </h3>
                      <p className="text-xs text-fg-muted mt-0.5">
                        Name your event and add tags.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-fg-muted">
                        Title
                      </label>
                      <input
                        type="text"
                        autoFocus
                        maxLength={300}
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="e.g. Sprint planning or Design review"
                        className="w-full rounded-xl border border-border-subtle bg-elevated/50 px-3.5 py-2.5 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {EVENT_TITLE_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setNewTitle(preset)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] transition cursor-pointer ${
                              newTitle === preset
                                ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary font-medium"
                                : "border-border-subtle bg-elevated/40 text-fg-muted hover:text-fg-default hover:border-border-strong"
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-fg-muted">
                        Tags
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {EVENT_TAG_OPTIONS.map((tag) => {
                          const active = newTags.includes(tag);
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleTag(tag)}
                              className={`rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer ${
                                active
                                  ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                                  : "border-border-subtle bg-elevated/40 text-fg-muted hover:text-fg-default hover:border-border-strong"
                              }`}
                            >
                              {tag}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {createStep === 2 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold tracking-tight text-fg-default">
                        When is it?
                      </h3>
                      <p className="text-xs text-fg-muted mt-0.5">
                        Choose the date, start time, and duration.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setNewAllDay((v) => !v)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer ${
                          newAllDay
                            ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                            : "border-border-subtle bg-elevated/40 text-fg-muted hover:text-fg-default"
                        }`}
                      >
                        {newAllDay ? "All day ✓" : "All day"}
                      </button>

                      {!newAllDay && (
                        <div className="flex items-center gap-1.5">
                          {DURATION_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => applyDurationPreset(preset.mins)}
                              className="rounded-full border border-border-subtle bg-elevated/40 px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:text-fg-default hover:border-border-strong cursor-pointer"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-fg-muted mb-1.5">
                          Start
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={newStart}
                          onChange={(e) => setNewStart(e.target.value)}
                          className="w-full rounded-xl border border-border-subtle bg-elevated/50 px-3 py-2 text-xs text-fg-default focus:border-brand-primary focus:outline-none"
                        />
                      </div>
                      {!newAllDay && (
                        <div>
                          <label className="block text-xs font-medium text-fg-muted mb-1.5">
                            End
                          </label>
                          <input
                            type="datetime-local"
                            value={newEnd}
                            onChange={(e) => setNewEnd(e.target.value)}
                            className="w-full rounded-xl border border-border-subtle bg-elevated/50 px-3 py-2 text-xs text-fg-default focus:border-brand-primary focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {createStep === 3 && (
                  <div className="space-y-3.5">
                    <div>
                      <h3 className="text-lg font-semibold tracking-tight text-fg-default">
                        Where &amp; notes
                      </h3>
                      <p className="text-xs text-fg-muted mt-0.5">
                        Optional location, meeting link, or agenda.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <input
                        type="text"
                        maxLength={300}
                        value={newLocation}
                        onChange={(e) => setNewLocation(e.target.value)}
                        placeholder="Location (optional)"
                        className="w-full rounded-xl border border-border-subtle bg-elevated/50 px-3.5 py-2 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                      />
                      <input
                        type="url"
                        maxLength={1024}
                        value={newMeetingUrl}
                        onChange={(e) => setNewMeetingUrl(e.target.value)}
                        placeholder="Meeting link (optional)"
                        className="w-full rounded-xl border border-border-subtle bg-elevated/50 px-3.5 py-2 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                      />
                      <textarea
                        rows={3}
                        maxLength={4000}
                        value={newDescription}
                        onChange={(e) => setNewDescription(e.target.value)}
                        placeholder="Notes or agenda (optional)"
                        className="w-full rounded-xl border border-border-subtle bg-elevated/50 px-3.5 py-2 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Wizard Footer Actions */}
              <div className="flex items-center justify-between gap-2 pt-4 border-t border-border-subtle/60">
                {createStep > 1 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setCreateError(null);
                      setCreateStep((s) => (s === 3 ? 2 : 1));
                    }}
                  >
                    Back
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setCreateOpen(false)}
                  >
                    Cancel
                  </Button>
                )}

                <Button type="submit" size="sm" disabled={creating} className="min-w-[110px]">
                  {creating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : createStep < 3 ? (
                    "Continue"
                  ) : (
                    "Create Event"
                  )}
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
