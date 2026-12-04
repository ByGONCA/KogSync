"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Kanban,
  Plus,
  Table2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import { FastSpinner, ShimmerSkeleton } from "@/components/motion";
import type {
  DatabaseColumn,
  DatabaseViewMode,
  KnowledgeDatabaseRecord,
  KnowledgeDatabaseRowRecord,
} from "@/lib/knowledge/stage3";
import {
  EngineeringContextDrawer,
  type EngineeringIntegrationItem,
} from "@/components/dashboard/integrations/EngineeringContextDrawer";

const OPTION_CLASS = "bg-surface text-fg-default";
const FOCUS_RING_CLASS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary";

export function PageDatabaseBlock({
  databaseId,
  title: initialTitle,
  pageId,
  onDatabaseCreated,
}: {
  databaseId: string;
  title: string;
  pageId: string;
  onDatabaseCreated?: (dbId: string, title: string) => void;
}) {
  const baseId = useId();
  const [db, setDb] = useState<KnowledgeDatabaseRecord | null>(null);
  const [rows, setRows] = useState<KnowledgeDatabaseRowRecord[]>([]);
  const [viewMode, setViewMode] = useState<DatabaseViewMode>("table");
  const [loading, setLoading] = useState(Boolean(databaseId));
  const [creatingDb, setCreatingDb] = useState(false);
  const [addingRow, setAddingRow] = useState(false);
  const [engineeringOpen, setEngineeringOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const debounceTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = debounceTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const loadDatabase = useCallback(async (id: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/databases/${id}/rows`, {
        cache: "no-store",
        signal,
      });
      const data = await res.json().catch(() => ({}));
      if (signal?.aborted) return;
      if (!res.ok) {
        throw new Error(data.error || "Failed to load database");
      }
      setDb(data.database as KnowledgeDatabaseRecord);
      setViewMode((data.database?.default_view as DatabaseViewMode) || "table");
      setRows(Array.isArray(data.rows) ? data.rows : []);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : "Failed to load database");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!databaseId) {
      setDb(null);
      setRows([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadDatabase(databaseId, controller.signal);
    return () => controller.abort();
  }, [databaseId, loadDatabase]);

  const handleInitializeDatabase = async () => {
    if (creatingDb) return;
    setCreatingDb(true);
    setError(null);
    try {
      const res = await fetch("/api/knowledge/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: initialTitle || "Structured Database",
          pageId,
          defaultView: "table",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.database?.id) {
        throw new Error(data.error || "Failed to initialize database");
      }
      const created = data.database as KnowledgeDatabaseRecord;
      setDb(created);
      setRows([]);
      onDatabaseCreated?.(created.id, created.title);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create database");
    } finally {
      setCreatingDb(false);
    }
  };

  const handleImportEngineeringRow = async (item: EngineeringIntegrationItem) => {
    if (!db) return;
    const cells: Record<string, string | number | boolean | null> = {
      title: item.title.slice(0, 200),
      status: item.provider_id === "sentry" ? "In Progress" : "Not Started",
      priority: item.provider_id === "sentry" ? "High" : "Medium",
      done: false,
      source: item.provider_id,
      url: item.source_url ?? "",
    };
    const res = await fetch(`/api/knowledge/databases/${db.id}/rows`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cells,
        position: rowsRef.current.length,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.row) {
      throw new Error(data.error || "Failed to import row");
    }
    setRows((prev) => [...prev, data.row as KnowledgeDatabaseRowRecord]);
  };

  const handleAddRow = async () => {
    if (!db || addingRow) return;
    setAddingRow(true);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/databases/${db.id}/rows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cells: { title: "New Item", status: "Not Started", priority: "Medium", done: false },
          position: rowsRef.current.length,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.row) {
        throw new Error(data.error || "Failed to add row");
      }
      setRows((prev) => [...prev, data.row as KnowledgeDatabaseRowRecord]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add row");
    } finally {
      setAddingRow(false);
    }
  };

  const persistRowCells = useCallback(
    async (
      dbId: string,
      rowId: string,
      nextCells: Record<string, string | number | boolean | null>,
      previousCells: Record<string, string | number | boolean | null>
    ) => {
      try {
        const res = await fetch(
          `/api/knowledge/databases/${dbId}/rows?rowId=${encodeURIComponent(rowId)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cells: nextCells }),
          }
        );
        if (!res.ok) {
          throw new Error("Failed to save cell");
        }
      } catch (err) {
        setRows((prev) =>
          prev.map((r) => (r.id === rowId ? { ...r, cells: previousCells } : r))
        );
        setError(err instanceof Error ? err.message : "Failed to save cell");
      }
    },
    []
  );

  const handleUpdateCell = (
    rowId: string,
    colId: string,
    value: string | number | boolean | null,
    debounceMs = 0
  ) => {
    if (!db) return;
    const dbId = db.id;
    const targetRow = rowsRef.current.find((r) => r.id === rowId);
    if (!targetRow) return;

    const previousCells = targetRow.cells;
    let computedNextCells: Record<string, string | number | boolean | null> = {
      ...previousCells,
      [colId]: value,
    };

    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        computedNextCells = { ...r.cells, [colId]: value };
        return { ...r, cells: computedNextCells };
      })
    );

    const existingTimer = debounceTimersRef.current.get(rowId);
    if (existingTimer) clearTimeout(existingTimer);

    if (debounceMs > 0) {
      const timer = setTimeout(() => {
        debounceTimersRef.current.delete(rowId);
        void persistRowCells(dbId, rowId, computedNextCells, previousCells);
      }, debounceMs);
      debounceTimersRef.current.set(rowId, timer);
    } else {
      void persistRowCells(dbId, rowId, computedNextCells, previousCells);
    }
  };

  const handleFlushRow = (rowId: string) => {
    if (!db) return;
    const existingTimer = debounceTimersRef.current.get(rowId);
    if (!existingTimer) return;
    clearTimeout(existingTimer);
    debounceTimersRef.current.delete(rowId);
    const current = rowsRef.current.find((r) => r.id === rowId);
    if (current) {
      void persistRowCells(db.id, rowId, current.cells, current.cells);
    }
  };

  const handleDeleteRow = async (rowId: string) => {
    if (!db) return;
    try {
      const res = await fetch(
        `/api/knowledge/databases/${db.id}/rows?rowId=${encodeURIComponent(rowId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Failed to delete row");
      setRows((prev) => prev.filter((r) => r.id !== rowId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete row");
    }
  };

  const columns: DatabaseColumn[] = useMemo(
    () => (Array.isArray(db?.columns) ? db.columns : []),
    [db]
  );

  const statusColumn = useMemo(
    () => columns.find((c) => c.type === "status" || c.type === "select") ?? null,
    [columns]
  );

  const dateColumn = useMemo(
    () => columns.find((c) => c.type === "date") ?? null,
    [columns]
  );

  if (!databaseId && !db) {
    return (
      <div className="rounded-xl border border-dashed border-border-strong bg-surface/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-fg-default">
              {initialTitle || "Structured Database"}
            </div>
            <div className="text-xs text-fg-muted">
              Create an inline Table, Board, and Calendar database inside this page.
            </div>
          </div>
          <Button size="sm" disabled={creatingDb} onClick={() => void handleInitializeDatabase()}>
            {creatingDb ? (
              <span className="inline-flex items-center gap-1.5">
                <FastSpinner className="h-3.5 w-3.5" />
                Creating...
              </span>
            ) : (
              "Initialize Database"
            )}
          </Button>
        </div>
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-1.5 text-xs text-status-error"
          >
            {error}
          </div>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-2 rounded-xl border border-border-subtle bg-surface p-4">
        <ShimmerSkeleton className="h-6 w-48 rounded" />
        <ShimmerSkeleton className="h-24 w-full rounded-lg" />
      </div>
    );
  }

  const viewModes = ["table", "board", "calendar"] as const;

  return (
    <div className="rounded-xl border border-border-subtle bg-surface/90 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Table2 className="h-4 w-4 text-brand-primary" />
          <span className="text-sm font-semibold text-fg-default">
            {db?.title ?? initialTitle}
          </span>
          <span className="rounded bg-elevated px-1.5 py-0.5 text-[11px] text-fg-subtle">
            {rows.length} {rows.length === 1 ? "row" : "rows"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Database view mode"
            onKeyDown={(e) => {
              const idx = viewModes.indexOf(viewMode);
              if (e.key === "ArrowRight") {
                e.preventDefault();
                setViewMode(viewModes[(idx + 1) % viewModes.length]!);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                setViewMode(viewModes[(idx - 1 + viewModes.length) % viewModes.length]!);
              }
            }}
            className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5"
          >
            {(
              [
                { id: "table", label: "Table", icon: Table2 },
                { id: "board", label: "Board", icon: Kanban },
                { id: "calendar", label: "Calendar", icon: Calendar },
              ] as const
            ).map((v) => {
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  id={`${baseId}-tab-${v.id}`}
                  type="button"
                  role="tab"
                  aria-selected={viewMode === v.id}
                  aria-controls={`${baseId}-panel-${v.id}`}
                  onClick={() => setViewMode(v.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${FOCUS_RING_CLASS} ${
                    viewMode === v.id
                      ? "bg-surface text-fg-default shadow-xs"
                      : "text-fg-muted hover:text-fg-default"
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {v.label}
                </button>
              );
            })}
          </div>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEngineeringOpen(true)}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            Import Engineering
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={addingRow}
            onClick={() => void handleAddRow()}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            {addingRow ? <FastSpinner className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            Add Row
          </Button>
        </div>
      </div>

      <EngineeringContextDrawer
        open={engineeringOpen}
        onClose={() => setEngineeringOpen(false)}
        title="Import Engineering Item to Database"
        subtitle="Add a synced GitHub, GitLab, Linear, Jira, Figma, Sentry, or PostHog item as a structured row."
        actionLabel="Add to Database"
        onAction={handleImportEngineeringRow}
      />

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-1.5 text-xs text-status-error"
        >
          {error}
        </div>
      )}

      {viewMode === "table" && (
        <div
          id={`${baseId}-panel-table`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-table`}
          className="overflow-x-auto rounded-lg border border-border-subtle"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border-subtle bg-elevated/70 text-fg-muted">
                {columns.map((col) => (
                  <th key={col.id} className="px-3 py-2 font-medium">
                    {col.name}
                  </th>
                ))}
                <th className="w-10 px-2 py-2" aria-label="Row actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + 1}
                    className="px-3 py-6 text-center text-xs text-fg-subtle"
                  >
                    No rows yet. Click &ldquo;Add Row&rdquo; to get started.
                  </td>
                </tr>
              ) : (
                rows.map((row, rowIdx) => {
                  const rowTitle = String(
                    row.cells[columns[0]?.id ?? "title"] ?? `Row ${rowIdx + 1}`
                  );
                  return (
                    <tr key={row.id} className="hover:bg-elevated/40">
                      {columns.map((col) => {
                        const val = row.cells[col.id];
                        return (
                          <td key={col.id} className="px-2.5 py-1.5">
                            {col.type === "checkbox" ? (
                              <input
                                type="checkbox"
                                checked={Boolean(val)}
                                aria-label={`${col.name} for ${rowTitle}`}
                                onChange={(e) =>
                                  handleUpdateCell(row.id, col.id, e.target.checked)
                                }
                                className={`h-3.5 w-3.5 rounded border-border-strong ${FOCUS_RING_CLASS}`}
                              />
                            ) : col.type === "select" || col.type === "status" ? (
                              <select
                                value={typeof val === "string" ? val : ""}
                                aria-label={`${col.name} for ${rowTitle}`}
                                onChange={(e) =>
                                  handleUpdateCell(row.id, col.id, e.target.value)
                                }
                                className={`rounded border border-border-subtle bg-elevated px-2 py-1 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
                              >
                                <option value="" className={OPTION_CLASS}>
                                  —
                                </option>
                                {(col.options ?? []).map((opt) => (
                                  <option key={opt} value={opt} className={OPTION_CLASS}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : col.type === "date" ? (
                              <input
                                type="date"
                                value={typeof val === "string" ? val : ""}
                                aria-label={`${col.name} for ${rowTitle}`}
                                onChange={(e) =>
                                  handleUpdateCell(row.id, col.id, e.target.value)
                                }
                                className={`rounded border border-border-subtle bg-elevated px-2 py-1 text-xs text-fg-default [color-scheme:light] dark:[color-scheme:dark] ${FOCUS_RING_CLASS}`}
                              />
                            ) : (
                              <input
                                type={col.type === "number" ? "number" : "text"}
                                value={val === null || val === undefined ? "" : String(val)}
                                aria-label={`${col.name} for ${rowTitle}`}
                                onChange={(e) => {
                                  if (col.type === "number") {
                                    if (e.target.value === "") {
                                      handleUpdateCell(row.id, col.id, null, 450);
                                    } else {
                                      const n = Number(e.target.value);
                                      if (Number.isFinite(n)) {
                                        handleUpdateCell(row.id, col.id, n, 450);
                                      }
                                    }
                                  } else {
                                    handleUpdateCell(row.id, col.id, e.target.value, 450);
                                  }
                                }}
                                onBlur={() => handleFlushRow(row.id)}
                                className={`w-full min-w-28 rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-fg-default hover:border-border-subtle focus:border-brand-primary focus:bg-elevated ${FOCUS_RING_CLASS}`}
                              />
                            )}
                          </td>
                        );
                      })}
                      <td className="px-2 py-1.5 text-right">
                        <HoldButton
                          onConfirm={() => void handleDeleteRow(row.id)}
                          title="Hold to delete row"
                          aria-label={`Hold to delete ${rowTitle}`}
                          className={`inline-flex rounded p-1 text-fg-subtle hover:bg-status-error/10 hover:text-status-error ${FOCUS_RING_CLASS}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </HoldButton>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {viewMode === "board" && (
        <div
          id={`${baseId}-panel-board`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-board`}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-4"
        >
          {(() => {
            const colId = statusColumn?.id ?? "status";
            const options = statusColumn?.options ?? ["Not Started", "In Progress", "Done"];
            const optionSet = new Set(options);
            const unassignedRows = rows.filter(
              (r) => !optionSet.has(String(r.cells[colId] ?? ""))
            );
            const groups = [
              ...options.map((g) => ({
                label: g,
                items: rows.filter((r) => String(r.cells[colId] ?? "") === g),
              })),
              ...(unassignedRows.length > 0
                ? [{ label: "Unassigned", items: unassignedRows }]
                : []),
            ];

            return groups.map((group) => (
              <div
                key={group.label}
                className="rounded-lg border border-border-subtle bg-elevated/50 p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-fg-muted">
                  <span>{group.label}</span>
                  <span>{group.items.length}</span>
                </div>
                {group.items.map((row) => {
                  const rowTitle = String(
                    row.cells[columns[0]?.id ?? "title"] ?? "Untitled"
                  );
                  return (
                    <div
                      key={row.id}
                      className="rounded-md border border-border-subtle bg-surface p-2 text-xs text-fg-default space-y-1.5"
                    >
                      <div className="font-medium">{rowTitle}</div>
                      <select
                        value={String(row.cells[colId] ?? "")}
                        aria-label={`Move ${rowTitle} status`}
                        onChange={(e) =>
                          handleUpdateCell(row.id, colId, e.target.value)
                        }
                        className={`w-full rounded border border-border-subtle bg-elevated px-1.5 py-1 text-[11px] text-fg-default ${FOCUS_RING_CLASS}`}
                      >
                        <option value="" className={OPTION_CLASS}>
                          —
                        </option>
                        {options.map((opt) => (
                          <option key={opt} value={opt} className={OPTION_CLASS}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            ));
          })()}
        </div>
      )}

      {viewMode === "calendar" && (
        <div
          id={`${baseId}-panel-calendar`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-calendar`}
          className="space-y-1.5 rounded-lg border border-border-subtle bg-elevated/40 p-3"
        >
          {rows
            .slice()
            .sort((a, b) => {
              const dA = String(a.cells[dateColumn?.id ?? "due_date"] ?? "9999-12-31");
              const dB = String(b.cells[dateColumn?.id ?? "due_date"] ?? "9999-12-31");
              return dA.localeCompare(dB);
            })
            .map((row) => {
              const dateVal = String(row.cells[dateColumn?.id ?? "due_date"] ?? "");
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between rounded-md border border-border-subtle bg-surface px-3 py-2 text-xs"
                >
                  <span className="font-medium text-fg-default">
                    {String(row.cells[columns[0]?.id ?? "title"] ?? "Untitled")}
                  </span>
                  <span className="text-fg-muted">
                    {dateVal || "No date scheduled"}
                  </span>
                </div>
              );
            })}
          {rows.length === 0 && (
            <p className="py-4 text-center text-xs text-fg-subtle">
              No dated rows yet.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
