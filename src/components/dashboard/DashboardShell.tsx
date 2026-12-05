"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Calendar,
  FileCheck2,
  FileText,
  FolderKanban,
  GitFork,
  Orbit,
  Receipt,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  IndeterminateBar,
  ScrollReveal,
  ShimmerSkeleton,
  SmoothScrollProvider,
  StaggerItem,
  TabTransition,
} from "@/components/motion";
import { useTheme } from "@/components/theme/ThemeProvider";
import { VelaSidebar } from "./VelaSidebar";
import { TopBar, type TopBarBreadcrumb } from "./TopBar";
import { INITIAL_INBOX_ITEMS, type InboxItem } from "./InboxView";
import { NotificationProvider } from "@/components/notifications/NotificationProvider";
import { KnowledgeModals, type KnowledgeModalState } from "./knowledge/KnowledgeModals";
import { INITIAL_KNOWLEDGE_FOLDERS, INITIAL_KNOWLEDGE_PAGES } from "./knowledge/knowledgeData";

const AskHomeView = dynamic(() => import("./AskHomeView").then((m) => m.AskHomeView), { ssr: false });
const AnalyticsView = dynamic(() => import("./AnalyticsView").then((m) => m.AnalyticsView), { ssr: false });
const EmailsView = dynamic(() => import("./emails/EmailsView").then((m) => m.EmailsView), { ssr: false });
const CalendarView = dynamic(() => import("./calendar/CalendarView").then((m) => m.CalendarView), { ssr: false });
const TasksView = dynamic(() => import("./TasksView").then((m) => m.TasksView), { ssr: false });
const WhiteboardsWorkspace = dynamic(
  () => import("./whiteboards/WhiteboardsWorkspace").then((m) => m.WhiteboardsWorkspace),
  { ssr: false }
);
const SettingsHealthView = dynamic(
  () => import("./SettingsHealthView").then((m) => m.SettingsHealthView),
  { ssr: false }
);
const FinanceView = dynamic(() => import("./finance/FinanceView").then((m) => m.FinanceView), { ssr: false });
const CommandPalette = dynamic(() => import("./CommandPalette").then((m) => m.CommandPalette), { ssr: false });
const KnowledgeBrowserView = dynamic(
  () => import("./knowledge/KnowledgeBrowserView").then((m) => m.KnowledgeBrowserView),
  { ssr: false }
);
import { DEFAULT_KEYBINDS, matchesCombo } from "@/lib/platform";
import { pathToView, VIEW_TO_PATH } from "@/lib/routes";
import type { KnowledgeFolder, KnowledgeLocation, KnowledgePage } from "./knowledge/types";
import type { DashboardShellProps, DashboardSubTab, DashboardViewId, OverviewTab } from "./types";

const DEFAULT_SUB_TAB: Record<DashboardViewId, DashboardSubTab> = {
  ask: "chat",
  dashboard: "overview",
  inbox: "overview",
  emails: "overview",
  calendar: "overview",
  tasks: "overview",
  notes: "overview",
  whiteboards: "overview",
  meetings: "overview",
  documents: "overview",
  contracts: "overview",
  collections: "overview",
  workflows: "overview",
  memory: "overview",
  automations: "overview",
  analytics: "overview",
  invoices: "overview",
  settings: "health",
};

function ModuleShellPlaceholder({
  title,
  description,
  icon: Icon,
  onBackHome,
}: {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  onBackHome: () => void;
}) {
  return (
    <ScrollReveal className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center px-6 py-20 text-center">
      <StaggerItem index={0}>
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-border-subtle bg-elevated/60">
          <Icon strokeWidth={1.5} className="h-5 w-5 text-brand-accent" />
        </div>
      </StaggerItem>
      <StaggerItem index={1}>
        <h2 className="text-xl font-semibold text-fg-default">{title}</h2>
      </StaggerItem>
      <StaggerItem index={2}>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-fg-muted">{description}</p>
      </StaggerItem>
      <StaggerItem index={3}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onBackHome}
          className="mt-6"
        >
          <Orbit strokeWidth={1.5} className="text-brand-primary" />
          <span>Return to KogAI</span>
        </Button>
      </StaggerItem>
    </ScrollReveal>
  );
}

