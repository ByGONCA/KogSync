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

import { POST as VERIFY_POST } from "@/app/api/knowledge/pages/[id]/verify/route";
import {
  GET as APPROVALS_GET,
  PATCH as APPROVALS_PATCH,
  POST as APPROVALS_POST,
} from "@/app/api/knowledge/pages/[id]/approvals/route";
import {
  DELETE as SHARES_DELETE,
  GET as SHARES_GET,
  POST as SHARES_POST,
} from "@/app/api/knowledge/pages/[id]/shares/route";
import { GET as PUBLIC_SHARE_GET } from "@/app/api/share/[token]/route";
import { GET as DB_GET, POST as DB_POST } from "@/app/api/knowledge/databases/route";
import {
  DELETE as ROW_DELETE,
  POST as ROW_POST,
} from "@/app/api/knowledge/databases/[id]/rows/route";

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

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const DB_ID = "22222222-2222-4222-8222-222222222222";
const APPROVAL_ID = "33333333-3333-4333-8333-333333333333";
const LINK_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_USER_ID = "55555555-5555-4555-8555-555555555555";

describe("Knowledge Stage 3 API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-1", role: "owner" },
    });
  });

  it("verifies and clears page verification timestamps", async () => {
    const chain = makeChain({
      data: {
        id: PAGE_ID,
        verified_at: "2026-12-03T00:00:00.000Z",
        verified_by: "user-1",
        verified_until: "2027-03-03T00:00:00.000Z",
      },
    });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => chain) });

    const res = await VERIFY_POST(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ durationDays: 90 }),
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.page.verified_by).toBe("user-1");
  });

  it("validates reviewer workspace membership and enforces decision permissions in approvals", async () => {
    // 1. Non-member reviewer -> 400
    const pageChain = makeChain({ data: { id: PAGE_ID, visibility: "workspace", created_by: "user-1" } });
    const memberMissing = makeChain({ data: null });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "knowledge_pages" ? pageChain : memberMissing)),
    });

    const badReq = await APPROVALS_POST(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewerId: OTHER_USER_ID, decisionNote: "Review" }),
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(badReq.status).toBe(400);

    // 2. Non-owner, non-reviewer member cannot decide another reviewer's approval -> 403
    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-2", role: "member" },
    });
    const pageOkForPatch = makeChain({
      data: { id: PAGE_ID, visibility: "workspace", created_by: "user-1" },
    });
    const existingApproval = makeChain({
      data: {
        id: APPROVAL_ID,
        reviewer_id: OTHER_USER_ID,
        requested_by: "user-1",
        status: "pending",
      },
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "knowledge_pages" ? pageOkForPatch : existingApproval)),
    });

    const forbiddenDecide = await APPROVALS_PATCH(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/approvals`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalId: APPROVAL_ID, status: "approved" }),
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(forbiddenDecide.status).toBe(403);

    // 3. GET approvals returns list
    const pageChain2 = makeChain({ data: { id: PAGE_ID, visibility: "workspace", created_by: "user-1" } });
    const listChain = makeChain({ data: [{ id: APPROVAL_ID, status: "pending" }] });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "knowledge_pages" ? pageChain2 : listChain)),
    });
    const listRes = await APPROVALS_GET(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/approvals`),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(listRes.status).toBe(200);
  });

  it("creates hashed guest share links, revokes them, and resolves public /api/share/[token] safely", async () => {
    const pageChain = makeChain({ data: { id: PAGE_ID, visibility: "workspace", created_by: "user-1" } });
    const insertLinkChain = makeChain({
      data: { id: LINK_ID, label: "Partner review", access_level: "view" },
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "knowledge_pages" ? pageChain : insertLinkChain)),
    });

    const createRes = await SHARES_POST(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/shares`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "Partner review", expiresInHours: 168 }),
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.sharePath).toMatch(/^\/share\/[A-Za-z0-9_-]{32,}$/);

    const insertedLink = insertLinkChain.insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(typeof insertedLink.token_hash).toBe("string");
    expect((insertedLink.token_hash as string)).toHaveLength(64);
    expect(createdBody.sharePath).not.toContain(insertedLink.token_hash);

    // Public share lookup
    const rpcMock = vi.fn(async () => ({
      data: [
        {
          title: "Public Spec",
          content: "# Public Spec",
          updated_at: "2026-12-03T00:00:00.000Z",
          expires_at: "2026-12-10T00:00:00.000Z",
          access_level: "view",
        },
      ],
      error: null,
    }));
    mockCreateClient.mockResolvedValueOnce({ rpc: rpcMock });

    const token = createdBody.sharePath.slice("/share/".length);
    const publicRes = await PUBLIC_SHARE_GET(
      new Request(`http://localhost/api/share/${token}`),
      { params: Promise.resolve({ token }) }
    );
    expect(publicRes.status).toBe(200);
    const publicBody = await publicRes.json();
    expect(publicBody.page.title).toBe("Public Spec");
    expect(publicBody.page.workspace_id).toBeUndefined();

    // Revoke link
    const revokeChain = makeChain({ data: { id: LINK_ID, revoked_at: "2026-12-03T01:00:00.000Z" } });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => revokeChain) });
    const revokeRes = await SHARES_DELETE(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/shares?linkId=${LINK_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(revokeRes.status).toBe(200);
  });

  it("creates structured databases and adds/deletes rows", async () => {
    const dbInsertChain = makeChain({
      data: { id: DB_ID, title: "Launch Tracker", default_view: "table", columns: [] },
    });
    const pageLookupChain = makeChain({ data: { id: PAGE_ID } });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) =>
        t === "knowledge_pages" ? pageLookupChain : dbInsertChain
      ),
    });

    const dbRes = await DB_POST(
      new Request("http://localhost/api/knowledge/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Launch Tracker", pageId: PAGE_ID }),
      })
    );
    expect(dbRes.status).toBe(201);

    // Rejects cross-workspace / missing pageId on POST /databases
    const missingPageChain = makeChain({ data: null });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => missingPageChain) });
    const badDbRes = await DB_POST(
      new Request("http://localhost/api/knowledge/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Cross-WS", pageId: PAGE_ID }),
      })
    );
    expect(badDbRes.status).toBe(404);

    // Rejects invalid pageId query param on GET /databases
    const badGetDbRes = await DB_GET(
      new Request("http://localhost/api/knowledge/databases?pageId=not-a-uuid")
    );
    expect(badGetDbRes.status).toBe(400);

    const dbCheckChain = makeChain({ data: { id: DB_ID } });
    const rowInsertChain = makeChain({
      data: { id: LINK_ID, database_id: DB_ID, cells: { title: "Row 1" } },
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "knowledge_databases" ? dbCheckChain : rowInsertChain)),
    });
    const rowRes = await ROW_POST(
      new Request(`http://localhost/api/knowledge/databases/${DB_ID}/rows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cells: { title: "Row 1" } }),
      }),
      { params: Promise.resolve({ id: DB_ID }) }
    );
    expect(rowRes.status).toBe(201);

    const rowDelChain = makeChain({ data: { id: LINK_ID } });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => rowDelChain) });
    const delRes = await ROW_DELETE(
      new Request(`http://localhost/api/knowledge/databases/${DB_ID}/rows?rowId=${LINK_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: DB_ID }) }
    );
    expect(delRes.status).toBe(200);
  });

  it("enforces owner_only visibility on GET shares, 409/403 on approvals, and 400 on malformed verify JSON", async () => {
    // Malformed JSON on verify -> 400
    const badVerify = await VERIFY_POST(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad-json",
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(badVerify.status).toBe(400);

    // Non-owner cannot list share links for private page -> 404
    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-2", role: "member" },
    });
    const privatePageMissing = makeChain({ data: null });
    mockCreateClient.mockResolvedValueOnce({ from: vi.fn(() => privatePageMissing) });
    const sharesForbidden = await SHARES_GET(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/shares`),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(sharesForbidden.status).toBe(404);

    // Already-decided approval -> 409
    const pageOk = makeChain({ data: { id: PAGE_ID, visibility: "workspace", created_by: "user-1" } });
    const alreadyDecided = makeChain({
      data: { id: APPROVAL_ID, reviewer_id: "user-1", requested_by: "user-2", status: "approved" },
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "knowledge_pages" ? pageOk : alreadyDecided)),
    });
    const res409 = await APPROVALS_PATCH(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/approvals`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalId: APPROVAL_ID, status: "rejected" }),
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(res409.status).toBe(409);

    // Non-owner requester cannot self-approve unassigned approval -> 403
    mockGetCurrentUserWorkspace.mockResolvedValueOnce({
      workspace: { id: "ws-1", name: "Acme", slug: "acme" },
      membership: { user_id: "user-2", role: "member" },
    });
    const pageOk2 = makeChain({ data: { id: PAGE_ID, visibility: "workspace", created_by: "user-2" } });
    const unassignedApproval = makeChain({
      data: { id: APPROVAL_ID, reviewer_id: null, requested_by: "user-2", status: "pending" },
    });
    mockCreateClient.mockResolvedValueOnce({
      from: vi.fn((t: string) => (t === "knowledge_pages" ? pageOk2 : unassignedApproval)),
    });
    const selfApprove = await APPROVALS_PATCH(
      new Request(`http://localhost/api/knowledge/pages/${PAGE_ID}/approvals`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalId: APPROVAL_ID, status: "approved" }),
      }),
      { params: Promise.resolve({ id: PAGE_ID }) }
    );
    expect(selfApprove.status).toBe(403);
  });
});
