import { beforeEach, describe, expect, it, vi } from "vitest";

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
  };
});

import { GET as TASKS_GET, POST as TASKS_POST } from "@/app/api/tasks/route";
import { DELETE as TASK_DELETE, PATCH as TASK_PATCH } from "@/app/api/tasks/[id]/route";

interface MockChain {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  or: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  single: ReturnType<typeof vi.fn>;
  maybeSingle: ReturnType<typeof vi.fn>;
  then: (resolve: (v: unknown) => unknown) => Promise<unknown>;
}

function makeChain(result: { data?: unknown; error?: { message: string } | null }): MockChain {
  const chain = {} as MockChain;
  for (const m of ["select", "eq", "or", "order", "limit", "insert", "update", "delete"] as const) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn(async () => result);
  chain.maybeSingle = vi.fn(async () => result);
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
}

const VALID_TASK_ID = "11111111-1111-4111-8111-111111111111";
const VALID_ASSIGNEE_ID = "22222222-2222-4222-8222-222222222222";

describe("Tasks API Routes (/api/tasks & /api/tasks/[id])", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme Workspace", slug: "acme" },
      membership: { user_id: "user-1", role: "owner" },
    });
  });

  it("enforces auth, CSRF, and rate limits on GET/POST/PATCH/DELETE", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: null,
      membership: null,
      error: "Unauthorized",
    });
    const unauthRes = await TASKS_GET(new Request("http://localhost/api/tasks"));
    expect(unauthRes.status).toBe(401);

    mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfPost = await TASKS_POST(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Test" }),
      })
    );
    expect(csrfPost.status).toBe(403);

    mockCheckDistributedRateLimit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 42 });
    const ratePatch = await TASK_PATCH(
      new Request(`http://localhost/api/tasks/${VALID_TASK_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Updated" }),
      }),
      { params: Promise.resolve({ id: VALID_TASK_ID }) }
    );
    expect(ratePatch.status).toBe(429);
    expect(ratePatch.headers.get("Retry-After")).toBe("42");

    mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfDel = await TASK_DELETE(
      new Request(`http://localhost/api/tasks/${VALID_TASK_ID}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: VALID_TASK_ID }) }
    );
    expect(csrfDel.status).toBe(403);
  });

  it("scopes GET /api/tasks for members, clamps limit, and strips PostgREST metacharacters from q", async () => {
    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-2", role: "member" },
    });

    const chain = makeChain({ data: [] });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => chain) });

    const res = await TASKS_GET(
      new Request("http://localhost/api/tasks?status=in_progress&priority=high&limit=999&q=foo,source_id.eq.bar()")
    );
    expect(res.status).toBe(200);
    expect(chain.limit).toHaveBeenCalledWith(200);
    expect(chain.eq).toHaveBeenCalledWith("status", "in_progress");
    expect(chain.eq).toHaveBeenCalledWith("priority", "high");
    expect(chain.or).toHaveBeenCalledWith(
      "visibility.eq.workspace,created_by.eq.user-2,assignee_id.eq.user-2"
    );
    expect(chain.or).toHaveBeenCalledWith(
      "title.ilike.%foo source\\_id eq bar%,description.ilike.%foo source\\_id eq bar%"
    );
  });

  it("rejects non-member assigneeId on POST /api/tasks and creates valid tasks with completed_at when done", async () => {
    const memberMissingChain = makeChain({ data: null });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn(() => memberMissingChain),
    });

    const badAssigneeRes = await TASKS_POST(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Cross-workspace probe",
          assigneeId: VALID_ASSIGNEE_ID,
        }),
      })
    );
    expect(badAssigneeRes.status).toBe(400);

    const memberFoundChain = makeChain({ data: { user_id: VALID_ASSIGNEE_ID } });
    const insertChain = makeChain({
      data: { id: VALID_TASK_ID, title: "Ship Stage 1", status: "done" },
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((table: string) =>
        table === "workspace_memberships" ? memberFoundChain : insertChain
      ),
    });

    const okRes = await TASKS_POST(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Ship Stage 1",
          status: "done",
          assigneeId: VALID_ASSIGNEE_ID,
          sourceId: "   ",
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const insertedPayload = insertChain.insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(insertedPayload.source_id).toBeNull();
    expect(typeof insertedPayload.completed_at).toBe("string");
  });

  it("blocks non-owner assignees from mutating visibility/aiIndexable/assigneeId and preserves completed_at", async () => {
    // 1. Non-owner assignee attempting to flip visibility -> 403
    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-2", role: "member" },
    });
    const existingForAssignee = makeChain({
      data: {
        id: VALID_TASK_ID,
        created_by: "user-1",
        assignee_id: "user-2",
        status: "todo",
        completed_at: null,
      },
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn(() => existingForAssignee),
    });

    const forbiddenPatch = await TASK_PATCH(
      new Request(`http://localhost/api/tasks/${VALID_TASK_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility: "workspace" }),
      }),
      { params: Promise.resolve({ id: VALID_TASK_ID }) }
    );
    expect(forbiddenPatch.status).toBe(403);

    // 2. Patching an already-done task with status="done" preserves original completed_at
    const originalCompletedAt = "2026-11-01T10:00:00.000Z";
    const existingDoneChain = makeChain({
      data: {
        id: VALID_TASK_ID,
        created_by: "user-1",
        assignee_id: null,
        status: "done",
        completed_at: originalCompletedAt,
      },
    });
    const updateDoneChain = makeChain({
      data: {
        id: VALID_TASK_ID,
        status: "done",
        completed_at: originalCompletedAt,
      },
    });
    let callIdx = 0;
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn(() => {
        callIdx += 1;
        return callIdx === 1 ? existingDoneChain : updateDoneChain;
      }),
    });

    const preserveRes = await TASK_PATCH(
      new Request(`http://localhost/api/tasks/${VALID_TASK_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Edited title", status: "done" }),
      }),
      { params: Promise.resolve({ id: VALID_TASK_ID }) }
    );
    expect(preserveRes.status).toBe(200);
    const patchArg = updateDoneChain.update.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(patchArg.completed_at).toBe(originalCompletedAt);
  });

  it("restricts DELETE /api/tasks/[id] for non-owners to created_by and returns 400 on invalid UUID", async () => {
    const badIdRes = await TASK_DELETE(
      new Request("http://localhost/api/tasks/not-a-uuid", { method: "DELETE" }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    );
    expect(badIdRes.status).toBe(400);

    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-2", role: "member" },
    });
    const deleteChain = makeChain({ data: { id: VALID_TASK_ID } });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => deleteChain) });

    const okDel = await TASK_DELETE(
      new Request(`http://localhost/api/tasks/${VALID_TASK_ID}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: VALID_TASK_ID }) }
    );
    expect(okDel.status).toBe(200);
    expect(deleteChain.eq).toHaveBeenCalledWith("created_by", "user-2");
  });
});
