"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  Calendar,
  Check,
  CheckSquare,
  FileText,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FastSpinner } from "@/components/motion";
import type {
  CardStatusTone,
  CardType,
  LinkedObjectKind,
} from "@/lib/whiteboards/types";

export interface EmbeddableWorkspaceItem {
  kind: LinkedObjectKind;
  id: string;
  cardType: CardType;
  title: string;
  subtitle: string;
  status?: string;
  statusTone?: CardStatusTone;
}

export interface SynthesisDraftResult {
  summary: string;
  keyThemes: string[];
  proposedTasks: Array<{
    title: string;
    priority: "low" | "medium" | "high";
  }>;
}

const OPTION_CLASS = "bg-surface text-fg-default";

export function EmbedWorkspaceObjectModal({
  open,
  boardVisibility,
  onClose,
  onEmbed,
}: {
  open: boolean;
  boardVisibility: "workspace" | "owner_only";
  onClose: () => void;
  onEmbed: (item: EmbeddableWorkspaceItem) => void;
}) {
  const titleId = useId();
  const [tab, setTab] = useState<LinkedObjectKind>("task");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<EmbeddableWorkspaceItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        const now = new Date();
        const start = new Date(now.getTime() - 7 * 86_400_000).toISOString();
        const end = new Date(now.getTime() + 30 * 86_400_000).toISOString();

        const [tasksRes, pagesRes, calRes] = await Promise.all([
          fetch("/api/tasks?limit=40", { cache: "no-store" }),
          fetch("/api/knowledge", { cache: "no-store" }),
          fetch(
            `/api/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
            { cache: "no-store" }
          ),
        ]);

        if (cancelled) return;

        if (!tasksRes.ok && !pagesRes.ok && !calRes.ok) {
          throw new Error("Failed to load workspace objects");
        }

        const [tasksJson, pagesJson, calJson] = await Promise.all([
          tasksRes.ok ? tasksRes.json().catch(() => ({ tasks: [] })) : { tasks: [] },
          pagesRes.ok ? pagesRes.json().catch(() => ({ pages: [] })) : { pages: [] },
          calRes.ok ? calRes.json().catch(() => ({ items: [] })) : { items: [] },
        ]);

        const next: EmbeddableWorkspaceItem[] = [];

        for (const t of Array.isArray(tasksJson.tasks) ? tasksJson.tasks : []) {
          if (typeof t?.id !== "string" || typeof t?.title !== "string") continue;
          // Prevent accidentally snapshotting private (owner_only) task text onto a shared board
          if (boardVisibility === "workspace" && t.visibility === "owner_only") {
            continue;
          }
          const tone: CardStatusTone =
            t.status === "done"
              ? "success"
              : t.status === "blocked"
              ? "warning"
              : t.status === "in_progress"
              ? "info"
              : "neutral";
          next.push({
            kind: "task",
            id: t.id,
            cardType: "Task",
            title: t.title,
            subtitle: t.description || `Priority: ${t.priority ?? "medium"}`,
            status: String(t.status ?? "todo").replace("_", " "),
            statusTone: tone,
          });
        }

        for (const p of Array.isArray(pagesJson.pages) ? pagesJson.pages : []) {
          if (typeof p?.id !== "string" || typeof p?.title !== "string") continue;
          next.push({
            kind: "page",
            id: p.id,
            cardType: "Note",
            title: p.title,
            subtitle: p.excerpt || "Knowledge page",
            status: "Page",
            statusTone: "info",
          });
        }

        for (const c of Array.isArray(calJson.items) ? calJson.items : []) {
          const rawId = typeof c?.id === "string" ? c.id.replace(/^native:/, "") : "";
          if (!/^[0-9a-f-]{36}$/i.test(rawId) || typeof c?.title !== "string") continue;
          if (boardVisibility === "workspace" && c.visibility === "owner_only") {
            continue;
          }
          next.push({
            kind: "calendar",
            id: rawId,
            cardType: "Spec",
            title: c.title,
            subtitle: c.startAt
              ? new Date(c.startAt).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "Calendar event",
            status: c.status ?? "scheduled",
            statusTone: "neutral",
          });
        }

        setItems(next);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load workspace objects");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, boardVisibility]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (item.kind !== tab) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q)
    );
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-fg-default">
              Embed Workspace Object
            </h2>
            <p className="text-xs text-fg-muted">
              {boardVisibility === "workspace"
                ? "Link a workspace-shared Task, Page, or Calendar event onto this board."
                : "Link a live Task, Page, or Calendar event directly onto this board."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close embed modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div role="tablist" aria-label="Workspace object type" className="flex items-center gap-1.5">
          {(
            [
              { id: "task", label: "Tasks", icon: CheckSquare },
              { id: "page", label: "Pages", icon: FileText },
              { id: "calendar", label: "Calendar", icon: Calendar },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${
                  tab === t.id
                    ? "bg-brand-primary/15 text-brand-primary"
                    : "text-fg-muted hover:bg-elevated hover:text-fg-default"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${tab}s...`}
            aria-label="Search workspace objects"
            className="w-full rounded-lg border border-border-subtle bg-elevated py-2 pl-9 pr-3 text-xs text-fg-default placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-brand-primary/40"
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

        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 [contain:content]">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-xs text-fg-muted">
              <FastSpinner className="mr-2 h-4 w-4" />
              Loading workspace items...
            </div>
          ) : visible.length === 0 ? (
            <div className="py-10 text-center text-xs text-fg-muted">
              No matching {tab}s found.
            </div>
          ) : (
            visible.map((item) => (
              <button
                key={`${item.kind}-${item.id}`}
                type="button"
                onClick={() => {
                  onEmbed(item);
                  onClose();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border-subtle bg-elevated/70 px-3 py-2.5 text-left hover:border-brand-primary/40 hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-fg-default">
                    {item.title}
                  </div>
                  <div className="truncate text-[11px] text-fg-muted">
                    {item.subtitle}
                  </div>
                </div>
                {item.status && (
                  <span className="shrink-0 rounded-md border border-border-subtle bg-surface px-2 py-0.5 text-[10px] font-medium text-fg-muted">
                    {item.status}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function ConvertSelectionModal({
  mode,
  initialTitle,
  initialBody,
  boardId,
  onClose,
  onConverted,
}: {
  mode: "task" | "page" | null;
  initialTitle: string;
  initialBody: string;
  boardId: string;
  onClose: () => void;
  onConverted: (created: { kind: "task" | "page"; id: string; title: string }) => void;
}) {
  const headingId = useId();
  const titleInputId = useId();
  const prioritySelectId = useId();
  const bodyInputId = useId();

  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [priority, setPriority] = useState<"low" | "medium" | "high" | "urgent">("medium");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(initialTitle);
    setBody(initialBody);
    setPriority("medium");
    setError(null);
  }, [initialTitle, initialBody, mode]);

  useEffect(() => {
    if (!mode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, onClose]);

  if (!mode) return null;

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
            priority,
            sourceType: "whiteboard",
            sourceId: boardId,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.task?.id) {
          throw new Error(data.error || "Failed to create task");
        }
        onConverted({ kind: "task", id: data.task.id, title: data.task.title });
      } else {
        const markdownContent = `# ${title.trim()}\n\n${body.trim()}`;
        const res = await fetch("/api/knowledge/pages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim().slice(0, 160),
            content: markdownContent,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.page?.id) {
          throw new Error(data.error || "Failed to create page");
        }
        onConverted({ kind: "page", id: data.page.id, title: data.page.title });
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
            {mode === "task" ? "Convert Selection to Task" : "Convert Selection to Page"}
          </h2>
          <button
            type="button"
            aria-label="Close conversion modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor={titleInputId} className="mb-1 block text-xs font-medium text-fg-muted">
              Title
            </label>
            <input
              id={titleInputId}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={mode === "task" ? 300 : 160}
              required
              autoFocus
              className="w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-sm text-fg-default focus:outline-none focus:ring-2 focus:ring-brand-primary/40"
            />
          </div>

          {mode === "task" && (
            <div>
              <label
                htmlFor={prioritySelectId}
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                Priority
              </label>
              <select
                id={prioritySelectId}
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as "low" | "medium" | "high" | "urgent")
                }
                className="w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-sm text-fg-default focus:outline-none focus:ring-2 focus:ring-brand-primary/40"
              >
                <option value="low" className={OPTION_CLASS}>
                  Low
                </option>
                <option value="medium" className={OPTION_CLASS}>
                  Medium
                </option>
                <option value="high" className={OPTION_CLASS}>
                  High
                </option>
                <option value="urgent" className={OPTION_CLASS}>
                  Urgent
                </option>
              </select>
            </div>
          )}

          <div>
            <label htmlFor={bodyInputId} className="mb-1 block text-xs font-medium text-fg-muted">
              {mode === "task" ? "Description" : "Page Content"}
            </label>
            <textarea
              id={bodyInputId}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              maxLength={4000}
              className="w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default focus:outline-none focus:ring-2 focus:ring-brand-primary/40"
            />
          </div>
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
                Creating...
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

export function AiSynthesisDrawer({
  result,
  boardId,
  boardTitle,
  onClose,
  onTasksCreated,
}: {
  result: SynthesisDraftResult | null;
  boardId: string;
  boardTitle: string;
  onClose: () => void;
  onTasksCreated: (count: number) => void;
}) {
  const headingId = useId();
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [savingTasks, setSavingTasks] = useState(false);
  const [savingPage, setSavingPage] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);
  const activeResultRef = useRef(result);
  activeResultRef.current = result;

  useEffect(() => {
    if (!result) return;
    setSelectedIndices(result.proposedTasks.map((_, i) => i));
    setFeedback(null);
  }, [result]);

  useEffect(() => {
    if (!result) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [result, onClose]);

  if (!result) return null;

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  const handleCreateSelectedTasks = async () => {
    const snapshotResult = result;
    const chosen = selectedIndices
      .map((i) => snapshotResult.proposedTasks[i])
      .filter(Boolean);
    if (chosen.length === 0 || savingTasks || savingPage) return;
    setSavingTasks(true);
    setFeedback(null);

    try {
      let created = 0;
      let failed = 0;
      for (const t of chosen) {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: t.title,
            priority: t.priority,
            sourceType: "whiteboard",
            sourceId: boardId,
          }),
        });
        if (res.ok) {
          created += 1;
        } else {
          failed += 1;
        }
      }
      if (activeResultRef.current !== snapshotResult) return;
      if (created > 0) {
        onTasksCreated(created);
      }
      if (failed > 0 && created === 0) {
        setFeedback({
          tone: "error",
          text: `Failed to create ${failed} task${failed === 1 ? "" : "s"}. Please try again.`,
        });
      } else if (failed > 0) {
        setFeedback({
          tone: "error",
          text: `Created ${created} task${created === 1 ? "" : "s"}, but ${failed} failed.`,
        });
      } else {
        setFeedback({
          tone: "info",
          text: `Created ${created} task${created === 1 ? "" : "s"} in Workspace Tasks.`,
        });
      }
    } catch {
      if (activeResultRef.current === snapshotResult) {
        setFeedback({
          tone: "error",
          text: "Failed to create tasks. Please try again.",
        });
      }
    } finally {
      setSavingTasks(false);
    }
  };

  const handleSaveAsPage = async () => {
    const snapshotResult = result;
    if (savingPage || savingTasks) return;
    setSavingPage(true);
    setFeedback(null);
    try {
      const themesMd = snapshotResult.keyThemes.map((t) => `- ${t}`).join("\n");
      const tasksMd = snapshotResult.proposedTasks
        .map((t) => `- [ ] (${t.priority}) ${t.title}`)
        .join("\n");
      const content = `# Synthesis: ${boardTitle}\n\n${snapshotResult.summary}\n\n## Key Themes\n${themesMd}\n\n## Proposed Action Items\n${tasksMd}`;
      const res = await fetch("/api/knowledge/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Whiteboard Synthesis — ${boardTitle}`.slice(0, 160),
          content,
        }),
      });
      if (!res.ok) throw new Error("Failed");
      if (activeResultRef.current === snapshotResult) {
        setFeedback({
          tone: "info",
          text: "Saved synthesis summary as a new Page.",
        });
      }
    } catch {
      if (activeResultRef.current === snapshotResult) {
        setFeedback({
          tone: "error",
          text: "Failed to save synthesis page.",
        });
      }
    } finally {
      setSavingPage(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      className="fixed right-4 top-16 z-40 w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-border-subtle bg-surface/95 p-4 shadow-2xl backdrop-blur-xl space-y-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-brand-primary" />
          <h3 id={headingId} className="text-sm font-semibold text-fg-default">
            Selected Elements Synthesis
          </h3>
        </div>
        <button
          type="button"
          aria-label="Close synthesis drawer"
          onClick={onClose}
          className="rounded-lg p-1 text-fg-muted hover:bg-elevated hover:text-fg-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p className="text-xs leading-relaxed text-fg-muted">{result.summary}</p>

      {result.keyThemes.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
            Key Themes
          </div>
          <ul className="space-y-1 text-xs text-fg-default">
            {result.keyThemes.map((theme, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-primary" />
                <span>{theme}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result.proposedTasks.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
            Proposed Action Items (Draft)
          </div>
          <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
            {result.proposedTasks.map((task, idx) => {
              const checked = selectedIndices.includes(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleIndex(idx)}
                  className="flex w-full items-start gap-2 rounded-lg border border-border-subtle bg-elevated/70 px-2.5 py-2 text-left text-xs hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? "border-brand-primary bg-brand-primary text-white"
                        : "border-border-strong bg-surface"
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <span className="flex-1 text-fg-default">{task.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`rounded-lg border px-3 py-2 text-xs ${
            feedback.tone === "error"
              ? "border-status-error/30 bg-status-error/10 text-status-error"
              : "border-border-subtle bg-elevated text-fg-default"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={savingPage || savingTasks}
          onClick={() => void handleSaveAsPage()}
        >
          {savingPage ? (
            <span className="inline-flex items-center gap-1.5">
              <FastSpinner className="h-3.5 w-3.5" />
              Saving...
            </span>
          ) : (
            "Save as Page"
          )}
        </Button>
        {result.proposedTasks.length > 0 && (
          <Button
            type="button"
            size="sm"
            disabled={savingTasks || savingPage || selectedIndices.length === 0}
            onClick={() => void handleCreateSelectedTasks()}
          >
            {savingTasks ? (
              <span className="inline-flex items-center gap-1.5">
                <FastSpinner className="h-3.5 w-3.5" />
                Creating...
              </span>
            ) : (
              `Create ${selectedIndices.length} Task${
                selectedIndices.length === 1 ? "" : "s"
              }`
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
