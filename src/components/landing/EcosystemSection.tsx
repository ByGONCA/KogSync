"use client";

import { useRef, useState } from "react";
import { gsap, useGSAP } from "@/components/motion/gsap";
import { cn } from "@/lib/utils";
import { ECOSYSTEM_CATEGORIES } from "./data";
import { LogoMark } from "./LogoMark";

export function EcosystemSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const [activeCatId, setActiveCatId] = useState<string>(
    ECOSYSTEM_CATEGORIES[0].id
  );

  const activeCategory =
    ECOSYSTEM_CATEGORIES.find((cat) => cat.id === activeCatId) ??
    ECOSYSTEM_CATEGORIES[0];

  useGSAP(
    () => {
      gsap.fromTo(
        ".eco-logo-item",
        { autoAlpha: 0, y: 14, scale: 0.96 },
        {
          autoAlpha: 1,
          y: 0,
          scale: 1,
          duration: 0.38,
          stagger: 0.045,
          ease: "power3.out",
          clearProps: "transform",
        }
      );
    },
    { scope: sectionRef, dependencies: [activeCatId] }
  );

  return (
    <section
      ref={sectionRef}
      id="ecosystem"
      className="border-b border-white/[0.08] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="reveal-item mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.035em] text-[#F4F4F5] sm:text-4xl lg:leading-[1.1]">
            One context layer across{" "}
            <span className="text-[#8E8E93]">your entire stack.</span>
          </h2>
          <p className="mt-4 text-pretty text-[15px] leading-relaxed text-[#A1A1AA]">
            Connect engineering, billing, communication, and AI providers into
            one unified workspace.
          </p>
        </div>

        <div className="reveal-item mt-12">
          <div
            role="tablist"
            aria-label="Integration categories"
            className="flex flex-wrap items-center justify-center gap-x-7 gap-y-2 border-b border-white/[0.08]"
          >
            {ECOSYSTEM_CATEGORIES.map((cat) => {
              const isSelected = cat.id === activeCategory.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveCatId(cat.id)}
                  className={cn(
                    "relative -mb-px cursor-pointer border-b-2 pb-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none sm:text-[13px]",
                    isSelected
                      ? "border-white text-[#F4F4F5]"
                      : "border-transparent text-[#71717A] hover:text-[#D4D4D8]"
                  )}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <p className="mx-auto mt-7 max-w-lg text-center text-sm text-[#A1A1AA]">
            {activeCategory.headline}
          </p>

          {/* Clean unboxed logo showcase (zero AI-slop cards or DEV/PLAN badges) */}
          <div className="mx-auto mt-8 flex max-w-3xl flex-wrap items-center justify-center gap-x-10 gap-y-6 border-y border-white/[0.08] py-9">
            {activeCategory.items.map((item) => (
              <div
                key={item.name}
                className="eco-logo-item flex items-center gap-2.5 opacity-85 transition-opacity duration-150 hover:opacity-100"
              >
                <LogoMark
                  src={item.logoPath}
                  alt={item.name}
                  size={20}
                  invertOnDark={item.invertOnDark}
                />
                <span className="text-sm font-medium tracking-tight text-[#F4F4F5]">
                  {item.name}
                </span>
              </div>
            ))}
          </div>

          <p className="mt-5 text-center text-xs text-[#71717A]">
            Includes integrations currently in development and planned for Beta.
          </p>
        </div>
      </div>
    </section>
  );
}
