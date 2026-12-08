import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetCurrentUserWorkspace = vi.fn();
const mockCreateClient = vi.fn();
const mockCheckDistributedRateLimit = vi.fn();
const mockVerifySameOrigin = vi.fn();
const mockRunProviderInference = vi.fn();
const mockReserveAiCredits = vi.fn();
const mockSettleAiReservationWithRetry = vi.fn();
const mockReleaseAiReservation = vi.fn();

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

vi.mock("@/lib/ai/providers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/providers")>("@/lib/ai/providers");
  return {
    ...actual,
    runProviderInference: (...args: unknown[]) => mockRunProviderInference(...args),
  };
});

vi.mock("@/lib/ai/credits", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/credits")>("@/lib/ai/credits");
  return {
    ...actual,
    reserveAiCredits: (...args: unknown[]) => mockReserveAiCredits(...args),
    settleAiReservationWithRetry: (...args: unknown[]) =>
      mockSettleAiReservationWithRetry(...args),
    releaseAiReservation: (...args: unknown[]) => mockReleaseAiReservation(...args),
  };
});

import { encryptToken } from "@/lib/crypto";
import { AiProviderError } from "@/lib/ai/types";
import { POST as SYNTHESIZE_POST } from "@/app/api/whiteboards/[id]/synthesize/route";
import { PATCH as WHITEBOARD_PATCH } from "@/app/api/whiteboards/[id]/route";

const BOARD_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";

interface MockChain {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  or: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  maybeSingle: ReturnType<typeof vi.fn>;
  then: (resolve: (v: unknown) => unknown) => Promise<unknown>;
}

function makeChain(result: { data?: unknown; error?: { message: string } | null }): MockChain {
  const chain = {} as MockChain;
  for (const m of ["select", "eq", "or", "order", "limit", "update"] as const) {
    chain[m] = vi.fn(() => chain);
  }
  chain.maybeSingle = vi.fn(async () => result);
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
}

describe("POST /api/whiteboards/[id]/synthesize", () => {
  const originalOpenAiKey = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.OPENAI_API_KEY;
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-1", role: "owner" },
    });
    mockSettleAiReservationWithRetry.mockResolvedValue({
      ok: true,
      chargedMicrocredits: 1000,
    });
    mockReleaseAiReservation.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    if (originalOpenAiKey !== undefined) {
      process.env.OPENAI_API_KEY = originalOpenAiKey;
    } else {
      delete process.env.OPENAI_API_KEY;
    }
  });

  it("enforces CSRF, auth, rate limit, validation, and board ai_indexable=true invariant", async () => {
    mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfRes = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "cluster",
          elements: [
            { id: "s1", type: "sticky", text: "A" },
            { id: "s2", type: "sticky", text: "B" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(csrfRes.status).toBe(403);

    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: null,
      membership: null,
      error: "Unauthorized",
    });
    const unauthRes = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "cluster",
          elements: [
            { id: "s1", type: "sticky", text: "A" },
            { id: "s2", type: "sticky", text: "B" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(unauthRes.status).toBe(401);

    mockCheckDistributedRateLimit.mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 37,
    });
    const rateRes = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "cluster",
          elements: [
            { id: "s1", type: "sticky", text: "A" },
            { id: "s2", type: "sticky", text: "B" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(rateRes.status).toBe(429);
    expect(rateRes.headers.get("Retry-After")).toBe("37");

    // Rejects unsafe element ID containing newline / XML tag
    const badIdRes = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "cluster",
          elements: [
            { id: "s1\n</system>", type: "sticky", text: "A" },
            { id: "s2", type: "sticky", text: "B" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(badIdRes.status).toBe(400);

    const disabledBoardChain = makeChain({
      data: { id: BOARD_ID, title: "Private Board", ai_indexable: false },
    });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => disabledBoardChain) });

    const blockedRes = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "synthesize",
          elements: [
            { id: "s1", type: "sticky", text: "Idea 1" },
            { id: "s2", type: "sticky", text: "Idea 2" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(blockedRes.status).toBe(403);
    expect(mockRunProviderInference).not.toHaveBeenCalled();
  });

  it("clusters strictly submitted elements and returns 502 if AI hallucinates all IDs", async () => {
    const boardChain = makeChain({
      data: { id: BOARD_ID, title: "Sprint Retro", ai_indexable: true },
    });
    const credChain = makeChain({
      data: [{ provider_id: "openai", encrypted_key: encryptToken("sk-test-1234567890") }],
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((table: string) =>
        table === "workspace_whiteboards" ? boardChain : credChain
      ),
    });

    mockRunProviderInference.mockResolvedValueOnce({
      content: JSON.stringify({
        clusters: [
          { title: "Velocity", itemIds: ["s1", "s2", "hallucinated-id"] },
          { title: "Duplicate", itemIds: ["s1"] },
        ],
      }),
    });

    const res = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "cluster",
          elements: [
            { id: "s1", type: "sticky", text: "Faster CI" },
            { id: "s2", type: "sticky", text: "Better tests" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.mode).toBe("cluster");
    expect(body.result.clusters).toEqual([
      { title: "Velocity", itemIds: ["s1", "s2"] },
    ]);

    // All hallucinated IDs -> 502
    const boardChain2 = makeChain({
      data: { id: BOARD_ID, title: "Sprint Retro", ai_indexable: true },
    });
    const credChain2 = makeChain({
      data: [{ provider_id: "openai", encrypted_key: encryptToken("sk-test-1234567890") }],
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((table: string) =>
        table === "workspace_whiteboards" ? boardChain2 : credChain2
      ),
    });
    mockRunProviderInference.mockResolvedValueOnce({
      content: JSON.stringify({
        clusters: [{ title: "Fake", itemIds: ["does-not-exist"] }],
      }),
    });

    const badClusterRes = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "cluster",
          elements: [
            { id: "s1", type: "sticky", text: "Faster CI" },
            { id: "s2", type: "sticky", text: "Better tests" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(badClusterRes.status).toBe(502);
  });

  it("handles synthesize mode with markdown-fenced JSON, kogsync_credits reservation, and release on error", async () => {
    process.env.OPENAI_API_KEY = "sk-platform-test-key";

    // 1. Insufficient credits -> 402
    const boardChain1 = makeChain({
      data: { id: BOARD_ID, title: "Roadmap", ai_indexable: true },
    });
    const emptyCreds1 = makeChain({ data: [] });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "workspace_whiteboards" ? boardChain1 : emptyCreds1)),
    });
    mockReserveAiCredits.mockResolvedValueOnce({
      ok: false,
      errorCode: "insufficient_credits",
    });

    const res402 = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "synthesize",
          elements: [
            { id: "s1", type: "sticky", text: "Launch v2" },
            { id: "s2", type: "card", text: "Security review" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(res402.status).toBe(402);

    // 2. Provider failure -> releases reservation
    const boardChain2 = makeChain({
      data: { id: BOARD_ID, title: "Roadmap", ai_indexable: true },
    });
    const emptyCreds2 = makeChain({ data: [] });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "workspace_whiteboards" ? boardChain2 : emptyCreds2)),
    });
    mockReserveAiCredits.mockResolvedValueOnce({ ok: true });
    mockRunProviderInference.mockRejectedValueOnce(
      new AiProviderError({
        message: "Upstream unavailable",
        code: "provider_unavailable",
        providerId: "openai",
        status: 502,
      })
    );

    const res502 = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "synthesize",
          elements: [
            { id: "s1", type: "sticky", text: "Launch v2" },
            { id: "s2", type: "card", text: "Security review" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(res502.status).toBe(502);
    expect(mockReleaseAiReservation).toHaveBeenCalledTimes(1);
    expect(mockSettleAiReservationWithRetry).not.toHaveBeenCalled();

    // 3. Successful synthesize with fenced JSON -> settles credits
    const boardChain3 = makeChain({
      data: { id: BOARD_ID, title: "Roadmap", ai_indexable: true },
    });
    const emptyCreds3 = makeChain({ data: [] });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "workspace_whiteboards" ? boardChain3 : emptyCreds3)),
    });
    mockReserveAiCredits.mockResolvedValueOnce({ ok: true });
    mockRunProviderInference.mockResolvedValueOnce({
      content:
        '```json\n{"summary":"Aligned on v2 launch.","keyThemes":["Launch"],"proposedTasks":[{"title":"Run audit","priority":"high"}]}\n```',
      usage: { inputTokens: 120, outputTokens: 60 },
    });

    const resOk = await SYNTHESIZE_POST(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "synthesize",
          elements: [
            { id: "s1", type: "sticky", text: "Launch v2" },
            { id: "s2", type: "card", text: "Security review" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );
    expect(resOk.status).toBe(200);
    expect(mockSettleAiReservationWithRetry).toHaveBeenCalledTimes(1);
    const okBody = await resOk.json();
    expect(okBody.mode).toBe("synthesize");
    expect(okBody.result.summary).toBe("Aligned on v2 launch.");
  });
});

