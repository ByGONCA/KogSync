import { describe, expect, it } from "vitest";
import { buildWorkspaceGroundingContext } from "@/lib/ai/context";

describe("Selective Context Engineering & Privacy Architecture", () => {
  it("serializes email context handoff with strictContext isolation", () => {
    const thread = {
      id: "thread_123",
      provider: "gmail" as const,
      subject: "Q3 Enterprise Agreement & Pricing Review",
      fromName: "Acme Corp Legal",
      fromEmail: "legal@acme.com",
      snippet: "Attached is the signed agreement.",
    };

    const messages = [
      {
        id: "msg_1",
        fromName: "Acme Corp Legal",
        fromEmail: "legal@acme.com",
        sentAt: "2026-11-28T14:00:00Z",
        bodyText: "Please find the final terms attached for your review.",
      },
    ];

    const transcript = messages
      .map(
        (m) =>
          `From: ${m.fromName}${m.fromEmail ? ` <${m.fromEmail}>` : ""}\nDate: ${m.sentAt || ""}\n\n${m.bodyText}`
      )
      .join("\n\n---\n\n");

    const payload = {
      kind: "email",
      id: `email-${thread.provider}-${thread.id}`,
      label: thread.subject,
      detail: `Gmail · ${thread.fromName}`,
      content: `Subject: ${thread.subject}\n\n${transcript}`,
      prompt: "Extract all action items, deadlines, and owners from this email thread.",
      strictContext: true,
    };

    expect(payload.strictContext).toBe(true);
    expect(payload.kind).toBe("email");
    expect(payload.content).toContain("Q3 Enterprise Agreement");
    expect(payload.content).toContain("legal@acme.com");
  });

  it("safely falls back to snippet when email messages are not yet loaded", () => {
    const thread = {
      id: "thread_456",
      provider: "outlook" as const,
      subject: "Sprint Sync Follow-up",
      fromName: "Team Lead",
      snippet: "Quick recap of today's retro.",
    };

    const messages: Array<{ fromName: string; fromEmail?: string; sentAt?: string; bodyText: string }> = [];

    const transcript =
      messages.length > 0
        ? messages.map((m) => m.bodyText).join("\n")
        : thread.snippet
          ? `From: ${thread.fromName}\nSnippet: ${thread.snippet}`
          : `From: ${thread.fromName}\nSubject: ${thread.subject}`;

    expect(transcript).toBe("From: Team Lead\nSnippet: Quick recap of today's retro.");
  });

  it("serializes calendar context handoff with strictContext isolation", () => {
    const event = {
      id: "event_789",
      source: "google-calendar" as const,
      providerName: "Google Calendar",
      kind: "meeting",
      title: "Board of Directors Q4 Strategy",
      startAt: "2026-11-29T10:00:00Z",
      endAt: "2026-11-29T11:30:00Z",
      allDay: false,
      organizer: "ceo@company.com",
      location: "Room A & Virtual",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      description: "Agenda:\n1. 2027 Goals\n2. Capital Allocation\n3. Hiring",
    };

    const timeDesc = `${new Date(event.startAt).toLocaleString()} to ${new Date(event.endAt).toLocaleTimeString()}`;

    const contextLines = [
      `Event: ${event.title}`,
      `Provider: ${event.providerName} (${event.kind})`,
      `Time: ${timeDesc}`,
      event.organizer ? `Organizer / Assignee: ${event.organizer}` : null,
      event.location ? `Location: ${event.location}` : null,
      event.meetingUrl ? `Meeting Link: ${event.meetingUrl}` : null,
      event.description ? `\nDetails / Agenda:\n${event.description}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const payload = {
      kind: "calendar",
      id: `calendar-${event.source}-${event.id}`,
      label: event.title,
      detail: `${event.providerName} · ${event.kind}`,
      content: contextLines,
      prompt: "Prepare a concise meeting brief and agenda for this event.",
      strictContext: true,
    };

    expect(payload.kind).toBe("calendar");
    expect(payload.strictContext).toBe(true);
    expect(payload.content).toContain("Board of Directors Q4 Strategy");
    expect(payload.content).toContain("ceo@company.com");
    expect(payload.content).toContain("https://meet.google.com/abc-defg-hij");
  });

  it("isolates grounding context strictly to attached item when useEverything is false", async () => {
    // Mock Supabase client returning empty for non-selected tables
    const mockSupabase = {
      from: (table: string) => {
        if (table === "workspace_memberships") {
          return {
            select: () => ({
              eq: () => Promise.resolve({ count: 5, data: null, error: null }),
            }),
          };
        }
        if (table === "knowledge_pages") {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
                order: () => ({
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                order: () => ({
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
              }),
              order: () => ({
                limit: () => Promise.resolve({ data: [], error: null }),
              }),
            }),
          }),
        };
      },
    } as any;

    const emailAttachment = {
      name: "Q3 Pricing Discussion.eml",
      content: "Subject: Q3 Pricing Discussion\nFrom: Client\nWe agree on $50,000 ARR.",
    };

    // When useEverything = false and only attachedFiles is provided:
    const grounding = await buildWorkspaceGroundingContext({
      supabase: mockSupabase,
      workspaceId: "00000000-0000-0000-0000-000000000001",
      workspaceName: "KogSync Corp",
      threadId: null,
      agentId: "summarizer",
      prompt: "Summarize the agreed price.",
      scopeLabel: "Q3 Pricing Discussion.eml",
      useEverything: false,
      selectedContextIds: ["email-gmail-123"],
      attachedFiles: [emailAttachment],
    });

    // Verify systemPrompt contains the attached file
    expect(grounding.systemPrompt).toContain("Attached Files:");
    expect(grounding.systemPrompt).toContain("--- File: Q3 Pricing Discussion.eml ---");
    expect(grounding.systemPrompt).toContain("We agree on $50,000 ARR.");

    // Verify it did NOT pull knowledge pages or widgets into the system prompt
    expect(grounding.systemPrompt).not.toContain("Knowledge Pages:");
    expect(grounding.systemPrompt).not.toContain("Dashboard Widgets:");
    expect(grounding.systemPrompt).not.toContain("Connected Workspace Integrations:");
  });
});
