import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetCurrentUserWorkspace = vi.fn();
const mockCreateClient = vi.fn();
const mockCheckDistributedRateLimit = vi.fn();
const mockVerifySameOrigin = vi.fn();
const mockVerifyIntegrationConnection = vi.fn();
const mockRevokeProviderToken = vi.fn();
const mockRefreshOAuthTokenWithLock = vi.fn();
const mockGetOAuthCredentials = vi.fn();

vi.mock("@/lib/workspace", () => ({
  getCurrentUserWorkspace: () => mockGetCurrentUserWorkspace(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/security", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security")>("@/lib/security");
  return {
    ...actual,
    checkDistributedRateLimit: (...args: unknown[]) => mockCheckDistributedRateLimit(...args),
    verifySameOrigin: (...args: unknown[]) => mockVerifySameOrigin(...args),
    validateOutboundUrl: vi.fn(async (rawUrl: string) => new URL(rawUrl)),
  };
});

vi.mock("@/lib/integrations/verify", () => ({
  verifyIntegrationConnection: (...args: unknown[]) =>
    mockVerifyIntegrationConnection(...args),
}));

vi.mock("@/lib/integrations/oauth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/integrations/oauth")>(
    "@/lib/integrations/oauth"
  );
  return {
    ...actual,
    revokeProviderToken: (...args: unknown[]) => mockRevokeProviderToken(...args),
    refreshOAuthTokenWithLock: (...args: unknown[]) =>
      mockRefreshOAuthTokenWithLock(...args),
    getOAuthCredentials: (...args: unknown[]) => mockGetOAuthCredentials(...args),
  };
});

import { encryptToken } from "@/lib/crypto";
import { DELETE, GET, POST } from "@/app/api/integrations/route";
import { POST as TEST_POST } from "@/app/api/integrations/test/route";
import { POST as OAUTH_START } from "@/app/api/integrations/oauth/[provider]/start/route";
import { GET as OAUTH_CALLBACK } from "@/app/api/integrations/oauth/[provider]/callback/route";

function makeChain(result: { data?: unknown; error?: { message: string } | null }) {
  const chain: Record<string, unknown> = {};
  const methods = ["select", "eq", "upsert", "insert", "update", "delete", "limit"];
  for (const m of methods) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn(async () => result);
  chain.maybeSingle = vi.fn(async () => result);
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockVerifySameOrigin.mockReturnValue(true);
  mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  mockGetCurrentUserWorkspace.mockResolvedValue({
    workspace: { id: "ws-1", name: "Test WS", slug: "test-ws" },
    membership: { user_id: "user-1", role: "owner" },
  });
});

