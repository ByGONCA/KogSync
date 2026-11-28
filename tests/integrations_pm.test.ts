import { afterEach, describe, expect, it, vi } from "vitest";
import {
  syncAsana,
  syncClickUp,
  syncTrello,
} from "@/lib/integrations/providers/project_management";

describe("Batch 3: Project Management Integrations (Asana, ClickUp, Trello)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("syncs Asana workspaces and tasks", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ gid: "ws-1", name: "Product" }] }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                gid: "task-1",
                name: "Ship v1",
                notes: "Final QA",
                completed: false,
                due_on: "2026-12-01",
                permalink_url: "https://app.asana.com/0/1/task-1",
              },
            ],
          }),
          { status: 200 }
        )
      ) as unknown as typeof fetch;

    const res = await syncAsana({ accessToken: "asana-tok", cursor: null, config: {} });
    expect(res.items[0].resourceType).toBe("task");
    expect(res.items[0].title).toBe("Ship v1");
  });

  it("syncs ClickUp teams and tasks using Raw Authorization header", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ teams: [{ id: "t-1", name: "Eng" }] }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            tasks: [
              {
                id: "cu-1",
                name: "Audit RLS",
                status: { status: "in progress" },
                url: "https://app.clickup.com/t/cu-1",
                date_updated: "1764240000000",
              },
            ],
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await syncClickUp({ accessToken: "pk_123", cursor: null, config: {} });
    expect(res.items[0].externalId).toBe("cu-1");
    const authHeader = (fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)?.Authorization;
    expect(authHeader).toBe("pk_123");
  });

  it("syncs Trello boards and cards and validates apiKey requirement", async () => {
    await expect(
      syncTrello({ accessToken: "ATTA123", cursor: null, config: {} })
    ).rejects.toMatchObject({ status: 400 });

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "b-1", name: "Roadmap" }]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ id: "c-1", name: "Launch", desc: "Ready", url: "https://trello.com/c/1" }]),
          { status: 200 }
        )
      ) as unknown as typeof fetch;

    const res = await syncTrello({
      accessToken: "ATTA123",
      cursor: null,
      config: { apiKey: "key123" },
    });
    expect(res.items[0].title).toBe("Launch");
  });
});