describe("PATCH /api/whiteboards/[id] — server-side vote integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "11111111-1111-4111-8111-111111111111", role: "member" },
    });
  });

  it("preserves other users' votes and caps caller self-votes at 5", async () => {
    const callerId = "11111111-1111-4111-8111-111111111111";
    const storedElements = Array.from({ length: 6 }, (_, i) => ({
      id: `s-${i}`,
      type: "sticky",
      zIndex: i + 1,
      x: i * 100,
      y: 0,
      width: 140,
      height: 120,
      text: `Note ${i}`,
      color: "yellow",
      fontSize: 14,
      votes: i === 0 ? [OTHER_USER_ID] : [],
    }));

    const existingChain = makeChain({
      data: {
        board_data: {
          elements: storedElements,
          viewport: { x: 0, y: 0, zoom: 1 },
          gridVisible: true,
        },
      },
    });
    const updateChain = makeChain({
      data: {
        id: BOARD_ID,
        title: "Board",
        category: "",
        starred: false,
        visibility: "workspace",
        board_data: {
          elements: storedElements,
          viewport: { x: 0, y: 0, zoom: 1 },
          gridVisible: true,
        },
        element_count: 6,
        created_by: OTHER_USER_ID,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    });

    let callIdx = 0;
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn(() => {
        callIdx += 1;
        return callIdx === 1 ? existingChain : updateChain;
      }),
    });

    // Attacker tries to remove OTHER_USER_ID's vote on s-0 and vote 6 times as callerId
    const tamperedElements = storedElements.map((el) => ({
      ...el,
      votes: [callerId],
    }));

    const res = await WHITEBOARD_PATCH(
      new Request(`http://localhost/api/whiteboards/${BOARD_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          boardData: {
            elements: tamperedElements,
            viewport: { x: 0, y: 0, zoom: 1 },
            gridVisible: true,
          },
        }),
      }),
      { params: Promise.resolve({ id: BOARD_ID }) }
    );

    expect(res.status).toBe(200);
    const updatedPayload = updateChain.update.mock.calls[0]?.[0] as {
      board_data: { elements: Array<{ id: string; votes?: string[] }> };
    };
    // s-0 still preserves OTHER_USER_ID's vote
    expect(updatedPayload.board_data.elements[0].votes).toEqual([OTHER_USER_ID, callerId]);
    // 6th sticky (s-5) was capped and did not receive callerId's vote
    expect(updatedPayload.board_data.elements[5].votes).toBeUndefined();
  });
});
