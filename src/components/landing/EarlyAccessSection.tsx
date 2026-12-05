"use client";

import { useRef, useState } from "react";
import Script from "next/script";
import { ArrowRight, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

interface EarlyAccessSectionProps {
  turnstileSiteKey?: string;
}

type SubmitState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "created"; message: string }
  | { kind: "already_registered"; message: string }
  | { kind: "error"; message: string };

export function EarlyAccessSection({
  turnstileSiteKey,
}: EarlyAccessSectionProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<SubmitState>({ kind: "idle" });

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmedEmail = email.trim();

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setState({
        kind: "error",
        message: "Please enter a valid email address.",
      });
      return;
    }

    setState({ kind: "submitting" });

    try {
      const formData = new FormData(e.currentTarget);
      const turnstileToken = formData.get("cf-turnstile-response");

      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          name: name.trim(),
          website,
          turnstileToken:
            typeof turnstileToken === "string" ? turnstileToken : undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        error?: string;
      };

      if (!res.ok) {
        setState({
          kind: "error",
          message:
            data.error ||
            "Unable to submit your request right now. Please try again.",
        });
        return;
      }

      if (data.status === "already_registered") {
        setState({
          kind: "already_registered",
          message:
            data.message ||
            "You are already on the early-access list. We will be in touch as Beta opens.",
        });
        return;
      }

      setState({
        kind: "created",
        message:
          data.message ||
          "You are on the early-access list. Thank you for following KogSync.",
      });
      setEmail("");
      setName("");
      formRef.current?.reset();
    } catch {
      setState({
        kind: "error",
        message: "Network error while submitting. Please try again.",
      });
    }
  }

  const isSuccess =
    state.kind === "created" || state.kind === "already_registered";

  return (
    <section
      id="early-access"
      className="border-b border-white/[0.08] py-24 sm:py-32"
    >
      {turnstileSiteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js"
          strategy="afterInteractive"
        />
      )}

      <div className="mx-auto max-w-xl px-5 text-center sm:px-8">
        <div className="reveal-item">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.035em] text-[#F4F4F5] sm:text-4xl lg:leading-[1.1]">
            Help shape the future of{" "}
            <span className="text-[#8E8E93]">connected knowledge.</span>
          </h2>
          <p className="mt-4 text-pretty text-[15px] leading-relaxed text-[#A1A1AA]">
            KogSync is currently in development. Join the early-access list to
            follow its progress and be among the first to explore the Beta.
          </p>

          <form
            ref={formRef}
            onSubmit={handleSubmit}
            noValidate
            className="mt-10 space-y-4 text-left"
          >
            <div className="hidden" aria-hidden="true">
              <label htmlFor="waitlist-website">Website</label>
              <input
                id="waitlist-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="waitlist-email"
                  className="mb-1.5 block text-xs text-[#A1A1AA]"
                >
                  Email address <span className="text-[#F4F4F5]">*</span>
                </label>
                <input
                  id="waitlist-email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  disabled={state.kind === "submitting"}
                  className="w-full rounded-full border border-white/[0.12] bg-white/[0.03] px-4 py-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] transition-colors focus:border-white/40 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="waitlist-name"
                  className="mb-1.5 block text-xs text-[#A1A1AA]"
                >
                  Name <span className="text-[#71717A]">(optional)</span>
                </label>
                <input
                  id="waitlist-name"
                  name="name"
                  type="text"
                  maxLength={100}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  disabled={state.kind === "submitting"}
                  className="w-full rounded-full border border-white/[0.12] bg-white/[0.03] px-4 py-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] transition-colors focus:border-white/40 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            {turnstileSiteKey && (
              <div className="flex justify-center pt-1">
                <div
                  className="cf-turnstile"
                  data-sitekey={turnstileSiteKey}
                  data-theme="dark"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={state.kind === "submitting"}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#F4F4F5] px-6 py-3.5 text-sm font-medium text-[#060608] transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-white active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {state.kind === "submitting" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  <span>Submitting request...</span>
                </>
              ) : (
                <>
                  <span>Request Early Access</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </>
              )}
            </button>

            {state.kind === "error" && (
              <p
                role="alert"
                className="flex items-center justify-center gap-2 pt-1 text-xs text-rose-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{state.message}</span>
              </p>
            )}

            {isSuccess && (
              <p
                role="status"
                className="flex items-center justify-center gap-2 pt-1 text-xs text-emerald-300"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{state.message}</span>
              </p>
            )}

            <p className="pt-2 text-center text-[11px] text-[#71717A]">
              Your email will only be used for KogSync Beta updates and early
              access invitations.
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
