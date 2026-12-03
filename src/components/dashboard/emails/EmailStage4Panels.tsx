"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlarmClock,
  Calendar,
  CheckCircle2,
  CheckSquare,
  FileEdit,
  FileText,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import { FastSpinner } from "@/components/motion";
import type { EmailDraftRecord, EmailFollowupRecord } from "@/lib/emails/stage4";
import type { EmailMessageDetail, EmailThreadSummary } from "@/lib/emails/types";

const FOCUS_RING_CLASS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary";

export function ThreadConvertModal({
  mode,
  thread,
  messages,
  onClose,
  onSuccess,
}: {
  mode: "task" | "page" | null;
  thread: EmailThreadSummary | null;
  messages: EmailMessageDetail[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const headingId = useId();
  const titleId = useId();
  const bodyId = useId();
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mode || !thread) return;
    setTitle(thread.subject || "Email Follow-Up");
    const latestText =
      messages[messages.length - 1]?.bodyText?.trim() || thread.snippet || "";
    setBody(
      `From: ${thread.fromName}${thread.fromEmail ? ` <${thread.fromEmail}>` : ""}\n\n${latestText.slice(0, 3000)}`
    );
    setError(null);
  }, [mode, thread, messages]);

  useEffect(() => {
    if (!mode) return;
    const prev = document.activeElement as HTMLElement | null;
    titleInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prev?.focus?.();
    };
  }, [mode, onClose]);

  if (!mode || !thread) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (mode === "task") {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim().slice(0, 300),
            description: body.trim().slice(0, 4000),
            sourceType: "email",
            sourceId: `${thread.provider}:${thread.id}`.slice(0, 128),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Failed to create task");
        onSuccess(`Created task "${title.trim()}"`);
      } else {
        const res = await fetch("/api/knowledge/pages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim().slice(0, 160),
            content: `# ${title.trim()}\n\n${body.trim()}`,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Failed to create page");
        onSuccess(`Saved thread as page "${title.trim()}"`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 id={headingId} className="text-base font-semibold text-fg-default">
            {mode === "task" ? "Convert Thread to Task" : "Convert Thread to Page"}
          </h2>
          <button
            type="button"
            aria-label="Close conversion modal"
            onClick={onClose}
            className={`rounded-lg p-1 text-fg-muted hover:bg-elevated ${FOCUS_RING_CLASS}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div>
          <label htmlFor={titleId} className="mb-1 block text-xs font-medium text-fg-muted">
            Title
          </label>
          <input
            ref={titleInputRef}
            id={titleId}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={mode === "task" ? 300 : 160}
            required
            className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-sm text-fg-default ${FOCUS_RING_CLASS}`}
          />
        </div>
        <div>
          <label htmlFor={bodyId} className="mb-1 block text-xs font-medium text-fg-muted">
            {mode === "task" ? "Description" : "Page Content"}
          </label>
          <textarea
            id={bodyId}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            maxLength={4000}
            className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="tertiary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving || !title.trim()}>
            {saving ? (
              <span className="inline-flex items-center gap-1.5">
                <FastSpinner className="h-3.5 w-3.5" />
                Saving...
              </span>
            ) : mode === "task" ? (
              "Create Task"
            ) : (
              "Create Page"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function SharedDraftsDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const headingId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [drafts, setDrafts] = useState<EmailDraftRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDrafts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/emails/drafts", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load shared drafts");
      setDrafts(Array.isArray(data.drafts) ? data.drafts : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load shared drafts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadDrafts();
  }, [open, loadDrafts]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prev?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const updateStatus = async (
    id: string,
    status: "pending_approval" | "approved" | "changes_requested" | "sent"
  ) => {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/emails/drafts?id=${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to update draft");
      if (data.draft) {
        setDrafts((prev) =>
          prev.map((d) => (d.id === id ? (data.draft as EmailDraftRecord) : d))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update draft");
    } finally {
      setBusyId(null);
    }
  };

  const deleteDraft = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/emails/drafts?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Failed to delete draft");
      }
      setDrafts((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete draft");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileEdit className="h-4 w-4 text-brand-primary" />
            <h2 id={headingId} className="text-base font-semibold text-fg-default">
              Shared Drafts &amp; Approval Gates
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close shared drafts"
            onClick={onClose}
            className={`rounded-lg p-1 text-fg-muted hover:bg-elevated ${FOCUS_RING_CLASS}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
          >
            {error}
          </div>
        )}

        <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
          {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
        >
          {error}
        </div>
      )}

      {loading ? (
            <div className="flex items-center justify-center py-10 text-xs text-fg-muted">
              <FastSpinner className="mr-2 h-4 w-4" />
              Loading shared drafts...
            </div>
          ) : drafts.length === 0 ? (
            <p className="py-10 text-center text-xs text-fg-subtle">
              No shared drafts yet. Use &ldquo;Save Shared Draft&rdquo; in any reply composer.
            </p>
          ) : (
            drafts.map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-border-subtle bg-elevated/60 p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-fg-default">{d.subject}</div>
                    <div className="truncate text-[11px] text-fg-muted">
                      To: {d.to_addresses.join(", ")} · {d.provider}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-border-subtle bg-surface px-2 py-0.5 text-[10px] font-semibold uppercase text-fg-default">
                    {d.status.replaceAll("_", " ")}
                  </span>
                </div>
                <p className="line-clamp-3 whitespace-pre-wrap text-fg-muted">{d.body_text}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {d.status === "draft" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyId === d.id}
                        onClick={() => void updateStatus(d.id, "pending_approval")}
                      >
                        Request Approval
                      </Button>
                    )}
                    {d.status === "pending_approval" && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyId === d.id}
                          onClick={() => void updateStatus(d.id, "approved")}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="tertiary"
                          disabled={busyId === d.id}
                          onClick={() => void updateStatus(d.id, "changes_requested")}
                        >
                          Request Changes
                        </Button>
                      </>
                    )}
                    {(d.status === "approved" || (!d.reviewer_id && d.status === "draft")) && (
                      <Button
                        size="sm"
                        disabled={busyId === d.id}
                        onClick={() => void updateStatus(d.id, "sent")}
                      >
                        Mark Sent
                      </Button>
                    )}
                  </div>
                  <HoldButton
                    onConfirm={() => void deleteDraft(d.id)}
                    title="Hold to delete draft"
                    aria-label={`Hold to delete ${d.subject}`}
                    className="rounded p-1 text-fg-subtle hover:bg-status-error/10 hover:text-status-error"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </HoldButton>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function FollowupsModal({
  open,
  thread,
  onClose,
}: {
  open: boolean;
  thread: EmailThreadSummary | null;
  onClose: () => void;
}) {
  const headingId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [followups, setFollowups] = useState<EmailFollowupRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadFollowups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/emails/followups", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Failed to load reminders");
      }
      setFollowups(Array.isArray(data.followups) ? data.followups : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reminders");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadFollowups();
  }, [open, loadFollowups]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prev?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const schedulePreset = async (hoursFromNow: number, kind: "snooze" | "followup") => {
    if (!thread || saving) return;
    setSaving(true);
    setError(null);
    try {
      const remindAt = new Date(Date.now() + hoursFromNow * 3_600_000).toISOString();
      const res = await fetch("/api/emails/followups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: thread.provider,
          threadId: thread.id,
          threadSubject: thread.subject,
          kind,
          remindAt,
          note: note.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to schedule");
      if (data.followup) {
        setFollowups((prev) => [data.followup as EmailFollowupRecord, ...prev]);
      }
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to schedule");
    } finally {
      setSaving(false);
    }
  };

  const dismissFollowup = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/emails/followups?id=${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "dismissed" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Failed to dismiss reminder");
      }
      setFollowups((prev) =>
        prev.map((f) => (f.id === id ? { ...f, status: "dismissed" } : f))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to dismiss reminder");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlarmClock className="h-4 w-4 text-brand-primary" />
            <h2 id={headingId} className="text-base font-semibold text-fg-default">
              Snooze &amp; Follow-Up Reminders
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close reminders"
            onClick={onClose}
            className={`rounded-lg p-1 text-fg-muted hover:bg-elevated ${FOCUS_RING_CLASS}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {thread && (
          <div className="rounded-xl border border-border-subtle bg-elevated/60 p-3 space-y-2.5 text-xs">
            <div className="truncate font-medium text-fg-default">
              Thread: {thread.subject}
            </div>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional reminder note..."
              aria-label="Reminder note"
              maxLength={1000}
              className={`w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
            />
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={() => void schedulePreset(3, "snooze")}
              >
                Snooze 3h
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={() => void schedulePreset(24, "followup")}
              >
                Follow up tomorrow
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={() => void schedulePreset(168, "followup")}
              >
                Next week
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
          >
            {error}
          </div>
        )}

        <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
        >
          {error}
        </div>
      )}

      {loading ? (
            <div className="flex items-center justify-center py-6 text-xs text-fg-muted">
              <FastSpinner className="mr-2 h-4 w-4" />
              Loading reminders...
            </div>
          ) : followups.length === 0 ? (
            <p className="py-6 text-center text-xs text-fg-subtle">
              No scheduled snoozes or follow-up reminders.
            </p>
          ) : (
            followups.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-elevated/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-fg-default">
                    [{f.kind}] {f.thread_subject || f.thread_id}
                  </div>
                  <div className="text-[11px] text-fg-muted">
                    {new Date(f.remind_at).toLocaleString()} · {f.status}
                  </div>
                </div>
                {f.status === "scheduled" && (
                  <Button
                    size="sm"
                    variant="tertiary"
                    disabled={busyId === f.id}
                    onClick={() => void dismissFollowup(f.id)}
                  >
                    Dismiss
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function ContactContextDrawer({
  email,
  open,
  onClose,
}: {
  email: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ctx, setCtx] = useState<{
    contact: { email: string; domain: string; isCorporateDomain: boolean };
    tasks: Array<{ id: string; title: string; status: string }>;
    pages: Array<{ id: string; title: string }>;
    calendarItems: Array<{ id: string; title: string; start_at: string }>;
    drafts: Array<{ id: string; subject: string; status: string }>;
  } | null>(null);

  useEffect(() => {
    if (!open || !email) return;
    let cancelled = false;
    setLoading(true);
    setCtx(null);
    setError(null);
    fetch(`/api/emails/context?email=${encodeURIComponent(email)}`, {
      cache: "no-store",
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          throw new Error(typeof data.error === "string" ? data.error : "Failed to load contact context");
        }
        return data;
      })
      .then((data) => {
        if (!cancelled && data?.contact) setCtx(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load contact context");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, email]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prev?.focus?.();
    };
  }, [open, onClose]);

  if (!open || !email) return null;

  return (
    <aside
      aria-label="Contact and company context"
      className="h-full w-72 shrink-0 bg-surface p-3.5 space-y-4 overflow-y-auto text-xs"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold text-fg-default">
          <UserCheck className="h-4 w-4 text-brand-primary" />
          <span>Contact Context</span>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          aria-label="Close contact context"
          onClick={onClose}
          className={`rounded p-1 text-fg-muted hover:bg-elevated ${FOCUS_RING_CLASS}`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="rounded-lg border border-border-subtle bg-elevated/60 p-2.5">
        <div className="truncate font-medium text-fg-default">{email}</div>
        {ctx?.contact && (
          <div className="text-[11px] text-fg-muted">
            {ctx.contact.isCorporateDomain ? `Company domain: ${ctx.contact.domain}` : "Personal email"}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-6 text-fg-muted">
          <FastSpinner className="mr-2 h-3.5 w-3.5" />
          Loading workspace context...
        </div>
      ) : ctx ? (
        <div className="space-y-3">
          <div>
            <div className="mb-1 flex items-center gap-1 font-semibold text-fg-subtle uppercase text-[10px]">
              <CheckSquare className="h-3 w-3" />
              Related Tasks ({ctx.tasks.length})
            </div>
            {ctx.tasks.length === 0 ? (
              <p className="text-fg-subtle">None</p>
            ) : (
              <ul className="space-y-1">
                {ctx.tasks.map((t) => (
                  <li key={t.id} className="truncate text-fg-default">
                    · {t.title} ({t.status})
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center gap-1 font-semibold text-fg-subtle uppercase text-[10px]">
              <FileText className="h-3 w-3" />
              Related Pages ({ctx.pages.length})
            </div>
            {ctx.pages.length === 0 ? (
              <p className="text-fg-subtle">None</p>
            ) : (
              <ul className="space-y-1">
                {ctx.pages.map((p) => (
                  <li key={p.id} className="truncate text-fg-default">
                    · {p.title}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center gap-1 font-semibold text-fg-subtle uppercase text-[10px]">
              <Calendar className="h-3 w-3" />
              Meetings ({ctx.calendarItems.length})
            </div>
            {ctx.calendarItems.length === 0 ? (
              <p className="text-fg-subtle">None</p>
            ) : (
              <ul className="space-y-1">
                {ctx.calendarItems.map((c) => (
                  <li key={c.id} className="truncate text-fg-default">
                    · {c.title}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center gap-1 font-semibold text-fg-subtle uppercase text-[10px]">
              <CheckCircle2 className="h-3 w-3" />
              Shared Drafts ({ctx.drafts.length})
            </div>
            {ctx.drafts.length === 0 ? (
              <p className="text-fg-subtle">None</p>
            ) : (
              <ul className="space-y-1">
                {ctx.drafts.map((d) => (
                  <li key={d.id} className="truncate text-fg-default">
                    · {d.subject} ({d.status})
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </aside>
  );
}
