import Link from "next/link";
import Image from "next/image";
import Script from "next/script";
import { Button } from "@/components/ui/button";
import { ScrollReveal } from "@/components/motion";
import { signupAction } from "@/lib/auth/actions";

const SIGNUP_ERROR_MESSAGES: Record<string, string> = {
  invalid_input: "Please enter a valid email address and password (8+ characters).",
  signup_failed: "Unable to create your account. Please verify your details or try signing in.",
  rate_limited: "Too many signup attempts. Please wait a few minutes and try again.",
  bot_check_failed: "Security verification failed. Please complete the challenge and retry.",
  breached_password:
    "This password has appeared in a known data breach. Please choose a stronger, unique password.",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code } = await searchParams;
  const errorMessage = code ? SIGNUP_ERROR_MESSAGES[code] : undefined;
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6 bg-canvas text-fg-default">
      {turnstileSiteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js"
          strategy="afterInteractive"
        />
      )}
      <ScrollReveal className="w-full max-w-md">
      <div className="w-full rounded-xl border border-border-subtle bg-surface p-8 shadow-2xl">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-2.5 mb-2">
            <Image
              src="/official-logos/KogSync_mark_white_64.webp"
              alt="KogSync Logo"
              width={28}
              height={28}
              priority
              className="hidden dark:block rounded-md"
            />
            <Image
              src="/official-logos/KogSync_mark_64.webp"
              alt="KogSync Logo"
              width={28}
              height={28}
              priority
              className="block dark:hidden rounded-md"
            />
            <span className="text-xl font-bold tracking-tight">KogSync</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg-default">Create your account</h1>
          <p className="mt-1 text-sm text-fg-muted">Your personal workspace is created automatically when you sign up</p>
        </div>

        {errorMessage && (
          <div className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
            {errorMessage}
          </div>
        )}

        <form action={signupAction} className="space-y-4">
          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-fg-muted mb-1.5" htmlFor="email">
              Email Address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              placeholder="you@domain.com"
              className="w-full rounded-lg border border-border-subtle bg-canvas px-3.5 py-2.5 text-sm text-fg-default placeholder:text-fg-muted/60 focus:border-brand-primary focus:outline-none focus:ring-1 focus:ring-brand-primary transition"
            />
          </div>

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-fg-muted mb-1.5" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              placeholder="••••••••"
              className="w-full rounded-lg border border-border-subtle bg-canvas px-3.5 py-2.5 text-sm text-fg-default placeholder:text-fg-muted/60 focus:border-brand-primary focus:outline-none focus:ring-1 focus:ring-brand-primary transition"
            />
          </div>

          {turnstileSiteKey && (
            <div className="cf-turnstile" data-sitekey={turnstileSiteKey} data-theme="auto" />
          )}

          <Button type="submit" variant="primary" className="w-full mt-2">
            Create Account & Personal Workspace
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-fg-muted">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-blue-400 hover:text-blue-300 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
      </ScrollReveal>
    </main>
  );
}
