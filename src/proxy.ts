import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { PROTECTED_APP_PATHS } from "@/lib/routes";

function buildCspHeader(nonce: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    "https://challenges.cloudflare.com",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ].join(" ");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com",
    "frame-src 'self' https://challenges.cloudflare.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

function verifyCloudflareOriginSecret(request: NextRequest): boolean {
  const expected = process.env.CLOUDFLARE_ORIGIN_VERIFY_SECRET?.trim();
  if (!expected) {
    if (
      (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") &&
      process.env.REQUIRE_CLOUDFLARE_ORIGIN_VERIFY === "true"
    ) {
      return false;
    }
    return true;
  }

  const provided = request.headers.get("x-origin-verify") ?? "";
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function applySecurityHeaders(response: NextResponse, csp: string): NextResponse {
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export async function proxy(request: NextRequest) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const csp = buildCspHeader(nonce);

  // Forward nonce & CSP on request headers so Next.js attaches nonce to RSC inline scripts
  request.headers.set("x-nonce", nonce);
  request.headers.set("Content-Security-Policy", csp);

  if (!verifyCloudflareOriginSecret(request)) {
    return applySecurityHeaders(new NextResponse("Forbidden", { status: 403 }), csp);
  }

  const path = request.nextUrl.pathname;
  const isAppAccessEnabled = process.env.ENABLE_APP_ACCESS === "true";

  // Pre-launch lockdown: block all non-waitlist APIs and app/auth/share routes unless explicitly enabled
  if (!isAppAccessEnabled) {
    if (path.startsWith("/api/") && path !== "/api/waitlist") {
      return applySecurityHeaders(
        new NextResponse("Not Found", { status: 404 }),
        csp
      );
    }

    const isLockedRoute =
      path === "/login" ||
      path === "/signup" ||
      path === "/share" ||
      path.startsWith("/share/") ||
      PROTECTED_APP_PATHS.some(
        (p) => path === p || path.startsWith(`${p}/`)
      );

    if (isLockedRoute) {
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      return applySecurityHeaders(NextResponse.redirect(url), csp);
    }
  }

  // API routes enforce fail-closed supabase.auth.getUser() in their own handlers.
  // Skipping updateSession() on /api/* avoids 2-3x redundant Auth round-trips per API request.
  if (path.startsWith("/api/")) {
    return applySecurityHeaders(NextResponse.next({ request }), csp);
  }

  // In pre-launch showcase mode, avoid unnecessary Supabase session round-trips on public routes
  if (!isAppAccessEnabled) {
    return applySecurityHeaders(NextResponse.next({ request }), csp);
  }

  const { supabaseResponse, user } = await updateSession(request);

  // Protect all authenticated workspace routes
  const isProtected = PROTECTED_APP_PATHS.some(
    (p) => path === p || path.startsWith(`${p}/`)
  );
  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return applySecurityHeaders(NextResponse.redirect(url), csp);
  }

  // Redirect authenticated users away from /login and /signup
  if ((path === "/login" || path === "/signup") && user) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return applySecurityHeaders(NextResponse.redirect(url), csp);
  }

  return applySecurityHeaders(supabaseResponse, csp);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
