"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Building2,
  CalendarOff,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import { FastSpinner } from "@/components/motion";
import {
  DEFAULT_WORKSPACE_ROOMS,
  type AvailabilityBlockType,
  type WorkspaceAvailabilityBlock,
} from "@/lib/emails/stage4";

const OPTION_CLASS = "bg-surface text-fg-default";
const FOCUS_RING_CLASS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary";

export function TeamAvailabilityHeader() {
  const [blocks, setBlocks] = useState<WorkspaceAvailabilityBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [blockType, setBlockType] = useState<AvailabilityBlockType>("pto");
  const [title, setTitle] = useState("");
  const [roomName, setRoomName] = useState<string>(DEFAULT_WORKSPACE_ROOMS[0]);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const headingId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const typeSelectId = useId();
  const titleInputId = useId();
  const roomSelectId = useId();
  const startDateId = useId();
  const endDateId = useId();

  const loadBlocks = useCallback(async () => {
    setLoading(true);
    try {
      const now = new Date();
      const start = new Date(now.getTime() - 24 * 3_600_000).toISOString();
      const end = new Date(now.getTime() + 14 * 86_400_000).toISOString();
      const res = await fetch(
        `/api/calendar/availability?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setBlocks(Array.isArray(data.blocks) ? data.blocks : []);
      }
    } catch {
      // Non-blocking header widget
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBlocks();
  }, [loadBlocks]);

  useEffect(() => {
    if (!modalOpen) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prev?.focus?.();
    };
  }, [modalOpen]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    if (endDate < startDate) {
      setError("End date must be on or after start date");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const startAt = `${startDate}T09:00:00.000Z`;
      const endAt = `${endDate}T17:00:00.000Z`;
      const res = await fetch("/api/calendar/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          blockType,
          title: title.trim(),
          roomName: blockType === "room_booking" ? roomName : null,
          startAt,
          endAt,
          allDay: blockType === "pto" || blockType === "ooo",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save availability");
      if (data.block) {
        setBlocks((prev) => [...prev, data.block as WorkspaceAvailabilityBlock]);
      }
      setTitle("");
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save availability");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/calendar/availability?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(typeof data.error === "string" ? data.error : "Failed to delete availability block");
        return;
      }
      setBlocks((prev) => prev.filter((b) => b.id !== id));
    } catch {
      setError("Failed to delete availability block");
    }
  };

  const nowMs = Date.now();
  const ptoBlocks = blocks.filter(
    (b) => (b.block_type === "pto" || b.block_type === "ooo") && Date.parse(b.end_at) >= nowMs
  );
  const roomBookings = blocks.filter(
    (b) => b.block_type === "room_booking" && Date.parse(b.end_at) >= nowMs
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface/80 px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-medium text-fg-default">
            <Users className="h-3.5 w-3.5 text-brand-primary" />
            Team &amp; Rooms
          </span>

          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-fg-subtle">
              <FastSpinner className="h-3 w-3" />
              Loading availability...
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1 text-fg-muted">
                <CalendarOff className="h-3.5 w-3.5 text-amber-500" />
                {ptoBlocks.length === 0
                  ? "Everyone available"
                  : `${ptoBlocks.length} OOO / PTO`}
              </span>
              <span className="inline-flex items-center gap-1 text-fg-muted">
                <Building2 className="h-3.5 w-3.5 text-sky-500" />
                {roomBookings.length === 0
                  ? `${DEFAULT_WORKSPACE_ROOMS.length} rooms open`
                  : `${roomBookings.length} room booking${roomBookings.length === 1 ? "" : "s"}`}
              </span>
            </>
          )}

          {blocks.slice(0, 3).map((b) => (
            <span
              key={b.id}
              className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-[11px] text-fg-default"
            >
              <span className="truncate max-w-32">
                {b.room_name ? `${b.room_name}: ` : ""}
                {b.title}
              </span>
              <HoldButton
                onConfirm={() => void handleDelete(b.id)}
                title="Hold to remove"
                aria-label={`Remove ${b.title}`}
                className="text-fg-subtle hover:text-status-error"
              >
                <Trash2 className="h-2.5 w-2.5" />
              </HoldButton>
            </span>
          ))}
        </div>

        <Button
          size="sm"
          variant="secondary"
          onClick={() => setModalOpen(true)}
          className="h-7 gap-1 px-2.5 text-xs"
        >
          <Plus className="h-3 w-3" />
          Set PTO / Book Room
        </Button>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby={headingId}
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 id={headingId} className="text-base font-semibold text-fg-default">
                Team Availability &amp; Room Booking
              </h2>
              <button
                ref={closeBtnRef}
                type="button"
                aria-label="Close availability modal"
                onClick={() => setModalOpen(false)}
                className={`rounded-lg p-1 text-fg-muted hover:bg-elevated hover:text-fg-default ${FOCUS_RING_CLASS}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor={typeSelectId} className="mb-1 block text-xs font-medium text-fg-muted">
                  Type
                </label>
                <select
                  id={typeSelectId}
                  value={blockType}
                  onChange={(e) => setBlockType(e.target.value as AvailabilityBlockType)}
                  className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
                >
                  <option value="pto" className={OPTION_CLASS}>
                    PTO / Vacation
                  </option>
                  <option value="ooo" className={OPTION_CLASS}>
                    Out of Office
                  </option>
                  <option value="room_booking" className={OPTION_CLASS}>
                    Room Booking
                  </option>
                  <option value="focus" className={OPTION_CLASS}>
                    Focus Block
                  </option>
                </select>
              </div>

              {blockType === "room_booking" && (
                <div>
                  <label htmlFor={roomSelectId} className="mb-1 block text-xs font-medium text-fg-muted">
                    Room
                  </label>
                  <select
                    id={roomSelectId}
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
                  >
                    {DEFAULT_WORKSPACE_ROOMS.map((room) => (
                      <option key={room} value={room} className={OPTION_CLASS}>
                        {room}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor={titleInputId} className="mb-1 block text-xs font-medium text-fg-muted">
                  Label / Reason
                </label>
                <input
                  id={titleInputId}
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    blockType === "room_booking" ? "Q4 Architecture Review" : "Out of office"
                  }
                  maxLength={180}
                  required
                  className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor={startDateId} className="mb-1 block text-xs font-medium text-fg-muted">
                    Start Date
                  </label>
                  <input
                    id={startDateId}
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    aria-label="Start date"
                    className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default [color-scheme:light] dark:[color-scheme:dark] ${FOCUS_RING_CLASS}`}
                  />
                </div>
                <div>
                  <label htmlFor={endDateId} className="mb-1 block text-xs font-medium text-fg-muted">
                    End Date
                  </label>
                  <input
                    id={endDateId}
                    type="date"
                    value={endDate}
                    min={startDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    aria-label="End date"
                    className={`w-full rounded-lg border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default [color-scheme:light] dark:[color-scheme:dark] ${FOCUS_RING_CLASS}`}
                  />
                </div>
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
              <Button type="button" variant="tertiary" size="sm" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting || !title.trim()}>
                {submitting ? (
                  <span className="inline-flex items-center gap-1.5">
                    <FastSpinner className="h-3.5 w-3.5" />
                    Saving...
                  </span>
                ) : (
                  "Save"
                )}
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
