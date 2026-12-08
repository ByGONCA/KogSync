import { describe, expect, it } from "vitest";
import { resolveGroundingScopes } from "@/lib/ai/context";
import { CreateTaskSchema, UpdateTaskSchema } from "@/lib/tasks/validation";

describe("AI Privacy Invariant — resolveGroundingScopes", () => {
  it("default-denies all zones when useEverything is false and nothing is selected", () => {
    const scopes = resolveGroundingScopes(false, []);
    expect(scopes.includeNotes).toBe(false);
    expect(scopes.includeAnalytics).toBe(false);
    expect(scopes.includeIntegrations).toBe(false);
    expect(scopes.includeTasks).toBe(false);
    expect(scopes.includeWhiteboards).toBe(false);
    expect(scopes.includeCalendar).toBe(false);
    expect(scopes.includeEmails).toBe(false);
    expect(scopes.includeContracts).toBe(false);
  });

  it("enables only explicitly opted-in zones and item IDs", () => {
    const taskId = "11111111-1111-4111-8111-111111111111";
    const boardId = "22222222-2222-4222-8222-222222222222";
    const scopes = resolveGroundingScopes(false, [
      `task:${taskId}`,
      `whiteboard:${boardId}`,
      "zone:emails",
    ]);

    expect(scopes.includeTasks).toBe(true);
    expect(scopes.selectedTaskIds).toEqual([taskId]);
    expect(scopes.includeWhiteboards).toBe(true);
    expect(scopes.selectedWhiteboardIds).toEqual([boardId]);
    expect(scopes.includeEmails).toBe(true);
    expect(scopes.includeNotes).toBe(false);
    expect(scopes.includeCalendar).toBe(false);
    expect(scopes.includeContracts).toBe(false);
  });

  it("enables all zones when useEverything is true", () => {
    const scopes = resolveGroundingScopes(true, []);
    expect(scopes.includeNotes).toBe(true);
    expect(scopes.includeTasks).toBe(true);
    expect(scopes.includeWhiteboards).toBe(true);
    expect(scopes.includeCalendar).toBe(true);
    expect(scopes.includeEmails).toBe(true);
    expect(scopes.includeContracts).toBe(true);
  });
});

describe("Tasks validation schemas", () => {
  it("validates task creation with defaults and bounds", () => {
    const parsed = CreateTaskSchema.safeParse({
      title: "Review Q4 security checklist",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBe("todo");
      expect(parsed.data.priority).toBe("medium");
      expect(parsed.data.visibility).toBe("workspace");
      expect(parsed.data.aiIndexable).toBe(true);
    }
  });

  it("rejects empty update payloads", () => {
    const parsed = UpdateTaskSchema.safeParse({});
    expect(parsed.success).toBe(false);
  });
});
