"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { label: "Product", href: "#problem" },
  { label: "Ecosystem", href: "#ecosystem" },
  { label: "Pillars", href: "#pillars" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Privacy", href: "#privacy" },
];

export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const lastScrollY = useRef(0);

  useEffect(() => {
    let ticking = false;

    const update = () => {
      ticking = false;
      const currentY = window.scrollY;
      const nextScrolled = currentY > 32;
      setScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));

      if (currentY < 60 || mobileOpen) {
        setHidden((prev) => (prev ? false : prev));
      } else if (currentY > lastScrollY.current + 6) {
        setHidden((prev) => (prev ? prev : true));
      } else if (currentY < lastScrollY.current - 4) {
        setHidden((prev) => (prev ? false : prev));
      }

      lastScrollY.current = currentY;
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    lastScrollY.current = window.scrollY;
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.23,1,0.32,1)] will-change-transform",
        hidden ? "-translate-y-full opacity-0 pointer-events-none" : "translate-y-0 opacity-100",
        scrolled
          ? "border-b border-white/[0.08] bg-[#060608]/90 backdrop-blur-md"
          : "border-b border-transparent bg-transparent"
      )}
    >
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8"
      >
        <a
          href="#top"
          className="flex cursor-pointer items-center gap-2.5 text-sm font-medium tracking-tight text-[#F4F4F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <Image
            src="/official-logos/KogSync_mark_white_64.webp"
            alt="KogSync mark"
            width={22}
            height={22}
            priority
            className="rounded-sm"
          />
          <span className="tracking-[-0.01em]">KogSync</span>
        </a>

        <ul className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="cursor-pointer text-[13px] font-normal text-[#A1A1AA] transition-colors duration-150 hover:text-[#F4F4F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-3">
          <a
            href="#early-access"
            className="hidden cursor-pointer rounded-full border border-white/[0.18] bg-white/[0.04] px-4 py-1.5 text-xs font-medium text-[#F4F4F5] transition-[background-color,color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-white hover:bg-[#F4F4F5] hover:text-[#060608] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 sm:inline-flex"
          >
            Request Early Access
          </a>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-landing-nav"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] text-[#F4F4F5] transition-transform active:scale-[0.95] md:hidden"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" strokeWidth={1.6} />
            ) : (
              <Menu className="h-4 w-4" strokeWidth={1.6} />
            )}
          </button>
        </div>
      </nav>

      {mobileOpen && (
        <div
          id="mobile-landing-nav"
          className="border-t border-white/[0.08] bg-[#060608]/95 px-5 py-5 backdrop-blur-xl md:hidden"
        >
          <ul className="space-y-1">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className="block cursor-pointer py-2.5 text-sm text-[#D4D4D8] transition-colors hover:text-white"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <a
            href="#early-access"
            onClick={() => setMobileOpen(false)}
            className="mt-4 flex w-full cursor-pointer items-center justify-center rounded-full bg-[#F4F4F5] px-4 py-2.5 text-xs font-medium text-[#060608]"
          >
            Request Early Access
          </a>
        </div>
      )}
    </header>
  );
}
