"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { authCredentialsSchema } from "@/lib/auth/schema";
import {
  checkDistributedRateLimit,
  isPasswordBreached,
  verifyTurnstileToken,
} from "@/lib/security";
import { logger } from "@/lib/logger";

async function getClientIp(): Promise<string> {
  const hdrs = await headers();
  if (process.env.CLOUDFLARE_ORIGIN_VERIFY_SECRET?.trim()) {
    const cfIp = hdrs.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp;
  }
  const realIp = hdrs.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = hdrs.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "unknown";
}

export async function loginAction(formData: FormData): Promise<void> {
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const turnstileToken = formData.get("cf-turnstile-response");
  const clientIp = await getClientIp();

  const turnstileOk = await verifyTurnstileToken(
    typeof turnstileToken === "string" ? turnstileToken : null,
    clientIp === "unknown" ? undefined : clientIp
  );
  if (!turnstileOk) {
    redirect("/login?code=bot_check_failed");
  }

  const parseResult = authCredentialsSchema.safeParse({
    email: rawEmail,
    password: rawPassword,
  });

  if (!parseResult.success) {
    redirect("/login?code=invalid_input");
  }

  const { email, password } = parseResult.data;
  const normalizedEmail = email.toLowerCase();

  const [rate, acctRate] = await Promise.all([
    checkDistributedRateLimit(
      `auth:login:${clientIp}:${normalizedEmail}`,
      10,
      15 * 60 * 1000,
      { failClosedInProd: true }
    ),
    checkDistributedRateLimit(
      `auth:login:acct:${normalizedEmail}`,
      20,
      15 * 60 * 1000,
      { failClosedInProd: true }
    ),
  ]);
  if (!rate.allowed || !acctRate.allowed) {
    logger.warn("Login rate limit exceeded", { ip: clientIp });
    redirect("/login?code=rate_limited");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error) {
    logger.warn("Login attempt failed", { ip: clientIp, code: error.code });
    redirect("/login?code=invalid_credentials");
  }

  redirect("/dashboard");
}

export async function signupAction(formData: FormData): Promise<void> {
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const turnstileToken = formData.get("cf-turnstile-response");
  const clientIp = await getClientIp();

  const turnstileOk = await verifyTurnstileToken(
    typeof turnstileToken === "string" ? turnstileToken : null,
    clientIp === "unknown" ? undefined : clientIp
  );
  if (!turnstileOk) {
    redirect("/signup?code=bot_check_failed");
  }

  const parseResult = authCredentialsSchema.safeParse({
    email: rawEmail,
    password: rawPassword,
  });

  if (!parseResult.success) {
    redirect("/signup?code=invalid_input");
  }

  const { email, password } = parseResult.data;
  const normalizedEmail = email.toLowerCase();

  const rate = await checkDistributedRateLimit(
    `auth:signup:${clientIp}`,
    5,
    15 * 60 * 1000,
    { failClosedInProd: true }
  );
  if (!rate.allowed) {
    logger.warn("Signup rate limit exceeded", { ip: clientIp });
    redirect("/signup?code=rate_limited");
  }

  if (await isPasswordBreached(password)) {
    logger.warn("Signup rejected due to breached password", { ip: clientIp });
    redirect("/signup?code=breached_password");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
  });

  if (error) {
    logger.warn("Signup attempt failed", { ip: clientIp, code: error.code });
    redirect("/signup?code=signup_failed");
  }

  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
