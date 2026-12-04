"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Activity,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Command,
  FileCheck2,
  FileText,
  GitFork,
  HelpCircle,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Mail,
  MoreHorizontal,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Search,
  Settings,
  Tv,
  User as UserIcon,
  Zap,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { HoldButton } from "@/components/ui/hold-button";
import { SidebarNotificationDock } from "@/components/notifications/SidebarNotificationDock";
import { logoutAction } from "@/lib/auth/actions";
import { getAvatarGradient } from "@/lib/avatar-presets";
import {
  DEFAULT_KEYBINDS,
  detectClientPlatform,
  formatComboParts,
  getPlatformShortcutInfo,
  type ClientPlatform,
} from "@/lib/platform";
import type { DashboardUser, DashboardViewId, PresenceStatus } from "./types";
import type { Workspace, WorkspaceMembership } from "@/types/database";

interface VelaSidebarProps {
  activeView: DashboardViewId;
  onSelectView: (view: DashboardViewId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenCommandPalette: () => void;
  altHeld?: boolean;
  user: DashboardUser;
  workspace: Workspace | null;
  membership: WorkspaceMembership | null;
  inboxUnreadCount?: number;
  tasksCount?: number;
  invoicesCount?: number;
  visibleModules?: Record<string, boolean>;
}

interface NavItem {
  id: DashboardViewId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badge?: string;
}

export function VelaSidebar({
  activeView,
  onSelectView,
  collapsed,
  onToggleCollapse,
  onOpenCommandPalette,
  altHeld = false,
  user,
  workspace,
  membership,
  invoicesCount = 0,
  visibleModules,
}: VelaSidebarProps) {
  const { theme } = useTheme();
  const [platform, setPlatform] = useState<ClientPlatform>("windows");
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [presence, setPresence] = useState<PresenceStatus>("online");

  const [knowledgeOpen, setKnowledgeOpen] = useState(true);
  const [yourSpaceOpen, setYourSpaceOpen] = useState(true);
  const [workspaceOpen, setWorkspaceOpen] = useState(true);
  const [operationsOpen, setOperationsOpen] = useState(true);

  const wsMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPlatform(detectClientPlatform());
  }, []);

  const platformInfo = getPlatformShortcutInfo(platform);
  const effectiveKeybinds = {
    ...DEFAULT_KEYBINDS,
    ...(user.metadata?.keybinds ?? {}),
  };
  const searchKeyParts = formatComboParts(
    effectiveKeybinds.commandPalette || "mod+k",
    platformInfo
  );

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (wsMenuRef.current && !wsMenuRef.current.contains(e.target as Node)) {
        setWorkspaceMenuOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const avatarGradient = getAvatarGradient(user.avatarPreset);
  const visibleSections = user.metadata?.sidebar_sections;
  const showKnowledge = visibleSections?.knowledge ?? true;
  const showYourSpace = visibleSections?.yourSpace ?? true;
  const showCompany = visibleSections?.company ?? true;
  const showFinance = visibleSections?.finance ?? true;

  const logoSrc =
    theme === "dark"
      ? "/official-logos/KogSync_mark_white_64.webp"
      : "/official-logos/KogSync_mark_64.webp";

  const workspaceName = workspace?.name || "Personal Workspace";

  const statusColor =
    presence === "online"
      ? "bg-emerald-500"
      : presence === "away"
        ? "bg-amber-500"
        : "bg-rose-500";

  // Section 1: Pinned / Core
  const primaryItems: NavItem[] = [
    { id: "ask", label: "KogAI", icon: Orbit },
    { id: "dashboard", label: "Overview", icon: LayoutDashboard },
  ];

  // Section 2: Your Space (Calendar, Pages, Emails, Whiteboards)
  const yourSpaceItems: NavItem[] = (
    [
      { id: "calendar", label: "Calendar", icon: CalendarDays },
      { id: "notes", label: "Pages", icon: FileText },
      { id: "emails", label: "Emails", icon: Mail },
      { id: "whiteboards", label: "Whiteboards", icon: Tv },
    ] as NavItem[]
  ).filter((item) => visibleModules?.[item.id] ?? true);

  // Section 3: Workspace / Company (Documents, Contracts, Workflows)
  const workspaceItems: NavItem[] = (
    [
      { id: "documents", label: "Documents", icon: FileText },
      { id: "contracts", label: "Contracts", icon: FileCheck2 },
      { id: "workflows", label: "Workflows", icon: GitFork },
    ] as NavItem[]
  ).filter((item) => visibleModules?.[item.id] ?? true);

  // Section 4: Operations & System (Automations, Analytics, Invoices)
  const operationItems: NavItem[] = (
    [
      { id: "automations", label: "Automations", icon: Zap },
      { id: "analytics", label: "Analytics", icon: Activity },
      {
        id: "invoices",
        label: "Invoices",
        icon: Receipt,
        badge: invoicesCount > 0 ? String(invoicesCount) : undefined,
      },
    ] as NavItem[]
  ).filter((item) => visibleModules?.[item.id] ?? true);

  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = activeView === item.id;
    const combo = effectiveKeybinds[`nav_${item.id}`];
    const comboParts = combo ? formatComboParts(combo, platformInfo) : null;
    const compactKey = comboParts ? comboParts[comboParts.length - 1] : null;

    return (
      <button
        key={item.id}
        type="button"
        aria-current={isActive ? "page" : undefined}
        onClick={() => onSelectView(item.id)}
        title={collapsed ? item.label : undefined}
        className={`relative group flex w-full items-center rounded-lg border text-[13px] font-medium cursor-pointer ${
          collapsed ? "justify-center h-9 w-9 mx-auto" : "justify-between px-2.5 py-1.5"
        } ${
          isActive
            ? "kogsync-nav-active text-fg-default font-semibold"
            : "border-transparent text-fg-muted hover:bg-fg-default/[0.04] hover:text-fg-default"
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            strokeWidth={1.5}
            className={`h-4 w-4 shrink-0 transition-colors ${
              isActive
                ? "text-fg-default"
                : "text-fg-subtle group-hover:text-fg-default"
            }`}
          />
          {!collapsed && <span className="truncate">{item.label}</span>}
        </span>

        {altHeld && comboParts ? (
          collapsed ? (
            <kbd className="pointer-events-none absolute -right-1 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded border border-emerald-400/40 bg-[#101216] px-1 font-mono text-[8px] font-semibold leading-none text-emerald-300 shadow-sm">
              {compactKey}
            </kbd>
          ) : (
            <kbd className="pointer-events-none inline-flex h-4 items-center font-mono tabular-nums leading-none rounded border border-white/15 bg-[#14161b] px-1 text-[9px] font-medium text-fg-muted shrink-0">
              {platformInfo.isApple ? comboParts.join("") : comboParts.join("+")}
            </kbd>
          )
        ) : (
          !collapsed &&
          item.badge && (
            <span className="font-mono tabular-nums rounded-md bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-fg-subtle">
              {item.badge}
            </span>
          )
        )}
      </button>
    );
  };

  return (
    <aside
      aria-label="Workspace Navigation"
      className={`relative z-30 flex flex-col shrink-0 bg-transparent transition-[width] duration-150 ease-out select-none ${
        collapsed ? "w-[56px] items-center py-2.5 px-1.5" : "w-[220px] py-2.5 px-2.5"
      }`}
    >
      {/* Top: Workspace Switcher + Collapse Toggle */}
      <div
        ref={wsMenuRef}
        className={`relative flex items-center ${
          collapsed ? "flex-col gap-2 w-full mb-2.5" : "h-12 justify-between gap-1 mb-1.5"
        }`}
      >
        <button
          type="button"
          onClick={() => setWorkspaceMenuOpen((v) => !v)}
          className={`group flex items-center gap-2 rounded-lg transition cursor-pointer ${
            collapsed
              ? "p-1.5 justify-center hover:bg-white/[0.05]"
              : "flex-1 min-w-0 px-2 py-1.5 hover:bg-white/[0.05]"
          }`}
          title={workspaceName}
        >
          <div className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface overflow-hidden">
            <Image
              src={logoSrc}
              alt="KogSync"
              width={16}
              height={16}
              priority
              className="object-contain"
            />
          </div>

          {!collapsed && (
            <>
              <span className="truncate text-[13px] font-semibold text-fg-default tracking-tight">
                {workspaceName}
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-fg-subtle group-hover:text-fg-default transition ml-auto" />
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg-subtle hover:bg-white/[0.05] hover:text-fg-default focus:outline-none focus-visible:ring-1 focus-visible:ring-border-strong transition cursor-pointer"
        >
          {collapsed ? (
            <PanelLeftOpen strokeWidth={1.5} className="h-4 w-4" />
          ) : (
            <PanelLeftClose strokeWidth={1.5} className="h-4 w-4" />
          )}
        </button>

        {/* Workspace Switcher Popover */}
        {workspaceMenuOpen && (
          <div
            className={`glass-popover absolute top-full mt-2 w-68 rounded-xl border p-2 shadow-2xl z-50 ${
              collapsed ? "left-full ml-3 top-0 mt-0" : "left-0"
            }`}
          >
            <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              Switch Workspace
            </div>

            <button
              type="button"
              onClick={() => setWorkspaceMenuOpen(false)}
              className="flex w-full items-center justify-between rounded-lg bg-elevated px-3 py-2.5 text-left text-sm font-medium text-fg-default cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-elevated border border-border-strong text-xs font-bold text-fg-default">
                  {workspaceName.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-semibold">{workspaceName}</div>
                  <div className="truncate text-xs text-fg-subtle capitalize">
                    {membership?.role || "Owner"}
                  </div>
                </div>
              </div>
              <Check className="h-4 w-4 text-brand-primary shrink-0" />
            </button>

            <div className="my-2 border-t border-border-subtle" />

            <button
              type="button"
              onClick={() => {
                setWorkspaceMenuOpen(false);
                onSelectView("settings");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-elevated hover:text-fg-default transition cursor-pointer"
            >
              <Plus strokeWidth={1.5} className="h-4 w-4" />
              <span>New Workspace</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setWorkspaceMenuOpen(false);
                onSelectView("settings");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-elevated hover:text-fg-default transition cursor-pointer"
            >
              <Settings strokeWidth={1.5} className="h-4 w-4" />
              <span>Settings &amp; System Health</span>
            </button>

            <form action={logoutAction}>
              <HoldButton
                type="submit"
                title="Hold to sign out"
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-elevated hover:text-rose-500 transition cursor-pointer"
              >
                <LogOut strokeWidth={1.5} className="h-4 w-4" />
                <span>Sign Out</span>
              </HoldButton>
            </form>
          </div>
        )}
      </div>

      {/* Recessed Command-Style Search Trigger */}
      {collapsed ? (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Search (⌘K)"
          aria-label="Search"
          className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface/70 text-fg-subtle hover:border-border-strong hover:text-fg-default transition cursor-pointer"
        >
          <Search strokeWidth={1.5} className="h-4 w-4" />
        </button>
      ) : (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="mb-3 flex w-full items-center justify-between rounded-lg border border-border-subtle bg-surface/70 px-2.5 py-1.5 text-[13px] text-fg-subtle hover:border-border-strong hover:text-fg-default transition cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Search strokeWidth={1.5} className="h-3.5 w-3.5" />
            <span>Search</span>
          </span>
          <span className="flex items-center gap-1 font-mono tabular-nums">
            {searchKeyParts.map((part, idx) => (
              <kbd
                key={`${part}-${idx}`}
                className="flex h-4 min-w-[18px] items-center justify-center rounded border border-border-subtle bg-elevated px-1 text-[10px] text-fg-subtle"
              >
                {part}
              </kbd>
            ))}
          </span>
        </button>
      )}

      {/* Navigation Sections (Scrollable Container with alpha mask fade) */}
      <div className="relative flex-1 min-h-0 w-full">
        <div className="h-full overflow-y-auto space-y-3.5 w-full pr-0.5 pb-6 scrollbar-thin [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent_100%)]">
        {/* Primary / Pinned Section (No Header) */}
        <nav className="space-y-0.5">{primaryItems.map(renderNavItem)}</nav>

        {showKnowledge && (
          <>
            {collapsed && <div className="mx-auto w-5 border-t border-border-subtle" />}
            {/* Section 2: KNOWLEDGE ▾ (Pages, Memory Graph) */}
            <div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setKnowledgeOpen((v) => !v)}
              className="flex w-full items-center justify-between px-2.5 mb-1 text-[12px] font-medium text-fg-muted hover:text-fg-default transition cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <span>Knowledge</span>
                {knowledgeOpen ? (
                  <ChevronDown strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                ) : (
                  <ChevronRight strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                )}
              </span>
            </button>
          )}

          {(collapsed || true) && (
            <div
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                collapsed || knowledgeOpen
                  ? "grid-rows-[1fr] opacity-100"
                  : "grid-rows-[0fr] opacity-0 pointer-events-none"
              }`}
            >
              <nav className="overflow-hidden space-y-0.5">
                {renderNavItem({ id: "memory", label: "Memory Graph", icon: BookOpen })}
              </nav>
            </div>
          )}
            </div>
          </>
        )}

        {showYourSpace && (
          <>
            {collapsed && <div className="mx-auto w-5 border-t border-border-subtle" />}
            {/* Section 3: YOUR SPACE ▾ (Tasks, Whiteboards, Meetings) */}
            <div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setYourSpaceOpen((v) => !v)}
              className="flex w-full items-center justify-between px-2.5 mb-1 text-[12px] font-medium text-fg-muted hover:text-fg-default transition cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <span>Your Space</span>
                {yourSpaceOpen ? (
                  <ChevronDown strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                ) : (
                  <ChevronRight strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                )}
              </span>
            </button>
          )}

          <div
            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
              collapsed || yourSpaceOpen
                ? "grid-rows-[1fr] opacity-100"
                : "grid-rows-[0fr] opacity-0 pointer-events-none"
            }`}
          >
            <nav className="overflow-hidden space-y-0.5">{yourSpaceItems.map(renderNavItem)}</nav>
          </div>
        </div>
          </>
        )}

        {showCompany && (
          <>
            {collapsed && <div className="mx-auto w-5 border-t border-border-subtle" />}

            {/* Section 3: COMPANY / WORKSPACE ▾ (Documents, Contracts, Collections, Workflows, Memory) */}
            <div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setWorkspaceOpen((v) => !v)}
              className="flex w-full items-center justify-between px-2.5 mb-1 text-[12px] font-medium text-fg-muted hover:text-fg-default transition cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <span>Company</span>
                {workspaceOpen ? (
                  <ChevronDown strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                ) : (
                  <ChevronRight strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                )}
              </span>
            </button>
          )}

          <div
            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
              collapsed || workspaceOpen
                ? "grid-rows-[1fr] opacity-100"
                : "grid-rows-[0fr] opacity-0 pointer-events-none"
            }`}
          >
            <nav className="overflow-hidden space-y-0.5">{workspaceItems.map(renderNavItem)}</nav>
          </div>
            </div>
          </>
        )}

        {showFinance && (
          <>
            {collapsed && <div className="mx-auto w-5 border-t border-border-subtle" />}
            {/* Section 4: FINANCE / OPERATIONS ▾ (Invoices, Automations, Analytics) */}
            <div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setOperationsOpen((v) => !v)}
              className="flex w-full items-center justify-between px-2.5 mb-1 text-[12px] font-medium text-fg-muted hover:text-fg-default transition cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <span>Finance</span>
                {operationsOpen ? (
                  <ChevronDown strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                ) : (
                  <ChevronRight strokeWidth={1.5} className="h-3 w-3 text-fg-subtle" />
                )}
              </span>
            </button>
          )}

          <div
            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
              collapsed || operationsOpen
                ? "grid-rows-[1fr] opacity-100"
                : "grid-rows-[0fr] opacity-0 pointer-events-none"
            }`}
          >
            <nav className="overflow-hidden space-y-0.5">{operationItems.map(renderNavItem)}</nav>
          </div>
            </div>
          </>
        )}
        </div>
      </div>

      {/* Bottom-Left Inbox & UX Notification Cards */}
      <SidebarNotificationDock collapsed={collapsed} />

      {/* Clean Footer: User Profile */}
      <div className="mt-auto pt-2 border-t border-border-subtle w-full">
        {/* User Profile Row */}
        <div ref={profileMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setProfileMenuOpen((v) => !v)}
            className={`flex w-full items-center rounded-lg transition cursor-pointer ${
              collapsed
                ? "justify-center p-1 hover:bg-white/[0.05]"
                : "justify-between gap-2 px-2 py-1.5 hover:bg-white/[0.05]"
            }`}
            title={user.displayName}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border-strong text-[11px] font-semibold ${
                  avatarGradient
                    ? `bg-gradient-to-br ${avatarGradient} text-white`
                    : "bg-elevated text-fg-default"
                }`}
              >
                {user.initials}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-canvas ${statusColor}`}
                />
              </div>
              {!collapsed && (
                <span className="truncate text-[13px] font-medium text-fg-default">
                  {user.displayName}
                </span>
              )}
            </div>
            {!collapsed && (
              <MoreHorizontal strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
            )}
          </button>

          {profileMenuOpen && (
            <div
              className={`glass-popover absolute bottom-full mb-2 w-68 rounded-xl border p-2 shadow-2xl z-50 ${
                collapsed ? "left-full ml-3 bottom-0 mb-0" : "left-0"
              }`}
            >
              <div className="flex items-center justify-between px-3 pt-1.5 pb-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Signed in as
                </span>
                <span className="rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-[11px] font-semibold capitalize text-fg-muted">
                  {membership?.role || "Owner"}
                </span>
              </div>

              <div className="flex items-center gap-3 rounded-lg bg-elevated/60 px-3 py-2.5 mb-2">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-elevated border border-border-strong text-xs font-semibold text-fg-default">
                  {user.initials}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-fg-default">
                    {user.displayName}
                  </div>
                  <div className="truncate text-xs text-fg-subtle">{user.email}</div>
                </div>
              </div>

              {/* Presence selector */}
              <div className="space-y-0.5 mb-2">
                {(
                  [
                    { id: "online", label: "Online", dot: "bg-emerald-500" },
                    { id: "away", label: "Away", dot: "bg-amber-500" },
                    { id: "dnd", label: "Do not disturb", dot: "bg-rose-500" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setPresence(s.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition cursor-pointer ${
                      presence === s.id
                        ? "bg-elevated text-fg-default font-medium"
                        : "text-fg-muted hover:bg-elevated/60 hover:text-fg-default"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={`h-2 w-2 rounded-full ${s.dot}`} />
                      <span>{s.label}</span>
                    </span>
                    {presence === s.id && <Check className="h-4 w-4 text-brand-primary" />}
                  </button>
                ))}
              </div>

              <div className="my-2 border-t border-border-subtle" />

              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onSelectView("settings");
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-white/[0.06] hover:text-fg-default cursor-pointer"
              >
                <UserIcon strokeWidth={1.5} className="h-4 w-4" />
                <span>Profile</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onSelectView("settings");
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-white/[0.06] hover:text-fg-default cursor-pointer"
              >
                <Settings strokeWidth={1.5} className="h-4 w-4" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onOpenCommandPalette();
                }}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-white/[0.06] hover:text-fg-default cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Keyboard strokeWidth={1.5} className="h-4 w-4" />
                  <span>Keyboard shortcuts</span>
                </span>
                <span className="font-mono text-xs text-fg-subtle flex items-center gap-0.5">
                  <Command className="h-3 w-3" />K
                </span>
              </button>

              <button
                type="button"
                onClick={() => setProfileMenuOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-white/[0.06] hover:text-fg-default cursor-pointer"
              >
                <HelpCircle strokeWidth={1.5} className="h-4 w-4" />
                <span>Help &amp; support</span>
              </button>

              <div className="my-2 border-t border-border-subtle" />

              <form action={logoutAction}>
                <HoldButton
                  type="submit"
                  title="Hold to sign out"
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-fg-muted hover:bg-white/[0.06] hover:text-rose-500 cursor-pointer"
                >
                  <LogOut strokeWidth={1.5} className="h-4 w-4" />
                  <span>Sign out</span>
                </HoldButton>
              </form>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
