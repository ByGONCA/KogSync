import { describe, expect, it } from "vitest";
import {
  CreateAvailabilityBlockSchema,
  CreateEmailDraftSchema,
  CreateFollowupSchema,
  extractDomainFromEmail,
  UpdateEmailDraftSchema,
  UpdateFollowupSchema,
} from "@/lib/emails/stage4";

describe("Stage 4 Email & Calendar Schemas", () => {
  it("extracts corporate vs free email domains accurately", () => {
    expect(extractDomainFromEmail("Alice@AcmeCorp.com")).toEqual({
      localPart: "alice",
      domain: "acmecorp.com",
      isCorporateDomain: true,
    });
    expect(extractDomainFromEmail("bob@gmail.com")).toEqual({
      localPart: "bob",
      domain: "gmail.com",
      isCorporateDomain: false,
    });
    expect(extractDomainFromEmail("invalid-email")).toBeNull();
    expect(extractDomainFromEmail("user@localhost")).toBeNull();
    expect(extractDomainFromEmail("  Ops@Mail.Acme.co.uk  ")).toEqual({
      localPart: "ops",
      domain: "mail.acme.co.uk",
      isCorporateDomain: true,
    });
  });

  it("validates availability block date ordering and room transformation", () => {
    const valid = CreateAvailabilityBlockSchema.safeParse({
      blockType: "room_booking",
      title: "Q4 Planning",
      roomName: "   ",
      startAt: "2026-12-03T10:00:00.000Z",
      endAt: "2026-12-03T11:00:00.000Z",
      allDay: false,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.roomName).toBeNull();
    }

    const zeroDurationTimed = CreateAvailabilityBlockSchema.safeParse({
      blockType: "focus",
      title: "Deep Work",
      startAt: "2026-12-03T10:00:00.000Z",
      endAt: "2026-12-03T10:00:00.000Z",
      allDay: false,
    });
    expect(zeroDurationTimed.success).toBe(false);

    const inverted = CreateAvailabilityBlockSchema.safeParse({
      blockType: "pto",
      title: "Vacation",
      startAt: "2026-12-05T10:00:00.000Z",
      endAt: "2026-12-04T10:00:00.000Z",
    });
    expect(inverted.success).toBe(false);
  });

  it("validates email draft creation and non-empty updates", () => {
    const validDraft = CreateEmailDraftSchema.safeParse({
      provider: "gmail",
      toAddresses: ["client@acme.io"],
      subject: "Proposal",
      bodyText: "Here is our proposal.",
      requestApproval: true,
    });
    expect(validDraft.success).toBe(true);

    const noRecipients = CreateEmailDraftSchema.safeParse({
      provider: "outlook",
      toAddresses: [],
      subject: "Proposal",
      bodyText: "Body",
    });
    expect(noRecipients.success).toBe(false);

    const emptyPatch = UpdateEmailDraftSchema.safeParse({});
    expect(emptyPatch.success).toBe(false);
  });

  it("validates follow-up creation and updates", () => {
    const validFollowup = CreateFollowupSchema.safeParse({
      provider: "gmail",
      threadId: "thr_123",
      threadSubject: "Contract",
      kind: "snooze",
      remindAt: "2026-12-04T09:00:00.000Z",
    });
    expect(validFollowup.success).toBe(true);

    const emptyUpdate = UpdateFollowupSchema.safeParse({});
    expect(emptyUpdate.success).toBe(false);
  });
});
