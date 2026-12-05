import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/supabase/middleware", () => ({
  updateSession: vi.fn(async (req: NextRequest) => ({
    supabaseResponse: new Response(null, { status: 200 }),
    user: null,
    request: req,
  })),
}));

import { proxy } from "@/proxy";

describe("Pre-Launch Lockdown in src/proxy.ts", () => {
  const originalEnv = process.env.ENABLE_APP_ACCESS;

  beforeEach(() => {
    delete process.env.ENABLE_APP_ACCESS;
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.ENABLE_APP_ACCESS;
    } else {
      process.env.ENABLE_APP_ACCESS = originalEnv;
    }
  });

  it("allows / and /api/waitlist in pre-launch mode", async () => {
    const homeRes = await proxy(new NextRequest("https://kogsync.com/"));
    expect(homeRes.status).toBe(200);

    const waitlistRes = await proxy(
      new NextRequest("https://kogsync.com/api/waitlist", { method: "POST" })
    );
    expect(waitlistRes.status).toBe(200);
  });

  it("blocks all other /api/* routes with 404 when ENABLE_APP_ACCESS is not true", async () => {
    for (const apiPath of ["/api/profile", "/api/knowledge", "/api/integrations"]) {
      const res = await proxy(new NextRequest(`https://kogsync.com${apiPath}`));
      expect(res.status).toBe(404);
    }
  });

  it("redirects /login, /signup, /share/*, and /dashboard* to / when locked down", async () => {
    for (const appPath of ["/login", "/signup", "/share/token-123", "/dashboard", "/settings"]) {
      const res = await proxy(new NextRequest(`https://kogsync.com${appPath}`));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://kogsync.com/");
    }
  });
});
