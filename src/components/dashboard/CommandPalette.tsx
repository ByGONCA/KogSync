"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
  CalendarDays,
  FileText,
  Folder,
  Inbox,
  LayoutDashboard,
  Mail,
  Moon,
  Orbit,
  Search,
  Settings,
  Sun,
  Zap,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import type { DashboardViewId } from "./types";
import type { KnowledgeFolder, KnowledgeLocation, KnowledgePage } from "./knowledge/types";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectView: (view: DashboardViewId) => void;
  folders?: KnowledgeFolder[];
  pages?: KnowledgePage[];
  onSelectKnowledge?: (loc: KnowledgeLocation) => void;
}

export function CommandPalette({
  open,
  onClose,
  onSelectView,
  folders = [],
  pages = [],
  onSelectKnowledge,
}: CommandPaletteProps) {
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const allItems = useMemo(() => {
    const folderMap = new Map(folders.map((f) => [f.id, f]));

    const knowledgeItems = onSelectKnowledge
      ? [
          ...pages.map((p) => ({
            id: `page-${p.id}`,
            label: p.title,
            hint: folderMap.get(p.folderId)?.name ?? "Page",
            icon: FileText,
            action: () => onSelectKnowledge({ kind: "page", pageId: p.id }),
          })),
          ...folders.map((f) => ({
            id: `folder-${f.id}`,
            label: f.name,
            hint: f.parentId ? `Folder in ${folderMap.get(f.parentId)?.name ?? ""}` : "Folder",
            icon: Folder,
            action: () => onSelectKnowledge({ kind: "folder", folderId: f.id }),
          })),
        ]
      : [];

    return [
      ...knowledgeItems,
      { id: "ask", label: "Go to KogAI", hint: "View", icon: Orbit, action: () => onSelectView("ask") },
      { id: "dashboard", label: "Go to Overview", hint: "View", icon: LayoutDashboard, action: () => onSelectView("dashboard") },
      { id: "inbox", label: "Go to Inbox", hint: "View", icon: Inbox, action: () => onSelectView("inbox") },
      { id: "emails", label: "Go to Emails", hint: "View", icon: Mail, action: () => onSelectView("emails") },
      { id: "calendar", label: "Go to Calendar", hint: "View", icon: CalendarDays, action: () => onSelectView("calendar") },
      { id: "memory", label: "Go to Memory Graph", hint: "View", icon: BookOpen, action: () => onSelectView("memory") },
      { id: "automations", label: "Go to Automations", hint: "View", icon: Zap, action: () => onSelectView("automations") },
      { id: "analytics", label: "Go to Analytics", hint: "View", icon: Activity, action: () => onSelectView("analytics") },
      { id: "settings", label: "Go to Settings & System Health", hint: "View", icon: Settings, action: () => onSelectView("settings") },
      {
        id: "theme",
        label: theme === "dark" ? "Switch to Light Mode (White Mode)" : "Switch to Dark Mode",
        hint: "Theme",
        icon: theme === "dark" ? Sun : Moon,
        action: toggleTheme,
      },
    ];
  }, [folders, pages, onSelectKnowledge, onSelectView, theme, toggleTheme]);

  if (!open) return null;

  const normalizedQuery = query.trim().toLowerCase();
  const actions = normalizedQuery
    ? allItems.filter(
        (item) =>
          item.label.toLowerCase().includes(normalizedQuery) ||
          item.hint.toLowerCase().includes(normalizedQuery)
      )
    : allItems;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24 px-4"
      onClick={onClose}
    >
      <div
        className="glass-popover w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-border-subtle px-4 py-3">
          <Search strokeWidth={1.5} className="h-4 w-4 text-fg-subtle" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or search workspace..."
            className="flex-1 bg-transparent text-sm text-fg-default placeholder:text-fg-subtle focus:outline-none"
          />
          <kbd className="font-mono rounded border border-border-subtle bg-elevated px-1.5 py-0.5 text-[10px] text-fg-subtle">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5 [contain:content]">
          {actions.length === 0 ? (
            <div className="py-8 text-center text-xs text-fg-subtle">No matching commands</div>
          ) : (
            actions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.action();
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg-default hover:bg-elevated cursor-pointer"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon strokeWidth={1.5} className="h-4 w-4 shrink-0 text-fg-subtle" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="text-[11px] text-fg-subtle shrink-0">{item.hint}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
