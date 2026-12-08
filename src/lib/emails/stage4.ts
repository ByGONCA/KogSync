import { z } from "zod";

export const AVAILABILITY_BLOCK_TYPES = [
  "pto",
  "ooo",
  "room_booking",
  "focus",
] as const;

export const DEFAULT_WORKSPACE_ROOMS = [
  "Conference Room A",
  "Focus Pod",
  "Boardroom",
] as const;

export const DRAFT_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "changes_requested",
  "sent",
  "cancelled",
] as const;

export const FOLLOWUP_KINDS = ["snooze", "followup", "send_later"] as const;
export const FOLLOWUP_STATUSES = [
  "scheduled",
  "triggered",
  "dismissed",
  "cancelled",
] as const;

export type AvailabilityBlockType = (typeof AVAILABILITY_BLOCK_TYPES)[number];
export type EmailDraftStatus = (typeof DRAFT_STATUSES)[number];
export type EmailFollowupKind = (typeof FOLLOWUP_KINDS)[number];
export type EmailFollowupStatus = (typeof FOLLOWUP_STATUSES)[number];

export interface WorkspaceAvailabilityBlock {
  id: string;
  workspace_id: string;
  user_id: string;
  block_type: AvailabilityBlockType;
  title: string;
  room_name: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmailDraftRecord {
  id: string;
  workspace_id: string;
  created_by: string;
  reviewer_id: string | null;
  provider: "gmail" | "outlook";
  thread_id: string | null;
  to_addresses: string[];
  cc_addresses: string[];
  subject: string;
  body_text: string;
  status: EmailDraftStatus;
  approval_note: string;
  approved_by: string | null;
  approved_at: string | null;
  sent_at: string | null;
  visibility: "workspace" | "owner_only";
  ai_indexable: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmailFollowupRecord {
  id: string;
  workspace_id: string;
  user_id: string;
  provider: "gmail" | "outlook";
  thread_id: string;
  thread_subject: string;
  kind: EmailFollowupKind;
  remind_at: string;
  draft_id: string | null;
  status: EmailFollowupStatus;
  note: string;
  created_at: string;
  updated_at: string;
}

const EmailAddressSchema = z.string().trim().email().max(254);

export const CreateAvailabilityBlockSchema = z
  .object({
    blockType: z.enum(AVAILABILITY_BLOCK_TYPES),
    title: z.string().trim().min(1, "Title is required").max(180),
    roomName: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : null)),
    startAt: z.string().datetime({ offset: true }),
    endAt: z.string().datetime({ offset: true }),
    allDay: z.boolean().default(false),
  })
  .refine(
    (v) =>
      v.allDay
        ? Date.parse(v.endAt) >= Date.parse(v.startAt)
        : Date.parse(v.endAt) > Date.parse(v.startAt),
    {
      message: "End time must be after start time",
    }
  );

export const CreateEmailDraftSchema = z.object({
  provider: z.enum(["gmail", "outlook"]),
  threadId: z.string().trim().max(256).nullable().optional(),
  toAddresses: z.array(EmailAddressSchema).min(1, "At least one recipient is required").max(25),
  ccAddresses: z.array(EmailAddressSchema).max(25).default([]),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  bodyText: z.string().trim().min(1, "Body is required").max(20_000),
  reviewerId: z.string().uuid().nullable().optional(),
  requestApproval: z.boolean().default(false),
  approvalNote: z.string().trim().max(2000).default(""),
  visibility: z.enum(["workspace", "owner_only"]).default("workspace"),
  aiIndexable: z.boolean().default(true),
});

export const UpdateEmailDraftSchema = z
  .object({
    subject: z.string().trim().min(1).max(300).optional(),
    bodyText: z.string().trim().min(1).max(20_000).optional(),
    toAddresses: z.array(EmailAddressSchema).min(1).max(25).optional(),
    ccAddresses: z.array(EmailAddressSchema).max(25).optional(),
    reviewerId: z.string().uuid().nullable().optional(),
    status: z.enum(DRAFT_STATUSES).optional(),
    approvalNote: z.string().trim().max(2000).optional(),
    visibility: z.enum(["workspace", "owner_only"]).optional(),
    aiIndexable: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, "At least one field is required");

export const CreateFollowupSchema = z.object({
  provider: z.enum(["gmail", "outlook"]),
  threadId: z.string().trim().min(1).max(256),
  threadSubject: z.string().trim().max(300).default(""),
  kind: z.enum(FOLLOWUP_KINDS),
  remindAt: z.string().datetime({ offset: true }),
  draftId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(1000).default(""),
});

export const UpdateFollowupSchema = z
  .object({
    status: z.enum(FOLLOWUP_STATUSES).optional(),
    remindAt: z.string().datetime({ offset: true }).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, "At least one field is required");

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
]);

export function extractDomainFromEmail(email: string): {
  localPart: string;
  domain: string;
  isCorporateDomain: boolean;
} | null {
  const trimmed = email.trim().toLowerCase();
  const atIdx = trimmed.lastIndexOf("@");
  if (atIdx <= 0 || atIdx === trimmed.length - 1) return null;
  const localPart = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return null;
  return {
    localPart,
    domain,
    isCorporateDomain: !FREE_EMAIL_DOMAINS.has(domain),
  };
}
