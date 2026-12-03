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

import {
  GET as getAvailability,
  POST as postAvailability,
  DELETE as deleteAvailability,
} from "@/app/api/calendar/availability/route";
import {
  GET as getDrafts,
  POST as postDraft,
  PATCH as patchDraft,
  DELETE as deleteDraft,
} from "@/app/api/emails/drafts/route";
import {
  GET as getFollowups,
  POST as postFollowup,
  PATCH as patchFollowup,
  DELETE as deleteFollowup,
} from "@/app/api/emails/followups/route";
import { GET as getEmailContext } from "@/app/api/emails/context/route";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const DRAFT_ID = "44444444-4444-4444-8444-444444444444";

function makeChain(result: { data?: unknown; error?: { message: string } | null }) {
  const chain: Record<string, unknown> = {};
  const methods = [
    "select",
    "insert",
    "update",
    "delete",
    "eq",
    "gte",
    "lte",
    "or",
    "ilike",
    "order",
    "limit",
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.maybeSingle = vi.fn().mockResolvedValue(result);
  chain.single = vi.fn().mockResolvedValue(result);
  chain.then = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

describe("Stage 4 Emails & Calendar Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifySameOrigin.mockReturnValue(true);
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockGetCurrentUserWorkspace.mockResolvedValue({
      workspace: { id: WS_ID, name: "Acme" },
      membership: { user_id: OWNER_ID, role: "owner" },
      error: null,
    });
  });

  describe("/api/calendar/availability", () => {
    it("returns 401 when unauthorized", async () => {
      mockGetCurrentUserWorkspace.mockResolvedValue({
        workspace: null,
        membership: null,
        error: "Unauthorized",
      });
      const res = await getAvailability(new Request("http://localhost/api/calendar/availability"));
      expect(res.status).toBe(401);
    });

    it("rejects cross-origin POST and invalid time window", async () => {
      mockVerifySameOrigin.mockReturnValue(false);
      const res403 = await postAvailability(
        new Request("http://localhost/api/calendar/availability", { method: "POST" })
      );
      expect(res403.status).toBe(403);

      mockVerifySameOrigin.mockReturnValue(true);
      const res400 = await postAvailability(
        new Request("http://localhost/api/calendar/availability", {
          method: "POST",
          body: JSON.stringify({
            blockType: "pto",
            title: "Out",
            startAt: "2026-12-05T10:00:00.000Z",
            endAt: "2026-12-04T10:00:00.000Z",
          }),
        })
      );
      expect(res400.status).toBe(400);
    });

    it("creates and deletes an availability block", async () => {
      const created = { id: DRAFT_ID, title: "Conference Room A", block_type: "room_booking" };
      const chain = makeChain({ data: created, error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(chain) });

      const postRes = await postAvailability(
        new Request("http://localhost/api/calendar/availability", {
          method: "POST",
          body: JSON.stringify({
            blockType: "room_booking",
            title: "Design Sync",
            roomName: "Conference Room A",
            startAt: "2026-12-04T10:00:00.000Z",
            endAt: "2026-12-04T11:00:00.000Z",
          }),
        })
      );
      expect(postRes.status).toBe(201);

      const delRes = await deleteAvailability(
        new Request(`http://localhost/api/calendar/availability?id=${DRAFT_ID}`, {
          method: "DELETE",
        })
      );
      expect(delRes.status).toBe(200);
    });

    it("rejects inverted GET availability window", async () => {
      const res = await getAvailability(
        new Request(
          "http://localhost/api/calendar/availability?start=2026-12-10T00:00:00.000Z&end=2026-12-01T00:00:00.000Z"
        )
      );
      expect(res.status).toBe(400);
    });
  });

  describe("/api/emails/drafts", () => {
    it("rejects assigning a reviewer who is not in the workspace", async () => {
      const membersChain = makeChain({ data: null, error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(membersChain) });

      const res = await postDraft(
        new Request("http://localhost/api/emails/drafts", {
          method: "POST",
          body: JSON.stringify({
            provider: "gmail",
            toAddresses: ["client@acme.com"],
            subject: "Pricing",
            bodyText: "Attached",
            reviewerId: MEMBER_ID,
          }),
        })
      );
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Reviewer must be a member");
    });

    it("enforces non-self-approval for non-owner creators", async () => {
      mockGetCurrentUserWorkspace.mockResolvedValue({
        workspace: { id: WS_ID, name: "Acme" },
        membership: { user_id: MEMBER_ID, role: "member" },
        error: null,
      });

      const existingDraft = {
        id: DRAFT_ID,
        created_by: MEMBER_ID,
        reviewer_id: null,
        status: "pending_approval",
        visibility: "workspace",
      };
      const draftsChain = makeChain({ data: existingDraft, error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(draftsChain) });

      const res = await patchDraft(
        new Request(`http://localhost/api/emails/drafts?id=${DRAFT_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "approved" }),
        })
      );
      expect(res.status).toBe(403);
    });

    it("blocks sending a draft with a reviewer before it is approved (409)", async () => {
      const existingDraft = {
        id: DRAFT_ID,
        created_by: OWNER_ID,
        reviewer_id: MEMBER_ID,
        status: "pending_approval",
        visibility: "workspace",
      };
      const draftsChain = makeChain({ data: existingDraft, error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(draftsChain) });

      const res = await patchDraft(
        new Request(`http://localhost/api/emails/drafts?id=${DRAFT_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "sent" }),
        })
      );
      expect(res.status).toBe(409);
    });

    it("lists drafts for workspace and rejects invalid status filter", async () => {
      const draftsChain = makeChain({ data: [{ id: DRAFT_ID, subject: "Hello" }], error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(draftsChain) });
      const res = await getDrafts(new Request("http://localhost/api/emails/drafts"));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.drafts).toHaveLength(1);

      const badRes = await getDrafts(new Request("http://localhost/api/emails/drafts?status=bogus"));
      expect(badRes.status).toBe(400);
    });

    it("blocks mutating sent drafts (409) and resets approval on content edits", async () => {
      const sentChain = makeChain({
        data: {
          id: DRAFT_ID,
          created_by: OWNER_ID,
          reviewer_id: MEMBER_ID,
          status: "sent",
          visibility: "workspace",
        },
        error: null,
      });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(sentChain) });
      const sentRes = await patchDraft(
        new Request(`http://localhost/api/emails/drafts?id=${DRAFT_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ subject: "Tampered" }),
        })
      );
      expect(sentRes.status).toBe(409);

      const approvedChain = makeChain({
        data: {
          id: DRAFT_ID,
          created_by: OWNER_ID,
          reviewer_id: MEMBER_ID,
          status: "approved",
          visibility: "workspace",
        },
        error: null,
      });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(approvedChain) });
      const editAndSendRes = await patchDraft(
        new Request(`http://localhost/api/emails/drafts?id=${DRAFT_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ bodyText: "Tampered", status: "sent" }),
        })
      );
      expect(editAndSendRes.status).toBe(409);
    });

    it("deletes drafts scoped to creator for non-owners", async () => {
      mockGetCurrentUserWorkspace.mockResolvedValue({
        workspace: { id: WS_ID, name: "Acme" },
        membership: { user_id: MEMBER_ID, role: "member" },
        error: null,
      });
      const delChain = makeChain({ data: { id: DRAFT_ID }, error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(delChain) });
      const res = await deleteDraft(
        new Request(`http://localhost/api/emails/drafts?id=${DRAFT_ID}`, { method: "DELETE" })
      );
      expect(res.status).toBe(200);
      expect(delChain.eq).toHaveBeenCalledWith("created_by", MEMBER_ID);
    });
  });

  describe("/api/emails/followups", () => {
    it("lists followups scoped to user and rejects foreign draftId", async () => {
      const listChain = makeChain({ data: [], error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(listChain) });
      const getRes = await getFollowups();
      expect(getRes.status).toBe(200);
      expect(listChain.eq).toHaveBeenCalledWith("user_id", OWNER_ID);

      const draftLookupChain = makeChain({ data: null, error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(draftLookupChain) });
      const postRes = await postFollowup(
        new Request("http://localhost/api/emails/followups", {
          method: "POST",
          body: JSON.stringify({
            provider: "gmail",
            threadId: "thr_1",
            kind: "send_later",
            remindAt: "2026-12-04T12:00:00.000Z",
            draftId: DRAFT_ID,
          }),
        })
      );
      expect(postRes.status).toBe(404);
    });

    it("enforces followup terminal transitions and supports delete", async () => {
      const dismissedChain = makeChain({
        data: { id: DRAFT_ID, status: "dismissed" },
        error: null,
      });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(dismissedChain) });
      const badPatch = await patchFollowup(
        new Request(`http://localhost/api/emails/followups?id=${DRAFT_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "triggered" }),
        })
      );
      expect(badPatch.status).toBe(409);

      const delChain = makeChain({ data: { id: DRAFT_ID }, error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(delChain) });
      const delRes = await deleteFollowup(
        new Request(`http://localhost/api/emails/followups?id=${DRAFT_ID}`, { method: "DELETE" })
      );
      expect(delRes.status).toBe(200);
    });
  });

  describe("/api/emails/context", () => {
    it("validates email param, preserves dot in ILIKE domain, and surfaces DB errors", async () => {
      const badRes = await getEmailContext(
        new Request("http://localhost/api/emails/context?email=not-an-email")
      );
      expect(badRes.status).toBe(400);

      const chain = makeChain({ data: [], error: null });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(chain) });
      const okRes = await getEmailContext(
        new Request("http://localhost/api/emails/context?email=Alice@AcmeCorp.com")
      );
      expect(okRes.status).toBe(200);
      const json = await okRes.json();
      expect(json.contact.email).toBe("alice@acmecorp.com");
      expect(json.contact.domain).toBe("acmecorp.com");
      expect(json.contact.isCorporateDomain).toBe(true);
      expect(chain.ilike).toHaveBeenCalledWith("subject", "%acmecorp.com%");

      const errChain = makeChain({ data: null, error: { message: "db down" } });
      mockCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue(errChain) });
      const errRes = await getEmailContext(
        new Request("http://localhost/api/emails/context?email=alice@acmecorp.com")
      );
      expect(errRes.status).toBe(500);
    });
  });
});
