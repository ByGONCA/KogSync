import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetCurrentUserWorkspace = vi.fn();
const mockCreateClient = vi.fn();

vi.mock("@/lib/workspace", () => ({
  getCurrentUserWorkspace: () => mockGetCurrentUserWorkspace(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

import { GET as INTEGRATIONS_GET, POST as INTEGRATIONS_POST, DELETE as INTEGRATIONS_DELETE } from "@/app/api/integrations/route";
import { GET as AI_KEYS_GET } from "@/app/api/integrations/ai-keys/route";
import { GET as ITEMS_GET } from "@/app/api/integrations/items/route";
import { POST as OAUTH_START_POST } from "@/app/api/integrations/oauth/[provider]/start/route";
import { GET as OAUTH_CALLBACK_GET } from "@/app/api/integrations/oauth/[provider]/callback/route";
import { POST as TEST_POST } from "@/app/api/integrations/test/route";

function makeChain(result: Record<string, unknown>) {
  const chain: Record<string, unknown> = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    or: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => result),
    single: vi.fn(async () => result),
    then: (resolve: (val: Record<string, unknown>) => void) =>
      Promise.resolve(result).then(resolve),
  };
  return chain;
}

describe("Red-Team Security Suite: /settings/integrations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    process.env.KOGSYNC_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("blocks unauthenticated requests across all integration endpoints (401)", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: null,
      membership: null,
      error: "Unauthorized",
    });

    expect((await INTEGRATIONS_GET()).status).toBe(401);
    expect((await AI_KEYS_GET()).status).toBe(401);
    expect((await ITEMS_GET(new Request("http://localhost:3000/api/integrations/items"))).status).toBe(401);
    expect(
      (
        await OAUTH_START_POST(
          new Request("http://localhost:3000/api/integrations/oauth/slack/start", {
            method: "POST",
            headers: { origin: "http://localhost:3000", host: "localhost:3000" },
          }),
          { params: Promise.resolve({ provider: "slack" }) }
        )
      ).status
    ).toBe(401);
  });

  it("blocks non-owner workspace members from reading private integration configs, hints, AI keys, or starting OAuth (403)", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1" },
      membership: { user_id: "member-1", role: "member" },
      error: null,
    });

    expect((await INTEGRATIONS_GET()).status).toBe(403);
    expect((await AI_KEYS_GET()).status).toBe(403);

    const postRes = await INTEGRATIONS_POST(
      new Request("http://localhost:3000/api/integrations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({ providerId: "webhooks", config: { webhookUrl: "https://example.com/hook" } }),
      })
    );
    expect(postRes.status).toBe(403);

    const delRes = await INTEGRATIONS_DELETE(
      new Request("http://localhost:3000/api/integrations", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({ providerId: "slack" }),
      })
    );
    expect(delRes.status).toBe(403);

    const oauthRes = await OAUTH_START_POST(
      new Request("http://localhost:3000/api/integrations/oauth/slack/start", {
        method: "POST",
        headers: { origin: "http://localhost:3000", host: "localhost:3000" },
      }),
      { params: Promise.resolve({ provider: "slack" }) }
    );
    expect(oauthRes.status).toBe(403);
  });

  it("enforces visibility=workspace filter for non-owner members and neutralizes PostgREST .or() filter injection", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1" },
      membership: { user_id: "member-1", role: "member" },
      error: null,
    });

    const intChain = makeChain({ data: [{ provider_id: "github" }], error: null });
    const itemsChain = makeChain({ data: [], error: null });
    mockCreateClient.mockResolvedValue({
      from: (table: string) =>
        table === "workspace_integrations" ? intChain : itemsChain,
    });

    const res = await ITEMS_GET(
      new Request(
        "http://localhost:3000/api/integrations/items?q=" +
          encodeURIComponent("test%,content_hash.ilike.a%")
      )
    );
    expect(res.status).toBe(200);
    expect(itemsChain.eq).toHaveBeenCalledWith("visibility", "workspace");
    const orCall = (itemsChain.or as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as string;
    expect(orCall).not.toContain("content_hash.ilike");
    expect(orCall.split(",")).toHaveLength(3);
  });

  it("blocks cross-origin CSRF requests on mutating endpoints (403)", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1" },
      membership: { user_id: "owner-1", role: "owner" },
      error: null,
    });

    const csrfPost = await INTEGRATIONS_POST(
      new Request("http://localhost:3000/api/integrations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://evil.example",
          host: "localhost:3000",
        },
        body: JSON.stringify({ providerId: "slack", secret: "xoxb-123456" }),
      })
    );
    expect(csrfPost.status).toBe(403);

    const csrfOAuth = await OAUTH_START_POST(
      new Request("http://localhost:3000/api/integrations/oauth/slack/start", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          host: "localhost:3000",
        },
      }),
      { params: Promise.resolve({ provider: "slack" }) }
    );
    expect(csrfOAuth.status).toBe(403);
  });

  it("blocks SSRF webhook/host URLs targeting metadata, loopback, IPv4-mapped IPv6, and embedded credentials", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1" },
      membership: { user_id: "owner-1", role: "owner" },
      error: null,
    });

    const ssrfTargets = [
      "http://169.254.169.254/latest/meta-data/",
      "http://127.0.0.1:54322/rest/v1/",
      "https://[::ffff:127.0.0.1]/admin",
      "https://user:pass@example.com/hook",
      "http://localhost:3000/api/integrations",
    ];

    for (const webhookUrl of ssrfTargets) {
      const res = await INTEGRATIONS_POST(
        new Request("http://localhost:3000/api/integrations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            origin: "http://localhost:3000",
            host: "localhost:3000",
          },
          body: JSON.stringify({
            providerId: "webhooks",
            config: { webhookUrl },
          }),
        })
      );
      expect(res.status).toBe(400);
    }
  });

  it("neutralizes reflected oauth_error spoofing in OAuth callback", async () => {
    const res = await OAUTH_CALLBACK_GET(
      new Request(
        "http://localhost:3000/api/integrations/oauth/github/callback?error=" +
          encodeURIComponent("Session expired. Re-login at https://evil.com")
      ),
      { params: Promise.resolve({ provider: "github" }) }
    );
    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).not.toContain("evil.com");
    expect(location).toContain("oauth_error=Authorization");
  });

  it("returns 422 instead of 500 if stored AI key decryption fails in POST /api/integrations/test", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1" },
      membership: { user_id: "owner-1", role: "owner" },
      error: null,
    });
    mockCreateClient.mockResolvedValue({
      from: () => makeChain({ data: { encrypted_key: "corrupted-ciphertext" }, error: null }),
    });

    const res = await TEST_POST(
      new Request("http://localhost:3000/api/integrations/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({ providerId: "openai" }),
      })
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { ok: boolean; reconnectRequired?: boolean };
    expect(body.ok).toBe(false);
    expect(body.reconnectRequired).toBe(true);
  });
});
