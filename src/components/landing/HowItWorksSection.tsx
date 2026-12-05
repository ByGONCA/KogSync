"use client";

import { useRef, useState } from "react";
import { gsap, useGSAP, ScrollTrigger } from "@/components/motion/gsap";
import { cn } from "@/lib/utils";
import { LogoMark } from "./LogoMark";

interface StepSpec {
  number: string;
  title: string;
  subtitle: string;
  description: string;
}

const STEPS: StepSpec[] = [
  {
    number: "01",
    title: "Connect",
    subtitle: "Bring your knowledge sources together.",
    description:
      "Authorize the repositories, drives, issue trackers, and channels where your team works — alongside KogSync's native workspace notes.",
  },
  {
    number: "02",
    title: "Organize",
    subtitle: "Synchronize information and preserve meaningful relationships.",
    description:
      "KogSync maps connections between documents, engineering changes, and discussions so context stays intact as projects evolve.",
  },
  {
    number: "03",
    title: "Prepare",
    subtitle: "Assemble relevant context for humans and AI agents.",
    description:
      "Package scoped, source-attributed context briefs that teammates and AI providers can reason over with clarity and control.",
  },
];

export function HowItWorksSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [activeStep, setActiveStep] = useState(0);

  useGSAP(
    () => {
      gsap.registerPlugin(ScrollTrigger);
      const mm = gsap.matchMedia();

      mm.add("(min-width: 1024px)", () => {
        const stepEls = gsap.utils.toArray<HTMLElement>("[data-hiw-step]");
        stepEls.forEach((el, index) => {
          ScrollTrigger.create({
            trigger: el,
            start: "top 55%",
            end: "bottom 45%",
            onEnter: () => setActiveStep(index),
            onEnterBack: () => setActiveStep(index),
          });
        });
      });

      return () => mm.revert();
    },
    { scope: sectionRef }
  );

  useGSAP(
    () => {
      if (!stageRef.current) return;
      gsap.fromTo(
        stageRef.current,
        { autoAlpha: 0, y: 14 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.4,
          ease: "power3.out",
          clearProps: "transform",
        }
      );
    },
    { scope: sectionRef, dependencies: [activeStep] }
  );

  return (
    <section
      ref={sectionRef}
      id="how-it-works"
      className="border-b border-white/[0.08] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="reveal-item mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.035em] text-[#F4F4F5] sm:text-4xl lg:leading-[1.1]">
            From scattered information{" "}
            <span className="text-[#8E8E93]">to connected context.</span>
          </h2>
        </div>

        <div className="mt-14 grid gap-12 lg:grid-cols-12 lg:items-start">
          {/* Left: Clean Hairline Step Rows */}
          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08] lg:col-span-5">
            {STEPS.map((step, index) => {
              const isActive = activeStep === index;
              return (
                <button
                  key={step.number}
                  type="button"
                  data-hiw-step={index}
                  onClick={() => setActiveStep(index)}
                  className={cn(
                    "w-full cursor-pointer border-0 border-l-2 py-6 pl-5 pr-2 text-left transition-colors duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40",
                    isActive
                      ? "border-l-white"
                      : "border-l-transparent opacity-55 hover:opacity-85"
                  )}
                >
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-xs tabular-nums text-[#71717A]">
                      {step.number}
                    </span>
                    <span className="text-lg font-semibold text-[#F4F4F5]">
                      {step.title}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-[#E4E4E7]">
                    {step.subtitle}
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#A1A1AA]">
                    {step.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right: Sticky Stage on Desktop */}
          <div className="lg:sticky lg:top-28 lg:col-span-7">
            <div
              ref={stageRef}
              className="rounded-xl border border-white/[0.08] bg-[#0A0B0E] p-6 sm:p-9"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
                <span className="text-sm font-medium text-[#F4F4F5]">
                  {STEPS[activeStep].title}
                </span>
                <div className="flex gap-1.5">
                  {STEPS.map((s, idx) => (
                    <span
                      key={s.number}
                      className={cn(
                        "h-1 rounded-full transition-all duration-200",
                        idx === activeStep
                          ? "w-6 bg-white/80"
                          : "w-2 bg-white/[0.15]"
                      )}
                    />
                  ))}
                </div>
              </div>

              {activeStep === 0 && (
                <div className="mt-6">
                  <p className="text-sm text-[#A1A1AA]">
                    Authorized connections stream updates into your workspace
                    boundary:
                  </p>
                  <div className="mt-5 divide-y divide-white/[0.06] border-t border-white/[0.08]">
                    {[
                      { name: "GitHub", logo: "/Logos/github-icon.svg", invert: true, scope: "org/core-platform" },
                      { name: "Slack", logo: "/Logos/slack-icon.svg", scope: "#architecture, #product" },
                      { name: "Linear", logo: "/Logos/linear-icon.svg", invert: true, scope: "Active Beta Cycle" },
                      { name: "Stripe", logo: "/Logos/stripe.svg", scope: "MRR & Billing Events" },
                    ].map((src) => (
                      <div
                        key={src.name}
                        className="flex items-center justify-between py-3.5 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <LogoMark
                            src={src.logo}
                            alt={src.name}
                            size={16}
                            invertOnDark={src.invert}
                          />
                          <span className="font-medium text-[#F4F4F5]">
                            {src.name}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#71717A]">
                          {src.scope}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeStep === 1 && (
                <div className="mt-6 space-y-4">
                  <p className="text-sm text-[#A1A1AA]">
                    Related fragments are linked into persistent knowledge
                    relationships:
                  </p>
                  <div className="space-y-4 border-l border-white/[0.14] pl-5 pt-2">
                    <div>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                        Hub Note
                      </span>
                      <p className="mt-1 text-sm font-medium text-[#F4F4F5]">
                        Architecture Decision · Context Boundaries
                      </p>
                    </div>
                    <div className="divide-y divide-white/[0.06] border-t border-white/[0.08] text-xs">
                      <div className="flex justify-between py-2.5 text-[#D4D4D8]">
                        <span>PR #412 · Auth guard</span>
                        <span className="font-mono text-[#71717A]">GitHub</span>
                      </div>
                      <div className="flex justify-between py-2.5 text-[#D4D4D8]">
                        <span>ENG-248 · Beta scope</span>
                        <span className="font-mono text-[#71717A]">Linear</span>
                      </div>
                      <div className="flex justify-between py-2.5 text-[#D4D4D8]">
                        <span>Thread · #core-sync</span>
                        <span className="font-mono text-[#71717A]">Slack</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === 2 && (
                <div className="mt-6 space-y-5">
                  <p className="text-sm text-[#A1A1AA]">
                    A scoped context packet is assembled with explicit source
                    attribution:
                  </p>
                  <div className="border-t border-white/[0.08] pt-5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[#E4E4E7]">
                        Context Packet · Ready for Review
                      </span>
                      <span className="font-mono text-[#A1A1AA]">
                        Attributed
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-[#E4E4E7]">
                      Contains 1 native architecture note, 2 engineering
                      references, and 1 thread summary — scoped strictly to your
                      selected workspace permissions.
                    </p>
                    <div className="mt-5 flex flex-wrap gap-2">
                      <span className="rounded-full border border-white/[0.12] px-3 py-1 font-mono text-[11px] text-[#D4D4D8]">
                        Target: Human Brief
                      </span>
                      <span className="rounded-full border border-white/[0.12] px-3 py-1 font-mono text-[11px] text-[#D4D4D8]">
                        Target: Chosen AI Provider
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
