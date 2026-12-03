import type { Workspace, WorkspaceMembership } from "@/types/database";
import type { WhiteboardUiSettings } from "@/lib/whiteboards/settings";

export type DashboardViewId =
  | "dashboard"
  | "ask"
  | "inbox"
  | "emails"
  | "calendar"
  | "tasks"
  | "notes"
  | "whiteboards"
  | "meetings"
  | "documents"
  | "contracts"
  | "collections"
  | "workflows"
  | "memory"
  | "automations"
  | "analytics"
  | "invoices"
  | "settings";

export type DashboardSubTab =
  | "overview"
  | "sync"
  | "queries"
  | "chat"
  | "health"
  | "workspace"
  | (string & {});

export interface OverviewTab {
  id: string;
  label: string;
}

export type PresenceStatus = "online" | "away" | "dnd";

export interface WorkingTimeInterval {
  start: string;
  end: string;
}

export interface WorkingDaySchedule {
  enabled: boolean;
  start?: string;
  end?: string;
  intervals?: WorkingTimeInterval[];
}

export type WorkingWeekSchedule = Record<string, WorkingDaySchedule>;

export interface UserSettingsMetadata {
  full_name?: string;
  job_title?: string;
  avatar_preset?: string;
  timezone?: string;
  working_hours_start?: string;
  working_hours_end?: string;
  working_days?: string[];
  working_schedule?: WorkingWeekSchedule;
  preferences?: {
    density?: "comfortable" | "compact";
    reduce_motion?: boolean;
    date_format?: "MMM D, YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD";
    default_landing_view?: "dashboard" | "ask" | "notes" | "inbox";
  };
  notifications?: {
    digest_enabled?: boolean;
    digest_frequency?: "daily" | "weekly" | "off";
    mentions_enabled?: boolean;
    ai_completion_alerts?: boolean;
    quiet_hours_enabled?: boolean;
    quiet_hours_start?: string;
    quiet_hours_end?: string;
  };
  sidebar_sections?: {
    knowledge?: boolean;
    yourSpace?: boolean;
    company?: boolean;
    finance?: boolean;
  };
  whiteboard_preferences?: Partial<WhiteboardUiSettings>;
  ai_preferences?: {
    default_agent?: "core" | "researcher" | "summarizer" | "architect";
    response_style?: "concise" | "balanced" | "detailed";
    show_citations?: boolean;
    auto_include_context?: boolean;
  };
  security_preferences?: {
    email_2fa_enabled?: boolean;
  };
  connected_integrations?: string[];
  ai_provider_keys?: Record<string, { masked?: string; updatedAt?: string }>;
  keybinds?: Record<string, string>;
}

export interface DashboardUser {
  id: string;
  email: string;
  displayName: string;
  initials: string;
  avatarPreset?: string;
  metadata?: UserSettingsMetadata;
}

export interface DashboardShellProps {
  user: DashboardUser;
  workspace: Workspace | null;
  membership: WorkspaceMembership | null;
  workspaceError?: string;
  children?: React.ReactNode;
}
