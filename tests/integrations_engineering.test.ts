import { afterEach, describe, expect, it, vi } from "vitest";
import {
  syncFigma,
  syncGitHub,
  syncGitLab,
  syncJira,
  syncLinear,
  syncPostHog,
  syncSentry,
} from "@/lib/integrations/providers/engineering";
import * as security from "@/lib/security";

describe("Batch 2: Engineering Integrations", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("syncs GitHub profile, repos, and differentiates issues vs pull_requests", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 1, login: "octocat", html_url: "https://github.com/octocat" }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 10, full_name: "acme/kogsync", private: true }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { id: 20, number: 5, title: "Fix auth", state: "open" },
            { id: 21, number: 6, title: "Add sync", state: "open", pull_request: {} },
          ]),
          { status: 200 }
        )
      ) as unknown as typeof fetch;

    const res = await syncGitHub({ accessToken: "ghp_test", cursor: null, config: {} });
    expect(res.items.map((i) => i.resourceType)).toEqual(["document", "document", "issue", "pull_request"]);
  });

  it("syncs GitLab projects, issues, and merge requests", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 1, name_with_namespace: "acme/app" }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 2, iid: 11, title: "Bug", state: "opened" }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 3, iid: 12, title: "MR", state: "merged" }]), { status: 200 })
      ) as unknown as typeof fetch;

    const res = await syncGitLab({ accessToken: "glpat-test", cursor: null, config: {} });
    expect(res.items.map((i) => i.externalId)).toEqual(["project:1", "issue:2", "mr:3"]);
  });

  it("syncs Linear issues with Raw API key header and handles GraphQL errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              viewer: {
                id: "u1",
                name: "Dev",
                assignedIssues: {
                  nodes: [{ id: "lin-1", identifier: "ENG-1", title: "Harden OAuth", state: { name: "In Progress" } }],
                },
              },
            },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ errors: [{ message: "Bad token", extensions: { code: "AUTHENTICATION_ERROR" } }] }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await syncLinear({ accessToken: "lin_api_123", authType: "api_key", cursor: null, config: {} });
    expect(res.items[0].title).toBe("[ENG-1] Harden OAuth");
    const firstHeaders = (fetchMock.mock.calls[0]?.[1]?.headers ?? {}) as Record<string, string>;
    expect(firstHeaders.Authorization).toBe("lin_api_123");

    await expect(
      syncLinear({ accessToken: "lin_api_bad", authType: "api_key", cursor: null, config: {} })
    ).rejects.toMatchObject({ reconnectRequired: true, status: 401 });
  });

  it("syncs Jira using /rest/api/3/search/jql, Figma with X-Figma-Token, Sentry, and SSRF-validated PostHog", async () => {
    vi.spyOn(security, "validateOutboundUrl").mockResolvedValue(new URL("https://us.posthog.com"));
    vi.spyOn(security, "safeOutboundFetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [{ id: 7, name: "Core" }] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [{ id: 9, key: "new-ui", active: true }] }), { status: 200 })
      );

    globalThis.fetch = vi
      .fn()
      // Jira accessible-resources + search/jql
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "cloud-1", url: "https://acme.atlassian.net", name: "Acme" }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ issues: [{ id: "100", key: "KOG-1", fields: { summary: "Deploy", status: { name: "Done" } } }] }),
          { status: 200 }
        )
      )
      // Figma
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "fig-1", handle: "designer" }), { status: 200 })
      )
      // Sentry
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ id: "sen-1", shortId: "WEB-9", title: "TypeError", level: "error", count: "12" }]),
          { status: 200 }
        )
      ) as unknown as typeof fetch;

    const jira = await syncJira({ accessToken: "jira-tok", cursor: null, config: {} });
    expect(jira.items[0].sourceUrl).toBe("https://acme.atlassian.net/browse/KOG-1");

    const figma = await syncFigma({ accessToken: "figd_123", authType: "api_key", cursor: null, config: {} });
    expect(figma.items[0].resourceType).toBe("design");

    const sentry = await syncSentry({ accessToken: "sntrys_123", cursor: null, config: { orgSlug: "acme" } });
    expect(sentry.items[0].title).toBe("[WEB-9] TypeError");

    const posthog = await syncPostHog({ accessToken: "phx_123", cursor: null, config: { host: "https://us.posthog.com" } });
    expect(posthog.items.map((i) => i.externalId)).toEqual(["project:7", "flag:7:9"]);
  });
});
