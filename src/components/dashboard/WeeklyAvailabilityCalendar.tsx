"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Calendar, ChevronDown, X } from "lucide-react";
import type { WorkingTimeInterval, WorkingWeekSchedule } from "./types";

export const CALENDAR_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export type CalendarDayKey = (typeof CALENDAR_DAYS)[number];

const DAY_LABELS: Record<CalendarDayKey, string> = {
  Sun: "Sunday",
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
};

const TOTAL_MINUTES = 24 * 60;
const STEP_MINUTES = 30;
const TRACK_HEIGHT_PX = 384; // 16px per hour, 8px per 30m slot
const AXIS_HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  const mins = (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  return Math.max(0, Math.min(TOTAL_MINUTES, mins));
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(TOTAL_MINUTES, Math.round(totalMinutes)));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export function formatDuration(minutes: number): string {
  if (minutes <= 0) return "0h";
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
}

export function getDayIntervals(
  schedule: WorkingWeekSchedule,
  day: CalendarDayKey
): WorkingTimeInterval[] {
  const entry = schedule[day];
  if (!entry || !entry.enabled) return [];
  if (Array.isArray(entry.intervals) && entry.intervals.length > 0) {
    return entry.intervals;
  }
  if (entry.start && entry.end) {
    return [{ start: entry.start, end: entry.end }];
  }
  return [];
}

