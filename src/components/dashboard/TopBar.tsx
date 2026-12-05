"use client";

import React from "react";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Calendar,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronRight,
  FileCheck2,
  FileText,
  Folder,
  FolderKanban,
  GitFork,
  Inbox,
  LayoutDashboard,
  Mail,
  Menu,
  MoreHorizontal,
  Orbit,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Tv,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DashboardSubTab, DashboardViewId, OverviewTab } from "./types";

export interface TopBarBreadcrumb {
  id: string;
  label: string;
  onClick?: () => void;
}

interface TopBarProps {
  activeView: DashboardViewId;
  activeSubTab: DashboardSubTab;
  onSelectSubTab: (tab: DashboardSubTab) => void;
  onSelectView: (view: DashboardViewId) => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  breadcrumbs?: TopBarBreadcrumb[];
  editMode?: boolean;
  onToggleEditMode?: () => void;
  overviewRange?: "1D" | "7D" | "30D" | "90D" | "1Y" | "3M" | "6M" | "12M";
  onChangeOverviewRange?: (range: "1D" | "7D" | "30D" | "90D" | "1Y") => void;
  onRefreshOverview?: () => void;
  overviewTabs?: OverviewTab[];
  onAddOverviewTab?: (label: string) => void;
  onRenameOverviewTab?: (id: string, label: string) => void;
  onDeleteOverviewTab?: (id: string) => void;
}

const VIEW_META: Record<
  DashboardViewId,
  { section: string; title: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }
> = {
  dashboard: { section: "Primary", title: "Overview", icon: LayoutDashboard },
  ask: { section: "Primary", title: "KogAI", icon: Orbit },
  inbox: { section: "Primary", title: "Inbox", icon: Inbox },
  emails: { section: "Primary", title: "Emails", icon: Mail },
  calendar: { section: "Your Space", title: "Calendar", icon: CalendarDays },
  notes: { section: "Your Space", title: "Notes & Docs", icon: FileText },
  tasks: { section: "Your Space", title: "Tasks", icon: CheckSquare },
  whiteboards: { section: "Your Space", title: "Whiteboards", icon: Tv },
  meetings: { section: "Your Space", title: "Meetings", icon: Calendar },
  documents: { section: "Company", title: "Documents", icon: FileText },
  contracts: { section: "Company", title: "Contracts", icon: FileCheck2 },
  collections: { section: "Company", title: "Collections", icon: FolderKanban },
  workflows: { section: "Company", title: "Workflows", icon: GitFork },
  memory: { section: "Company", title: "Memory Graph", icon: BookOpen },
  automations: { section: "Finance & Ops", title: "Automations", icon: Zap },
  analytics: { section: "Finance & Ops", title: "Analytics", icon: Activity },
  invoices: { section: "Finance & Ops", title: "Invoices", icon: Receipt },
  settings: { section: "Utility", title: "Settings", icon: Settings },
};

const SUB_TABS_BY_VIEW: Partial<
  Record<
    DashboardViewId,
    { id: DashboardSubTab; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }[]
  >
> = {
  dashboard: [{ id: "overview", label: "Overview", icon: LayoutDashboard }],
};

