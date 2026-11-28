# KogSync Subagent Avatar & Identity System (Orca & GTA VI Style)

> **Goal**: Empower users to customize and personalize their AI subagents with high-identity visual avatars, custom logos/icons, and preset character badges—mirroring the feel of **Orca’s Bot Mascot Picker** and **GTA VI’s stylized character contact avatars**.

---

## 1. How Orca Does It (The Reference Architecture)

Under the hood in Orca (`C:\Users\gonca\AppData\Local\Programs\orca\resources\app.asar.unpacked\out\shared\bot-avatar.js`), every bot's avatar follows a strict discriminated union:

```ts
type BotAvatar = 
  | { type: 'mascot'; id: 'A1' | 'B1' | 'D1' | 'E1' | ... } // Curated shipped mascot icons
  | { type: 'upload'; filename: 'avatar.png' }               // Custom user image (512x512 PNG, max 2MB)
  | { type: 'emoji'; emoji: string };                        // Quick fallback
```

When creating or editing a bot:
1. **Curated Mascot Carousel / Grid**: Orca ships a set of distinctive visual icons/mascots (`A1` through `T1`). Users can click to select their favorite mascot.
2. **Custom Upload Dropzone**: Users can drag and drop their own logo or picture, cropped square to 512×512px.
3. **Random Roll**: A dice button picks a random mascot if the user doesn't pick one.

---

## 2. The GTA VI & Cyber-SaaS Aesthetic for KogSync

GTA VI’s in-game social/messaging apps (*WhatUp*, *Lifeinvader*, *Bleeter*) use **punchy, stylized character avatars**:
- Bold, high-contrast character portraits.
- Crisp duotone or cyber-gradient circular frames.
- Distinct thematic personas (The Hacker, The Fixer, The Operative, The Executive, The Street Scout, The Sentinel).

In **KogSync**, we blend this GTA VI character punch with KogSync’s sleek dark-mode carbon canvas (`#0C0C0E` / `#141416` / `#22D3EE`).

---

## 3. KogSync Curated Avatar Catalog (24 Presets)

We divide the built-in preset avatars into 4 distinct persona categories that users can choose from when creating a subagent:

### Category 1: "The Operatives" (GTA VI Stylized Cyber Characters)
- `operative-cipher`: Neon-hooded cybersecurity specialist with glowing visor.
- `operative-blaze`: Street-smart fast runner with amber aviators.
- `operative-ghost`: Stealth data architect in matte black tactical coat.
- `operative-vixen`: High-tech data broker with violet holographic spectacles.
- `operative-titan`: Heavy-duty database muscle with titanium jaw plating.
- `operative-zero`: Pure digital silhouette with glitch-scanline eyes.

### Category 2: "The Droids" (Tactile Hardware & Robotics)
- `droid-kogi`: The official KogSync orb droid with dual orbit rings (Arctic Cyan).
- `droid-scout`: Insectoid multi-optic drone with directional dish.
- `droid-prism`: Floating polyhedral quartz crystal with pulsing inner core.
- `droid-sentinel`: Armored cube unit with an emerald shield visor.
- `droid-relay`: High-speed communications capsule with dual antennas.
- `droid-spark`: Compact spherical bot with expressive LED pixel eyes.

### Category 3: "The Minimalist Monograms & Glyphs"
- `glyph-sync`: Dynamic intertwining Möbius sync loops (`#22D3EE`).
- `glyph-terminal`: Monospace command prompt bracket `>_` with green phosphor glow.
- `glyph-radar`: Sweeping radar rings in deep obsidian and emerald.
- `glyph-neural`: Synaptic branching node network.
- `glyph-shield`: High-density cryptographic lock badge.
- `glyph-bolt`: Precision lightning pulse inside a beveled hex frame.

### Category 4: "Custom Upload & Emoji"
- `upload`: User uploads any custom PNG/WebP/JPG (square, stored in Supabase Storage).
- `emoji`: Single expressive emoji against a gradient tile.

---

## 4. UI Specification: The Subagent Avatar Picker Component

Here is the production-ready React component for KogSync’s bot creation modal.

