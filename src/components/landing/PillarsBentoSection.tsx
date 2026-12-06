import { LogoMark } from "./LogoMark";

const SYNC_LOGOS = [
  { name: "GitHub", logo: "/Logos/github-icon.svg", invert: true },
  { name: "Linear", logo: "/Logos/linear-icon.svg", invert: true },
  { name: "PostHog", logo: "/Logos/posthog-icon.svg" },
  { name: "Stripe", logo: "/Logos/stripe.svg" },
  { name: "Slack", logo: "/Logos/slack-icon.svg" },
];

const AI_TARGETS = [
  { name: "OpenAI", logo: "/Logos/openai-icon.svg", invert: true },
  { name: "Anthropic", logo: "/Logos/anthropic-icon.svg", invert: true },
  { name: "Gemini", logo: "/Logos/google-gemini-icon.svg" },
  { name: "Mistral", logo: "/Logos/mistral-ai-icon.svg" },
  { name: "DeepSeek", logo: "/Logos/deepseek-icon.svg" },
  { name: "Grok", logo: "/Logos/x-ai-dark.svg" },
];

const WORKSPACE_THEMES = [
  "Native Notes",
  "Memory Graph",
  "Revenue & Billing",
  "Tasks & Workflows",
];

export function PillarsBentoSection() {
  return (
    <section
      id="pillars"
      className="border-b border-white/[0.08] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="reveal-item mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.035em] text-[#F4F4F5] sm:text-4xl lg:leading-[1.1]">
            Four pillars of{" "}
            <span className="text-[#8E8E93]">connected context.</span>
          </h2>
          <p className="mt-4 text-pretty text-[15px] leading-relaxed text-[#A1A1AA]">
            Designed from the ground up to keep product, engineering, and
            financial context aligned for people and AI.
          </p>
        </div>

        {/* Centered 2x2 Architectural Hairline Grid */}
        <div className="mt-14 grid border-y border-white/[0.08] lg:grid-cols-2">
          {/* Pillar 1: Knowledge Synchronization */}
          <article className="pillar-card flex flex-col items-center justify-between border-b border-white/[0.08] py-12 text-center sm:p-12 lg:border-r">
            <div className="max-w-sm">
              <h3 className="text-xl font-semibold tracking-tight text-[#F4F4F5] sm:text-2xl">
                Everything connected. Always in context.
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">
                Synchronize knowledge and revenue signals from connected tools
                so your workspace stays aligned as things change.
              </p>
            </div>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-6">
              {SYNC_LOGOS.map((item) => (
                <div
                  key={item.name}
                  className="flex items-center gap-2 text-xs text-[#D4D4D8]"
                >
                  <LogoMark
                    src={item.logo}
                    alt={item.name}
                    size={18}
                    invertOnDark={item.invert}
                  />
                  <span>{item.name}</span>
                </div>
              ))}
            </div>
          </article>

          {/* Pillar 2: Knowledge Relationships */}
          <article className="pillar-card flex flex-col items-center justify-between border-b border-white/[0.08] py-12 text-center sm:p-12">
            <div className="max-w-sm">
              <h3 className="text-xl font-semibold tracking-tight text-[#F4F4F5] sm:text-2xl">
                Knowledge is more useful when connected.
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">
                Link code releases, product analytics, customer threads, and
                billing signals so you see how shipping changes real outcomes.
              </p>
            </div>

            <div className="mt-8 w-full max-w-xs">
              <svg
                viewBox="0 0 320 132"
                className="mx-auto h-auto w-full"
                role="img"
                aria-label="Conceptual relationship graph connecting code, revenue, notes, and context"
              >
                <line
                  className="graph-line-draw"
                  x1="60"
                  y1="30"
                  x2="160"
                  y2="66"
                  stroke="rgba(255, 255, 255, 0.24)"
                  strokeWidth="1"
                  strokeDasharray="140"
                />
                <line
                  className="graph-line-draw"
                  x1="260"
                  y1="30"
                  x2="160"
                  y2="66"
                  stroke="rgba(255, 255, 255, 0.24)"
                  strokeWidth="1"
                  strokeDasharray="140"
                />
                <line
                  className="graph-line-draw"
                  x1="60"
                  y1="102"
                  x2="160"
                  y2="66"
                  stroke="rgba(255, 255, 255, 0.18)"
                  strokeWidth="1"
                  strokeDasharray="140"
                />
                <line
                  className="graph-line-draw"
                  x1="260"
                  y1="102"
                  x2="160"
                  y2="66"
                  stroke="rgba(255, 255, 255, 0.18)"
                  strokeWidth="1"
                  strokeDasharray="140"
                />

                {[
                  { x: 18, y: 14, label: "Code", tx: 60, ty: 33 },
                  { x: 218, y: 14, label: "Revenue", tx: 260, ty: 33 },
                  { x: 18, y: 88, label: "Threads", tx: 60, ty: 107 },
                  { x: 218, y: 88, label: "Notes", tx: 260, ty: 107 },
                ].map((node) => (
                  <g key={node.label}>
                    <rect
                      x={node.x}
                      y={node.y}
                      width="84"
                      height="28"
                      rx="14"
                      fill="#0B0C10"
                      stroke="rgba(255,255,255,0.14)"
                    />
                    <text
                      x={node.tx}
                      y={node.ty}
                      textAnchor="middle"
                      fill="#A1A1AA"
                      fontSize="10"
                      fontFamily="var(--font-sans)"
                    >
                      {node.label}
                    </text>
                  </g>
                ))}

                <g>
                  <rect
                    x="114"
                    y="48"
                    width="92"
                    height="36"
                    rx="18"
                    fill="#14151A"
                    stroke="rgba(255, 255, 255, 0.35)"
                  />
                  <text
                    x="160"
                    y="70"
                    textAnchor="middle"
                    fill="#F4F4F5"
                    fontSize="11"
                    fontWeight="500"
                    fontFamily="var(--font-sans)"
                  >
                    KogSync
                  </text>
                </g>
              </svg>
            </div>
          </article>

          {/* Pillar 3: Context Workspace */}
          <article className="pillar-card flex flex-col items-center justify-between border-b border-white/[0.08] py-12 text-center sm:p-12 lg:border-b-0 lg:border-r">
            <div className="max-w-sm">
              <h3 className="text-xl font-semibold tracking-tight text-[#F4F4F5] sm:text-2xl">
                Build context around what matters.
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">
                Group notes, whiteboards, tasks, and financial signals into
                focused spaces with clear source provenance.
              </p>
            </div>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-2.5">
              {WORKSPACE_THEMES.map((theme) => (
                <span
                  key={theme}
                  className="rounded-full border border-white/[0.12] px-4 py-1.5 text-xs text-[#E4E4E7]"
                >
                  {theme}
                </span>
              ))}
            </div>
          </article>

          {/* Pillar 4: AI Contextual Processing */}
          <article className="pillar-card flex flex-col items-center justify-between py-12 text-center sm:p-12">
            <div className="max-w-sm">
              <h3 className="text-xl font-semibold tracking-tight text-[#F4F4F5] sm:text-2xl">
                Better context. More useful AI.
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">
                Prepare relevant workspace knowledge for AI providers and agents
                under explicit user control.
              </p>
            </div>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-6">
              {AI_TARGETS.map((ai) => (
                <div
                  key={ai.name}
                  className="flex items-center gap-2 text-xs text-[#D4D4D8]"
                >
                  <LogoMark
                    src={ai.logo}
                    alt={ai.name}
                    size={16}
                    invertOnDark={ai.invert}
                  />
                  <span>{ai.name}</span>
                </div>
              ))}
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
