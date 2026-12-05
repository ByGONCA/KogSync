"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FastSpinner, ShimmerSkeleton, TabTransition, TextShimmer } from "@/components/motion";
import { useNotifications } from "@/components/notifications/NotificationProvider";
import { SidebarNotificationDock } from "@/components/notifications/SidebarNotificationDock";
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  Coins,
  Command,
  Copy,
  KeyRound,
  Keyboard,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Menu,
  Monitor,
  Moon,
  PanelLeft,
  PenTool,
  Plug,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTheme } from "@/components/theme/ThemeProvider";
import { safeHttpsUrl } from "@/lib/url";
import { logoutAction } from "@/lib/auth/actions";
import { AVATAR_PRESETS, getAvatarGradient } from "@/lib/avatar-presets";
import { formatMicrocreditsAsCredits } from "@/lib/ai/pricing";
import type { AiFundingMode } from "@/lib/ai/types";
import { RolesPermissionsPanel } from "./settings/RolesPermissionsPanel";
import { humanizeIntegrationError } from "@/lib/integrations/humanize-error";
import {
  GRID_SIZE_PX,
  getGridOpacityMultiplier,
  mergeWhiteboardUiSettings,
  resolveCanvasTheme,
  type WhiteboardCanvasBackground,
  type WhiteboardGridOpacity,
  type WhiteboardGridSize,
  type WhiteboardGridStyle,
  type WhiteboardUiSettings,
} from "@/lib/whiteboards/settings";
import {
  DEFAULT_KEYBINDS,
  detectClientPlatform,
  eventToCombo,
  formatComboParts,
  getPlatformShortcutInfo,
  type ClientPlatform,
} from "@/lib/platform";
import type { DashboardUser, UserSettingsMetadata, WorkingWeekSchedule } from "./types";
import { WeeklyAvailabilityCalendar } from "./WeeklyAvailabilityCalendar";
import type { Workspace, WorkspaceMembership } from "@/types/database";

import {
  settingsSectionFromPath,
  type SettingsSectionId,
} from "@/lib/settings-sections";
import {
  INTEGRATION_CATEGORIES,
  INTEGRATION_CATALOG,
  type IntegrationCatalogItem,
} from "@/lib/integrations/catalog";

interface SettingsNavItem {
  id: SettingsSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  keywords: string;
}

interface SettingsNavGroup {
  title: string;
  items: SettingsNavItem[];
}

const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  {
    title: "My Settings",
    items: [
      {
        id: "profile",
        label: "Profile",
        icon: UserIcon,
        keywords: "name email avatar job title timezone working hours availability",
      },
      {
        id: "preferences",
        label: "Preferences",
        icon: SlidersHorizontal,
        keywords: "theme dark light appearance density motion date format landing",
      },
      {
        id: "notifications",
        label: "Notifications",
        icon: Bell,
        keywords: "alerts inbox digest quiet hours mentions",
      },
      {
        id: "shortcuts",
        label: "Keyboard Shortcuts",
        icon: Keyboard,
        keywords: "hotkeys alt option cmd ctrl windows ios macos",
      },
    ],
  },
  {
    title: "Admin",
    items: [
      { id: "general", label: "General", icon: Settings, keywords: "workspace name slug danger zone" },
      { id: "people", label: "People", icon: Users, keywords: "members roles owner invite" },
      {
        id: "security",
        label: "Security & Permissions",
        icon: ShieldCheck,
        keywords: "password sessions access isolation",
      },
      { id: "audit", label: "Audit Log", icon: ScrollText, keywords: "activity history logs events" },
    ],
  },
  {
    title: "Workspace",
    items: [
      { id: "sidebar", label: "Sidebar", icon: PanelLeft, keywords: "navigation sections layout" },
      {
        id: "whiteboard",
        label: "Whiteboard",
        icon: PenTool,
        keywords: "canvas grid dots background minimap dock snap ui",
      },
      { id: "ai", label: "AI & Memory", icon: Sparkles, keywords: "kogai assistant citations style" },
    ],
  },
  {
    title: "Integrations",
    items: [
      {
        id: "integrations",
        label: "Integrations",
        icon: Plug,
        keywords: "apps slack github linear google calendar drive discord jira webhooks",
      },
      { id: "api", label: "API & Keys", icon: KeyRound, keywords: "tokens keys access" },
    ],
  },
];

interface WorkspaceIntegrationRecord {
  id: string;
  provider_id: string;
  auth_type: "oauth2" | "api_key" | "webhook";
  status: "connected" | "expired" | "error" | "disconnected";
  display_label: string | null;
  external_account_id: string | null;
  scopes: string[];
  token_hint: string | null;
  config: Record<string, string>;
  token_expires_at: string | null;
  last_verified_at: string | null;
  last_error: string | null;
  sync_status?: "idle" | "syncing" | "synced" | "error";
  last_synced_at?: string | null;
  last_sync_error?: string | null;
  synced_item_count?: number;
  updated_at: string;
}

interface ActiveSessionInfo {
  id: string;
  browser: string;
  os: string;
  deviceType: string;
  ip: string;
  lastActive: string;
  isCurrent: boolean;
}

interface MfaFactorInfo {
  id: string;
  friendly_name: string;
  status: string;
  created_at: string;
}

const WORKING_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/New_York",
  "Europe/London",
  "Europe/Lisbon",
  "Europe/Berlin",
  "Asia/Tokyo",
];

const HOURS = Array.from({ length: 35 }, (_, i) => {
  const totalMinutes = 6 * 60 + i * 30;
  const h = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const m = String(totalMinutes % 60).padStart(2, "0");
  return `${h}:${m}`;
});

function buildInitialSchedule(meta: UserSettingsMetadata): WorkingWeekSchedule {
  const defaultStart = meta.working_hours_start || "09:00";
  const defaultEnd = meta.working_hours_end || "17:00";
  const enabledDays = new Set(meta.working_days ?? ["Mon", "Tue", "Wed", "Thu", "Fri"]);
  const result: WorkingWeekSchedule = {};
  for (const day of WORKING_DAYS) {
    const existing = meta.working_schedule?.[day];
    if (existing) {
      const ivs =
        Array.isArray(existing.intervals) && existing.intervals.length > 0
          ? existing.intervals
          : existing.enabled && existing.start && existing.end
            ? [{ start: existing.start, end: existing.end }]
            : [];
      result[day] = {
        enabled: existing.enabled && ivs.length > 0,
        start: ivs[0]?.start ?? defaultStart,
        end: ivs[ivs.length - 1]?.end ?? defaultEnd,
        intervals: ivs,
      };
    } else {
      const isEnabled = enabledDays.has(day);
      result[day] = {
        enabled: isEnabled,
        start: defaultStart,
        end: defaultEnd,
        intervals: isEnabled ? [{ start: defaultStart, end: defaultEnd }] : [],
      };
    }
  }
  return result;
}

interface AuditEvent {
  id: string;
  category: "Profile" | "Workspace" | "Security";
  action: string;
  detail: string;
  timestamp: string;
}

interface ApiTokenItem {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
}

