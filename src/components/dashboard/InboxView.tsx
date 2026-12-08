"use client";

import React, { useState } from "react";
import {
  Bell,
  CheckCheck,
  Clock,
  FileText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollReveal, TabTransition } from "@/components/motion";

export interface InboxItem {
  id: string;
  title: string;
  summary: string;
  tag: string;
  category: "sync" | "memory" | "security";
  time: string;
  unread: boolean;
}

export const INITIAL_INBOX_ITEMS: InboxItem[] = [
  {
    id: "1",
    title: "Personal workspace provisioned",
    summary: "Workspace access controls and semantic search index verified.",
    tag: "System",
    category: "security",
    time: "Just now",
    unread: true,
  },
  {
    id: "2",
    title: "Context index ready for native notes",
    summary: "Semantic chunking pipeline initialized for your workspace.",
    tag: "Memory",
    category: "memory",
    time: "14m ago",
    unread: true,
  },
  {
    id: "3",
    title: "Theme engine configured (Dark & Light)",
    summary: "Vela + Accordee workspace shell active with instant theme switching.",
    tag: "UI Shell",
    category: "sync",
    time: "1h ago",
    unread: false,
  },
  {
    id: "4",
    title: "Workspace isolation check passed",
    summary: "Workspace membership and access controls verified.",
    tag: "Security",
    category: "security",
    time: "2h ago",
    unread: false,
  },
];

interface InboxViewProps {
  items?: InboxItem[];
  onMarkRead?: (id: string) => void;
  onMarkAllRead?: () => void;
}

export function InboxView({
  items: controlledItems,
  onMarkRead,
  onMarkAllRead,
}: InboxViewProps = {}) {
  const [filter, setFilter] = useState<"all" | "unread" | "sync" | "memory" | "security">("all");
  const [localItems, setLocalItems] = useState<InboxItem[]>(INITIAL_INBOX_ITEMS);
  const items = controlledItems ?? localItems;

  const filtered = items.filter((item) => {
    if (filter === "unread") return item.unread;
    if (filter === "all") return true;
    return item.category === filter;
  });

  const unreadCount = items.filter((i) => i.unread).length;

  const markRead = (id: string) => {
    if (onMarkRead) {
      onMarkRead(id);
    } else {
      setLocalItems((prev) => prev.map((x) => (x.id === id ? { ...x, unread: false } : x)));
    }
  };

  const markAllRead = () => {
    if (onMarkAllRead) {
      onMarkAllRead();
    } else {
      setLocalItems((prev) => prev.map((i) => ({ ...i, unread: false })));
    }
  };

  return (
    <div className="w-full px-6 py-6 md:px-8">
      {/* Filter Tab Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3 mb-5">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: "all", label: "All" },
              { id: "unread", label: `Unread ${unreadCount}` },
              { id: "sync", label: "Sync" },
              { id: "memory", label: "Memory" },
              { id: "security", label: "Security" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1 text-[13px] font-medium transition cursor-pointer ${
                filter === tab.id
                  ? "bg-elevated text-fg-default border border-border-subtle"
                  : "text-fg-muted hover:text-fg-default"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <Button type="button" variant="tertiary" size="sm" onClick={markAllRead}>
          <CheckCheck />
          <span>Mark all as read</span>
        </Button>
      </div>

      <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
        Today
      </div>

      <TabTransition
        transitionKey={filter}
        className="surface-card divide-y divide-border-subtle rounded-xl border border-border-subtle overflow-hidden"
      >
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Bell className="h-6 w-6 text-fg-subtle mb-2" />
            <p className="text-xs font-medium text-fg-default">You&apos;re all caught up</p>
            <p className="mt-1 text-[11px] text-fg-subtle">No notifications in this filter.</p>
          </div>
        ) : (
          filtered.map((item, idx) => {
            const Icon =
              item.category === "security"
                ? ShieldCheck
                : item.category === "memory"
                  ? Sparkles
                  : RefreshCw;
            const iconColor =
              item.category === "security"
                ? "text-emerald-500"
                : item.category === "memory"
                  ? "text-blue-500"
                  : "text-amber-500";

            return (
              <ScrollReveal key={item.id} variant="left" repeat delayMs={idx * 35}>
              <div
                onClick={() => markRead(item.id)}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 hover:bg-elevated/50 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
                  <div className="min-w-0 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                    <span className="text-xs font-semibold text-fg-default truncate">
                      {item.title}
                    </span>
                    <span className="text-xs text-fg-subtle truncate">{item.summary}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-[11px] font-medium text-fg-muted">
                    <FileText className="h-3 w-3 text-fg-subtle" />
                    {item.tag}
                  </span>
                  {item.unread && <span className="h-2 w-2 rounded-full bg-brand-primary" />}
                  <span className="inline-flex items-center gap-1 text-[11px] text-fg-subtle w-16 justify-end">
                    <Clock className="h-3 w-3 hidden md:inline" />
                    {item.time}
                  </span>
                </div>
              </div>
              </ScrollReveal>
            );
          })
        )}
      </TabTransition>
    </div>
  );
}
