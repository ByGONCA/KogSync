"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowRight, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { LogoMark } from "./LogoMark";

const HERO_ECOSYSTEM_STRIP = [
  { name: "GitHub", logo: "/Logos/github-icon.svg", invert: true },
  { name: "Linear", logo: "/Logos/linear-icon.svg", invert: true },
  { name: "Cursor", logo: "/Logos/cursor-icon.svg", invert: true },
  { name: "Stripe", logo: "/Logos/stripe.svg" },
  { name: "Lemon Squeezy", logo: "/Logos/lemon-squeezy.svg" },
  { name: "QuickBooks", logo: "/Logos/quickbooks.svg" },
  { name: "OpenAI", logo: "/Logos/openai-icon.svg", invert: true },
  { name: "Anthropic", logo: "/Logos/anthropic-icon.svg", invert: true },
];

type HeroWaitlistState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; message: string }
  | { kind: "error"; message: string };

export function HeroSection() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<HeroWaitlistState>({ kind: "idle" });

  async function handleQuickJoin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setState({ kind: "error", message: "Please enter a valid email address." });
      return;
    }

    setState({ kind: "submitting" });
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setState({
          kind: "error",
          message: data.error || "Unable to submit right now. Please try again.",
        });
        return;
      }
      setState({
        kind: "success",
        message:
          data.message || "You are on the early-access list for KogSync Beta.",
      });
      setEmail("");
    } catch {
      setState({
        kind: "error",
        message: "Network error. Please try again.",
      });
    }
  }

  return (
    <section
      id="top"
      className="relative flex min-h-[100svh] flex-col justify-between overflow-hidden border-b border-white/[0.08] bg-[#060608]"
    >
      {/* Studio atmospheric background */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="hero-bg-parallax absolute inset-0 will-change-transform">
          <Image
            src="/images/hero-atmosphere.jpg"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover object-bottom opacity-90"
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-[#060608]/80 via-[#060608]/35 to-[#060608]" />
      </div>

      {/* Top spacer for fixed nav */}
      <div className="h-20" />

      {/* Center focal composition */}
      <div className="hero-content-parallax relative z-10 mx-auto w-full max-w-4xl px-5 py-16 text-center sm:px-8 sm:py-24">
        <h1 className="hero-stagger text-balance text-4xl font-semibold tracking-[-0.04em] text-[#F4F4F5] sm:text-6xl lg:text-[4.5rem] lg:leading-[1.04]">
          Your workspace.{" "}
          <span className="text-[#A1A1AA]">One connected brain.</span>
        </h1>

        <p className="hero-stagger mx-auto mt-6 max-w-xl text-pretty text-base leading-relaxed text-[#D4D4D8] sm:text-lg">
          Knowledge is scattered across tools, documents and conversations.
          KogSync brings it together into one connected context layer — ready
          for people and AI agents.
        </p>

        {/* Inline glass early-access pill */}
        <div className="hero-stagger mx-auto mt-10 max-w-md">
          <form
            onSubmit={handleQuickJoin}
            noValidate
            className="flex items-center gap-1.5 rounded-full border border-white/[0.16] bg-[#0B0C10]/85 p-1.5 shadow-[0_20px_60px_-18px_rgba(0,0,0,0.85)] transition-colors focus-within:border-white/[0.32]"
          >
            <label htmlFor="hero-waitlist-email" className="sr-only">
              Email address for early access
            </label>
            <input
              id="hero-waitlist-email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email"
              disabled={state.kind === "submitting"}
              className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm text-[#F4F4F5] placeholder:text-[#A1A1AA] focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={state.kind === "submitting"}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[#F4F4F5] px-5 py-2.5 text-xs font-medium text-[#060608] transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-white active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 disabled:cursor-not-allowed disabled:opacity-60 sm:text-[13px]"
            >
              {state.kind === "submitting" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <span>Get Early Access</span>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </>
              )}
            </button>
          </form>

          {state.kind === "error" && (
            <p
              role="alert"
              className="mt-3 inline-flex items-center gap-1.5 text-xs text-rose-300"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{state.message}</span>
            </p>
          )}
          {state.kind === "success" && (
            <p
              role="status"
              className="mt-3 inline-flex items-center gap-1.5 text-xs text-emerald-300"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{state.message}</span>
            </p>
          )}

          <div className="mt-5 flex items-center justify-center gap-6 text-xs text-[#A1A1AA]">
            <span>Currently in Beta preparation</span>
            <span aria-hidden="true" className="text-white/20">
              /
            </span>
            <a
              href="#ecosystem"
              className="text-[#E4E4E7] underline decoration-white/25 underline-offset-4 transition-colors hover:text-white hover:decoration-white/60"
            >
              Explore KogSync
            </a>
          </div>
        </div>
      </div>

      {/* Restrained bottom integration strip */}
      <div className="relative z-10 border-t border-white/[0.06] bg-[#060608]/60 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-8 gap-y-3 px-5 py-4 sm:justify-between sm:px-8">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#71717A]">
            Designed to connect
          </span>
          <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-2">
            {HERO_ECOSYSTEM_STRIP.map((item) => (
              <div
                key={item.name}
                className="flex items-center gap-2 opacity-65 transition-opacity duration-150 hover:opacity-100"
              >
                <LogoMark
                  src={item.logo}
                  alt={item.name}
                  size={15}
                  invertOnDark={item.invert}
                />
                <span className="text-xs font-medium text-[#D4D4D8]">
                  {item.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