```tsx
// src/components/agents/AvatarPickerModal.tsx
"use client";

import React, { useState, useRef } from "react";
import { Upload, Shuffle, Check, Bot, Sparkles, User, ShieldCheck } from "lucide-react";

export interface AgentAvatarSelection {
  type: "preset" | "upload" | "emoji";
  value: string; // preset id, uploaded image URL, or emoji
}

interface AvatarPickerProps {
  currentAvatar?: AgentAvatarSelection;
  onSelect: (avatar: AgentAvatarSelection) => void;
}

export const AVATAR_PRESETS = [
  // Operatives (GTA VI inspired)
  { id: "operative-cipher", label: "Cipher", category: "operatives", icon: "🕶️", bg: "from-cyan-900 to-slate-900" },
  { id: "operative-blaze", label: "Blaze", category: "operatives", icon: "⚡", bg: "from-amber-900 to-slate-900" },
  { id: "operative-ghost", label: "Ghost", category: "operatives", icon: "👤", bg: "from-slate-800 to-zinc-950" },
  { id: "operative-vixen", label: "Vixen", category: "operatives", icon: "🔮", bg: "from-purple-900 to-slate-900" },
  
  // Droids & Mascots
  { id: "droid-kogi", label: "Kogi", category: "droids", icon: "🤖", bg: "from-cyan-950 to-blue-900" },
  { id: "droid-scout", label: "Scout", category: "droids", icon: "📡", bg: "from-emerald-950 to-slate-900" },
  { id: "droid-prism", label: "Prism", category: "droids", icon: "💎", bg: "from-indigo-950 to-violet-900" },
  { id: "droid-sentinel", label: "Sentinel", category: "droids", icon: "🛡️", bg: "from-teal-950 to-slate-900" },

  // Abstract Glyphs
  { id: "glyph-terminal", label: "Terminal", category: "glyphs", icon: ">_", bg: "from-zinc-900 to-black font-mono text-emerald-400 font-bold" },
  { id: "glyph-sync", label: "Sync Core", category: "glyphs", icon: "∞", bg: "from-blue-950 to-slate-950 text-cyan-400 font-bold" },
  { id: "glyph-neural", label: "Neural", category: "glyphs", icon: "✦", bg: "from-violet-950 to-black text-iris font-bold" },
];

export const AvatarPicker: React.FC<AvatarPickerProps> = ({
  currentAvatar = { type: "preset", value: "droid-kogi" },
  onSelect,
}) => {
  const [activeTab, setActiveTab] = useState<"preset" | "upload">("preset");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleRandomize = () => {
    const randomPreset = AVATAR_PRESETS[Math.floor(Math.random() * AVATAR_PRESETS.length)];
    onSelect({ type: "preset", value: randomPreset.id });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      onSelect({ type: "upload", value: url });
    }
  };

  return (
    <div className="w-full max-w-md p-4 rounded-2xl bg-surface border border-border-subtle shadow-2xl">
      {/* Header with Preview & Shuffle */}
      <div className="flex items-center justify-between pb-4 border-b border-border-subtle">
        <div className="flex items-center gap-3">
          <div className="relative w-14 h-14 rounded-2xl bg-canvas border border-border-subtle flex items-center justify-center text-2xl overflow-hidden shadow-inner">
            {currentAvatar.type === "upload" ? (
              <img src={currentAvatar.value} alt="Bot Avatar" className="w-full h-full object-cover" />
            ) : (
              <span>
                {AVATAR_PRESETS.find((p) => p.id === currentAvatar.value)?.icon || "🤖"}
              </span>
            )}
            <span className="absolute bottom-1 right-1 w-2.5 h-2.5 rounded-full bg-status-success border-2 border-surface" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-fg-default">Agent Visual Identity</h4>
            <p className="text-xs text-fg-muted">Customize your subagent's badge</p>
          </div>
        </div>

        <button
          onClick={handleRandomize}
          type="button"
          className="p-2 rounded-xl bg-elevated border border-border-subtle hover:border-brand-primary text-fg-muted hover:text-fg-default transition-all"
          title="Pick Random"
        >
          <Shuffle className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 my-4 p-1 rounded-xl bg-canvas border border-border-subtle">
        <button
          type="button"
          onClick={() => setActiveTab("preset")}
          className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-all ${
            activeTab === "preset"
              ? "bg-elevated text-fg-default shadow-sm border border-border-subtle"
              : "text-fg-muted hover:text-fg-default"
          }`}
        >
          Curated Presets
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("upload")}
          className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-all ${
            activeTab === "upload"
              ? "bg-elevated text-fg-default shadow-sm border border-border-subtle"
              : "text-fg-muted hover:text-fg-default"
          }`}
        >
          Upload Custom Logo
        </button>
      </div>

      {/* Presets Grid */}
      {activeTab === "preset" ? (
        <div className="grid grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
          {AVATAR_PRESETS.map((preset) => {
            const isSelected = currentAvatar.type === "preset" && currentAvatar.value === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelect({ type: "preset", value: preset.id })}
                className={`relative aspect-square rounded-xl bg-gradient-to-br ${preset.bg} border flex items-center justify-center text-xl transition-all hover:scale-105 ${
                  isSelected
                    ? "border-brand-primary ring-2 ring-brand-primary/20 scale-105"
                    : "border-border-subtle hover:border-fg-subtle"
                }`}
              >
                <span>{preset.icon}</span>
                {isSelected && (
                  <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-brand-primary flex items-center justify-center text-[10px] text-white">
                    <Check className="w-2.5 h-2.5" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        /* Upload Area */
        <div
          onClick={() => fileInputRef.current?.click()}
          className="border-2 border-dashed border-border-subtle hover:border-brand-primary rounded-xl p-6 text-center cursor-pointer transition-colors bg-canvas/50"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png, image/jpeg, image/webp"
            className="hidden"
            onChange={handleFileUpload}
          />
          <Upload className="w-8 h-8 mx-auto text-fg-subtle mb-2" />
          <p className="text-xs font-medium text-fg-default">Click to upload custom bot logo</p>
          <p className="text-[10px] text-fg-muted mt-1">PNG, JPG, or WEBP up to 2MB (square recommended)</p>
        </div>
      )}
    </div>
  );
};
```