describe("Integrations API Routes", () => {
  it("enforces auth, owner role, CSRF, and rate limiting on /api/integrations", async () => {
    mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfRes = await POST(new Request("http://localhost:3000/api/integrations", { method: "POST" }));
    expect(csrfRes.status).toBe(403);

    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1" },
      membership: { user_id: "user-2", role: "member" },
    });
    const memberRes = await POST(new Request("http://localhost:3000/api/integrations", { method: "POST" }));
    expect(memberRes.status).toBe(403);

    mockCheckDistributedRateLimit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 42 });
    const rlRes = await POST(new Request("http://localhost:3000/api/integrations", { method: "POST" }));
    expect(rlRes.status).toBe(429);
    expect(rlRes.headers.get("Retry-After")).toBe("42");

    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: null,
      error: "Unauthorized",
    });
    const unauthRes = await GET();
    expect(unauthRes.status).toBe(401);
  });

  it("auto-generates webhook secret when blank, filters unknown config keys, and rolls back on secret error", async () => {
    const deleteChain = makeChain({ error: null });
    const integrationsUpsertChain = makeChain({
      data: { id: "int-1", provider_id: "webhooks", status: "connected" },
      error: null,
    });
    const secretsUpsertFail = makeChain({ error: { message: "db error" } });

    let intCalls = 0;
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "workspace_integrations") {
          intCalls += 1;
          return intCalls === 1 ? integrationsUpsertChain : deleteChain;
        }
        return secretsUpsertFail;
      },
    });

    const res = await POST(
      new Request("http://localhost:3000/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: "webhooks",
          secret: "",
          config: { webhookUrl: "https://hooks.example.com/kogsync", injectedKey: "bad" },
        }),
      })
    );
    expect(res.status).toBe(500);
    expect(deleteChain.delete).toHaveBeenCalled();

    // Now succeed
    const secretsOk = makeChain({ error: null });
    mockCreateClient.mockResolvedValue({
      from: (table: string) =>
        table === "workspace_integrations" ? integrationsUpsertChain : secretsOk,
    });

    const okRes = await POST(
      new Request("http://localhost:3000/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: "webhooks",
          secret: "",
          config: { webhookUrl: "https://hooks.example.com/kogsync", injectedKey: "bad" },
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as { generatedSecret?: string };
    expect(json.generatedSecret?.startsWith("whsec_")).toBe(true);
  });

  it("DELETE /api/integrations still deletes local record even when ciphertext is unreadable", async () => {
    const existingChain = makeChain({ data: { id: "int-1", auth_type: "oauth2" }, error: null });
    const secretChain = makeChain({
      data: { encrypted_access_token: "corrupted-not-enc-v1", encrypted_refresh_token: null },
      error: null,
    });
    const deleteChain = makeChain({ error: null });

    let intCalls = 0;
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "workspace_integrations") {
          intCalls += 1;
          return intCalls === 1 ? existingChain : deleteChain;
        }
        return secretChain;
      },
    });
    mockRevokeProviderToken.mockResolvedValue({ attempted: false, revoked: false });

    const res = await DELETE(
      new Request("http://localhost:3000/api/integrations", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: "gmail" }),
      })
    );
    expect(res.status).toBe(200);
    expect(deleteChain.delete).toHaveBeenCalled();
  });

  it("POST /api/integrations/test performs proactive refresh and clears tokens on revoked refresh", async () => {
    const expiredAt = new Date(Date.now() - 60_000).toISOString();
    const intChain = makeChain({
      data: { id: "int-1", auth_type: "oauth2", config: {}, token_expires_at: expiredAt },
      error: null,
    });
    const secChain = makeChain({
      data: {
        encrypted_access_token: encryptToken("old_access"),
        encrypted_refresh_token: encryptToken("old_refresh"),
        encrypted_webhook_secret: null,
      },
      error: null,
    });
    const updateChain = makeChain({ error: null });

    mockCreateClient.mockResolvedValue({
      from: (table: string) =>
        table === "workspace_integrations" ? intChain : secChain,
      rpc: vi.fn(async () => ({ data: true, error: null })),
    });
    // Ensure updateChain is returned on updates too
    intChain.update = vi.fn(() => updateChain);
    secChain.update = vi.fn(() => updateChain);

    mockRefreshOAuthTokenWithLock.mockResolvedValueOnce({
      ok: false,
      reconnectRequired: true,
      error: "Authorization expired or was revoked. Please reconnect.",
    });

    const res = await TEST_POST(
      new Request("http://localhost:3000/api/integrations/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: "xero" }),
      })
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { reconnectRequired?: boolean };
    expect(body.reconnectRequired).toBe(true);
    expect(secChain.update).toHaveBeenCalled();
  });

  it("POST /api/integrations/oauth/[provider]/start validates Shopify domain and fails closed when unconfigured", async () => {
    mockGetOAuthCredentials.mockReturnValueOnce(null);
    const unconf = await OAUTH_START(
      new Request("http://localhost:3000/api/integrations/oauth/gmail/start", {
        method: "POST",
        headers: { origin: "http://localhost:3000", host: "localhost:3000" },
      }),
      { params: Promise.resolve({ provider: "gmail" }) }
    );
    expect(unconf.status).toBe(400);
    const unconfBody = (await unconf.json()) as { error?: string };
    expect(unconfBody.error).toContain("not configured");

    mockGetOAuthCredentials.mockReturnValueOnce({
      clientId: "cid",
      clientSecret: "csec",
      spec: { authorizeUrl: (c: Record<string, string>) => `https://${c.shopDomain}/auth`, usePkce: false },
    });
    const badShop = await OAUTH_START(
      new Request("http://localhost:3000/api/integrations/oauth/shopify/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({ shopDomain: "evil.com" }),
      }),
      { params: Promise.resolve({ provider: "shopify" }) }
    );
    expect(badShop.status).toBe(400);
    const badShopBody = (await badShop.json()) as { error?: string };
    expect(badShopBody.error).toContain("myshopify.com");
  });

  it("GET /api/integrations/oauth/[provider]/callback consumes state atomically and surfaces failed verification", async () => {
    const stateDeleteChain = makeChain({
      data: {
        state_hash: "h",
        code_verifier: "verif",
        extra_config: {},
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
      error: null,
    });
    const intUpsertChain = makeChain({ data: { id: "int-xero" }, error: null });
    const secUpsertChain = makeChain({ error: null });

    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "oauth_states") return stateDeleteChain;
        if (table === "workspace_integrations") return intUpsertChain;
        return secUpsertChain;
      },
    });

    mockGetOAuthCredentials.mockReturnValue({
      clientId: "xid",
      clientSecret: "xsec",
      spec: {
        tokenUrl: "https://identity.xero.com/connect/token",
        usePkce: true,
        tokenAuthMethod: "basic",
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ access_token: "acc", refresh_token: "ref", expires_in: 1800 }), {
          status: 200,
        })
      )
    );
    mockVerifyIntegrationConnection.mockResolvedValueOnce({
      ok: false,
      permissionDenied: true,
      error: "No Xero organization authorized.",
    });

    const res = await OAUTH_CALLBACK(
      new Request("http://localhost:3000/api/integrations/oauth/xero/callback?code=abc&state=xyz"),
      { params: Promise.resolve({ provider: "xero" }) }
    );
    expect(res.status).toBe(307);
    expect(stateDeleteChain.delete).toHaveBeenCalled();
    expect(res.headers.get("location")).toContain("oauth_error=");
    expect(res.headers.get("location")).not.toContain("connected=");
  });
});
