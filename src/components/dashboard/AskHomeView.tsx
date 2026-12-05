"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  FolderKanban,
  Globe,
  History,
  Layers,
  Loader2,
  Mail,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import {
  FastSpinner,
  IndeterminateBar,
  TextShimmer,
} from "@/components/motion";
import type { DashboardViewId } from "./types";
import type { Workspace } from "@/types/database";
import { INITIAL_KNOWLEDGE_PAGES } from "./knowledge/knowledgeData";
import type { AiFundingMode, AiModelInfo, AiProviderId, AiUsage } from "@/lib/ai/types";
import type { UnifiedCalendarItem } from "@/lib/calendar/types";
import type { EmailMessageDetail, EmailThreadSummary } from "@/lib/emails/types";
import { AskActionBar } from "./AskActionBar";

interface AskHomeViewProps {
  workspace: Workspace | null;
  visibleModules?: Record<string, boolean>;
  onSelectView: (view: DashboardViewId) => void;
}

type SubAgentId = "core" | "researcher" | "summarizer" | "architect";
type HistoryGroup = "Today" | "Yesterday" | "Previous 7 days";

interface ContextItem {
  id: string;
  label: string;
  kind: "zone" | "page" | "file";
  detail?: string;
  content?: string;
}

interface SubAgent {
  id: SubAgentId;
  name: string;
  role: string;
  orbGradient: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  scope: string;
  agentId: SubAgentId;
  providerId?: AiProviderId | null;
  modelId?: string | null;
  usage?: AiUsage | null;
  sources?: { label: string; view: DashboardViewId }[];
}

interface ProviderModelsItem {
  providerId: AiProviderId;
  name: string;
  logoSrc: string;
  darkInvert: boolean;
  configured: boolean;
  models: AiModelInfo[];
  source?: "live" | "fallback";
  error?: string;
}

interface HistoryThread {
  id: string;
  title: string;
  group: HistoryGroup;
  time: string;
  agentId: SubAgentId;
  useEverything: boolean;
  selectedContextIds: string[];
  messages: ChatMessage[];
}

interface ApiMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  scope_label: string;
  agent_id: SubAgentId;
  provider_id?: AiProviderId | null;
  model_id?: string | null;
  usage?: AiUsage | null;
  sources: { label: string; view: DashboardViewId }[] | null;
}

interface ApiThreadRecord {
  id: string;
  title: string;
  agent_id: SubAgentId;
  use_everything: boolean;
  selected_context_ids: string[] | null;
  updated_at: string;
  messages?: ApiMessageRecord[];
}

const SAAS_ZONES: ContextItem[] = [
  { id: "zone:notes", label: "Pages & Notes", kind: "zone", detail: "Knowledge" },
  { id: "zone:memory", label: "Memory Graph", kind: "zone", detail: "Knowledge" },
  { id: "zone:tasks", label: "Tasks", kind: "zone", detail: "Your Space" },
  { id: "zone:whiteboards", label: "Whiteboards", kind: "zone", detail: "Your Space" },
  { id: "zone:meetings", label: "Meetings", kind: "zone", detail: "Your Space" },
  { id: "zone:documents", label: "Documents", kind: "zone", detail: "Company" },
  { id: "zone:contracts", label: "Contracts", kind: "zone", detail: "Company" },
  { id: "zone:workflows", label: "Workflows", kind: "zone", detail: "Company" },
  { id: "zone:inbox", label: "Inbox", kind: "zone", detail: "Primary" },
  { id: "zone:finance", label: "Finance & Invoices", kind: "zone", detail: "Finance" },
  { id: "zone:analytics", label: "Analytics", kind: "zone", detail: "Finance" },
];

const WORKSPACE_PAGES: ContextItem[] = INITIAL_KNOWLEDGE_PAGES.slice(0, 14).map((p) => ({
  id: `page:${p.id}`,
  label: p.title,
  kind: "page",
  detail: p.folderId ? p.folderId.replace(/-/g, " ") : "Root",
}));

const SUB_AGENTS: SubAgent[] = [
  {
    id: "core",
    name: "KogAI",
    role: "Generalist",
    orbGradient: "from-[#dfdfe0] via-[#10b981] to-[#5b5b5b]",
  },
  {
    id: "researcher",
    name: "Researcher",
    role: "Deep Retrieval",
    orbGradient: "from-[#34d399] via-[#a78bfa] to-[#27272b]",
  },
  {
    id: "summarizer",
    name: "Summarizer",
    role: "Digest & Actions",
    orbGradient: "from-[#f59e0b] via-[#e4e4e7] to-[#27272b]",
  },
  {
    id: "architect",
    name: "Architect",
    role: "Specs & ADRs",
    orbGradient: "from-[#a78bfa] via-[#dfdfe0] to-[#5b5b5b]",
  },
];

const HISTORY_GROUPS: HistoryGroup[] = ["Today", "Yesterday", "Previous 7 days"];

function classifyThreadTime(iso: string): { group: HistoryGroup; time: string } {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return { group: "Today", time: "Just now" };
  const diffMs = Math.max(0, Date.now() - ts);
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffDays === 0) {
    if (diffMins < 2) return { group: "Today", time: "Just now" };
    if (diffHours < 1) return { group: "Today", time: `${diffMins}m ago` };
    return { group: "Today", time: `${diffHours}h ago` };
  }
  if (diffDays === 1) return { group: "Yesterday", time: "Yesterday" };
  return { group: "Previous 7 days", time: `${diffDays}d ago` };
}

function mapApiMessage(m: ApiMessageRecord): ChatMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    scope: m.scope_label,
    agentId: m.agent_id,
    providerId: m.provider_id ?? null,
    modelId: m.model_id ?? null,
    usage: m.usage ?? null,
    sources: Array.isArray(m.sources) ? m.sources : [],
  };
}

function mapApiThread(t: ApiThreadRecord): HistoryThread {
  const { group, time } = classifyThreadTime(t.updated_at);
  return {
    id: t.id,
    title: t.title,
    group,
    time,
    agentId: t.agent_id,
    useEverything: t.use_everything,
    selectedContextIds: Array.isArray(t.selected_context_ids) ? t.selected_context_ids : [],
    messages: (t.messages ?? []).map(mapApiMessage),
  };
}

function getSubAgent(id: SubAgentId): SubAgent {
  return SUB_AGENTS.find((a) => a.id === id) ?? SUB_AGENTS[0];
}

function safeGetStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function safeRemoveStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function AgentOrb({ gradient, size = "sm" }: { gradient: string; size?: "xs" | "sm" }) {
  const dim = size === "xs" ? "h-2.5 w-2.5" : "h-3.5 w-3.5";
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full bg-gradient-to-tr ${gradient} ${dim} ring-1 ring-white/20`}
    />
  );
}

interface ContextPickerMenuProps {
  useEverything: boolean;
  showFinanceZone?: boolean;
  selectedContextIds: string[];
  workspacePages: ContextItem[];
  onSelectEverything: () => void;
  onToggleContextId: (id: string) => void;
  onToggleLiveContextItem: (item: ContextItem) => void;
  onUpdateAttachedContent: (id: string, content: string) => void;
}

const ContextPickerMenu = React.memo(function ContextPickerMenu({
  useEverything,
  showFinanceZone = true,
  selectedContextIds,
  workspacePages,
  onSelectEverything,
  onToggleContextId,
  onToggleLiveContextItem,
  onUpdateAttachedContent,
}: ContextPickerMenuProps) {
  const [contextQuery, setContextQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"workspace" | "calendar" | "emails">("workspace");

  const [calendarItems, setCalendarItems] = useState<UnifiedCalendarItem[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarLoaded, setCalendarLoaded] = useState(false);

  const [emailThreads, setEmailThreads] = useState<EmailThreadSummary[]>([]);
  const [emailsLoading, setEmailsLoading] = useState(false);
  const [debouncedEmailQuery, setDebouncedEmailQuery] = useState("");

  useEffect(() => {
    if (activeTab !== "emails") return;
    const t = setTimeout(() => {
      setDebouncedEmailQuery(contextQuery.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [activeTab, contextQuery]);

  useEffect(() => {
    if (activeTab !== "calendar" || calendarLoaded) return;
    const controller = new AbortController();
    setCalendarLoading(true);
    const start = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const end = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    void fetch(`/api/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items?: UnifiedCalendarItem[] } | null) => {
        if (data?.items) setCalendarItems(data.items);
        setCalendarLoaded(true);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setCalendarLoading(false);
      });
    return () => controller.abort();
  }, [activeTab, calendarLoaded]);

  useEffect(() => {
    if (activeTab !== "emails") return;
    const controller = new AbortController();
    setEmailsLoading(true);
    const params = new URLSearchParams({ folder: "inbox" });
    if (debouncedEmailQuery) {
      params.set("q", debouncedEmailQuery);
    }
    void fetch(`/api/emails?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items?: EmailThreadSummary[] } | null) => {
        if (data?.items) setEmailThreads(data.items);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setEmailsLoading(false);
      });
    return () => controller.abort();
  }, [activeTab, debouncedEmailQuery]);

  const filteredZones = useMemo(() => {
    const allowed = showFinanceZone
      ? SAAS_ZONES
      : SAAS_ZONES.filter((z) => z.id !== "zone:finance");
    const q = contextQuery.trim().toLowerCase();
    if (!q) return allowed;
    return allowed.filter(
      (z) => z.label.toLowerCase().includes(q) || z.detail?.toLowerCase().includes(q)
    );
  }, [contextQuery, showFinanceZone]);

  const filteredPages = useMemo(() => {
    const q = contextQuery.trim().toLowerCase();
    if (!q) return workspacePages;
    return workspacePages.filter(
      (p) => p.label.toLowerCase().includes(q) || p.detail?.toLowerCase().includes(q)
    );
  }, [contextQuery, workspacePages]);

  const filteredCalendar = useMemo(() => {
    const q = contextQuery.trim().toLowerCase();
    if (!q) return calendarItems;
    return calendarItems.filter(
      (ev) =>
        ev.title.toLowerCase().includes(q) ||
        ev.providerName.toLowerCase().includes(q) ||
        (ev.organizer ?? "").toLowerCase().includes(q)
    );
  }, [contextQuery, calendarItems]);

  const filteredEmails = useMemo(() => {
    const q = contextQuery.trim().toLowerCase();
    if (!q) return emailThreads;
    return emailThreads.filter(
      (em) =>
        em.subject.toLowerCase().includes(q) ||
        em.fromName.toLowerCase().includes(q) ||
        em.snippet.toLowerCase().includes(q)
    );
  }, [contextQuery, emailThreads]);

  const selectedSet = useMemo(() => new Set(selectedContextIds), [selectedContextIds]);

  const handleToggleCalendarEvent = (ev: UnifiedCalendarItem) => {
    const id = `calendar-${ev.source}-${ev.id}`;
    const timeDesc = ev.allDay
      ? `${new Date(ev.startAt).toLocaleDateString()} (All day)`
      : `${new Date(ev.startAt).toLocaleString()}${
          ev.endAt ? ` to ${new Date(ev.endAt).toLocaleTimeString()}` : ""
        }`;
    const content = [
      `Event: ${ev.title}`,
      `Provider: ${ev.providerName} (${ev.kind})`,
      `Time: ${timeDesc}`,
      ev.organizer ? `Organizer / Assignee: ${ev.organizer}` : null,
      ev.location ? `Location: ${ev.location}` : null,
      ev.meetingUrl ? `Meeting Link: ${ev.meetingUrl}` : null,
      ev.description ? `\nDetails / Agenda:\n${ev.description.slice(0, 4000)}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    onToggleLiveContextItem({
      id,
      label: ev.title,
      kind: "file",
      detail: `${ev.providerName} · ${ev.kind}`,
      content,
    });
  };

  const handleToggleEmailThread = (em: EmailThreadSummary) => {
    const id = `email-${em.provider}-${em.id}`;
    const alreadySelected = !useEverything && selectedSet.has(id);
    onToggleLiveContextItem({
      id,
      label: em.subject,
      kind: "file",
      detail: `${em.provider} · ${em.fromName}`,
      content: `Subject: ${em.subject}\nFrom: ${em.fromName}\nSnippet: ${em.snippet}`,
    });

    if (!alreadySelected) {
      void fetch(`/api/emails/${em.provider}/${encodeURIComponent(em.id)}`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { messages?: EmailMessageDetail[] } | null) => {
          if (!data?.messages?.length) return;
          const transcript = data.messages
            .map(
              (m) =>
                `From: ${m.fromName}${m.fromEmail ? ` <${m.fromEmail}>` : ""}\nDate: ${m.sentAt || ""}\n\n${m.bodyText.slice(0, 1500)}`
            )
            .join("\n\n---\n\n")
            .slice(0, 8000);
          onUpdateAttachedContent(id, `Subject: ${em.subject}\n\n${transcript}`);
        })
        .catch(() => {});
    }
  };

  return (
    <div className="glass-popover absolute bottom-9 left-0 z-30 w-88 rounded-xl border border-border-strong shadow-2xl overflow-hidden">
      <div className="border-b border-border-subtle p-2 space-y-2">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-border-subtle bg-canvas/60 p-1">
          {(
            [
              { id: "workspace", label: "Pages & Zones" },
              { id: "calendar", label: "Calendar" },
              { id: "emails", label: "Emails" },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setActiveTab(tab.id);
                  setContextQuery("");
                }}
                className={`rounded-md px-2 py-1 text-[11px] cursor-pointer ${
                  isActive
                    ? "border border-emerald-500/40 bg-emerald-500/15 font-semibold text-emerald-700 dark:text-emerald-300 shadow-sm"
                    : "border border-transparent font-medium text-fg-muted hover:bg-elevated/50 hover:text-fg-default"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            type="text"
            value={contextQuery}
            onChange={(e) => setContextQuery(e.target.value)}
            aria-label="Filter context"
            placeholder={
              activeTab === "calendar"
                ? "Filter meetings & events..."
                : activeTab === "emails"
                  ? "Filter email threads..."
                  : "Filter zones, pages, or files..."
            }
            className="w-full rounded-md border border-border-subtle bg-elevated/60 pl-8 pr-2.5 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-border-strong focus:outline-none"
          />
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto divide-y divide-border-subtle [contain:content]">
        {activeTab === "workspace" && (
          <>
            <div className="p-1">
              <button
                type="button"
                onClick={onSelectEverything}
                className={`group flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs cursor-pointer focus:outline-none focus-visible:bg-elevated ${
                  useEverything
                    ? "bg-elevated text-fg-default"
                    : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                }`}
              >
                <span
                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                    useEverything
                      ? "border-emerald-500 bg-emerald-500 text-[#060608]"
                      : "border-border-strong bg-transparent group-hover:border-fg-muted"
                  }`}
                >
                  {useEverything && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                </span>
                <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="flex-1 min-w-0 truncate">
                  <span className="font-medium text-fg-default">All</span>
                  <span className="ml-1.5 text-[11px] text-fg-subtle">
                    All workspace zones &amp; files
                  </span>
                </span>
              </button>
            </div>

            {filteredZones.length > 0 && (
              <div className="p-1">
                <div className="px-2 py-1 text-[11px] font-medium text-fg-subtle">Zones</div>
                <div className="space-y-0.5">
                  {filteredZones.map((zone) => {
                    const checked = !useEverything && selectedSet.has(zone.id);
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        onClick={() => onToggleContextId(zone.id)}
                        className={`group flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs cursor-pointer focus:outline-none focus-visible:bg-elevated ${
                          checked
                            ? "bg-elevated text-fg-default"
                            : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                              checked
                                ? "border-emerald-500 bg-emerald-500 text-[#060608]"
                                : "border-border-strong bg-transparent group-hover:border-fg-muted"
                            }`}
                          >
                            {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                          </span>
                          <FolderKanban className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                          <span className="truncate">{zone.label}</span>
                        </span>
                        <span className="text-[11px] text-fg-subtle shrink-0">{zone.detail}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {filteredPages.length > 0 && (
              <div className="p-1">
                <div className="px-2 py-1 text-[11px] font-medium text-fg-subtle">
                  Pages &amp; Files
                </div>
                <div className="space-y-0.5">
                  {filteredPages.map((page) => {
                    const checked = !useEverything && selectedSet.has(page.id);
                    return (
                      <button
                        key={page.id}
                        type="button"
                        onClick={() => onToggleContextId(page.id)}
                        className={`group flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs cursor-pointer focus:outline-none focus-visible:bg-elevated ${
                          checked
                            ? "bg-elevated text-fg-default"
                            : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                              checked
                                ? "border-emerald-500 bg-emerald-500 text-[#060608]"
                                : "border-border-strong bg-transparent group-hover:border-fg-muted"
                            }`}
                          >
                            {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                          </span>
                          <FileText className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                          <span className="truncate">{page.label}</span>
                        </span>
                        <span className="text-[11px] text-fg-subtle capitalize shrink-0">
                          {page.detail}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === "calendar" && (
          <div className="p-1">
            <div className="px-2 py-1 text-[11px] font-medium text-fg-subtle">
              Select events (private unless checked)
            </div>
            {calendarLoading ? (
              <div className="flex items-center justify-center py-6 text-xs text-fg-subtle gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading calendar...</span>
              </div>
            ) : filteredCalendar.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-fg-subtle">
                No upcoming calendar events found.
              </div>
            ) : (
              <div className="space-y-0.5">
                {filteredCalendar.slice(0, 30).map((ev) => {
                  const id = `calendar-${ev.source}-${ev.id}`;
                  const checked = !useEverything && selectedSet.has(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleToggleCalendarEvent(ev)}
                      className={`group flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs cursor-pointer focus:outline-none focus-visible:bg-elevated ${
                        checked
                          ? "bg-elevated text-fg-default"
                          : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                            checked
                              ? "border-emerald-500 bg-emerald-500 text-[#060608]"
                              : "border-border-strong bg-transparent group-hover:border-fg-muted"
                          }`}
                        >
                          {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                        </span>
                        <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                        <span className="truncate">{ev.title}</span>
                      </span>
                      <span className="text-[10px] text-fg-subtle shrink-0">
                        {new Date(ev.startAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "emails" && (
          <div className="p-1">
            <div className="px-2 py-1 text-[11px] font-medium text-fg-subtle">
              Select email threads (private unless checked)
            </div>
            {emailsLoading ? (
              <div className="flex items-center justify-center py-6 text-xs text-fg-subtle gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading inbox...</span>
              </div>
            ) : filteredEmails.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-fg-subtle">
                No connected inbox threads found.
              </div>
            ) : (
              <div className="space-y-0.5">
                {filteredEmails.slice(0, 30).map((em) => {
                  const id = `email-${em.provider}-${em.id}`;
                  const checked = !useEverything && selectedSet.has(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleToggleEmailThread(em)}
                      className={`group flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs cursor-pointer focus:outline-none focus-visible:bg-elevated ${
                        checked
                          ? "bg-elevated text-fg-default"
                          : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                            checked
                              ? "border-emerald-500 bg-emerald-500 text-[#060608]"
                              : "border-border-strong bg-transparent group-hover:border-fg-muted"
                          }`}
                        >
                          {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                        </span>
                        <Mail className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                        <span className="truncate">{em.subject}</span>
                      </span>
                      <span className="text-[10px] text-fg-subtle max-w-[80px] truncate shrink-0">
                        {em.fromName}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {!useEverything && selectedContextIds.length > 0 && (
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-white/[0.02] px-3 py-1.5 text-[11px] text-fg-subtle">
          <span>{selectedContextIds.length} selected</span>
          <button
            type="button"
            onClick={onSelectEverything}
            className="font-medium text-fg-muted hover:text-fg-default cursor-pointer"
          >
            Reset
          </button>
        </div>
      )}
    </div>
  );
});

export function AskHomeView({
  workspace,
  visibleModules,
  onSelectView,
}: AskHomeViewProps) {
  const [historyOpen, setHistoryOpen] = useState(true);
  const [historyThreads, setHistoryThreads] = useState<HistoryThread[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState("");

  const [agentId, setAgentId] = useState<SubAgentId>("core");
  const [useEverything, setUseEverything] = useState(true);
  const [selectedContextIds, setSelectedContextIds] = useState<string[]>([]);
  const [attachedFiles, setAttachedFiles] = useState<ContextItem[]>([]);

  const [contextPickerOpen, setContextPickerOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // Consume one-shot context handoff from /emails or /calendar "Ask AI"
  useEffect(() => {
    try {
      const raw =
        window.sessionStorage.getItem("kogsync_ask_context_handoff") ||
        window.sessionStorage.getItem("kogsync_ask_email_context");
      if (!raw) return;
      window.sessionStorage.removeItem("kogsync_ask_context_handoff");
      window.sessionStorage.removeItem("kogsync_ask_email_context");
      const parsed = JSON.parse(raw) as {
        id?: string;
        label?: string;
        detail?: string;
        content?: string;
        prompt?: string;
        strictContext?: boolean;
        createdAt?: number;
      };
      if (
        typeof parsed?.createdAt === "number" &&
        Date.now() - parsed.createdAt > 60_000
      ) {
        return;
      }
      if (parsed?.id && parsed?.label && parsed?.content) {
        const item: ContextItem = {
          id: parsed.id,
          label: parsed.label,
          kind: "file",
          detail: parsed.detail,
          content: parsed.content,
        };
        setAttachedFiles((prev) =>
          prev.some((f) => f.id === item.id) ? prev : [...prev, item]
        );
        setSelectedContextIds((prev) =>
          prev.includes(item.id) ? prev : [...prev, item.id]
        );
        // Enforce strict selective context: focus the prompt exclusively on the handed-off item
        if (parsed.strictContext !== false) {
          setUseEverything(false);
        }
      }
      if (typeof parsed?.prompt === "string" && parsed.prompt.trim()) {
        setPrompt(parsed.prompt);
      }
    } catch {
      // ignore malformed handoff
    }
  }, []);
  const [sending, setSending] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [providers, setProviders] = useState<ProviderModelsItem[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [selectedProviderId, setSelectedProviderId] = useState<AiProviderId | "auto" | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string>("");
  const [expandedProviderId, setExpandedProviderId] = useState<AiProviderId | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const [fundingMode, setFundingMode] = useState<AiFundingMode>("kogsync_credits");
  const [fundingModeHydrated, setFundingModeHydrated] = useState(false);
  const [availableMicrocredits, setAvailableMicrocredits] = useState<number | null>(null);
  const [loadingCredits, setLoadingCredits] = useState(true);
  const [fundingAvailability, setFundingAvailability] = useState<{
    byokConfigured: boolean;
    kogsyncCreditsAvailable: boolean;
  }>({ byokConfigured: false, kogsyncCreditsAvailable: false });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const providersAbortRef = useRef<AbortController | null>(null);
  const creditsAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const sendingRef = useRef(false);

  const workspaceName = workspace?.name || "Personal Workspace";
  const activeAgent = useMemo(() => getSubAgent(agentId), [agentId]);

  const configuredProviders = useMemo(
    () => providers.filter((p) => p.configured),
    [providers]
  );

  const activeProvider = useMemo(
    () => configuredProviders.find((p) => p.providerId === selectedProviderId) ?? null,
    [configuredProviders, selectedProviderId]
  );

  useEffect(() => {
    const saved = safeGetStorage("kogsync_ai_funding_mode");
    if (saved === "kogsync_credits" || saved === "byok") {
      setFundingMode(saved);
    }
    setFundingModeHydrated(true);
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      providersAbortRef.current?.abort();
      creditsAbortRef.current?.abort();
      threadDetailAbortRef.current?.abort();
    };
  }, []);

  const loadCredits = useCallback(async () => {
    creditsAbortRef.current?.abort();
    const controller = new AbortController();
    creditsAbortRef.current = controller;
    setLoadingCredits(true);
    try {
      const res = await fetch("/api/ai/credits", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        setAvailableMicrocredits(null);
        return;
      }
      const data = (await res.json()) as {
        balance?: { available_credits?: number };
      };
      if (!controller.signal.aborted) {
        setAvailableMicrocredits(Number(data.balance?.available_credits ?? 0));
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setAvailableMicrocredits(null);
      }
    } finally {
      if (creditsAbortRef.current === controller) {
        setLoadingCredits(false);
      }
    }
  }, []);

  const loadProviders = useCallback(
    async (refresh = false, modeOverride?: AiFundingMode) => {
      const activeMode = modeOverride ?? fundingMode;
      providersAbortRef.current?.abort();
      const controller = new AbortController();
      providersAbortRef.current = controller;
      setLoadingProviders(true);
      try {
        const qs = new URLSearchParams({ fundingMode: activeMode });
        if (refresh) qs.set("refresh", "1");
        const res = await fetch(`/api/ai/models?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || controller.signal.aborted) return;
        const data = (await res.json()) as {
          providers?: ProviderModelsItem[];
          availability?: { byokConfigured: boolean; kogsyncCreditsAvailable: boolean };
        };
        if (controller.signal.aborted) return;
        if (data.availability) {
          setFundingAvailability(data.availability);
        }
        const list = data.providers ?? [];
        setProviders(list);

        const usable = list.filter((p) => p.configured && p.models.length > 0);
        if (usable.length === 0) {
          setSelectedProviderId(null);
          setSelectedModelId("");
          safeRemoveStorage(`kogsync_ai_provider:${activeMode}`);
          safeRemoveStorage(`kogsync_ai_model:${activeMode}`);
          return;
        }

        const savedProvider = safeGetStorage(`kogsync_ai_provider:${activeMode}`);
        const savedModel = safeGetStorage(`kogsync_ai_model:${activeMode}`);

        if (!savedProvider || savedProvider === "auto") {
          setSelectedProviderId("auto");
          setSelectedModelId("auto");
          setExpandedProviderId(null);
          safeSetStorage(`kogsync_ai_provider:${activeMode}`, "auto");
          safeSetStorage(`kogsync_ai_model:${activeMode}`, "auto");
          return;
        }

        const chosenProvider = usable.find((p) => p.providerId === savedProvider);
        if (!chosenProvider) {
          setSelectedProviderId("auto");
          setSelectedModelId("auto");
          setExpandedProviderId(null);
          safeSetStorage(`kogsync_ai_provider:${activeMode}`, "auto");
          safeSetStorage(`kogsync_ai_model:${activeMode}`, "auto");
          return;
        }

        setSelectedProviderId(chosenProvider.providerId);
        setExpandedProviderId(chosenProvider.providerId);

        const hasSavedModel =
          savedModel && chosenProvider.models.some((m) => m.id === savedModel);
        const nextModel = hasSavedModel
          ? savedModel
          : chosenProvider.models[0]?.id ?? "";
        setSelectedModelId(nextModel);
        safeSetStorage(`kogsync_ai_provider:${activeMode}`, chosenProvider.providerId);
        if (nextModel) {
          safeSetStorage(`kogsync_ai_model:${activeMode}`, nextModel);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      } finally {
        if (providersAbortRef.current === controller) {
          setLoadingProviders(false);
        }
      }
    },
    [fundingMode]
  );

  useEffect(() => {
    if (!fundingModeHydrated) return;
    if (fundingMode === "kogsync_credits") {
      void loadCredits();
    }
    void loadProviders(false, fundingMode);
  }, [fundingModeHydrated, fundingMode, loadCredits, loadProviders]);

  useEffect(() => {
    if (!fundingModeHydrated) return;
    safeSetStorage("kogsync_ai_funding_mode", fundingMode);
  }, [fundingMode, fundingModeHydrated]);

  const threadsAbortRef = useRef<AbortController | null>(null);

  const threadDetailAbortRef = useRef<AbortController | null>(null);

  const loadThreads = useCallback(async () => {
    threadsAbortRef.current?.abort();
    const controller = new AbortController();
    threadsAbortRef.current = controller;

    setLoadingThreads(true);
    try {
      const res = await fetch("/api/ai/threads?includeMessages=false", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { threads?: ApiThreadRecord[] };
      const mapped = (data.threads ?? []).map(mapApiThread);
      setHistoryThreads(mapped);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      // Keep UI usable even if network fails transiently
    } finally {
      if (threadsAbortRef.current === controller) {
        setLoadingThreads(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadThreads();
    return () => {
      threadsAbortRef.current?.abort();
    };
  }, [loadThreads]);

  const [livePages, setLivePages] = useState<ContextItem[]>(WORKSPACE_PAGES);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/knowledge", { cache: "no-store", signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            pages?: Array<{ id: string; title: string; folder_id?: string | null }>;
            folders?: Array<{ id: string; name: string }>;
          } | null
        ) => {
          if (!data?.pages?.length) return;
          const folderNames = new Map((data.folders ?? []).map((f) => [f.id, f.name]));
          setLivePages(
            data.pages.slice(0, 40).map((p) => ({
              id: `page:${p.id}`,
              label: p.title,
              kind: "page" as const,
              detail: (p.folder_id ? folderNames.get(p.folder_id) : null) || "Knowledge",
            }))
          );
        }
      )
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const showFinanceZone = visibleModules?.invoices !== false;
  const allKnownItems = useMemo(
    () => [
      ...(showFinanceZone ? SAAS_ZONES : SAAS_ZONES.filter((z) => z.id !== "zone:finance")),
      ...livePages,
      ...attachedFiles,
    ],
    [livePages, attachedFiles, showFinanceZone]
  );

  const selectedContextItems = useMemo(
    () => allKnownItems.filter((item) => selectedContextIds.includes(item.id)),
    [allKnownItems, selectedContextIds]
  );

  const scopeSummaryLabel = useMemo(() => {
    if (useEverything || selectedContextItems.length === 0) {
      if (attachedFiles.length > 0) {
        return `All + ${attachedFiles.length} file${attachedFiles.length > 1 ? "s" : ""}`;
      }
      return "All";
    }
    if (selectedContextItems.length <= 2) {
      return selectedContextItems.map((i) => i.label).join(", ");
    }
    return `${selectedContextItems[0].label} +${selectedContextItems.length - 1}`;
  }, [useEverything, attachedFiles.length, selectedContextItems]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return historyThreads;
    return historyThreads.filter((t) => t.title.toLowerCase().includes(q));
  }, [historyThreads, historySearch]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (pickerRef.current && !pickerRef.current.contains(target)) {
        setContextPickerOpen(false);
      }
      if (plusRef.current && !plusRef.current.contains(target)) {
        setPlusMenuOpen(false);
      }
      if (modelMenuRef.current && !modelMenuRef.current.contains(target)) {
        setModelMenuOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setContextPickerOpen(false);
        setPlusMenuOpen(false);
        setModelMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const toggleContextId = useCallback(
    (id: string) => {
      if (useEverything) {
        setUseEverything(false);
        setSelectedContextIds([id]);
        return;
      }
      const next = selectedContextIds.includes(id)
        ? selectedContextIds.filter((x) => x !== id)
        : [...selectedContextIds, id];
      setSelectedContextIds(next);
      if (next.length === 0) {
        setUseEverything(true);
      }
    },
    [useEverything, selectedContextIds]
  );

  const selectEverything = useCallback(() => {
    setUseEverything(true);
    setSelectedContextIds([]);
  }, []);

  const toggleLiveContextItem = useCallback(
    (item: ContextItem) => {
      const isSelected = !useEverything && selectedContextIds.includes(item.id);
      if (isSelected) {
        setAttachedFiles((prev) => prev.filter((f) => f.id !== item.id));
        const next = selectedContextIds.filter((x) => x !== item.id);
        setSelectedContextIds(next);
        if (next.length === 0) {
          setUseEverything(true);
        }
      } else {
        setAttachedFiles((prev) =>
          prev.some((f) => f.id === item.id) ? prev : [...prev, item]
        );
        if (useEverything) {
          setUseEverything(false);
          setSelectedContextIds([item.id]);
        } else {
          setSelectedContextIds((prev) =>
            prev.includes(item.id) ? prev : [...prev, item.id]
          );
        }
      }
    },
    [useEverything, selectedContextIds]
  );

  const updateAttachedFileContent = useCallback((id: string, content: string) => {
    setAttachedFiles((prev) =>
      prev.map((f) => (f.id === id ? { ...f, content } : f))
    );
  }, []);

  const handleFilesAdded = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: ContextItem[] = await Promise.all(
      Array.from(files).map(async (f) => {
        let content: string | undefined;
        if (
          f.type.startsWith("text/") ||
          /\.(md|txt|json|csv|ts|tsx|js|jsx|sql|yaml|yml)$/i.test(f.name)
        ) {
          try {
            const raw = await f.text();
            content = raw.slice(0, 10000);
          } catch {
            content = undefined;
          }
        }
        return {
          id: `file:${f.name}:${f.size}`,
          label: f.name,
          kind: "file" as const,
          detail: `${Math.max(1, Math.round(f.size / 1024))} KB`,
          content,
        };
      })
    );

    setAttachedFiles((prev) => {
      const existing = new Set(prev.map((p) => p.id));
      return [...prev, ...added.filter((a) => !existing.has(a.id))];
    });
    setSelectedContextIds((prev) => {
      const next = new Set(prev);
      added.forEach((a) => next.add(a.id));
      return Array.from(next);
    });
    setUseEverything(false);
    setPlusMenuOpen(false);
  };

  const removeContextItem = (id: string) => {
    const next = selectedContextIds.filter((x) => x !== id);
    setSelectedContextIds(next);
    if (next.length === 0) {
      setUseEverything(true);
    }
    if (id.startsWith("file:")) {
      setAttachedFiles((prev) => prev.filter((f) => f.id !== id));
    }
  };

  const handleNewThread = () => {
    requestSeqRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    threadDetailAbortRef.current?.abort();
    threadDetailAbortRef.current = null;
    sendingRef.current = false;
    setSending(false);
    setStreamingContent("");
    setActiveThreadId(null);
    setMessages([]);
    setAttachedFiles([]);
    setPrompt("");
    setErrorMsg(null);
    setLastFailedPrompt(null);
  };

  const handleSelectThread = (thread: HistoryThread) => {
    const seq = (requestSeqRef.current += 1);
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    threadDetailAbortRef.current?.abort();
    threadDetailAbortRef.current = null;
    sendingRef.current = false;
    setSending(false);
    setStreamingContent("");
    const hasSpecific = thread.selectedContextIds.length > 0;
    setActiveThreadId(thread.id);
    setAgentId(thread.agentId);
    setUseEverything(thread.useEverything || !hasSpecific);
    setSelectedContextIds(thread.selectedContextIds);
    setAttachedFiles([]);
    setMessages(thread.messages);
    setErrorMsg(null);
    setLastFailedPrompt(null);

    if (thread.messages.length === 0) {
      const controller = new AbortController();
      threadDetailAbortRef.current = controller;
      void fetch(`/api/ai/threads/${thread.id}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (r) => {
          if (!r.ok) {
            throw new Error(`HTTP ${r.status}`);
          }
          return (await r.json()) as { messages?: ApiMessageRecord[] };
        })
        .then((data) => {
          if (controller.signal.aborted || seq !== requestSeqRef.current) return;
          const loaded = (data.messages ?? []).map(mapApiMessage);
          setHistoryThreads((cur) =>
            cur.map((t) => (t.id === thread.id ? { ...t, messages: loaded } : t))
          );
          setMessages(loaded);
        })
        .catch((err) => {
          if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
            return;
          }
          if (seq === requestSeqRef.current) {
            setErrorMsg("Failed to load conversation messages.");
          }
        });
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    const removed = historyThreads.find((t) => t.id === threadId);
    setHistoryThreads((cur) => cur.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) {
      handleNewThread();
    }
    try {
      const res = await fetch(`/api/ai/threads/${threadId}`, { method: "DELETE" });
      if (!res.ok) {
        if (removed) {
          setHistoryThreads((cur) => [removed, ...cur]);
        }
        setErrorMsg("Failed to delete thread.");
      }
    } catch {
      if (removed) {
        setHistoryThreads((cur) => [removed, ...cur]);
      }
      setErrorMsg("Network error deleting thread.");
    }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? prompt).trim();
    if (!text || sendingRef.current || loadingProviders) return;

    if (!selectedProviderId || !selectedModelId) {
      setLastFailedPrompt(null);
      setErrorMsg("No AI provider or model selected. Choose one below or add a key in Settings.");
      return;
    }

    if (
      fundingMode === "kogsync_credits" &&
      availableMicrocredits !== null &&
      availableMicrocredits <= 0
    ) {
      setLastFailedPrompt(null);
      setErrorMsg(
        fundingAvailability.byokConfigured
          ? "0.00 KogSync credits remaining. Switch to BYOK in the provider menu to continue."
          : "0.00 KogSync credits remaining. Add a BYOK key in Settings to continue."
      );
      return;
    }

    const seq = ++requestSeqRef.current;
    sendingRef.current = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setSending(true);
    setStreamingContent("");
    setErrorMsg(null);
    setLastFailedPrompt(null);

    const optimisticUser: ChatMessage = {
      id: `temp-user-${Date.now()}`,
      role: "user",
      content: text,
      scope: scopeSummaryLabel,
      agentId,
    };
    setMessages((prev) => [...prev, optimisticUser]);
    if (!overrideText || prompt.trim() === text) {
      setPrompt("");
    }

    try {
      const res = await fetch("/api/ai/threads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        signal: controller.signal,
        body: JSON.stringify({
          threadId: activeThreadId,
          prompt: text,
          agentId,
          providerId: selectedProviderId,
          modelId: selectedModelId,
          fundingMode,
          stream: true,
          useEverything,
          selectedContextIds,
          scopeLabel: scopeSummaryLabel,
          attachedFiles: attachedFiles.map((f) => ({
            name: f.label,
            content: f.content,
          })),
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!res.ok || !contentType.includes("text/event-stream") || !res.body) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
          availableMicrocredits?: number;
        };
        if (res.status === 402 && body.code === "insufficient_credits") {
          if (typeof body.availableMicrocredits === "number") {
            setAvailableMicrocredits(body.availableMicrocredits);
          }
          throw Object.assign(
            new Error(body.error || "Insufficient KogSync credits for this request."),
            { noRetry: true }
          );
        }
        throw new Error(body.error || `Failed to send message (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "";
      let dataLines: string[] = [];

      type DonePayload = {
        thread: ApiThreadRecord;
        userMessage: ApiMessageRecord;
        assistantMessage: ApiMessageRecord;
      };
      let donePayload: DonePayload | null = null;

      const dispatchEvent = () => {
        if (dataLines.length === 0) {
          currentEvent = "";
          return;
        }
        const rawData = dataLines.join("\n");
        const evtName = currentEvent;
        currentEvent = "";
        dataLines = [];

        if (!rawData || rawData === "[DONE]") return;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawData) as Record<string, unknown>;
        } catch {
          throw new Error("Received malformed stream data from server.");
        }

        if (evtName === "delta" && typeof parsed.text === "string") {
          if (seq === requestSeqRef.current) {
            setStreamingContent((prev) => prev + parsed.text);
          }
        } else if (evtName === "error") {
          throw new Error(
            typeof parsed.error === "string" ? parsed.error : "AI provider request failed"
          );
        } else if (evtName === "done") {
          donePayload = parsed as unknown as DonePayload;
        }
      };

      const processLine = (rawLine: string) => {
        const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
        if (line === "") {
          dispatchEvent();
          return;
        }
        if (line.startsWith(":")) return;
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let newlineIdx: number;
          while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, newlineIdx);
            buffer = buffer.slice(newlineIdx + 1);
            processLine(line);
          }
        }
        buffer += decoder.decode();
        if (buffer.length > 0) {
          for (const line of buffer.split(/\r?\n/)) {
            processLine(line);
          }
        }
        dispatchEvent();
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }

      if (!donePayload) {
        throw new Error("Stream ended before the response was completed.");
      }

      const finalPayload = donePayload as DonePayload;
      if (seq !== requestSeqRef.current) return;

      const savedThread = finalPayload.thread;
      const savedUser = mapApiMessage(finalPayload.userMessage);
      const savedAssistant = mapApiMessage(finalPayload.assistantMessage);

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        savedUser,
        savedAssistant,
      ]);
      setActiveThreadId(savedThread.id);

      setHistoryThreads((prev) => {
        const existing = prev.find((t) => t.id === savedThread.id);
        if (existing) {
          const updated: HistoryThread = {
            ...existing,
            agentId,
            useEverything,
            selectedContextIds,
            time: "Just now",
            group: "Today",
            messages: [...existing.messages, savedUser, savedAssistant],
          };
          return [updated, ...prev.filter((t) => t.id !== savedThread.id)];
        }
        const created = mapApiThread({
          ...savedThread,
          messages: [finalPayload.userMessage, finalPayload.assistantMessage],
        });
        return [created, ...prev];
      });
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      setPrompt((cur) => (cur.trim() ? cur : text));
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("Generation stopped.");
        setLastFailedPrompt(text);
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Failed to send message");
        const noRetry = Boolean((err as { noRetry?: boolean } | null)?.noRetry);
        setLastFailedPrompt(noRetry ? null : text);
      }
    } finally {
      if (seq === requestSeqRef.current) {
        sendingRef.current = false;
        abortControllerRef.current = null;
        setStreamingContent("");
        setSending(false);
      }
      if (fundingMode === "kogsync_credits") {
        void loadCredits();
      }
    }
  };

  const handleCopy = (id: string, text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  return (
    <div className="flex h-full min-h-[calc(100vh-3.5rem)] w-full">
      {/* Hidden File Input for + Attach */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFilesAdded(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Collapsible History Rail */}
      {historyOpen && (
        <aside className="kogsync-drawer-enter hidden md:flex w-68 shrink-0 flex-col border-r border-border-subtle bg-sidebar">
          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-fg-default">
              <History className="h-3.5 w-3.5 text-fg-muted" />
              <span>History</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleNewThread}
                title="New thread"
                className="glass-pill inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium text-fg-default cursor-pointer"
              >
                <SquarePen className="h-3 w-3" />
                <span>New</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                title="Collapse history"
                aria-label="Collapse history"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
              >
                <PanelLeftClose className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="p-2.5 border-b border-border-subtle">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                aria-label="Search chats"
                placeholder="Search chats..."
                className="w-full rounded-lg border border-border-subtle bg-elevated/60 pl-8 pr-2.5 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-border-strong focus:outline-none"
              />
            </div>
          </div>

          <div className="kogsync-smooth-scroll flex-1 overflow-y-auto px-2 py-3 space-y-4 [contain:content]">
            {loadingThreads && (
              <div className="flex items-center justify-center py-6 text-xs text-fg-subtle gap-2">
                <FastSpinner />
                <TextShimmer>Loading history...</TextShimmer>
              </div>
            )}

            {!loadingThreads &&
              HISTORY_GROUPS.map((group) => {
                const items = filteredHistory.filter((t) => t.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group}>
                    <div className="px-2 mb-1.5 text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
                      {group}
                    </div>
                    <div className="space-y-1">
                      {items.map((thread) => {
                        const agent = getSubAgent(thread.agentId);
                        const isActive = activeThreadId === thread.id;
                        return (
                          <div
                            key={thread.id}
                            className={`group flex w-full flex-col gap-1.5 rounded-xl px-2.5 py-2 text-left ${
                              isActive
                                ? "surface-card border border-border-strong"
                                : "border border-transparent hover:bg-elevated hover:border-border-subtle"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => handleSelectThread(thread)}
                                className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left text-[10px] font-medium text-fg-muted cursor-pointer focus-visible:outline-none focus-visible:underline"
                              >
                                <AgentOrb gradient={agent.orbGradient} size="xs" />
                                <span className="truncate">{agent.name}</span>
                              </button>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px] text-fg-subtle">{thread.time}</span>
                                <HoldButton
                                  type="button"
                                  stopPropagation
                                  onConfirm={() => void handleDeleteThread(thread.id)}
                                  title="Hold to delete thread"
                                  aria-label={`Delete ${thread.title}`}
                                  className="flex h-6 w-6 items-center justify-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 rounded text-fg-subtle hover:text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </HoldButton>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSelectThread(thread)}
                              className="line-clamp-2 text-left text-xs leading-snug text-fg-default cursor-pointer focus-visible:outline-none focus-visible:underline"
                            >
                              {thread.title}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

            {!loadingThreads && filteredHistory.length === 0 && (
              <div className="px-2 py-6 text-center text-xs text-fg-subtle">
                {historySearch ? "No matching chats." : "No saved chats yet. Ask KogAI below."}
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Main AI Canvas */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {/* Sub-Agent Bar */}
        <div className="flex min-h-10 md:h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5">
          <div className="flex flex-wrap items-center gap-1">
            {!historyOpen && (
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-fg-muted hover:border-border-strong hover:text-fg-default cursor-pointer mr-1.5"
              >
                <PanelLeftOpen className="h-3.5 w-3.5" />
                <span>History</span>
              </button>
            )}

            {SUB_AGENTS.map((agent) => {
              const active = agent.id === agentId;
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setAgentId(agent.id)}
                  title={agent.role}
                  className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    active
                      ? "surface-card border border-border-strong text-fg-default"
                      : "border border-transparent text-fg-muted hover:text-fg-default hover:bg-white/[0.03]"
                  }`}
                >
                  <AgentOrb gradient={agent.orbGradient} size="xs" />
                  <span>{agent.name}</span>
                </button>
              );
            })}
          </div>

          {messages.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleNewThread}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default cursor-pointer"
              >
                <SquarePen className="h-3 w-3" />
                <span>Start from scratch</span>
              </button>
            </div>
          )}
        </div>

        {/* Centered Workspace Chat Area */}
        <div
          className={`mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 md:px-8 ${
            messages.length === 0 ? "justify-center py-10" : "py-6"
          }`}
        >
          {/* Active Conversation Thread */}
          {messages.length > 0 && (
            <div className="space-y-3 mb-6">
              {messages.map((msg, idx) => {
                const msgAgent = getSubAgent(msg.agentId);
                const prevUserPrompt =
                  msg.role === "assistant" && idx > 0 && messages[idx - 1]?.role === "user"
                    ? messages[idx - 1].content
                    : undefined;

                return msg.role === "user" ? (
                  <div key={msg.id} className="flex justify-end">
                    <div className="surface-card max-w-[82%] rounded-2xl border border-border-strong px-4 py-2.5 text-xs text-fg-default">
                      <div className="mb-1 text-[10px] font-medium text-fg-muted">
                        You · {msg.scope}
                      </div>
                      <p className="leading-relaxed">{msg.content}</p>
                    </div>
                  </div>
                ) : (
                  <div
                    key={msg.id}
                    className="surface-card rounded-2xl border border-border-subtle p-4 text-xs text-fg-default"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-medium text-fg-default">
                        <AgentOrb gradient={msgAgent.orbGradient} size="sm" />
                        <span>{msgAgent.name}</span>
                        <span className="rounded-md border border-border-subtle bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-fg-muted">
                          {msg.scope}
                        </span>
                        {msg.modelId && (
                          <span className="rounded-md border border-border-subtle bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-fg-subtle">
                            {msg.modelId}
                            {msg.usage?.totalTokens ? ` · ${msg.usage.totalTokens} tok` : ""}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-fg-muted hover:bg-white/[0.05] hover:text-fg-default cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="h-3 w-3 text-status-success" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="whitespace-pre-line leading-relaxed text-fg-muted">{msg.content}</p>
                    <AskActionBar
                      content={msg.content}
                      userPrompt={prevUserPrompt}
                      onSelectView={onSelectView}
                    />
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-border-subtle">
                        <span className="text-[10px] font-medium uppercase tracking-wider text-fg-subtle mr-1">
                          Sources:
                        </span>
                        {msg.sources.map((src) => (
                          <button
                            key={src.label}
                            type="button"
                            onClick={() => onSelectView(src.view)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-white/[0.025] px-2 py-1 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default cursor-pointer"
                          >
                            <span>{src.label}</span>
                            <ArrowRight className="h-2.5 w-2.5" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {sending && streamingContent && (
                <div
                  aria-live="polite"
                  className="surface-card rounded-2xl border border-border-subtle p-4 text-xs text-fg-default"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-medium text-fg-default">
                      <AgentOrb gradient={activeAgent.orbGradient} size="sm" />
                      <span>{activeAgent.name}</span>
                      {selectedModelId && (
                        <span className="rounded-md border border-border-subtle bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-fg-subtle">
                          {selectedModelId}
                        </span>
                      )}
                    </span>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                  </div>
                  <p className="whitespace-pre-line leading-relaxed text-fg-muted">
                    {streamingContent}
                  </p>
                </div>
              )}

              {sending && !streamingContent && (
                <div className="surface-card relative overflow-hidden flex items-center gap-2.5 rounded-2xl border border-border-subtle px-4 py-3 text-xs text-fg-muted">
                  <IndeterminateBar className="absolute inset-x-0 top-0" />
                  <FastSpinner />
                  <TextShimmer>
                    {activeAgent.name} is querying {workspaceName}
                    {selectedModelId ? ` via ${selectedModelId}` : ""}...
                  </TextShimmer>
                </div>
              )}
            </div>
          )}

          {/* Minimal Glass Composer with VS Code-Style Context Picker */}
          <div className="surface-card relative w-full rounded-2xl border border-border-subtle p-3.5 text-left focus-within:border-border-strong">
            {/* Attached Context Chips (when specific items are selected) */}
            {(!useEverything || attachedFiles.length > 0) && (
              <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                {useEverything && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                    <Globe className="h-3 w-3" />
                    <span>All</span>
                  </span>
                )}
                {(useEverything ? attachedFiles : selectedContextItems).map((item) => (
                  <span
                    key={item.id}
                    className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-elevated/60 px-2 py-0.5 text-[11px] font-medium text-fg-default"
                  >
                    {item.id.startsWith("calendar-") ? (
                      <CalendarIcon className="h-3 w-3 text-sky-500" />
                    ) : item.id.startsWith("email-") ? (
                      <Mail className="h-3 w-3 text-blue-500" />
                    ) : item.kind === "zone" ? (
                      <FolderKanban className="h-3 w-3 text-fg-muted" />
                    ) : item.kind === "file" ? (
                      <Paperclip className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <FileText className="h-3 w-3 text-fg-muted" />
                    )}
                    <span className="max-w-[160px] truncate">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => removeContextItem(item.id)}
                      aria-label={`Remove ${item.label}`}
                      className="ml-0.5 rounded p-0.5 text-fg-subtle hover:text-fg-default cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <textarea
              rows={3}
              value={prompt}
              aria-label={`Ask ${activeAgent.name}`}
              onChange={(e) => {
                const val = e.target.value;
                setPrompt(val);
                if (errorMsg) setErrorMsg(null);
                if (val.endsWith("@")) {
                  setContextPickerOpen(true);
                  setPlusMenuOpen(false);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={`Ask ${activeAgent.name} across ${scopeSummaryLabel}... (type @ to target pages, files, or zones)`}
              className="w-full resize-none bg-transparent text-sm text-fg-default placeholder:text-fg-subtle focus:outline-none"
            />

            {errorMsg && (
              <div
                role="alert"
                className="mb-2 flex items-center justify-between gap-2 text-[11px] font-medium text-rose-600 dark:text-rose-400"
              >
                <span>{errorMsg}</span>
                {lastFailedPrompt && !sending && (
                  <button
                    type="button"
                    onClick={() => void handleSend(lastFailedPrompt)}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-border-subtle">
              <div className="flex flex-wrap items-center gap-1.5">
                {/* + Attach Menu */}
                <div ref={plusRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen((o) => !o);
                      setContextPickerOpen(false);
                      setModelMenuOpen(false);
                    }}
                    title="Attach files or workspace context"
                    aria-label="Attach files or workspace context"
                    aria-haspopup="menu"
                    aria-expanded={plusMenuOpen}
                    className="glass-pill flex h-7 w-7 items-center justify-center rounded-lg border text-fg-muted hover:text-fg-default cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>

                  {plusMenuOpen && (
                    <div className="glass-popover absolute bottom-9 left-0 z-30 w-56 rounded-xl border border-border-strong p-1.5 shadow-2xl">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-fg-default hover:bg-elevated cursor-pointer"
                      >
                        <Paperclip className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Upload files from device...</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          setContextPickerOpen(true);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-fg-default hover:bg-elevated cursor-pointer"
                      >
                        <Layers className="h-3.5 w-3.5 text-fg-muted" />
                        <span>Select workspace zones &amp; pages</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          selectEverything();
                          setPlusMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-fg-default hover:bg-elevated cursor-pointer"
                      >
                        <Globe className="h-3.5 w-3.5 text-fg-muted" />
                        <span>Use All (Entire Workspace)</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Context Picker */}
                <div ref={pickerRef} className="relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setContextPickerOpen((o) => !o);
                      setPlusMenuOpen(false);
                      setModelMenuOpen(false);
                    }}
                    title="Target specific pages, files, or workspace zones"
                    aria-haspopup="menu"
                    aria-expanded={contextPickerOpen}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      useEverything
                        ? "border-border-strong bg-elevated text-fg-default"
                        : "border-border-subtle bg-elevated/40 text-fg-muted hover:text-fg-default"
                    }`}
                  >
                    <Globe className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    <span className="max-w-[180px] truncate">{scopeSummaryLabel}</span>
                    <ChevronDown className="h-3 w-3 opacity-60" />
                  </button>

                  {contextPickerOpen && (
                    <ContextPickerMenu
                      useEverything={useEverything}
                      showFinanceZone={showFinanceZone}
                      selectedContextIds={selectedContextIds}
                      workspacePages={livePages}
                      onSelectEverything={selectEverything}
                      onToggleContextId={toggleContextId}
                      onToggleLiveContextItem={toggleLiveContextItem}
                      onUpdateAttachedContent={updateAttachedFileContent}
                    />
                  )}
                </div>

                {/* AI Provider Selector */}
                <div ref={modelMenuRef} className="relative">
                  {loadingProviders ? (
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated/40 px-2.5 py-1 text-[11px] text-fg-subtle">
                      <FastSpinner className="h-3 w-3" />
                      <TextShimmer>Loading...</TextShimmer>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setModelMenuOpen((o) => !o);
                          setContextPickerOpen(false);
                          setPlusMenuOpen(false);
                        }}
                        aria-haspopup="menu"
                        aria-expanded={modelMenuOpen}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                          configuredProviders.length === 0
                            ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/15"
                            : "border-border-subtle bg-elevated/60 text-fg-default hover:border-border-strong"
                        }`}
                      >
                        {configuredProviders.length === 0 ? (
                          <Settings className="h-3 w-3 shrink-0" />
                        ) : selectedProviderId === "auto" ? (
                          <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                        ) : activeProvider?.logoSrc ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={activeProvider.logoSrc}
                            alt={activeProvider.name}
                            className={`h-3.5 w-3.5 object-contain shrink-0${activeProvider.darkInvert ? " dark:invert" : ""}`}
                          />
                        ) : null}
                        <span className="max-w-[160px] truncate">
                          {configuredProviders.length === 0
                            ? "Configure AI provider"
                            : selectedProviderId === "auto"
                              ? "Auto"
                              : selectedModelId || "Select model"}
                        </span>
                        {fundingMode === "kogsync_credits" &&
                          availableMicrocredits !== null &&
                          availableMicrocredits <= 0 && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0"
                              title="0.00 credits remaining"
                            />
                          )}
                        <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
                      </button>

                      {modelMenuOpen && (
                        <div className="glass-popover absolute bottom-9 left-0 z-30 w-72 rounded-xl border border-border-strong shadow-2xl overflow-hidden">
                          {/* Header */}
                          <div className="border-b border-border-subtle px-3 py-2">
                            <span className="text-[11px] font-semibold text-fg-default">
                              AI provider
                            </span>
                          </div>

                          {/* Auto + Collapsible Providers */}
                          <div className="max-h-80 overflow-y-auto p-1.5 space-y-0.5 [contain:content]">
                            {configuredProviders.length > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedProviderId("auto");
                                    setSelectedModelId("auto");
                                    setExpandedProviderId(null);
                                    safeSetStorage(`kogsync_ai_provider:${fundingMode}`, "auto");
                                    safeSetStorage(`kogsync_ai_model:${fundingMode}`, "auto");
                                    if (errorMsg) setErrorMsg(null);
                                    setModelMenuOpen(false);
                                  }}
                                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left cursor-pointer ${
                                    selectedProviderId === "auto"
                                      ? "bg-elevated text-fg-default"
                                      : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                    <div className="min-w-0">
                                      <div className="text-xs font-medium text-fg-default">
                                        Auto
                                      </div>
                                      <div className="text-[10px] text-fg-subtle truncate">
                                        Best available provider
                                      </div>
                                    </div>
                                  </div>
                                  {selectedProviderId === "auto" && (
                                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                  )}
                                </button>
                                <div className="my-1 border-t border-border-subtle" />
                              </>
                            )}

                            {providers.map((prov) => {
                              const isExpanded = expandedProviderId === prov.providerId;
                              const isActiveProvider = selectedProviderId === prov.providerId;
                              const hasModels = prov.configured && prov.models.length > 0;

                              return (
                                <div key={prov.providerId} className="rounded-lg">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!prov.configured) {
                                        setModelMenuOpen(false);
                                        onSelectView("settings");
                                        return;
                                      }
                                      setExpandedProviderId(isExpanded ? null : prov.providerId);
                                    }}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left cursor-pointer ${
                                      isActiveProvider
                                        ? "bg-elevated/70 text-fg-default"
                                        : "text-fg-muted hover:bg-elevated/50 hover:text-fg-default"
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {prov.logoSrc && (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img
                                          src={prov.logoSrc}
                                          alt={prov.name}
                                          className={`h-3.5 w-3.5 object-contain shrink-0${prov.darkInvert ? " dark:invert" : ""}`}
                                        />
                                      )}
                                      <span className="truncate text-xs font-medium text-fg-default">
                                        {prov.name}
                                      </span>
                                      {prov.configured && prov.source === "fallback" && (
                                        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1 py-0.5 text-[9px] text-amber-700 dark:text-amber-300">
                                          Fallback
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {!prov.configured ? (
                                        <Plus
                                          className="h-3.5 w-3.5 text-fg-subtle"
                                          aria-label={`Add ${prov.name} key in Settings`}
                                        />
                                      ) : hasModels ? (
                                        isExpanded ? (
                                          <ChevronDown className="h-3.5 w-3.5 text-fg-subtle" />
                                        ) : (
                                          <ChevronRight className="h-3.5 w-3.5 text-fg-subtle" />
                                        )
                                      ) : null}
                                    </div>
                                  </button>

                                  {isExpanded && prov.configured && prov.error && (
                                    <div className="px-7 py-1 text-[10px] text-amber-700 dark:text-amber-300">
                                      {prov.error}
                                    </div>
                                  )}

                                  {isExpanded && hasModels && (
                                    <div className="mt-0.5 space-y-0.5 pl-6 pr-1 pb-1">
                                      {prov.models.map((m) => {
                                        const isSelected =
                                          selectedProviderId === prov.providerId &&
                                          selectedModelId === m.id;
                                        return (
                                          <button
                                            key={`${prov.providerId}:${m.id}`}
                                            type="button"
                                            onClick={() => {
                                              setSelectedProviderId(prov.providerId);
                                              setSelectedModelId(m.id);
                                              safeSetStorage(
                                                `kogsync_ai_provider:${fundingMode}`,
                                                prov.providerId
                                              );
                                              safeSetStorage(
                                                `kogsync_ai_model:${fundingMode}`,
                                                m.id
                                              );
                                              if (errorMsg) setErrorMsg(null);
                                              setModelMenuOpen(false);
                                            }}
                                            className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] cursor-pointer ${
                                              isSelected
                                                ? "bg-elevated text-fg-default font-medium"
                                                : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                                            }`}
                                          >
                                            <span className="truncate">{m.label}</span>
                                            {isSelected && (
                                              <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Icon-only Footer */}
                          <div className="flex items-center justify-between border-t border-border-subtle bg-elevated/30 px-2.5 py-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setModelMenuOpen(false);
                                onSelectView("settings");
                              }}
                              title="View KogSync Credits & BYOK in Settings"
                              className="text-[10px] text-fg-subtle hover:text-fg-default cursor-pointer"
                            >
                              {fundingMode === "kogsync_credits" ? "KogSync Credits" : "BYOK"}
                            </button>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void loadProviders(true)}
                                title="Refresh models"
                                aria-label="Refresh models"
                                className="flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setModelMenuOpen(false);
                                  onSelectView("settings");
                                }}
                                title="API keys & funding settings"
                                aria-label="API keys and funding settings"
                                className="flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
                              >
                                <Settings className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  disabled
                  title="Voice input (coming soon)"
                  aria-label="Voice input"
                >
                  <Mic />
                </Button>
                {sending ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    onClick={handleStop}
                    title="Stop generation"
                    aria-label="Stop generation"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </Button>
                ) : (() => {
                  const noCredits =
                    fundingMode === "kogsync_credits" &&
                    availableMicrocredits !== null &&
                    availableMicrocredits <= 0;
                  const noProvider = !selectedProviderId || !selectedModelId;
                  const sendDisabled =
                    loadingProviders || !prompt.trim() || noProvider || noCredits;
                  const disabledReason = loadingProviders
                    ? "Loading available AI models..."
                    : noProvider
                      ? "Cannot send: no AI provider or model is configured. Select one in the menu or add a key in Settings."
                      : noCredits
                        ? fundingAvailability.byokConfigured
                          ? "Cannot send: 0.00 KogSync credits remaining. Switch to BYOK in the provider menu."
                          : "Cannot send: 0.00 KogSync credits remaining. Add a BYOK key in Settings."
                        : !prompt.trim()
                          ? "Type a message to send."
                          : null;

                  return (
                    <div className="relative group">
                      <Button
                        type="button"
                        variant="primary"
                        size="icon"
                        onClick={() => void handleSend()}
                        disabled={sendDisabled}
                        aria-label="Send prompt"
                      >
                        <Send />
                      </Button>
                      {sendDisabled && disabledReason && (
                        <div
                          role="tooltip"
                          className="glass-popover pointer-events-none absolute bottom-10 right-0 z-30 w-60 rounded-xl border border-border-strong px-3 py-2 text-[11px] leading-relaxed text-fg-default shadow-2xl opacity-0 group-hover:opacity-100"
                        >
                          {disabledReason}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Mobile History Strip (visible below md when sidebar is hidden) */}
          <section className="mt-8 md:hidden">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-fg-subtle">
                <History className="h-3.5 w-3.5" />
                <span>History</span>
              </h2>
            </div>
            <div className="space-y-1.5">
              {filteredHistory.slice(0, 4).map((thread) => {
                const agent = getSubAgent(thread.agentId);
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => handleSelectThread(thread)}
                    className="surface-card flex w-full items-center justify-between gap-2 rounded-xl border border-border-subtle px-3 py-2.5 text-left"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-fg-default">
                        {thread.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-fg-muted">
                        <AgentOrb gradient={agent.orbGradient} size="xs" />
                        <span>{agent.name}</span>
                        <span>· {thread.time}</span>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
