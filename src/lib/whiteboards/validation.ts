import { z } from "zod";
import type { WhiteboardData } from "./types";

const SAFE_IMAGE_SRC_REGEX =
  /^(https:\/\/[^\s"'<>]+|data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+)$/i;

const SAFE_COLOR_REGEX =
  /^(transparent|#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i;

const ColorStringSchema = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(SAFE_COLOR_REGEX, "Invalid color format");

const BaseElementFields = {
  id: z.string().min(1).max(80),
  zIndex: z.number().int().min(-10000).max(100000),
  locked: z.boolean().optional(),
  votes: z.array(z.string().uuid()).max(50).optional(),
};

const FrameElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("frame"),
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
  width: z.number().finite().min(40).max(20000),
  height: z.number().finite().min(40).max(20000),
  title: z.string().max(120),
  backgroundColor: ColorStringSchema,
  borderColor: ColorStringSchema,
});

const StickyElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("sticky"),
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
  width: z.number().finite().min(60).max(4000),
  height: z.number().finite().min(60).max(4000),
  text: z.string().max(4000),
  color: z.enum(["yellow", "blue", "green", "purple", "pink", "orange", "gray"]),
  fontSize: z.number().finite().min(10).max(72),
});

const TextElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("text"),
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
  width: z.number().finite().min(20).max(8000),
  height: z.number().finite().min(20).max(4000),
  text: z.string().max(8000),
  fontSize: z.number().finite().min(10).max(128),
  fontWeight: z.enum(["normal", "semibold", "bold"]),
  color: ColorStringSchema,
  align: z.enum(["left", "center", "right"]),
});

const ShapeElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("shape"),
  shapeKind: z.enum(["rectangle", "rounded", "ellipse", "diamond"]),
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
  width: z.number().finite().min(16).max(10000),
  height: z.number().finite().min(16).max(10000),
  strokeColor: ColorStringSchema,
  fillColor: ColorStringSchema,
  strokeWidth: z.number().finite().min(1).max(16),
  roughStyle: z.enum(["clean", "sketch"]),
  lineStyle: z.enum(["solid", "dashed"]),
  text: z.string().max(2000),
  fontSize: z.number().finite().min(10).max(72),
});

const ConnectorElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("connector"),
  x1: z.number().finite().min(-100000).max(100000),
  y1: z.number().finite().min(-100000).max(100000),
  x2: z.number().finite().min(-100000).max(100000),
  y2: z.number().finite().min(-100000).max(100000),
  strokeColor: ColorStringSchema,
  strokeWidth: z.number().finite().min(1).max(16),
  arrowEnd: z.enum(["arrow", "none", "dot"]),
  lineStyle: z.enum(["solid", "dashed"]),
  curveStyle: z.enum(["straight", "curved", "elbow"]),
  roughStyle: z.enum(["clean", "sketch"]),
  fromId: z.string().max(80).optional(),
  toId: z.string().max(80).optional(),
  label: z.string().max(120).optional(),
});

const PathElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("path"),
  points: z
    .array(
      z.object({
        x: z.number().finite().min(-100000).max(100000),
        y: z.number().finite().min(-100000).max(100000),
      })
    )
    .min(1)
    .max(2500),
  strokeColor: ColorStringSchema,
  strokeWidth: z.number().finite().min(1).max(24),
  opacity: z.number().finite().min(0.1).max(1),
});

const CardElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("card"),
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
  width: z.number().finite().min(120).max(2000),
  height: z.number().finite().min(60).max(2000),
  cardType: z.enum(["Note", "Task", "Metric", "Spec", "Contact"]),
  title: z.string().max(240),
  subtitle: z.string().max(400),
  status: z.string().max(40).optional(),
  statusTone: z.enum(["success", "info", "warning", "neutral"]).optional(),
  linkedObject: z
    .object({
      kind: z.enum(["task", "page", "calendar"]),
      id: z.string().uuid(),
    })
    .optional(),
});

const ImageElementSchema = z.object({
  ...BaseElementFields,
  type: z.literal("image"),
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
  width: z.number().finite().min(20).max(6000),
  height: z.number().finite().min(20).max(6000),
  src: z
    .string()
    .max(600000)
    .refine((val) => SAFE_IMAGE_SRC_REGEX.test(val), "Invalid image source"),
  alt: z.string().max(240),
});

export const WhiteboardElementSchema = z.discriminatedUnion("type", [
  FrameElementSchema,
  StickyElementSchema,
  TextElementSchema,
  ShapeElementSchema,
  ConnectorElementSchema,
  PathElementSchema,
  CardElementSchema,
  ImageElementSchema,
]);

export const WhiteboardDataSchema = z.object({
  elements: z.array(WhiteboardElementSchema).max(1000),
  viewport: z.object({
    x: z.number().finite().min(-100000).max(100000),
    y: z.number().finite().min(-100000).max(100000),
    zoom: z.number().finite().min(0.1).max(5),
  }),
  gridVisible: z.boolean().default(true),
});

export const CreateWhiteboardSchema = z.object({
  title: z.string().trim().min(1, "Board title is required").max(180),
  category: z.string().trim().max(80).default(""),
  starred: z.boolean().default(false),
  visibility: z.enum(["owner_only", "workspace"]).default("workspace"),
  boardData: WhiteboardDataSchema.optional(),
});

export const UpdateWhiteboardSchema = z.object({
  title: z.string().trim().min(1).max(180).optional(),
  category: z.string().trim().max(80).optional(),
  starred: z.boolean().optional(),
  visibility: z.enum(["owner_only", "workspace"]).optional(),
  boardData: WhiteboardDataSchema.optional(),
});

export const DEFAULT_BOARD_DATA: WhiteboardData = {
  elements: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  gridVisible: true,
};

export function normalizeBoardData(raw: unknown): WhiteboardData {
  const parsed = WhiteboardDataSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return DEFAULT_BOARD_DATA;
}

export function isSafeImageSrc(src: string): boolean {
  return SAFE_IMAGE_SRC_REGEX.test(src);
}
