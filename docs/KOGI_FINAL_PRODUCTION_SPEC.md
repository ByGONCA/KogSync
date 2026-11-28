# KogSync Master Mascot Specification: "Kogi"

> **Design Choice**: **Tactile Hardware / Friendly Droid** (Direction 1)  
> **Master Anchor**: Clean matte ceramic white `#F4F4F6` + Dark carbon slate `#0C0C0E` + Curved OLED Visor with Arctic Cyan `#22D3EE` smile/eyes + Dual floating magnetic sync rings.

---

## 1. Official Midjourney / Flux Master Prompt

Copy and paste this into Midjourney v6 or Flux.1 to generate the official master parent image:

```text
Front view 3D character portrait of "Kogi", the flagship mascot of KogSync. A friendly, minimalist capsule-shaped robot droid, smooth matte white ceramic upper chassis, dark matte carbon lower body base, curved black glossy OLED glass visor displaying illuminated arctic cyan digital eyes with a subtle cheerful curve. Two thin floating neon cyan magnetic orbit rings smoothly rotating around its waist and head. Soft studio lighting, gentle subsurface scattering, octane 3D render, Apple and Teenage Engineering tactile hardware aesthetic, perfectly centered, isolated on neutral dark slate #0E0E11 background --ar 1:1 --v 6.0 --style raw
```

---

## 2. The 5 Core Subagent Variants (Derived from Master Kogi)

Once you generate and lock your master parent image of Kogi, all 5 subagent classes are created by applying this exact modifier formula to the master prompt:

```text
[Master Kogi Description] + [Role Specific Modification: Head Accessory + Visor Color + Held Tool]
```

### 1. The Scout / Web Researcher (`Kogi-Scout`)
- **Modification**: Amber Gold (`#F59E0B`) visor HUD + miniature rotating dish radar antenna mounted on top + small floating magnifying scanner beam.
- **Prompt Formula**:
  ```text
  3D robot mascot Kogi modified as a web intelligence scout, matte white ceramic capsule body, floating amber gold radar dish on head, glowing amber yellow OLED visor with binary scanning patterns, floating magnetic scanner lens beside it, octane render, isolated on dark slate --ar 1:1 --v 6.0
  ```

### 2. The Synthesizer / Code Brain (`Kogi-Synth`)
- **Modification**: Iris Purple (`#818CF8`) visor HUD + glowing terminal bracket `>_` eye graphics + hexagonal crystal floating in hand.
- **Prompt Formula**:
  ```text
  3D robot mascot Kogi modified as a code synthesizer, matte white ceramic capsule body, glowing iris purple OLED visor displaying green and purple terminal code glyphs, floating glowing polyhedral data crystal between hands, octane render, isolated on dark slate --ar 1:1 --v 6.0
  ```

### 3. The Sentry / Security Verifier (`Kogi-Sentry`)
- **Modification**: Mint Emerald (`#34D399`) visor HUD + beveled angular shoulder armor plates + floating cryptographic shield emblem.
- **Prompt Formula**:
  ```text
  3D robot mascot Kogi modified as a security sentinel, matte carbon and dark titanium armor plates, glowing mint emerald green OLED visor with checkmark optic, floating holographic security shield, octane render, isolated on dark slate --ar 1:1 --v 6.0
  ```

### 4. The Courier / Dispatcher (`Kogi-Courier`)
- **Modification**: Coral Rose (`#F43F5E`) visor HUD + dual miniature rear propulsion thrusters + lightning bolt speed decal.
- **Prompt Formula**:
  ```text
  3D robot mascot Kogi modified as an API dispatcher courier, matte white ceramic capsule body, glowing coral pink OLED visor with high-speed blink optics, miniature aerodynamic propulsion thruster fins, octane render, isolated on dark slate --ar 1:1 --v 6.0
  ```

### 5. The Operative / Stealth Agent (`Kogi-Operative` - GTA Style)
- **Modification**: Full matte obsidian black finish + cyber aviator visor sunglasses + neon cyan wireframe hood outline.
- **Prompt Formula**:
  ```text
  3D robot mascot Kogi modified as a cyberpunk street operative, stealth matte black carbon body, dark aviator style glowing visor glasses, neon cyan streetwear accents, confident pose, octane render, isolated on dark slate --ar 1:1 --v 6.0
  ```

---

## 3. In-App Implementation in KogSync

All 6 assets (1 Master + 5 Variants) can be placed directly in your KogSync repository under:
```
public/
  mascots/
    kogi-master.webp       <-- Core Brand / Landing Page / Empty States
    kogi-scout.webp        <-- Research Subagents
    kogi-synth.webp        <-- Reasoning & Writing Subagents
    kogi-sentry.webp       <-- Security & QA Subagents
    kogi-courier.webp      <-- Automations & Webhook Subagents
    kogi-operative.webp    <-- Custom User Operatives
```
