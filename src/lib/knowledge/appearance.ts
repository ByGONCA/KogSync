export interface PageCoverPreset {
  id: string;
  label: string;
  gradient: string;
}

export const PAGE_COVER_PRESETS: PageCoverPreset[] = [
  {
    id: "gradient:slate-dusk",
    label: "Slate Dusk",
    gradient: "linear-gradient(135deg, #1e293b 0%, #334155 50%, #0f172a 100%)",
  },
  {
    id: "gradient:indigo-horizon",
    label: "Indigo Horizon",
    gradient: "linear-gradient(135deg, #312e81 0%, #4338ca 50%, #1e1b4b 100%)",
  },
  {
    id: "gradient:emerald-mist",
    label: "Emerald Mist",
    gradient: "linear-gradient(135deg, #064e3b 0%, #047857 50%, #022c22 100%)",
  },
  {
    id: "gradient:amber-sunset",
    label: "Amber Sunset",
    gradient: "linear-gradient(135deg, #78350f 0%, #b45309 50%, #451a03 100%)",
  },
  {
    id: "gradient:rose-quartz",
    label: "Rose Quartz",
    gradient: "linear-gradient(135deg, #881337 0%, #be123c 50%, #4c0519 100%)",
  },
  {
    id: "gradient:ocean-deep",
    label: "Ocean Deep",
    gradient: "linear-gradient(135deg, #0c4a6e 0%, #0369a1 50%, #082f49 100%)",
  },
];

export const PAGE_ICON_PRESETS = [
  "📄",
  "📝",
  "📌",
  "💡",
  "🚀",
  "📊",
  "🔒",
  "⚡",
  "🎯",
  "🧠",
  "📅",
  "✅",
  "🛠️",
  "🌟",
] as const;

export function isValidPageCoverUrl(value: string): boolean {
  if (value.startsWith("gradient:")) {
    return PAGE_COVER_PRESETS.some((p) => p.id === value);
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function resolvePageCoverGradient(coverUrl: string | null | undefined): string | null {
  if (!coverUrl || !coverUrl.startsWith("gradient:")) return null;
  return PAGE_COVER_PRESETS.find((p) => p.id === coverUrl)?.gradient ?? null;
}
