import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { checkRateLimit, isPasswordBreached, verifySameOrigin } from "@/lib/security";
import { sanitizeLogData } from "@/lib/logger";

describe("Milestone 0 Security & Isolation Audit Suite", () => {
  const rootDir = path.resolve(import.meta.dirname, "..");
  const migrationPath = path.join(
    rootDir,
    "supabase",
    "migrations",
    "00000000000000_initial_schema.sql"
  );
  const migrationSql = fs.readFileSync(migrationPath, "utf-8");

  describe("SQL Schema & Multi-Tenant RLS Security", () => {
    it("enforces Row Level Security (RLS) on all public tenancy tables", () => {
      expect(migrationSql).toMatch(/ALTER TABLE public\.workspaces ENABLE ROW LEVEL SECURITY;/);
      expect(migrationSql).toMatch(/ALTER TABLE public\.workspace_memberships ENABLE ROW LEVEL SECURITY;/);
    });

    it("verifies SECURITY DEFINER functions pin search_path strictly to prevent hijacking", () => {
      const securityDefinerMatches = migrationSql.match(/^\s*SECURITY DEFINER/gm);
      expect(securityDefinerMatches).not.toBeNull();
      expect(securityDefinerMatches!.length).toBeGreaterThanOrEqual(4);

      // Verify search_path is explicitly set to public, auth on functions
      const searchPathMatches = migrationSql.match(/^\s*SET search_path = public, auth/gm);
      expect(searchPathMatches).not.toBeNull();
      expect(searchPathMatches!.length).toBe(securityDefinerMatches!.length);
    });

    it("restricts public execution on SECURITY DEFINER functions (REVOKE ALL FROM PUBLIC)", () => {
      expect(migrationSql).toContain("REVOKE ALL ON FUNCTION public.is_workspace_member(UUID) FROM PUBLIC;");
      expect(migrationSql).toContain("REVOKE ALL ON FUNCTION public.is_workspace_owner(UUID) FROM PUBLIC;");
      expect(migrationSql).toContain("REVOKE ALL ON FUNCTION public.create_workspace(TEXT, TEXT) FROM PUBLIC;");
      expect(migrationSql).toContain("REVOKE ALL ON FUNCTION public.handle_new_user_workspace() FROM PUBLIC;");
    });

    it("eliminates infinite recursion by utilizing SECURITY DEFINER helper in workspace_memberships policies", () => {
      // In workspace_memberships policies, checking membership directly via subquery on the same table
      // causes infinite recursion. It must use the security definer function is_workspace_owner / is_workspace_member.
      expect(migrationSql).toContain("public.is_workspace_owner(workspace_id)");
      expect(migrationSql).toContain("public.is_workspace_member(workspace_id)");
      // Must not contain direct recursive SELECT from workspace_memberships inside USING/WITH CHECK of memberships
      const recursiveMatches = migrationSql.match(/CREATE POLICY.*workspace_memberships[\s\S]*?USING\s*\(\s*EXISTS\s*\(\s*SELECT 1 FROM public\.workspace_memberships/g);
      expect(recursiveMatches).toBeNull();
    });

    it("enforces orphan workspace prevention trigger (at least one owner must remain)", () => {
      expect(migrationSql).toContain("prevent_orphan_workspace");
      expect(migrationSql).toContain("trg_prevent_orphan_workspace");
      expect(migrationSql).toContain("RAISE EXCEPTION 'A workspace must have at least one owner';");
    });

    it("ensures atomic workspace creation procedure (RPC) exists with slug validation", () => {
      expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.create_workspace");
      expect(migrationSql).toContain("INSERT INTO public.workspaces");
      expect(migrationSql).toContain("INSERT INTO public.workspace_memberships");
      expect(migrationSql).toContain("role");
      expect(migrationSql).toContain("'owner'");
    });

    it("verifies personal workspace signup trigger contains idempotency check and collision-free slug", () => {
      expect(migrationSql).toContain("handle_new_user_workspace");
      // Idempotency guard
      expect(migrationSql).toContain("IF EXISTS (");
      expect(migrationSql).toContain("role = 'owner'");
      // Unique user uuid in slug prevents collisions
      expect(migrationSql).toContain("user_id::text");
      // Exception block prevents signup bricking
      expect(migrationSql).toContain("EXCEPTION");
      expect(migrationSql).toContain("RAISE WARNING");
    });
  });

  describe("Application Foundation & Secrets Audit", () => {
    it("ensures .env.example strictly contains placeholder/example values with zero secret tokens", () => {
      const envExamplePath = path.join(rootDir, ".env.example");
      const envContent = fs.readFileSync(envExamplePath, "utf-8");

      expect(envContent).not.toMatch(/eyJh[A-Za-z0-9_-]{20,}/); // JWT token prefix
      expect(envContent).not.toMatch(/sbp_[A-Za-z0-9_-]{20,}/);  // Supabase PAT
      expect(envContent).not.toMatch(/sk_(live|test)_[A-Za-z0-9_-]{20,}/); // Stripe secret key
      expect(envContent).not.toMatch(/ghp_[A-Za-z0-9_-]{20,}/);  // GitHub token
      expect(envContent).toContain("NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co");
      expect(envContent).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key");
    });

    it(".gitignore strictly excludes local environment files and credential dumps", () => {
      const gitignorePath = path.join(rootDir, ".gitignore");
      const gitignoreContent = fs.readFileSync(gitignorePath, "utf-8");

      expect(gitignoreContent).toContain(".env");
      expect(gitignoreContent).toContain(".env*.local");
      expect(gitignoreContent).toContain("node_modules");
      expect(gitignoreContent).toContain(".next");
      expect(gitignoreContent).toContain("*.pem");
    });

    it("validates Zod runtime schema against malformed URLs", () => {
      const envSchema = z.object({
        NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
        NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
        NEXT_PUBLIC_APP_URL: z.string().url(),
      });

      const validEnv = {
        NEXT_PUBLIC_SUPABASE_URL: "https://xyzcompany.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummy",
        NEXT_PUBLIC_APP_URL: "https://kogsync.com",
      };

      expect(() => envSchema.parse(validEnv)).not.toThrow();

      const invalidEnv = {
        NEXT_PUBLIC_SUPABASE_URL: "not-a-valid-url",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
        NEXT_PUBLIC_APP_URL: "ftp://invalid",
      };

      expect(() => envSchema.parse(invalidEnv)).toThrow();
    });

    it("verifies proxy convention file exists and middleware.ts is removed in Next.js 16", () => {
      const proxyPath = path.join(rootDir, "src", "proxy.ts");
      const legacyMiddlewarePath = path.join(rootDir, "src", "middleware.ts");

      expect(fs.existsSync(proxyPath)).toBe(true);
      expect(fs.existsSync(legacyMiddlewarePath)).toBe(false);

      const proxyContent = fs.readFileSync(proxyPath, "utf-8");
      expect(proxyContent).toContain("export async function proxy");
      expect(proxyContent).toContain("export const config");
    });

    it("enforces sliding-window rate limits on sensitive account security actions", () => {
      const key = `test-rate-limit-${Date.now()}`;
      const base = 1_000_000;
      expect(checkRateLimit(key, 3, 60_000, base).allowed).toBe(true);
      expect(checkRateLimit(key, 3, 60_000, base + 1000).allowed).toBe(true);
      expect(checkRateLimit(key, 3, 60_000, base + 2000).allowed).toBe(true);

      const blocked = checkRateLimit(key, 3, 60_000, base + 3000);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

      // Allowed again after window expires
      expect(checkRateLimit(key, 3, 60_000, base + 61_000).allowed).toBe(true);
    });

    it("enforces same-origin verification on mutating requests", () => {
      const validReq = new Request("https://app.kogsync.com/api/profile", {
        method: "POST",
        headers: {
          origin: "https://app.kogsync.com",
          host: "app.kogsync.com",
        },
      });
      expect(verifySameOrigin(validReq)).toBe(true);

      const evilReq = new Request("https://app.kogsync.com/api/profile", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          host: "app.kogsync.com",
        },
      });
      expect(verifySameOrigin(evilReq)).toBe(false);
    });

    it("redacts nested sensitive objects/arrays and handles circular refs in logger", () => {
      const circular: Record<string, unknown> = { name: "ok" };
      circular.self = circular;
      const sanitized = sanitizeLogData({
        token: ["raw1", "raw2"],
        nested: { apiKey: { value: "secret" } },
        count: BigInt(42),
        circular,
      }) as Record<string, unknown>;

      expect(sanitized.token).toBe("[REDACTED]");
      expect((sanitized.nested as Record<string, unknown>).apiKey).toBe("[REDACTED]");
      expect(sanitized.count).toBe("42");
      expect((sanitized.circular as Record<string, unknown>).self).toBe("[Circular]");
    });

    it("detects breached passwords via HIBP k-anonymity prefix and fails open on errors", async () => {
      // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:3861493\n", { status: 200 })
        )
        .mockResolvedValueOnce(
          new Response("00000000000000000000000000000000000:1\n", { status: 200 })
        )
        .mockRejectedValueOnce(new Error("Network timeout"));

      try {
        expect(await isPasswordBreached("password")).toBe(true);
        expect(await isPasswordBreached("Unique!KogSync#2026$Pass")).toBe(false);
        expect(await isPasswordBreached("password")).toBe(false); // Fail-open on network error
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });
});
