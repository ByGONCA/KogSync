"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { gsap, useGSAP } from "@/components/motion/gsap";
import { cn } from "@/lib/utils";
import { LogoMark } from "./LogoMark";

const SLIDE_DURATION_MS = 11000;

const TABS = [
  { id: "sync", label: "Sync sources" },
  { id: "relationships", label: "Link context" },
  { id: "workspace", label: "Revenue & ops" },
  { id: "ai", label: "Brief AI agents" },
] as const;

export function ContextShowcaseCarousel() {
  const stageRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLSpanElement>(null);
  const elapsedRef = useRef<number>(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const activeTab = TABS[activeIndex] ?? TABS[0];

  useGSAP(
    () => {
      gsap.fromTo(
        ".showcase-anim",
        { opacity: 0, y: 16 },
        {
          opacity: 1,
          y: 0,
          duration: 0.48,
          stagger: 0.07,
          ease: "power3.out",
          clearProps: "transform",
        }
      );
    },
    { scope: stageRef, dependencies: [activeIndex] }
  );

  useEffect(() => {
    elapsedRef.current = 0;
    if (progressBarRef.current) {
      progressBarRef.current.style.transform = "scaleX(0)";
    }
  }, [activeIndex]);

  useEffect(() => {
    if (isPaused) return;

    let cancelled = false;
    let rafId = 0;
    let lastTime = performance.now();
    const nextIndex = (activeIndex + 1) % TABS.length;

    const tick = (now: number) => {
      if (cancelled) return;
      const delta = now - lastTime;
      lastTime = now;
      elapsedRef.current += delta;

      const ratio = Math.min(1, elapsedRef.current / SLIDE_DURATION_MS);
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${ratio})`;
      }
      if (ratio >= 1) {
        cancelled = true;
        elapsedRef.current = 0;
        setActiveIndex(nextIndex);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [isPaused, activeIndex]);

  function handleSelectSlide(index: number) {
    elapsedRef.current = 0;
    setActiveIndex(index);
    if (progressBarRef.current) {
      progressBarRef.current.style.transform = "scaleX(0)";
    }
  }

  return (
    <section
      id="showcase"
      className="border-b border-white/[0.08] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="reveal-item mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.035em] text-[#F4F4F5] sm:text-4xl lg:leading-[1.1]">
            Inside the{" "}
            <span className="text-[#8E8E93]">context workspace.</span>
          </h2>
          <p className="mt-4 text-pretty text-[15px] leading-relaxed text-[#A1A1AA]">
            Explore how KogSync brings code, product notes, and financial
            signals together in one place.
          </p>
        </div>

        {/* Timed Tab Bar */}
        <div className="reveal-item mt-10 flex flex-wrap items-center justify-center gap-2">
          <div
            role="tablist"
            aria-label="Workspace concept views"
            className="inline-flex flex-wrap items-center justify-center gap-1 rounded-full border border-white/[0.1] bg-[#0B0C10] p-1.5"
          >
            {TABS.map((tab, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectSlide(idx)}
                  className={cn(
                    "relative cursor-pointer overflow-hidden rounded-full px-4 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40",
                    isActive
                      ? "bg-[#191B22] text-[#F4F4F5]"
                      : "text-[#8E8E93] hover:text-[#E4E4E7]"
                  )}
                >
                  <span className="relative z-10">{tab.label}</span>
                  {isActive && (
                    <span
                      ref={progressBarRef}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 origin-left bg-white/[0.12] will-change-transform"
                      style={{ transform: "scaleX(0)" }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Art-Directed Conceptual Stage (press & hold to pause timer) */}
        <div
          ref={stageRef}
          onPointerDown={() => setIsPaused(true)}
          onPointerUp={() => setIsPaused(false)}
          onPointerLeave={() => setIsPaused(false)}
          onPointerCancel={() => setIsPaused(false)}
          className="showcase-frame-scrub relative mt-8 select-none overflow-hidden rounded-3xl border border-white/[0.08] bg-[#08090C] shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95)]"
        >
          {/* Slide 1: Knowledge Synchronization — Orbital Convergence */}
          {activeTab.id === "sync" && (
            <div
              key="sync"
              className="relative grid min-h-[380px] items-center gap-10 p-8 sm:p-12 lg:grid-cols-12"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(ellipse 60% 70% at 78% 50%, rgba(255,255,255,0.045) 0%, transparent 70%)",
                }}
              />

              <div className="showcase-anim relative z-10 lg:col-span-5">
                <h3 className="text-2xl font-semibold tracking-[-0.03em] text-[#F4F4F5] sm:text-3xl sm:leading-[1.12]">
                  Continuous alignment across the tools you build with.
                </h3>
                <p className="mt-4 text-sm leading-relaxed text-[#A1A1AA]">
                  KogSync is designed to keep product notes, engineering work,
                  and customer context synchronized as your workspace evolves.
                </p>
              </div>

              <div className="showcase-anim relative z-10 flex items-center justify-center lg:col-span-7">
                <div className="relative flex h-[280px] w-full max-w-[380px] items-center justify-center">
                  {/* Concentric hairline rings */}
                  <div className="absolute h-64 w-64 rounded-full border border-white/[0.06]" />
                  <div className="absolute h-44 w-44 rounded-full border border-white/[0.09]" />
                  <div className="absolute h-24 w-24 rounded-full border border-white/[0.14] bg-white/[0.02]" />

                  {/* Central KogSync Core */}
                  <div className="relative z-10 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.18] bg-[#101217] shadow-[0_0_50px_-10px_rgba(255,255,255,0.2)]">
                    <Image
                      src="/official-logos/KogSync_mark_white_128.webp"
                      alt="KogSync"
                      width={28}
                      height={28}
                      className="rounded-md"
                    />
                  </div>

                  {/* Orbiting Source Marks */}
                  {[
                    { name: "GitHub", logo: "/Logos/github-icon.svg", invert: true, pos: "top-2 left-1/2 -translate-x-1/2" },
                    { name: "Linear", logo: "/Logos/linear-icon.svg", invert: true, pos: "top-14 right-3" },
                    { name: "Stripe", logo: "/Logos/stripe.svg", pos: "bottom-14 right-3" },
                    { name: "Slack", logo: "/Logos/slack-icon.svg", pos: "bottom-2 left-1/2 -translate-x-1/2" },
                    { name: "Figma", logo: "/Logos/figma.svg", pos: "top-1/2 left-2 -translate-y-1/2" },
                  ].map((item) => (
                    <div
                      key={item.name}
                      className={cn(
                        "group absolute flex items-center gap-2 rounded-full border border-white/[0.1] bg-[#0D0E12]/95 px-3 py-1.5 shadow-lg transition-transform duration-200 hover:scale-105 hover:border-white/25",
                        item.pos
                      )}
                    >
                      <LogoMark
                        src={item.logo}
                        alt={item.name}
                        size={15}
                        invertOnDark={item.invert}
                      />
                      <span className="text-xs font-medium text-[#E4E4E7]">
                        {item.name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Slide 2: Knowledge Relationships — Open Constellation */}
          {activeTab.id === "relationships" && (
            <div
              key="relationships"
              className="relative flex min-h-[380px] flex-col justify-between p-8 sm:p-12"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(ellipse 55% 60% at 50% 65%, rgba(255,255,255,0.04) 0%, transparent 75%)",
                }}
              />

              <div className="showcase-anim relative z-10 mx-auto max-w-xl text-center">
                <h3 className="text-2xl font-semibold tracking-[-0.03em] text-[#F4F4F5] sm:text-3xl sm:leading-[1.12]">
                  Ideas, code, and decisions — linked with provenance.
                </h3>
              </div>

              {/* Constellation Canvas */}
              <div className="showcase-anim relative z-10 mx-auto mt-8 w-full max-w-2xl">
                <svg
                  viewBox="0 0 640 200"
                  className="h-auto w-full"
                  role="img"
                  aria-label="Conceptual constellation linking product specs, code, feedback, and notes"
                >
                  <path
                    d="M 110 48 Q 210 92 320 100"
                    fill="none"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="1"
                  />
                  <path
                    d="M 530 48 Q 430 92 320 100"
                    fill="none"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="1"
                  />
                  <path
                    d="M 125 158 Q 220 116 320 100"
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <path
                    d="M 515 158 Q 420 116 320 100"
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                </svg>

                {/* Central Sculpted KogSync Emblem */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="flex flex-col items-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.18] bg-[#101218] shadow-[0_0_55px_-12px_rgba(255,255,255,0.22),inset_0_1px_0_rgba(255,255,255,0.16)]">
                      <Image
                        src="/official-logos/KogSync_mark_white_128.webp"
                        alt="KogSync"
                        width={26}
                        height={26}
                        className="rounded-md"
                      />
                    </div>
                  </div>
                </div>

                {/* Four Unboxed Constellation Anchors */}
                <div className="pointer-events-none absolute inset-0 hidden sm:block">
                  <div className="pointer-events-auto absolute top-2 left-4 flex items-center gap-2.5 transition-transform duration-200 hover:-translate-y-0.5">
                    <LogoMark src="/Logos/figma.svg" alt="Figma" size={16} />
                    <span className="text-sm font-medium text-[#E4E4E7]">
                      Product Specs
                    </span>
                  </div>
                  <div className="pointer-events-auto absolute top-2 right-4 flex items-center gap-2.5 transition-transform duration-200 hover:-translate-y-0.5">
                    <LogoMark
                      src="/Logos/github-icon.svg"
                      alt="GitHub"
                      size={16}
                      invertOnDark
                    />
                    <span className="text-sm font-medium text-[#E4E4E7]">
                      Engineering PRs
                    </span>
                  </div>
                  <div className="pointer-events-auto absolute bottom-2 left-6 flex items-center gap-2.5 transition-transform duration-200 hover:-translate-y-0.5">
                    <LogoMark
                      src="/Logos/discord-icon.svg"
                      alt="Discord"
                      size={16}
                    />
                    <span className="text-sm font-medium text-[#A1A1AA]">
                      User Feedback
                    </span>
                  </div>
                  <div className="pointer-events-auto absolute right-6 bottom-2 flex items-center gap-2.5 transition-transform duration-200 hover:-translate-y-0.5">
                    <LogoMark
                      src="/Logos/linear-icon.svg"
                      alt="Linear"
                      size={16}
                      invertOnDark
                    />
                    <span className="text-sm font-medium text-[#A1A1AA]">
                      Roadmap Cycles
                    </span>
                  </div>
                </div>

                {/* Mobile Clean Fallback */}
                <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-3 sm:hidden">
                  <span className="flex items-center gap-2 text-xs text-[#E4E4E7]">
                    <LogoMark src="/Logos/figma.svg" alt="Figma" size={14} />
                    Product Specs
                  </span>
                  <span className="flex items-center gap-2 text-xs text-[#E4E4E7]">
                    <LogoMark src="/Logos/github-icon.svg" alt="GitHub" size={14} invertOnDark />
                    Engineering PRs
                  </span>
                  <span className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                    <LogoMark src="/Logos/discord-icon.svg" alt="Discord" size={14} />
                    User Feedback
                  </span>
                  <span className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                    <LogoMark src="/Logos/linear-icon.svg" alt="Linear" size={14} invertOnDark />
                    Roadmap Cycles
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Slide 3: Context Workspace (Revenue & Ops) — Layered Planes */}
          {activeTab.id === "workspace" && (
            <div
              key="workspace"
              className="relative grid min-h-[380px] items-center gap-10 p-8 sm:p-12 lg:grid-cols-12"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(ellipse 65% 65% at 85% 85%, rgba(245, 158, 11, 0.06) 0%, transparent 65%)",
                }}
              />

              <div className="showcase-anim relative z-10 lg:col-span-5">
                <h3 className="text-2xl font-semibold tracking-[-0.03em] text-[#F4F4F5] sm:text-3xl sm:leading-[1.12]">
                  Product velocity, unified with real financial context.
                </h3>
                <p className="mt-4 text-sm leading-relaxed text-[#A1A1AA]">
                  Bring billing platforms, accounting ledgers, and founder notes
                  into focused context spaces without exposing sensitive data.
                </p>
              </div>

              {/* Layered Overlapping Planes */}
              <div className="showcase-anim relative z-10 lg:col-span-7">
                <div className="relative mx-auto max-w-md pt-6 sm:pl-6">
                  {/* Back Plane: Financial Sources */}
                  <div className="rounded-2xl border border-white/[0.08] bg-[#0C0D12]/90 p-5 sm:mr-8">
                    <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#71717A]">
                      Financial &amp; Billing Layer
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-5">
                      {[
                        { name: "Stripe", logo: "/Logos/stripe.svg" },
                        { name: "Lemon Squeezy", logo: "/Logos/lemon-squeezy.svg" },
                        { name: "Paddle", logo: "/Logos/paddle.svg" },
                        { name: "QuickBooks", logo: "/Logos/quickbooks.svg" },
                        { name: "Xero", logo: "/Logos/xero.svg" },
                      ].map((fin) => (
                        <div
                          key={fin.name}
                          className="flex items-center gap-2 text-xs text-[#D4D4D8]"
                        >
                          <LogoMark src={fin.logo} alt={fin.name} size={15} />
                          <span>{fin.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Front Elevated Plane: Focused Context Space */}
                  <div className="-mt-3 rounded-2xl border border-white/[0.14] bg-[#12141B]/95 p-6 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.9)] backdrop-blur-md sm:ml-10">
                    <p className="text-sm font-semibold text-[#F4F4F5]">
                      Focused Context Space
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                      Combines native strategy notes with scoped billing and
                      ledger signals so founders reason over the whole business.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {["Subscriptions", "Invoices", "Founder Notes"].map(
                        (tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-white/[0.05] px-3 py-1 text-[11px] text-[#E4E4E7]"
                          >
                            {tag}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Slide 4: AI Contextual Processing — Three-Beat Studio Flow */}
          {activeTab.id === "ai" && (
            <div
              key="ai"
              className="relative flex min-h-[380px] flex-col justify-between p-8 sm:p-12"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(ellipse 60% 60% at 50% 50%, rgba(255,255,255,0.035) 0%, transparent 70%)",
                }}
              />

              <div className="showcase-anim relative z-10 mx-auto max-w-xl text-center">
                <h3 className="text-2xl font-semibold tracking-[-0.03em] text-[#F4F4F5] sm:text-3xl sm:leading-[1.12]">
                  Prepared by KogSync. Executed by your chosen model.
                </h3>
              </div>

              <div className="showcase-anim relative z-10 mt-10 grid items-center gap-8 lg:grid-cols-[1fr_auto_1fr]">
                {/* Left: Prepared Context */}
                <div className="space-y-3 text-center lg:text-right">
                  <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#71717A]">
                    Prepared Context
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 lg:justify-end">
                    {[
                      "Native Notes",
                      "Codebase Context",
                      "Billing Signals",
                    ].map((item) => (
                      <span
                        key={item}
                        className="rounded-full border border-white/[0.1] bg-white/[0.02] px-3.5 py-1.5 text-xs text-[#E4E4E7]"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Center: Explicit Control Boundary */}
                <div className="flex flex-col items-center justify-center gap-2">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/[0.18] bg-[#111319]">
                    <ArrowRight
                      className="h-5 w-5 rotate-90 text-[#F4F4F5] lg:rotate-0"
                      strokeWidth={1.6}
                    />
                  </div>
                  <span className="text-[11px] text-[#71717A]">
                    User-Controlled
                  </span>
                </div>

                {/* Right: Chosen AI Providers */}
                <div className="space-y-3 text-center lg:text-left">
                  <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#71717A]">
                    Selected AI Providers
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-5 lg:justify-start">
                    {[
                      { name: "OpenAI", logo: "/Logos/openai-icon.svg", invert: true },
                      { name: "Anthropic", logo: "/Logos/anthropic-icon.svg", invert: true },
                      { name: "Gemini", logo: "/Logos/google-gemini-icon.svg" },
                      { name: "Mistral", logo: "/Logos/mistral-ai-icon.svg" },
                      { name: "DeepSeek", logo: "/Logos/deepseek-icon.svg" },
                      { name: "Grok", logo: "/Logos/x-ai-dark.svg" },
                    ].map((ai) => (
                      <div
                        key={ai.name}
                        className="flex items-center gap-2 opacity-80 transition-opacity duration-150 hover:opacity-100"
                      >
                        <LogoMark
                          src={ai.logo}
                          alt={ai.name}
                          size={16}
                          invertOnDark={ai.invert}
                        />
                        <span className="text-xs font-medium text-[#E4E4E7]">
                          {ai.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
