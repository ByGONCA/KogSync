export type CalendarProviderId =
  | "google-calendar"
  | "outlook-calendar"
  | "google-meet"
  | "zoom"
  | "microsoft-teams"
  | "asana"
  | "clickup"
  | "trello"
  | "linear"
  | "jira"
  | "github"
  | "gitlab";

export type CalendarItemSource = "native" | CalendarProviderId;

export type CalendarItemKind = "event" | "meeting" | "task" | "issue" | "reminder";

export type CalendarViewMode = "month" | "week" | "day" | "agenda";

export interface UnifiedCalendarItem {
  id: string;
  externalId?: string;
  source: CalendarItemSource;
  kind: CalendarItemKind;
  title: string;
  description: string;
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  location: string | null;
  meetingUrl: string | null;
  sourceUrl: string | null;
  organizer: string | null;
  status: string | null;
  completed: boolean;
  editable: boolean;
  providerName: string;
  providerLogoSrc: string | null;
  providerDarkInvert?: boolean;
}

export interface CalendarProviderStatus {
  providerId: CalendarProviderId;
  name: string;
  category: string;
  logoSrc: string;
  darkInvert?: boolean;
  authMode: "api_key" | "oauth2" | "oauth2_or_key" | "webhook";
  connected: boolean;
  oauthConfigured: boolean;
  reconnectRequired?: boolean;
  rateLimited?: boolean;
  accountLabel: string | null;
  error?: string;
  itemCount?: number;
}

export interface CalendarFeedResponse {
  items: UnifiedCalendarItem[];
  providers: CalendarProviderStatus[];
  window: {
    start: string;
    end: string;
  };
  fetchedAt: string;
}

export const CALENDAR_PROVIDER_IDS: readonly CalendarProviderId[] = [
  "google-calendar",
  "outlook-calendar",
  "google-meet",
  "zoom",
  "microsoft-teams",
  "asana",
  "clickup",
  "trello",
  "linear",
  "jira",
  "github",
  "gitlab",
] as const;
