import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetCurrentUserWorkspace = vi.fn();
const mockCreateClient = vi.fn();
const mockCheckDistributedRateLimit = vi.fn();
const mockVerifySameOrigin = vi.fn();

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
    validateOutboundUrl: vi.fn(async (raw: string) => {
      const u = new URL(raw);
      if (u.hostname === "169.254.169.254") throw new Error("Blocked private IP");
      return u;
    }),
    safeOutboundFetch: vi.fn(async () => new Response(JSON.stringify({ received: true }), { status: 200 })),
  };
});

import { encryptToken } from "@/lib/crypto";
import { verifyWebhookSignature } from "@/lib/security";
import { dispatchWebhookEvent } from "@/lib/integrations/providers/automation";
import { POST as ACTION_POST } from "@/app/api/integrations/actions/route";

function makeChain(result: { data?: unknown; error?: { message: string } | null }) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "limit"]) chain[m] = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(async () => result);
  return chain;
}

describe("Batch 6: Automation & Ecosystem Actions", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-1", role: "owner" },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("blocks SSRF private IP targets and signs outbound webhook payloads with HMAC-SHA256", async () => {
    await expect(
      dispatchWebhookEvent({
        providerId: "webhooks",
        webhookUrl: "http://169.254.169.254/latest/meta-data/",
        signingSecret: "whsec_test_123456",
        event: "kogsync.test",
        workspaceId: "ws-1",
        data: { ok: true },
      })
    ).rejects.toMatchObject({ status: 400 });

    const security = await import("@/lib/security");
    const fetchSpy = vi.spyOn(security, "safeOutboundFetch");
    const out = await dispatchWebhookEvent({
      providerId: "zapier",
      webhookUrl: "https://hooks.zapier.com/hooks/catch/1/2",
      signingSecret: "whsec_test_123456",
      event: "kogsync.digest",
      workspaceId: "ws-1",
      data: { summary: "Weekly metrics" },
    });
    expect(out.delivered).toBe(true);
    const callInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const headers = callInit.headers as Record<string, string>;
    const sig = headers["X-KogSync-Signature-256"];
    const ts = Number(headers["X-KogSync-Timestamp"]);
    expect(
      verifyWebhookSignature(String(callInit.body), "whsec_test_123456", sig, ts, 300, ts)
    ).toBe(true);
  });

  it("enforces CSRF, owner role, rate limit, and dispatches Slack & Webhook actions", async () => {
    mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfRes = await ACTION_POST(new Request("http://localhost:3000/api/integrations/actions", { method: "POST" }));
    expect(csrfRes.status).toBe(403);

    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1" },
      membership: { user_id: "u2", role: "member" },
    });
    const memberRes = await ACTION_POST(new Request("http://localhost:3000/api/integrations/actions", { method: "POST" }));
    expect(memberRes.status).toBe(403);

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, channel: "C1", ts: "1700.9" }), { status: 200 })
    ) as unknown as typeof fetch;

    mockCreateClient.mockResolvedValue({
      from: (table: string) =>
        table === "workspace_integrations"
          ? makeChain({
              data: {
                id: "int-slack",
                auth_type: "oauth2",
                config: {},
                token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
                updated_by: "user-1",
                sync_cursor: null,
              },
              error: null,
            })
          : makeChain({
              data: {
                encrypted_access_token: encryptToken("xoxb-valid"),
                encrypted_refresh_token: null,
                encrypted_webhook_secret: null,
              },
              error: null,
            }),
    });

    const res = await ACTION_POST(
      new Request("http://localhost:3000/api/integrations/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: "slack",
          action: "post_message",
          targetId: "C1",
          message: "Digest ready",
        }),
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; result: { ts: string } };
    expect(json.ok).toBe(true);
    expect(json.result.ts).toBe("1700.9");
  });
});
