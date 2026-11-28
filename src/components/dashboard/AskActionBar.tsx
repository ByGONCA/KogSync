"use client";

import React, { useState } from "react";
import {
  BookOpen,
  CalendarPlus,
  Check,
  ListTodo,
  Loader2,
  Mail,
  X,
} from "lucide-react";
import type { DashboardViewId } from "./types";

interface AskActionBarProps {
  content: string;
  userPrompt?: string;
  onSelectView: (view: DashboardViewId) => void;
}

function deriveTitle(userPrompt: string | undefined, content: string): string {
  const firstHeading = content
    .split("\n")
    .map((l) => l.replace(/^#+\s*/, "").trim())
    .find((l) => l.length > 3);
  const base =
    (userPrompt && userPrompt.trim().length > 3 ? userPrompt.trim() : firstHeading) ||
    "KogAI Note";
  return base.slice(0, 120);
}

function defaultLocalDatetime(offsetHours: number): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + offsetHours);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export const AskActionBar = React.memo(function AskActionBar({
  content,
  userPrompt,
  onSelectView,
}: AskActionBarProps) {
  const [savingNote, setSavingNote] = useState(false);
  const [savedNote, setSavedNote] = useState(false);

  const [mode, setMode] = useState<"none" | "event" | "task">("none");
  const [actionTitle, setActionTitle] = useState(() => deriveTitle(userPrompt, content));
  const [actionStart, setActionStart] = useState(() => defaultLocalDatetime(1));
  const [durationMins, setDurationMins] = useState(60);
  const [submittingCal, setSubmittingCal] = useState(false);
  const [calDone, setCalDone] = useState<"event" | "task" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleSaveToKnowledge = async () => {
    if (savingNote || savedNote) return;
    setSavingNote(true);
    setActionError(null);
    try {
      const title = deriveTitle(userPrompt, content);
      const excerpt = content.replace(/\s+/g, " ").trim().slice(0, 200);
      const res = await fetch("/api/knowledge/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          excerpt,
          content,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Failed to save knowledge page");
      }
      setSavedNote(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to save page");
    } finally {
      setSavingNote(false);
    }
  };

  const handleCreateCalendarItem = async (kind: "event" | "task") => {
    if (submittingCal || !actionTitle.trim()) return;
    setSubmittingCal(true);
    setActionError(null);
    try {
      const startDate = new Date(actionStart);
      if (Number.isNaN(startDate.getTime())) {
        throw new Error("Choose a valid date and time.");
      }
      const endDate =
        kind === "event"
          ? new Date(startDate.getTime() + durationMins * 60_000)
          : null;

      const res = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: actionTitle.trim().slice(0, 280),
          description: content.slice(0, 4000),
          itemType: kind,
          startAt: startDate.toISOString(),
          endAt: endDate ? endDate.toISOString() : null,
          allDay: kind === "task",
          visibility: "workspace",
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Failed to create calendar item");
      }
      setCalDone(kind);
      setMode("none");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to schedule item");
    } finally {
      setSubmittingCal(false);
    }
  };

  const handleDraftEmail = () => {
    try {
      window.sessionStorage.setItem(
        "kogsync_email_compose_draft",
        JSON.stringify({
          subject: deriveTitle(userPrompt, content),
          bodyText: content,
          createdAt: Date.now(),
        })
      );
    } catch {
      // ignore storage errors
    }
    onSelectView("emails");
  };

  return (
    <div className="mt-3 pt-2.5 border-t border-border-subtle space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wider text-fg-subtle mr-1">
          Actions:
        </span>

        {savedNote ? (
          <button
            type="button"
            onClick={() => onSelectView("notes")}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 cursor-pointer"
          >
            <Check className="h-3 w-3" />
            <span>Saved to Knowledge</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={savingNote}
            onClick={() => void handleSaveToKnowledge()}
            className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-white/[0.025] px-2 py-1 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default cursor-pointer disabled:opacity-50"
          >
            {savingNote ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <BookOpen className="h-3 w-3" />
            )}
            <span>Save to Knowledge</span>
          </button>
        )}

        {calDone === "event" ? (
          <button
            type="button"
            onClick={() => onSelectView("calendar")}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 cursor-pointer"
          >
            <Check className="h-3 w-3" />
            <span>Scheduled</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setActionError(null);
              setMode((m) => (m === "event" ? "none" : "event"));
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer ${
              mode === "event"
                ? "border-border-strong bg-elevated text-fg-default"
                : "border-border-subtle bg-white/[0.025] text-fg-muted hover:border-border-strong hover:text-fg-default"
            }`}
          >
            <CalendarPlus className="h-3 w-3" />
            <span>Schedule Event</span>
          </button>
        )}

        {calDone === "task" ? (
          <button
            type="button"
            onClick={() => onSelectView("calendar")}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 cursor-pointer"
          >
            <Check className="h-3 w-3" />
            <span>Task Created</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setActionError(null);
              setMode((m) => (m === "task" ? "none" : "task"));
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer ${
              mode === "task"
                ? "border-border-strong bg-elevated text-fg-default"
                : "border-border-subtle bg-white/[0.025] text-fg-muted hover:border-border-strong hover:text-fg-default"
            }`}
          >
            <ListTodo className="h-3 w-3" />
            <span>Create Task</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleDraftEmail}
          className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-white/[0.025] px-2 py-1 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default cursor-pointer"
        >
          <Mail className="h-3 w-3" />
          <span>Draft Email</span>
        </button>
      </div>

      {mode !== "none" && (
        <div className="rounded-xl border border-border-subtle bg-elevated/40 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-fg-default">
              {mode === "event" ? "Schedule on Calendar" : "Create Calendar Task"}
            </span>
            <button
              type="button"
              onClick={() => setMode("none")}
              className="text-fg-subtle hover:text-fg-default cursor-pointer"
              aria-label="Close scheduler"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={actionTitle}
              onChange={(e) => setActionTitle(e.target.value)}
              placeholder={mode === "event" ? "Event title" : "Task title"}
              className="h-7 flex-1 min-w-[160px] rounded-lg border border-border-subtle bg-canvas/60 px-2 text-xs text-fg-default focus:border-brand-primary focus:outline-none"
            />
            <input
              type="datetime-local"
              value={actionStart}
              onChange={(e) => setActionStart(e.target.value)}
              className="h-7 rounded-lg border border-border-subtle bg-canvas/60 px-2 text-xs text-fg-default focus:border-brand-primary focus:outline-none"
            />
            {mode === "event" && (
              <div className="flex items-center gap-1">
                {[30, 60, 120].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDurationMins(m)}
                    className={`h-7 rounded-md border px-2 text-[11px] cursor-pointer ${
                      durationMins === m
                        ? "border-border-strong bg-elevated font-semibold text-fg-default"
                        : "border-border-subtle text-fg-muted hover:text-fg-default"
                    }`}
                  >
                    {m === 30 ? "30m" : m === 60 ? "1h" : "2h"}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={submittingCal || !actionTitle.trim()}
              onClick={() => void handleCreateCalendarItem(mode)}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-brand-primary px-2.5 text-[11px] font-medium text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              {submittingCal && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>Confirm</span>
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="text-[11px] text-rose-500">{actionError}</div>
      )}
    </div>
  );
});
