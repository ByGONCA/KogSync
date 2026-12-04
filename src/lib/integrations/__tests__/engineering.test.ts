import { afterEach, describe, expect, it, vi } from "vitest";
import { INTEGRATION_BY_ID } from "@/lib/integrations/catalog";
import {
  createGitHubIssue,
  createJiraIssue,
  syncFigma,
  syncGitLab,
  syncSentry,
} from "@/lib/integrations/providers/engineering";
import type { ProviderSyncContext } from "@/lib/integrations/types";

function makeCtx(
  _providerId: string,
  config: Record<string, string> = {},
  authType: "oauth2" | "api_key" = "api_key"
): ProviderSyncContext {
  return {
    authType,
    accessToken: "test_token_value_123456",
    config,
    cursor: null,
  };
}

describe("Engineering integrations catalog & per-workspace configuration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes per-workspace configFields on all 7 Engineering providers", () => {
    const ids = ["github", "gitlab", "linear", "jira", "figma", "sentry", "posthog"];
    for (const id of ids) {
      const item = INTEGRATION_BY_ID.get(id);
      expect(item?.category).toBe("Engineering");
      expect(item?.configFields?.some((f) => f.key === "defaultVisibility")).toBe(true);
    }
    expect(INTEGRATION_BY_ID.get("figma")?.configFields?.some((f) => f.key === "fileKeys")).toBe(
      true
    );
    expect(INTEGRATION_BY_ID.get("sentry")?.configFields?.some((f) => f.key === "host")).toBe(true);
  });

  it("rejects SSRF/private hosts in syncSentry and syncGitLab", async () => {
    await expect(
      syncSentry(makeCtx("sentry", { orgSlug: "acme", host: "https://127.0.0.1" }))
    ).rejects.toThrow();

    await expect(
      syncGitLab(makeCtx("gitlab", { host: "http://169.254.169.254" }))
    ).rejects.toThrow();
  });

  it("syncs Figma fileKeys with configured per-workspace visibility", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "u1", handle: "designer", email: "d@example.com" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: "KogSync Design System",
            lastModified: "2026-12-01T10:00:00Z",
            version: "42",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    vi.stubGlobal("fetch", fetchMock);

    const res = await syncFigma(
      makeCtx("figma", { fileKeys: "AbCdEfGh1234", defaultVisibility: "workspace" })
    );

    const fileItem = res.items.find((i) => i.externalId === "file:AbCdEfGh1234");
    expect(fileItem).toBeDefined();
    expect(fileItem?.resourceType).toBe("design");
    expect(fileItem?.title).toBe("KogSync Design System");
    expect(fileItem?.visibility).toBe("workspace");
  });

  it("validates repository and project identifiers on write-back helpers", async () => {
    await expect(
      createGitHubIssue({
        accessToken: "ghp_test",
        repo: "invalid-repo-format",
        title: "Test",
      })
    ).rejects.toThrow("Invalid GitHub repository format");

    await expect(
      createJiraIssue({
        accessToken: "atl_test",
        cloudId: "bad id!",
        projectKey: "KOG",
        summary: "Test",
      })
    ).rejects.toThrow("Invalid Jira cloudId or projectKey");
  });
});
