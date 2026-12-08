export const SETTINGS_SECTION_IDS = [
  "profile",
  "preferences",
  "notifications",
  "shortcuts",
  "general",
  "people",
  "security",
  "audit",
  "sidebar",
  "whiteboard",
  "ai",
  "integrations",
  "api",
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = "profile";

export const SETTINGS_SECTION_TITLES: Record<SettingsSectionId, string> = {
  profile: "Profile",
  preferences: "Preferences",
  notifications: "Notifications",
  shortcuts: "Keyboard Shortcuts",
  general: "General",
  people: "People",
  security: "Security & Permissions",
  audit: "Audit Log",
  sidebar: "Sidebar",
  whiteboard: "Whiteboard",
  ai: "AI & Memory",
  integrations: "Integrations",
  api: "API & Keys",
};

const SECTION_SET = new Set<string>(SETTINGS_SECTION_IDS);

export function isSettingsSectionId(value: string): value is SettingsSectionId {
  return SECTION_SET.has(value);
}

export function settingsSectionFromPath(
  pathname: string | null | undefined
): SettingsSectionId {
  if (!pathname) return DEFAULT_SETTINGS_SECTION;
  const match = pathname.match(/^\/settings\/([^/?#]+)/);
  if (match && isSettingsSectionId(match[1])) {
    return match[1];
  }
  return DEFAULT_SETTINGS_SECTION;
}
