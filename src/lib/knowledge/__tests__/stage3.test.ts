import { describe, expect, it } from "vitest";
import {
  parseMarkdownToBlocks,
  serializeBlocksToMarkdown,
  type PageBlock,
} from "../page-blocks";
import {
  CreateApprovalSchema,
  CreateDatabaseSchema,
  CreateRowSchema,
  CreateShareLinkSchema,
  DecideApprovalSchema,
  getPageVerificationStatus,
  VerifyPageSchema,
} from "../stage3";
import { hashShareToken } from "../share-token";

describe("Knowledge Stage 3 schemas & helpers", () => {
  it("computes page verification status accurately", () => {
    const now = Date.parse("2026-12-03T00:00:00.000Z");
    expect(getPageVerificationStatus(null, null, now)).toBe("unverified");
    expect(
      getPageVerificationStatus(
        "2026-10-01T00:00:00.000Z",
        "2027-01-01T00:00:00.000Z",
        now
      )
    ).toBe("verified");
    expect(
      getPageVerificationStatus(
        "2026-08-01T00:00:00.000Z",
        "2026-11-01T00:00:00.000Z",
        now
      )
    ).toBe("stale");
  });

  it("hashes share tokens deterministically with SHA-256 hex", () => {
    const h1 = hashShareToken("test-token-123");
    const h2 = hashShareToken("test-token-123");
    const h3 = hashShareToken("test-token-456");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });

  it("validates database, row, approval, verify, and share link schemas", () => {
    expect(CreateDatabaseSchema.safeParse({ title: "OKRs" }).success).toBe(true);
    expect(CreateRowSchema.safeParse({ cells: { title: "Ship v3", done: true } }).success).toBe(true);
    expect(VerifyPageSchema.safeParse({ durationDays: 90 }).success).toBe(true);
    expect(CreateApprovalSchema.safeParse({ decisionNote: "Ready for review" }).success).toBe(true);
    expect(
      DecideApprovalSchema.safeParse({
        approvalId: "11111111-1111-4111-8111-111111111111",
        status: "approved",
        decisionNote: "LGTM",
      }).success
    ).toBe(true);
    expect(CreateShareLinkSchema.safeParse({ expiresInHours: 168 }).success).toBe(true);
    expect(CreateShareLinkSchema.safeParse({ expiresInHours: 999 }).success).toBe(false);
  });

  it("round-trips database blocks through Markdown serialization", () => {
    const dbId = "11111111-1111-4111-8111-111111111111";
    const blocks: PageBlock[] = [
      { id: "b1", type: "h1", text: "Roadmap" },
      { id: "b2", type: "database", databaseId: dbId, title: "Q4 Milestones" },
    ];
    const md = serializeBlocksToMarkdown(blocks);
    expect(md).toContain(":::database");
    const parsed = parseMarkdownToBlocks(md);
    const dbBlock = parsed.find((b) => b.type === "database");
    expect(dbBlock).toBeDefined();
    if (dbBlock && dbBlock.type === "database") {
      expect(dbBlock.databaseId).toBe(dbId);
      expect(dbBlock.title).toBe("Q4 Milestones");
    }
  });
});
