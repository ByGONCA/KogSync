import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCalendarItemsForProvider } from "../live-providers";

describe("fetchCalendarItemsForProvider", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes Google Calendar timed and all-day events", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [
            {
              id: "gcal-1",
              status: "confirmed",
              summary: "Design Sync",
              description: "Review calendar layout",
              htmlLink: "https://calendar.google.com/event?eid=1",
              hangoutLink: "https://meet.google.com/abc-defg-hij",
              location: "Remote",
              start: { dateTime: "2026-11-28T14:00:00Z" },
              end: { dateTime: "2026-11-28T15:00:00Z" },
              organizer: { displayName: "Alice" },
            },
            {
              id: "gcal-2",
              status: "confirmed",
              summary: "Company Holiday",
              start: { date: "2026-11-29" },
              end: { date: "2026-11-30" },
            },
            {
              id: "gcal-3",
              status: "cancelled",
              summary: "Cancelled",
              start: { dateTime: "2026-11-28T10:00:00Z" },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const items = await fetchCalendarItemsForProvider({
      providerId: "google-calendar",
      accessToken: "test-token",
      config: {},
      windowStartIso: "2026-11-01T00:00:00.000Z",
      windowEndIso: "2026-12-01T00:00:00.000Z",
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: "google-calendar:gcal-1",
      source: "google-calendar",
      kind: "meeting",
      title: "Design Sync",
      allDay: false,
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      organizer: "Alice",
    });
    expect(items[1]).toMatchObject({
      id: "google-calendar:gcal-2",
      kind: "event",
      title: "Company Holiday",
      allDay: true,
    });
  });

  it("filters Linear issues by requested date window", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              name: "Goncalo",
              assignedIssues: {
                nodes: [
                  {
                    id: "lin-1",
                    identifier: "KOG-42",
                    title: "Ship Unified Calendar",
                    url: "https://linear.app/kogsync/issue/KOG-42",
                    dueDate: "2026-11-28",
                    updatedAt: "2026-11-27T12:00:00Z",
                    state: { name: "In Progress", type: "started" },
                    team: { key: "KOG", name: "Core" },
                  },
                  {
                    id: "lin-old",
                    identifier: "KOG-1",
                    title: "Old Issue",
                    url: "https://linear.app/kogsync/issue/KOG-1",
                    dueDate: "2025-01-01",
                    updatedAt: "2025-01-01T12:00:00Z",
                    state: { name: "Done", type: "completed" },
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const items = await fetchCalendarItemsForProvider({
      providerId: "linear",
      accessToken: "lin_api_test",
      authType: "api_key",
      config: {},
      windowStartIso: "2026-11-01T00:00:00.000Z",
      windowEndIso: "2026-12-01T00:00:00.000Z",
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "linear:lin-1",
      source: "linear",
      kind: "issue",
      title: "[KOG-42] Ship Unified Calendar",
      allDay: true,
      completed: false,
    });
  });
});
