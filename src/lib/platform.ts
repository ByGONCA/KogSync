export type ClientPlatform = "macos" | "ios" | "windows" | "android" | "linux";

export interface PlatformShortcutInfo {
  platform: ClientPlatform;
  isApple: boolean;
  modKey: string;
  altKey: string;
  shiftKey: string;
  label: string;
}

/**
 * Detects the client operating system from navigator.userAgent / platform.
 * Defaults to "windows" during SSR to avoid hydration mismatch until mounted.
 */
export function detectClientPlatform(): ClientPlatform {
  if (typeof navigator === "undefined") return "windows";
  const ua = navigator.userAgent || "";
  const plat = (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    "";

  if (/iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(plat) && navigator.maxTouchPoints > 1)) {
    return "ios";
  }
  if (/Mac/i.test(plat) || /Macintosh|Mac OS X/i.test(ua)) {
    return "macos";
  }
  if (/Android/i.test(ua)) {
    return "android";
  }
  if (/Win/i.test(plat) || /Windows/i.test(ua)) {
    return "windows";
  }
  if (/Linux/i.test(plat) || /Linux/i.test(ua)) {
    return "linux";
  }
  return "windows";
}

export function getPlatformShortcutInfo(platform: ClientPlatform): PlatformShortcutInfo {
  const isApple = platform === "macos" || platform === "ios";
  const labelMap: Record<ClientPlatform, string> = {
    macos: "macOS",
    ios: "iOS / iPadOS",
    windows: "Windows",
    android: "Android",
    linux: "Linux",
  };

  return {
    platform,
    isApple,
    modKey: isApple ? "⌘" : "Ctrl",
    altKey: isApple ? "⌥" : "Alt",
    shiftKey: isApple ? "⇧" : "Shift",
    label: labelMap[platform],
  };
}

export const SIDEBAR_SHORTCUT_MAP: Record<string, string> = {
  ask: "1",
  dashboard: "2",
  inbox: "3",
  notes: "4",
  memory: "5",
  tasks: "6",
  whiteboards: "7",
  meetings: "8",
  documents: "9",
  contracts: "0",
  workflows: "A",
  automations: "B",
  analytics: "C",
  invoices: "D",
};

export const SHORTCUT_TO_VIEW: Record<string, string> = Object.fromEntries(
  Object.entries(SIDEBAR_SHORTCUT_MAP).map(([view, key]) => [key.toLowerCase(), view])
);

export const DEFAULT_KEYBINDS: Record<string, string> = {
  commandPalette: "mod+k",
  toggleSidebar: "mod+b",
  openSettings: "mod+,",
  jumpSettings: "alt+s",
  nav_ask: "alt+1",
  nav_dashboard: "alt+2",
  nav_inbox: "alt+3",
  nav_notes: "alt+4",
  nav_memory: "alt+5",
  nav_tasks: "alt+6",
  nav_whiteboards: "alt+7",
  nav_meetings: "alt+8",
  nav_documents: "alt+9",
  nav_contracts: "alt+0",
  nav_workflows: "alt+a",
  nav_automations: "alt+b",
  nav_analytics: "alt+c",
  nav_invoices: "alt+d",
};

export function eventToCombo(e: KeyboardEvent): string | null {
  if (!e.key) return null;
  const rawKey = e.key.toLowerCase();
  if (rawKey === "control" || rawKey === "meta" || rawKey === "alt" || rawKey === "shift") {
    return null;
  }
  const hasMod = e.metaKey || e.ctrlKey;
  const hasAlt = e.altKey;
  if (!hasMod && !hasAlt) return null;

  const parts: string[] = [];
  if (hasMod) parts.push("mod");
  if (hasAlt) parts.push("alt");
  if (e.shiftKey) parts.push("shift");
  parts.push(rawKey === " " ? "space" : rawKey);
  return parts.join("+");
}

export function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  if (!combo || !e.key) return false;
  const parts = combo.toLowerCase().split("+");
  const key = parts[parts.length - 1];
  const wantMod = parts.includes("mod");
  const wantAlt = parts.includes("alt");
  const wantShift = parts.includes("shift");
  const eventKey = e.key.toLowerCase() === " " ? "space" : e.key.toLowerCase();

  return (
    Boolean(e.metaKey || e.ctrlKey) === wantMod &&
    e.altKey === wantAlt &&
    e.shiftKey === wantShift &&
    eventKey === key
  );
}

export function formatComboParts(combo: string, info: PlatformShortcutInfo): string[] {
  return combo.split("+").map((part) => {
    const p = part.toLowerCase();
    if (p === "mod") return info.modKey;
    if (p === "alt") return info.altKey;
    if (p === "shift") return info.shiftKey;
    if (p === "space") return "Space";
    return p.length === 1 ? p.toUpperCase() : p;
  });
}
