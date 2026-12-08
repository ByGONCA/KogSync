"use client";

import { useEffect, useRef } from "react";
import { gsap, useGSAP, ScrollTrigger } from "@/components/motion/gsap";
import { LandingNav } from "./LandingNav";
import { HeroSection } from "./HeroSection";
import { ContextShowcaseCarousel } from "./ContextShowcaseCarousel";
import { ProblemSection } from "./ProblemSection";
import { EcosystemSection } from "./EcosystemSection";
import { PillarsBentoSection } from "./PillarsBentoSection";
import { HowItWorksSection } from "./HowItWorksSection";
import { PrivacySection } from "./PrivacySection";
import { EarlyAccessSection } from "./EarlyAccessSection";
import { LandingFooter } from "./LandingFooter";

interface LandingPageProps {
  turnstileSiteKey?: string;
}

export function LandingPage({ turnstileSiteKey }: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      gsap.registerPlugin(ScrollTrigger);

      // 1. Hero entrance choreography
      gsap.fromTo(
        ".hero-stagger",
        { opacity: 0, y: 22 },
        {
          opacity: 1,
          y: 0,
          duration: 0.68,
          stagger: 0.08,
          ease: "power3.out",
          clearProps: "transform",
        }
      );

      // 2. Direct scroll-linked Hero depth & parallax (transform + opacity only)
      gsap.to(".hero-bg-parallax", {
        yPercent: 18,
        ease: "none",
        scrollTrigger: {
          trigger: "#top",
          start: "top top",
          end: "bottom top",
          scrub: true,
        },
      });

      gsap.to(".hero-content-parallax", {
        y: -40,
        opacity: 0.2,
        ease: "none",
        scrollTrigger: {
          trigger: "#top",
          start: "25% top",
          end: "bottom top",
          scrub: true,
        },
      });

      // 3. Direct scroll-linked scale-in on the Studio Showcase frame
      gsap.fromTo(
        ".showcase-frame-scrub",
        { scale: 0.94, y: 36, opacity: 0.8 },
        {
          scale: 1,
          y: 0,
          opacity: 1,
          ease: "none",
          scrollTrigger: {
            trigger: "#showcase",
            start: "top 92%",
            end: "top 35%",
            scrub: true,
          },
        }
      );

      // 4. Lightweight replayable scroll reveals (GPU transform + opacity, zero exit tween fighting)
      const revealItems = gsap.utils.toArray<HTMLElement>(".reveal-item");
      revealItems.forEach((el) => {
        ScrollTrigger.create({
          trigger: el,
          start: "top 86%",
          end: "bottom 6%",
          onEnter: () => {
            gsap.fromTo(
              el,
              { opacity: 0, y: 28 },
              {
                opacity: 1,
                y: 0,
                duration: 0.55,
                ease: "power3.out",
                overwrite: "auto",
                clearProps: "transform",
              }
            );
          },
          onEnterBack: () => {
            gsap.fromTo(
              el,
              { opacity: 0, y: -22 },
              {
                opacity: 1,
                y: 0,
                duration: 0.5,
                ease: "power3.out",
                overwrite: "auto",
                clearProps: "transform",
              }
            );
          },
          onLeave: () => {
            gsap.killTweensOf(el);
            gsap.set(el, { opacity: 0, y: -22 });
          },
          onLeaveBack: () => {
            gsap.killTweensOf(el);
            gsap.set(el, { opacity: 0, y: 28 });
          },
        });
      });

      // 5. Staggered row/card scroll choreography
      const staggerGroups = [
        { trigger: "#problem", selector: ".problem-row" },
        { trigger: "#pillars", selector: ".pillar-card" },
        { trigger: "#privacy", selector: ".privacy-col" },
      ];

      staggerGroups.forEach(({ trigger, selector }) => {
        const els = gsap.utils.toArray<HTMLElement>(selector);
        if (els.length === 0) return;

        ScrollTrigger.create({
          trigger,
          start: "top 80%",
          end: "bottom 8%",
          onEnter: () => {
            gsap.fromTo(
              els,
              { opacity: 0, y: 26 },
              {
                opacity: 1,
                y: 0,
                duration: 0.55,
                stagger: 0.08,
                ease: "power3.out",
                overwrite: "auto",
                clearProps: "transform",
              }
            );
          },
          onEnterBack: () => {
            gsap.fromTo(
              els,
              { opacity: 0, y: -20 },
              {
                opacity: 1,
                y: 0,
                duration: 0.5,
                stagger: 0.07,
                ease: "power3.out",
                overwrite: "auto",
                clearProps: "transform",
              }
            );
          },
          onLeave: () => {
            gsap.killTweensOf(els);
            gsap.set(els, { opacity: 0, y: -20 });
          },
          onLeaveBack: () => {
            gsap.killTweensOf(els);
            gsap.set(els, { opacity: 0, y: 26 });
          },
        });
      });

      // 6. Scroll-scrubbed SVG relationship line drawing
      const graphLines = gsap.utils.toArray<SVGLineElement>(".graph-line-draw");
      if (graphLines.length > 0) {
        gsap.fromTo(
          graphLines,
          { strokeDashoffset: 140 },
          {
            strokeDashoffset: 0,
            ease: "none",
            stagger: 0.08,
            scrollTrigger: {
              trigger: "#pillars",
              start: "top 82%",
              end: "center 45%",
              scrub: true,
            },
          }
        );
      }

      const refreshTimer = window.setTimeout(() => {
        ScrollTrigger.refresh();
      }, 100);

      return () => window.clearTimeout(refreshTimer);
    },
    { scope: rootRef }
  );

  useEffect(() => {
    const onLoad = () => ScrollTrigger.refresh();
    window.addEventListener("load", onLoad);
    return () => window.removeEventListener("load", onLoad);
  }, []);

  return (
    <div
      ref={rootRef}
      className="dark min-h-screen bg-[#060608] text-[#F4F4F5] selection:bg-white/20 selection:text-white"
    >
      <LandingNav />
      <main>
        <HeroSection />
        <ContextShowcaseCarousel />
        <ProblemSection />
        <EcosystemSection />
        <PillarsBentoSection />
        <HowItWorksSection />
        <PrivacySection />
        <EarlyAccessSection turnstileSiteKey={turnstileSiteKey} />
      </main>
      <LandingFooter />
    </div>
  );
}
