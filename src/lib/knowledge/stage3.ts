import { z } from "zod";

export const DATABASE_COLUMN_TYPES = [
  "text",
  "number",
  "select",
  "status",
  "date",
  "checkbox",
  "url",
] as const;

export const DATABASE_VIEW_MODES = ["table", "board", "calendar"] as const;
export const APPROVAL_STATUSES = [
  "pending",
  "approved",
  "changes_requested",
  "rejected",
] as const;

export type DatabaseColumnType = (typeof DATABASE_COLUMN_TYPES)[number];
export type DatabaseViewMode = (typeof DATABASE_VIEW_MODES)[number];
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export interface DatabaseColumn {
  id: string;
  name: string;
  type: DatabaseColumnType;
  options?: string[];
}

export interface KnowledgeDatabaseRecord {
  id: string;
  workspace_id: string;
  page_id: string | null;
  created_by: string;
  title: string;
  columns: DatabaseColumn[];
  default_view: DatabaseViewMode;
  ai_indexable: boolean;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeDatabaseRowRecord {
  id: string;
  workspace_id: string;
  database_id: string;
  created_by: string;
  cells: Record<string, string | number | boolean | null>;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface PageApprovalRecord {
  id: string;
  workspace_id: string;
  page_id: string;
  requested_by: string;
  reviewer_id: string | null;
  status: ApprovalStatus;
  decision_note: string;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResourceShareLinkRecord {
  id: string;
  workspace_id: string;
  resource_type: "page" | "whiteboard";
  resource_id: string;
  created_by: string;
  label: string;
  access_level: "view" | "comment";
  expires_at: string;
  revoked_at: string | null;
  last_accessed_at: string | null;
  created_at: string;
}

export const DatabaseColumnSchema = z.object({
  id: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,40}$/),
  name: z.string().trim().min(1).max(60),
  type: z.enum(DATABASE_COLUMN_TYPES),
  options: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

export const DEFAULT_DATABASE_COLUMNS: DatabaseColumn[] = [
  { id: "title", name: "Item", type: "text" },
  {
    id: "status",
    name: "Status",
    type: "status",
    options: ["Not Started", "In Progress", "In Review", "Done"],
  },
  {
    id: "priority",
    name: "Priority",
    type: "select",
    options: ["Low", "Medium", "High"],
  },
  { id: "due_date", name: "Due Date", type: "date" },
  { id: "done", name: "Done", type: "checkbox" },
];

export const CreateDatabaseSchema = z.object({
  title: z.string().trim().min(1).max(180).default("Project Tracker"),
  pageId: z.string().uuid().nullable().optional(),
  defaultView: z.enum(DATABASE_VIEW_MODES).default("table"),
  columns: z.array(DatabaseColumnSchema).min(1).max(20).default(DEFAULT_DATABASE_COLUMNS),
});

export const UpdateDatabaseSchema = z
  .object({
    title: z.string().trim().min(1).max(180).optional(),
    defaultView: z.enum(DATABASE_VIEW_MODES).optional(),
    columns: z.array(DatabaseColumnSchema).min(1).max(20).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, "At least one field is required");

const CellValueSchema = z.union([
  z.string().max(1000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

const CellsRecordSchema = z
  .record(z.string().max(40), CellValueSchema)
  .refine((obj) => Object.keys(obj).length <= 50, "Too many cell fields");

export const CreateRowSchema = z.object({
  cells: CellsRecordSchema.default({}),
  position: z.number().int().min(0).max(100_000).optional(),
});

export const UpdateRowSchema = z
  .object({
    cells: CellsRecordSchema.optional(),
    position: z.number().int().min(0).max(100_000).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, "At least one field is required");

export const VerifyPageSchema = z.object({
  durationDays: z.union([z.literal(30), z.literal(90), z.literal(180)]).default(90),
  clear: z.boolean().optional(),
});

export const CreateApprovalSchema = z.object({
  reviewerId: z.string().uuid().nullable().optional(),
  decisionNote: z.string().trim().max(2000).default(""),
});

export const DecideApprovalSchema = z.object({
  approvalId: z.string().uuid(),
  status: z.enum(["approved", "changes_requested", "rejected"]),
  decisionNote: z.string().trim().max(2000).default(""),
});

export const CreateShareLinkSchema = z.object({
  label: z.string().trim().max(120).default("Guest link"),
  expiresInHours: z.union([z.literal(1), z.literal(24), z.literal(168), z.literal(720)]).default(168),
  accessLevel: z.literal("view").default("view"),
});

export type PageVerificationStatus = "unverified" | "verified" | "stale";

export function getPageVerificationStatus(
  verifiedAt: string | null | undefined,
  verifiedUntil: string | null | undefined,
  nowMs = Date.now()
): PageVerificationStatus {
  if (!verifiedAt || !verifiedUntil) return "unverified";
  const untilMs = Date.parse(verifiedUntil);
  if (Number.isNaN(untilMs)) return "unverified";
  return untilMs > nowMs ? "verified" : "stale";
}