export function TopBar({
  activeView,
  activeSubTab,
  onSelectSubTab,
  onSelectView,
  onOpenMobileMenu,
  breadcrumbs,
  editMode = false,
  onToggleEditMode,
  overviewRange = "30D",
  onChangeOverviewRange,
  onRefreshOverview,
  overviewTabs,
  onAddOverviewTab,
  onRenameOverviewTab,
  onDeleteOverviewTab,
}: TopBarProps) {
  const [renamingTab, setRenamingTab] = React.useState<string | null>(null);
  const [draftLabel, setDraftLabel] = React.useState("");
  const [addingTab, setAddingTab] = React.useState(false);
  const [newTabLabel, setNewTabLabel] = React.useState("");

  const meta = VIEW_META[activeView] ?? VIEW_META.dashboard;
  const MetaIcon = meta.icon;
  const hasBreadcrumbs = Boolean(breadcrumbs && breadcrumbs.length > 0);
  const isOverviewFamily = activeView === "dashboard" || activeView === "analytics";
  const rawSubTabs = hasBreadcrumbs ? [] : SUB_TABS_BY_VIEW[activeView] || [];
  const subTabs =
    isOverviewFamily && overviewTabs && !hasBreadcrumbs
      ? overviewTabs.map((t) => ({
          id: t.id as DashboardSubTab,
          label: t.label,
          icon: LayoutDashboard,
        }))
      : rawSubTabs;
  const activeTabLabel = subTabs.find((t) => t.id === activeSubTab)?.label || meta.title;
  const showSubBar =
    subTabs.length > 0 && (!isOverviewFamily || subTabs.length > 1 || editMode);

  const renderBreadcrumbs = () => {
    if (!breadcrumbs || breadcrumbs.length === 0) return null;
    const first = breadcrumbs[0];
    const last = breadcrumbs[breadcrumbs.length - 1];
    const parent = breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : null;
    const middle = breadcrumbs.length > 3 ? breadcrumbs.slice(1, -2) : [];
    const visibleTail = breadcrumbs.length > 3 ? breadcrumbs.slice(-2) : breadcrumbs.slice(1);

    return (
      <>
        {/* Mobile compact breadcrumb: <- Parent / Current */}
        <div className="flex sm:hidden items-center gap-1.5 text-[13px] min-w-0">
          {parent?.onClick ? (
            <button
              type="button"
              onClick={parent.onClick}
              aria-label={`Back to ${parent.label}`}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
            >
              <ArrowLeft strokeWidth={1.5} className="h-3.5 w-3.5" />
            </button>
          ) : (
            <MetaIcon strokeWidth={1.5} className="h-4 w-4 shrink-0 text-fg-subtle" />
          )}
          <span className="truncate font-semibold text-fg-default">{last.label}</span>
        </div>

        {/* Desktop full/collapsed breadcrumb */}
        <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1 text-[13px] min-w-0">
          <button
            type="button"
            onClick={first.onClick}
            disabled={!first.onClick}
            className={`inline-flex items-center gap-2 truncate max-w-[180px] rounded-md py-0.5 transition ${
              breadcrumbs.length === 1
                ? "font-semibold text-fg-default cursor-default"
                : "px-1.5 text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
            }`}
          >
            <MetaIcon strokeWidth={1.5} className="h-4 w-4 shrink-0 text-fg-subtle" />
            <span className="truncate">{first.label}</span>
          </button>

          {middle.length > 0 && (
            <>
              <ChevronRight strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Show parent folders"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-fg-default transition cursor-pointer"
                  >
                    <MoreHorizontal strokeWidth={1.5} className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {middle.map((seg) => (
                    <DropdownMenuItem key={seg.id} onClick={seg.onClick}>
                      <Folder strokeWidth={1.5} className="h-3.5 w-3.5" />
                      <span>{seg.label}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}

          {visibleTail.map((seg, idx) => {
            const isLast = idx === visibleTail.length - 1;
            return (
              <React.Fragment key={seg.id}>
                <ChevronRight strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                <button
                  type="button"
                  onClick={isLast ? undefined : seg.onClick}
                  disabled={isLast || !seg.onClick}
                  aria-current={isLast ? "page" : undefined}
                  className={`truncate max-w-[180px] rounded-md px-1.5 py-0.5 transition ${
                    isLast
                      ? "font-semibold text-fg-default cursor-default"
                      : "text-fg-muted hover:bg-elevated hover:text-fg-default cursor-pointer"
                  }`}
                >
                  {seg.label}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      </>
    );
  };

  return (
    <header className="shrink-0 border-b border-border-subtle bg-transparent">
      {/* Primary Top Row */}
      <div
        className={`flex items-center justify-between px-5 md:px-6 ${
          activeView === "emails" ? "h-10" : "h-12"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            onClick={onOpenMobileMenu}
            aria-label="Open menu"
            className="flex md:hidden"
          >
            <Menu strokeWidth={1.5} />
          </Button>

          {hasBreadcrumbs ? (
            renderBreadcrumbs()
          ) : (
            <div className="flex items-center gap-2 text-[13px]">
              <MetaIcon strokeWidth={1.5} className="h-4 w-4 text-fg-subtle" />
              <span className="font-semibold text-fg-default">{activeTabLabel}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isOverviewFamily && !showSubBar && onChangeOverviewRange && (
            <div className="hidden sm:flex items-center gap-1.5 mr-1">
              <div className="flex items-center gap-0.5 rounded-lg border border-border-subtle bg-elevated p-0.5 text-[11px]">
                {(["1D", "7D", "30D", "90D", "1Y"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onChangeOverviewRange(r)}
                    className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                      overviewRange === r
                        ? "bg-surface text-fg-default shadow-xs"
                        : "text-fg-subtle hover:text-fg-default"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              {onRefreshOverview && (
                <button
                  type="button"
                  onClick={onRefreshOverview}
                  title="Refresh live data"
                  aria-label="Refresh live data"
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-fg-muted hover:text-fg-default transition cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
          {isOverviewFamily && onToggleEditMode && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setRenamingTab(null);
                onToggleEditMode();
              }}
              className={
                editMode
                  ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary hover:bg-brand-primary/20"
                  : "text-fg-muted hover:text-fg-default"
              }
            >
              {editMode ? (
                <>
                  <Check strokeWidth={1.75} />
                  <span>Done</span>
                </>
              ) : (
                <>
                  <Pencil strokeWidth={1.5} />
                  <span>Edit mode</span>
                </>
              )}
            </Button>
          )}
          {activeView !== "ask" && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onSelectView("ask")}
            >
              <Orbit strokeWidth={1.5} className="text-brand-primary" />
              <span>Ask KogAI</span>
            </Button>
          )}
        </div>
      </div>

      {/* Sub-navigation Bar (shown when multiple tabs exist or in Edit mode) */}
      {showSubBar && (
        <div className="flex items-center justify-between border-t border-border-subtle px-5 md:px-6 py-1.5 overflow-x-auto">
          <div className="flex items-center gap-1">
            {subTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeSubTab === tab.id;
              const isRenaming = isOverviewFamily && editMode && renamingTab === tab.id;

              if (isRenaming) {
                return (
                  <form
                    key={tab.id}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = draftLabel.trim();
                      if (trimmed && onRenameOverviewTab) {
                        onRenameOverviewTab(tab.id as "overview" | "sync" | "queries", trimmed);
                      }
                      setRenamingTab(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-brand-primary/50 bg-elevated px-2 py-0.5"
                  >
                    <Icon strokeWidth={1.5} className="h-3.5 w-3.5 text-brand-primary" />
                    <input
                      autoFocus
                      type="text"
                      value={draftLabel}
                      onChange={(e) => setDraftLabel(e.target.value)}
                      onBlur={() => {
                        const trimmed = draftLabel.trim();
                        if (trimmed && onRenameOverviewTab) {
                          onRenameOverviewTab(tab.id as "overview" | "sync" | "queries", trimmed);
                        }
                        setRenamingTab(null);
                      }}
                      className="w-24 bg-transparent text-[13px] font-medium text-fg-default focus:outline-none"
                    />
                  </form>
                );
              }

              return (
                <div key={tab.id} className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => onSelectSubTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-medium whitespace-nowrap transition cursor-pointer ${
                      active
                        ? "bg-elevated text-fg-default border border-border-subtle shadow-xs"
                        : "text-fg-muted hover:bg-elevated/50 hover:text-fg-default border border-transparent"
                    }`}
                  >
                    <Icon
                      strokeWidth={1.5}
                      className={`h-3.5 w-3.5 ${active ? "text-brand-primary" : "text-fg-subtle"}`}
                    />
                    <span>{tab.label}</span>
                  </button>
                  {isOverviewFamily && editMode && active && onRenameOverviewTab && (
                    <button
                      type="button"
                      title={`Rename "${tab.label}"`}
                      onClick={() => {
                        setRenamingTab(tab.id);
                        setDraftLabel(tab.label);
                      }}
                      className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
                    >
                      <Pencil strokeWidth={1.5} className="h-3 w-3" />
                    </button>
                  )}
                  {isOverviewFamily && editMode && subTabs.length > 1 && onDeleteOverviewTab && (
                    <HoldButton
                      type="button"
                      title={`Hold to remove "${tab.label}"`}
                      aria-label={`Remove "${tab.label}"`}
                      onConfirm={() => onDeleteOverviewTab(tab.id)}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-rose-500 cursor-pointer"
                    >
                      <X strokeWidth={1.5} className="h-3 w-3" />
                    </HoldButton>
                  )}
                </div>
              );
            })}

            {isOverviewFamily && editMode && onAddOverviewTab && (
              addingTab ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = newTabLabel.trim();
                    if (trimmed) {
                      onAddOverviewTab(trimmed);
                    }
                    setNewTabLabel("");
                    setAddingTab(false);
                  }}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg border border-brand-primary/50 bg-elevated px-2 py-0.5"
                >
                  <input
                    autoFocus
                    type="text"
                    value={newTabLabel}
                    onChange={(e) => setNewTabLabel(e.target.value)}
                    placeholder="Category name..."
                    onBlur={() => {
                      const trimmed = newTabLabel.trim();
                      if (trimmed) {
                        onAddOverviewTab(trimmed);
                      }
                      setNewTabLabel("");
                      setAddingTab(false);
                    }}
                    className="w-28 bg-transparent text-[12px] text-fg-default placeholder:text-fg-subtle focus:outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingTab(true)}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg border border-dashed border-border-subtle px-2 py-1 text-[12px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default transition cursor-pointer"
                >
                  <Plus strokeWidth={1.5} className="h-3 w-3" />
                  <span>Add category</span>
                </button>
              )
            )}
          </div>

          {isOverviewFamily && onChangeOverviewRange && (
            <div className="flex items-center gap-1.5 shrink-0 ml-3">
              <div className="flex items-center gap-0.5 rounded-lg border border-border-subtle bg-elevated p-0.5 text-[11px]">
                {(["1D", "7D", "30D", "90D", "1Y"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onChangeOverviewRange(r)}
                    className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                      overviewRange === r
                        ? "bg-surface text-fg-default shadow-xs"
                        : "text-fg-subtle hover:text-fg-default"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              {onRefreshOverview && (
                <button
                  type="button"
                  onClick={onRefreshOverview}
                  title="Refresh live data"
                  aria-label="Refresh live data"
                  className="flex h-6.5 w-6.5 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-fg-muted hover:text-fg-default transition cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
