"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  Clock,
  Copy,
  FileText,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import { IndeterminateBar, ScrollReveal, ShimmerSkeleton, TabTransition } from "@/components/motion";
import { PageBlockEditor } from "./PageBlockEditor";
import type { KnowledgeFolder, KnowledgeLocation, KnowledgePage } from "./types";

interface KnowledgeBrowserViewProps {
  location: KnowledgeLocation;
  folders: KnowledgeFolder[];
  pages: KnowledgePage[];
  onNavigate: (loc: KnowledgeLocation) => void;
  onOpenCommandPalette: () => void;
  onToggleStar: (pageId: string) => void;
  onOpenCreateFolder: (parentId: string | null) => void;
  onOpenCreatePage: (folderId: string) => void;
  onOpenRename: (target: { kind: "folder" | "page"; id: string; currentName: string }) => void;
  onOpenMovePage: (pageId: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onDeletePage: (pageId: string) => void;
  onSavePageContent: (
    pageId: string,
    updates: { title?: string; content?: string; excerpt?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  onHydratePageContent: (pageId: string, content: string) => void;
  onUpdatePageMeta?: (
    pageId: string,
    patch: {
      icon?: string | null;
      coverUrl?: string | null;
      visibility?: "workspace" | "owner_only";
      verifiedAt?: string | null;
      verifiedUntil?: string | null;
    }
  ) => void;
}

function GlossyFolderIcon({ idSuffix }: { idSuffix: string }) {
  const gradId = `folder-grad-${idSuffix.replace(/[^a-zA-Z0-9]/g, "")}`;
  const tabGradId = `folder-tab-${idSuffix.replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg viewBox="0 0 80 64" className="h-14 w-16 drop-shadow-sm" fill="none">
      <defs>
        <linearGradient id={tabGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="100%" stopColor="#3b82f6" />
        </linearGradient>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="45%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      {/* Back tab */}
      <path
        d="M8 14C8 10.6863 10.6863 8 14 8H28.5C30.6 8 32.5 9.1 33.6 10.8L36 14.5H66C69.3137 14.5 72 17.1863 72 20.5V48C72 51.3137 69.3137 54 66 54H14C10.6863 54 8 51.3137 8 48V14Z"
        fill={`url(#${tabGradId})`}
      />
      {/* Paper sheet peek */}
      <rect
        x="13"
        y="16"
        width="54"
        height="10"
        rx="3"
        fill="white"
        fillOpacity="0.65"
        className="transition-transform duration-200 ease-out group-hover:-translate-y-1"
      />
      {/* Front pocket */}
      <rect
        x="8"
        y="20"
        width="64"
        height="34"
        rx="7"
        fill={`url(#${gradId})`}
      />
      {/* Top glossy highlight */}
      <path
        d="M15 21H65"
        stroke="white"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {/* Subtle watermark emblem */}
      <circle cx="19" cy="43" r="4" fill="white" fillOpacity="0.22" />
    </svg>
  );
}

interface PagePreviewBlock {
  kind: "heading" | "bullet" | "paragraph";
  text: string;
}

function parsePagePreviewBlocks(page: KnowledgePage): PagePreviewBlock[] {
  const raw = (page.content && page.content.trim().length > 0
    ? page.content
    : `# ${page.title}\n\n${page.excerpt}`
  ).replace(/\r\n/g, "\n");

  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const blocks: PagePreviewBlock[] = [];
  for (const line of lines) {
    if (blocks.length >= 4) break;
    if (/^#{1,3}\s+/.test(line)) {
      blocks.push({ kind: "heading", text: line.replace(/^#{1,3}\s+/, "") });
    } else if (/^[-*]\s+(\[[ xX]\]\s+)?/.test(line)) {
      blocks.push({
        kind: "bullet",
        text: line.replace(/^[-*]\s+(\[[ xX]\]\s+)?/, ""),
      });
    } else {
      blocks.push({ kind: "paragraph", text: line.replace(/[*_`~]/g, "") });
    }
  }

  return blocks;
}

export function KnowledgeBrowserView({
  location,
  folders,
  pages,
  onNavigate,
  onToggleStar,
  onOpenCreateFolder,
  onOpenCreatePage,
  onOpenRename,
  onOpenMovePage,
  onDeleteFolder,
  onDeletePage,
  onSavePageContent,
  onHydratePageContent,
  onUpdatePageMeta,
}: KnowledgeBrowserViewProps) {
  const [loadingPageId, setLoadingPageId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "grid">("grid");
  const [sortMode, setSortMode] = useState<"edited" | "title">("edited");
  const [pendingDelete, setPendingDelete] = useState<{
    kind: "folder" | "page";
    id: string;
    name: string;
  } | null>(null);
  const [recentPageIds, setRecentPageIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("kogsync_recent_page_ids");
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  const currentFolder =
    location.kind === "folder" ? folderMap.get(location.folderId) ?? null : null;
  const currentPage =
    location.kind === "page" ? pages.find((p) => p.id === location.pageId) ?? null : null;

  const locationKey =
    location.kind === "folder"
      ? `folder:${location.folderId}`
      : location.kind === "page"
        ? `page:${location.pageId}`
        : "root";

  useEffect(() => {
    if (location.kind === "page") {
      setRecentPageIds((prev) => {
        const next = [location.pageId, ...prev.filter((id) => id !== location.pageId)].slice(0, 12);
        try {
          localStorage.setItem("kogsync_recent_page_ids", JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    }
  }, [locationKey, location]);

  const handleCopyLink = async (id: string, kind: "folder" | "page") => {
    const url = `${window.location.origin}/dashboard#${kind}/${id}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard may be unavailable
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  // Keyboard navigation
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Backspace" && location.kind === "folder" && currentFolder?.parentId) {
        e.preventDefault();
        onNavigate({ kind: "folder", folderId: currentFolder.parentId });
      } else if (e.key === "Backspace" && location.kind === "page" && currentPage) {
        e.preventDefault();
        onNavigate({ kind: "folder", folderId: currentPage.folderId });
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [location.kind, currentFolder, currentPage, onNavigate]);

  const getFolderStats = (folderId: string) => {
    const subCount = folders.filter((f) => f.parentId === folderId).length;
    const pageCount = pages.filter((p) => p.folderId === folderId).length;
    return { totalItems: subCount + pageCount, pageCount };
  };

  useEffect(() => {
    if (!currentPage || currentPage.content !== undefined) return;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      currentPage.id
    );
    if (!isUuid) {
      onHydratePageContent(
        currentPage.id,
        `# ${currentPage.title}\n\n${currentPage.excerpt || ""}`.trim()
      );
      return;
    }

    let active = true;
    setLoadingPageId(currentPage.id);
    void fetch(`/api/knowledge/pages/${currentPage.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { page?: { content?: string } } | null) => {
        if (!active) return;
        const loaded =
          typeof data?.page?.content === "string"
            ? data.page.content
            : `# ${currentPage.title}\n\n${currentPage.excerpt || ""}`.trim();
        onHydratePageContent(currentPage.id, loaded);
      })
      .catch(() => {
        if (!active) return;
        onHydratePageContent(
          currentPage.id,
          `# ${currentPage.title}\n\n${currentPage.excerpt || ""}`.trim()
        );
      })
      .finally(() => {
        if (active) setLoadingPageId((prev) => (prev === currentPage.id ? null : prev));
      });

    return () => {
      active = false;
    };
  }, [currentPage, onHydratePageContent]);

  // Page reader view
  if (location.kind === "page") {
    if (!currentPage) {
      return (
        <div className="w-full px-6 py-10 md:px-8">
          <div className="rounded-xl border border-dashed border-border-strong p-10 text-center">
            <p className="text-sm font-semibold text-fg-default">Page not found</p>
            <button
              type="button"
              onClick={() => onNavigate({ kind: "root" })}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-fg-default hover:border-border-strong transition cursor-pointer"
            >
              Back to Pages
            </button>
          </div>
        </div>
      );
    }

    const parentFolder = folderMap.get(currentPage.folderId);

    return (
      <TabTransition transitionKey={locationKey} className="w-full px-6 py-6 md:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              parentFolder
                ? onNavigate({ kind: "folder", folderId: parentFolder.id })
                : onNavigate({ kind: "root" })
            }
          >
            <ArrowLeft strokeWidth={1.5} />
            <span>Back to {parentFolder?.name ?? "Pages"}</span>
          </Button>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onToggleStar(currentPage.id)}
              className={currentPage.starred ? "text-amber-400 border-amber-500/30" : undefined}
            >
              <Star
                strokeWidth={1.5}
                className={currentPage.starred ? "fill-current" : undefined}
              />
              <span>{currentPage.starred ? "Favorited" : "Favorite"}</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onOpenMovePage(currentPage.id)}
            >
              <FolderInput strokeWidth={1.5} />
              <span>Move</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleCopyLink(currentPage.id, "page")}
            >
              {copiedId === currentPage.id ? (
                <Check strokeWidth={1.5} className="text-emerald-500" />
              ) : (
                <Copy strokeWidth={1.5} />
              )}
              <span>{copiedId === currentPage.id ? "Copied" : "Copy link"}</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setPendingDelete({
                  kind: "page",
                  id: currentPage.id,
                  name: currentPage.title,
                })
              }
              className="text-status-error hover:border-status-error/40"
              aria-label="Delete page"
              title="Delete page"
            >
              <Trash2 strokeWidth={1.5} />
            </Button>
          </div>
        </div>

        {loadingPageId === currentPage.id && currentPage.content === undefined ? (
          <div className="mx-auto w-[90%] max-w-5xl space-y-4 py-4">
            <IndeterminateBar />
            <ShimmerSkeleton className="h-10 w-2/3 rounded-xl border border-border-subtle bg-elevated" />
            <ShimmerSkeleton className="h-44 rounded-xl border border-border-subtle bg-elevated" />
          </div>
        ) : (
          <PageBlockEditor
            page={currentPage}
            allPages={pages}
            onNavigatePage={(pageId) => onNavigate({ kind: "page", pageId })}
            onSavePage={onSavePageContent}
            onUpdatePageMeta={(patch) => onUpdatePageMeta?.(currentPage.id, patch)}
          />
        )}
      </TabTransition>
    );
  }

  // Compute view state & items (TopBar already renders the active title/breadcrumbs)
  const isRootView = location.kind === "root";
  const isFolderView = location.kind === "folder" && currentFolder !== null;

  let visibleSubfolders: KnowledgeFolder[] = [];
  let basePages: KnowledgePage[] = [];

  if (isRootView) {
    visibleSubfolders = folders.filter((f) => f.parentId === null);
    const recentRank = new Map(recentPageIds.map((id, idx) => [id, idx]));
    if (recentPageIds.length > 0) {
      const relevant = pages.filter((p) => p.starred || recentRank.has(p.id));
      basePages = relevant.length > 0 ? relevant : pages.slice(0, 6);
    } else {
      basePages = pages.slice(0, 6);
    }
  } else if (currentFolder) {
    visibleSubfolders = folders.filter((f) => f.parentId === currentFolder.id);
    basePages = pages.filter((p) => p.folderId === currentFolder.id);
  }

  const recentRank = new Map(recentPageIds.map((id, idx) => [id, idx]));
  const sortedPages = [...basePages].sort((a, b) => {
    // Favorites always appear first
    if (a.starred !== b.starred) return a.starred ? -1 : 1;
    if (sortMode === "title") return a.title.localeCompare(b.title);
    const ra = recentRank.get(a.id);
    const rb = recentRank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.updatedOrder - b.updatedOrder;
  });

  const defaultNewPageFolderId = currentFolder?.id ?? folders[0]?.id ?? "general";

  return (
    <div
      key={locationKey}
      ref={containerRef}
      className="w-full px-6 py-6 md:px-8 space-y-6 kogsync-tab-enter"
    >
      {/* Top Controls Row: Back (in folder) + List/Grid Switcher | Folder + New Page */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {isFolderView && currentFolder && (
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={() =>
                currentFolder.parentId
                  ? onNavigate({ kind: "folder", folderId: currentFolder.parentId })
                  : onNavigate({ kind: "root" })
              }
              title="Back"
              aria-label="Back"
            >
              <ArrowLeft strokeWidth={1.5} />
            </Button>
          )}

          {/* List / Grid Icon Switcher */}
          <div className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-border-subtle bg-elevated p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-label="List view"
              title="List view"
              className={`inline-flex h-6.5 w-6.5 items-center justify-center rounded-md transition cursor-pointer ${
                viewMode === "list"
                  ? "bg-surface text-fg-default shadow-xs"
                  : "text-fg-muted hover:text-fg-default"
              }`}
            >
              <List strokeWidth={1.5} className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-label="Grid view"
              title="Grid view"
              className={`inline-flex h-6.5 w-6.5 items-center justify-center rounded-md transition cursor-pointer ${
                viewMode === "grid"
                  ? "bg-surface text-fg-default shadow-xs"
                  : "text-fg-muted hover:text-fg-default"
              }`}
            >
              <LayoutGrid strokeWidth={1.5} className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Right Controls: Folder + New Page */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenCreateFolder(currentFolder ? currentFolder.id : null)}
          >
            <FolderPlus strokeWidth={1.5} className="text-fg-subtle" />
            <span>Folder</span>
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onOpenCreatePage(defaultNewPageFolderId)}
          >
            <Plus strokeWidth={1.75} />
            <span>New Page</span>
          </Button>
        </div>
      </div>

      {/* Recent / Subfolders Tactile Glossy Blue Folder Cards */}
      {visibleSubfolders.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold text-fg-default">
              {isRootView ? "Recent" : "Folders"}
            </h2>
            <span className="font-mono text-xs text-fg-subtle">
              {visibleSubfolders.length}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
            {visibleSubfolders.map((folder, idx) => {
              const { totalItems } = getFolderStats(folder.id);
              return (
                <ScrollReveal key={folder.id} delayMs={(idx % 5) * 40}>
                <div
                  onClick={() => onNavigate({ kind: "folder", folderId: folder.id })}
                  className="surface-card group relative flex flex-col items-center rounded-2xl border border-border-subtle hover:border-border-strong p-4 pt-8 pb-4 text-center transition duration-200 hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer"
                >

                  {/* Top-right context menu */}
                  <div
                    className="absolute right-2.5 top-2.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Actions for ${folder.name}`}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-fg-default cursor-pointer"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() =>
                            onOpenRename({
                              kind: "folder",
                              id: folder.id,
                              currentName: folder.name,
                            })
                          }
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Rename</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleCopyLink(folder.id, "folder")}>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy link</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-rose-500 focus:text-rose-500"
                          onSelect={() =>
                            setPendingDelete({
                              kind: "folder",
                              id: folder.id,
                              name: folder.name,
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {/* Glossy 3D Folder Artwork */}
                  <div className="mb-3 transition-transform duration-150 group-hover:scale-105">
                    <GlossyFolderIcon idSuffix={folder.id} />
                  </div>

                  <div className="w-full truncate text-[13px] font-semibold text-fg-default">
                    {folder.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-subtle">
                    {totalItems} {totalItems === 1 ? "Page" : "Pages"} · {folder.updatedAt}
                  </div>
                </div>
                </ScrollReveal>
              );
            })}
          </div>
        </section>
      )}

      {/* Pages Section: List View (Table) or Grid View */}
      {sortedPages.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-strong p-10 text-center">
          <FileText strokeWidth={1.5} className="mx-auto h-6 w-6 text-fg-subtle mb-2" />
          <p className="text-sm font-medium text-fg-default">No matching pages</p>
          <p className="mt-1 text-xs text-fg-muted">
            Create a new page or adjust your search filter.
          </p>
        </div>
      ) : viewMode === "list" ? (
        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface/40">
          {/* Table Header */}
          <div className="grid grid-cols-12 items-center border-b border-border-subtle px-4 py-2.5 text-[11px] font-medium text-fg-subtle">
            <div className="col-span-6 sm:col-span-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSortMode("title")}
                className="inline-flex items-center gap-1 hover:text-fg-default cursor-pointer"
              >
                <span>File name</span>
                <ArrowUpDown className="h-3 w-3" />
              </button>
            </div>

            <div className="col-span-3 hidden sm:flex items-center">
              <button
                type="button"
                onClick={() => setSortMode("edited")}
                className="inline-flex items-center gap-1 hover:text-fg-default cursor-pointer"
              >
                <span>Date updated</span>
                <ArrowUpDown className="h-3 w-3" />
              </button>
            </div>

            <div className="col-span-6 sm:col-span-3 flex items-center justify-between">
              <span>Folder</span>
              <span className="sr-only">Actions</span>
            </div>
          </div>

          {/* Table Rows */}
          <div className="divide-y divide-border-subtle/60">
            {sortedPages.map((page, idx) => {
              const folderName = folderMap.get(page.folderId)?.name ?? "Workspace";

              return (
                <ScrollReveal key={page.id} delayMs={Math.min(idx * 25, 175)}>
                <div
                  onClick={() => onNavigate({ kind: "page", pageId: page.id })}
                  className="group grid grid-cols-12 items-center px-4 py-3 text-xs hover:bg-elevated/70 transition cursor-pointer"
                >
                  <div className="col-span-6 sm:col-span-6 flex items-center gap-2.5 min-w-0 pr-3">
                    <FileText strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                    <span className="truncate text-[13px] font-medium text-fg-default group-hover:text-brand-primary transition">
                      {page.title}
                    </span>
                  </div>

                  <div className="col-span-3 hidden sm:flex items-center gap-1.5 text-[12px] text-fg-muted">
                    <Clock className="h-3 w-3 text-fg-subtle shrink-0" />
                    <span>{page.updatedAt}</span>
                  </div>

                  <div className="col-span-6 sm:col-span-3 flex items-center justify-between gap-2 min-w-0">
                    <span className="truncate text-[12px] text-fg-muted">{folderName}</span>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={page.starred ? "Remove favorite" : "Favorite"}
                        onClick={() => onToggleStar(page.id)}
                        className={`flex h-6 w-6 items-center justify-center rounded-md transition cursor-pointer ${
                          page.starred
                            ? "text-amber-400"
                            : "text-fg-subtle opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-fg-default"
                        }`}
                      >
                        <Star
                          strokeWidth={1.5}
                          className={`h-3.5 w-3.5 ${page.starred ? "fill-current" : ""}`}
                        />
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Actions for ${page.title}`}
                            className="flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-surface hover:text-fg-default transition cursor-pointer"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() =>
                              onOpenRename({
                                kind: "page",
                                id: page.id,
                                currentName: page.title,
                              })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Rename</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => onOpenMovePage(page.id)}>
                            <FolderInput className="h-3.5 w-3.5" />
                            <span>Move to folder</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleCopyLink(page.id, "page")}>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy link</span>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-rose-500 focus:text-rose-500"
                            onSelect={() =>
                              setPendingDelete({
                                kind: "page",
                                id: page.id,
                                name: page.title,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </div>
                </ScrollReveal>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sortedPages.map((page, idx) => {
            const folderName = folderMap.get(page.folderId)?.name ?? "Workspace";
            const previewBlocks = parsePagePreviewBlocks(page);

            return (
              <ScrollReveal key={page.id} delayMs={(idx % 6) * 35}>
              <div
                onClick={() => onNavigate({ kind: "page", pageId: page.id })}
                className="surface-card group relative flex flex-col overflow-hidden rounded-2xl border border-border-subtle hover:border-border-strong transition duration-200 hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer"
              >
                {/* Page Content Preview */}
                <div className="relative h-36 w-full overflow-hidden border-b border-border-subtle/60 px-4 pt-4 pb-3">
                  {/* Direct Page Content Preview */}
                  <div className="space-y-1.5 select-none">
                    {previewBlocks.map((block, bIdx) => {
                      if (block.kind === "heading") {
                        return (
                          <p
                            key={bIdx}
                            className="truncate text-[11px] font-semibold tracking-tight text-fg-default"
                          >
                            {block.text}
                          </p>
                        );
                      }
                      if (block.kind === "bullet") {
                        return (
                          <div
                            key={bIdx}
                            className="flex items-start gap-1.5 text-[10px] leading-[1.45] text-fg-muted"
                          >
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-fg-subtle/70" />
                            <span className="line-clamp-1">{block.text}</span>
                          </div>
                        );
                      }
                      return (
                        <p
                          key={bIdx}
                          className="text-[10px] leading-[1.5] text-fg-muted line-clamp-4"
                        >
                          {block.text}
                        </p>
                      );
                    })}
                  </div>
                </div>

                {/* Card Footer Metadata */}
                <div className="flex flex-col justify-between px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold text-fg-default group-hover:text-brand-primary transition line-clamp-1">
                      {page.title}
                    </h3>

                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={page.starred ? "Remove favorite" : "Favorite"}
                        onClick={() => onToggleStar(page.id)}
                        className={`flex h-6 w-6 items-center justify-center rounded-md transition cursor-pointer ${
                          page.starred
                            ? "text-amber-400 opacity-100"
                            : "text-fg-subtle opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-fg-default"
                        }`}
                      >
                        <Star
                          strokeWidth={1.5}
                          className={`h-3.5 w-3.5 ${page.starred ? "fill-current" : ""}`}
                        />
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Actions for ${page.title}`}
                            className="flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-elevated hover:text-fg-default transition cursor-pointer"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() =>
                              onOpenRename({
                                kind: "page",
                                id: page.id,
                                currentName: page.title,
                              })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Rename</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => onOpenMovePage(page.id)}>
                            <FolderInput className="h-3.5 w-3.5" />
                            <span>Move to folder</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleCopyLink(page.id, "page")}>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy link</span>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-rose-500 focus:text-rose-500"
                            onSelect={() =>
                              setPendingDelete({
                                kind: "page",
                                id: page.id,
                                name: page.title,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-fg-subtle">
                    <span className="truncate">{folderName}</span>
                    <span className="shrink-0 font-mono tabular-nums text-[10.5px]">
                      {page.updatedAt}
                    </span>
                  </div>
                </div>
              </div>
              </ScrollReveal>
            );
          })}
        </div>
      )}

      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Delete {pendingDelete?.kind === "folder" ? "folder" : "page"}
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete{" "}
              <span className="font-medium text-fg-default">
                {pendingDelete?.name}
              </span>
              ? Hold the button below to confirm.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setPendingDelete(null)}
            >
              Cancel
            </Button>
            <HoldButton
              type="button"
              title="Hold to confirm deletion"
              onConfirm={() => {
                if (!pendingDelete) return;
                if (pendingDelete.kind === "folder") {
                  onDeleteFolder(pendingDelete.id);
                } else {
                  onDeletePage(pendingDelete.id);
                }
                setPendingDelete(null);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hold to delete</span>
            </HoldButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
