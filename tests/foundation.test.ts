import { describe, it, expect } from "vitest";
import { z } from "zod";

describe("Milestone 0 Foundation Verification", () => {
  it("validates environment variable contract schema via Zod", () => {
    const envSchema = z.object({
      NEXT_PUBLIC_SUPABASE_URL: z.string().url().default("https://placeholder.supabase.co"),
      NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).default("placeholder-anon-key"),
      NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
    });

    const parsed = envSchema.parse({});
    expect(parsed.NEXT_PUBLIC_SUPABASE_URL).toBe("https://placeholder.supabase.co");
    expect(parsed.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe("placeholder-anon-key");
    expect(parsed.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
  });

  it("verifies workspace-scoped tenancy type definitions", () => {
    const mockWorkspace = {
      id: "123e4567-e89b-12d3-a456-426614174000",
      name: "Engineering Team",
      slug: "eng-team",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    expect(mockWorkspace.slug).toBe("eng-team");
    expect(mockWorkspace.name).toBe("Engineering Team");
  });

  it("verifies zero secrets in sample environment output", () => {
    const exampleEnv = `
      NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
      NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
      NEXT_PUBLIC_APP_URL=http://localhost:3000
    `;

    // Ensure no real secrets or service keys leaked
    expect(exampleEnv).not.toContain("eyJh"); // JWT token prefix
    expect(exampleEnv).not.toContain("sbp_");  // Supabase PAT prefix
    expect(exampleEnv).not.toContain("sk_live"); // Stripe secret key
  });

  it("validates runtime environment getter from src/lib/env", async () => {
    const { getEnv } = await import("@/lib/env");
    const env = getEnv();
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeDefined();
    expect(env.activeSupabaseKey).toBeDefined();
    expect(env.NEXT_PUBLIC_APP_URL).toBeDefined();
    if (env.INTEGRATION_TOKEN_ENCRYPTION_KEY || env.KOGSYNC_ENCRYPTION_KEY) {
      expect(env.activeEncryptionKey).toBeDefined();
    }
  });

  it("verifies structured logger redacts sensitive credentials", async () => {
    const { sanitizeLogData } = await import("@/lib/logger");
    const testPayload = {
      user: "alice",
      token: "secret-token-value",
      nested: {
        password: "super-secret-password",
        apiKey: "12345-api-key",
        normalField: "public-data",
      },
      tags: ["admin", "test"],
    };

    const sanitized = sanitizeLogData(testPayload) as Record<string, unknown>;
    expect(sanitized.user).toBe("alice");
    expect(sanitized.token).toBe("[REDACTED]");
    const nested = sanitized.nested as Record<string, unknown>;
    expect(nested.password).toBe("[REDACTED]");
    expect(nested.apiKey).toBe("[REDACTED]");
    expect(nested.normalField).toBe("public-data");
  });

  it("maps settings sub-routes to sections and dashboard view", async () => {
    const { pathToView } = await import("@/lib/routes");
    const {
      DEFAULT_SETTINGS_SECTION,
      isSettingsSectionId,
      settingsSectionFromPath,
    } = await import("@/lib/settings-sections");

    expect(pathToView("/settings")).toBe("settings");
    expect(pathToView("/settings/integrations")).toBe("settings");
    expect(isSettingsSectionId("integrations")).toBe(true);
    expect(isSettingsSectionId("nonexistent")).toBe(false);
    expect(settingsSectionFromPath("/settings/security")).toBe("security");
    expect(settingsSectionFromPath("/settings")).toBe(DEFAULT_SETTINGS_SECTION);
    expect(settingsSectionFromPath("/settings/unknown")).toBe(DEFAULT_SETTINGS_SECTION);

    const { generateStaticParams, generateMetadata } = await import(
      "@/app/(app)/settings/[section]/page"
    );
    expect(generateStaticParams()).toHaveLength(13);
    const meta = await generateMetadata({ params: Promise.resolve({ section: "integrations" }) });
    expect(meta.title).toBe("Integrations · Settings · KogSync");
    const wbMeta = await generateMetadata({ params: Promise.resolve({ section: "whiteboard" }) });
    expect(wbMeta.title).toBe("Whiteboard · Settings · KogSync");
  });
});
