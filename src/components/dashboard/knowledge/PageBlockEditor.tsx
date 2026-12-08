"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bookmark,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Info,
  Lightbulb,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Smile,
  StickyNote,
  Table2,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  createBlockId,
  createDefaultBlock,
  extractPlainExcerpt,
  getUtf8ByteLength,
  hasForbiddenDataUri,
  isSafeHttpUrl,
  PAGE_CONTENT_MAX_BYTES,
  PAGE_CONTENT_WARN_BYTES,
  parseMarkdownToBlocks,
  serializeBlocksToMarkdown,
  type CalloutTone,
  type PageBlock,
  type PageBlockType,
} from "@/lib/knowledge/page-blocks";
import { FastSpinner } from "@/components/motion";
import type { KnowledgePage } from "./types";
import { PageWidgetBlock } from "./PageWidgetBlock";
import { PageDatabaseBlock } from "./PageDatabaseBlock";
import { PageGovernanceBar } from "./PageGovernanceBar";
import {
  isValidPageCoverUrl,
  PAGE_COVER_PRESETS,
  PAGE_ICON_PRESETS,
  resolvePageCoverGradient,
} from "@/lib/knowledge/appearance";
import {
  findAdjacentEditableBlockIndex,
  getLineColumnInfo,
  isCursorOnEdgeLine,
  placeCursorAtEdgeLine,
} from "@/lib/knowledge/block-navigation";

interface PageBlockEditorProps {
  page: KnowledgePage;
  allPages: KnowledgePage[];
  onNavigatePage: (pageId: string) => void;
  onSavePage: (
    pageId: string,
    updates: { title?: string; content?: string; excerpt?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdatePageMeta?: (patch: {
    icon?: string | null;
    coverUrl?: string | null;
    visibility?: "workspace" | "owner_only";
    verifiedAt?: string | null;
    verifiedUntil?: string | null;
  }) => void;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  category: "Basic" | "Structured" | "Widgets";
  keywords: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  create: () => PageBlock;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: "paragraph",
    label: "Text",
    description: "Plain paragraph block",
    category: "Basic",
    keywords: "text paragraph p",
    icon: Type,
    create: () => createDefaultBlock("paragraph"),
  },
  {
    id: "h1",
    label: "Heading 1",
    description: "Large section heading",
    category: "Basic",
    keywords: "h1 heading title",
    icon: Heading1,
    create: () => createDefaultBlock("h1"),
  },
  {
    id: "h2",
    label: "Heading 2",
    description: "Medium section heading",
    category: "Basic",
    keywords: "h2 heading subtitle",
    icon: Heading2,
    create: () => createDefaultBlock("h2"),
  },
  {
    id: "h3",
    label: "Heading 3",
    description: "Small section heading",
    category: "Basic",
    keywords: "h3 heading",
    icon: Heading3,
    create: () => createDefaultBlock("h3"),
  },
  {
    id: "todo",
    label: "To-do list",
    description: "Track tasks with checkboxes",
    category: "Basic",
    keywords: "todo task check checkbox",
    icon: CheckSquare,
    create: () => createDefaultBlock("todo"),
  },
  {
    id: "bullet",
    label: "Bulleted list",
    description: "Simple bullet point",
    category: "Basic",
    keywords: "bullet list ul",
    icon: List,
    create: () => createDefaultBlock("bullet"),
  },
  {
    id: "numbered",
    label: "Numbered list",
    description: "Ordered list item",
    category: "Basic",
    keywords: "numbered list ol",
    icon: ListOrdered,
    create: () => createDefaultBlock("numbered"),
  },
  {
    id: "toggle",
    label: "Toggle list",
    description: "Collapsible section",
    category: "Basic",
    keywords: "toggle collapse accordion",
    icon: ChevronRight,
    create: () => createDefaultBlock("toggle"),
  },
  {
    id: "quote",
    label: "Quote",
    description: "Capture a highlight or quote",
    category: "Basic",
    keywords: "quote blockquote",
    icon: Quote,
    create: () => createDefaultBlock("quote"),
  },
  {
    id: "divider",
    label: "Divider",
    description: "Visual horizontal separator",
    category: "Basic",
    keywords: "divider hr line",
    icon: Minus,
    create: () => createDefaultBlock("divider"),
  },
  {
    id: "callout",
    label: "Callout",
    description: "Highlighted note, tip, or warning",
    category: "Structured",
    keywords: "callout alert info warning tip",
    icon: Lightbulb,
    create: () => createDefaultBlock("callout"),
  },
  {
    id: "code",
    label: "Code block",
    description: "Monospace code snippet",
    category: "Structured",
    keywords: "code snippet pre",
    icon: Code2,
    create: () => createDefaultBlock("code"),
  },
  {
    id: "table",
    label: "Table",
    description: "Editable rows and columns",
    category: "Structured",
    keywords: "table grid rows columns",
    icon: Table2,
    create: () => createDefaultBlock("table"),
  },
  {
    id: "database",
    label: "Database",
    description: "Table, Board, and Calendar views",
    category: "Structured",
    keywords: "database db tracker board calendar table",
    icon: Table2,
    create: () => createDefaultBlock("database"),
  },
  {
    id: "bookmark",
    label: "Web bookmark",
    description: "Link card with title and URL",
    category: "Structured",
    keywords: "bookmark link url web",
    icon: Bookmark,
    create: () => createDefaultBlock("bookmark"),
  },
  {
    id: "page_link",
    label: "Link to page",
    description: "Reference another workspace page",
    category: "Structured",
    keywords: "page link mention reference",
    icon: FileText,
    create: () => createDefaultBlock("page_link"),
  },
  {
    id: "widget-kpi",
    label: "KPI Metric Widget",
    description: "Live or custom KPI card",
    category: "Widgets",
    keywords: "widget kpi metric card",
    icon: BarChart3,
    create: () => ({
      ...createDefaultBlock("widget"),
      id: createBlockId(),
      type: "widget",
      title: "KPI Metric",
      subtitle: "Key performance indicator",
      widgetType: "kpi",
      dataSource: "custom",
      config: {
        accent: "emerald",
        labels: ["W1", "W2", "W3", "W4", "Now"],
        series: [{ name: "Value", values: [24, 38, 45, 62, 78], color: "emerald" }],
        deltaLabel: "+25% vs prior",
      },
    }),
  },
  {
    id: "widget-area",
    label: "Area Chart Widget",
    description: "Trend chart inside your page",
    category: "Widgets",
    keywords: "widget chart area graph trend",
    icon: BarChart3,
    create: () => ({
      id: createBlockId(),
      type: "widget",
      title: "Trend Overview",
      subtitle: "5-period trajectory",
      widgetType: "area",
      dataSource: "custom",
      config: {
        accent: "iris",
        labels: ["Mon", "Tue", "Wed", "Thu", "Fri"],
        series: [{ name: "Activity", values: [18, 32, 28, 46, 59], color: "iris" }],
      },
    }),
  },
  {
    id: "widget-bar",
    label: "Bar Chart Widget",
    description: "Compare categories side by side",
    category: "Widgets",
    keywords: "widget bar chart",
    icon: BarChart3,
    create: () => ({
      id: createBlockId(),
      type: "widget",
      title: "Category Breakdown",
      subtitle: "Comparison view",
      widgetType: "bar",
      dataSource: "custom",
      config: {
        accent: "blue",
        labels: ["Q1", "Q2", "Q3", "Q4"],
        series: [{ name: "Output", values: [40, 58, 72, 85], color: "blue" }],
      },
    }),
  },
  {
    id: "widget-donut",
    label: "Donut Chart Widget",
    description: "Proportional distribution chart",
    category: "Widgets",
    keywords: "widget donut pie chart",
    icon: BarChart3,
    create: () => ({
      id: createBlockId(),
      type: "widget",
      title: "Distribution",
      subtitle: "Share by segment",
      widgetType: "donut",
      dataSource: "custom",
      config: {
        accent: "teal",
        labels: ["Core", "Growth", "Ops"],
        series: [{ name: "Share", values: [48, 32, 20], color: "teal" }],
      },
    }),
  },
  {
    id: "widget-live",
    label: "Live Workspace Metric",
    description: "Connected to live workspace stats",
    category: "Widgets",
    keywords: "widget live workspace members",
    icon: BarChart3,
    create: () => ({
      id: createBlockId(),
      type: "widget",
      title: "Workspace Members",
      subtitle: "Live workspace count",
      widgetType: "kpi",
      dataSource: "live_workspace",
      config: {
        accent: "emerald",
        metricKey: "live_members",
      },
    }),
  },
];

function AutoResizeTextarea({
  value,
  onChange,
  onKeyDown,
  onPaste,
  onFocus,
  onBlur,
  placeholder,
  className,
  textareaRef,
  ariaLabel,
}: {
  value: string;
  onChange: (val: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  placeholder?: string;
  className?: string;
  textareaRef?: (el: HTMLTextAreaElement | null) => void;
  ariaLabel?: string;
}) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={(el) => {
        localRef.current = el;
        textareaRef?.(el);
      }}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
      onBlur={onBlur}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={`w-full resize-none overflow-hidden bg-transparent focus:outline-none ${className ?? ""}`}
    />
  );
}

