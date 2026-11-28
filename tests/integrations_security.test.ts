import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INTEGRATION_CATALOG, INTEGRATION_CATEGORIES } from "@/lib/integrations/catalog";
import {
  OAUTH_PROVIDER_REGISTRY,
  generateOAuthState,
  generatePkcePair,
  hashOAuthState,
  isTokenExpiredOrExpiring,
  isValidShopifyDomain,
  refreshOAuthTokenWithLock,
  revokeProviderToken,
} from "@/lib/integrations/oauth";
import { verifyIntegrationConnection } from "@/lib/integrations/verify";
import {
  executePinnedRequest,
  isPrivateOrReservedIp,
  readBoundedResponseText,
  resolveAndPinOutboundUrl,
  safeOutboundFetch,
  signWebhookPayload,
  validateOutboundUrl,
  verifyWebhookSignature,
} from "@/lib/security";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("Integrations Catalog, Ecosystem OAuth & Security", () => {
  it("registers all 39 integrations with unique IDs and existing SVG logos", () => {
    expect(INTEGRATION_CATALOG).toHaveLength(39);
    expect(INTEGRATION_CATEGORIES).toHaveLength(11);

    const ids = new Set<string>();
    for (const item of INTEGRATION_CATALOG) {
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      expect(item.logoSrc.startsWith("/Logos/")).toBe(true);
      expect(item.logoSrc.endsWith(".svg")).toBe(true);

      const diskPath = path.join(process.cwd(), "public", item.logoSrc.replace(/^\//, ""));
      expect(fs.existsSync(diskPath)).toBe(true);
    }
  });

  it("shares Microsoft 365 OAuth app credentials with distinct per-integration scopes", () => {
    const m365 = INTEGRATION_CATALOG.filter((i) => i.ecosystem === "microsoft365");
    expect(m365.map((i) => i.id)).toEqual([
      "outlook",
      "outlook-calendar",
      "microsoft-teams",
      "onedrive",
      "sharepoint",
    ]);

    const scopeSignatures = new Set<string>();
    for (const item of m365) {
      const spec = OAUTH_PROVIDER_REGISTRY[item.id];
      expect(spec.clientIdEnv).toBe("MICROSOFT_CLIENT_ID");
      expect(spec.clientSecretEnv).toBe("MICROSOFT_CLIENT_SECRET");
      expect(spec.usePkce).toBe(true);
      const sig = (item.scopes ?? []).join(",");
      expect(scopeSignatures.has(sig)).toBe(false);
      scopeSignatures.add(sig);
    }
  });

  it("shares Google Workspace OAuth app credentials with incremental consent and distinct scopes", () => {
    const google = INTEGRATION_CATALOG.filter((i) => i.ecosystem === "google_workspace");
    expect(google.map((i) => i.id)).toEqual([
      "gmail",
      "google-calendar",
      "google-meet",
      "google-drive",
      "google-docs",
      "google-sheets",
    ]);

    const scopeSignatures = new Set<string>();
    for (const item of google) {
      const spec = OAUTH_PROVIDER_REGISTRY[item.id];
      expect(spec.clientIdEnv).toBe("GOOGLE_CLIENT_ID");
      expect(spec.clientSecretEnv).toBe("GOOGLE_CLIENT_SECRET");
      expect(spec.usePkce).toBe(true);
      expect(spec.extraAuthParams?.include_granted_scopes).toBe("true");
      const sig = (item.scopes ?? []).join(",");
      expect(scopeSignatures.has(sig)).toBe(false);
      scopeSignatures.add(sig);
    }
  });

  it("generates valid PKCE pairs and SHA-256 OAuth state hashes", () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();
    expect(codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(codeChallenge).not.toBe(codeVerifier);

    const { rawState, stateHash } = generateOAuthState();
    expect(stateHash).toHaveLength(64);
    expect(hashOAuthState(rawState)).toBe(stateHash);
  });

  it("validates Shopify domains strictly", () => {
    expect(isValidShopifyDomain("acme-store.myshopify.com")).toBe(true);
    expect(isValidShopifyDomain("evil.com")).toBe(false);
    expect(isValidShopifyDomain("http://acme.myshopify.com")).toBe(false);
  });

  it("detects expired and expiring-soon OAuth tokens", () => {
    const now = 1_700_000_000_000;
    expect(isTokenExpiredOrExpiring(null, 120, now)).toBe(false);
    expect(isTokenExpiredOrExpiring(new Date(now - 1000).toISOString(), 120, now)).toBe(true);
    expect(isTokenExpiredOrExpiring(new Date(now + 60_000).toISOString(), 120, now)).toBe(true);
    expect(isTokenExpiredOrExpiring(new Date(now + 600_000).toISOString(), 120, now)).toBe(false);
  });

  it("coalesces concurrent refresh requests and supports refresh-token rotation", async () => {
    vi.stubEnv("XERO_CLIENT_ID", "xero-id");
    vi.stubEnv("XERO_CLIENT_SECRET", "xero-secret");

    let fetchCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetchCount += 1;
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
          JSON.stringify({
            access_token: "new_access_tok",
            refresh_token: "rotated_refresh_tok",
            expires_in: 1800,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      })
    );

    const [a, b] = await Promise.all([
      refreshOAuthTokenWithLock({
        workspaceId: "ws-1",
        providerId: "xero",
        refreshToken: "old_refresh_tok",
      }),
      refreshOAuthTokenWithLock({
        workspaceId: "ws-1",
        providerId: "xero",
        refreshToken: "old_refresh_tok",
      }),
    ]);

    expect(fetchCount).toBe(1);
    expect(a.ok).toBe(true);
    expect(a.accessToken).toBe("new_access_tok");
    expect(a.refreshToken).toBe("rotated_refresh_tok");
    expect(b).toEqual(a);
  });

  it("marks revoked refresh tokens as reconnectRequired and preserves tokens on 503 outage", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "g-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "g-secret");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        })
      )
    );

    const revoked = await refreshOAuthTokenWithLock({
      workspaceId: "ws-revoked",
      providerId: "gmail",
      refreshToken: "revoked_tok",
    });
    expect(revoked.ok).toBe(false);
    expect(revoked.reconnectRequired).toBe(true);
    expect(revoked.error).not.toContain("revoked_tok");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Service Unavailable", { status: 503 }))
    );

    const outage = await refreshOAuthTokenWithLock({
      workspaceId: "ws-outage",
      providerId: "gmail",
      refreshToken: "valid_tok",
    });
    expect(outage.ok).toBe(false);
    expect(outage.reconnectRequired).toBe(false);
  });

  it("performs real upstream verification for QuickBooks, Xero, M365, and Google Docs without false positives", async () => {
    // QuickBooks without realmId must NOT return ok: true
    const qbMissing = await verifyIntegrationConnection("quickbooks", "tok", {});
    expect(qbMissing.ok).toBe(false);
    expect(qbMissing.reconnectRequired).toBe(true);

    // QuickBooks with realmId calls companyinfo
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ CompanyInfo: { CompanyName: "Acme Corp" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );
    const qbOk = await verifyIntegrationConnection("quickbooks", "tok", { realmId: "12345" });
    expect(qbOk.ok).toBe(true);
    expect(qbOk.displayLabel).toBe("Acme Corp");

    // Xero with empty tenants must NOT return ok: true
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );
    const xeroEmpty = await verifyIntegrationConnection("xero", "tok", {});
    expect(xeroEmpty.ok).toBe(false);
    expect(xeroEmpty.permissionDenied).toBe(true);

    // Microsoft 365 403 on resource endpoint returns permissionDenied
    let m365Step = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        m365Step += 1;
        if (m365Step === 1) {
          return new Response(JSON.stringify({ id: "u1", mail: "a@contoso.com" }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ error: { code: "ErrorAccessDenied" } }), {
          status: 403,
        });
      })
    );
    const m365Denied = await verifyIntegrationConnection("outlook", "tok");
    expect(m365Denied.ok).toBe(false);
    expect(m365Denied.permissionDenied).toBe(true);

    // Google Docs missing required scope fails verification
    let gStep = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        gStep += 1;
        if (gStep === 1) {
          return new Response(JSON.stringify({ id: "g1", email: "a@gmail.com" }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({ scope: "https://www.googleapis.com/auth/userinfo.email" }),
          { status: 200 }
        );
      })
    );
    const docsMissingScope = await verifyIntegrationConnection("google-docs", "tok");
    expect(docsMissingScope.ok).toBe(false);
    expect(docsMissingScope.permissionDenied).toBe(true);
  });

  it("blocks SSRF private/reserved IPv4/IPv6 ranges, redirects to internal IPs, and oversized bodies", async () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.5",
      "192.0.2.1",
      "192.168.1.10",
      "198.18.0.1",
      "169.254.169.254",
      "::1",
      "0:0:0:0:0:0:0:1",
      "::7f00:1",
      "fe80::1%eth0",
      "2001:db8::1",
      "64:ff9b::1",
      "2002:7f00:0001::",
      "::ffff:127.0.0.1",
      "0:0:0:0:0:ffff:127.0.0.1",
      "::ffff:169.254.169.254",
    ]) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }
    expect(isPrivateOrReservedIp("8.8.8.8")).toBe(false);

    await expect(
      validateOutboundUrl("http://example.com/hook", { skipDnsLookup: true })
    ).rejects.toThrow();
    await expect(
      validateOutboundUrl("https://localhost/hook", { skipDnsLookup: true })
    ).rejects.toThrow();
    await expect(
      validateOutboundUrl("https://169.254.169.254/latest/meta-data", {
        skipDnsLookup: true,
      })
    ).rejects.toThrow();
    await expect(
      validateOutboundUrl("https://user:pass@example.com/hook", {
        skipDnsLookup: true,
      })
    ).rejects.toThrow();

    // Redirect SSRF: 302 -> http://169.254.169.254
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data" },
        })
      )
    );
    await expect(
      safeOutboundFetch(
        "https://hooks.zapier.com/hooks/catch/123/abc",
        { method: "POST" },
        { skipDnsLookup: true, allowRedirects: false }
      )
    ).rejects.toThrow("Outbound redirects are not permitted");

    await expect(
      safeOutboundFetch(
        "https://hooks.zapier.com/hooks/catch/123/abc",
        { method: "POST" },
        { skipDnsLookup: true, allowRedirects: true }
      )
    ).rejects.toThrow();

    // Bounded response size enforcement
    const largeRes = new Response("x".repeat(2048), {
      status: 200,
      headers: { "content-length": "2048" },
    });
    await expect(readBoundedResponseText(largeRes, 1024)).rejects.toThrow(
      "maximum allowed size"
    );
  });

  it("attempts upstream revocation on disconnect and handles provider failures safely", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "g-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "g-secret");

    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200 })));
    const okRevoke = await revokeProviderToken("gmail", "acc", "ref");
    expect(okRevoke).toEqual({ attempted: true, revoked: true });

    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 500 })));
    const failRevoke = await revokeProviderToken("gmail", "acc", "ref");
    expect(failRevoke).toEqual({ attempted: true, revoked: false });
  });

  it("signs and verifies HMAC-SHA256 webhook payloads with replay protection", () => {
    const payload = JSON.stringify({ event: "kogsync.webhook.test" });
    const secret = "whsec_test_secret_value";
    const now = 1_700_000_000;
    const sig = signWebhookPayload(payload, secret, now);

    expect(verifyWebhookSignature(payload, secret, sig, now, 300, now + 60)).toBe(true);
    expect(verifyWebhookSignature(`${payload} `, secret, sig, now, 300, now + 60)).toBe(false);
    expect(verifyWebhookSignature(payload, "wrong", sig, now, 300, now + 60)).toBe(false);
    expect(verifyWebhookSignature(payload, secret, sig, now, 300, now + 600)).toBe(false);
  });

  it("handles distributed refresh lock contention and 429 rate limits safely", async () => {
    vi.stubEnv("XERO_CLIENT_ID", "xero-id");
    vi.stubEnv("XERO_CLIENT_SECRET", "xero-secret");

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const outcome = await refreshOAuthTokenWithLock({
      workspaceId: "ws-dist-1",
      providerId: "xero",
      refreshToken: "old_tok",
      distributedLock: {
        acquire: async () => false,
        release: async () => {},
        readLatestToken: async () => ({
          accessToken: "fresh_from_peer_instance",
          refreshToken: "rotated_from_peer",
          tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
        }),
      },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(outcome.ok).toBe(true);
    expect(outcome.accessToken).toBe("fresh_from_peer_instance");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Rate Limited", { status: 429 }))
    );
    const rateLimited = await refreshOAuthTokenWithLock({
      workspaceId: "ws-dist-429",
      providerId: "xero",
      refreshToken: "valid_tok",
    });
    expect(rateLimited.ok).toBe(false);
    expect(rateLimited.reconnectRequired).toBe(false);
  });

  it("pins public IPs in resolveAndPinOutboundUrl and checks additional providers", async () => {
    const pinned = await resolveAndPinOutboundUrl("https://1.1.1.1/hook");
    expect(pinned.pinnedIp).toBe("1.1.1.1");
    expect(pinned.family).toBe(4);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 429 }))
    );
    const stripe429 = await verifyIntegrationConnection("stripe", "rk_test_123");
    expect(stripe429.ok).toBe(false);
    expect(stripe429.rateLimited).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "token_revoked" }), { status: 200 }))
    );
    const slackRevoked = await verifyIntegrationConnection("slack", "xoxb-123");
    expect(slackRevoked.ok).toBe(false);
    expect(slackRevoked.reconnectRequired).toBe(true);
  });

  it("releases distributed lock even when onRefreshed persistence fails", async () => {
    vi.stubEnv("XERO_CLIENT_ID", "xero-id");
    vi.stubEnv("XERO_CLIENT_SECRET", "xero-secret");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ access_token: "new_tok", expires_in: 1800 }), {
          status: 200,
        })
      )
    );

    const releaseSpy = vi.fn(async () => {});
    await expect(
      refreshOAuthTokenWithLock({
        workspaceId: "ws-persist-fail",
        providerId: "xero",
        refreshToken: "old_tok",
        distributedLock: {
          acquire: async () => true,
          release: releaseSpy,
        },
        onRefreshed: async () => {
          throw new Error("DB write failed");
        },
      })
    ).rejects.toThrow("DB write failed");

    expect(releaseSpy).toHaveBeenCalledTimes(1);
  });

  it("executes executePinnedRequest over real HTTP with host header, timeout, and size cap", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/slow") {
        setTimeout(() => {
          res.writeHead(200);
          res.end("late");
        }, 300);
        return;
      }
      if (req.url === "/huge") {
        res.writeHead(200);
        res.end("a".repeat(600 * 1024));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ host: req.headers.host }));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };

    try {
      const okRes = await executePinnedRequest(
        { url: new URL(`http://example.test:${addr.port}/ok`), pinnedIp: "127.0.0.1", family: 4 },
        { method: "GET" },
        2000
      );
      expect(okRes.status).toBe(200);
      const body = (await okRes.json()) as { host: string };
      expect(body.host).toBe(`example.test:${addr.port}`);

      await expect(
        executePinnedRequest(
          { url: new URL(`http://example.test:${addr.port}/slow`), pinnedIp: "127.0.0.1", family: 4 },
          { method: "GET" },
          50
        )
      ).rejects.toThrow("timed out");

      await expect(
        executePinnedRequest(
          { url: new URL(`http://example.test:${addr.port}/huge`), pinnedIp: "127.0.0.1", family: 4 },
          { method: "GET" },
          2000
        )
      ).rejects.toThrow("maximum allowed size");

      const preAborted = new AbortController();
      preAborted.abort();
      await expect(
        executePinnedRequest(
          { url: new URL(`http://example.test:${addr.port}/ok`), pinnedIp: "127.0.0.1", family: 4 },
          { method: "GET", signal: preAborted.signal },
          2000
        )
      ).rejects.toThrow("aborted");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("rejects oversized upstream responses in verifyIntegrationConnection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("x".repeat(2048), {
          status: 200,
          headers: { "content-length": String(1024 * 1024) },
        })
      )
    );
    const oversized = await verifyIntegrationConnection("openai", "sk-test-123");
    expect(oversized.ok).toBe(false);
    expect(oversized.error).toContain("maximum allowed size");
  });
});