interface SettingsHealthViewProps {
  user: DashboardUser;
  workspace: Workspace | null;
  membership: WorkspaceMembership | null;
  workspaceError?: string;
  onBack?: () => void;
  onUserUpdated?: (user: DashboardUser) => void;
  onWorkspaceUpdated?: (workspace: Workspace) => void;
}

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  return (parts[0] || "U").slice(0, 2).toUpperCase();
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full cursor-pointer disabled:opacity-40 ${
        checked ? "bg-emerald-500" : "bg-white/15"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? "translate-x-4.5" : "translate-x-1"
        }`}
      />
    </button>
  );
}

interface SelectOption {
  value: string;
  label: string;
}

const SettingsSelectList = React.memo(function SettingsSelectList({
  options,
  value,
  searchable,
  searchPlaceholder,
  onSelect,
}: {
  options: SelectOption[];
  value: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  onSelect: (val: string) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  return (
    <>
      {searchable && (
        <div className="p-1.5 border-b border-border-subtle">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder ?? "Search…"}
              className="w-full rounded-lg border border-border-subtle bg-elevated/70 py-1.5 pl-8 pr-2.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-border-strong focus:outline-none"
            />
          </div>
        </div>
      )}
      <div className="max-h-60 overflow-y-auto p-1 [contain:content]">
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-fg-subtle">No matches found</div>
        ) : (
          filtered.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(opt.value)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                  selected
                    ? "bg-elevated text-fg-default font-medium"
                    : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && <Check className="h-3.5 w-3.5 shrink-0 text-brand-primary" />}
              </button>
            );
          })
        )}
      </div>
    </>
  );
});

function SettingsSelectMenu({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  disabled = false,
  searchable = false,
  searchPlaceholder,
  className = "w-full sm:w-52",
  align = "right",
}: {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  className?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const selectedLabel = options.find((o) => o.value === value)?.label ?? value;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs text-fg-default hover:border-border-strong focus:border-border-strong focus:outline-none disabled:opacity-40 cursor-pointer"
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-fg-subtle ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          className={`kogsync-popover-enter glass-popover absolute top-full mt-1.5 min-w-full w-64 rounded-xl border shadow-2xl z-50 overflow-hidden ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <SettingsSelectList
            options={options}
            value={value}
            searchable={searchable}
            searchPlaceholder={searchPlaceholder}
            onSelect={(val) => {
              onChange(val);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

export function SettingsHealthView({
  user,
  workspace,
  membership,
  workspaceError,
  onBack,
  onUserUpdated,
  onWorkspaceUpdated,
}: SettingsHealthViewProps) {
  const { theme, toggleTheme, setDensity: setAppDensity, reduceMotion: appReduceMotion, setReduceMotion: setAppReduceMotion } = useTheme();
  const { notify } = useNotifications();
  const pathname = usePathname();
  const activeSection = settingsSectionFromPath(pathname);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [detectedPlatform, setDetectedPlatform] = useState<ClientPlatform>("windows");
  const [keybinds, setKeybinds] = useState<Record<string, string>>(() => ({
    ...DEFAULT_KEYBINDS,
    ...(user.metadata?.keybinds ?? {}),
  }));
  const [recordingBindId, setRecordingBindId] = useState<string | null>(null);
  const mainScrollRef = useRef<HTMLElement>(null);
  const [aiCreditsSummary, setAiCreditsSummary] = useState<{
    available_credits: number;
    reserved_credits: number;
    lifetime_granted_credits: number;
    lifetime_consumed_credits: number;
  } | null>(null);
  const [loadingAiCredits, setLoadingAiCredits] = useState(false);
  const [aiFundingMode, setAiFundingMode] = useState<AiFundingMode>("kogsync_credits");
  const [aiByokConfigured, setAiByokConfigured] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("kogsync_ai_funding_mode");
      if (saved === "kogsync_credits" || saved === "byok") {
        setAiFundingMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    setDetectedPlatform(detectClientPlatform());
  }, []);

  useEffect(() => {
    if (!recordingBindId) return;
    function onRecordKeyDown(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingBindId(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;

      const bindId = recordingBindId as string;
      setRecordingBindId(null);
      setKeybinds((prev) => {
        const next = { ...prev, [bindId]: combo };
        void persistProfilePatch(
          { keybinds: next },
          "Keybind updated.",
          "Profile",
          `Updated shortcut ${bindId}`
        );
        return next;
      });
    }
    window.addEventListener("keydown", onRecordKeyDown, true);
    return () => window.removeEventListener("keydown", onRecordKeyDown, true);
  }, [recordingBindId]);

  const activePlatform: ClientPlatform = detectedPlatform;
  const platformInfo = getPlatformShortcutInfo(activePlatform);

  const meta = user.metadata ?? {};

  // Profile state
  const [fullName, setFullName] = useState(meta.full_name || user.displayName);
  const [jobTitle, setJobTitle] = useState(meta.job_title || "");
  const [avatarPreset, setAvatarPreset] = useState(meta.avatar_preset || user.avatarPreset || "obsidian");
  const [detectedTimezone, setDetectedTimezone] = useState("UTC");
  const [timezoneOptions, setTimezoneOptions] = useState<string[]>(TIMEZONES);
  const [timezone, setTimezone] = useState(meta.timezone || "auto");
  useEffect(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) setDetectedTimezone(detected);
      const supported =
        typeof Intl.supportedValuesOf === "function"
          ? Intl.supportedValuesOf("timeZone")
          : TIMEZONES;
      const merged = Array.from(
        new Set([
          ...(detected ? [detected] : []),
          ...(timezone !== "auto" ? [timezone] : []),
          ...supported,
        ])
      );
      setTimezoneOptions(merged);
    } catch {
      // Keep fallback TIMEZONES list
    }
  }, [timezone]);

  const effectiveTimezone = timezone === "auto" ? detectedTimezone : timezone;

  const [workSchedule, setWorkSchedule] = useState<WorkingWeekSchedule>(() =>
    buildInitialSchedule(meta)
  );

  // Preferences state
  const [density, setDensity] = useState<"comfortable" | "compact">(
    meta.preferences?.density ?? "comfortable"
  );
  const [reduceMotion, setReduceMotion] = useState(meta.preferences?.reduce_motion ?? appReduceMotion);
  const [dateFormat, setDateFormat] = useState<"MMM D, YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD">(
    meta.preferences?.date_format ?? "MMM D, YYYY"
  );
  const [defaultLanding, setDefaultLanding] = useState<"dashboard" | "ask" | "notes" | "inbox">(
    meta.preferences?.default_landing_view ?? "dashboard"
  );

  // Notifications state
  const [digestEnabled, setDigestEnabled] = useState(meta.notifications?.digest_enabled ?? true);
  const [digestFrequency, setDigestFrequency] = useState<"daily" | "weekly" | "off">(
    meta.notifications?.digest_frequency ?? "daily"
  );
  const [mentionsEnabled, setMentionsEnabled] = useState(
    meta.notifications?.mentions_enabled ?? true
  );
  const [aiAlertsEnabled, setAiAlertsEnabled] = useState(
    meta.notifications?.ai_completion_alerts ?? true
  );
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(
    meta.notifications?.quiet_hours_enabled ?? false
  );
  const [quietStart, setQuietStart] = useState(meta.notifications?.quiet_hours_start ?? "22:00");
  const [quietEnd, setQuietEnd] = useState(meta.notifications?.quiet_hours_end ?? "08:00");

  // Sidebar sections state
  const [sidebarSections, setSidebarSections] = useState({
    knowledge: meta.sidebar_sections?.knowledge ?? true,
    yourSpace: meta.sidebar_sections?.yourSpace ?? true,
    company: meta.sidebar_sections?.company ?? true,
    finance: meta.sidebar_sections?.finance ?? true,
  });

  // Whiteboard UI state
  const [whiteboardPrefs, setWhiteboardPrefs] = useState<WhiteboardUiSettings>(() =>
    mergeWhiteboardUiSettings(meta.whiteboard_preferences)
  );

  const updateWhiteboardPrefs = (patch: Partial<WhiteboardUiSettings>) => {
    const next = { ...whiteboardPrefs, ...patch };
    setWhiteboardPrefs(next);
    try {
      window.localStorage.setItem("kogsync_whiteboard_ui_prefs", JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("kogsync:whiteboard-prefs", { detail: next }));
    } catch {
      // ignore storage errors
    }
    void persistProfilePatch(
      { whiteboard_preferences: next },
      "Whiteboard preferences saved.",
      "Profile",
      "Whiteboard UI updated"
    );
  };

  // AI & Memory state
  const [defaultAgent, setDefaultAgent] = useState<"core" | "researcher" | "summarizer" | "architect">(
    meta.ai_preferences?.default_agent ?? "core"
  );
  const [responseStyle, setResponseStyle] = useState<"concise" | "balanced" | "detailed">(
    meta.ai_preferences?.response_style ?? "balanced"
  );
  const [showCitations, setShowCitations] = useState(meta.ai_preferences?.show_citations ?? true);
  const [autoIncludeContext, setAutoIncludeContext] = useState(
    meta.ai_preferences?.auto_include_context ?? true
  );

  // Workspace state
  const [workspaceName, setWorkspaceName] = useState(workspace?.name || "Personal Workspace");
  const [saving, setSaving] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const setSavedNotice = (msg: string | null) => {
    if (msg) notify({ title: msg, tone: "success" });
  };
  const setSaveError = (msg: string | null) => {
    if (msg) notify({ title: msg, tone: "error" });
  };
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);

  // People state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "owner">("member");
  const [pendingInvites, setPendingInvites] = useState<{ email: string; role: string }[]>([]);

  // Email change state
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState("");
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  // Security state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [activeSessions, setActiveSessions] = useState<ActiveSessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // 2FA state
  const [email2faEnabled, setEmail2faEnabled] = useState(
    meta.security_preferences?.email_2fa_enabled ?? false
  );
  const [mfaFactors, setMfaFactors] = useState<MfaFactorInfo[]>([]);
  const [mfaEnrollData, setMfaEnrollData] = useState<{
    id: string;
    qr_code: string;
    secret: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [unenrollFactorId, setUnenrollFactorId] = useState<string | null>(null);
  const [unenrollPassword, setUnenrollPassword] = useState("");
  const [unenrollError, setUnenrollError] = useState<string | null>(null);

  // Integrations state
  const [workspaceIntegrations, setWorkspaceIntegrations] = useState<
    Record<string, WorkspaceIntegrationRecord>
  >({});
  const [oauthReady, setOauthReady] = useState<Record<string, boolean>>({});
  const [integrationFilter, setIntegrationFilter] = useState<
    (typeof INTEGRATION_CATEGORIES)[number]
  >("All");
  const [integrationQuery, setIntegrationQuery] = useState("");
  const [editingIntegrationId, setEditingIntegrationId] = useState<string | null>(null);
  const [integrationSecretDraft, setIntegrationSecretDraft] = useState("");
  const [integrationConfigDraft, setIntegrationConfigDraft] = useState<Record<string, string>>({});
  const [integrationSaving, setIntegrationSaving] = useState(false);
  const [testingIntegrationId, setTestingIntegrationId] = useState<string | null>(null);
  const [syncingIntegrationId, setSyncingIntegrationId] = useState<string | null>(null);
  const [generatedWebhookSecrets, setGeneratedWebhookSecrets] = useState<Record<string, string>>({});
  const [aiProviderKeys, setAiProviderKeys] = useState<
    Record<string, { masked?: string; updatedAt?: string }>
  >(meta.ai_provider_keys ?? {});
  const [editingAiProviderId, setEditingAiProviderId] = useState<string | null>(null);
  const [aiKeyDraft, setAiKeyDraft] = useState("");
  const [aiKeySaving, setAiKeySaving] = useState(false);

  // Audit log state
  const [auditFilter, setAuditFilter] = useState<"All" | "Profile" | "Workspace" | "Security">("All");
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>(() => [
    {
      id: "evt-session",
      category: "Security",
      action: "Active session verified",
      detail: `Signed in as ${user.email}`,
      timestamp: "Current session",
    },
    {
      id: "evt-workspace",
      category: "Workspace",
      action: "Workspace loaded",
      detail: `${workspace?.name || "Personal Workspace"} (${membership?.role || "member"})`,
      timestamp: workspace?.created_at
        ? new Date(workspace.created_at).toLocaleDateString()
        : "Active",
    },
  ]);

  // API & Keys state
  const [tokenName, setTokenName] = useState("");
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const isOwner = membership?.role === "owner";

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "/") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SETTINGS_NAV_GROUPS;
    return SETTINGS_NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q) ||
          group.title.toLowerCase().includes(q)
      ),
    })).filter((group) => group.items.length > 0);
  }, [searchQuery]);

  const showToast = (msg: string) => {
    notify({ title: msg, tone: "success", durationMs: 3200 });
  };

  const appendAudit = (
    category: AuditEvent["category"],
    action: string,
    detail: string
  ) => {
    setAuditEvents((prev) => [
      {
        id: `evt-${Date.now()}`,
        category,
        action,
        detail,
        timestamp: "Just now",
      },
      ...prev,
    ]);
  };

  const persistProfilePatch = async (
    patch: UserSettingsMetadata,
    notice: string,
    auditCategory: AuditEvent["category"] = "Profile",
    auditAction = "Settings updated"
  ) => {
    setProfileSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await res.json().catch(() => ({}))) as {
        profile?: UserSettingsMetadata;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(body.error || `Failed to save settings (${res.status})`);
      }

      const nextMeta = body.profile ?? { ...meta, ...patch };
      const nextName = (nextMeta.full_name || fullName || user.displayName).trim();
      const nextUser: DashboardUser = {
        ...user,
        displayName: nextName,
        initials: computeInitials(nextName),
        avatarPreset: nextMeta.avatar_preset ?? avatarPreset,
        metadata: nextMeta,
      };
      onUserUpdated?.(nextUser);
      appendAudit(auditCategory, auditAction, notice);
      showToast(notice);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setProfileSaving(false);
    }
  };

  const profileTextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workspaceTextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (profileTextTimerRef.current) clearTimeout(profileTextTimerRef.current);
      if (workspaceTextTimerRef.current) clearTimeout(workspaceTextTimerRef.current);
    };
  }, []);

  const persistWorkspaceName = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || !isOwner || trimmed === workspace?.name) return;

    setSaving(true);
    setSaveError(null);
    setSavedNotice(null);
    try {
      const res = await fetch("/api/workspace", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        workspace?: Workspace;
        error?: string;
      };
      if (!res.ok || !body.workspace) {
        throw new Error(body.error || `Failed to update workspace (${res.status})`);
      }
      onWorkspaceUpdated?.(body.workspace);
      appendAudit("Workspace", "Workspace renamed", `Renamed to "${trimmed}"`);
      showToast("Workspace settings saved.");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save workspace");
    } finally {
      setSaving(false);
    }
  };

  const scheduleProfileTextSave = (nextFullName: string, nextJobTitle: string) => {
    if (profileTextTimerRef.current) clearTimeout(profileTextTimerRef.current);
    const trimmed = nextFullName.trim();
    if (!trimmed) return;
    profileTextTimerRef.current = setTimeout(() => {
      void persistProfilePatch(
        { full_name: trimmed, job_title: nextJobTitle.trim() },
        "Profile settings saved.",
        "Profile",
        "Profile updated"
      );
    }, 550);
  };

  const flushProfileTextSave = () => {
    if (profileTextTimerRef.current) {
      clearTimeout(profileTextTimerRef.current);
      profileTextTimerRef.current = null;
    }
    const trimmedName = fullName.trim();
    const trimmedTitle = jobTitle.trim();
    if (!trimmedName) {
      setSaveError("Full name cannot be empty.");
      return;
    }
    if (trimmedName !== user.displayName || trimmedTitle !== (meta.job_title ?? "")) {
      void persistProfilePatch(
        { full_name: trimmedName, job_title: trimmedTitle },
        "Profile settings saved.",
        "Profile",
        "Profile updated"
      );
    }
  };

  const scheduleWorkspaceNameSave = (nextName: string) => {
    if (workspaceTextTimerRef.current) clearTimeout(workspaceTextTimerRef.current);
    if (!nextName.trim() || !isOwner) return;
    workspaceTextTimerRef.current = setTimeout(() => {
      void persistWorkspaceName(nextName);
    }, 550);
  };

  const persistWorkSchedule = (nextSchedule: WorkingWeekSchedule, notice = "Availability updated.") => {
    setWorkSchedule(nextSchedule);
    const enabledDays = WORKING_DAYS.filter((d) => nextSchedule[d]?.enabled);
    const firstActive = enabledDays[0] ? nextSchedule[enabledDays[0]] : undefined;
    void persistProfilePatch(
      {
        working_schedule: nextSchedule,
        working_days: enabledDays,
        ...(firstActive
          ? { working_hours_start: firstActive.start, working_hours_end: firstActive.end }
          : {}),
      },
      notice,
      "Profile",
      "Availability updated"
    );
  };

  const handleCopySlug = async () => {
    if (!workspace?.slug) return;
    try {
      await navigator.clipboard.writeText(workspace.slug);
      setCopiedSlug(true);
      setTimeout(() => setCopiedSlug(false), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    const trimmedEmail = newEmailInput.trim();
    if (!trimmedEmail || !emailCurrentPassword) {
      setEmailError("Enter your new email address and current password.");
      return;
    }

    setEmailSaving(true);
    try {
      const res = await fetch("/api/profile/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail: trimmedEmail,
          currentPassword: emailCurrentPassword,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        pendingEmail?: string;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(body.error || "Failed to initiate email change");
      }
      setPendingEmail(body.pendingEmail ?? trimmedEmail);
      setEmailModalOpen(false);
      setNewEmailInput("");
      setEmailCurrentPassword("");
      showToast(body.message || "Confirmation link sent to your new email.");
      appendAudit("Profile", "Email change requested", `Confirmation sent to ${trimmedEmail}`);
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : "Failed to initiate email change");
    } finally {
      setEmailSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);
    if (!currentPassword) {
      setPasswordError("Enter your current password to confirm this change.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("New password must be different from your current password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }

    setPasswordSaving(true);
    try {
      const res = await fetch("/api/profile/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, password: newPassword }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || "Failed to update password");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice("Password updated successfully.");
      appendAudit("Security", "Password changed", "Account password updated");
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "Failed to update password");
    } finally {
      setPasswordSaving(false);
    }
  };

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
    const controller = new AbortController();

    if (activeSection === "security") {
      setLoadingSessions(true);
      void fetch("/api/profile/sessions", { signal: controller.signal })
        .then((r) => {
          if (!r.ok) throw new Error("Failed to load sessions");
          return r.json();
        })
        .then((d: { sessions?: ActiveSessionInfo[] }) => {
          if (Array.isArray(d.sessions)) setActiveSessions(d.sessions);
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSessions(false);
        });

      void fetch("/api/profile/mfa", { signal: controller.signal })
        .then((r) => {
          if (!r.ok) throw new Error("Failed to load MFA factors");
          return r.json();
        })
        .then((d: { totp?: MfaFactorInfo[] }) => {
          if (Array.isArray(d.totp)) setMfaFactors(d.totp);
        })
        .catch(() => {});
    }

    if (activeSection === "ai") {
      setLoadingAiCredits(true);
      void Promise.all([
        fetch("/api/ai/credits", { cache: "no-store", signal: controller.signal })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              d: {
                balance?: {
                  available_credits?: number;
                  reserved_credits?: number;
                  lifetime_granted_credits?: number;
                  lifetime_consumed_credits?: number;
                };
              } | null
            ) => {
              if (!controller.signal.aborted && d?.balance) {
                setAiCreditsSummary({
                  available_credits: Number(d.balance.available_credits ?? 0),
                  reserved_credits: Number(d.balance.reserved_credits ?? 0),
                  lifetime_granted_credits: Number(d.balance.lifetime_granted_credits ?? 0),
                  lifetime_consumed_credits: Number(d.balance.lifetime_consumed_credits ?? 0),
                });
              }
            }
          )
          .catch(() => {}),
        fetch("/api/ai/models?fundingMode=byok", {
          cache: "no-store",
          signal: controller.signal,
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (d: { availability?: { byokConfigured?: boolean } } | null) => {
              if (!controller.signal.aborted && d?.availability) {
                setAiByokConfigured(Boolean(d.availability.byokConfigured));
              }
            }
          )
          .catch(() => {}),
      ]).finally(() => {
        if (!controller.signal.aborted) setLoadingAiCredits(false);
      });
    }

    if (activeSection !== "integrations") {
      setIntegrationSecretDraft("");
      setIntegrationConfigDraft({});
      setAiKeyDraft("");
      setGeneratedWebhookSecrets({});
      setEditingIntegrationId(null);
      setEditingAiProviderId(null);
    }

    if (activeSection === "integrations") {
      if (isOwner) {
        void fetch("/api/integrations", { signal: controller.signal })
          .then((r) => {
            if (!r.ok) throw new Error("Failed to load integrations");
            return r.json();
          })
          .then(
            (d: {
              integrations?: WorkspaceIntegrationRecord[];
              oauthReady?: Record<string, boolean>;
            }) => {
              if (Array.isArray(d.integrations)) {
                const map: Record<string, WorkspaceIntegrationRecord> = {};
                for (const row of d.integrations) {
                  map[row.provider_id] = row;
                }
                setWorkspaceIntegrations(map);
              }
              if (d.oauthReady) setOauthReady(d.oauthReady);
            }
          )
          .catch(() => {});
      }

      const params = new URLSearchParams(window.location.search);
      const connected = params.get("connected");
      const oauthErr = params.get("oauth_error");
      if (connected && /^[a-z0-9_-]{2,64}$/i.test(connected)) {
        setSavedNotice(`Connected ${connected} via OAuth.`);
        window.history.replaceState({}, "", window.location.pathname);
      } else if (oauthErr) {
        const knownOAuthErrorPrefixes = [
          "Authorization was cancelled",
          "Requested permissions were rejected",
          "The provider could not complete authorization",
          "Missing OAuth authorization code or state.",
          "Only workspace owners can connect OAuth integrations.",
          "Invalid or expired OAuth state",
          "OAuth session expired",
          "Failed to exchange OAuth code",
          "Failed to save OAuth connection.",
          "Failed to store OAuth tokens",
          "Too many attempts.",
        ];
        const safeErr = knownOAuthErrorPrefixes.some((p) => oauthErr.startsWith(p))
          ? oauthErr.slice(0, 200)
          : "OAuth authorization could not be completed. Please try again.";
        setSaveError(safeErr);
        window.history.replaceState({}, "", window.location.pathname);
      }
    }

    return () => controller.abort();
  }, [activeSection, isOwner]);

  const handleStartOAuth = async (
    providerId: string,
    shopDomain?: string,
    bundleEcosystem?: "google_workspace" | "microsoft365",
    environment?: string
  ) => {
    setSaveError(null);
    try {
      const payload: Record<string, string> = {};
      if (shopDomain) payload.shopDomain = shopDomain;
      if (bundleEcosystem) payload.bundleEcosystem = bundleEcosystem;
      if (environment) payload.environment = environment.trim().toLowerCase();
      const res = await fetch(`/api/integrations/oauth/${encodeURIComponent(providerId)}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as {
        authUrl?: string;
        error?: string;
      };
      if (!res.ok || !body.authUrl) {
        throw new Error(body.error || "Failed to start OAuth connection.");
      }
      const safeAuthUrl = safeHttpsUrl(body.authUrl);
      if (!safeAuthUrl) {
        throw new Error("Invalid OAuth authorization URL.");
      }
      window.location.href = safeAuthUrl;
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to start OAuth connection.");
    }
  };

  const handleSaveAiProviderKey = async (providerId: string, name: string) => {
    const trimmed = aiKeyDraft.trim();
    if (!trimmed) return;
    setAiKeySaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/integrations/ai-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId, apiKey: trimmed }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        masked?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(body.error || "Failed to save API key");
      }
      setAiProviderKeys((prev) => ({
        ...prev,
        [providerId]: { masked: body.masked, updatedAt: new Date().toISOString() },
      }));
      setEditingAiProviderId(null);
      setAiKeyDraft("");
      appendAudit("Workspace", "AI provider key saved", `Configured ${name} API key`);
      showToast(`${name} API key saved.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save API key");
    } finally {
      setAiKeySaving(false);
    }
  };

  const handleRemoveAiProviderKey = async (providerId: string, name: string) => {
    setAiKeySaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/integrations/ai-keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Failed to remove API key");
      }
      setAiProviderKeys((prev) => {
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      appendAudit("Workspace", "AI provider key removed", `Removed ${name} API key`);
      showToast(`${name} API key removed.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to remove API key");
    } finally {
      setAiKeySaving(false);
    }
  };

  const handleEnrollMfa = async () => {
    setMfaBusy(true);
    setMfaError(null);
    try {
      const res = await fetch("/api/profile/mfa", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        qr_code?: string;
        secret?: string;
        error?: string;
      };
      if (!res.ok || !body.id || !body.qr_code || !body.secret) {
        throw new Error(body.error || "Could not start authenticator setup");
      }
      setMfaEnrollData({ id: body.id, qr_code: body.qr_code, secret: body.secret });
      setMfaCode("");
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : "Failed to initialize authenticator");
    } finally {
      setMfaBusy(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaEnrollData) return;
    setMfaBusy(true);
    setMfaError(null);
    try {
      const res = await fetch("/api/profile/mfa", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId: mfaEnrollData.id, code: mfaCode.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || "Invalid 6-digit code");
      }
      setMfaEnrollData(null);
      setMfaCode("");
      const listRes = await fetch("/api/profile/mfa");
      const listData = (await listRes.json().catch(() => ({}))) as { totp?: MfaFactorInfo[] };
      if (Array.isArray(listData.totp)) setMfaFactors(listData.totp);
      appendAudit("Security", "Authenticator 2FA enabled", "Verified authenticator app factor");
      showToast("Authenticator app enabled.");
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setMfaBusy(false);
    }
  };

  const handleUnenrollMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unenrollFactorId) return;
    setUnenrollError(null);
    if (!unenrollPassword) {
      setUnenrollError("Enter your current password to remove 2FA.");
      return;
    }

    setMfaBusy(true);
    setMfaError(null);
    try {
      const res = await fetch("/api/profile/mfa", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          factorId: unenrollFactorId,
          currentPassword: unenrollPassword,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Failed to remove authenticator");
      }
      setMfaFactors((prev) => prev.filter((f) => f.id !== unenrollFactorId));
      setUnenrollFactorId(null);
      setUnenrollPassword("");
      appendAudit("Security", "Authenticator 2FA removed", "Disabled authenticator app factor");
      showToast("Authenticator app removed.");
    } catch (err) {
      setUnenrollError(err instanceof Error ? err.message : "Could not remove authenticator");
    } finally {
      setMfaBusy(false);
    }
  };

  const handleSaveIntegration = async (app: IntegrationCatalogItem) => {
    setIntegrationSaving(true);
    setSaveError(null);
    try {
      const existing = workspaceIntegrations[app.id];
      const isConfigOnlyUpdate =
        Boolean(existing && existing.status !== "disconnected") &&
        !integrationSecretDraft.trim() &&
        app.authMode !== "webhook";

      const res = await fetch("/api/integrations", {
        method: isConfigOnlyUpdate ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isConfigOnlyUpdate
            ? {
                providerId: app.id,
                config: integrationConfigDraft,
              }
            : {
                providerId: app.id,
                secret: integrationSecretDraft.trim() || undefined,
                config: integrationConfigDraft,
                verify: app.authMode !== "webhook",
              }
        ),
      });
      const body = (await res.json().catch(() => ({}))) as {
        integration?: WorkspaceIntegrationRecord;
        generatedSecret?: string;
        error?: string;
      };
      if (!res.ok || !body.integration) {
        throw new Error(body.error || `Failed to connect ${app.name}`);
      }
      const saved = body.integration;
      setWorkspaceIntegrations((prev) => ({ ...prev, [app.id]: saved }));
      if (body.generatedSecret) {
        setGeneratedWebhookSecrets((prev) => ({
          ...prev,
          [app.id]: body.generatedSecret as string,
        }));
      }
      setEditingIntegrationId(null);
      setIntegrationSecretDraft("");
      setIntegrationConfigDraft({});
      appendAudit("Workspace", "Integration updated", `Saved ${app.name} configuration`);
      showToast(
        saved.status === "error"
          ? `${app.name} saved, but verification failed: ${saved.last_error || "Check credentials"}`
          : `${app.name} connected.`
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : `Failed to connect ${app.name}`);
    } finally {
      setIntegrationSaving(false);
    }
  };

  const handleDisconnectIntegration = async (providerId: string, name: string) => {
    setIntegrationSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/integrations", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Failed to disconnect ${name}`);
      }
      setWorkspaceIntegrations((prev) => {
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      setGeneratedWebhookSecrets((prev) => {
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      appendAudit("Workspace", "Integration disconnected", `Disconnected ${name}`);
      showToast(`Disconnected ${name}.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : `Failed to disconnect ${name}`);
    } finally {
      setIntegrationSaving(false);
    }
  };

  const handleTestIntegration = async (providerId: string, name: string) => {
    setTestingIntegrationId(providerId);
    setSaveError(null);
    try {
      const res = await fetch("/api/integrations/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        displayLabel?: string;
        reconnectRequired?: boolean;
        error?: string;
      };
      if (!res.ok || !body.ok) {
        if (res.status !== 403) {
          setWorkspaceIntegrations((prev) => {
            const cur = prev[providerId];
            if (!cur) return prev;
            return {
              ...prev,
              [providerId]: {
                ...cur,
                status: body.reconnectRequired ? "expired" : "error",
                last_verified_at: new Date().toISOString(),
                last_error: body.error || `${name} verification failed`,
              },
            };
          });
        }
        throw new Error(body.error || `${name} verification failed`);
      }
      setWorkspaceIntegrations((prev) => {
        const cur = prev[providerId];
        if (!cur) return prev;
        return {
          ...prev,
          [providerId]: {
            ...cur,
            status: "connected",
            display_label: body.displayLabel ?? cur.display_label,
            last_verified_at: new Date().toISOString(),
            last_error: null,
          },
        };
      });
      showToast(`${name} connection verified${body.displayLabel ? ` (${body.displayLabel})` : ""}.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : `${name} verification failed`);
    } finally {
      setTestingIntegrationId(null);
    }
  };

  const handleSyncIntegration = async (providerId: string, name: string) => {
    setSyncingIntegrationId(providerId);
    setSaveError(null);
    try {
      const res = await fetch("/api/integrations/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        syncedItemCount?: number;
        lastSyncedAt?: string;
        warning?: string;
        reconnectRequired?: boolean;
        error?: string;
      };
      if (!res.ok || !body.ok) {
        if (res.status !== 403) {
          setWorkspaceIntegrations((prev) => {
            const cur = prev[providerId];
            if (!cur) return prev;
            return {
              ...prev,
              [providerId]: {
                ...cur,
                status: body.reconnectRequired ? "expired" : cur.status,
                sync_status: "error",
                last_sync_error: body.error || `${name} sync failed`,
              },
            };
          });
        }
        throw new Error(body.error || `${name} sync failed`);
      }
      setWorkspaceIntegrations((prev) => {
        const cur = prev[providerId];
        if (!cur) return prev;
        return {
          ...prev,
          [providerId]: {
            ...cur,
            status: "connected",
            last_error: null,
            sync_status: "synced",
            last_synced_at: body.lastSyncedAt ?? new Date().toISOString(),
            last_sync_error: body.warning ?? null,
            synced_item_count: body.syncedItemCount ?? cur.synced_item_count ?? 0,
          },
        };
      });
      appendAudit(
        "Workspace",
        "Integration synced",
        `Synced ${name} (${body.syncedItemCount ?? 0} items)`
      );
      showToast(
        body.warning
          ? `${name} synced with notice: ${body.warning}`
          : `${name} synced (${body.syncedItemCount ?? 0} items).`
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : `${name} sync failed`);
    } finally {
      setSyncingIntegrationId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingSessions(true);
    setSessionNotice(null);
    try {
      const res = await fetch("/api/profile/sessions", { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Failed to revoke sessions");
      }
      setSessionNotice("Signed out of all other devices.");
      appendAudit("Security", "Other sessions revoked", "Signed out all other devices");
    } catch (err) {
      setSessionNotice(err instanceof Error ? err.message : "Could not revoke sessions");
    } finally {
      setRevokingSessions(false);
    }
  };

  const handleCreateToken = (e: React.FormEvent) => {
    e.preventDefault();
    const label = tokenName.trim();
    if (!label) return;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const full = `kog_live_${rand}`;
    setTokens((prev) => [
      {
        id: `tok-${Date.now()}`,
        name: label,
        prefix: `${full.slice(0, 14)}••••`,
        createdAt: "Just now",
      },
      ...prev,
    ]);
    setRevealedToken(full);
    setTokenName("");
    appendAudit("Security", "API token created", `Created key "${label}"`);
  };

  const activeAvatarGradient = getAvatarGradient(avatarPreset);
  const currentInitials = computeInitials(fullName || user.displayName);

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="px-3 pt-3 pb-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-fg-muted hover:bg-white/[0.05] hover:text-fg-default cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to app</span>
          </button>
        )}
        <h1 className="mt-2 px-2 text-lg font-semibold tracking-tight text-fg-default">
          All settings
        </h1>
      </div>

      <div className="px-3 pb-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            ref={searchInputRef}
            type="search"
            name="settings-quick-search"
            autoComplete="off"
            data-1p-ignore="true"
            data-lpignore="true"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Quick search"
            aria-label="Search settings"
            className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] pl-8 pr-7 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-white/20 focus:outline-none"
          />
          <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] leading-none text-fg-subtle">
            /
          </kbd>
        </div>
      </div>

      <nav aria-label="Settings sections" className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-5">
        {filteredGroups.length === 0 ? (
          <div className="px-2 py-4 text-xs text-fg-subtle">No matching settings</div>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.title}>
              <div className="px-2 pb-1.5 text-[11px] font-medium text-fg-subtle">
                {group.title}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <Link
                      key={item.id}
                      href={`/settings/${item.id}`}
                      aria-current={active ? "page" : undefined}
                      onClick={() => {
                        setMobileNavOpen(false);
                        setSavedNotice(null);
                        setSaveError(null);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] cursor-pointer ${
                        active
                          ? "bg-elevated font-medium text-fg-default border border-border-subtle"
                          : "text-fg-muted hover:bg-elevated/70 hover:text-fg-default"
                      }`}
                    >
                      <Icon
                        strokeWidth={1.6}
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-fg-default" : "text-fg-subtle"
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </nav>

      <div className="border-t border-white/[0.06] p-3">
        <form action={logoutAction}>
          <HoldButton
            type="submit"
            title="Hold to log out"
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-fg-muted hover:bg-white/[0.05] hover:text-rose-400 cursor-pointer"
          >
            <LogOut strokeWidth={1.6} className="h-4 w-4 shrink-0" />
            <span>Log out</span>
          </HoldButton>
        </form>
      </div>
    </div>
  );

  const visibleAuditEvents =
    auditFilter === "All"
      ? auditEvents
      : auditEvents.filter((e) => e.category === auditFilter);

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Desktop Left Settings Sidebar */}
      <aside
        aria-label="Settings"
        className="hidden md:flex w-[216px] shrink-0 flex-col bg-transparent select-none"
      >
        <div className="flex-1 min-h-0 flex flex-col">
          {renderSidebarContent()}
        </div>
        <div className="px-2.5 pb-2">
          <SidebarNotificationDock collapsed={false} />
        </div>
      </aside>

      {/* Mobile Settings Drawer */}
      {mobileNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Settings navigation"
          className="kogsync-scrim-enter fixed inset-0 z-40 flex bg-black/60 md:hidden"
          onClick={() => setMobileNavOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setMobileNavOpen(false);
          }}
        >
          <aside
            className="kogsync-drawer-enter h-full w-64 border-r border-border-subtle bg-canvas"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-end px-3 pt-2">
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close settings menu"
                className="rounded-lg p-1.5 text-fg-muted hover:text-fg-default"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 min-w-0 h-full p-2 md:p-2.5 md:pl-0">
        <main
          ref={mainScrollRef}
          className="kogsync-smooth-scroll relative flex flex-1 flex-col min-w-0 h-full rounded-[14px] border border-border-subtle bg-surface/40 dark:bg-white/[0.018] overflow-y-auto overflow-x-hidden"
        >
          {/* Mobile Header Bar */}
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3 md:hidden">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-fg-default"
            >
              <Menu className="h-3.5 w-3.5" />
              <span>Settings</span>
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted hover:text-fg-default"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to app</span>
              </button>
            )}
          </div>

          <div className="mx-auto w-[92%] max-w-6xl px-4 py-7 md:px-6 md:py-8 space-y-8">
            {workspaceError && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-400">
                <strong>Workspace Notice:</strong> {workspaceError}
              </div>
            )}

            {/* 1. PROFILE */}
            <TabTransition transitionKey={activeSection} className="space-y-8">
            {activeSection === "profile" && (
              <div className="space-y-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                      Profile
                    </h2>
                    <p className="mt-1 text-xs text-fg-muted">
                      How you appear to your team and when you&apos;re available. Changes save automatically.
                    </p>
                  </div>
                  {profileSaving && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle shrink-0">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving…</span>
                    </span>
                  )}
                </div>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Personal details</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {/* Avatar Picker */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">Avatar</div>
                        <div className="text-xs text-fg-subtle">
                          Pick the style shown next to your name.
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          {AVATAR_PRESETS.map((preset) => {
                            const selected = avatarPreset === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                title={preset.label}
                                aria-label={`Avatar ${preset.label}`}
                                onClick={() => {
                                  setAvatarPreset(preset.id);
                                  void persistProfilePatch(
                                    { avatar_preset: preset.id },
                                    "Avatar updated.",
                                    "Profile",
                                    "Avatar updated"
                                  );
                                }}
                                className={`h-6 w-6 rounded-full bg-gradient-to-br ${preset.gradient} cursor-pointer ${
                                  selected
                                    ? "ring-2 ring-white ring-offset-2 ring-offset-[#0c0d10]"
                                    : "opacity-75 hover:opacity-100"
                                }`}
                              />
                            );
                          })}
                        </div>
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-sm font-semibold ${
                            activeAvatarGradient
                              ? `bg-gradient-to-br ${activeAvatarGradient} text-white`
                              : "bg-white/[0.07] text-fg-default"
                          }`}
                        >
                          {currentInitials}
                        </div>
                      </div>
                    </div>

                    {/* Full name */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="profile-full-name"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Full name
                        </label>
                        <div className="text-xs text-fg-subtle">
                          Displayed across notes, tasks, and AI threads.
                        </div>
                      </div>
                      <input
                        id="profile-full-name"
                        type="text"
                        value={fullName}
                        onChange={(e) => {
                          const next = e.target.value;
                          setFullName(next);
                          scheduleProfileTextSave(next, jobTitle);
                        }}
                        onBlur={flushProfileTextSave}
                        placeholder="Your name"
                        className="w-full sm:w-64 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-white/25 focus:outline-none"
                      />
                    </div>

                    {/* Job title */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="profile-job-title"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Job title
                        </label>
                        <div className="text-xs text-fg-subtle">
                          Your role or team focus in the workspace.
                        </div>
                      </div>
                      <input
                        id="profile-job-title"
                        type="text"
                        value={jobTitle}
                        onChange={(e) => {
                          const next = e.target.value;
                          setJobTitle(next);
                          scheduleProfileTextSave(fullName, next);
                        }}
                        onBlur={flushProfileTextSave}
                        placeholder="e.g. Product Lead"
                        className="w-full sm:w-64 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-white/25 focus:outline-none"
                      />
                    </div>

                    {/* Email address */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-fg-default">
                            Email address
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                            <Check className="h-2.5 w-2.5" />
                            Verified
                          </span>
                          {pendingEmail && (
                            <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                              Pending: {pendingEmail}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Used to sign in and receive notifications.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="email"
                          readOnly
                          value={user.email}
                          aria-label="Email address"
                          className="w-full sm:w-52 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs text-fg-muted focus:outline-none"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setEmailError(null);
                            setNewEmailInput("");
                            setEmailCurrentPassword("");
                            setEmailModalOpen(true);
                          }}
                        >
                          Change
                        </Button>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Availability */}
                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Availability</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="profile-timezone"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Time zone
                        </label>
                        <div className="text-xs text-fg-subtle">
                          Used for schedules, digests, and meeting reminders ({effectiveTimezone}).
                        </div>
                      </div>
                      <SettingsSelectMenu
                        id="profile-timezone"
                        ariaLabel="Time zone"
                        value={timezone}
                        searchable
                        searchPlaceholder="Search time zones…"
                        className="w-full sm:w-64"
                        options={[
                          { value: "auto", label: `Automatic (${detectedTimezone})` },
                          ...timezoneOptions.map((tz) => ({ value: tz, label: tz })),
                        ]}
                        onChange={(next) => {
                          setTimezone(next);
                          void persistProfilePatch(
                            { timezone: next },
                            "Time zone updated.",
                            "Profile",
                            "Time zone updated"
                          );
                        }}
                      />
                    </div>

                    <WeeklyAvailabilityCalendar
                      schedule={workSchedule}
                      onChangeSchedule={persistWorkSchedule}
                    />
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Account session</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">Sign out</div>
                        <div className="text-xs text-fg-subtle">
                          End your session for {user.email} on this device.
                        </div>
                      </div>
                      <HoldButton
                        type="submit"
                        form="logout-form"
                        title="Hold to sign out"
                        className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-white/[0.08] hover:text-rose-300 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign out</span>
                      </HoldButton>
                    </div>
                  </div>
                </section>
              </div>
            )}
            <form id="logout-form" action={logoutAction} className="hidden" />

            {/* 2. PREFERENCES */}
            {activeSection === "preferences" && (
              <div className="space-y-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                      Preferences
                    </h2>
                    <p className="mt-1 text-xs text-fg-muted">
                      How KogSync looks and behaves for you across devices. Changes save automatically.
                    </p>
                  </div>
                  {profileSaving && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle shrink-0">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving…</span>
                    </span>
                  )}
                </div>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Appearance</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">Theme</div>
                        <div className="text-xs text-fg-subtle">
                          Choose between obsidian dark or light mode.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {(["dark", "light"] as const).map((mode) => {
                          const active = theme === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => {
                                if (theme !== mode) toggleTheme();
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                                active
                                  ? "border-white/25 bg-white/[0.1] text-fg-default"
                                  : "border-white/[0.08] bg-transparent text-fg-muted hover:text-fg-default"
                              }`}
                            >
                              {mode === "dark" ? (
                                <Moon className="h-3.5 w-3.5" />
                              ) : (
                                <Sun className="h-3.5 w-3.5" />
                              )}
                              <span>{mode}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">Density</div>
                        <div className="text-xs text-fg-subtle">
                          Compact fits more rows on screen by tightening spacing.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {(["comfortable", "compact"] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              setDensity(d);
                              setAppDensity(d);
                              void persistProfilePatch(
                                {
                                  preferences: {
                                    density: d,
                                    reduce_motion: reduceMotion,
                                    date_format: dateFormat,
                                    default_landing_view: defaultLanding,
                                  },
                                },
                                "Preferences saved.",
                                "Profile",
                                "Preferences updated"
                              );
                            }}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition cursor-pointer ${
                              density === d
                                ? "border-brand-primary/40 bg-brand-primary/12 text-fg-default"
                                : "border-border-subtle bg-transparent text-fg-muted hover:border-border-strong hover:text-fg-default"
                            }`}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">Reduce motion</div>
                        <div className="text-xs text-fg-subtle">
                          Minimizes sliding and transition animations.
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={reduceMotion}
                        onChange={() => {
                          const next = !reduceMotion;
                          setReduceMotion(next);
                          setAppReduceMotion(next);
                          void persistProfilePatch(
                            {
                              preferences: {
                                density,
                                reduce_motion: next,
                                date_format: dateFormat,
                                default_landing_view: defaultLanding,
                              },
                            },
                            "Preferences saved.",
                            "Profile",
                            "Preferences updated"
                          );
                        }}
                        label="Reduce motion"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Formats &amp; Navigation</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="pref-date-format"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Date format
                        </label>
                        <div className="text-xs text-fg-subtle">
                          How dates are displayed in pages and logs.
                        </div>
                      </div>
                      <SettingsSelectMenu
                        id="pref-date-format"
                        ariaLabel="Date format"
                        value={dateFormat}
                        className="w-full sm:w-52"
                        options={[
                          { value: "MMM D, YYYY", label: "Oct 27, 2026" },
                          { value: "DD/MM/YYYY", label: "27/10/2026" },
                          { value: "YYYY-MM-DD", label: "2026-10-27" },
                        ]}
                        onChange={(val) => {
                          const next = val as "MMM D, YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD";
                          setDateFormat(next);
                          void persistProfilePatch(
                            {
                              preferences: {
                                density,
                                reduce_motion: reduceMotion,
                                date_format: next,
                                default_landing_view: defaultLanding,
                              },
                            },
                            "Preferences saved.",
                            "Profile",
                            "Preferences updated"
                          );
                        }}
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="pref-landing"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Default landing page
                        </label>
                        <div className="text-xs text-fg-subtle">
                          First view shown when you open the workspace.
                        </div>
                      </div>
                      <SettingsSelectMenu
                        id="pref-landing"
                        ariaLabel="Default landing page"
                        value={defaultLanding}
                        className="w-full sm:w-52"
                        options={[
                          { value: "dashboard", label: "Overview" },
                          { value: "ask", label: "KogAI" },
                          { value: "notes", label: "Pages" },
                          { value: "inbox", label: "Inbox" },
                        ]}
                        onChange={(val) => {
                          const next = val as "dashboard" | "ask" | "notes" | "inbox";
                          setDefaultLanding(next);
                          void persistProfilePatch(
                            {
                              preferences: {
                                density,
                                reduce_motion: reduceMotion,
                                date_format: dateFormat,
                                default_landing_view: next,
                              },
                            },
                            "Preferences saved.",
                            "Profile",
                            "Preferences updated"
                          );
                        }}
                      />
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* 3. NOTIFICATIONS */}
            {activeSection === "notifications" && (
              <div className="space-y-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                      Notifications
                    </h2>
                    <p className="mt-1 text-xs text-fg-muted">
                      Control how updates, mentions, and AI summaries are delivered. Changes save automatically.
                    </p>
                  </div>
                  {profileSaving && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle shrink-0">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving…</span>
                    </span>
                  )}
                </div>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Delivery channels</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          Workspace digest
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Receive summaries of knowledge and task updates.
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={digestEnabled}
                        onChange={() => {
                          const next = !digestEnabled;
                          setDigestEnabled(next);
                          void persistProfilePatch(
                            {
                              notifications: {
                                digest_enabled: next,
                                digest_frequency: digestFrequency,
                                mentions_enabled: mentionsEnabled,
                                ai_completion_alerts: aiAlertsEnabled,
                                quiet_hours_enabled: quietHoursEnabled,
                                quiet_hours_start: quietStart,
                                quiet_hours_end: quietEnd,
                              },
                            },
                            "Notification settings saved.",
                            "Profile",
                            "Notification settings updated"
                          );
                        }}
                        label="Workspace digest"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="notif-digest-freq"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Digest frequency
                        </label>
                        <div className="text-xs text-fg-subtle">
                          How often activity summaries are compiled.
                        </div>
                      </div>
                      <SettingsSelectMenu
                        id="notif-digest-freq"
                        ariaLabel="Digest frequency"
                        disabled={!digestEnabled}
                        value={digestFrequency}
                        className="w-full sm:w-44"
                        options={[
                          { value: "daily", label: "Daily" },
                          { value: "weekly", label: "Weekly" },
                          { value: "off", label: "Paused" },
                        ]}
                        onChange={(val) => {
                          const next = val as "daily" | "weekly" | "off";
                          setDigestFrequency(next);
                          void persistProfilePatch(
                            {
                              notifications: {
                                digest_enabled: digestEnabled,
                                digest_frequency: next,
                                mentions_enabled: mentionsEnabled,
                                ai_completion_alerts: aiAlertsEnabled,
                                quiet_hours_enabled: quietHoursEnabled,
                                quiet_hours_start: quietStart,
                                quiet_hours_end: quietEnd,
                              },
                            },
                            "Notification settings saved.",
                            "Profile",
                            "Notification settings updated"
                          );
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          Mentions &amp; Inbox
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Highlight direct @mentions in your workspace inbox.
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={mentionsEnabled}
                        onChange={() => {
                          const next = !mentionsEnabled;
                          setMentionsEnabled(next);
                          void persistProfilePatch(
                            {
                              notifications: {
                                digest_enabled: digestEnabled,
                                digest_frequency: digestFrequency,
                                mentions_enabled: next,
                                ai_completion_alerts: aiAlertsEnabled,
                                quiet_hours_enabled: quietHoursEnabled,
                                quiet_hours_start: quietStart,
                                quiet_hours_end: quietEnd,
                              },
                            },
                            "Notification settings saved.",
                            "Profile",
                            "Notification settings updated"
                          );
                        }}
                        label="Mentions and inbox alerts"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          AI completion alerts
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Notify when long-running AI research threads finish.
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={aiAlertsEnabled}
                        onChange={() => {
                          const next = !aiAlertsEnabled;
                          setAiAlertsEnabled(next);
                          void persistProfilePatch(
                            {
                              notifications: {
                                digest_enabled: digestEnabled,
                                digest_frequency: digestFrequency,
                                mentions_enabled: mentionsEnabled,
                                ai_completion_alerts: next,
                                quiet_hours_enabled: quietHoursEnabled,
                                quiet_hours_start: quietStart,
                                quiet_hours_end: quietEnd,
                              },
                            },
                            "Notification settings saved.",
                            "Profile",
                            "Notification settings updated"
                          );
                        }}
                        label="AI completion alerts"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Quiet hours</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          Do Not Disturb schedule
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Mute non-urgent alerts outside working hours.
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={quietHoursEnabled}
                        onChange={() => {
                          const next = !quietHoursEnabled;
                          setQuietHoursEnabled(next);
                          void persistProfilePatch(
                            {
                              notifications: {
                                digest_enabled: digestEnabled,
                                digest_frequency: digestFrequency,
                                mentions_enabled: mentionsEnabled,
                                ai_completion_alerts: aiAlertsEnabled,
                                quiet_hours_enabled: next,
                                quiet_hours_start: quietStart,
                                quiet_hours_end: quietEnd,
                              },
                            },
                            "Notification settings saved.",
                            "Profile",
                            "Notification settings updated"
                          );
                        }}
                        label="Quiet hours"
                      />
                    </div>

                    {quietHoursEnabled && (
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                        <div className="text-[13px] font-medium text-fg-default">Mute window</div>
                        <div className="flex items-center gap-2">
                          <SettingsSelectMenu
                            ariaLabel="Quiet hours start"
                            value={quietStart}
                            className="w-24"
                            options={HOURS.map((h) => ({ value: h, label: h }))}
                            onChange={(next) => {
                              setQuietStart(next);
                              void persistProfilePatch(
                                {
                                  notifications: {
                                    digest_enabled: digestEnabled,
                                    digest_frequency: digestFrequency,
                                    mentions_enabled: mentionsEnabled,
                                    ai_completion_alerts: aiAlertsEnabled,
                                    quiet_hours_enabled: quietHoursEnabled,
                                    quiet_hours_start: next,
                                    quiet_hours_end: quietEnd,
                                  },
                                },
                                "Notification settings saved.",
                                "Profile",
                                "Notification settings updated"
                              );
                            }}
                          />
                          <span className="text-xs text-fg-subtle">to</span>
                          <SettingsSelectMenu
                            ariaLabel="Quiet hours end"
                            value={quietEnd}
                            className="w-24"
                            options={HOURS.map((h) => ({ value: h, label: h }))}
                            onChange={(next) => {
                              setQuietEnd(next);
                              void persistProfilePatch(
                                {
                                  notifications: {
                                    digest_enabled: digestEnabled,
                                    digest_frequency: digestFrequency,
                                    mentions_enabled: mentionsEnabled,
                                    ai_completion_alerts: aiAlertsEnabled,
                                    quiet_hours_enabled: quietHoursEnabled,
                                    quiet_hours_start: quietStart,
                                    quiet_hours_end: next,
                                  },
                                },
                                "Notification settings saved.",
                                "Profile",
                                "Notification settings updated"
                              );
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* 4. KEYBOARD SHORTCUTS */}
            {activeSection === "shortcuts" && (
              <div className="space-y-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                      Keyboard Shortcuts
                    </h2>
                    <p className="mt-1 text-xs text-fg-muted">
                      Click any keybind to record a custom shortcut (like Discord). Hold{" "}
                      <kbd className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-fg-default">
                        {platformInfo.altKey}
                      </kbd>{" "}
                      in the app to reveal sidebar tab shortcuts.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={profileSaving}
                      onClick={() => {
                        setRecordingBindId(null);
                        setKeybinds({ ...DEFAULT_KEYBINDS });
                        void persistProfilePatch(
                          { keybinds: { ...DEFAULT_KEYBINDS } },
                          "All shortcuts reset to defaults.",
                          "Profile",
                          "Reset all keybinds"
                        );
                      }}
                      className="rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-fg-muted hover:text-fg-default cursor-pointer"
                    >
                      Reset all
                    </button>
                  </div>
                </div>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Global actions</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {[
                      { id: "commandPalette", label: "Open Command Palette" },
                      { id: "toggleSidebar", label: "Toggle Sidebar" },
                      { id: "openSettings", label: "Open / Close Settings" },
                      { id: "jumpSettings", label: "Quick Jump to Settings" },
                    ].map((item) => {
                      const combo = keybinds[item.id] ?? DEFAULT_KEYBINDS[item.id];
                      const isRecording = recordingBindId === item.id;
                      const isCustom = combo !== DEFAULT_KEYBINDS[item.id];
                      const parts = formatComboParts(combo, platformInfo);
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-4 px-5 py-3.5"
                        >
                          <span className="text-[13px] font-medium text-fg-default">
                            {item.label}
                          </span>
                          <div className="flex items-center gap-2">
                            {isCustom && !isRecording && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = { ...keybinds, [item.id]: DEFAULT_KEYBINDS[item.id] };
                                  setKeybinds(next);
                                  void persistProfilePatch(
                                    { keybinds: next },
                                    "Shortcut reset.",
                                    "Profile",
                                    `Reset ${item.label}`
                                  );
                                }}
                                className="text-[11px] text-fg-subtle hover:text-fg-default cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setRecordingBindId(isRecording ? null : item.id)}
                              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                                isRecording
                                  ? "border-emerald-400 bg-emerald-500/15 text-emerald-300 animate-pulse"
                                  : "border-white/[0.12] bg-white/[0.04] text-fg-default hover:border-white/25"
                              }`}
                            >
                              {isRecording ? (
                                <span>Press keys...</span>
                              ) : (
                                parts.map((k, idx) => (
                                  <kbd
                                    key={`${k}-${idx}`}
                                    className="flex h-5 min-w-[20px] items-center justify-center rounded bg-white/[0.07] px-1.5 text-[11px] font-medium"
                                  >
                                    {k}
                                  </kbd>
                                ))
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">
                    Sidebar navigation
                  </h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {(
                      [
                        ["KogAI", "ask"],
                        ["Overview", "dashboard"],
                        ["Inbox", "inbox"],
                        ["Pages", "notes"],
                        ["Memory Graph", "memory"],
                        ["Tasks", "tasks"],
                        ["Whiteboards", "whiteboards"],
                        ["Meetings", "meetings"],
                        ["Documents", "documents"],
                        ["Contracts", "contracts"],
                        ["Workflows", "workflows"],
                        ["Automations", "automations"],
                        ["Analytics", "analytics"],
                        ["Invoices", "invoices"],
                      ] as const
                    ).map(([label, viewId]) => {
                      const bindId = `nav_${viewId}`;
                      const combo = keybinds[bindId] ?? DEFAULT_KEYBINDS[bindId];
                      const isRecording = recordingBindId === bindId;
                      const isCustom = combo !== DEFAULT_KEYBINDS[bindId];
                      const parts = formatComboParts(combo, platformInfo);
                      return (
                        <div
                          key={viewId}
                          className="flex items-center justify-between gap-4 px-5 py-3"
                        >
                          <span className="text-[13px] font-medium text-fg-default">{label}</span>
                          <div className="flex items-center gap-2">
                            {isCustom && !isRecording && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = { ...keybinds, [bindId]: DEFAULT_KEYBINDS[bindId] };
                                  setKeybinds(next);
                                  void persistProfilePatch(
                                    { keybinds: next },
                                    "Shortcut reset.",
                                    "Profile",
                                    `Reset ${label} shortcut`
                                  );
                                }}
                                className="text-[11px] text-fg-subtle hover:text-fg-default cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setRecordingBindId(isRecording ? null : bindId)}
                              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                                isRecording
                                  ? "border-emerald-400 bg-emerald-500/15 text-emerald-300 animate-pulse"
                                  : "border-white/[0.12] bg-white/[0.04] text-fg-default hover:border-white/25"
                              }`}
                            >
                              {isRecording ? (
                                <span>Press keys...</span>
                              ) : (
                                parts.map((k, idx) => (
                                  <kbd
                                    key={`${k}-${idx}`}
                                    className="flex h-5 min-w-[20px] items-center justify-center rounded bg-white/[0.07] px-1.5 text-[11px] font-medium"
                                  >
                                    {k}
                                  </kbd>
                                ))
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* 5. GENERAL (WORKSPACE) */}
            {activeSection === "general" && (
              <div className="space-y-8">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                    General
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Manage your workspace identity, URL slug, and ownership controls.
                  </p>
                </div>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-fg-default">Workspace details</h3>
                    {saving && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Saving…</span>
                      </span>
                    )}
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="workspace-name-input"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Workspace name
                        </label>
                        <div className="text-xs text-fg-subtle">
                          Shown in the workspace switcher and sidebar. Changes save automatically.
                        </div>
                      </div>
                      <input
                        id="workspace-name-input"
                        type="text"
                        value={workspaceName}
                        onChange={(e) => {
                          const next = e.target.value;
                          setWorkspaceName(next);
                          scheduleWorkspaceNameSave(next);
                        }}
                        onBlur={() => {
                          if (workspaceTextTimerRef.current) {
                            clearTimeout(workspaceTextTimerRef.current);
                            workspaceTextTimerRef.current = null;
                          }
                          void persistWorkspaceName(workspaceName);
                        }}
                        disabled={!isOwner}
                        className="w-full sm:w-56 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-white/25 focus:outline-none disabled:opacity-60"
                      />
                    </div>

                    {!isOwner && (
                      <div className="px-5 py-2.5 text-[11px] text-fg-subtle">
                        Only workspace owners can rename this workspace.
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          Workspace slug
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Unique identifier for your workspace.
                        </div>
                      </div>
                      {workspace?.slug ? (
                        <button
                          type="button"
                          onClick={() => void handleCopySlug()}
                          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs font-mono text-fg-muted hover:text-fg-default cursor-pointer"
                        >
                          <span>{workspace.slug}</span>
                          {copiedSlug ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      ) : (
                        <span className="text-xs text-fg-subtle">—</span>
                      )}
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-rose-400">Danger zone</h3>
                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.03] divide-y divide-rose-500/15">
                    <div className="flex flex-col gap-3 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          Delete workspace
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Permanently removes all notes, threads, and workspace settings. Type{" "}
                          <span className="font-mono text-fg-muted">{workspaceName}</span> to
                          confirm.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder={workspaceName}
                          aria-label="Confirm workspace name to delete"
                          className="w-full sm:w-56 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:outline-none"
                        />
                        <HoldButton
                          type="button"
                          title="Hold to delete workspace"
                          disabled={!isOwner || deleteConfirmText !== workspaceName}
                          onConfirm={() =>
                            setDeleteNotice(
                              "Workspace deletion is disabled in this environment to protect active data."
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/25 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete workspace</span>
                        </HoldButton>
                      </div>
                      {deleteNotice && (
                        <p className="text-[11px] text-amber-400">{deleteNotice}</p>
                      )}
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* 5. PEOPLE */}
            {activeSection === "people" && (
              <div className="space-y-8">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-fg-default">People</h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Manage workspace members, roles, and pending invitations.
                  </p>
                </div>

                {isOwner && (
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-fg-default">Invite teammate</h3>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = inviteEmail.trim();
                        if (!trimmed || !trimmed.includes("@")) return;
                        setPendingInvites((prev) => [
                          { email: trimmed, role: inviteRole },
                          ...prev,
                        ]);
                        setInviteEmail("");
                        appendAudit("Workspace", "Member invited", `Invited ${trimmed} as ${inviteRole}`);
                        showToast(`Invitation queued for ${trimmed}.`);
                      }}
                      className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 flex flex-wrap items-center gap-2"
                    >
                      <input
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="colleague@company.com"
                        aria-label="Invite email"
                        className="flex-1 min-w-[180px] rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:outline-none"
                      />
                      <select
                        aria-label="Invite role"
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as "member" | "owner")}
                        className="rounded-lg border border-white/[0.1] bg-[#14161b] px-2.5 py-1.5 text-xs text-fg-default focus:outline-none"
                      >
                        <option value="member">Member</option>
                        <option value="owner">Owner</option>
                      </select>
                      <button
                        type="submit"
                        disabled={!inviteEmail.includes("@")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#dfdfe0] px-3 py-1.5 text-xs font-semibold text-[#060608] hover:bg-white disabled:opacity-40 cursor-pointer"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Invite</span>
                      </button>
                    </form>
                  </section>
                )}

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Active members</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 text-xs font-semibold ${
                            activeAvatarGradient
                              ? `bg-gradient-to-br ${activeAvatarGradient} text-white`
                              : "bg-white/[0.06] text-fg-default"
                          }`}
                        >
                          {currentInitials}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-fg-default">
                            {fullName || user.displayName}{" "}
                            <span className="text-[11px] text-fg-subtle">(You)</span>
                          </div>
                          <div className="truncate text-xs text-fg-subtle">{user.email}</div>
                        </div>
                      </div>
                      <span className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium capitalize text-fg-muted">
                        {membership?.role || "member"}
                      </span>
                    </div>

                    {pendingInvites.map((inv) => (
                      <div
                        key={inv.email}
                        className="flex items-center justify-between gap-4 px-5 py-3.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-fg-default">
                            {inv.email}
                          </div>
                          <div className="text-[11px] text-amber-400">Pending invitation</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] capitalize text-fg-muted">
                            {inv.role}
                          </span>
                          <HoldButton
                            type="button"
                            title="Hold to revoke invite"
                            onConfirm={() =>
                              setPendingInvites((prev) =>
                                prev.filter((x) => x.email !== inv.email)
                              )
                            }
                            className="rounded px-1.5 py-0.5 text-[11px] text-fg-subtle hover:text-rose-400 cursor-pointer"
                          >
                            Revoke
                          </HoldButton>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* 6. SECURITY & PERMISSIONS */}
            {activeSection === "security" && (
              <div className="space-y-8">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                    Security &amp; Permissions
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Manage your password, active sessions, and workspace access safeguards.
                  </p>
                </div>

                <RolesPermissionsPanel />

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Password</h3>
                  <form
                    onSubmit={(e) => void handleChangePassword(e)}
                    className="rounded-xl border border-border-subtle bg-surface/60 divide-y divide-border-subtle"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="sec-current-pass"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Current password
                        </label>
                        <div className="text-xs text-fg-subtle">
                          Required to verify your identity before updating.
                        </div>
                      </div>
                      <input
                        id="sec-current-pass"
                        type="password"
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full sm:w-56 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs text-fg-default focus:border-border-strong focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="sec-new-pass"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          New password
                        </label>
                        <div className="text-xs text-fg-subtle">
                          Minimum 8 characters, different from current.
                        </div>
                      </div>
                      <input
                        id="sec-new-pass"
                        type="password"
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full sm:w-56 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs text-fg-default focus:border-border-strong focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="sec-confirm-pass"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Confirm password
                        </label>
                        <div className="text-xs text-fg-subtle">Re-enter your new password.</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          id="sec-confirm-pass"
                          type="password"
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full sm:w-44 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs text-fg-default focus:border-border-strong focus:outline-none"
                        />
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          disabled={passwordSaving || !currentPassword || !newPassword}
                        >
                          {passwordSaving && <Loader2 className="animate-spin" />}
                          <span>Update</span>
                        </Button>
                      </div>
                    </div>
                    {(passwordNotice || passwordError) && (
                      <div
                        className={`px-5 py-2.5 text-[11px] ${
                          passwordError ? "text-rose-400" : "text-emerald-400"
                        }`}
                      >
                        {passwordError ?? passwordNotice}
                      </div>
                    )}
                  </form>
                </section>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-fg-default">Active sessions</h3>
                    <HoldButton
                      type="button"
                      title="Hold to sign out other devices"
                      disabled={revokingSessions}
                      onConfirm={() => void handleRevokeOtherSessions()}
                      className={buttonVariants({ variant: "secondary", size: "sm" })}
                    >
                      <Lock />
                      <span>{revokingSessions ? "Revoking..." : "Sign out other devices"}</span>
                    </HoldButton>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {loadingSessions ? (
                      <div className="px-5 py-4 text-xs text-fg-subtle">Loading sessions...</div>
                    ) : activeSessions.length === 0 ? (
                      <div className="px-5 py-4 text-xs text-fg-subtle">
                        Current session active for {user.email}.
                      </div>
                    ) : (
                      activeSessions.map((sess) => (
                        <div
                          key={sess.id}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-fg-muted">
                              {sess.deviceType === "Mobile" ? (
                                <Smartphone className="h-4 w-4" />
                              ) : (
                                <Laptop className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-[13px] font-medium text-fg-default">
                                  {sess.browser} on {sess.os}
                                </span>
                                {sess.isCurrent && (
                                  <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                                    Current session
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-fg-subtle">
                                {sess.deviceType} · IP {sess.ip} · Last sign-in{" "}
                                {new Date(sess.lastActive).toLocaleString()}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                    {sessionNotice && (
                      <div className="px-5 py-2.5 text-[11px] text-emerald-400">
                        {sessionNotice}
                      </div>
                    )}
                  </div>
                </section>

                {/* Two-Factor Authentication (2FA) */}
                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">
                    Two-factor authentication (2FA)
                  </h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {/* Authenticator App (TOTP / Google Authenticator) */}
                    <div className="px-5 py-4 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-fg-muted">
                            <Smartphone className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-medium text-fg-default">
                                Authenticator app
                              </span>
                              {mfaFactors.some((f) => f.status === "verified") && (
                                <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                                  Enabled
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-fg-subtle">
                              Use Google Authenticator, Authy, or 1Password for one-time codes.
                            </div>
                          </div>
                        </div>

                        {mfaFactors.some((f) => f.status === "verified") ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={mfaBusy}
                            onClick={() => {
                              const verified = mfaFactors.find((f) => f.status === "verified");
                              if (verified) {
                                setUnenrollError(null);
                                setUnenrollPassword("");
                                setUnenrollFactorId(verified.id);
                              }
                            }}
                          >
                            Remove
                          </Button>
                        ) : (
                          !mfaEnrollData && (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              disabled={mfaBusy}
                              onClick={() => void handleEnrollMfa()}
                            >
                              {mfaBusy && <Loader2 className="animate-spin" />}
                              <span>Set up authenticator</span>
                            </Button>
                          )
                        )}
                      </div>

                      {mfaEnrollData && (
                        <form
                          onSubmit={(e) => void handleVerifyMfa(e)}
                          className="rounded-lg border border-white/[0.08] bg-white/[0.025] p-4 flex flex-col sm:flex-row items-start sm:items-center gap-4"
                        >
                          <div className="rounded-lg bg-white p-2 shrink-0">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={mfaEnrollData.qr_code}
                              alt="Authenticator QR Code"
                              className="h-28 w-28"
                            />
                          </div>
                          <div className="flex-1 min-w-0 space-y-2.5">
                            <div className="text-xs text-fg-muted">
                              Scan this QR code with Google Authenticator, or enter the setup key:
                            </div>
                            <div className="rounded-md border border-white/[0.08] bg-black/30 px-2.5 py-1 font-mono text-[11px] text-fg-default break-all">
                              {mfaEnrollData.secret}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={mfaCode}
                                onChange={(e) => setMfaCode(e.target.value)}
                                placeholder="6-digit code"
                                aria-label="6-digit authenticator code"
                                className="w-32 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 font-mono text-xs text-fg-default focus:outline-none"
                              />
                              <Button
                                type="submit"
                                variant="primary"
                                size="sm"
                                disabled={mfaBusy || mfaCode.trim().length !== 6}
                              >
                                Verify &amp; enable
                              </Button>
                              <Button
                                type="button"
                                variant="tertiary"
                                size="sm"
                                onClick={() => setMfaEnrollData(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        </form>
                      )}

                      {mfaError && <div className="text-[11px] text-rose-400">{mfaError}</div>}
                    </div>

                    {/* Email 2FA */}
                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-fg-muted">
                          <Mail className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">
                            Email verification
                          </div>
                          <div className="text-xs text-fg-subtle">
                            Require a verification code sent to {user.email} on new device sign-ins.
                          </div>
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={false}
                        disabled={true}
                        onChange={() => {}}
                        label="Email verification 2FA (coming soon)"
                      />
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* 7. AUDIT LOG */}
            {activeSection === "audit" && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                      Audit Log
                    </h2>
                    <p className="mt-1 text-xs text-fg-muted">
                      Recent account, workspace, and security events.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.02] p-1">
                    {(["All", "Profile", "Workspace", "Security"] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setAuditFilter(cat)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                          auditFilter === cat
                            ? "bg-white/[0.1] text-fg-default"
                            : "text-fg-muted hover:text-fg-default"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                  {visibleAuditEvents.map((evt) => (
                    <div
                      key={evt.id}
                      className="flex items-center justify-between gap-4 px-5 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-fg-default">{evt.action}</div>
                        <div className="truncate text-xs text-fg-subtle">{evt.detail}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] text-fg-muted">
                          {evt.category}
                        </span>
                        <span className="text-[11px] text-fg-subtle">{evt.timestamp}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 8. SIDEBAR */}
            {activeSection === "sidebar" && (
              <div className="space-y-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                      Sidebar
                    </h2>
                    <p className="mt-1 text-xs text-fg-muted">
                      Show or hide navigation sections in your workspace sidebar. Changes save automatically.
                    </p>
                  </div>
                  {profileSaving && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle shrink-0">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving…</span>
                    </span>
                  )}
                </div>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Visible sections</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {(
                      [
                        {
                          key: "knowledge",
                          label: "Knowledge",
                          desc: "Pages and Memory Graph navigation.",
                        },
                        {
                          key: "yourSpace",
                          label: "Your Space",
                          desc: "Tasks, Whiteboards, and Meetings.",
                        },
                        {
                          key: "company",
                          label: "Company",
                          desc: "Documents, Contracts, and Workflows.",
                        },
                        {
                          key: "finance",
                          label: "Finance",
                          desc: "Automations, Analytics, and Invoices.",
                        },
                      ] as const
                    ).map((sec) => (
                      <div key={sec.key} className="flex items-center justify-between gap-4 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">{sec.label}</div>
                          <div className="text-xs text-fg-subtle">{sec.desc}</div>
                        </div>
                        <ToggleSwitch
                          checked={sidebarSections[sec.key]}
                          onChange={() => {
                            const next = {
                              ...sidebarSections,
                              [sec.key]: !sidebarSections[sec.key],
                            };
                            setSidebarSections(next);
                            void persistProfilePatch(
                              { sidebar_sections: next },
                              "Sidebar layout saved.",
                              "Profile",
                              "Sidebar sections updated"
                            );
                          }}
                          label={`Toggle ${sec.label} section`}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* 8B. WHITEBOARD UI */}
            {activeSection === "whiteboard" && (() => {
              const previewTheme = resolveCanvasTheme(
                whiteboardPrefs.canvasBackground,
                theme === "dark" ? "dark" : "light"
              );
              const previewStep = GRID_SIZE_PX[whiteboardPrefs.gridSize];
              const opacityMult = getGridOpacityMultiplier(whiteboardPrefs.gridOpacity);
              return (
                <div className="space-y-8">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                        Whiteboard
                      </h2>
                      <p className="mt-1 text-xs text-fg-muted">
                        Customize canvas surface, grid pattern, and toolbar ergonomics. Changes save automatically.
                      </p>
                    </div>
                    {profileSaving && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle shrink-0">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving…</span>
                      </span>
                    )}
                  </div>

                  {/* Live Canvas Preview */}
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-fg-default">Live Preview</h3>
                    <div
                      className="relative h-36 w-full overflow-hidden rounded-xl border border-border-subtle shadow-xs"
                      style={{ backgroundColor: previewTheme.bgHex }}
                    >
                      {whiteboardPrefs.gridStyle !== "none" && (
                        <svg className="pointer-events-none absolute inset-0 h-full w-full">
                          <defs>
                            <pattern
                              id="settings-wb-preview-grid"
                              width={previewStep}
                              height={previewStep}
                              patternUnits="userSpaceOnUse"
                            >
                              {whiteboardPrefs.gridStyle === "dots" && (
                                <circle
                                  cx={previewStep / 2}
                                  cy={previewStep / 2}
                                  r={1.1}
                                  fill={previewTheme.dotColor}
                                  fillOpacity={opacityMult}
                                />
                              )}
                              {whiteboardPrefs.gridStyle === "lines" && (
                                <path
                                  d={`M ${previewStep} 0 L 0 0 0 ${previewStep}`}
                                  fill="none"
                                  stroke={previewTheme.lineColor}
                                  strokeWidth={1}
                                  strokeOpacity={opacityMult}
                                />
                              )}
                              {whiteboardPrefs.gridStyle === "cross" && (
                                <path
                                  d={`M ${previewStep / 2 - 2.5} ${previewStep / 2} h 5 M ${previewStep / 2} ${previewStep / 2 - 2.5} v 5`}
                                  fill="none"
                                  stroke={previewTheme.dotColor}
                                  strokeWidth={1}
                                  strokeOpacity={opacityMult}
                                  strokeLinecap="round"
                                />
                              )}
                            </pattern>
                          </defs>
                          <rect width="100%" height="100%" fill="url(#settings-wb-preview-grid)" />
                        </svg>
                      )}
                      <div className="relative z-10 flex h-full items-center justify-center gap-4 px-6">
                        <div
                          className="rounded-lg border px-3 py-2 text-xs font-semibold"
                          style={{
                            backgroundColor: previewTheme.frameBg,
                            borderColor: previewTheme.frameBorder,
                            color: previewTheme.defaultInk,
                          }}
                        >
                          Sample Frame
                        </div>
                        <div className="rounded-md bg-[#fef08a] px-3 py-2 text-xs font-medium text-[#1e1b09] shadow-sm">
                          Sticky Note
                        </div>
                      </div>
                      {whiteboardPrefs.showMinimap && (
                        <div
                          className="absolute bottom-2.5 right-2.5 h-8 w-14 rounded-md border border-border-subtle bg-surface/90"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </section>

                  {/* Canvas & Grid */}
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-fg-default">Canvas &amp; Grid</h3>
                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">Canvas surface</div>
                          <div className="text-xs text-fg-subtle">
                            Background tone used on your whiteboard canvas.
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: "auto", label: "Auto" },
                              { id: "paper", label: "Paper" },
                              { id: "warm", label: "Warm" },
                              { id: "slate", label: "Slate" },
                              { id: "obsidian", label: "Obsidian" },
                            ] as { id: WhiteboardCanvasBackground; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateWhiteboardPrefs({ canvasBackground: opt.id })}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                                whiteboardPrefs.canvasBackground === opt.id
                                  ? "border-brand-primary/40 bg-brand-primary/12 text-fg-default"
                                  : "border-border-subtle bg-transparent text-fg-muted hover:border-border-strong hover:text-fg-default"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">Grid pattern</div>
                          <div className="text-xs text-fg-subtle">
                            Choose crisp dots, graph lines, crosshairs, or a blank canvas.
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: "dots", label: "Dots" },
                              { id: "lines", label: "Lines" },
                              { id: "cross", label: "Cross" },
                              { id: "none", label: "None" },
                            ] as { id: WhiteboardGridStyle; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateWhiteboardPrefs({ gridStyle: opt.id })}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                                whiteboardPrefs.gridStyle === opt.id
                                  ? "border-brand-primary/40 bg-brand-primary/12 text-fg-default"
                                  : "border-border-subtle bg-transparent text-fg-muted hover:border-border-strong hover:text-fg-default"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">Grid spacing</div>
                          <div className="text-xs text-fg-subtle">
                            Distance between grid markers at 100% zoom.
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(
                            [
                              { id: "compact", label: "Compact (16px)" },
                              { id: "normal", label: "Normal (24px)" },
                              { id: "spacious", label: "Spacious (32px)" },
                            ] as { id: WhiteboardGridSize; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateWhiteboardPrefs({ gridSize: opt.id })}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                                whiteboardPrefs.gridSize === opt.id
                                  ? "border-brand-primary/40 bg-brand-primary/12 text-fg-default"
                                  : "border-border-subtle bg-transparent text-fg-muted hover:border-border-strong hover:text-fg-default"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">Grid contrast</div>
                          <div className="text-xs text-fg-subtle">
                            Visibility of dots or grid lines on the canvas.
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(
                            [
                              { id: "subtle", label: "Subtle" },
                              { id: "medium", label: "Medium" },
                              { id: "strong", label: "Strong" },
                            ] as { id: WhiteboardGridOpacity; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateWhiteboardPrefs({ gridOpacity: opt.id })}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                                whiteboardPrefs.gridOpacity === opt.id
                                  ? "border-brand-primary/40 bg-brand-primary/12 text-fg-default"
                                  : "border-border-subtle bg-transparent text-fg-muted hover:border-border-strong hover:text-fg-default"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Interface & Ergonomics */}
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-fg-default">Interface &amp; Ergonomics</h3>
                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                      <div className="flex items-center justify-between gap-4 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">Snap to grid</div>
                          <div className="text-xs text-fg-subtle">
                            Align moved elements to the nearest grid point automatically.
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={whiteboardPrefs.snapToGrid}
                          onChange={() =>
                            updateWhiteboardPrefs({ snapToGrid: !whiteboardPrefs.snapToGrid })
                          }
                          label="Snap to grid"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-4 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">Show minimap</div>
                          <div className="text-xs text-fg-subtle">
                            Display the live overview minimap in the bottom-right corner.
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={whiteboardPrefs.showMinimap}
                          onChange={() =>
                            updateWhiteboardPrefs({ showMinimap: !whiteboardPrefs.showMinimap })
                          }
                          label="Show minimap"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-4 px-5 py-4">
                        <div>
                          <div className="text-[13px] font-medium text-fg-default">Compact toolbar dock</div>
                          <div className="text-xs text-fg-subtle">
                            Use a slimmer floating tool dock for maximum canvas space.
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={whiteboardPrefs.dockCompact}
                          onChange={() =>
                            updateWhiteboardPrefs({ dockCompact: !whiteboardPrefs.dockCompact })
                          }
                          label="Compact toolbar dock"
                        />
                      </div>
                    </div>
                  </section>
                </div>
              );
            })()}

            {/* 9. AI & MEMORY */}
            {activeSection === "ai" && (
              <div className="space-y-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                      AI &amp; Memory
                    </h2>
                    <p className="mt-1 text-xs text-fg-muted">
                      Configure default KogAI assistant behavior and workspace context rules. Changes save automatically.
                    </p>
                  </div>
                  {profileSaving && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle shrink-0">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving…</span>
                    </span>
                  )}
                </div>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-fg-default">
                      KogSync Credits &amp; Funding
                    </h3>
                    <button
                      type="button"
                      disabled={loadingAiCredits}
                      onClick={() => {
                        setLoadingAiCredits(true);
                        void fetch("/api/ai/credits", { cache: "no-store" })
                          .then((r) => (r.ok ? r.json() : null))
                          .then(
                            (
                              d: {
                                balance?: {
                                  available_credits?: number;
                                  reserved_credits?: number;
                                  lifetime_granted_credits?: number;
                                  lifetime_consumed_credits?: number;
                                };
                              } | null
                            ) => {
                              if (d?.balance) {
                                setAiCreditsSummary({
                                  available_credits: Number(d.balance.available_credits ?? 0),
                                  reserved_credits: Number(d.balance.reserved_credits ?? 0),
                                  lifetime_granted_credits: Number(
                                    d.balance.lifetime_granted_credits ?? 0
                                  ),
                                  lifetime_consumed_credits: Number(
                                    d.balance.lifetime_consumed_credits ?? 0
                                  ),
                                });
                              }
                            }
                          )
                          .finally(() => setLoadingAiCredits(false));
                      }}
                      title="Refresh credits balance"
                      aria-label="Refresh credits balance"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5${loadingAiCredits ? " animate-spin" : ""}`}
                      />
                    </button>
                  </div>

                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 px-5 py-4">
                      <div>
                        <div className="text-[11px] text-fg-subtle">Available credits</div>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-fg-default">
                          <Coins className="h-3.5 w-3.5 text-emerald-500" />
                          <span>
                            {loadingAiCredits && !aiCreditsSummary
                              ? "..."
                              : aiCreditsSummary
                                ? formatMicrocreditsAsCredits(aiCreditsSummary.available_credits)
                                : "0.00"}
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-fg-subtle">Reserved</div>
                        <div className="mt-1 text-sm font-semibold text-fg-default">
                          {aiCreditsSummary
                            ? formatMicrocreditsAsCredits(aiCreditsSummary.reserved_credits)
                            : "0.00"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-fg-subtle">Lifetime used</div>
                        <div className="mt-1 text-sm font-semibold text-fg-default">
                          {aiCreditsSummary
                            ? formatMicrocreditsAsCredits(aiCreditsSummary.lifetime_consumed_credits)
                            : "0.00"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-fg-subtle">Lifetime granted</div>
                        <div className="mt-1 text-sm font-semibold text-fg-default">
                          {aiCreditsSummary
                            ? formatMicrocreditsAsCredits(aiCreditsSummary.lifetime_granted_credits)
                            : "0.00"}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          AI billing mode
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Choose whether chat uses workspace KogSync Credits or your own provider API keys (BYOK).
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center rounded-lg border border-border-subtle bg-elevated/40 p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setAiFundingMode("kogsync_credits");
                              try {
                                window.localStorage.setItem(
                                  "kogsync_ai_funding_mode",
                                  "kogsync_credits"
                                );
                              } catch {
                                // ignore
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                              aiFundingMode === "kogsync_credits"
                                ? "surface-card text-fg-default shadow-xs"
                                : "text-fg-muted hover:text-fg-default"
                            }`}
                          >
                            <Coins className="h-3 w-3 text-emerald-500" />
                            <span>KogSync Credits</span>
                          </button>
                          <button
                            type="button"
                            disabled={!aiByokConfigured && aiFundingMode !== "byok"}
                            onClick={() => {
                              setAiFundingMode("byok");
                              try {
                                window.localStorage.setItem("kogsync_ai_funding_mode", "byok");
                              } catch {
                                // ignore
                              }
                            }}
                            title={
                              aiByokConfigured
                                ? "Use your workspace provider API keys"
                                : "Add a provider API key in Integrations to enable BYOK"
                            }
                            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              aiFundingMode === "byok"
                                ? "surface-card text-fg-default shadow-xs"
                                : "text-fg-muted hover:text-fg-default"
                            }`}
                          >
                            <KeyRound className="h-3 w-3 text-fg-muted" />
                            <span>BYOK</span>
                          </button>
                        </div>
                        {!aiByokConfigured && (
                          <Link
                            href="/settings/integrations"
                            className="rounded-lg border border-border-subtle bg-elevated/50 px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default"
                          >
                            Add keys
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Assistant defaults</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <label
                          htmlFor="ai-default-agent"
                          className="text-[13px] font-medium text-fg-default"
                        >
                          Default assistant
                        </label>
                        <div className="text-xs text-fg-subtle">
                          Selected automatically when starting a new thread.
                        </div>
                      </div>
                      <SettingsSelectMenu
                        id="ai-default-agent"
                        ariaLabel="Default assistant"
                        value={defaultAgent}
                        className="w-full sm:w-48"
                        options={[
                          { value: "core", label: "KogAI (Generalist)" },
                          { value: "researcher", label: "Researcher" },
                          { value: "summarizer", label: "Summarizer" },
                          { value: "architect", label: "Architect" },
                        ]}
                        onChange={(val) => {
                          const next = val as
                            | "core"
                            | "researcher"
                            | "summarizer"
                            | "architect";
                          setDefaultAgent(next);
                          void persistProfilePatch(
                            {
                              ai_preferences: {
                                default_agent: next,
                                response_style: responseStyle,
                                show_citations: showCitations,
                                auto_include_context: autoIncludeContext,
                              },
                            },
                            "AI preferences saved.",
                            "Profile",
                            "AI preferences updated"
                          );
                        }}
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">Response style</div>
                        <div className="text-xs text-fg-subtle">
                          Preferred depth and verbosity of AI replies.
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {(["concise", "balanced", "detailed"] as const).map((style) => (
                          <button
                            key={style}
                            type="button"
                            onClick={() => {
                              setResponseStyle(style);
                              void persistProfilePatch(
                                {
                                  ai_preferences: {
                                    default_agent: defaultAgent,
                                    response_style: style,
                                    show_citations: showCitations,
                                    auto_include_context: autoIncludeContext,
                                  },
                                },
                                "AI preferences saved.",
                                "Profile",
                                "AI preferences updated"
                              );
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                              responseStyle === style
                                ? "border-white/25 bg-white/[0.1] text-fg-default"
                                : "border-white/[0.08] bg-transparent text-fg-muted hover:text-fg-default"
                            }`}
                          >
                            {style}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          Show source citations
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Attach clickable workspace source pills to AI answers.
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={showCitations}
                        onChange={() => {
                          const next = !showCitations;
                          setShowCitations(next);
                          void persistProfilePatch(
                            {
                              ai_preferences: {
                                default_agent: defaultAgent,
                                response_style: responseStyle,
                                show_citations: next,
                                auto_include_context: autoIncludeContext,
                              },
                            },
                            "AI preferences saved.",
                            "Profile",
                            "AI preferences updated"
                          );
                        }}
                        label="Show source citations"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="text-[13px] font-medium text-fg-default">
                          Auto-include workspace context
                        </div>
                        <div className="text-xs text-fg-subtle">
                          Default new threads to search across all workspace zones.
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={autoIncludeContext}
                        onChange={() => {
                          const next = !autoIncludeContext;
                          setAutoIncludeContext(next);
                          void persistProfilePatch(
                            {
                              ai_preferences: {
                                default_agent: defaultAgent,
                                response_style: responseStyle,
                                show_citations: showCitations,
                                auto_include_context: next,
                              },
                            },
                            "AI preferences saved.",
                            "Profile",
                            "AI preferences updated"
                          );
                        }}
                        label="Auto-include workspace context"
                      />
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* 10. INTEGRATIONS */}
            {activeSection === "integrations" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                    Integrations
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Connect AI providers with your own API keys and sync your workspace tools.
                  </p>
                </div>

                {!isOwner ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
                    Only workspace owners can view, connect, or manage integrations and API keys.
                  </div>
                ) : (
                  <>

                {/* Category Pills + Search */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {INTEGRATION_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setIntegrationFilter(cat);
                          if (cat === "All" && mainScrollRef.current) {
                            const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                            mainScrollRef.current.scrollTo({
                              top: 0,
                              behavior: reduced ? "auto" : "smooth",
                            });
                          }
                        }}
                        className={`rounded-full border px-3 py-1 text-[11px] font-medium cursor-pointer ${
                          integrationFilter === cat
                            ? "border-border-strong bg-elevated text-fg-default"
                            : "border-border-subtle bg-transparent text-fg-muted hover:text-fg-default"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
                    <input
                      type="search"
                      name="integration-search"
                      autoComplete="off"
                      data-1p-ignore="true"
                      data-lpignore="true"
                      value={integrationQuery}
                      onChange={(e) => setIntegrationQuery(e.target.value)}
                      placeholder="Search apps & AI providers..."
                      aria-label="Search integrations"
                      className="w-full rounded-lg border border-border-subtle bg-elevated pl-8 pr-2.5 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-border-strong focus:outline-none"
                    />
                  </div>
                </div>

                {/* Categorized Sections */}
                <div className="space-y-8">
                  {INTEGRATION_CATEGORIES.filter(
                    (c) =>
                      c !== "All" &&
                      (integrationFilter === "All" || integrationFilter === c)
                  ).map((category) => {
                    const q = integrationQuery.trim().toLowerCase();
                    const items = INTEGRATION_CATALOG.filter((app) => {
                      if (app.category !== category) return false;
                      if (!q) return true;
                      return (
                        app.name.toLowerCase().includes(q) ||
                        app.summary.toLowerCase().includes(q) ||
                        app.description.toLowerCase().includes(q)
                      );
                    });

                    if (items.length === 0) return null;

                    const bundleMeta =
                      category === "Google Workspace"
                        ? { ecosystem: "google_workspace" as const, entryProvider: "gmail" }
                        : category === "Microsoft 365"
                          ? { ecosystem: "microsoft365" as const, entryProvider: "outlook" }
                          : null;
                    const bundleApps = bundleMeta
                      ? INTEGRATION_CATALOG.filter((c) => c.ecosystem === bundleMeta.ecosystem)
                      : [];
                    const bundleConnectedCount = bundleApps.filter(
                      (c) => workspaceIntegrations[c.id]?.status === "connected"
                    ).length;
                    const bundleAllConnected =
                      bundleApps.length > 0 && bundleConnectedCount === bundleApps.length;
                    const bundleReady = bundleMeta
                      ? Boolean(oauthReady[bundleMeta.entryProvider])
                      : false;

                    return (
                      <section
                        key={category}
                        id={`int-cat-${category.toLowerCase().replace(/\s+/g, "-")}`}
                        className="space-y-3 scroll-mt-16"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold text-fg-default">{category}</h3>
                          {bundleMeta && isOwner && (
                            <button
                              type="button"
                              disabled={!bundleReady}
                              onClick={() =>
                                void handleStartOAuth(
                                  bundleMeta.entryProvider,
                                  undefined,
                                  bundleMeta.ecosystem
                                )
                              }
                              title={
                                bundleReady
                                  ? `Connect all ${bundleApps.length} ${category} apps with one account`
                                  : `Configure OAuth credentials to enable ${category}`
                              }
                              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                bundleAllConnected
                                  ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/15"
                                  : "border border-border-strong bg-elevated text-fg-default hover:bg-surface"
                              }`}
                            >
                              {bundleAllConnected
                                ? `Connected (${bundleConnectedCount}/${bundleApps.length})`
                                : `Connect all ${bundleApps.length} with one account`}
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 items-start gap-3">
                          {items.map((app) => {
                            const keyInfo = app.isAiProvider ? aiProviderKeys[app.id] : undefined;
                            const conn = !app.isAiProvider ? workspaceIntegrations[app.id] : undefined;
                            const connected = app.isAiProvider
                              ? Boolean(keyInfo?.masked)
                              : Boolean(conn && conn.status !== "disconnected");
                            const isExpired = conn?.status === "expired";
                            const hasError = conn?.status === "error" || isExpired;
                            const isEditingKey = editingAiProviderId === app.id;
                            const isEditingInt = editingIntegrationId === app.id;
                            const isTesting = testingIntegrationId === app.id;
                            const isSyncing = syncingIntegrationId === app.id;
                            const supportsSync =
                              app.ecosystem === "microsoft365" ||
                              app.ecosystem === "google_workspace";
                            const isOAuthReady = Boolean(oauthReady[app.id]);
                            const oneTimeWebhookSecret = generatedWebhookSecrets[app.id];

                            const hasRequiredConfig = (app.configFields ?? []).every(
                              (f) => !f.required || Boolean(integrationConfigDraft[f.key]?.trim())
                            );
                            const hasRequiredSecret =
                              connected ||
                              app.authMode === "webhook" ||
                              app.authMode === "oauth2" ||
                              Boolean(integrationSecretDraft.trim());
                            const canSubmitIntegration = hasRequiredConfig && hasRequiredSecret;

                            return (
                              <div
                                key={app.id}
                                className="flex flex-col justify-between rounded-xl border border-border-subtle/80 bg-elevated/35 p-3.5 space-y-2.5 hover:border-border-strong/60"
                              >
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={app.logoSrc}
                                      alt={app.name}
                                      className={`h-5 w-5 shrink-0 object-contain${app.darkInvert ? " dark:invert" : ""}`}
                                    />
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="truncate text-[13px] font-medium text-fg-default">
                                          {app.name}
                                        </span>
                                        {connected && (
                                          <span
                                            title={isExpired ? "Expired" : hasError ? "Error" : "Connected"}
                                            aria-label={isExpired ? "Expired" : hasError ? "Error" : "Connected"}
                                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                              isExpired
                                                ? "bg-rose-500"
                                                : hasError
                                                  ? "bg-amber-500"
                                                  : "bg-emerald-500"
                                            }`}
                                          />
                                        )}
                                      </div>
                                      <div className="truncate text-[11px] text-fg-subtle">
                                        {keyInfo?.masked
                                          ? `Key ${keyInfo.masked}`
                                          : conn && (conn.display_label || conn.token_hint)
                                            ? conn.display_label || conn.token_hint
                                            : app.summary}
                                      </div>
                                    </div>
                                  </div>

                                  {app.isAiProvider ? (
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      {connected ? (
                                        <>
                                          <button
                                            type="button"
                                            disabled={isTesting}
                                            onClick={() => void handleTestIntegration(app.id, app.name)}
                                            title={isTesting ? "Testing connection..." : `Test ${app.name}`}
                                            aria-label={`Test ${app.name}`}
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface hover:text-fg-default cursor-pointer disabled:opacity-40"
                                          >
                                            {isTesting ? (
                                              <FastSpinner className="h-3.5 w-3.5" />
                                            ) : (
                                              <ShieldCheck className="h-3.5 w-3.5" />
                                            )}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingAiProviderId(isEditingKey ? null : app.id);
                                              setAiKeyDraft("");
                                            }}
                                            title={`Update ${app.name} key`}
                                            aria-label={`Update ${app.name} key`}
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface hover:text-fg-default cursor-pointer"
                                          >
                                            <KeyRound className="h-3.5 w-3.5" />
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingAiProviderId(isEditingKey ? null : app.id);
                                            setAiKeyDraft("");
                                          }}
                                          title={`Add ${app.name} key`}
                                          aria-label={`Add ${app.name} key`}
                                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-border-subtle px-2 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default hover:bg-surface cursor-pointer"
                                        >
                                          <Plus className="h-3 w-3" />
                                          <span>Key</span>
                                        </button>
                                      )}
                                    </div>
                                  ) : connected ? (
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      {supportsSync && !isExpired && (
                                        <button
                                          type="button"
                                          disabled={isSyncing}
                                          onClick={() => void handleSyncIntegration(app.id, app.name)}
                                          title={
                                            isSyncing
                                              ? "Syncing..."
                                              : conn?.sync_status === "error"
                                                ? "Retry sync"
                                                : "Sync now"
                                          }
                                          aria-label={isSyncing ? `Syncing ${app.name}` : `Sync ${app.name}`}
                                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface hover:text-fg-default cursor-pointer disabled:opacity-40"
                                        >
                                          {isSyncing ? (
                                            <FastSpinner className="h-3.5 w-3.5" />
                                          ) : (
                                            <RefreshCw className="h-3.5 w-3.5" />
                                          )}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={isTesting}
                                        onClick={() => void handleTestIntegration(app.id, app.name)}
                                        title={isTesting ? "Testing connection..." : `Test ${app.name}`}
                                        aria-label={`Test ${app.name}`}
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface hover:text-fg-default cursor-pointer disabled:opacity-40"
                                      >
                                        {isTesting ? (
                                          <FastSpinner className="h-3.5 w-3.5" />
                                        ) : (
                                          <ShieldCheck className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                      {isExpired &&
                                        (app.authMode === "oauth2" ||
                                          app.authMode === "oauth2_or_key") && (
                                          <button
                                            type="button"
                                            onClick={() => void handleStartOAuth(app.id)}
                                            title={`Reconnect ${app.name}`}
                                            aria-label={`Reconnect ${app.name}`}
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                                          >
                                            <Plug className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      <HoldButton
                                        type="button"
                                        title={`Hold to disconnect ${app.name}`}
                                        aria-label={`Hold to disconnect ${app.name}`}
                                        disabled={integrationSaving}
                                        onConfirm={() =>
                                          void handleDisconnectIntegration(app.id, app.name)
                                        }
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer disabled:opacity-40"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </HoldButton>
                                    </div>
                                  ) : app.authMode === "oauth2" && !app.configFields ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleStartOAuth(app.id)}
                                      title={
                                        isOAuthReady
                                          ? `Connect ${app.name}`
                                          : `OAuth credentials not yet configured for ${app.name}`
                                      }
                                      aria-label={`Connect ${app.name}`}
                                      className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer ${
                                        isOAuthReady
                                          ? "border-border-subtle text-fg-default hover:border-border-strong hover:bg-surface"
                                          : "border-border-subtle/60 text-fg-muted hover:text-fg-default"
                                      }`}
                                    >
                                      <Plug className="h-3 w-3" />
                                      <span>Connect</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isEditingInt) {
                                          setEditingIntegrationId(null);
                                        } else {
                                          setEditingIntegrationId(app.id);
                                          setIntegrationSecretDraft("");
                                          const defaults: Record<string, string> = {};
                                          for (const f of app.configFields ?? []) {
                                            if (f.defaultValue) defaults[f.key] = f.defaultValue;
                                          }
                                          setIntegrationConfigDraft(defaults);
                                        }
                                      }}
                                      title={`${app.authMode === "oauth2" ? "Connect" : "Setup"} ${app.name}`}
                                      aria-label={`${app.authMode === "oauth2" ? "Connect" : "Setup"} ${app.name}`}
                                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border-subtle px-2 text-[11px] font-medium text-fg-muted hover:border-border-strong hover:text-fg-default hover:bg-surface cursor-pointer"
                                    >
                                      <SlidersHorizontal className="h-3 w-3" />
                                      <span>{app.authMode === "oauth2" ? "Connect" : "Setup"}</span>
                                    </button>
                                  )}
                                </div>

                                {(conn?.last_error ||
                                  (supportsSync &&
                                    connected &&
                                    (conn?.last_synced_at ||
                                      conn?.last_sync_error ||
                                      conn?.sync_status === "syncing" ||
                                      isSyncing)) ||
                                  oneTimeWebhookSecret) && (
                                  <div className="space-y-1">
                                    {conn?.last_error && (
                                      <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-400">
                                        {humanizeIntegrationError(conn.last_error, app.name)}
                                      </p>
                                    )}
                                    {supportsSync &&
                                      connected &&
                                      (conn?.last_synced_at ||
                                        conn?.last_sync_error ||
                                        conn?.sync_status === "syncing" ||
                                        isSyncing) && (
                                        <div className="space-y-0.5 text-[11px] text-fg-subtle">
                                          {conn?.sync_status === "syncing" || isSyncing ? (
                                            <div>Syncing workspace data...</div>
                                          ) : conn?.last_synced_at ? (
                                            <div>
                                              Synced · {conn.synced_item_count ?? 0} items ·{" "}
                                              {new Date(conn.last_synced_at).toLocaleString()}
                                            </div>
                                          ) : null}
                                          {conn?.last_sync_error &&
                                            humanizeIntegrationError(conn.last_sync_error, app.name) !==
                                              humanizeIntegrationError(conn?.last_error, app.name) && (
                                              <p className="text-amber-700 dark:text-amber-400">
                                                {humanizeIntegrationError(conn.last_sync_error, app.name)}
                                              </p>
                                            )}
                                        </div>
                                      )}
                                    {oneTimeWebhookSecret && (
                                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10px] text-emerald-800 dark:text-emerald-200 break-all">
                                        <span>Signing secret (copy now): {oneTimeWebhookSecret}</span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            void navigator.clipboard?.writeText(oneTimeWebhookSecret);
                                            showToast("Webhook signing secret copied.");
                                          }}
                                          aria-label="Copy signing secret"
                                          className="shrink-0 rounded p-1 hover:bg-emerald-500/20 cursor-pointer"
                                        >
                                          <Copy className="h-3 w-3" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {isEditingInt && !app.isAiProvider && (
                                  <div className="pt-2 border-t border-border-subtle space-y-2">
                                    {app.authMode === "oauth2_or_key" && (
                                      <div className="flex items-center justify-between gap-2 pb-1">
                                        <span className="text-[11px] text-fg-subtle">
                                          Primary: OAuth 2.0
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => void handleStartOAuth(app.id)}
                                          className="rounded-md bg-brand-primary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-primary/90 cursor-pointer"
                                        >
                                          Connect with OAuth
                                        </button>
                                      </div>
                                    )}
                                    {app.configFields?.map((field) => {
                                      const inputId = `int-${app.id}-${field.key}`;
                                      return (
                                        <div key={field.key}>
                                          <label
                                            htmlFor={inputId}
                                            className="block text-[10px] text-fg-subtle mb-1"
                                          >
                                            {field.label}
                                          </label>
                                          <input
                                            id={inputId}
                                            type="text"
                                            value={integrationConfigDraft[field.key] ?? ""}
                                            onChange={(e) =>
                                              setIntegrationConfigDraft((prev) => ({
                                                ...prev,
                                                [field.key]: e.target.value,
                                              }))
                                            }
                                            placeholder={field.placeholder}
                                            className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-[11px] text-fg-default placeholder:text-fg-subtle focus:border-border-strong focus:outline-none"
                                          />
                                        </div>
                                      );
                                    })}
                                    {app.authMode !== "oauth2" && (
                                      <div>
                                        <label
                                          htmlFor={`int-${app.id}-secret`}
                                          className="block text-[10px] text-fg-subtle mb-1"
                                        >
                                          {app.keyLabel || "Token / API Key"}
                                        </label>
                                        <input
                                          id={`int-${app.id}-secret`}
                                          name={`int-${app.id}-secret`}
                                          type="password"
                                          autoComplete="new-password"
                                          data-1p-ignore="true"
                                          data-lpignore="true"
                                          value={integrationSecretDraft}
                                          onChange={(e) => setIntegrationSecretDraft(e.target.value)}
                                          placeholder={app.keyPlaceholder || "Paste token..."}
                                          aria-label={`${app.name} credential`}
                                          className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 font-mono text-[11px] text-fg-default placeholder:text-fg-subtle focus:border-border-strong focus:outline-none"
                                        />
                                      </div>
                                    )}
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5">
                                        {app.authMode === "oauth2" ? (
                                          <Button
                                            type="button"
                                            variant="primary"
                                            size="sm"
                                            disabled={!hasRequiredConfig}
                                            onClick={() => {
                                              if (app.id === "shopify") {
                                                const domain = (integrationConfigDraft.shopDomain ?? "").trim();
                                                void handleStartOAuth("shopify", domain);
                                              } else {
                                                const env = (integrationConfigDraft.environment ?? "").trim().toLowerCase();
                                                void handleStartOAuth(
                                                  app.id,
                                                  undefined,
                                                  undefined,
                                                  env || undefined
                                                );
                                              }
                                            }}
                                          >
                                            {`Continue to ${app.name} OAuth`}
                                          </Button>
                                        ) : (
                                          <Button
                                            type="button"
                                            variant="primary"
                                            size="sm"
                                            disabled={integrationSaving || !canSubmitIntegration}
                                            onClick={() => void handleSaveIntegration(app)}
                                          >
                                            {integrationSaving
                                              ? "Saving..."
                                              : app.authMode === "webhook"
                                                ? "Save webhook"
                                                : "Save & verify"}
                                          </Button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingIntegrationId(null);
                                            setIntegrationSecretDraft("");
                                            setIntegrationConfigDraft({});
                                          }}
                                          className="text-[11px] text-fg-subtle hover:text-fg-default cursor-pointer"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                )}

                                {isEditingKey && (
                                  <div className="pt-2 border-t border-white/[0.06] space-y-2">
                                    <input
                                      name={`ai-${app.id}-key`}
                                      type="password"
                                      autoComplete="new-password"
                                      data-1p-ignore="true"
                                      data-lpignore="true"
                                      value={aiKeyDraft}
                                      onChange={(e) => setAiKeyDraft(e.target.value)}
                                      placeholder={app.keyPlaceholder || "Paste API key..."}
                                      aria-label={`${app.name} API key`}
                                      className="w-full rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 py-1.5 font-mono text-[11px] text-fg-default placeholder:text-fg-subtle focus:outline-none"
                                    />
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={aiKeySaving || !aiKeyDraft.trim()}
                                          onClick={() =>
                                            void handleSaveAiProviderKey(app.id, app.name)
                                          }
                                          className="rounded-md bg-[#dfdfe0] px-2.5 py-1 text-[11px] font-semibold text-[#060608] hover:bg-white disabled:opacity-40 cursor-pointer"
                                        >
                                          {aiKeySaving ? "Saving..." : "Save key"}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingAiProviderId(null);
                                            setAiKeyDraft("");
                                          }}
                                          className="text-[11px] text-fg-subtle hover:text-fg-default cursor-pointer"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                      {connected && (
                                        <HoldButton
                                          type="button"
                                          title="Hold to remove API key"
                                          disabled={aiKeySaving}
                                          onConfirm={() =>
                                            void handleRemoveAiProviderKey(app.id, app.name)
                                          }
                                          className="rounded px-1.5 py-0.5 text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                                        >
                                          Remove
                                        </HoldButton>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
                  </>
                )}
              </div>
            )}

            {/* 11. API & KEYS */}
            {activeSection === "api" && (
              <div className="space-y-8">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-fg-default">
                    API &amp; Keys
                  </h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    Create and manage personal access tokens for workspace integrations.
                  </p>
                </div>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Generate token</h3>
                  <form
                    onSubmit={handleCreateToken}
                    className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      value={tokenName}
                      onChange={(e) => setTokenName(e.target.value)}
                      placeholder="Token name (e.g. CI Automation)"
                      aria-label="Token name"
                      className="flex-1 min-w-[180px] rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!tokenName.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#dfdfe0] px-3 py-1.5 text-xs font-semibold text-[#060608] hover:bg-white disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Create key</span>
                    </button>
                  </form>

                  {revealedToken && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-emerald-300">
                          Copy your new token now — it won&apos;t be shown again.
                        </div>
                        <div className="mt-1 font-mono text-xs text-fg-default break-all">
                          {revealedToken}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(revealedToken);
                          setCopiedToken(true);
                          setTimeout(() => setCopiedToken(false), 1500);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-black/30 px-2.5 py-1 text-xs text-emerald-300 cursor-pointer"
                      >
                        {copiedToken ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedToken ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                  )}
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-fg-default">Active keys</h3>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {tokens.length === 0 ? (
                      <div className="px-5 py-6 text-center text-xs text-fg-subtle">
                        No personal access tokens created yet.
                      </div>
                    ) : (
                      tokens.map((tok) => (
                        <div
                          key={tok.id}
                          className="flex items-center justify-between gap-4 px-5 py-3.5"
                        >
                          <div>
                            <div className="text-[13px] font-medium text-fg-default">{tok.name}</div>
                            <div className="font-mono text-[11px] text-fg-subtle">
                              {tok.prefix} · Created {tok.createdAt}
                            </div>
                          </div>
                          <HoldButton
                            type="button"
                            title="Hold to revoke token"
                            onConfirm={() => {
                              setTokens((prev) => prev.filter((t) => t.id !== tok.id));
                              appendAudit("Security", "API token revoked", `Revoked "${tok.name}"`);
                            }}
                            className="rounded px-1.5 py-0.5 text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
                          >
                            Revoke
                          </HoldButton>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            )}
            </TabTransition>
          </div>
        </main>
      </div>

      {/* Change Email Confirmation Dialog */}
      <Dialog open={emailModalOpen} onOpenChange={setEmailModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change Email Address</DialogTitle>
            <DialogDescription>
              Confirm your current password. A confirmation link will be sent to your new email
              address before your sign-in email updates.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleChangeEmail(e)} className="space-y-3">
            <div>
              <label htmlFor="modal-new-email" className="block text-xs font-medium text-fg-muted mb-1">
                New email address
              </label>
              <input
                id="modal-new-email"
                autoFocus
                type="email"
                required
                value={newEmailInput}
                onChange={(e) => setNewEmailInput(e.target.value)}
                placeholder="new-email@company.com"
                className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="modal-email-password" className="block text-xs font-medium text-fg-muted mb-1">
                Current password
              </label>
              <input
                id="modal-email-password"
                type="password"
                required
                autoComplete="current-password"
                value={emailCurrentPassword}
                onChange={(e) => setEmailCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
              />
            </div>
            {emailError && <div className="text-xs text-rose-400">{emailError}</div>}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setEmailModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={emailSaving || !newEmailInput.trim() || !emailCurrentPassword}
              >
                {emailSaving && <Loader2 className="animate-spin" />}
                <span>Send confirmation</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm 2FA Removal Dialog */}
      <Dialog
        open={Boolean(unenrollFactorId)}
        onOpenChange={(open) => {
          if (!open) {
            setUnenrollFactorId(null);
            setUnenrollPassword("");
            setUnenrollError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove Authenticator App</DialogTitle>
            <DialogDescription>
              Enter your current password to disable two-factor authentication on your account.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleUnenrollMfa(e)} className="space-y-3">
            <div>
              <label htmlFor="modal-unenroll-pass" className="block text-xs font-medium text-fg-muted mb-1">
                Current password
              </label>
              <input
                id="modal-unenroll-pass"
                autoFocus
                type="password"
                required
                autoComplete="current-password"
                value={unenrollPassword}
                onChange={(e) => setUnenrollPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
              />
            </div>
            {unenrollError && <div className="text-xs text-rose-400">{unenrollError}</div>}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setUnenrollFactorId(null);
                  setUnenrollPassword("");
                  setUnenrollError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={mfaBusy || !unenrollPassword}
              >
                {mfaBusy && <Loader2 className="animate-spin" />}
                <span>Confirm removal</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