function mergeIntervals(intervals: WorkingTimeInterval[]): WorkingTimeInterval[] {
  const parsed = intervals
    .map((iv) => ({
      s: parseTimeToMinutes(iv.start),
      e: parseTimeToMinutes(iv.end),
    }))
    .filter((iv) => iv.e > iv.s)
    .sort((a, b) => a.s - b.s);

  const merged: { s: number; e: number }[] = [];
  for (const cur of parsed) {
    const last = merged[merged.length - 1];
    if (last && cur.s <= last.e) {
      last.e = Math.max(last.e, cur.e);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged.map((iv) => ({
    start: minutesToTime(iv.s),
    end: minutesToTime(iv.e),
  }));
}

function snapMinutes(mins: number): number {
  return Math.max(
    0,
    Math.min(TOTAL_MINUTES, Math.round(mins / STEP_MINUTES) * STEP_MINUTES)
  );
}

type DragState =
  | {
      mode: "create";
      day: CalendarDayKey;
      anchorMins: number;
      currentMins: number;
    }
  | {
      mode: "resize-top" | "resize-bottom";
      day: CalendarDayKey;
      index: number;
      startMins: number;
      endMins: number;
    }
  | {
      mode: "move";
      day: CalendarDayKey;
      index: number;
      offsetMins: number;
      durationMins: number;
      startMins: number;
      endMins: number;
    };

interface WeeklyAvailabilityCalendarProps {
  schedule: WorkingWeekSchedule;
  onChangeSchedule: (next: WorkingWeekSchedule, notice: string) => void;
}

export function WeeklyAvailabilityCalendar({
  schedule,
  onChangeSchedule,
}: WeeklyAvailabilityCalendarProps) {
  const [expanded, setExpanded] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const trackRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const clientYToMinutes = useCallback((day: CalendarDayKey, clientY: number): number => {
    const el = trackRefs.current[day];
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return snapMinutes(ratio * TOTAL_MINUTES);
  }, []);

  const commitDayIntervals = useCallback(
    (day: CalendarDayKey, rawIntervals: WorkingTimeInterval[], notice: string) => {
      const merged = mergeIntervals(rawIntervals);
      const next: WorkingWeekSchedule = {
        ...schedule,
        [day]:
          merged.length > 0
            ? {
                enabled: true,
                start: merged[0].start,
                end: merged[merged.length - 1].end,
                intervals: merged,
              }
            : {
                enabled: false,
                start: "09:00",
                end: "17:00",
                intervals: [],
              },
      };
      onChangeSchedule(next, notice);
    },
    [schedule, onChangeSchedule]
  );

  useEffect(() => {
    if (!drag) return;

    function handlePointerMove(e: PointerEvent) {
      setDrag((prev) => {
        if (!prev) return null;
        const mins = clientYToMinutes(prev.day, e.clientY);

        if (prev.mode === "create") {
          return { ...prev, currentMins: mins };
        }
        if (prev.mode === "resize-top") {
          const clamped = Math.min(mins, prev.endMins - STEP_MINUTES);
          return { ...prev, startMins: Math.max(0, clamped) };
        }
        if (prev.mode === "resize-bottom") {
          const clamped = Math.max(mins, prev.startMins + STEP_MINUTES);
          return { ...prev, endMins: Math.min(TOTAL_MINUTES, clamped) };
        }
        if (prev.mode === "move") {
          const rawStart = snapMinutes(mins - prev.offsetMins);
          const clampedStart = Math.max(
            0,
            Math.min(TOTAL_MINUTES - prev.durationMins, rawStart)
          );
          return {
            ...prev,
            startMins: clampedStart,
            endMins: clampedStart + prev.durationMins,
          };
        }
        return prev;
      });
    }

    function handlePointerUp() {
      setDrag((current) => {
        if (!current) return null;
        const existing = getDayIntervals(schedule, current.day);

        if (current.mode === "create") {
          const s = Math.min(current.anchorMins, current.currentMins);
          let e = Math.max(current.anchorMins, current.currentMins);
          if (e - s < STEP_MINUTES) {
            e = Math.min(TOTAL_MINUTES, s + 60); // single click creates a 1h block
          }
          if (e > s) {
            commitDayIntervals(
              current.day,
              [...existing, { start: minutesToTime(s), end: minutesToTime(e) }],
              `${DAY_LABELS[current.day]} hours updated.`
            );
          }
        } else {
          const updated = existing.map((iv, idx) =>
            idx === current.index
              ? {
                  start: minutesToTime(current.startMins),
                  end: minutesToTime(current.endMins),
                }
              : iv
          );
          commitDayIntervals(
            current.day,
            updated,
            `${DAY_LABELS[current.day]} hours updated.`
          );
        }
        return null;
      });
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [drag, clientYToMinutes, schedule, commitDayIntervals]);

  const activeDaysCount = CALENDAR_DAYS.filter(
    (day) => getDayIntervals(schedule, day).length > 0
  ).length;

  return (
    <div className="px-5 py-4 space-y-3.5">
      {/* Header (Click to collapse / expand) */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 text-left cursor-pointer group"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-fg-default">
              24h Working Calendar
            </div>
            <div className="text-xs text-fg-subtle truncate">
              {expanded
                ? "Drag on any day to add intervals, drag blocks to move, or drag edges to resize."
                : `${activeDaysCount} ${activeDaysCount === 1 ? "day" : "days"} configured · Click to edit schedule`}
            </div>
          </div>
        </div>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-elevated/60 text-fg-muted group-hover:border-border-strong group-hover:text-fg-default">
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </span>
      </button>

      {/* 24-Hour Weekly Grid */}
      {expanded && (
      <div className="rounded-xl border border-white/[0.08] bg-white/[0.015] overflow-x-auto">
        <div className="min-w-[640px]">
          {/* Day Headers */}
          <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] border-b border-white/[0.06]">
            <div className="px-2 py-2 text-[10px] font-mono text-fg-subtle text-right">
              24h
            </div>
            {CALENDAR_DAYS.map((day) => {
              const ivs = getDayIntervals(schedule, day);
              const dayMins = ivs.reduce(
                (sum, iv) =>
                  sum + Math.max(0, parseTimeToMinutes(iv.end) - parseTimeToMinutes(iv.start)),
                0
              );
              const isWorking = dayMins > 0;
              return (
                <div
                  key={day}
                  className="flex items-center justify-between gap-1 border-l border-white/[0.06] px-2 py-2"
                >
                  <span className="text-xs font-semibold text-fg-default">{day}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (isWorking) {
                        commitDayIntervals(day, [], `${DAY_LABELS[day]} marked as day off.`);
                      } else {
                        commitDayIntervals(
                          day,
                          [{ start: "09:00", end: "17:00" }],
                          `${DAY_LABELS[day]} set to 09:00–17:00.`
                        );
                      }
                    }}
                    title={isWorking ? "Click to mark day off" : "Click to set 09:00–17:00"}
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums cursor-pointer ${
                      isWorking
                        ? "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
                        : "bg-white/[0.04] text-fg-subtle hover:text-fg-default"
                    }`}
                  >
                    {isWorking ? formatDuration(dayMins) : "Off"}
                  </button>
                </div>
              );
            })}
          </div>

          {/* 24-Hour Body */}
          <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] select-none">
            {/* Left Time Axis */}
            <div
              className="relative text-right pr-1.5 font-mono text-[10px] text-fg-subtle"
              style={{ height: `${TRACK_HEIGHT_PX}px` }}
            >
              {AXIS_HOURS.map((hr) => {
                const topPct = (hr / 24) * 100;
                return (
                  <span
                    key={hr}
                    className={`absolute right-1.5 leading-none ${
                      hr === 0
                        ? "top-1"
                        : hr === 24
                          ? "bottom-1"
                          : "-translate-y-1/2"
                    }`}
                    style={hr === 0 || hr === 24 ? undefined : { top: `${topPct}%` }}
                  >
                    {String(hr).padStart(2, "0")}:00
                  </span>
                );
              })}
            </div>

            {/* 7 Day Columns */}
            {CALENDAR_DAYS.map((day) => {
              const intervals = getDayIntervals(schedule, day);

              return (
                <div
                  key={day}
                  ref={(el) => {
                    trackRefs.current[day] = el;
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    const mins = clientYToMinutes(day, e.clientY);
                    setDrag({
                      mode: "create",
                      day,
                      anchorMins: mins,
                      currentMins: mins,
                    });
                  }}
                  className="relative border-l border-white/[0.06] cursor-crosshair touch-none"
                  style={{ height: `${TRACK_HEIGHT_PX}px` }}
                >
                  {/* 3-hour subtle horizontal grid lines */}
                  {AXIS_HOURS.slice(1, -1).map((hr) => (
                    <div
                      key={hr}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 border-t border-white/[0.04]"
                      style={{ top: `${(hr / 24) * 100}%` }}
                    />
                  ))}

                  {/* Existing Interval Blocks */}
                  {intervals.map((iv, idx) => {
                    const isDraggedBlock =
                      drag &&
                      drag.day === day &&
                      drag.mode !== "create" &&
                      drag.index === idx;
                    const startMins = isDraggedBlock
                      ? drag.startMins
                      : parseTimeToMinutes(iv.start);
                    const endMins = isDraggedBlock
                      ? drag.endMins
                      : parseTimeToMinutes(iv.end);
                    const topPct = (startMins / TOTAL_MINUTES) * 100;
                    const heightPct = ((endMins - startMins) / TOTAL_MINUTES) * 100;
                    const durationMins = endMins - startMins;

                    return (
                      <div
                        key={`${iv.start}-${iv.end}-${idx}`}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          e.preventDefault();
                          const pointerMins = clientYToMinutes(day, e.clientY);
                          setDrag({
                            mode: "move",
                            day,
                            index: idx,
                            offsetMins: pointerMins - startMins,
                            durationMins,
                            startMins,
                            endMins,
                          });
                        }}
                        className="group/block absolute inset-x-1 rounded-md border border-emerald-400/50 bg-emerald-500/20 hover:bg-emerald-500/28 cursor-grab active:cursor-grabbing overflow-hidden"
                        style={{
                          top: `${topPct}%`,
                          height: `${Math.max(2, heightPct)}%`,
                        }}
                      >
                        {/* Top resize handle */}
                        <div
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            setDrag({
                              mode: "resize-top",
                              day,
                              index: idx,
                              startMins,
                              endMins,
                            });
                          }}
                          className="absolute inset-x-0 top-0 h-1.5 cursor-ns-resize"
                        />

                        {/* Label + Delete */}
                        <div className="flex items-start justify-between gap-0.5 px-1.5 py-0.5 text-[10px] leading-tight">
                          <span className="font-mono tabular-nums text-emerald-200 truncate">
                            {minutesToTime(startMins)}–{minutesToTime(endMins)}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${DAY_LABELS[day]} ${iv.start} to ${iv.end}`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              const remaining = intervals.filter((_, i) => i !== idx);
                              commitDayIntervals(
                                day,
                                remaining,
                                `${DAY_LABELS[day]} interval removed.`
                              );
                            }}
                            className="opacity-0 group-hover/block:opacity-100 rounded p-0.5 text-emerald-200 hover:bg-black/30 hover:text-white cursor-pointer shrink-0"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>

                        {durationMins >= 120 && (
                          <div className="px-1.5 text-[9px] font-mono text-emerald-300/80">
                            {formatDuration(durationMins)}
                          </div>
                        )}

                        {/* Bottom resize handle */}
                        <div
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            setDrag({
                              mode: "resize-bottom",
                              day,
                              index: idx,
                              startMins,
                              endMins,
                            });
                          }}
                          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                        />
                      </div>
                    );
                  })}

                  {/* Live Drag-to-Create Preview */}
                  {drag?.mode === "create" && drag.day === day && (() => {
                    const s = Math.min(drag.anchorMins, drag.currentMins);
                    const e = Math.max(
                      drag.anchorMins,
                      drag.currentMins,
                      s + STEP_MINUTES
                    );
                    const topPct = (s / TOTAL_MINUTES) * 100;
                    const heightPct = ((e - s) / TOTAL_MINUTES) * 100;
                    return (
                      <div
                        className="pointer-events-none absolute inset-x-1 rounded-md border border-dashed border-emerald-300 bg-emerald-400/25 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-emerald-100"
                        style={{
                          top: `${topPct}%`,
                          height: `${Math.max(2, heightPct)}%`,
                        }}
                      >
                        {minutesToTime(s)}–{minutesToTime(e)} ({formatDuration(e - s)})
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