const CALLOUT_TONE_STYLES: Record<
  CalloutTone,
  { border: string; bg: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; label: string }
> = {
  info: {
    border: "border-blue-500/30",
    bg: "bg-blue-500/8",
    icon: Info,
    label: "Info",
  },
  tip: {
    border: "border-emerald-500/30",
    bg: "bg-emerald-500/8",
    icon: Lightbulb,
    label: "Tip",
  },
  warning: {
    border: "border-amber-500/35",
    bg: "bg-amber-500/10",
    icon: AlertTriangle,
    label: "Warning",
  },
  note: {
    border: "border-border-strong",
    bg: "bg-elevated",
    icon: StickyNote,
    label: "Note",
  },
};

function getDraftKey(pageId: string) {
  return `kogsync:page-draft:${pageId}`;
}

export function PageBlockEditor({
  page,
  allPages,
  onNavigatePage,
  onSavePage,
  onUpdatePageMeta,
}: PageBlockEditorProps) {
  const initialContent =
    page.content ?? `# ${page.title}\n\n${page.excerpt || ""}`.trim();

  const [title, setTitle] = useState(page.title);
  const [icon, setIcon] = useState<string | null>(page.icon ?? null);
  const [coverUrl, setCoverUrl] = useState<string | null>(page.coverUrl ?? null);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [customCoverInput, setCustomCoverInput] = useState("");
  const [coverError, setCoverError] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<PageBlock[]>(() =>
    parseMarkdownToBlocks(initialContent)
  );
  const [saveStatus, setSaveStatus] = useState<
    "saved" | "dirty" | "saving" | "error"
  >("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pasteWarning, setPasteWarning] = useState<string | null>(null);
  const [openToggles, setOpenToggles] = useState<Record<string, boolean>>({});
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  // Slash menu state
  const [slashTargetId, setSlashTargetId] = useState<string | null>(null);
  const [slashQuery, setSlashQuery] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const slashMenuRef = useRef<HTMLDivElement | null>(null);
  const appearanceControlsRef = useRef<HTMLDivElement | null>(null);
  const inputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const pendingFocusId = useRef<string | null>(null);
  const pendingCursorOffset = useRef<number | null>(null);
  const lastSavedSignatureRef = useRef<string>(
    `${page.title}\0${serializeBlocksToMarkdown(parseMarkdownToBlocks(initialContent))}`
  );
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestStateRef = useRef({ title, blocks, pageId: page.id });
  latestStateRef.current = { title, blocks, pageId: page.id };

  useEffect(() => {
    setIcon(page.icon ?? null);
    setCoverUrl(page.coverUrl ?? null);
    setIconPickerOpen(false);
    setCoverPickerOpen(false);
    setCoverError(null);
    if (page.title === "Untitled" && (page.content ?? "").trim() === "") {
      requestAnimationFrame(() => {
        titleInputRef.current?.focus();
        titleInputRef.current?.select();
      });
    }
  }, [page.id, page.icon, page.coverUrl, page.title, page.content]);

  const persistAppearance = useCallback(
    async (patch: { icon?: string | null; coverUrl?: string | null }) => {
      if (patch.icon !== undefined) setIcon(patch.icon);
      if (patch.coverUrl !== undefined) setCoverUrl(patch.coverUrl);
      onUpdatePageMeta?.(patch);
      try {
        const res = await fetch(`/api/knowledge/pages/${page.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setCoverError(typeof data.error === "string" ? data.error : "Failed to save appearance");
        }
      } catch {
        setCoverError("Failed to save appearance");
      }
    },
    [page.id, onUpdatePageMeta]
  );

  useEffect(() => {
    if (!slashTargetId) return;
    const activeEl = slashMenuRef.current?.querySelector<HTMLElement>(
      '[data-slash-active="true"]'
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [slashIndex, slashTargetId]);

  useEffect(() => {
    if (!slashTargetId) return;
    const onPointerDown = (e: PointerEvent) => {
      if (slashMenuRef.current && !slashMenuRef.current.contains(e.target as Node)) {
        setSlashTargetId(null);
        setSlashQuery("");
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSlashTargetId(null);
        setSlashQuery("");
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [slashTargetId]);

  useEffect(() => {
    if (!iconPickerOpen && !coverPickerOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        appearanceControlsRef.current &&
        !appearanceControlsRef.current.contains(e.target as Node)
      ) {
        setIconPickerOpen(false);
        setCoverPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIconPickerOpen(false);
        setCoverPickerOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [iconPickerOpen, coverPickerOpen]);

  // Sync when switching to a different page or when lazy-loaded content arrives
  useEffect(() => {
    const baseContent =
      page.content ?? `# ${page.title}\n\n${page.excerpt || ""}`.trim();
    let restoredTitle = page.title;
    let restoredContent = baseContent;

    try {
      const rawDraft = sessionStorage.getItem(getDraftKey(page.id));
      if (rawDraft) {
        const draft = JSON.parse(rawDraft) as { title?: string; content?: string };
        if (typeof draft.content === "string" && draft.content !== baseContent) {
          restoredContent = draft.content;
          if (typeof draft.title === "string" && draft.title.trim()) {
            restoredTitle = draft.title;
          }
          setSaveStatus("dirty");
        } else {
          setSaveStatus("saved");
        }
      } else {
        setSaveStatus("saved");
      }
    } catch {
      setSaveStatus("saved");
    }

    const parsed = parseMarkdownToBlocks(restoredContent);
    setTitle(restoredTitle);
    setBlocks(parsed);
    setSaveError(null);
    setSlashTargetId(null);
    lastSavedSignatureRef.current = `${page.title}\0${serializeBlocksToMarkdown(
      parseMarkdownToBlocks(baseContent)
    )}`;
  }, [page.id, page.content, page.title, page.excerpt]);

  // Focus newly inserted block (and restore exact cursor offset when splitting/merging)
  useEffect(() => {
    if (!pendingFocusId.current) return;
    const id = pendingFocusId.current;
    const offset = pendingCursorOffset.current;
    pendingFocusId.current = null;
    pendingCursorOffset.current = null;
    requestAnimationFrame(() => {
      const el = inputRefs.current[id];
      if (!el) return;
      el.focus();
      if (offset !== null) {
        const clamped = Math.min(Math.max(0, offset), el.value.length);
        el.setSelectionRange(clamped, clamped);
      }
    });
  }, [blocks]);

  const serializedContent = useMemo(
    () => serializeBlocksToMarkdown(blocks),
    [blocks]
  );
  const contentBytes = useMemo(
    () => getUtf8ByteLength(serializedContent),
    [serializedContent]
  );
  const isOverLimit = contentBytes > PAGE_CONTENT_MAX_BYTES;
  const isNearLimit = contentBytes >= PAGE_CONTENT_WARN_BYTES;

  const persistNow = useCallback(
    async (overrideTitle?: string, overrideBlocks?: PageBlock[]) => {
      const activeTitle = (overrideTitle ?? latestStateRef.current.title).trim() || "Untitled";
      const activeBlocks = overrideBlocks ?? latestStateRef.current.blocks;
      const activePageId = latestStateRef.current.pageId;
      const serialized = serializeBlocksToMarkdown(activeBlocks);

      if (getUtf8ByteLength(serialized) > PAGE_CONTENT_MAX_BYTES) {
        setSaveStatus("error");
        setSaveError("Page exceeds the 150 KB storage limit. Trim content before saving.");
        return;
      }

      if (hasForbiddenDataUri(serialized)) {
        setSaveStatus("error");
        setSaveError("Embedded base64/data URIs are not permitted.");
        return;
      }

      const signature = `${activeTitle}\0${serialized}`;
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      if (signature === lastSavedSignatureRef.current) {
        setSaveStatus("saved");
        try {
          sessionStorage.removeItem(getDraftKey(activePageId));
        } catch {
          // ignore
        }
        return;
      }

      setSaveStatus("saving");
      setSaveError(null);

      const res = await onSavePage(activePageId, {
        title: activeTitle,
        content: serialized,
        excerpt: extractPlainExcerpt(serialized, 240),
      });

      if (res.ok) {
        lastSavedSignatureRef.current = signature;
        setSaveStatus("saved");
        try {
          sessionStorage.removeItem(getDraftKey(activePageId));
        } catch {
          // ignore
        }
      } else {
        setSaveStatus("error");
        setSaveError(res.error || "Failed to save changes");
      }
    },
    [onSavePage]
  );

  // Schedule debounced auto-save & Tier-1 sessionStorage draft backup
  useEffect(() => {
    const cleanTitle = title.trim() || "Untitled";
    const signature = `${cleanTitle}\0${serializedContent}`;
    if (signature === lastSavedSignatureRef.current) {
      return;
    }

    setSaveStatus((prev) => (prev === "saving" ? prev : "dirty"));

    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
    }
    draftTimerRef.current = setTimeout(() => {
      draftTimerRef.current = null;
      try {
        sessionStorage.setItem(
          getDraftKey(page.id),
          JSON.stringify({ title: cleanTitle, content: serializedContent })
        );
      } catch {
        // ignore storage quota
      }
    }, 400);

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = setTimeout(() => {
      void persistNow(cleanTitle, blocks);
    }, 1800);

    return () => {
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [title, serializedContent, blocks, page.id, persistNow]);

  // Flush on Cmd/Ctrl+S and pagehide
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (draftTimerRef.current) {
          clearTimeout(draftTimerRef.current);
          draftTimerRef.current = null;
        }
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        void persistNow();
      }
    };
    const flushDraftAndKeepalive = () => {
      const cleanTitle = latestStateRef.current.title.trim() || "Untitled";
      const serialized = serializeBlocksToMarkdown(latestStateRef.current.blocks);
      const signature = `${cleanTitle}\0${serialized}`;
      if (signature !== lastSavedSignatureRef.current) {
        try {
          sessionStorage.setItem(
            getDraftKey(latestStateRef.current.pageId),
            JSON.stringify({ title: cleanTitle, content: serialized })
          );
        } catch {
          // ignore storage quota
        }
        if (
          getUtf8ByteLength(serialized) <= PAGE_CONTENT_MAX_BYTES &&
          !hasForbiddenDataUri(serialized)
        ) {
          void fetch(`/api/knowledge/pages/${latestStateRef.current.pageId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body: JSON.stringify({
              title: cleanTitle,
              content: serialized,
              excerpt: extractPlainExcerpt(serialized, 240),
            }),
          }).catch(() => {});
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pagehide", flushDraftAndKeepalive);
    return () => {
      flushDraftAndKeepalive();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pagehide", flushDraftAndKeepalive);
    };
  }, [persistNow]);

  const filteredSlashCommands = useMemo(() => {
    const q = slashQuery.trim().toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [slashQuery]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashQuery, slashTargetId]);

  const updateBlock = (id: string, updater: (b: PageBlock) => PageBlock) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? updater(b) : b)));
  };

  const insertBlockAfter = (afterId: string, newBlock: PageBlock) => {
    pendingFocusId.current = newBlock.id;
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === afterId);
      if (idx === -1) return [...prev, newBlock];
      return [...prev.slice(0, idx + 1), newBlock, ...prev.slice(idx + 1)];
    });
  };

  const replaceBlock = (targetId: string, newBlock: PageBlock) => {
    pendingFocusId.current = newBlock.id;
    setBlocks((prev) => prev.map((b) => (b.id === targetId ? newBlock : b)));
  };

  const deleteBlock = (id: string) => {
    setBlocks((prev) => {
      if (prev.length <= 1) {
        const fresh = createDefaultBlock("paragraph");
        pendingFocusId.current = fresh.id;
        return [fresh];
      }
      const idx = prev.findIndex((b) => b.id === id);
      const next = prev.filter((b) => b.id !== id);
      const focusTarget = next[Math.max(0, idx - 1)];
      if (focusTarget) pendingFocusId.current = focusTarget.id;
      return next;
    });
  };

  const moveBlock = (id: string, dir: -1 | 1) => {
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      const target = idx + dir;
      if (idx === -1 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      if (!item) return prev;
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const duplicateBlock = (id: string) => {
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      if (idx === -1) return prev;
      const clone: PageBlock = {
        ...structuredClone(prev[idx]!),
        id: createBlockId(),
      };
      pendingFocusId.current = clone.id;
      return [...prev.slice(0, idx + 1), clone, ...prev.slice(idx + 1)];
    });
  };

  const turnIntoBlock = (id: string, nextType: PageBlockType) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== id) return b;
        const text = "text" in b ? b.text : "";
        const fresh = createDefaultBlock(nextType);
        if ("text" in fresh) {
          return { ...fresh, id: b.id, text };
        }
        return { ...fresh, id: b.id };
      })
    );
    pendingFocusId.current = id;
  };

  const handleApplySlashCommand = (item: SlashCommandItem) => {
    if (!slashTargetId) return;
    const targetBlock = blocks.find((b) => b.id === slashTargetId);
    const created = item.create();
    if (
      targetBlock &&
      targetBlock.type === "paragraph" &&
      (targetBlock.text === "" || targetBlock.text.startsWith("/"))
    ) {
      replaceBlock(slashTargetId, created);
    } else {
      insertBlockAfter(slashTargetId, created);
    }
    setSlashTargetId(null);
    setSlashQuery("");
  };

  const handlePasteCheck = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData("text/plain");
    if (pasted && hasForbiddenDataUri(pasted)) {
      e.preventDefault();
      setPasteWarning(
        "Embedded base64/data URIs were blocked to protect workspace storage. Use a web bookmark URL instead."
      );
      setTimeout(() => setPasteWarning(null), 5000);
    }
  };

  const handleTextChange = (block: PageBlock, nextVal: string) => {
    if (hasForbiddenDataUri(nextVal)) {
      setPasteWarning("Embedded base64/data URIs are not permitted.");
      setTimeout(() => setPasteWarning(null), 5000);
      return;
    }

    // Slash menu trigger in paragraph
    if (block.type === "paragraph") {
      if (nextVal.startsWith("/")) {
        setSlashTargetId(block.id);
        setSlashQuery(nextVal.slice(1));
      } else if (slashTargetId === block.id) {
        setSlashTargetId(null);
        setSlashQuery("");
      }

      // Markdown shortcuts
      if (nextVal === "# ") return turnIntoBlock(block.id, "h1");
      if (nextVal === "## ") return turnIntoBlock(block.id, "h2");
      if (nextVal === "### ") return turnIntoBlock(block.id, "h3");
      if (nextVal === "- " || nextVal === "* ") return turnIntoBlock(block.id, "bullet");
      if (nextVal === "1. ") return turnIntoBlock(block.id, "numbered");
      if (nextVal === "[] " || nextVal === "[ ] ") return turnIntoBlock(block.id, "todo");
      if (nextVal === "> ") return turnIntoBlock(block.id, "quote");
      if (nextVal === "---") {
        replaceBlock(block.id, { id: block.id, type: "divider" });
        insertBlockAfter(block.id, createDefaultBlock("paragraph"));
        return;
      }
      if (nextVal === "```") {
        return replaceBlock(block.id, {
          id: block.id,
          type: "code",
          language: "typescript",
          code: "",
        });
      }
    }

    updateBlock(block.id, (b) => ("text" in b ? { ...b, text: nextVal } : b));
  };

  const handleTextKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    block: PageBlock,
    index: number
  ) => {
    // Slash menu keyboard navigation
    if (slashTargetId === block.id) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) =>
          filteredSlashCommands.length === 0
            ? 0
            : (i + 1) % filteredSlashCommands.length
        );
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) =>
          filteredSlashCommands.length === 0
            ? 0
            : (i - 1 + filteredSlashCommands.length) % filteredSlashCommands.length
        );
        return;
      }
      if (e.key === "Enter" && filteredSlashCommands.length > 0) {
        e.preventDefault();
        const chosen = filteredSlashCommands[slashIndex] ?? filteredSlashCommands[0];
        if (chosen) handleApplySlashCommand(chosen);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashTargetId(null);
        setSlashQuery("");
        return;
      }
    }

    if ((e.altKey || ((e.metaKey || e.ctrlKey) && e.shiftKey)) && e.key === "ArrowUp") {
      e.preventDefault();
      pendingFocusId.current = block.id;
      pendingCursorOffset.current = e.currentTarget.selectionStart;
      moveBlock(block.id, -1);
      return;
    }
    if ((e.altKey || ((e.metaKey || e.ctrlKey) && e.shiftKey)) && e.key === "ArrowDown") {
      e.preventDefault();
      pendingFocusId.current = block.id;
      pendingCursorOffset.current = e.currentTarget.selectionStart;
      moveBlock(block.id, 1);
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateBlock(block.id);
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const currentText = "text" in block ? block.text : "";
      const isListType =
        block.type === "bullet" || block.type === "numbered" || block.type === "todo";

      if (isListType && currentText.trim() === "") {
        turnIntoBlock(block.id, "paragraph");
        return;
      }

      const selStart = el.selectionStart ?? currentText.length;
      const selEnd = el.selectionEnd ?? selStart;
      const before = currentText.slice(0, selStart);
      const after = currentText.slice(selEnd);

      const nextType: PageBlockType = isListType ? block.type : "paragraph";
      const created = createDefaultBlock(nextType);
      const newBlock: PageBlock =
        "text" in created ? { ...created, text: after } : created;

      pendingFocusId.current = newBlock.id;
      pendingCursorOffset.current = 0;
      setBlocks((prev) => {
        const idx = prev.findIndex((b) => b.id === block.id);
        if (idx === -1) return [...prev, newBlock];
        const updatedCurrent =
          "text" in block ? { ...block, text: before } : block;
        return [
          ...prev.slice(0, idx),
          updatedCurrent,
          newBlock,
          ...prev.slice(idx + 1),
        ];
      });
      return;
    }

    if (e.key === "Backspace") {
      const el = e.currentTarget;
      const currentText = "text" in block ? block.text : "";
      const atStart = el.selectionStart === 0 && el.selectionEnd === 0;

      if (atStart && block.type !== "paragraph") {
        e.preventDefault();
        pendingCursorOffset.current = 0;
        turnIntoBlock(block.id, "paragraph");
        return;
      }

      if (atStart && blocks.length > 1) {
        if (currentText === "") {
          e.preventDefault();
          const prevIdx = findAdjacentEditableBlockIndex(
            blocks,
            index,
            -1,
            (id) => Boolean(inputRefs.current[id])
          );
          if (prevIdx !== -1) {
            const prevBlock = blocks[prevIdx]!;
            pendingCursorOffset.current =
              "text" in prevBlock ? prevBlock.text.length : 0;
          }
          deleteBlock(block.id);
          return;
        }

        // Merge non-empty paragraph text into the end of the previous text block
        const prevBlock = blocks[index - 1];
        if (prevBlock && "text" in prevBlock) {
          e.preventDefault();
          const joinOffset = prevBlock.text.length;
          pendingFocusId.current = prevBlock.id;
          pendingCursorOffset.current = joinOffset;
          setBlocks((prev) =>
            prev
              .map((b) =>
                b.id === prevBlock.id && "text" in b
                  ? { ...b, text: b.text + currentText }
                  : b
              )
              .filter((b) => b.id !== block.id)
          );
          return;
        }
      }
    }

    if (e.key === "ArrowUp") {
      const el = e.currentTarget;
      if (isCursorOnEdgeLine(el, "first")) {
        e.preventDefault();
        const { columnInLine } = getLineColumnInfo(el.value, el.selectionStart);
        const prevIdx = findAdjacentEditableBlockIndex(
          blocks,
          index,
          -1,
          (id) => Boolean(inputRefs.current[id])
        );
        if (prevIdx !== -1) {
          const prevEl = inputRefs.current[blocks[prevIdx]!.id];
          if (prevEl) {
            placeCursorAtEdgeLine(prevEl, "last", columnInLine);
          }
        } else if (titleInputRef.current) {
          const titleEl = titleInputRef.current;
          const pos = Math.min(columnInLine, titleEl.value.length);
          titleEl.focus();
          titleEl.setSelectionRange(pos, pos);
        }
        return;
      }
    }

    if (e.key === "ArrowDown") {
      const el = e.currentTarget;
      if (isCursorOnEdgeLine(el, "last")) {
        const nextIdx = findAdjacentEditableBlockIndex(
          blocks,
          index,
          1,
          (id) => Boolean(inputRefs.current[id])
        );
        if (nextIdx !== -1) {
          e.preventDefault();
          const { columnInLine } = getLineColumnInfo(el.value, el.selectionEnd);
          const nextEl = inputRefs.current[blocks[nextIdx]!.id];
          if (nextEl) {
            placeCursorAtEdgeLine(nextEl, "first", columnInLine);
          }
        }
        return;
      }
    }

    if (e.key === "ArrowLeft") {
      const el = e.currentTarget;
      if (el.selectionStart === 0 && el.selectionEnd === 0) {
        e.preventDefault();
        const prevIdx = findAdjacentEditableBlockIndex(
          blocks,
          index,
          -1,
          (id) => Boolean(inputRefs.current[id])
        );
        if (prevIdx !== -1) {
          const prevEl = inputRefs.current[blocks[prevIdx]!.id];
          if (prevEl) {
            const end = prevEl.value.length;
            prevEl.focus();
            prevEl.setSelectionRange(end, end);
          }
        } else if (titleInputRef.current) {
          const titleEl = titleInputRef.current;
          const end = titleEl.value.length;
          titleEl.focus();
          titleEl.setSelectionRange(end, end);
        }
        return;
      }
    }

    if (e.key === "ArrowRight") {
      const el = e.currentTarget;
      if (
        el.selectionStart === el.value.length &&
        el.selectionEnd === el.value.length
      ) {
        const nextIdx = findAdjacentEditableBlockIndex(
          blocks,
          index,
          1,
          (id) => Boolean(inputRefs.current[id])
        );
        if (nextIdx !== -1) {
          e.preventDefault();
          const nextEl = inputRefs.current[blocks[nextIdx]!.id];
          if (nextEl) {
            nextEl.focus();
            nextEl.setSelectionRange(0, 0);
          }
        }
        return;
      }
    }
  };

  let numberedCounter = 0;
  const coverGradient = resolvePageCoverGradient(coverUrl);

  return (
    <div className="mx-auto w-[90%] max-w-5xl space-y-6 pb-20">
      {/* Notion-style Cover Image / Gradient Banner */}
      {coverUrl && (
        <div className="group/cover relative h-40 w-full overflow-hidden rounded-2xl border border-border-subtle">
          {coverGradient ? (
            <div className="h-full w-full" style={{ background: coverGradient }} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverUrl}
              alt="Page cover"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          )}
          <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 opacity-0 transition-opacity group-hover/cover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => {
                setCoverPickerOpen((v) => !v);
                setIconPickerOpen(false);
              }}
              className="rounded-lg border border-white/20 bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-black/80 cursor-pointer"
            >
              Change cover
            </button>
            <button
              type="button"
              aria-label="Remove cover"
              onClick={() => void persistAppearance({ coverUrl: null })}
              className="rounded-lg border border-white/20 bg-black/60 p-1 text-white hover:bg-black/80 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Page Title & Save Status Bar */}
      <div className="group/header space-y-2 border-b border-border-subtle pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-fg-subtle">
            <span>Updated {page.updatedAt}</span>
            {isNearLimit && (
              <>
                <span>·</span>
                <span className={isOverLimit ? "text-status-error font-semibold" : "text-amber-600 dark:text-amber-400"}>
                  {Math.round(contentBytes / 1024)} / {Math.round(PAGE_CONTENT_MAX_BYTES / 1024)} KB
                </span>
              </>
            )}
          </div>

          <PageGovernanceBar
            pageId={page.id}
            visibility={page.visibility ?? "workspace"}
            verifiedAt={page.verifiedAt ?? null}
            verifiedUntil={page.verifiedUntil ?? null}
            onMetaUpdated={(patch) => onUpdatePageMeta?.(patch)}
          />

          <div className="flex items-center gap-2">
            {saveStatus === "saving" && (
              <span className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
                <FastSpinner className="h-3 w-3" />
                Saving…
              </span>
            )}
            {saveStatus === "saved" && (
              <span className="inline-flex items-center gap-1 text-xs text-fg-subtle">
                <Check strokeWidth={1.5} className="h-3.5 w-3.5 text-emerald-500" />
                Saved
              </span>
            )}
            {saveStatus === "dirty" && (
              <button
                type="button"
                onClick={() => void persistNow()}
                className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-xs text-fg-default hover:border-border-strong cursor-pointer"
              >
                Save now
              </button>
            )}
            {saveStatus === "error" && (
              <button
                type="button"
                onClick={() => void persistNow()}
                className="inline-flex items-center gap-1 rounded-md border border-status-error/40 bg-status-error/10 px-2 py-0.5 text-xs text-status-error cursor-pointer"
                title={saveError ?? "Retry save"}
              >
                <AlertCircle strokeWidth={1.5} className="h-3 w-3" />
                <span>{saveError ? "Retry save" : "Save failed"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Notion-style Icon + Add Icon / Add Cover Controls */}
        <div ref={appearanceControlsRef} className="relative flex flex-wrap items-center gap-2 pt-1">
          {icon && (
            <button
              type="button"
              aria-label="Change page icon"
              onClick={() => {
                setIconPickerOpen((v) => !v);
                setCoverPickerOpen(false);
              }}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-elevated text-2xl hover:border-border-strong cursor-pointer"
            >
              {icon}
            </button>
          )}
          <div
            className={`flex items-center gap-1.5 text-xs text-fg-muted transition-opacity ${
              icon && coverUrl
                ? "opacity-0 group-hover/header:opacity-100 focus-within:opacity-100"
                : "opacity-80 hover:opacity-100"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setIconPickerOpen((v) => !v);
                setCoverPickerOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-elevated hover:text-fg-default cursor-pointer"
            >
              <Smile className="h-3.5 w-3.5" />
              <span>{icon ? "Change icon" : "Add icon"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCoverPickerOpen((v) => !v);
                setIconPickerOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-elevated hover:text-fg-default cursor-pointer"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>{coverUrl ? "Change cover" : "Add cover"}</span>
            </button>
          </div>

          {iconPickerOpen && (
            <div className="absolute left-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-border-strong bg-white/95 dark:bg-[#141417]/98 p-3 shadow-2xl ring-1 ring-black/5 dark:ring-white/10 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-fg-muted">
                <span>Choose an icon</span>
                {icon && (
                  <button
                    type="button"
                    onClick={() => {
                      void persistAppearance({ icon: null });
                      setIconPickerOpen(false);
                    }}
                    className="text-fg-subtle hover:text-status-error cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {PAGE_ICON_PRESETS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      void persistAppearance({ icon: emoji });
                      setIconPickerOpen(false);
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-lg hover:bg-elevated cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}

          {coverPickerOpen && (
            <div className="absolute left-0 top-full z-50 mt-1.5 w-80 rounded-xl border border-border-strong bg-white/95 dark:bg-[#141417]/98 p-3 shadow-2xl ring-1 ring-black/5 dark:ring-white/10 space-y-3">
              <div className="flex items-center justify-between text-[11px] font-medium text-fg-muted">
                <span>Background cover</span>
                {coverUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      void persistAppearance({ coverUrl: null });
                      setCoverPickerOpen(false);
                    }}
                    className="text-fg-subtle hover:text-status-error cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {PAGE_COVER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.label}
                    onClick={() => {
                      setCoverError(null);
                      void persistAppearance({ coverUrl: preset.id });
                      setCoverPickerOpen(false);
                    }}
                    className={`h-10 rounded-lg border transition-transform hover:scale-[1.02] cursor-pointer ${
                      coverUrl === preset.id ? "border-brand-primary ring-2 ring-brand-primary/40" : "border-border-subtle"
                    }`}
                    style={{ background: preset.gradient }}
                  />
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={customCoverInput}
                  onChange={(e) => setCustomCoverInput(e.target.value)}
                  placeholder="https://... image URL"
                  aria-label="Custom cover image URL"
                  className="flex-1 rounded-lg border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs text-fg-default"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const trimmed = customCoverInput.trim();
                    if (!trimmed || !isValidPageCoverUrl(trimmed)) {
                      setCoverError("Enter a valid https:// image URL.");
                      return;
                    }
                    setCoverError(null);
                    void persistAppearance({ coverUrl: trimmed });
                    setCustomCoverInput("");
                    setCoverPickerOpen(false);
                  }}
                >
                  Apply
                </Button>
              </div>
              {coverError && (
                <p role="alert" className="text-[11px] text-status-error">
                  {coverError}
                </p>
              )}
            </div>
          )}
        </div>

        <input
          ref={titleInputRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "ArrowDown") {
              const firstIdx = findAdjacentEditableBlockIndex(
                blocks,
                -1,
                1,
                (id) => Boolean(inputRefs.current[id])
              );
              const firstEl = firstIdx !== -1 ? inputRefs.current[blocks[firstIdx]!.id] : null;
              if (firstEl) {
                e.preventDefault();
                const col = e.key === "ArrowDown" ? (e.currentTarget.selectionStart ?? 0) : 0;
                placeCursorAtEdgeLine(firstEl, "first", col);
              }
            }
          }}
          maxLength={160}
          placeholder="Untitled"
          aria-label="Page title"
          className="w-full bg-transparent text-3xl font-bold tracking-tight text-fg-default placeholder:text-fg-subtle/50 focus:outline-none"
        />

        {pasteWarning && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
          >
            <AlertTriangle strokeWidth={1.5} className="h-4 w-4 shrink-0" />
            <span>{pasteWarning}</span>
          </div>
        )}
      </div>

      {/* Block Canvas */}
      <div className="space-y-1.5">
        {blocks.map((block, index) => {
          if (block.type === "numbered") {
            numberedCounter += 1;
          } else {
            numberedCounter = 0;
          }
          const currentNumber = numberedCounter;

          return (
            <div
              key={block.id}
              className="group relative flex items-start gap-1.5 rounded-lg py-0.5 pl-1 pr-1 hover:bg-elevated/35"
            >
              {/* Left Block Gutter */}
              <div className="mt-0.5 flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                <button
                  type="button"
                  onClick={() => {
                    setSlashTargetId(block.id);
                    setSlashQuery("");
                  }}
                  title="Add block or widget below"
                  aria-label="Add block below"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
                >
                  <Plus strokeWidth={1.5} className="h-3.5 w-3.5" />
                </button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title="Block actions"
                      aria-label="Block actions"
                      className="inline-flex h-6 w-5 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
                    >
                      <GripVertical strokeWidth={1.5} className="h-3.5 w-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-44">
                    <DropdownMenuItem
                      onClick={() => moveBlock(block.id, -1)}
                      disabled={index === 0}
                    >
                      <ArrowUp strokeWidth={1.5} className="mr-2 h-3.5 w-3.5" />
                      Move up
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => moveBlock(block.id, 1)}
                      disabled={index === blocks.length - 1}
                    >
                      <ArrowDown strokeWidth={1.5} className="mr-2 h-3.5 w-3.5" />
                      Move down
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => duplicateBlock(block.id)}>
                      <Copy strokeWidth={1.5} className="mr-2 h-3.5 w-3.5" />
                      Duplicate
                    </DropdownMenuItem>
                    {"text" in block && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => turnIntoBlock(block.id, "paragraph")}>
                          Turn into Text
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => turnIntoBlock(block.id, "h2")}>
                          Turn into Heading 2
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => turnIntoBlock(block.id, "todo")}>
                          Turn into To-do
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => turnIntoBlock(block.id, "callout")}>
                          Turn into Callout
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => deleteBlock(block.id)}
                      className="text-status-error focus:text-status-error"
                    >
                      <Trash2 strokeWidth={1.5} className="mr-2 h-3.5 w-3.5" />
                      Delete block
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Block Body */}
              <div className="relative min-w-0 flex-1">
                {block.type === "paragraph" && (
                  <AutoResizeTextarea
                    textareaRef={(el) => {
                      inputRefs.current[block.id] = el;
                    }}
                    value={block.text}
                    onChange={(v) => handleTextChange(block, v)}
                    onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                    onPaste={handlePasteCheck}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    placeholder={
                      focusedBlockId === block.id
                        ? "Type '/' for commands…"
                        : blocks.length === 1 && index === 0
                          ? "Write something, or press '/' for commands and widgets…"
                          : ""
                    }
                    ariaLabel="Paragraph block"
                    className="py-1 text-sm leading-relaxed text-fg-default placeholder:text-fg-subtle/50"
                  />
                )}

                {block.type === "h1" && (
                  <AutoResizeTextarea
                    textareaRef={(el) => {
                      inputRefs.current[block.id] = el;
                    }}
                    value={block.text}
                    onChange={(v) => handleTextChange(block, v)}
                    onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                    onPaste={handlePasteCheck}
                    placeholder="Heading 1"
                    ariaLabel="Heading 1"
                    className="pt-2 pb-1 text-2xl font-bold tracking-tight text-fg-default placeholder:text-fg-subtle/50"
                  />
                )}

                {block.type === "h2" && (
                  <AutoResizeTextarea
                    textareaRef={(el) => {
                      inputRefs.current[block.id] = el;
                    }}
                    value={block.text}
                    onChange={(v) => handleTextChange(block, v)}
                    onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                    onPaste={handlePasteCheck}
                    placeholder="Heading 2"
                    ariaLabel="Heading 2"
                    className="pt-1.5 pb-0.5 text-xl font-semibold tracking-tight text-fg-default placeholder:text-fg-subtle/50"
                  />
                )}

                {block.type === "h3" && (
                  <AutoResizeTextarea
                    textareaRef={(el) => {
                      inputRefs.current[block.id] = el;
                    }}
                    value={block.text}
                    onChange={(v) => handleTextChange(block, v)}
                    onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                    onPaste={handlePasteCheck}
                    placeholder="Heading 3"
                    ariaLabel="Heading 3"
                    className="pt-1 pb-0.5 text-base font-semibold text-fg-default placeholder:text-fg-subtle/50"
                  />
                )}

                {block.type === "bullet" && (
                  <div className="flex items-start gap-2.5 py-0.5">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-fg-muted" />
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        inputRefs.current[block.id] = el;
                      }}
                      value={block.text}
                      onChange={(v) => handleTextChange(block, v)}
                      onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                      onPaste={handlePasteCheck}
                      placeholder="List item"
                      ariaLabel="Bullet item"
                      className="text-sm leading-relaxed text-fg-default placeholder:text-fg-subtle/50"
                    />
                  </div>
                )}

                {block.type === "numbered" && (
                  <div className="flex items-start gap-2 py-0.5">
                    <span className="mt-0.5 min-w-[1.25rem] font-mono tabular-nums text-xs text-fg-muted">
                      {currentNumber}.
                    </span>
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        inputRefs.current[block.id] = el;
                      }}
                      value={block.text}
                      onChange={(v) => handleTextChange(block, v)}
                      onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                      onPaste={handlePasteCheck}
                      placeholder="Numbered item"
                      ariaLabel="Numbered item"
                      className="text-sm leading-relaxed text-fg-default placeholder:text-fg-subtle/50"
                    />
                  </div>
                )}

                {block.type === "todo" && (
                  <div className="flex items-start gap-2.5 py-0.5">
                    <input
                      type="checkbox"
                      checked={block.checked}
                      onChange={(e) =>
                        updateBlock(block.id, (b) =>
                          b.type === "todo" ? { ...b, checked: e.target.checked } : b
                        )
                      }
                      aria-label="Toggle task"
                      className="mt-1 h-4 w-4 rounded border-border-strong accent-brand-primary cursor-pointer"
                    />
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        inputRefs.current[block.id] = el;
                      }}
                      value={block.text}
                      onChange={(v) => handleTextChange(block, v)}
                      onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                      onPaste={handlePasteCheck}
                      placeholder="To-do item"
                      ariaLabel="To-do item"
                      className={`text-sm leading-relaxed placeholder:text-fg-subtle/50 ${
                        block.checked ? "line-through text-fg-subtle" : "text-fg-default"
                      }`}
                    />
                  </div>
                )}

                {block.type === "quote" && (
                  <div className="border-l-2 border-border-strong pl-3.5 py-1">
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        inputRefs.current[block.id] = el;
                      }}
                      value={block.text}
                      onChange={(v) => handleTextChange(block, v)}
                      onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                      onPaste={handlePasteCheck}
                      placeholder="Quote…"
                      ariaLabel="Quote"
                      className="text-sm italic leading-relaxed text-fg-muted placeholder:text-fg-subtle/50"
                    />
                  </div>
                )}

                {block.type === "divider" && (
                  <div className="py-3">
                    <hr className="border-border-subtle" />
                  </div>
                )}

                {block.type === "callout" && (() => {
                  const style = CALLOUT_TONE_STYLES[block.tone];
                  const ToneIcon = style.icon;
                  return (
                    <div
                      className={`my-1 flex items-start gap-3 rounded-xl border px-3.5 py-3 ${style.border} ${style.bg}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const tones: CalloutTone[] = ["info", "tip", "warning", "note"];
                          const next = tones[(tones.indexOf(block.tone) + 1) % tones.length]!;
                          updateBlock(block.id, (b) =>
                            b.type === "callout" ? { ...b, tone: next } : b
                          );
                        }}
                        title={`Tone: ${style.label} (click to cycle)`}
                        className="mt-0.5 shrink-0 text-fg-default cursor-pointer"
                      >
                        <ToneIcon strokeWidth={1.5} className="h-4 w-4" />
                      </button>
                      <AutoResizeTextarea
                        textareaRef={(el) => {
                          inputRefs.current[block.id] = el;
                        }}
                        value={block.text}
                        onChange={(v) => handleTextChange(block, v)}
                        onKeyDown={(e) => handleTextKeyDown(e, block, index)}
                        onPaste={handlePasteCheck}
                        placeholder="Write a callout…"
                        ariaLabel="Callout text"
                        className="text-sm leading-relaxed text-fg-default placeholder:text-fg-subtle/50"
                      />
                    </div>
                  );
                })()}

                {block.type === "toggle" && (() => {
                  const isOpen = openToggles[block.id] ?? true;
                  return (
                    <div className="my-1 rounded-xl border border-border-subtle bg-elevated/50 px-3 py-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenToggles((prev) => ({ ...prev, [block.id]: !isOpen }))
                          }
                          aria-label={isOpen ? "Collapse toggle" : "Expand toggle"}
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-fg-muted hover:text-fg-default cursor-pointer"
                        >
                          {isOpen ? (
                            <ChevronDown strokeWidth={1.5} className="h-4 w-4" />
                          ) : (
                            <ChevronRight strokeWidth={1.5} className="h-4 w-4" />
                          )}
                        </button>
                        <input
                          type="text"
                          value={block.title}
                          onChange={(e) =>
                            updateBlock(block.id, (b) =>
                              b.type === "toggle" ? { ...b, title: e.target.value } : b
                            )
                          }
                          placeholder="Toggle heading"
                          className="w-full bg-transparent text-sm font-medium text-fg-default focus:outline-none"
                        />
                      </div>
                      {isOpen && (
                        <div className="mt-2 pl-7">
                          <AutoResizeTextarea
                            value={block.body}
                            onChange={(v) =>
                              updateBlock(block.id, (b) =>
                                b.type === "toggle" ? { ...b, body: v } : b
                              )
                            }
                            onPaste={handlePasteCheck}
                            placeholder="Nested toggle content…"
                            ariaLabel="Toggle body"
                            className="text-sm leading-relaxed text-fg-muted placeholder:text-fg-subtle/50"
                          />
                        </div>
                      )}
                    </div>
                  );
                })()}

                {block.type === "code" && (
                  <div className="my-1 overflow-hidden rounded-xl border border-border-subtle bg-elevated">
                    <div className="flex items-center justify-between border-b border-border-subtle px-3 py-1.5">
                      <input
                        type="text"
                        value={block.language}
                        onChange={(e) =>
                          updateBlock(block.id, (b) =>
                            b.type === "code" ? { ...b, language: e.target.value } : b
                          )
                        }
                        placeholder="language"
                        maxLength={32}
                        className="w-32 bg-transparent font-mono text-[11px] text-fg-muted focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(block.code);
                          setCopiedCodeId(block.id);
                          setTimeout(() => setCopiedCodeId(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg-default cursor-pointer"
                      >
                        {copiedCodeId === block.id ? (
                          <>
                            <Check strokeWidth={1.5} className="h-3 w-3 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy strokeWidth={1.5} className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        inputRefs.current[block.id] = el;
                      }}
                      value={block.code}
                      onChange={(v) =>
                        updateBlock(block.id, (b) =>
                          b.type === "code" ? { ...b, code: v } : b
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Tab") {
                          e.preventDefault();
                          const el = e.currentTarget;
                          const start = el.selectionStart;
                          const end = el.selectionEnd;
                          const nextCode =
                            block.code.slice(0, start) + "  " + block.code.slice(end);
                          updateBlock(block.id, (b) =>
                            b.type === "code" ? { ...b, code: nextCode } : b
                          );
                          requestAnimationFrame(() => {
                            el.setSelectionRange(start + 2, start + 2);
                          });
                          return;
                        }
                        if (e.key === "ArrowUp" && isCursorOnEdgeLine(e.currentTarget, "first")) {
                          e.preventDefault();
                          const prevIdx = findAdjacentEditableBlockIndex(
                            blocks,
                            index,
                            -1,
                            (id) => Boolean(inputRefs.current[id])
                          );
                          if (prevIdx !== -1) {
                            const prevEl = inputRefs.current[blocks[prevIdx]!.id];
                            if (prevEl) placeCursorAtEdgeLine(prevEl, "last", 0);
                          } else {
                            titleInputRef.current?.focus();
                          }
                        } else if (
                          e.key === "ArrowDown" &&
                          isCursorOnEdgeLine(e.currentTarget, "last")
                        ) {
                          const nextIdx = findAdjacentEditableBlockIndex(
                            blocks,
                            index,
                            1,
                            (id) => Boolean(inputRefs.current[id])
                          );
                          if (nextIdx !== -1) {
                            e.preventDefault();
                            const nextEl = inputRefs.current[blocks[nextIdx]!.id];
                            if (nextEl) placeCursorAtEdgeLine(nextEl, "first", 0);
                          }
                        }
                      }}
                      onPaste={handlePasteCheck}
                      placeholder="// Write code…"
                      ariaLabel="Code block"
                      className="p-3 font-mono text-xs leading-relaxed text-fg-default placeholder:text-fg-subtle/50"
                    />
                  </div>
                )}

                {block.type === "table" && (
                  <div className="my-2 overflow-x-auto rounded-xl border border-border-subtle bg-elevated/60">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-subtle bg-elevated">
                          {block.headers.map((header, colIdx) => (
                            <th
                              key={colIdx}
                              className="border-r border-border-subtle last:border-r-0 p-1.5"
                            >
                              <input
                                type="text"
                                value={header}
                                onChange={(e) =>
                                  updateBlock(block.id, (b) => {
                                    if (b.type !== "table") return b;
                                    const headers = [...b.headers];
                                    headers[colIdx] = e.target.value;
                                    return { ...b, headers };
                                  })
                                }
                                className="w-full bg-transparent font-semibold text-fg-default focus:outline-none"
                              />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, rowIdx) => (
                          <tr
                            key={rowIdx}
                            className="border-b border-border-subtle last:border-b-0"
                          >
                            {block.headers.map((_, colIdx) => (
                              <td
                                key={colIdx}
                                className="border-r border-border-subtle last:border-r-0 p-1.5"
                              >
                                <input
                                  type="text"
                                  value={row[colIdx] ?? ""}
                                  onChange={(e) =>
                                    updateBlock(block.id, (b) => {
                                      if (b.type !== "table") return b;
                                      const rows = b.rows.map((r, rI) =>
                                        rI === rowIdx
                                          ? b.headers.map((__, cI) =>
                                              cI === colIdx ? e.target.value : r[cI] ?? ""
                                            )
                                          : r
                                      );
                                      return { ...b, rows };
                                    })
                                  }
                                  placeholder="Cell"
                                  className="w-full bg-transparent text-fg-default placeholder:text-fg-subtle/40 focus:outline-none"
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="flex items-center gap-2 border-t border-border-subtle px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateBlock(block.id, (b) =>
                            b.type === "table"
                              ? { ...b, rows: [...b.rows, b.headers.map(() => "")] }
                              : b
                          )
                        }
                        className="text-[11px] font-medium text-fg-muted hover:text-fg-default cursor-pointer"
                      >
                        + Row
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateBlock(block.id, (b) =>
                            b.type === "table" && b.headers.length < 8
                              ? {
                                  ...b,
                                  headers: [...b.headers, `Column ${b.headers.length + 1}`],
                                  rows: b.rows.map((r) => [...r, ""]),
                                }
                              : b
                          )
                        }
                        className="text-[11px] font-medium text-fg-muted hover:text-fg-default cursor-pointer"
                      >
                        + Column
                      </button>
                    </div>
                  </div>
                )}

                {block.type === "bookmark" && (
                  <div className="my-1 rounded-xl border border-border-subtle bg-elevated/70 p-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Bookmark strokeWidth={1.5} className="h-4 w-4 text-fg-muted shrink-0" />
                      <input
                        type="text"
                        value={block.title}
                        onChange={(e) =>
                          updateBlock(block.id, (b) =>
                            b.type === "bookmark" ? { ...b, title: e.target.value } : b
                          )
                        }
                        placeholder="Bookmark title"
                        className="min-w-[160px] flex-1 bg-transparent text-sm font-medium text-fg-default focus:outline-none"
                      />
                      {isSafeHttpUrl(block.url) && (
                        <a
                          href={block.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface px-2 py-0.5 text-[11px] text-fg-muted hover:text-fg-default"
                        >
                          <span>Open</span>
                          <ExternalLink strokeWidth={1.5} className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <input
                      type="url"
                      value={block.url}
                      onChange={(e) =>
                        updateBlock(block.id, (b) =>
                          b.type === "bookmark" ? { ...b, url: e.target.value } : b
                        )
                      }
                      placeholder="https://example.com"
                      className="w-full bg-transparent font-mono text-xs text-fg-muted focus:outline-none"
                    />
                    <input
                      type="text"
                      value={block.description ?? ""}
                      onChange={(e) =>
                        updateBlock(block.id, (b) =>
                          b.type === "bookmark" ? { ...b, description: e.target.value } : b
                        )
                      }
                      placeholder="Optional note about this link"
                      className="w-full bg-transparent text-xs text-fg-subtle focus:outline-none"
                    />
                  </div>
                )}

                {block.type === "page_link" && (
                  <div className="my-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-elevated/70 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <FileText strokeWidth={1.5} className="h-4 w-4 text-brand-accent shrink-0" />
                      <select
                        value={block.pageId}
                        onChange={(e) => {
                          const target = allPages.find((p) => p.id === e.target.value);
                          updateBlock(block.id, (b) =>
                            b.type === "page_link"
                              ? {
                                  ...b,
                                  pageId: e.target.value,
                                  title: target?.title ?? b.title,
                                }
                              : b
                          );
                        }}
                        className="min-w-[180px] flex-1 bg-transparent text-sm font-medium text-fg-default focus:outline-none"
                      >
                        <option value="">Select a workspace page…</option>
                        {allPages
                          .filter((p) => p.id !== page.id)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                      </select>
                    </div>
                    {block.pageId && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => onNavigatePage(block.pageId)}
                      >
                        Open page
                      </Button>
                    )}
                  </div>
                )}

                {block.type === "widget" && (
                  <div className="my-2">
                    <PageWidgetBlock
                      block={block}
                      onChange={(updated) => updateBlock(block.id, () => updated)}
                    />
                  </div>
                )}

                {block.type === "database" && (
                  <div className="my-2">
                    <PageDatabaseBlock
                      databaseId={block.databaseId}
                      title={block.title}
                      pageId={page.id}
                      onDatabaseCreated={(dbId, dbTitle) =>
                        updateBlock(block.id, (b) =>
                          b.type === "database"
                            ? { ...b, databaseId: dbId, title: dbTitle }
                            : b
                        )
                      }
                    />
                  </div>
                )}

                {/* Slash Command Popover (zero-delay hover states per AGENTS.md) */}
                {slashTargetId === block.id && (
                  <div
                    ref={slashMenuRef}
                    className="absolute left-0 top-full z-50 mt-1.5 w-80 rounded-xl border border-border-strong bg-white/95 dark:bg-[#141417]/98 p-2 shadow-2xl ring-1 ring-black/5 dark:ring-white/10"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-border-subtle px-2 pb-2 pt-1">
                      <input
                        type="text"
                        value={slashQuery}
                        onChange={(e) => {
                          setSlashQuery(e.target.value);
                          setSlashIndex(0);
                        }}
                        onKeyDown={(e) => {
                          if (filteredSlashCommands.length === 0) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setSlashIndex((i) => (i + 1) % filteredSlashCommands.length);
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setSlashIndex(
                              (i) =>
                                (i - 1 + filteredSlashCommands.length) %
                                filteredSlashCommands.length
                            );
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            const chosen =
                              filteredSlashCommands[slashIndex] ?? filteredSlashCommands[0];
                            if (chosen) handleApplySlashCommand(chosen);
                          }
                        }}
                        placeholder="Filter blocks & widgets…"
                        aria-label="Filter blocks and widgets"
                        className="w-full bg-transparent text-xs font-medium text-fg-default placeholder:text-fg-subtle focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSlashTargetId(null);
                          setSlashQuery("");
                        }}
                        className="shrink-0 rounded border border-border-subtle bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-fg-muted hover:text-fg-default cursor-pointer"
                      >
                        Esc
                      </button>
                    </div>
                    <div
                      role="listbox"
                      aria-label="Insert block"
                      className="max-h-72 overflow-y-auto [contain:content] space-y-0.5 pr-0.5"
                    >
                      {filteredSlashCommands.length === 0 ? (
                        <p className="px-2 py-3 text-center text-xs text-fg-subtle">
                          No matching blocks or widgets
                        </p>
                      ) : (
                        filteredSlashCommands.map((item, idx) => {
                          const Icon = item.icon;
                          const active = idx === slashIndex;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="option"
                              aria-selected={active}
                              data-slash-active={active ? "true" : undefined}
                              onClick={() => handleApplySlashCommand(item)}
                              onMouseEnter={() => setSlashIndex(idx)}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left cursor-pointer ${
                                active
                                  ? "bg-zinc-100 dark:bg-white/10 text-fg-default"
                                  : "text-fg-muted"
                              }`}
                            >
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-zinc-50 dark:bg-white/5 text-fg-default">
                                <Icon strokeWidth={1.5} className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-xs font-medium text-fg-default">
                                    {item.label}
                                  </span>
                                  <span className="rounded bg-zinc-100 dark:bg-white/5 px-1.5 py-0.5 text-[10px] text-fg-subtle">
                                    {item.category}
                                  </span>
                                </div>
                                <p className="truncate text-[11px] text-fg-subtle">
                                  {item.description}
                                </p>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Quick-Add Bar */}
      <div className="flex flex-wrap items-center gap-2 pt-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            const last = blocks[blocks.length - 1];
            const next = createDefaultBlock("paragraph");
            if (last) {
              insertBlockAfter(last.id, next);
            } else {
              setBlocks([next]);
              pendingFocusId.current = next.id;
            }
          }}
        >
          <Plus strokeWidth={1.5} />
          <span>Add block</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            const last = blocks[blocks.length - 1];
            const widget = createDefaultBlock("widget");
            if (last) {
              insertBlockAfter(last.id, widget);
            } else {
              setBlocks([widget]);
            }
          }}
        >
          <BarChart3 strokeWidth={1.5} />
          <span>Insert widget</span>
        </Button>
      </div>

      {/* Clickable empty canvas area below blocks (Notion-style) */}
      <div
        onClick={() => {
          const last = blocks[blocks.length - 1];
          if (last && last.type === "paragraph" && last.text === "" && inputRefs.current[last.id]) {
            inputRefs.current[last.id]?.focus();
            return;
          }
          const next = createDefaultBlock("paragraph");
          if (last) {
            insertBlockAfter(last.id, next);
          } else {
            setBlocks([next]);
            pendingFocusId.current = next.id;
          }
        }}
        className="min-h-[120px] cursor-text"
      />
    </div>
  );
}
