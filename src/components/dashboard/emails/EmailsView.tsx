"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlarmClock,
  AlertCircle,
  Archive,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ExternalLink,
  FileEdit,
  FileText,
  Forward,
  Loader2,
  Mail,
  MailOpen,
  Orbit,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Star,
  Trash2,
  Unplug,
  UserCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  FastSpinner,
  IndeterminateBar,
  ScrollReveal,
  ShimmerSkeleton,
  TabTransition,
  TextShimmer,
} from "@/components/motion";
import { useTheme } from "@/components/theme/ThemeProvider";
import { stripLightBackgroundsForDarkMode } from "@/lib/emails/sanitize";
import { safeHttpUrl, safeHttpsUrl } from "@/lib/url";
import {
  ContactContextDrawer,
  FollowupsModal,
  SharedDraftsDrawer,
  ThreadConvertModal,
} from "./EmailStage4Panels";
import type {
  EmailActionType,
  EmailFeedResponse,
  EmailFolderFilter,
  EmailMessageDetail,
  EmailProviderId,
  EmailProviderStatus,
  EmailThreadSummary,
} from "@/lib/emails/types";

function formatShortTime(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const d = new Date(ms);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  if (ms >= startOfToday) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  if (ms >= startOfYesterday) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function getDateGroupLabel(iso: string | null): "TODAY" | "YESTERDAY" | "EARLIER" {
  if (!iso) return "EARLIER";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "EARLIER";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  if (ms >= startOfToday) return "TODAY";
  if (ms >= startOfYesterday) return "YESTERDAY";
  return "EARLIER";
}

function getInitials(name: string): string {
  const cleaned = name.replace(/["'`|]/g, " ").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
]);

const AVATAR_TONES = [
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25",
  "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25",
];

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function SenderAvatar({
  name,
  email,
  providerLogoSrc,
  providerName,
  sizeClass = "h-8 w-8 text-[11px]",
}: {
  name: string;
  email: string | null;
  providerLogoSrc?: string;
  providerName?: string;
  sizeClass?: string;
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const showLogo = Boolean(email) && !logoFailed;

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center rounded-full border font-semibold ${sizeClass} ${
        showLogo ? "border-border-subtle bg-surface" : getAvatarTone(email || name)
      }`}
    >
      {showLogo ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={`/api/emails/avatar?email=${encodeURIComponent(email!)}`}
          alt={name}
          onError={() => setLogoFailed(true)}
          className="h-full w-full rounded-full object-cover"
        />
      ) : (
        <span>{getInitials(name)}</span>
      )}
      {providerLogoSrc && providerName && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-border-subtle bg-surface">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={providerLogoSrc}
            alt={providerName}
            className="h-2.5 w-2.5 object-contain"
          />
        </span>
      )}
    </div>
  );
}

function buildEmailSrcDoc(bodyHtml: string, isDark: boolean): string {
  const renderedHtml = isDark ? stripLightBackgroundsForDarkMode(bodyHtml) : bodyHtml;
  const textColor = isDark ? "#e4e4e7" : "#18181b";
  const mutedColor = isDark ? "#a1a1aa" : "#52525b";
  const linkColor = isDark ? "#16a34a" : "#2563eb";
  const headingColor = isDark ? "#fafafa" : "#09090b";
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 4px 2px;
    overflow-y: hidden;
    overflow-x: auto;
    background: transparent !important;
    color: ${textColor} !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 13px;
    line-height: 1.55;
    word-break: break-word;
  }
  p, li, font, strong, em, b, i,
  div:not([style*="background"]),
  span:not([style*="background"]),
  td:not([bgcolor]):not([style*="background"]),
  th:not([bgcolor]):not([style*="background"]) {
    color: ${textColor} !important;
    background-color: transparent !important;
  }
  h1, h2, h3, h4, h5, h6 {
    color: ${headingColor} !important;
  }
  small {
    color: ${mutedColor} !important;
  }
  img { max-width: 100%; height: auto; border-radius: 6px; }
  table { max-width: 100%; background: transparent !important; }
  a:not([style*="background"]) { color: ${linkColor} !important; }
  td[bgcolor] a,
  td[style*="background"] a,
  a[style*="background"] { color: #ffffff !important; text-decoration: none; }
</style>
</head>
<body>${renderedHtml}</body>
</html>`;
}

function EmailHtmlFrame({
  bodyHtml,
  isDark,
  fromName,
}: {
  bodyHtml: string;
  isDark: boolean;
  fromName: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const [height, setHeight] = useState<number>(200);
  const srcDoc = useMemo(() => buildEmailSrcDoc(bodyHtml, isDark), [bodyHtml, isDark]);

  const measureHeight = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const bodyHeight = doc.body?.scrollHeight ?? 0;
      const docHeight = doc.documentElement?.scrollHeight ?? 0;
      const nextHeight = Math.max(bodyHeight, docHeight);
      if (nextHeight > 0) {
        setHeight(nextHeight);
      }
    } catch {
      // Ignore if contentDocument is inaccessible
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [srcDoc]);

  const handleLoad = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    measureHeight();

    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!doc) return;

    const cleanups: Array<() => void> = [];

    if (typeof ResizeObserver !== "undefined" && doc.body) {
      const observer = new ResizeObserver(() => measureHeight());
      observer.observe(doc.body);
      cleanups.push(() => observer.disconnect());
    }

    const images = Array.from(doc.querySelectorAll("img"));
    for (const img of images) {
      if (!img.complete) {
        const onImgLoad = () => measureHeight();
        img.addEventListener("load", onImgLoad);
        img.addEventListener("error", onImgLoad);
        cleanups.push(() => {
          img.removeEventListener("load", onImgLoad);
          img.removeEventListener("error", onImgLoad);
        });
      }
    }

    cleanupRef.current = () => {
      for (const fn of cleanups) fn();
    };
  }, [measureHeight]);

  return (
    <iframe
      ref={iframeRef}
      title={`Email from ${fromName}`}
      sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin"
      scrolling="no"
      srcDoc={srcDoc}
      onLoad={handleLoad}
      style={{ height: `${height}px` }}
      className="w-full overflow-hidden border-0 bg-transparent"
    />
  );
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const PROVIDER_META: Record<EmailProviderId, { name: string; logoSrc: string }> = {
  gmail: { name: "Gmail", logoSrc: "/Logos/google-gmail.svg" },
  outlook: { name: "Outlook", logoSrc: "/Logos/outlook.svg" },
};

const FOLDER_TABS: Array<{ id: EmailFolderFilter; label: string }> = [
  { id: "inbox", label: "Inbox" },
  { id: "starred", label: "Starred" },
  { id: "sent", label: "Sent" },
  { id: "drafts", label: "Drafts" },
  { id: "archive", label: "Archive" },
];

type InlineReplyMode = "reply" | "reply_all" | "forward" | null;

export function EmailsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [providerFilter, setProviderFilter] = useState<"all" | EmailProviderId>("all");
  const [folder, setFolder] = useState<EmailFolderFilter>("inbox");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [hasAttachments, setHasAttachments] = useState(false);
  const [dateRange, setDateRange] = useState<"any" | "7d" | "30d" | "90d">("any");
  const [fromFilter, setFromFilter] = useState("");
  const [toFilter, setToFilter] = useState("");
  const [domainFilter, setDomainFilter] = useState("");
  const [debouncedFrom, setDebouncedFrom] = useState("");
  const [debouncedTo, setDebouncedTo] = useState("");
  const [debouncedDomain, setDebouncedDomain] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [items, setItems] = useState<EmailThreadSummary[]>([]);
  const [folderCounts, setFolderCounts] = useState<Partial<Record<EmailFolderFilter, number>>>({});
  const [cursors, setCursors] = useState<{ gmail: string | null; outlook: string | null }>({
    gmail: null,
    outlook: null,
  });
  const [hasMore, setHasMore] = useState(false);
  const [providers, setProviders] = useState<EmailFeedResponse["providers"]>({
    gmail: { provider: "gmail", connected: false, accountLabel: null, oauthConfigured: true },
    outlook: { provider: "outlook", connected: false, accountLabel: null, oauthConfigured: true },
  });

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ kind: "success" | "error"; text: string } | null>(
    null
  );

  // Selected thread in right pane + stacked message accordion state
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [expandedMsgIds, setExpandedMsgIds] = useState<Set<string>>(new Set());
  const [detailLoadingKey, setDetailLoadingKey] = useState<string | null>(null);
  const [detailErrorMap, setDetailErrorMap] = useState<Record<string, string>>({});
  const detailCacheRef = useRef<Map<string, EmailMessageDetail[]>>(new Map());
  const [, setCacheTick] = useState(0);

  // Inline reply / forward state
  const [replyMode, setReplyMode] = useState<InlineReplyMode>(null);
  const [replyToInput, setReplyToInput] = useState("");
  const [replyDraft, setReplyDraft] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  // Compose modal state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeProvider, setComposeProvider] = useState<EmailProviderId>("gmail");
  const [composeTo, setComposeTo] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeSending, setComposeSending] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [askMenuOpen, setAskMenuOpen] = useState(false);

  const [connectingProvider, setConnectingProvider] = useState<EmailProviderId | null>(null);
  const [disconnectingProvider, setDisconnectingProvider] = useState<EmailProviderId | null>(null);

  // Stage 4 state
  const [convertMode, setConvertMode] = useState<"task" | "page" | null>(null);
  const [sharedDraftsOpen, setSharedDraftsOpen] = useState(false);
  const [followupsOpen, setFollowupsOpen] = useState(false);
  const [contactContextOpen, setContactContextOpen] = useState(false);
  const [savingSharedDraft, setSavingSharedDraft] = useState(false);
  const [stage4Notice, setStage4Notice] = useState<string | null>(null);

  useEffect(() => {
    if (!stage4Notice) return;
    const timer = window.setTimeout(() => setStage4Notice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [stage4Notice]);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const filtersRef = useRef<HTMLDivElement | null>(null);
  const askMenuRef = useRef<HTMLDivElement | null>(null);
  const composeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const composeToInputRef = useRef<HTMLInputElement | null>(null);

  // Consume one-shot AI compose draft handoff from KogAI
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("kogsync_email_compose_draft");
      if (!raw) return;
      window.sessionStorage.removeItem("kogsync_email_compose_draft");
      const parsed = JSON.parse(raw) as {
        subject?: string;
        bodyText?: string;
        createdAt?: number;
      };
      if (typeof parsed?.createdAt === "number" && Date.now() - parsed.createdAt > 60_000) {
        return;
      }
      if (typeof parsed?.subject === "string") setComposeSubject(parsed.subject);
      if (typeof parsed?.bodyText === "string") setComposeBody(parsed.bodyText);
      setComposeOpen(true);
    } catch {
      // ignore malformed draft
    }
  }, []);

  // OAuth redirect feedback
  useEffect(() => {
    const connected = searchParams.get("connected");
    const oauthErr = searchParams.get("oauth_error");
    if (connected === "gmail" || connected === "outlook") {
      setBannerMsg({
        kind: "success",
        text: `${PROVIDER_META[connected].name} connected. Streaming your live mailbox.`,
      });
      router.replace("/emails", { scroll: false });
    } else if (oauthErr) {
      setBannerMsg({ kind: "error", text: oauthErr });
      router.replace("/emails", { scroll: false });
    }
  }, [searchParams, router]);

  // Outside click for Filters & Ask AI popovers
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (filtersRef.current && !filtersRef.current.contains(e.target as Node)) {
        setFiltersOpen(false);
      }
      if (askMenuRef.current && !askMenuRef.current.contains(e.target as Node)) {
        setAskMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  // Debounce search & text filters (350ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setDebouncedFrom(fromFilter.trim());
      setDebouncedTo(toFilter.trim());
      setDebouncedDomain(domainFilter.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput, fromFilter, toFilter, domainFilter]);

  const feedAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  const fetchFeed = useCallback(
    async (opts: { append: boolean; gmailCursor?: string | null; outlookCursor?: string | null }) => {
      feedAbortRef.current?.abort();
      const controller = new AbortController();
      feedAbortRef.current = controller;

      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setErrorMsg(null);

      try {
        const params = new URLSearchParams({
          provider: providerFilter,
          folder,
        });
        if (unreadOnly) params.set("unreadOnly", "true");
        if (hasAttachments) params.set("hasAttachments", "true");
        if (dateRange !== "any") params.set("dateRange", dateRange);
        if (debouncedFrom) params.set("from", debouncedFrom);
        if (debouncedTo) params.set("to", debouncedTo);
        if (debouncedDomain) params.set("domain", debouncedDomain);
        if (debouncedQuery) params.set("q", debouncedQuery);
        if (opts.append && opts.gmailCursor) params.set("gmailCursor", opts.gmailCursor);
        if (opts.append && opts.outlookCursor) params.set("outlookCursor", opts.outlookCursor);

        const res = await fetch(`/api/emails?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = (await res.json()) as EmailFeedResponse & { error?: string };

        if (!res.ok) {
          if (res.status === 429) {
            throw new Error(data.error || "Rate limit reached. Please wait a moment and retry.");
          }
          throw new Error(data.error || "Failed to load emails");
        }

        setProviders(data.providers);
        setCursors(data.cursors);
        setHasMore(data.hasMore);
        if (data.folderCounts) {
          setFolderCounts(data.folderCounts);
        }

        if (opts.append) {
          setItems((prev) => {
            const seen = new Set(prev.map((x) => `${x.provider}:${x.id}`));
            const next = data.items.filter((x) => !seen.has(`${x.provider}:${x.id}`));
            return [...prev, ...next];
          });
        } else {
          setItems(data.items);
          setSelectedKey((prevKey) => {
            if (prevKey && data.items.some((x) => `${x.provider}:${x.id}` === prevKey)) {
              return prevKey;
            }
            return data.items[0] ? `${data.items[0].provider}:${data.items[0].id}` : null;
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setErrorMsg(err instanceof Error ? err.message : "Unable to load emails");
      } finally {
        if (feedAbortRef.current === controller) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      providerFilter,
      folder,
      unreadOnly,
      hasAttachments,
      dateRange,
      debouncedFrom,
      debouncedTo,
      debouncedDomain,
      debouncedQuery,
    ]
  );

  useEffect(() => {
    void fetchFeed({ append: false });
    return () => {
      feedAbortRef.current?.abort();
    };
  }, [fetchFeed]);

  // Infinite scroll observer
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading || loadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchFeed({
            append: true,
            gmailCursor: cursors.gmail,
            outlookCursor: cursors.outlook,
          });
        }
      },
      { rootMargin: "240px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, cursors.gmail, cursors.outlook, fetchFeed]);

  const connectedProviders = useMemo(() => {
    const list: EmailProviderId[] = [];
    if (providers.gmail.connected && !providers.gmail.reconnectRequired) list.push("gmail");
    if (providers.outlook.connected && !providers.outlook.reconnectRequired) list.push("outlook");
    return list;
  }, [providers]);

  useEffect(() => {
    if (connectedProviders.length > 0 && !connectedProviders.includes(composeProvider)) {
      setComposeProvider(connectedProviders[0]);
    }
  }, [connectedProviders, composeProvider]);

  useEffect(() => {
    if (!composeOpen) return;
    setComposeError(null);
    const frame = requestAnimationFrame(() => composeToInputRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setComposeOpen(false);
        composeTriggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [composeOpen]);

  const selectedThread = useMemo(
    () => items.find((x) => `${x.provider}:${x.id}` === selectedKey) ?? null,
    [items, selectedKey]
  );

  const loadThreadDetail = useCallback(
    async (item: EmailThreadSummary) => {
      const key = `${item.provider}:${item.id}`;
      const cached = detailCacheRef.current.get(key);
      if (cached) {
        const last = cached[cached.length - 1];
        setExpandedMsgIds(last ? new Set([last.id]) : new Set());
        return;
      }

      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;

      setDetailLoadingKey(key);
      setDetailErrorMap((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });

      try {
        const res = await fetch(
          `/api/emails/${item.provider}/${encodeURIComponent(item.id)}`,
          { cache: "no-store", signal: controller.signal }
        );
        const data = (await res.json()) as { messages?: EmailMessageDetail[]; error?: string };
        if (!res.ok || !Array.isArray(data.messages)) {
          throw new Error(data.error || "Failed to load conversation");
        }
        if (detailCacheRef.current.size >= 50 && !detailCacheRef.current.has(key)) {
          const oldest = detailCacheRef.current.keys().next().value;
          if (oldest) detailCacheRef.current.delete(oldest);
        }
        detailCacheRef.current.set(key, data.messages);
        const last = data.messages[data.messages.length - 1];
        setExpandedMsgIds(last ? new Set([last.id]) : new Set());
        setCacheTick((t) => t + 1);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setDetailErrorMap((prev) => ({
          ...prev,
          [key]: err instanceof Error ? err.message : "Unable to load message",
        }));
      } finally {
        if (detailAbortRef.current === controller) {
          setDetailLoadingKey(null);
        }
      }
    },
    []
  );

  // Load selected thread detail automatically when selection changes
  useEffect(() => {
    if (!selectedThread) return;
    setReplyMode(null);
    setReplyDraft("");
    void loadThreadDetail(selectedThread);
  }, [selectedThread, loadThreadDetail]);

  const performAction = async (item: EmailThreadSummary, action: EmailActionType) => {
    const key = `${item.provider}:${item.id}`;
    setItems((prev) => {
      if (action === "archive" || action === "trash") {
        const remaining = prev.filter((x) => `${x.provider}:${x.id}` !== key);
        if (selectedKey === key) {
          setSelectedKey(remaining[0] ? `${remaining[0].provider}:${remaining[0].id}` : null);
        }
        return remaining;
      }
      return prev.map((x) => {
        if (`${x.provider}:${x.id}` !== key) return x;
        if (action === "mark_read") return { ...x, isUnread: false };
        if (action === "mark_unread") return { ...x, isUnread: true };
        if (action === "star") return { ...x, isStarred: true };
        if (action === "unstar") return { ...x, isStarred: false };
        return x;
      });
    });

    try {
      const res = await fetch(`/api/emails/${item.provider}/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Action failed");
      }
    } catch (err) {
      setBannerMsg({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not update email",
      });
      void fetchFeed({ append: false });
    }
  };

  const handleSelectThread = (item: EmailThreadSummary) => {
    const key = `${item.provider}:${item.id}`;
    setSelectedKey(key);
    if (item.isUnread) {
      void performAction(item, "mark_read");
    }
  };

  const toggleMessageAccordion = (msgId: string) => {
    setExpandedMsgIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  };

  const handleConnect = async (provider: EmailProviderId) => {
    setConnectingProvider(provider);
    setBannerMsg(null);
    try {
      const res = await fetch(`/api/integrations/oauth/${provider}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redirectAfter: "/emails" }),
      });
      const data = (await res.json()) as { authUrl?: string; error?: string };
      if (!res.ok || !data.authUrl) {
        throw new Error(data.error || `Unable to start ${PROVIDER_META[provider].name} sign-in`);
      }
      const safeAuthUrl = safeHttpsUrl(data.authUrl);
      if (!safeAuthUrl) {
        throw new Error("Invalid OAuth authorization URL.");
      }
      window.location.href = safeAuthUrl;
    } catch (err) {
      setBannerMsg({
        kind: "error",
        text: err instanceof Error ? err.message : "Connection failed",
      });
      setConnectingProvider(null);
    }
  };

  const handleDisconnect = async (provider: EmailProviderId) => {
    setDisconnectingProvider(provider);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/integrations", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: provider }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to disconnect account");

      for (const key of detailCacheRef.current.keys()) {
        if (key.startsWith(`${provider}:`)) detailCacheRef.current.delete(key);
      }
      setBannerMsg({ kind: "success", text: `${PROVIDER_META[provider].name} disconnected.` });
      await fetchFeed({ append: false });
    } catch (err) {
      setBannerMsg({
        kind: "error",
        text: err instanceof Error ? err.message : "Disconnect failed",
      });
    } finally {
      setDisconnectingProvider(null);
    }
  };

  const openInlineComposer = (
    mode: Exclude<InlineReplyMode, null>,
    item: EmailThreadSummary,
    messages: EmailMessageDetail[]
  ) => {
    const ownEmail = providers[item.provider].accountLabel?.toLowerCase();
    const externalMsg = [...messages]
      .reverse()
      .find((m) => m.fromEmail && m.fromEmail.toLowerCase() !== ownEmail);
    const latest = messages[messages.length - 1];
    const defaultTo =
      externalMsg?.fromEmail ||
      (item.fromEmail && item.fromEmail.toLowerCase() !== ownEmail ? item.fromEmail : null) ||
      latest?.to.find((addr) => addr.toLowerCase() !== ownEmail) ||
      latest?.fromEmail ||
      item.fromEmail ||
      "";

    setReplyMode(mode);
    setReplyToInput(mode === "forward" ? "" : defaultTo);
    if (mode === "forward" && latest) {
      setReplyDraft(
        `\n\n---------- Forwarded message ---------\nFrom: ${latest.fromName}\nSubject: ${item.subject}\n\n${latest.bodyText}`
      );
    } else {
      setReplyDraft("");
    }
  };

  const handleSendInline = async (item: EmailThreadSummary, messages: EmailMessageDetail[]) => {
    const bodyText = replyDraft.trim();
    const to = replyToInput.trim();
    if (!bodyText || !to) return;

    const latest = messages[messages.length - 1];
    const subject =
      replyMode === "forward"
        ? item.subject.startsWith("Fwd:")
          ? item.subject
          : `Fwd: ${item.subject}`
        : item.subject.startsWith("Re:")
          ? item.subject
          : `Re: ${item.subject}`;

    setSendingReply(true);
    try {
      const res = await fetch("/api/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: item.provider,
          to,
          subject,
          bodyText,
          threadId: replyMode !== "forward" && item.provider === "gmail" ? item.id : undefined,
          inReplyTo: replyMode !== "forward" ? (latest?.messageIdHeader ?? undefined) : undefined,
          replyToMessageId:
            replyMode !== "forward" && item.provider === "outlook" ? item.id : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to send message");

      setReplyMode(null);
      setReplyDraft("");
      detailCacheRef.current.delete(`${item.provider}:${item.id}`);
      setBannerMsg({
        kind: "success",
        text: `Message sent via ${PROVIDER_META[item.provider].name}.`,
      });
      void loadThreadDetail(item);
    } catch (err) {
      setBannerMsg({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to send message",
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleComposeSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeTo.trim() || !composeSubject.trim() || !composeBody.trim()) return;
    setComposeSending(true);
    setComposeError(null);
    try {
      const res = await fetch("/api/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: composeProvider,
          to: composeTo.trim(),
          subject: composeSubject.trim(),
          bodyText: composeBody.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to send email");

      setComposeOpen(false);
      setComposeTo("");
      setComposeSubject("");
      setComposeBody("");
      setBannerMsg({
        kind: "success",
        text: `Email sent via ${PROVIDER_META[composeProvider].name}.`,
      });
      composeTriggerRef.current?.focus();
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : "Failed to send email");
    } finally {
      setComposeSending(false);
    }
  };

  const groupedItems = useMemo(() => {
    const groups: Array<{ label: "TODAY" | "YESTERDAY" | "EARLIER"; entries: EmailThreadSummary[] }> =
      [];
    const map = new Map<"TODAY" | "YESTERDAY" | "EARLIER", EmailThreadSummary[]>();
    for (const item of items) {
      const g = getDateGroupLabel(item.receivedAt);
      const list = map.get(g) ?? [];
      list.push(item);
      map.set(g, list);
    }
    for (const label of ["TODAY", "YESTERDAY", "EARLIER"] as const) {
      const entries = map.get(label);
      if (entries && entries.length > 0) groups.push({ label, entries });
    }
    return groups;
  }, [items]);

  const activeFiltersCount =
    (providerFilter !== "all" ? 1 : 0) +
    (unreadOnly ? 1 : 0) +
    (hasAttachments ? 1 : 0) +
    (dateRange !== "any" ? 1 : 0) +
    (debouncedFrom ? 1 : 0) +
    (debouncedTo ? 1 : 0) +
    (debouncedDomain ? 1 : 0);

  const renderConnectionCard = (status: EmailProviderStatus) => {
    const meta = PROVIDER_META[status.provider];
    const isConnecting = connectingProvider === status.provider;
    const isDisconnecting = disconnectingProvider === status.provider;

    return (
      <div
        key={status.provider}
        className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-elevated/60 px-3.5 py-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={meta.logoSrc} alt={meta.name} className="h-5 w-5 shrink-0 object-contain" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-fg-default">{meta.name}</span>
              {status.rateLimited ? (
                <span className="text-[10px] font-medium text-amber-500">Rate limited</span>
              ) : status.connected && !status.reconnectRequired ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-500">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Synced
                </span>
              ) : status.reconnectRequired ? (
                <span className="text-[10px] font-medium text-amber-500">Reconnect</span>
              ) : null}
            </div>
            <p className="truncate text-[11px] text-fg-muted">
              {status.error
                ? status.error
                : status.accountLabel ||
                  (status.oauthConfigured ? "Not connected" : "OAuth not configured")}
            </p>
          </div>
        </div>

        {status.connected && !status.reconnectRequired ? (
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            disabled={isDisconnecting}
            onClick={() => void handleDisconnect(status.provider)}
            className="text-fg-muted hover:text-rose-500"
          >
            {isDisconnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />}
            <span>Disconnect</span>
          </Button>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!status.oauthConfigured || isConnecting}
            onClick={() => void handleConnect(status.provider)}
          >
            {isConnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
            <span>{status.reconnectRequired ? "Reconnect" : "Connect"}</span>
          </Button>
        )}
      </div>
    );
  };

  const selectedDetailMessages = selectedKey ? detailCacheRef.current.get(selectedKey) : undefined;
  const selectedDetailErr = selectedKey ? detailErrorMap[selectedKey] : undefined;
  const isDetailLoading = selectedKey !== null && detailLoadingKey === selectedKey;

  const primaryFooterAccount =
    providers.gmail.connected
      ? providers.gmail
      : providers.outlook.connected
        ? providers.outlook
        : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top Folder Tabs & Compose Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-1 md:px-6">
        <div className="flex items-center gap-1 overflow-x-auto">
          {FOLDER_TABS.map((tab) => {
            const isActive = folder === tab.id;
            const count =
              typeof folderCounts[tab.id] === "number" ? folderCounts[tab.id] : undefined;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setFolder(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${
                  isActive
                    ? "bg-elevated text-fg-default border border-border-subtle"
                    : "text-fg-muted hover:text-fg-default"
                }`}
              >
                <span>{tab.label}</span>
                {typeof count === "number" && (
                  <span className="font-mono text-[10px] text-fg-subtle">{count}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            aria-label="Refresh emails"
            title="Refresh"
            disabled={loading}
            onClick={() => void fetchFeed({ append: false })}
            className="px-2"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
          {connectedProviders.length > 0 && (
            <Button
              ref={composeTriggerRef}
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setComposeOpen(true)}
            >
              <PenSquare className="h-3.5 w-3.5" />
              <span>New email</span>
            </Button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-3 border-b px-4 py-2 text-xs md:px-6 ${
            bannerMsg.kind === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerMsg.kind === "success" ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{bannerMsg.text}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setBannerMsg(null)}
            className="text-current/70 hover:text-current cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Split Pane Workspace */}
      <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[360px_1fr]">
        {/* LEFT PANE: Search, Filters, Grouped Thread List, Account Footer */}
        <aside className="relative flex min-h-0 flex-col border-b border-border-subtle lg:border-b-0 lg:border-r">
          {/* Search + Filters */}
          <div className="relative flex items-center gap-2 border-b border-border-subtle p-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <input
                type="search"
                aria-label="Search mail"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search mail"
                className="h-8 w-full rounded-lg border border-border-subtle bg-surface pl-8 pr-2.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div ref={filtersRef} className="relative">
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                aria-label="Filter emails"
                title="Filters"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((o) => !o)}
                className="px-2"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {activeFiltersCount > 0 && (
                  <span className="rounded-full bg-brand-primary/20 px-1.5 text-[10px] font-mono text-brand-primary">
                    {activeFiltersCount}
                  </span>
                )}
              </Button>

              {filtersOpen && (
                <div className="glass-popover absolute right-0 top-10 z-30 w-72 rounded-2xl border p-3.5 shadow-2xl space-y-3">
                  {/* From & To */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-fg-muted">From</label>
                      <input
                        type="text"
                        value={fromFilter}
                        onChange={(e) => setFromFilter(e.target.value)}
                        placeholder="Name or email"
                        className="h-8 w-full rounded-lg border border-border-subtle bg-canvas/60 px-2.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-fg-muted">To</label>
                      <input
                        type="text"
                        value={toFilter}
                        onChange={(e) => setToFilter(e.target.value)}
                        placeholder="Name or email"
                        className="h-8 w-full rounded-lg border border-border-subtle bg-canvas/60 px-2.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Domain */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-fg-muted">Domain</label>
                    <input
                      type="text"
                      value={domainFilter}
                      onChange={(e) => setDomainFilter(e.target.value)}
                      placeholder="summit.com"
                      className="h-8 w-full rounded-lg border border-border-subtle bg-canvas/60 px-2.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                    />
                  </div>

                  {/* Date 2x2 Grid */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-fg-muted">Date</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: "any", label: "Any time" },
                          { id: "7d", label: "Last 7 days" },
                          { id: "30d", label: "Last 30 days" },
                          { id: "90d", label: "Last 3 months" },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          aria-pressed={dateRange === d.id}
                          onClick={() => setDateRange(d.id)}
                          className={`h-8 rounded-lg border px-2 text-xs cursor-pointer ${
                            dateRange === d.id
                              ? "border-border-strong bg-elevated font-semibold text-fg-default"
                              : "border-border-subtle text-fg-muted hover:text-fg-default"
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mailbox */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-fg-muted">Mailbox</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "all", label: "All" },
                          { id: "gmail", label: "Gmail" },
                          { id: "outlook", label: "Outlook" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={providerFilter === opt.id}
                          onClick={() => setProviderFilter(opt.id)}
                          className={`h-7 rounded-lg border px-2 text-xs cursor-pointer ${
                            providerFilter === opt.id
                              ? "border-border-strong bg-elevated font-semibold text-fg-default"
                              : "border-border-subtle text-fg-muted hover:text-fg-default"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Checkboxes + Reset */}
                  <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={hasAttachments}
                        onClick={() => setHasAttachments((v) => !v)}
                        className="flex items-center gap-2 text-xs text-fg-default cursor-pointer"
                      >
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            hasAttachments
                              ? "border-brand-primary bg-brand-primary text-white"
                              : "border-border-strong bg-canvas/60"
                          }`}
                        >
                          {hasAttachments && <Check className="h-3 w-3" />}
                        </span>
                        <span className="font-medium">Has attachments</span>
                      </button>

                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={unreadOnly}
                        onClick={() => setUnreadOnly((v) => !v)}
                        className="flex items-center gap-2 text-xs text-fg-default cursor-pointer"
                      >
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            unreadOnly
                              ? "border-brand-primary bg-brand-primary text-white"
                              : "border-border-strong bg-canvas/60"
                          }`}
                        >
                          {unreadOnly && <Check className="h-3 w-3" />}
                        </span>
                        <span className="font-medium">Unread only</span>
                      </button>
                    </div>

                    {activeFiltersCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setProviderFilter("all");
                          setUnreadOnly(false);
                          setHasAttachments(false);
                          setDateRange("any");
                          setFromFilter("");
                          setToFilter("");
                          setDomainFilter("");
                        }}
                        className="self-end text-[11px] font-medium text-brand-primary hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Scrollable Thread List */}
          <div className="kogsync-smooth-scroll flex-1 overflow-y-auto [contain:content]">
            {loading ? (
              <div className="divide-y divide-border-subtle">
                <IndeterminateBar />
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    style={{ animationDelay: `${idx * 40}ms` }}
                    className="kogsync-tab-enter flex items-start gap-3 p-3.5"
                  >
                    <ShimmerSkeleton className="h-8 w-8 rounded-full shrink-0" />
                    <div className="flex-1 space-y-2">
                      <ShimmerSkeleton className="h-3 w-1/2" />
                      <ShimmerSkeleton className="h-2.5 w-3/4" />
                    </div>
                  </div>
                ))}
              </div>
            ) : errorMsg ? (
              <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                <AlertCircle className="h-5 w-5 text-rose-500 mb-2" />
                <p className="text-xs text-fg-default">{errorMsg}</p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={() => void fetchFeed({ append: false })}
                >
                  Retry
                </Button>
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                <MailOpen className="h-5 w-5 text-fg-subtle mb-2" />
                <p className="text-xs font-medium text-fg-default">
                  {connectedProviders.length === 0 ? "No mailboxes connected" : "No emails found"}
                </p>
                <p className="mt-1 text-[11px] text-fg-subtle">
                  {connectedProviders.length === 0
                    ? "Connect Gmail or Outlook to stream your emails."
                    : "Try switching folders or clearing filters."}
                </p>
              </div>
            ) : (
              <div>
                {groupedItems.map((group) => (
                  <div key={group.label}>
                    <div className="sticky top-0 z-10 border-b border-border-subtle bg-canvas/90 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                      {group.label}
                    </div>
                    <div className="divide-y divide-border-subtle">
                      {group.entries.map((item, entryIdx) => {
                        const key = `${item.provider}:${item.id}`;
                        const isSelected = selectedKey === key;
                        const isChecked = checkedKeys.has(key);
                        const meta = PROVIDER_META[item.provider];
                        return (
                          <ScrollReveal
                            key={key}
                            variant="up"
                            delayMs={(entryIdx % 6) * 25}
                          >
                          <div
                            className={`group relative flex w-full items-start gap-3 px-3.5 py-3 hover:bg-elevated/50 ${
                              isSelected ? "bg-elevated/80 border-l-2 border-l-brand-primary" : ""
                            }`}
                          >
                            {/* Avatar / Hover Checkbox Slot */}
                            <div className="relative mt-0.5 h-8 w-8 shrink-0">
                              <div
                                className={
                                  checkedKeys.size > 0 || isChecked
                                    ? "hidden"
                                    : "group-hover:hidden"
                                }
                              >
                                <SenderAvatar
                                  name={item.fromName}
                                  email={item.fromEmail}
                                  providerLogoSrc={meta.logoSrc}
                                  providerName={meta.name}
                                />
                              </div>
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={isChecked}
                                aria-label={`Select email from ${item.fromName}`}
                                onClick={() =>
                                  setCheckedKeys((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(key)) next.delete(key);
                                    else next.add(key);
                                    return next;
                                  })
                                }
                                className={`h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${
                                  checkedKeys.size > 0 || isChecked
                                    ? "flex"
                                    : "hidden group-hover:flex"
                                }`}
                              >
                                <span
                                  className={`flex h-4 w-4 items-center justify-center rounded border ${
                                    isChecked
                                      ? "border-brand-primary bg-brand-primary text-white"
                                      : "border-border-strong bg-surface/60"
                                  }`}
                                >
                                  {isChecked && <Check className="h-3 w-3" />}
                                </span>
                              </button>
                            </div>

                            {/* Main Clickable Row Content */}
                            <button
                              type="button"
                              onClick={() => handleSelectThread(item)}
                              className="min-w-0 flex-1 space-y-0.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary rounded"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    className={`truncate text-xs ${
                                      item.isUnread
                                        ? "font-semibold text-fg-default"
                                        : "font-medium text-fg-muted"
                                    }`}
                                  >
                                    {item.fromName}
                                  </span>
                                  {item.messageCount > 1 && (
                                    <span className="text-[10px] font-mono text-fg-subtle">
                                      {item.messageCount}
                                    </span>
                                  )}
                                  {item.isStarred && (
                                    <Star
                                      className="h-3 w-3 shrink-0 text-amber-500"
                                      fill="currentColor"
                                    />
                                  )}
                                </div>
                                <span className="shrink-0 font-mono text-[10px] text-fg-subtle group-hover:opacity-0">
                                  {formatShortTime(item.receivedAt)}
                                </span>
                              </div>

                              <p
                                className={`truncate text-xs group-hover:pr-20 ${
                                  item.isUnread ? "font-semibold text-fg-default" : "text-fg-default"
                                }`}
                              >
                                {item.subject}
                              </p>

                              <div className="flex min-h-[16px] items-center justify-between gap-3">
                                <p className="min-w-0 flex-1 truncate text-[11px] text-fg-subtle">
                                  {item.snippet
                                    .replace(/[\u00AD\u034F\u200B-\u200F\uFEFF]+/g, "")
                                    .trim()}
                                </p>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {item.hasAttachments && (
                                    <Paperclip className="h-3 w-3 text-fg-subtle" />
                                  )}
                                  {item.isUnread && (
                                    <span className="h-2 w-2 rounded-full bg-brand-primary" />
                                  )}
                                </div>
                              </div>
                            </button>

                            {/* Hover Floating Action Pill (Archive, Mark Read, Star) */}
                            <div className="glass-popover pointer-events-none absolute right-3 top-2.5 hidden items-center rounded-lg border p-0.5 shadow-sm group-hover:pointer-events-auto group-hover:flex">
                              <button
                                type="button"
                                aria-label="Archive email"
                                title="Archive"
                                onClick={() => void performAction(item, "archive")}
                                className="rounded-md p-1 text-fg-muted hover:bg-surface hover:text-fg-default cursor-pointer"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={item.isUnread ? "Mark as read" : "Mark as unread"}
                                title={item.isUnread ? "Mark as read" : "Mark as unread"}
                                onClick={() =>
                                  void performAction(
                                    item,
                                    item.isUnread ? "mark_read" : "mark_unread"
                                  )
                                }
                                className="rounded-md p-1 text-fg-muted hover:bg-surface hover:text-fg-default cursor-pointer"
                              >
                                {item.isUnread ? (
                                  <MailOpen className="h-3.5 w-3.5" />
                                ) : (
                                  <Mail className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                aria-label={item.isStarred ? "Unstar email" : "Star email"}
                                title={item.isStarred ? "Unstar" : "Star"}
                                onClick={() =>
                                  void performAction(item, item.isStarred ? "unstar" : "star")
                                }
                                className={`rounded-md p-1 hover:bg-surface cursor-pointer ${
                                  item.isStarred
                                    ? "text-amber-500"
                                    : "text-fg-muted hover:text-fg-default"
                                }`}
                              >
                                <Star
                                  className="h-3.5 w-3.5"
                                  fill={item.isStarred ? "currentColor" : "none"}
                                />
                              </button>
                            </div>
                          </div>
                          </ScrollReveal>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {hasMore && (
                  <div ref={sentinelRef} className="flex justify-center border-t border-border-subtle py-3">
                    <Button
                      type="button"
                      variant="tertiary"
                      size="sm"
                      disabled={loadingMore}
                      onClick={() =>
                        void fetchFeed({
                          append: true,
                          gmailCursor: cursors.gmail,
                          outlookCursor: cursors.outlook,
                        })
                      }
                    >
                      {loadingMore ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Loading...</span>
                        </>
                      ) : (
                        <span>Load more</span>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom Multi-Select Bulk Action Bar */}
          {checkedKeys.size > 0 && (
            <div className="kogsync-bar-up-enter shrink-0 px-2.5 pb-2 pt-1">
              <div className="glass-popover flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 shadow-lg text-xs">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-2 py-1 font-medium text-fg-default whitespace-nowrap">
                  <span>
                    {checkedKeys.size} {checkedKeys.size === 1 ? "email" : "emails"} selected
                  </span>
                  <button
                    type="button"
                    aria-label="Clear selection"
                    onClick={() => setCheckedKeys(new Set())}
                    className="text-fg-subtle hover:text-fg-default cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Archive selected"
                    title="Archive"
                    onClick={() => {
                      const targets = items.filter((x) => checkedKeys.has(`${x.provider}:${x.id}`));
                      setCheckedKeys(new Set());
                      targets.forEach((t) => void performAction(t, "archive"));
                    }}
                    className="inline-flex items-center rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Mark selected as read"
                    title="Mark read"
                    onClick={() => {
                      const targets = items.filter((x) => checkedKeys.has(`${x.provider}:${x.id}`));
                      setCheckedKeys(new Set());
                      targets.forEach((t) => void performAction(t, "mark_read"));
                    }}
                    className="inline-flex items-center rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                  >
                    <MailOpen className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move selected to trash"
                    title="Trash"
                    onClick={() => {
                      const targets = items.filter((x) => checkedKeys.has(`${x.provider}:${x.id}`));
                      setCheckedKeys(new Set());
                      targets.forEach((t) => void performAction(t, "trash"));
                    }}
                    className="inline-flex items-center rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Pinned Bottom Account Footer */}
          <div className="border-t border-border-subtle px-3.5 py-1.5">
            <div className="flex items-center justify-between gap-2">
              {primaryFooterAccount ? (
                <div className="flex items-center gap-2.5 min-w-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={PROVIDER_META[primaryFooterAccount.provider].logoSrc}
                    alt={PROVIDER_META[primaryFooterAccount.provider].name}
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                  <span className="truncate text-xs font-medium text-fg-default">
                    {primaryFooterAccount.accountLabel ||
                      PROVIDER_META[primaryFooterAccount.provider].name}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-fg-muted">
                  <Mail className="h-4 w-4 text-fg-subtle" />
                  <span>Connect Gmail or Outlook</span>
                </div>
              )}

              <button
                type="button"
                aria-label="Open integration settings"
                title="Integration Settings"
                onClick={() => router.push("/settings/integrations")}
                className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* RIGHT PANE: Thread Reading View + Stacked Accordion Messages */}
        <section className="kogsync-smooth-scroll flex min-h-0 flex-col overflow-y-auto p-5 md:p-7">
          <TabTransition transitionKey={selectedKey ?? "empty"} className="flex-1 flex flex-col">
          {!selectedThread ? (
            <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center text-center py-8 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-fg-default">
                  {connectedProviders.length === 0
                    ? "Connect Gmail or Outlook"
                    : "Select a conversation"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                  {connectedProviders.length === 0
                    ? "Stream your threads live on demand with zero mailbox duplication."
                    : "Choose any email from the list on the left to read and reply inline."}
                </p>
              </div>
              <div className="w-full space-y-2.5 text-left">
                {renderConnectionCard(providers.gmail)}
                {renderConnectionCard(providers.outlook)}
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-4xl space-y-4">
              {/* Thread Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="min-w-0 text-lg font-semibold tracking-tight text-fg-default">
                  {selectedThread.subject}
                </h1>

                {/* Top-right Thread Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Archive conversation"
                    title="Archive"
                    onClick={() => void performAction(selectedThread, "archive")}
                    className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={selectedThread.isUnread ? "Mark as read" : "Mark as unread"}
                    title={selectedThread.isUnread ? "Mark as read" : "Mark as unread"}
                    onClick={() =>
                      void performAction(
                        selectedThread,
                        selectedThread.isUnread ? "mark_read" : "mark_unread"
                      )
                    }
                    className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                  >
                    {selectedThread.isUnread ? (
                      <MailOpen className="h-4 w-4" />
                    ) : (
                      <Mail className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={selectedThread.isStarred ? "Unstar conversation" : "Star conversation"}
                    title={selectedThread.isStarred ? "Unstar" : "Star"}
                    onClick={() =>
                      void performAction(
                        selectedThread,
                        selectedThread.isStarred ? "unstar" : "star"
                      )
                    }
                    className={`rounded-lg p-1.5 hover:bg-elevated cursor-pointer ${
                      selectedThread.isStarred ? "text-amber-500" : "text-fg-muted hover:text-fg-default"
                    }`}
                  >
                    <Star
                      className="h-4 w-4"
                      fill={selectedThread.isStarred ? "currentColor" : "none"}
                    />
                  </button>
                  <button
                    type="button"
                    aria-label="Snooze or schedule follow-up"
                    title="Snooze & Follow-Up"
                    onClick={() => setFollowupsOpen(true)}
                    className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                  >
                    <AlarmClock className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Open shared drafts"
                    title="Shared Drafts & Approvals"
                    onClick={() => setSharedDraftsOpen(true)}
                    className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                  >
                    <FileEdit className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle contact context"
                    aria-pressed={contactContextOpen}
                    disabled={!selectedThread.fromEmail}
                    title={selectedThread.fromEmail ? "Contact & Company Context" : "No sender email available"}
                    onClick={() => setContactContextOpen((v) => !v)}
                    className={`rounded-lg p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-40 disabled:cursor-not-allowed ${
                      contactContextOpen
                        ? "bg-brand-primary/15 text-brand-primary cursor-pointer"
                        : "text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                    }`}
                  >
                    <UserCheck className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move conversation to trash"
                    title="Move to Trash"
                    onClick={() => void performAction(selectedThread, "trash")}
                    className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Stacked Accordion Messages Card */}
              {isDetailLoading ? (
                <div className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                  <IndeterminateBar />
                  <div className="p-6 space-y-4">
                    <div className="flex items-center gap-2.5 text-xs text-fg-muted">
                      <FastSpinner />
                      <TextShimmer>Loading conversation...</TextShimmer>
                    </div>
                    <div className="space-y-2.5">
                      <ShimmerSkeleton className="h-3.5 w-1/3" />
                      <ShimmerSkeleton className="h-3 w-full" />
                      <ShimmerSkeleton className="h-3 w-5/6" />
                    </div>
                  </div>
                </div>
              ) : selectedDetailErr ? (
                <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
                  <span>{selectedDetailErr}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (selectedKey) detailCacheRef.current.delete(selectedKey);
                      void loadThreadDetail(selectedThread);
                    }}
                  >
                    Retry
                  </Button>
                </div>
              ) : selectedDetailMessages && selectedDetailMessages.length > 0 ? (
                <>
                  <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface divide-y divide-border-subtle">
                    {selectedDetailMessages.map((msg) => {
                      const isThread = selectedDetailMessages.length > 1;
                      const isExpanded = !isThread || expandedMsgIds.has(msg.id);
                      const snippet = msg.bodyText.replace(/\s+/g, " ").trim().slice(0, 90);
                      const ownEmail = providers[selectedThread.provider].accountLabel?.toLowerCase();
                      const isOwn =
                        Boolean(ownEmail) &&
                        Boolean(msg.fromEmail) &&
                        msg.fromEmail!.toLowerCase() === ownEmail;
                      const displaySender = isOwn ? "You" : msg.fromName;

                      const headerContent = (
                        <>
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <SenderAvatar
                              name={msg.fromName}
                              email={msg.fromEmail}
                              sizeClass="h-7 w-7 text-[10px]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-2 min-w-0">
                                <span className="text-xs font-semibold text-fg-default shrink-0">
                                  {displaySender}
                                </span>
                                {isExpanded && msg.fromEmail && (
                                  <span className="truncate text-[11px] text-fg-subtle">
                                    {msg.fromEmail}
                                  </span>
                                )}
                                {!isExpanded && snippet && (
                                  <span className="truncate text-xs text-fg-muted">
                                    {snippet}
                                  </span>
                                )}
                              </div>
                              {isExpanded && msg.to.length > 0 && (
                                <p className="truncate text-[11px] text-fg-subtle">
                                  to {msg.to.join(", ")}
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-fg-subtle">
                            {isExpanded && msg.sentAt
                              ? new Date(msg.sentAt).toLocaleString(undefined, {
                                  weekday: "short",
                                  month: "short",
                                  day: "numeric",
                                  hour: "numeric",
                                  minute: "2-digit",
                                })
                              : formatShortTime(msg.sentAt)}
                          </span>
                        </>
                      );

                      return (
                        <div key={msg.id}>
                          {isThread ? (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleMessageAccordion(msg.id)}
                              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-elevated/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary"
                            >
                              {headerContent}
                            </button>
                          ) : (
                            <div className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
                              {headerContent}
                            </div>
                          )}

                          {isExpanded && (
                            <div className="px-4 pb-4 pl-14 space-y-3">
                              {msg.bodyHtml ? (
                                <EmailHtmlFrame
                                  bodyHtml={msg.bodyHtml}
                                  isDark={isDark}
                                  fromName={msg.fromName}
                                />
                              ) : (
                                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-fg-default">
                                  {msg.bodyText || "(Empty message)"}
                                </pre>
                              )}

                              {msg.attachments.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border-subtle">
                                  {msg.attachments.map((att, idx) => (
                                    <span
                                      key={`${att.name}-${idx}`}
                                      className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-[11px] text-fg-muted"
                                    >
                                      <Paperclip className="h-3 w-3 text-fg-subtle" />
                                      <span>{att.name}</span>
                                      {att.size ? (
                                        <span className="text-fg-subtle">
                                          ({formatBytes(att.size)})
                                        </span>
                                      ) : null}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Bottom Action Bar: Reply / Reply all / Forward / Open | Ask AI on the right */}
                  {replyMode === null ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            openInlineComposer("reply", selectedThread, selectedDetailMessages)
                          }
                        >
                          <Reply className="h-3.5 w-3.5" />
                          <span>Reply</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            openInlineComposer("reply_all", selectedThread, selectedDetailMessages)
                          }
                        >
                          <ReplyAll className="h-3.5 w-3.5" />
                          <span>Reply all</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            openInlineComposer("forward", selectedThread, selectedDetailMessages)
                          }
                        >
                          <Forward className="h-3.5 w-3.5" />
                          <span>Forward</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setConvertMode("task")}
                        >
                          <CheckSquare className="h-3.5 w-3.5" />
                          <span>To Task</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setConvertMode("page")}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>To Page</span>
                        </Button>
                        {safeHttpUrl(selectedThread.webUrl) && (
                          <a
                            href={safeHttpUrl(selectedThread.webUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border-subtle bg-elevated/60 px-3 text-xs font-medium text-fg-default hover:bg-elevated"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={PROVIDER_META[selectedThread.provider].logoSrc}
                              alt={PROVIDER_META[selectedThread.provider].name}
                              className="h-3.5 w-3.5 object-contain"
                            />
                            <span>Open</span>
                            <ExternalLink className="h-3 w-3 text-fg-subtle" />
                          </a>
                        )}
                      </div>

                      <div ref={askMenuRef} className="relative ml-auto">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-expanded={askMenuOpen}
                          onClick={() => setAskMenuOpen((o) => !o)}
                        >
                          <Orbit className="h-3.5 w-3.5 text-brand-primary" />
                          <span>Ask AI</span>
                          <ChevronDown className="h-3 w-3 text-fg-subtle" />
                        </Button>

                        {askMenuOpen && (
                          <div className="glass-popover absolute bottom-10 right-0 z-30 w-52 rounded-xl border p-1.5 shadow-2xl space-y-0.5">
                            {(
                              [
                                { id: "summarize", label: "Summarize thread" },
                                { id: "actions", label: "Extract action items" },
                                { id: "draft", label: "Draft a reply" },
                                { id: "open", label: "Open in KogAI" },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  const messages = selectedDetailMessages || [];
                                  const transcript =
                                    messages.length > 0
                                      ? messages
                                          .map(
                                            (m) =>
                                              `From: ${m.fromName}${m.fromEmail ? ` <${m.fromEmail}>` : ""}\nDate: ${m.sentAt || ""}\n\n${m.bodyText.slice(0, 1500)}`
                                          )
                                          .join("\n\n---\n\n")
                                          .slice(0, 8000)
                                      : selectedThread.snippet
                                        ? `From: ${selectedThread.fromName}\nSnippet: ${selectedThread.snippet}`
                                        : `From: ${selectedThread.fromName}\nSubject: ${selectedThread.subject}`;
                                  const actionPrompt =
                                    opt.id === "summarize"
                                      ? "Summarize this email thread and highlight the key points."
                                      : opt.id === "actions"
                                        ? "Extract all action items, deadlines, and owners from this email thread."
                                        : opt.id === "draft"
                                          ? "Draft a clear, concise reply to this email thread."
                                          : "";
                                  const payload = {
                                    kind: "email",
                                    id: `email-${selectedThread.provider}-${selectedThread.id}`,
                                    label: selectedThread.subject,
                                    detail: `${PROVIDER_META[selectedThread.provider].name} · ${selectedThread.fromName}`,
                                    content: `Subject: ${selectedThread.subject}\n\n${transcript}`,
                                    prompt: actionPrompt,
                                    strictContext: true,
                                    createdAt: Date.now(),
                                  };
                                  try {
                                    window.sessionStorage.setItem(
                                      "kogsync_ask_context_handoff",
                                      JSON.stringify(payload)
                                    );
                                    window.sessionStorage.setItem(
                                      "kogsync_ask_email_context",
                                      JSON.stringify(payload)
                                    );
                                  } catch {
                                    // ignore storage errors
                                  }
                                  setAskMenuOpen(false);
                                  router.push("/ask");
                                }}
                                className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-fg-default hover:bg-elevated cursor-pointer"
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border-subtle bg-surface p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-fg-muted">
                          {replyMode === "forward" ? "Forward" : "Reply"} via{" "}
                          {PROVIDER_META[selectedThread.provider].name}
                        </span>
                        <button
                          type="button"
                          aria-label="Cancel reply"
                          onClick={() => setReplyMode(null)}
                          className="text-fg-subtle hover:text-fg-default cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <input
                        type="email"
                        aria-label="Recipient email address"
                        value={replyToInput}
                        onChange={(e) => setReplyToInput(e.target.value)}
                        placeholder="Recipient email"
                        className="h-8 w-full rounded-lg border border-border-subtle bg-canvas/50 px-2.5 text-xs text-fg-default focus:border-brand-primary focus:outline-none"
                      />
                      <textarea
                        rows={4}
                        aria-label="Message body"
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        placeholder="Write your message..."
                        className="w-full resize-y rounded-lg border border-border-subtle bg-canvas/50 p-2.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="tertiary"
                          size="sm"
                          onClick={() => setReplyMode(null)}
                        >
                          Discard
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={savingSharedDraft || !replyDraft.trim() || !replyToInput.trim()}
                          onClick={async () => {
                            setSavingSharedDraft(true);
                            try {
                              const toAddresses = replyToInput
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean);
                              const res = await fetch("/api/emails/drafts", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  provider: selectedThread.provider,
                                  threadId: selectedThread.id,
                                  toAddresses,
                                  subject: `Re: ${selectedThread.subject}`.slice(0, 300),
                                  bodyText: replyDraft.trim(),
                                  requestApproval: true,
                                }),
                              });
                              const data = await res.json().catch(() => ({}));
                              if (!res.ok) {
                                setStage4Notice(
                                  typeof data.error === "string"
                                    ? data.error
                                    : "Failed to save shared draft."
                                );
                                return;
                              }
                              setStage4Notice("Saved as Shared Draft (pending approval).");
                              setReplyMode(null);
                              setReplyDraft("");
                            } catch {
                              setStage4Notice("Failed to save shared draft.");
                            } finally {
                              setSavingSharedDraft(false);
                            }
                          }}
                        >
                          {savingSharedDraft ? (
                            <span className="inline-flex items-center gap-1.5">
                              <FastSpinner className="h-3.5 w-3.5" />
                              Saving...
                            </span>
                          ) : (
                            "Save Shared Draft"
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={sendingReply || !replyDraft.trim() || !replyToInput.trim()}
                          onClick={() =>
                            void handleSendInline(selectedThread, selectedDetailMessages)
                          }
                        >
                          {sendingReply ? (
                            <FastSpinner className="h-3.5 w-3.5" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          <span>Send</span>
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}
          </TabTransition>
        </section>
      </div>

      {/* Compose Modal */}
      {composeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="compose-email-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setComposeOpen(false);
              composeTriggerRef.current?.focus();
            }
          }}
        >
          <form
            onSubmit={handleComposeSend}
            className="glass-popover w-full max-w-lg rounded-2xl border p-5 shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 id="compose-email-title" className="text-sm font-semibold text-fg-default">
                New Email
              </h2>
              <button
                type="button"
                aria-label="Close compose modal"
                onClick={() => {
                  setComposeOpen(false);
                  composeTriggerRef.current?.focus();
                }}
                className="text-fg-subtle hover:text-fg-default cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {composeError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{composeError}</span>
              </div>
            )}

            {connectedProviders.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-fg-muted">From:</span>
                {connectedProviders.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={composeProvider === p}
                    onClick={() => setComposeProvider(p)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                      composeProvider === p
                        ? "border-brand-primary bg-elevated text-fg-default font-medium"
                        : "border-border-subtle text-fg-muted"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={PROVIDER_META[p].logoSrc}
                      alt={PROVIDER_META[p].name}
                      className="h-3.5 w-3.5"
                    />
                    <span>{PROVIDER_META[p].name}</span>
                  </button>
                ))}
              </div>
            )}

            <input
              ref={composeToInputRef}
              type="email"
              required
              aria-label="Recipient email address"
              value={composeTo}
              onChange={(e) => setComposeTo(e.target.value)}
              placeholder="Recipient email (e.g. alex@company.com)"
              className="h-9 w-full rounded-xl border border-border-subtle bg-canvas/60 px-3 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
            />
            <input
              type="text"
              required
              aria-label="Email subject"
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
              placeholder="Subject"
              className="h-9 w-full rounded-xl border border-border-subtle bg-canvas/60 px-3 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
            />
            <textarea
              required
              rows={6}
              aria-label="Email message body"
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              placeholder="Write your message..."
              className="w-full resize-y rounded-xl border border-border-subtle bg-canvas/60 p-3 text-xs text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
            />

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => {
                  setComposeOpen(false);
                  composeTriggerRef.current?.focus();
                }}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={composeSending}>
                {composeSending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Send</span>
              </Button>
            </div>
          </form>
        </div>
      )}

      {stage4Notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-xl border border-border-subtle bg-surface px-3.5 py-2 text-xs text-fg-default shadow-lg"
        >
          <span>{stage4Notice}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setStage4Notice(null)}
            className="rounded p-0.5 hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <ThreadConvertModal
        mode={convertMode}
        thread={selectedThread}
        messages={selectedDetailMessages ?? []}
        onClose={() => setConvertMode(null)}
        onSuccess={(msg) => setStage4Notice(msg)}
      />

      <SharedDraftsDrawer
        open={sharedDraftsOpen}
        onClose={() => setSharedDraftsOpen(false)}
      />

      <FollowupsModal
        open={followupsOpen}
        thread={selectedThread}
        onClose={() => setFollowupsOpen(false)}
      />

      {contactContextOpen && selectedThread?.fromEmail && (
        <div className="fixed right-4 top-20 z-40 h-[calc(100vh-6rem)] overflow-hidden rounded-2xl border border-border-subtle shadow-2xl">
          <ContactContextDrawer
            email={selectedThread.fromEmail}
            open={contactContextOpen}
            onClose={() => setContactContextOpen(false)}
          />
        </div>
      )}
    </div>
  );
}
