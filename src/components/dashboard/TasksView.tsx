"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import {
  FastSpinner,
  IndeterminateBar,
  ScrollReveal,
  ShimmerSkeleton,
  TabTransition,
} from "@/components/motion";
import { useNotifications } from "@/components/notifications/NotificationProvider";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
  type TaskVisibility,
  type WorkspaceTask,
} from "@/lib/tasks/validation";
import {
  EngineeringContextDrawer,
  type EngineeringIntegrationItem,
} from "@/components/dashboard/integrations/EngineeringContextDrawer";

const STATUS_META: Record<
  TaskStatus,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  todo: {
    label: "To Do",
    badgeClass:
      "bg-elevated text-fg-muted border-border-subtle",
    icon: Circle,
  },
  in_progress: {
    label: "In Progress",
    badgeClass:
      "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25",
    icon: Clock,
  },
  blocked: {
    label: "Blocked",
    badgeClass:
      "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25",
    icon: AlertCircle,
  },
  done: {
    label: "Done",
    badgeClass:
      "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
    icon: CheckCircle2,
  },
  cancelled: {
    label: "Cancelled",
    badgeClass:
      "bg-elevated text-fg-subtle border-border-subtle",
    icon: Circle,
  },
};

const PRIORITY_META: Record<TaskPriority, { label: string; dotClass: string }> = {
  low: { label: "Low", dotClass: "bg-slate-400" },
  medium: { label: "Medium", dotClass: "bg-sky-500" },
  high: { label: "High", dotClass: "bg-amber-500" },
  urgent: { label: "Urgent", dotClass: "bg-rose-500" },
};

const VIEW_MODE_STORAGE_KEY = "kogsync:tasks:view-mode";
const OPTION_CLASS = "bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100";
const FOCUS_RING_CLASS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary";

function formatDueDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function TasksView() {
  const { notify } = useNotifications();
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorSource, setErrorSource] = useState<"fetch" | "mutate" | null>(null);

  useEffect(() => {
    if (error && errorSource === "mutate") {
      notify({ title: error, tone: "error" });
      setError(null);
      setErrorSource(null);
    }
  }, [error, errorSource, notify]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<TaskStatus | "all">("all");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "all">("all");
  const [viewMode, setViewMode] = useState<"list" | "board">(() => {
    if (typeof window === "undefined") return "list";
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "board" ? "board" : "list";
  });

  // Create form state
  const [composerOpen, setComposerOpen] = useState(false);
  const [engineeringDrawerOpen, setEngineeringDrawerOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [visibility, setVisibility] = useState<TaskVisibility>("workspace");
  const [aiIndexable, setAiIndexable] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyTaskIds, setBusyTaskIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [viewMode]);

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    setErrorSource(null);
    try {
      const res = await fetch("/api/tasks?limit=150", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to load tasks");
      }
      setTasks(Array.isArray(data.tasks) ? data.tasks : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks");
      setErrorSource("fetch");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  const handleImportEngineeringTask = async (item: EngineeringIntegrationItem) => {
    const descParts = [item.excerpt, item.source_url ? `Source: ${item.source_url}` : null].filter(
      Boolean
    );
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: item.title.slice(0, 200),
        description: descParts.join("\n\n").slice(0, 2000),
        status: "todo",
        priority: item.provider_id === "sentry" ? "high" : "medium",
        visibility: item.visibility,
        tags: [item.provider_id, item.resource_type].slice(0, 5),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      task?: WorkspaceTask;
      error?: string;
    };
    if (!res.ok || !data.task) {
      throw new Error(data.error || "Failed to import task");
    }
    setTasks((prev) => [data.task!, ...prev]);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || submitting) return;

    setSubmitting(true);
    setError(null);
    setErrorSource(null);
    try {
      const dueAt = dueDate ? `${dueDate}T12:00:00.000Z` : null;
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmedTitle,
          description: description.trim(),
          priority,
          dueAt,
          visibility,
          aiIndexable,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to create task");
      }
      if (data.task) {
        setTasks((prev) => [data.task as WorkspaceTask, ...prev]);
      }
      setTitle("");
      setDescription("");
      setPriority("medium");
      setDueDate("");
      setVisibility("workspace");
      setAiIndexable(true);
      setComposerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create task");
      setErrorSource("mutate");
    } finally {
      setSubmitting(false);
    }
  };

  const patchTask = async (
    taskId: string,
    payload: Record<string, unknown>
  ) => {
    setBusyTaskIds((prev) => ({ ...prev, [taskId]: true }));
    setError(null);
    setErrorSource(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to update task");
      }
      if (data.task) {
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? (data.task as WorkspaceTask) : t))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update task");
      setErrorSource("mutate");
    } finally {
      setBusyTaskIds((prev) => {
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
    }
  };

  const deleteTask = async (taskId: string) => {
    setBusyTaskIds((prev) => ({ ...prev, [taskId]: true }));
    setError(null);
    setErrorSource(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete task");
      }
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete task");
      setErrorSource("mutate");
    } finally {
      setBusyTaskIds((prev) => {
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
    }
  };

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, statusFilter, priorityFilter, searchQuery]);

  const countsByStatus = useMemo(() => {
    const counts: Record<TaskStatus, number> = {
      todo: 0,
      in_progress: 0,
      blocked: 0,
      done: 0,
      cancelled: 0,
    };
    for (const t of tasks) {
      if (t.status in counts) {
        counts[t.status] += 1;
      }
    }
    return counts;
  }, [tasks]);

  const boardColumns = useMemo<TaskStatus[]>(() => {
    if (statusFilter !== "all") return [statusFilter];
    return countsByStatus.cancelled > 0
      ? ["todo", "in_progress", "blocked", "done", "cancelled"]
      : ["todo", "in_progress", "blocked", "done"];
  }, [statusFilter, countsByStatus.cancelled]);

  return (
    <div className="mx-auto w-[90%] max-w-6xl py-6 space-y-6">
      <ScrollReveal>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg-default">
              Workspace Tasks
            </h1>
            <p className="mt-1 text-sm text-fg-muted">
              Track action items, assignees, due dates, and AI visibility across your workspace.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5">
              <button
                type="button"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${FOCUS_RING_CLASS} ${
                  viewMode === "list"
                    ? "bg-surface text-fg-default shadow-sm"
                    : "text-fg-muted hover:text-fg-default"
                }`}
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "board"}
                onClick={() => setViewMode("board")}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${FOCUS_RING_CLASS} ${
                  viewMode === "board"
                    ? "bg-surface text-fg-default shadow-sm"
                    : "text-fg-muted hover:text-fg-default"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Board
              </button>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setEngineeringDrawerOpen(true)}
              className="gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Import from Engineering
            </Button>
            <Button
              size="sm"
              onClick={() => setComposerOpen((v) => !v)}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              New Task
            </Button>
          </div>
        </div>
      </ScrollReveal>

      <EngineeringContextDrawer
        open={engineeringDrawerOpen}
        onClose={() => setEngineeringDrawerOpen(false)}
        title="Import Engineering Item as Task"
        subtitle="Select a synced GitHub, GitLab, Linear, Jira, Figma, Sentry, or PostHog item to create a workspace task."
        actionLabel="Create Task"
        onAction={handleImportEngineeringTask}
      />

      {composerOpen && (
        <form
          onSubmit={handleCreateTask}
          className="surface-card rounded-xl border border-border-subtle bg-surface p-4 shadow-sm space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title (e.g., Finalize Q4 launch checklist)"
              aria-label="Task title"
              maxLength={300}
              required
              autoFocus
              className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle ${FOCUS_RING_CLASS}`}
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              aria-label="Task priority"
              className={`cursor-pointer rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-sm text-fg-default ${FOCUS_RING_CLASS}`}
            >
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p} className={OPTION_CLASS}>
                  Priority: {PRIORITY_META[p].label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              aria-label="Due date"
              className={`rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-sm text-fg-default [color-scheme:light] dark:[color-scheme:dark] ${FOCUS_RING_CLASS}`}
            />
          </div>

          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional details, links, or acceptance criteria..."
            aria-label="Task description"
            maxLength={4000}
            rows={2}
            className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle ${FOCUS_RING_CLASS}`}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-fg-muted">
                <span>Visibility:</span>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as TaskVisibility)}
                  aria-label="Task visibility"
                  className={`cursor-pointer rounded-md border border-border-subtle bg-elevated px-2 py-1 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
                >
                  <option value="workspace" className={OPTION_CLASS}>
                    Workspace
                  </option>
                  <option value="owner_only" className={OPTION_CLASS}>
                    Private (creator &amp; assignee)
                  </option>
                </select>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-fg-muted">
                <input
                  type="checkbox"
                  checked={aiIndexable}
                  onChange={(e) => setAiIndexable(e.target.checked)}
                  className={`h-3.5 w-3.5 rounded border-border-strong ${FOCUS_RING_CLASS}`}
                />
                <span>Allow KogAI context</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => setComposerOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting || !title.trim()}>
                {submitting ? (
                  <span className="inline-flex items-center gap-1.5">
                    <FastSpinner className="h-3.5 w-3.5" />
                    Saving...
                  </span>
                ) : (
                  "Create Task"
                )}
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={statusFilter === "all"}
            onClick={() => setStatusFilter("all")}
            className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium ${FOCUS_RING_CLASS} ${
              statusFilter === "all"
                ? "bg-brand-primary/15 text-brand-primary"
                : "text-fg-muted hover:bg-elevated hover:text-fg-default"
            }`}
          >
            All ({tasks.length})
          </button>
          {TASK_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={statusFilter === st}
              onClick={() => setStatusFilter(st)}
              className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium ${FOCUS_RING_CLASS} ${
                statusFilter === st
                  ? "bg-brand-primary/15 text-brand-primary"
                  : "text-fg-muted hover:bg-elevated hover:text-fg-default"
              }`}
            >
              {STATUS_META[st].label} ({countsByStatus[st]})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tasks..."
              aria-label="Filter tasks"
              className={`w-full rounded-lg border border-border-subtle bg-elevated py-1.5 pl-8 pr-3 text-xs text-fg-default placeholder:text-fg-subtle ${FOCUS_RING_CLASS}`}
            />
          </div>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | "all")}
            aria-label="Filter by priority"
            className={`cursor-pointer rounded-lg border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
          >
            <option value="all" className={OPTION_CLASS}>
              All priorities
            </option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p} className={OPTION_CLASS}>
                {PRIORITY_META[p].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && errorSource === "fetch" && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-status-error/30 bg-status-error/10 px-3.5 py-2.5 text-xs text-status-error"
        >
          <span>{error}</span>
          <div className="flex items-center gap-2">
            {errorSource === "fetch" && (
              <button
                type="button"
                onClick={() => void fetchTasks()}
                className={`cursor-pointer underline hover:no-underline ${FOCUS_RING_CLASS}`}
              >
                Retry
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => {
                setError(null);
                setErrorSource(null);
              }}
              className={`cursor-pointer rounded p-0.5 hover:bg-status-error/15 ${FOCUS_RING_CLASS}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <IndeterminateBar />
          <ShimmerSkeleton className="h-14 w-full rounded-xl border border-border-subtle bg-surface" />
          <ShimmerSkeleton className="h-14 w-full rounded-xl border border-border-subtle bg-surface" />
          <ShimmerSkeleton className="h-14 w-full rounded-xl border border-border-subtle bg-surface" />
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface/60 px-6 py-12 text-center">
          <p className="text-sm font-medium text-fg-default">
            {tasks.length === 0 ? "No tasks yet" : "No tasks match your filters"}
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            {tasks.length === 0
              ? "Create your first task to start tracking action items in this workspace."
              : "Try clearing or adjusting your status, priority, or search filters."}
          </p>
        </div>
      ) : (
        <TabTransition transitionKey={`${viewMode}-${statusFilter}`}>
          {viewMode === "list" ? (
            <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface">
              {filteredTasks.map((task, idx) => {
                const isBusy = Boolean(busyTaskIds[task.id]);
                const dueLabel = formatDueDate(task.due_at);
                const pMeta = PRIORITY_META[task.priority] ?? PRIORITY_META.medium;
                const sMeta = STATUS_META[task.status] ?? STATUS_META.todo;
                const StatusIcon = sMeta.icon;

                return (
                  <ScrollReveal
                    key={task.id}
                    variant="up"
                    delayMs={(idx % 6) * 25}
                  >
                  <div
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={
                          task.status === "done"
                            ? `Mark "${task.title}" as To Do`
                            : `Mark "${task.title}" as Done`
                        }
                        onClick={() =>
                          void patchTask(task.id, {
                            status: task.status === "done" ? "todo" : "done",
                          })
                        }
                        title={task.status === "done" ? "Mark as To Do" : "Mark as Done"}
                        className={`mt-0.5 shrink-0 cursor-pointer rounded text-fg-muted hover:text-brand-primary disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                      >
                        {isBusy ? (
                          <FastSpinner className="h-4 w-4" />
                        ) : (
                          <StatusIcon
                            className={`h-4 w-4 ${
                              task.status === "done" ? "text-emerald-500" : ""
                            }`}
                          />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-medium ${
                              task.status === "done"
                                ? "line-through text-fg-subtle"
                                : "text-fg-default"
                            }`}
                          >
                            {task.title}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-elevated px-1.5 py-0.5 text-[11px] text-fg-muted">
                            <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotClass}`} />
                            {pMeta.label}
                          </span>
                          {task.visibility === "owner_only" ? (
                            <span
                              title="Private to creator and assignee"
                              className="inline-flex items-center gap-1 text-[11px] text-fg-subtle"
                            >
                              <Lock className="h-3 w-3" />
                              Private
                            </span>
                          ) : (
                            <span
                              title="Shared with workspace"
                              className="inline-flex items-center gap-1 text-[11px] text-fg-subtle"
                            >
                              <Users className="h-3 w-3" />
                              Workspace
                            </span>
                          )}
                        </div>
                        {task.description && (
                          <p className="mt-0.5 line-clamp-1 text-xs text-fg-muted">
                            {task.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 pl-7 sm:pl-0">
                      {dueLabel && (
                        <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
                          <Calendar className="h-3.5 w-3.5" />
                          {dueLabel}
                        </span>
                      )}

                      <select
                        value={task.status}
                        disabled={isBusy}
                        onChange={(e) =>
                          void patchTask(task.id, { status: e.target.value as TaskStatus })
                        }
                        aria-label={`Status for ${task.title}`}
                        className={`cursor-pointer rounded-md border px-2 py-1 text-xs font-medium ${sMeta.badgeClass} ${FOCUS_RING_CLASS}`}
                      >
                        {TASK_STATUSES.map((st) => (
                          <option key={st} value={st} className={OPTION_CLASS}>
                            {STATUS_META[st].label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isBusy}
                        aria-pressed={task.ai_indexable}
                        aria-label={
                          task.ai_indexable
                            ? `Exclude "${task.title}" from KogAI context`
                            : `Include "${task.title}" in KogAI context`
                        }
                        onClick={() =>
                          void patchTask(task.id, { aiIndexable: !task.ai_indexable })
                        }
                        title={
                          task.ai_indexable
                            ? "Included in KogAI context (click to exclude)"
                            : "Excluded from KogAI context (click to include)"
                        }
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${FOCUS_RING_CLASS} ${
                          task.ai_indexable
                            ? "border-brand-primary/30 bg-brand-primary/10 text-brand-primary"
                            : "border-border-subtle bg-elevated text-fg-subtle"
                        }`}
                      >
                        {task.ai_indexable ? (
                          <>
                            <Sparkles className="h-3 w-3" />
                            <Eye className="h-3 w-3" />
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3 w-3" />
                            <span>AI Off</span>
                          </>
                        )}
                      </button>

                      <HoldButton
                        disabled={isBusy}
                        onConfirm={() => void deleteTask(task.id)}
                        title="Hold to delete task"
                        aria-label={`Hold to delete "${task.title}"`}
                        className={`inline-flex cursor-pointer items-center justify-center rounded-md p-1.5 text-fg-subtle hover:bg-status-error/10 hover:text-status-error disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </HoldButton>
                    </div>
                  </div>
                  </ScrollReveal>
                );
              })}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {boardColumns.map((col) => {
                const colTasks = filteredTasks.filter((t) => t.status === col);
                return (
                  <div
                    key={col}
                    className="flex flex-col rounded-xl border border-border-subtle bg-surface/70 p-3"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                        {STATUS_META[col].label}
                      </span>
                      <span className="rounded-md bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-fg-subtle">
                        {colTasks.length}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {colTasks.map((task) => {
                        const isBusy = Boolean(busyTaskIds[task.id]);
                        const pMeta = PRIORITY_META[task.priority] ?? PRIORITY_META.medium;
                        const dueLabel = formatDueDate(task.due_at);
                        return (
                          <div
                            key={task.id}
                            className="rounded-lg border border-border-subtle bg-elevated p-3 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span
                                className={`text-sm font-medium ${
                                  task.status === "done"
                                    ? "line-through text-fg-subtle"
                                    : "text-fg-default"
                                }`}
                              >
                                {task.title}
                              </span>
                              <span
                                className={`mt-1 h-2 w-2 shrink-0 rounded-full ${pMeta.dotClass}`}
                                title={`Priority: ${pMeta.label}`}
                              />
                            </div>
                            {task.description && (
                              <p className="line-clamp-2 text-xs text-fg-muted">
                                {task.description}
                              </p>
                            )}
                            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-fg-subtle">
                              <span>{dueLabel ?? "No due date"}</span>
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={task.status}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    void patchTask(task.id, {
                                      status: e.target.value as TaskStatus,
                                    })
                                  }
                                  aria-label={`Move ${task.title}`}
                                  className={`cursor-pointer rounded border border-border-subtle bg-surface px-1.5 py-0.5 text-[11px] text-fg-default ${FOCUS_RING_CLASS}`}
                                >
                                  {TASK_STATUSES.map((st) => (
                                    <option key={st} value={st} className={OPTION_CLASS}>
                                      {STATUS_META[st].label}
                                    </option>
                                  ))}
                                </select>
                                <HoldButton
                                  disabled={isBusy}
                                  onConfirm={() => void deleteTask(task.id)}
                                  title="Hold to delete task"
                                  aria-label={`Hold to delete "${task.title}"`}
                                  className={`inline-flex cursor-pointer items-center justify-center rounded p-1 text-fg-subtle hover:bg-status-error/10 hover:text-status-error disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </HoldButton>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {colTasks.length === 0 && (
                        <p className="py-6 text-center text-xs text-fg-subtle">
                          Empty
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabTransition>
      )}
    </div>
  );
}
