import { afterEach, describe, expect, it, vi } from "vitest";
import {
  postDiscordMessage,
  postSlackMessage,
  syncDiscord,
  syncSlack,
  syncZoom,
} from "@/lib/integrations/providers/communication";
import { IntegrationApiError } from "@/lib/integrations/http";

describe("Batch 1: Communication Integrations (Slack, Discord, Zoom)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("syncs Slack channels and gracefully handles missing_scope on history, plus chat.postMessage", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            channels: [
              { id: "C1", name: "general", is_member: true, topic: { value: "Company updates" } },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: false, error: "missing_scope", needed: "channels:history" }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, channel: "C1", ts: "1700.1" }), { status: 200 })
      ) as unknown as typeof fetch;

    const res = await syncSlack({ accessToken: "xoxb-test", cursor: null, config: {} });
    expect(res.items).toHaveLength(1);
    expect(res.items[0].title).toBe("#general");
    expect(res.partialWarning).toContain("channels:history");

    const posted = await postSlackMessage({
      accessToken: "xoxb-test",
      channelId: "C1",
      text: "Daily digest",
    });
    expect(posted.ts).toBe("1700.1");
  });

  it("maps Slack invalid_auth (HTTP 200) to 401 reconnectRequired", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: false, error: "token_revoked" }), { status: 200 })
    ) as unknown as typeof fetch;

    await expect(
      syncSlack({ accessToken: "xoxb-revoked", cursor: null, config: {} })
    ).rejects.toMatchObject({ reconnectRequired: true, status: 401 });
  });

  it("distinguishes Discord OAuth Bearer vs Bot token and blocks OAuth outbound post", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "G1", name: "KogSync HQ", owner: true }]), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "G1", name: "KogSync HQ" }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "CH1", type: 0, name: "releases" }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: "M1",
              content: "<script>alert(1)</script>v2.0 shipped",
              timestamp: "2026-11-28T00:00:00Z",
              author: { username: "bot" },
            },
          ]),
          { status: 200 }
        )
      ) as unknown as typeof fetch;

    const oauthRes = await syncDiscord({
      accessToken: "oauth-tok",
      authType: "oauth2",
      cursor: null,
      config: {},
    });
    expect(oauthRes.items[0].externalId).toBe("guild:G1");
    expect(oauthRes.partialWarning).toContain("Bot Token");

    const botRes = await syncDiscord({
      accessToken: "MT-bot-tok",
      authType: "api_key",
      cursor: null,
      config: {},
    });
    expect(botRes.items[0].excerpt).toBe("v2.0 shipped");

    await expect(
      postDiscordMessage({
        accessToken: "oauth-tok",
        authType: "oauth2",
        channelId: "CH1",
        content: "hi",
      })
    ).rejects.toBeInstanceOf(IntegrationApiError);
  });

  it("syncs Zoom meetings and degrades gracefully when recordings scope is absent", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            meetings: [
              {
                uuid: "zm-1",
                id: 123,
                topic: "Architecture Sync",
                start_time: "2026-11-28T15:00:00Z",
                duration: 30,
                join_url: "https://zoom.us/j/123",
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 4700,
            message: "Invalid access token, does not contain scopes: [cloud_recording:read:list_user_recordings]",
          }),
          { status: 400 }
        )
      ) as unknown as typeof fetch;

    const res = await syncZoom({ accessToken: "zm-tok", cursor: null, config: {} });
    expect(res.items).toHaveLength(1);
    expect(res.items[0].resourceType).toBe("meeting");
    expect(res.partialWarning).toContain("cloud_recording:read:list_user_recordings");
  });
});