export function DashboardShell({
  user,
  workspace,
  membership,
  workspaceError,
}: DashboardShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [currentUser, setCurrentUser] = useState(user);
  const [currentWorkspace, setCurrentWorkspace] = useState(workspace);
  const { setDensity, setReduceMotion } = useTheme();
  const savedDensity = currentUser.metadata?.preferences?.density;
  const savedReduceMotion = currentUser.metadata?.preferences?.reduce_motion;
  useEffect(() => {
    if (savedDensity === "compact" || savedDensity === "comfortable") {
      setDensity(savedDensity);
    }
  }, [savedDensity, setDensity]);
  useEffect(() => {
    if (typeof savedReduceMotion === "boolean") {
      setReduceMotion(savedReduceMotion);
    }
  }, [savedReduceMotion, setReduceMotion]);
  const activeView = pathToView(pathname);
  const [activeSubTab, setActiveSubTab] = useState<DashboardSubTab>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [overviewEditMode, setOverviewEditMode] = useState(false);
  const [overviewRange, setOverviewRange] = useState<"1D" | "7D" | "30D" | "90D" | "1Y">("30D");
  const [overviewRefreshTick, setOverviewRefreshTick] = useState(0);
  const [invoicesCount, setInvoicesCount] = useState(0);
  const [visibleModules, setVisibleModules] = useState<Record<string, boolean> | undefined>(
    undefined
  );

  useEffect(() => {
    let active = true;
    fetch("/api/workspace/visibility", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.resolved?.modules) {
          setVisibleModules(data.resolved.modules);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [overviewTabs, setOverviewTabs] = useState<OverviewTab[]>([
    { id: "overview", label: "Overview" },
  ]);
  const [inboxItems, setInboxItems] = useState<InboxItem[]>(INITIAL_INBOX_ITEMS);
  const inboxUnreadCount = useMemo(
    () => inboxItems.filter((item) => item.unread).length,
    [inboxItems]
  );

  // Knowledge Folder Browser state (backed by /api/knowledge)
  const [folders, setFolders] = useState<KnowledgeFolder[]>(INITIAL_KNOWLEDGE_FOLDERS);
  const [pages, setPages] = useState<KnowledgePage[]>(INITIAL_KNOWLEDGE_PAGES);
  const [knowledgeLocation, setKnowledgeLocation] = useState<KnowledgeLocation>({
    kind: "root",
  });
  const [knowledgeModal, setKnowledgeModal] = useState<KnowledgeModalState>(null);
  const idSeq = useRef(1);
  const previousViewRef = useRef<DashboardViewId>("dashboard");
  const knowledgeLoadedRef = useRef(false);

  const needsKnowledgeData =
    commandOpen ||
    activeView === "notes" ||
    activeView === "documents" ||
    activeView === "collections" ||
    activeView === "workflows" ||
    activeView === "meetings" ||
    activeView === "contracts";

  useEffect(() => {
    if (!needsKnowledgeData || knowledgeLoadedRef.current) return;
    let active = true;
    const controller = new AbortController();
    void fetch("/api/knowledge", { cache: "no-store", signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            folders?: {
              id: string;
              name: string;
              description: string | null;
              parent_id: string | null;
              updated_at: string;
            }[];
            pages?: {
              id: string;
              title: string;
              folder_id: string | null;
              excerpt: string;
              content: string;
              icon?: string | null;
              cover_url?: string | null;
              starred: boolean;
              visibility?: "workspace" | "owner_only";
              ai_indexable?: boolean;
              verified_at?: string | null;
              verified_until?: string | null;
              updated_at: string;
            }[];
          } | null
        ) => {
          if (!active || !data) return;
          knowledgeLoadedRef.current = true;
          if (Array.isArray(data.folders)) {
            setFolders(
              data.folders.map((f) => ({
                id: f.id,
                name: f.name,
                description: f.description ?? undefined,
                parentId: f.parent_id,
                updatedAt: new Date(f.updated_at).toLocaleDateString(),
              }))
            );
          }
          if (Array.isArray(data.pages)) {
            setPages(
              data.pages.map((p, idx) => ({
                id: p.id,
                title: p.title,
                folderId: p.folder_id ?? "",
                updatedAt: new Date(p.updated_at).toLocaleDateString(),
                updatedOrder: idx,
                starred: p.starred,
                excerpt: p.excerpt,
                content: p.content,
                icon: p.icon ?? null,
                coverUrl: p.cover_url ?? null,
                visibility: p.visibility ?? "workspace",
                aiIndexable: p.ai_indexable ?? true,
                verifiedAt: p.verified_at ?? null,
                verifiedUntil: p.verified_until ?? null,
              }))
            );
          }
        }
      )
      .catch(() => {
        // Leave knowledgeLoadedRef.current false so it retries when reopened
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [needsKnowledgeData]);

  const handleSelectView = useCallback(
    (view: DashboardViewId) => {
      if (view === "settings" && activeView !== "settings") {
        previousViewRef.current = activeView;
      }
      setActiveSubTab(DEFAULT_SUB_TAB[view] || "overview");
      if (view !== "dashboard" && view !== "analytics") {
        setOverviewEditMode(false);
      }
      if (view === "notes") {
        setKnowledgeLocation({ kind: "root" });
      }
      const targetPath =
        view === "settings"
          ? pathname?.startsWith("/settings")
            ? pathname
            : "/settings/profile"
          : VIEW_TO_PATH[view];
      if (pathname !== targetPath) {
        router.push(targetPath);
      }
    },
    [activeView, pathname, router]
  );

  const handleSelectKnowledge = useCallback(
    (loc: KnowledgeLocation) => {
      setKnowledgeLocation(loc);
      if (pathname !== VIEW_TO_PATH.notes) {
        router.push(VIEW_TO_PATH.notes);
      }
    },
    [pathname, router]
  );

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  const knowledgeBreadcrumbs: TopBarBreadcrumb[] | undefined = useMemo(() => {
    if (activeView !== "notes") return undefined;
    const rootCrumb: TopBarBreadcrumb = {
      id: "root",
      label: "Pages",
      onClick: () => handleSelectKnowledge({ kind: "root" }),
    };
    if (knowledgeLocation.kind === "root") return [rootCrumb];

    const buildFolderChain = (folderId: string): TopBarBreadcrumb[] => {
      const chain: TopBarBreadcrumb[] = [];
      let cur = folderMap.get(folderId);
      while (cur) {
        const id = cur.id;
        chain.unshift({
          id,
          label: cur.name,
          onClick: () => handleSelectKnowledge({ kind: "folder", folderId: id }),
        });
        cur = cur.parentId ? folderMap.get(cur.parentId) : undefined;
      }
      return chain;
    };

    if (knowledgeLocation.kind === "folder") {
      return [rootCrumb, ...buildFolderChain(knowledgeLocation.folderId)];
    }

    const page = pages.find((p) => p.id === knowledgeLocation.pageId);
    if (!page) return [rootCrumb];
    return [
      rootCrumb,
      ...buildFolderChain(page.folderId),
      { id: page.id, label: page.title },
    ];
  }, [activeView, knowledgeLocation, folderMap, pages]);

  const handleCreateFolder = async (name: string, description: string, parentId: string | null) => {
    const tempId = `folder-${idSeq.current++}`;
    const optimistic: KnowledgeFolder = {
      id: tempId,
      name,
      description: description || undefined,
      parentId,
      updatedAt: "Just now",
    };
    setFolders((prev) => [optimistic, ...prev]);
    handleSelectKnowledge({ kind: "folder", folderId: tempId });

    try {
      const res = await fetch("/api/knowledge/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description: description || null,
          parentId,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          folder?: {
            id: string;
            name: string;
            description: string | null;
            parent_id: string | null;
          };
        };
        if (data.folder) {
          const saved = data.folder;
          setFolders((prev) =>
            prev.map((f) =>
              f.id === tempId
                ? {
                    id: saved.id,
                    name: saved.name,
                    description: saved.description ?? undefined,
                    parentId: saved.parent_id,
                    updatedAt: "Just now",
                  }
                : f
            )
          );
          handleSelectKnowledge({ kind: "folder", folderId: saved.id });
        }
      }
    } catch {
      // Optimistic fallback kept
    }
  };

  const handleCreatePage = async (title: string, folderId: string) => {
    const pageId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `page-${idSeq.current++}`;
    const optimistic: KnowledgePage = {
      id: pageId,
      title,
      folderId,
      updatedAt: "Just now",
      updatedOrder: 0,
      starred: false,
      excerpt: "",
      content: "",
      icon: null,
      coverUrl: null,
    };
    setPages((prev) => [optimistic, ...prev.map((p) => ({ ...p, updatedOrder: p.updatedOrder + 1 }))]);
    handleSelectKnowledge({ kind: "page", pageId });

    try {
      const res = await fetch("/api/knowledge/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: pageId,
          title,
          folderId: folderId || null,
          content: "",
          excerpt: "",
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          page?: {
            id: string;
            title: string;
            folder_id: string | null;
            excerpt: string;
            content: string;
            starred: boolean;
          };
        };
        if (data.page) {
          const saved = data.page;
          setPages((prev) =>
            prev.map((p) =>
              p.id === pageId
                ? {
                    ...p,
                    id: saved.id,
                    title: saved.title,
                    folderId: saved.folder_id ?? "",
                    updatedAt: "Just now",
                    updatedOrder: 0,
                    starred: saved.starred,
                  }
                : p
            )
          );
          if (saved.id !== pageId) {
            handleSelectKnowledge({ kind: "page", pageId: saved.id });
          }
        }
      }
    } catch {
      // Optimistic fallback kept
    }
  };

  const handleHydratePageContent = useCallback((pageId: string, content: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId && p.content === undefined ? { ...p, content } : p))
    );
  }, []);

  const handleSavePageContent = useCallback(
    async (
      pageId: string,
      updates: { title?: string; content?: string; excerpt?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                ...(updates.title !== undefined ? { title: updates.title } : {}),
                ...(updates.content !== undefined ? { content: updates.content } : {}),
                ...(updates.excerpt !== undefined ? { excerpt: updates.excerpt } : {}),
                updatedAt: "Just now",
              }
            : p
        )
      );

      try {
        const res = await fetch(`/api/knowledge/pages/${pageId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updates),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
          return { ok: false, error: errBody?.error || `Save failed (${res.status})` };
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Network error while saving",
        };
      }
    },
    []
  );

  const handleRename = (kind: "folder" | "page", id: string, newName: string) => {
    if (kind === "folder") {
      setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name: newName } : f)));
      void fetch(`/api/knowledge/folders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName }),
      }).catch(() => {});
    } else {
      setPages((prev) => prev.map((p) => (p.id === id ? { ...p, title: newName } : p)));
      void fetch(`/api/knowledge/pages/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newName }),
      }).catch(() => {});
    }
  };

  const handleMovePage = (pageId: string, targetFolderId: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, folderId: targetFolderId, updatedAt: "Just now" } : p))
    );
    void fetch(`/api/knowledge/pages/${pageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderId: targetFolderId || null }),
    }).catch(() => {});
  };

  const handleToggleStar = (pageId: string) => {
    const target = pages.find((p) => p.id === pageId);
    const nextStarred = target ? !target.starred : true;
    setPages((prev) => prev.map((p) => (p.id === pageId ? { ...p, starred: nextStarred } : p)));
    void fetch(`/api/knowledge/pages/${pageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: nextStarred }),
    }).catch(() => {});
  };

  const handleDeleteFolder = (folderId: string) => {
    const toRemove = new Set<string>([folderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
          toRemove.add(f.id);
          added = true;
        }
      }
    }
    const target = folderMap.get(folderId);
    setFolders((prev) => prev.filter((f) => !toRemove.has(f.id)));
    setPages((prev) => prev.filter((p) => !toRemove.has(p.folderId)));
    if (
      knowledgeLocation.kind === "folder" &&
      toRemove.has(knowledgeLocation.folderId)
    ) {
      if (target?.parentId) {
        setKnowledgeLocation({ kind: "folder", folderId: target.parentId });
      } else {
        setKnowledgeLocation({ kind: "root" });
      }
    }
    void fetch(`/api/knowledge/folders/${folderId}`, { method: "DELETE" }).catch(() => {});
  };

  const handleDeletePage = (pageId: string) => {
    const page = pages.find((p) => p.id === pageId);
    setPages((prev) => prev.filter((p) => p.id !== pageId));
    if (knowledgeLocation.kind === "page" && knowledgeLocation.pageId === pageId) {
      setKnowledgeLocation(
        page ? { kind: "folder", folderId: page.folderId } : { kind: "root" }
      );
    }
    void fetch(`/api/knowledge/pages/${pageId}`, { method: "DELETE" }).catch(() => {});
  };

  const effectiveKeybinds = useMemo(
    () => ({ ...DEFAULT_KEYBINDS, ...(currentUser.metadata?.keybinds ?? {}) }),
    [currentUser.metadata?.keybinds]
  );

  useEffect(() => {
    function isTypingTarget(target: EventTarget | null) {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName?.toLowerCase();
      return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Alt") {
        setAltHeld(true);
      }

      if (matchesCombo(e, effectiveKeybinds.commandPalette)) {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }

      if (matchesCombo(e, effectiveKeybinds.toggleSidebar)) {
        e.preventDefault();
        setSidebarCollapsed((c) => !c);
        return;
      }

      if (
        matchesCombo(e, effectiveKeybinds.openSettings) ||
        (!isTypingTarget(e.target) && matchesCombo(e, effectiveKeybinds.jumpSettings))
      ) {
        e.preventDefault();
        setAltHeld(false);
        handleSelectView(activeView === "settings" ? previousViewRef.current : "settings");
        return;
      }

      if (!isTypingTarget(e.target)) {
        for (const [bindId, combo] of Object.entries(effectiveKeybinds)) {
          if (!bindId.startsWith("nav_")) continue;
          if (matchesCombo(e, combo)) {
            const targetView = bindId.slice(4) as DashboardViewId;
            e.preventDefault();
            setAltHeld(false);
            handleSelectView(targetView);
            return;
          }
        }
      }
    }

    function handleKeyUp(e: KeyboardEvent) {
      if (e.key === "Alt") {
        setAltHeld(false);
      }
    }

    function handleBlur() {
      setAltHeld(false);
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [effectiveKeybinds, activeView, handleSelectView]);

  return (
    <NotificationProvider
      inboxItems={inboxItems}
      onUpdateInboxItems={setInboxItems}
      onNavigateView={(v) => handleSelectView(v)}
    >
    <div className="kogsync-glass-backdrop relative flex h-screen w-full overflow-hidden bg-canvas text-fg-default">
      {activeView === "settings" ? (
        <SettingsHealthView
          user={currentUser}
          workspace={currentWorkspace}
          membership={membership}
          workspaceError={workspaceError}
          onBack={() => handleSelectView(previousViewRef.current)}
          onUserUpdated={setCurrentUser}
          onWorkspaceUpdated={setCurrentWorkspace}
        />
      ) : (
        <>
          {/* Seamless Left Sidebar sitting directly in the deep obsidian outer frame */}
          <div className="hidden md:flex h-full">
        <VelaSidebar
          activeView={activeView}
          onSelectView={handleSelectView}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onOpenCommandPalette={() => setCommandOpen(true)}
          altHeld={altHeld}
          user={currentUser}
          workspace={currentWorkspace}
          membership={membership}
          inboxUnreadCount={inboxUnreadCount}
          invoicesCount={invoicesCount}
          visibleModules={visibleModules}
        />
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          className="kogsync-scrim-enter fixed inset-0 z-40 flex bg-black/60 md:hidden p-2"
          onClick={() => setMobileMenuOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setMobileMenuOpen(false);
          }}
        >
          <div className="kogsync-drawer-enter h-full rounded-2xl border border-border-subtle bg-canvas overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <VelaSidebar
              activeView={activeView}
              onSelectView={(v) => {
                handleSelectView(v);
                setMobileMenuOpen(false);
              }}
              collapsed={false}
              onToggleCollapse={() => setMobileMenuOpen(false)}
              onOpenCommandPalette={() => {
                setMobileMenuOpen(false);
                setCommandOpen(true);
              }}
              user={currentUser}
              workspace={currentWorkspace}
              membership={membership}
              inboxUnreadCount={inboxUnreadCount}
              invoicesCount={invoicesCount}
              visibleModules={visibleModules}
            />
          </div>
        </div>
      )}

      {/* Inset Rounded Page Container (Comfortable Margins) */}
      <div
        className={`flex flex-1 min-w-0 h-full ${
          activeView === "emails" ? "p-1 md:p-1.5 md:pl-0" : "p-2 md:p-2.5 md:pl-0"
        }`}
      >
        <main className="relative flex flex-1 flex-col min-w-0 h-full rounded-[14px] border border-border-subtle bg-surface/40 dark:bg-white/[0.018] overflow-hidden">
          <TopBar
            activeView={activeView}
            activeSubTab={activeSubTab}
            onSelectSubTab={setActiveSubTab}
            onSelectView={handleSelectView}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onOpenCommandPalette={() => setCommandOpen(true)}
            breadcrumbs={knowledgeBreadcrumbs}
            editMode={overviewEditMode}
            onToggleEditMode={() => setOverviewEditMode((m) => !m)}
            overviewRange={overviewRange}
            onChangeOverviewRange={setOverviewRange}
            onRefreshOverview={() => setOverviewRefreshTick((t) => t + 1)}
            overviewTabs={overviewTabs}
            onAddOverviewTab={(label) => {
              const id = `tab-${Date.now()}`;
              setOverviewTabs((prev) => [...prev, { id, label }]);
              setActiveSubTab(id);
            }}
            onRenameOverviewTab={(id, label) =>
              setOverviewTabs((prev) =>
                prev.map((t) => (t.id === id ? { ...t, label } : t))
              )
            }
            onDeleteOverviewTab={(id) => {
              setOverviewTabs((prev) => {
                if (prev.length <= 1) return prev;
                const next = prev.filter((t) => t.id !== id);
                if (activeSubTab === id) {
                  setActiveSubTab(next[0].id);
                }
                return next;
              });
            }}
          />

          <SmoothScrollProvider
            data-edge-to-edge={
              activeView === "emails" || activeView === "calendar" ? "true" : undefined
            }
            className={`relative flex-1 min-h-0 ${
              activeView === "emails" || activeView === "calendar"
                ? "overflow-hidden"
                : "overflow-y-auto"
            }`}
          >
            <TabTransition
              transitionKey={
                activeView === "dashboard" || activeView === "analytics"
                  ? `${activeView}-${activeSubTab}`
                  : activeView
              }
              className="h-full"
            >
            {activeView === "ask" && (
              <AskHomeView
                workspace={workspace}
                visibleModules={visibleModules}
                onSelectView={handleSelectView}
              />
            )}

            {(activeView === "dashboard" || activeView === "analytics" || activeView === "inbox") && (
              <AnalyticsView
                workspace={workspace}
                workspaceError={workspaceError}
                activeSubTab={activeSubTab}
                editMode={overviewEditMode}
                range={overviewRange}
                refreshTick={overviewRefreshTick}
                onExitEditMode={() => setOverviewEditMode(false)}
                overviewTabs={overviewTabs}
                onSelectView={(v) => handleSelectView(v)}
              />
            )}

            {activeView === "emails" && (
              <React.Suspense
                fallback={
                  <div className="mx-auto w-[90%] max-w-6xl py-6 space-y-3">
                    <IndeterminateBar />
                    <ShimmerSkeleton className="h-40 rounded-2xl border border-border-subtle bg-surface" />
                  </div>
                }
              >
                <EmailsView />
              </React.Suspense>
            )}

            {activeView === "calendar" && (
              <React.Suspense
                fallback={
                  <div className="mx-auto w-[90%] max-w-6xl py-6 space-y-3">
                    <IndeterminateBar />
                    <ShimmerSkeleton className="h-40 rounded-2xl border border-border-subtle bg-surface" />
                  </div>
                }
              >
                <CalendarView workingSchedule={currentUser.metadata?.working_schedule} />
              </React.Suspense>
            )}

            {activeView === "notes" && (
              <KnowledgeBrowserView
                location={knowledgeLocation}
                folders={folders}
                pages={pages}
                onNavigate={handleSelectKnowledge}
                onOpenCommandPalette={() => setCommandOpen(true)}
                onToggleStar={handleToggleStar}
                onOpenCreateFolder={(parentId) =>
                  setKnowledgeModal({ type: "create-folder", parentId })
                }
                onOpenCreatePage={(folderId) =>
                  void handleCreatePage("Untitled", folderId)
                }
                onOpenRename={(target) =>
                  setKnowledgeModal({
                    type: "rename",
                    kind: target.kind,
                    id: target.id,
                    currentName: target.currentName,
                  })
                }
                onOpenMovePage={(pageId) => {
                  const p = pages.find((x) => x.id === pageId);
                  if (p) {
                    setKnowledgeModal({
                      type: "move-page",
                      pageId,
                      currentFolderId: p.folderId,
                    });
                  }
                }}
                onDeleteFolder={handleDeleteFolder}
                onDeletePage={handleDeletePage}
                onSavePageContent={handleSavePageContent}
                onHydratePageContent={handleHydratePageContent}
                onUpdatePageMeta={(pageId, patch) =>
                  setPages((prev) =>
                    prev.map((p) => (p.id === pageId ? { ...p, ...patch } : p))
                  )
                }
              />
            )}

            {activeView === "tasks" && <TasksView />}

            {activeView === "whiteboards" && (
              <WhiteboardsWorkspace
                currentUserId={currentUser.id}
                userInitials={currentUser.initials}
                initialUiPreferences={currentUser.metadata?.whiteboard_preferences}
              />
            )}

            {activeView === "meetings" && (
              <ModuleShellPlaceholder
                title="Meetings & Notes"
                description="Sync meeting records, transcripts, and contextual action points."
                icon={Calendar}
                onBackHome={() => handleSelectView("dashboard")}
              />
            )}

            {activeView === "documents" && (
              <ModuleShellPlaceholder
                title="Company Documents"
                description="Repository of official documents, specifications, and project assets."
                icon={FileText}
                onBackHome={() => handleSelectView("dashboard")}
              />
            )}

            {activeView === "contracts" && (
              <ModuleShellPlaceholder
                title="Contracts & Agreements"
                description="Managed contracts, NDAs, and project agreements indexed for reference."
                icon={FileCheck2}
                onBackHome={() => handleSelectView("dashboard")}
              />
            )}

            {activeView === "workflows" && (
              <ModuleShellPlaceholder
                title="Company Workflows"
                description="Documented development, research, and operating workflows."
                icon={GitFork}
                onBackHome={() => handleSelectView("dashboard")}
              />
            )}

            {activeView === "memory" && (
              <ModuleShellPlaceholder
                title="Memory Graph"
                description="Interactive visual knowledge graph and semantic memory explorer."
                icon={BookOpen}
                onBackHome={() => handleSelectView("ask")}
              />
            )}

            {activeView === "collections" && (
              <ModuleShellPlaceholder
                title="Knowledge Collections"
                description="Curated context bundles organized for specific projects or autonomous tasks."
                icon={FolderKanban}
                onBackHome={() => handleSelectView("ask")}
              />
            )}

            {activeView === "automations" && (
              <ModuleShellPlaceholder
                title="Automations & Triggers"
                description="Scheduled sync runs, periodic drift checks, and event hooks."
                icon={Zap}
                onBackHome={() => handleSelectView("dashboard")}
              />
            )}

            {activeView === "invoices" && (
              visibleModules && visibleModules.invoices === false ? (
                <div className="mx-auto w-[90%] max-w-2xl py-16">
                  <div className="surface-card rounded-2xl border border-border-subtle p-8 text-center space-y-3">
                    <Receipt className="h-8 w-8 mx-auto text-fg-subtle" />
                    <h2 className="text-base font-semibold text-fg-default">
                      Access Restricted
                    </h2>
                    <p className="text-xs text-fg-subtle">
                      Your workspace role does not include access to Finance &amp; Invoices.
                    </p>
                    <Button variant="secondary" size="sm" onClick={() => handleSelectView("dashboard")}>
                      Back to Overview
                    </Button>
                  </div>
                </div>
              ) : (
                <FinanceView onCountChange={setInvoicesCount} />
              )
            )}
            </TabTransition>
          </SmoothScrollProvider>
        </main>
      </div>
        </>
      )}

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onSelectView={handleSelectView}
        folders={folders}
        pages={pages}
        onSelectKnowledge={handleSelectKnowledge}
      />

      <KnowledgeModals
        modal={knowledgeModal}
        folders={folders}
        onClose={() => setKnowledgeModal(null)}
        onCreateFolder={handleCreateFolder}
        onCreatePage={handleCreatePage}
        onRename={handleRename}
        onMovePage={handleMovePage}
      />
    </div>
    </NotificationProvider>
  );
}
