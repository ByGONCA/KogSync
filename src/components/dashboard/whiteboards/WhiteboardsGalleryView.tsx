"use client";

import React, { useMemo, useState } from "react";
import {
  Copy,
  LayoutGrid,
  LayoutTemplate,
  List,
  MoreHorizontal,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FastSpinner, ScrollReveal, ShimmerSkeleton } from "@/components/motion";
import type { WhiteboardRecord } from "@/lib/whiteboards/types";
import { WhiteboardThumbnail } from "./WhiteboardThumbnail";

interface WhiteboardsGalleryViewProps {
  boards: WhiteboardRecord[];
  loading: boolean;
  creating: boolean;
  userInitials: string;
  migrationNotice?: string | null;
  onOpenBoard: (boardId: string) => void;
  onCreateBlank: () => void;
  onOpenTemplates: () => void;
  onToggleStar: (board: WhiteboardRecord) => void;
  onDuplicateBoard: (board: WhiteboardRecord) => void;
  onDeleteBoard: (boardId: string) => void;
}

function formatRelativeTime(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms) || ms < 60_000) return "Just now";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(iso).toLocaleDateString();
}

export function WhiteboardsGalleryView({
  boards,
  loading,
  creating,
  userInitials,
  migrationNotice,
  onOpenBoard,
  onCreateBlank,
  onOpenTemplates,
  onToggleStar,
  onDuplicateBoard,
  onDeleteBoard,
}: WhiteboardsGalleryViewProps) {
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [starredOnly, setStarredOnly] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return boards.filter((b) => {
      if (starredOnly && !b.starred) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
      );
    });
  }, [boards, search, starredOnly]);

  return (
    <ScrollReveal className="mx-auto flex w-[94%] max-w-7xl flex-col gap-5 py-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Grid / List toggle */}
          <div className="inline-flex items-center rounded-lg border border-border-subtle bg-surface/80 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-label="Grid view"
              className={`flex h-7 w-7 items-center justify-center rounded-md ${
                viewMode === "grid"
                  ? "bg-elevated text-fg-default shadow-xs"
                  : "text-fg-muted hover:text-fg-default"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-label="List view"
              className={`flex h-7 w-7 items-center justify-center rounded-md ${
                viewMode === "list"
                  ? "bg-elevated text-fg-default shadow-xs"
                  : "text-fg-muted hover:text-fg-default"
              }`}
            >
              <List className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>

          {/* Search input */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search boards"
              className="h-8 w-56 rounded-lg border border-border-subtle bg-surface/80 pl-8 pr-3 text-xs text-fg-default placeholder:text-fg-muted focus:border-border-strong focus:outline-none sm:w-64"
            />
          </div>

          <button
            type="button"
            onClick={() => setStarredOnly((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${
              starredOnly
                ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                : "border-border-subtle bg-surface/80 text-fg-muted hover:text-fg-default"
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${starredOnly ? "fill-current" : ""}`}
              strokeWidth={1.75}
            />
            <span>Starred</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onOpenTemplates}
          >
            <LayoutTemplate className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Templates</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={creating}
            onClick={onCreateBlank}
          >
            {creating ? (
              <FastSpinner className="h-3.5 w-3.5" />
            ) : (
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            )}
            <span>New board</span>
          </Button>
        </div>
      </div>

      {migrationNotice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300">
          {migrationNotice}
        </div>
      )}

      {/* Loading skeleton */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-border-subtle bg-surface/70"
            >
              <ShimmerSkeleton className="h-44 w-full rounded-none" />
              <div className="space-y-2 p-3.5">
                <ShimmerSkeleton className="h-3.5 w-2/3" />
                <ShimmerSkeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-subtle bg-surface/40 px-6 py-16 text-center">
          <h3 className="text-sm font-semibold text-fg-default">
            {search || starredOnly ? "No matching whiteboards" : "Create your first whiteboard"}
          </h3>
          <p className="mt-1.5 max-w-md text-xs text-fg-muted">
            Combine Miro-style frames and sticky notes with Excalidraw-style hand-drawn diagrams on an infinite canvas.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <Button type="button" variant="secondary" size="sm" onClick={onOpenTemplates}>
              <LayoutTemplate className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Browse Templates</span>
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={onCreateBlank}>
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>New board</span>
            </Button>
          </div>
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((board, idx) => (
            <ScrollReveal
              key={board.id}
              variant={(["up", "scale", "left"] as const)[idx % 3]}
              delayMs={(idx % 4) * 35}
            >
            <div
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface/80 shadow-xs transition-all hover:border-border-strong hover:shadow-md"
            >
              {/* Thumbnail */}
              <button
                type="button"
                onClick={() => onOpenBoard(board.id)}
                className="relative h-44 w-full cursor-pointer border-b border-border-subtle text-left focus:outline-none"
              >
                <WhiteboardThumbnail
                  elements={board.board_data.elements}
                  className="h-full w-full"
                />
              </button>

              {/* Star & Menu overlay */}
              <div className="absolute right-2.5 top-2.5 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <button
                  type="button"
                  onClick={() => onToggleStar(board)}
                  aria-label={board.starred ? "Unstar board" : "Star board"}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface/90 text-fg-muted shadow-xs hover:text-amber-500"
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      board.starred ? "fill-amber-400 text-amber-500" : ""
                    }`}
                    strokeWidth={1.75}
                  />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Board actions"
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface/90 text-fg-muted shadow-xs hover:text-fg-default"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem onClick={() => onDuplicateBoard(board)}>
                      <Copy className="mr-2 h-3.5 w-3.5" />
                      <span>Duplicate</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => onDeleteBoard(board.id)}
                      className="text-status-error focus:text-status-error"
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                      <span>Delete</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Card Footer */}
              <button
                type="button"
                onClick={() => onOpenBoard(board.id)}
                className="flex items-center justify-between gap-2 px-3.5 py-3 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold text-fg-default">
                      {board.title}
                    </span>
                    {board.starred && (
                      <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" />
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-fg-muted">
                    <span className="truncate">
                      {board.category || "Workspace board"}
                    </span>
                    <span>·</span>
                    <span className="shrink-0">{formatRelativeTime(board.updated_at)}</span>
                  </div>
                </div>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500/80 via-indigo-500/80 to-amber-400/80 text-[10px] font-semibold text-white">
                  {userInitials}
                </span>
              </button>
            </div>
            </ScrollReveal>
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface/80">
          {filtered.map((board, idx) => (
            <div
              key={board.id}
              className={`flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-elevated/50 ${
                idx > 0 ? "border-t border-border-subtle" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => onOpenBoard(board.id)}
                className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
              >
                <div className="h-11 w-16 shrink-0 overflow-hidden rounded-lg border border-border-subtle">
                  <WhiteboardThumbnail
                    elements={board.board_data.elements}
                    className="h-full w-full"
                    showDots={false}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-fg-default">
                    {board.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-muted">
                    {board.category || "Workspace board"} · {board.element_count} items
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-3">
                <span className="hidden text-[11px] text-fg-muted sm:inline">
                  {formatRelativeTime(board.updated_at)}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleStar(board)}
                  aria-label={board.starred ? "Unstar board" : "Star board"}
                  className="rounded-md p-1.5 text-fg-muted hover:text-amber-500"
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      board.starred ? "fill-amber-400 text-amber-500" : ""
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteBoard(board.id)}
                  aria-label="Delete board"
                  className="rounded-md p-1.5 text-fg-muted hover:text-status-error"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </ScrollReveal>
  );
}
