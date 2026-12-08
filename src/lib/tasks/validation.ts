import { z } from "zod";

export const TASK_STATUSES = [
  "todo",
  "in_progress",
  "blocked",
  "done",
  "cancelled",
] as const;

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;

export const TASK_VISIBILITIES = ["workspace", "owner_only"] as const;

export const TASK_SOURCE_TYPES = [
  "manual",
  "whiteboard",
  "page",
  "email",
  "meeting",
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskVisibility = (typeof TASK_VISIBILITIES)[number];
export type TaskSourceType = (typeof TASK_SOURCE_TYPES)[number];

export interface WorkspaceTask {
  id: string;
  workspace_id: string;
  created_by: string;
  assignee_id: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_at: string | null;
  completed_at: string | null;
  visibility: TaskVisibility;
  ai_indexable: boolean;
  source_type: TaskSourceType;
  source_id: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

const TagSchema = z.string().trim().min(1).max(32);

export const CreateTaskSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(300),
  description: z.string().trim().max(4000).default(""),
  status: z.enum(TASK_STATUSES).default("todo"),
  priority: z.enum(TASK_PRIORITIES).default("medium"),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  visibility: z.enum(TASK_VISIBILITIES).default("workspace"),
  aiIndexable: z.boolean().default(true),
  sourceType: z.enum(TASK_SOURCE_TYPES).default("manual"),
  sourceId: z
    .string()
    .trim()
    .max(128)
    .nullable()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null)),
  tags: z.array(TagSchema).max(20).default([]),
});

export const UpdateTaskSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(300).optional(),
    description: z.string().trim().max(4000).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueAt: z.string().datetime({ offset: true }).nullable().optional(),
    assigneeId: z.string().uuid().nullable().optional(),
    visibility: z.enum(TASK_VISIBILITIES).optional(),
    aiIndexable: z.boolean().optional(),
    tags: z.array(TagSchema).max(20).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, "At least one field is required");

export const TASK_SELECT_COLUMNS =
  "id, workspace_id, created_by, assignee_id, title, description, status, priority, due_at, completed_at, visibility, ai_indexable, source_type, source_id, tags, created_at, updated_at";
