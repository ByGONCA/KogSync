export interface AvatarPreset {
  id: string;
  label: string;
  gradient: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: "obsidian", label: "Obsidian", gradient: "from-zinc-700 via-zinc-800 to-zinc-950" },
  { id: "emerald", label: "Emerald", gradient: "from-emerald-400 via-teal-500 to-emerald-800" },
  { id: "iris", label: "Iris", gradient: "from-violet-400 via-indigo-500 to-purple-900" },
  { id: "amber", label: "Sunset", gradient: "from-amber-300 via-orange-500 to-rose-700" },
  { id: "ocean", label: "Ocean", gradient: "from-sky-400 via-blue-500 to-indigo-800" },
  { id: "rose", label: "Rose", gradient: "from-rose-400 via-pink-500 to-fuchsia-800" },
  { id: "mint", label: "Mint", gradient: "from-teal-300 via-cyan-500 to-sky-700" },
  { id: "silver", label: "Silver", gradient: "from-zinc-200 via-zinc-400 to-zinc-700" },
];

export function getAvatarGradient(presetId?: string): string | null {
  if (!presetId || presetId === "obsidian") return null;
  return AVATAR_PRESETS.find((p) => p.id === presetId)?.gradient ?? null;
}
