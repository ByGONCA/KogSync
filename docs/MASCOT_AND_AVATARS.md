# KogSync Mascot & Subagent Avatar System Specification

> **Target Platform**: KogSync (Next.js 16, React 19, Tailwind CSS v4, Lucide React)  
> **Brand Theme Alignment**: Cool-Toned Inset-Canvas Architecture  
> **Brand Tokens**: Arctic Cyan (`#22D3EE`), Iris (`#818CF8`), Deep Carbon (`#0C0C0E`), Inset Surface (`#141416`), Mint Emerald (`#34D399`)

---

## 1. Executive Summary & Identity

For KogSync, the mascot is not a goofy cartoon; it is a **tactile, cyber-mechanical companion** representing intelligent memory synchronization and multi-agent coordination.

### Core Mascot Name: **Kogi (The Sync Core)**
- **Role**: The central coordinator that syncs knowledge, indexes notes, and orchestrates subagents.
- **Physical Form**: A floating, beveled geometric orb/capsule with an illuminated visor optic, subtle mechanical seams, and dual floating orbital rings representing memory synchronization.
- **Tone**: Focused, hyper-intelligent, friendly, and precise.

---

## 2. Mascot Production Prompt Kit (Midjourney v6 / Flux.1)

Run these prompts directly in Midjourney or Flux to generate the official master character sheets and 3D assets for KogSync:

### Direction A: Matte Clay & Soft Tech (Recommended)
> **Prompt**:
> `A friendly 3D robot mascot named Kogi for a B2B AI SaaS platform called KogSync, floating compact pill-shaped geometric droid with a glowing curved glass visor displaying an arctic cyan smile optic, matte ceramic white and dark slate carbon chassis, two miniature floating magnetic orbit rings spinning around its body, soft studio lighting, subtle subsurface scattering, octane render, 8k resolution, minimalist clean tech aesthetic, isolated on solid dark grey background --ar 1:1 --v 6.0 --style raw`

### Direction B: Precision Glass & Cybernetic Hardware
> **Prompt**:
> `An ultra-clean high-end tech mascot avatar, floating cybernetic sphere droid with frosted translucent glass shell and glowing electric cyan and iris purple interior core, fine precision bevels, subtle metallic joints, glowing micro-circuitry, studio product photography style, Apple Design aesthetic, isolated against #0C0C0E dark background, 8k --ar 1:1 --v 6.0`

### Multi-State Sheet (For In-App Animation & States)
> **Prompt**:
> `Character model sheet of a cute minimalist 3D tech robot mascot in 4 distinct poses: 1) idle floating, 2) thinking with glowing holographic antenna, 3) celebrating with thumbs up, 4) analyzing a glowing floating cube. Matte white ceramic and matte carbon with arctic cyan accents, cohesive style, turn-around concept art on clean neutral background --ar 16:9 --v 6.0`

---

## 3. Subagent Archetype Matrix

When users spawn subagents in KogSync, each subagent belongs to a functional archetype with a tailored default avatar theme:

| Subagent Role | Archetype Name | Visual Theme & Optics | Brand Token Palette |
| :--- | :--- | :--- | :--- |
| **Coordinator / Primary** | `Sync-Prime` | Dual concentric rings, visor optic | Arctic Cyan (`#22D3EE`) & Carbon |
| **Researcher / Web Scout** | `Crawler` | Multi-sensor radar antenna, wide field optic | Amber Gold (`#F59E0B`) & Slate |
| **Reasoning & Code Synth** | `Logic-Core` | Floating crystalline prism with glowing lines | Iris Violet (`#818CF8`) & Deep Navy |
| **Security & Quality Audit**| `Sentry` | Reinforced angular chassis, shield badge | Mint Emerald (`#34D399`) & Obsidian |
| **Integrations & Webhooks** | `Courier` | Streamlined propulsion pods, pulse glyph | Coral Rose (`#F43F5E`) & Carbon |

---

## 4. Frontend Subagent Avatar Component

This React component provides deterministic, high-resolution SVG avatars generated from the agent's ID or name, tinted to match KogSync's exact color system.

```tsx
// src/components/agents/SubagentAvatar.tsx
"use client";

import React, { useMemo } from "react";
import { createAvatar } from "@dicebear/core";
import { bottts } from "@dicebear/collection";

export type AgentRole = "coordinator" | "researcher" | "synthesizer" | "sentry" | "courier";

interface SubagentAvatarProps {
  id: string;
  name: string;
  role?: AgentRole;
  size?: number;
  className?: string;
  status?: "idle" | "running" | "error";
}

const ROLE_COLOR_MAP: Record<AgentRole, string[]> = {
  coordinator: ["22d3ee", "3b82f6", "1e293b"], // Arctic Cyan & Brand Blue
  researcher: ["f59e0b", "fbbf24", "1e293b"],  // Amber Gold
  synthesizer: ["818cf8", "6366f1", "1e293b"], // Iris Violet
  sentry: ["34d399", "059669", "1e293b"],      // Mint Emerald
  courier: ["f43f5e", "e11d48", "1e293b"],     // Coral Rose
};

export const SubagentAvatar: React.FC<SubagentAvatarProps> = ({
  id,
  name,
  role = "coordinator",
  size = 40,
  className = "",
  status,
}) => {
  const avatarDataUri = useMemo(() => {
    const avatar = createAvatar(bottts, {
      seed: `${id}-${name}`,
      colors: ROLE_COLOR_MAP[role],
      size: size * 2, // 2x for sharp retina rendering
    });
    return avatar.toDataUri();
  }, [id, name, role, size]);

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-xl bg-elevated border border-border-subtle p-1 ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src={avatarDataUri}
        alt={name}
        width={size}
        height={size}
        className="w-full h-full object-contain rounded-lg"
      />
      {status && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface ${
            status === "running"
              ? "bg-brand-accent animate-pulse"
              : status === "error"
              ? "bg-rose-500"
              : "bg-status-success"
          }`}
        />
      )}
    </div>
  );
};
```
