import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";

function sanitizeUserMetadata(meta: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!meta) return {};
  const { ai_provider_keys: _omitted, ...safeMeta } = meta;
  void _omitted;
  return safeMeta;
}

const UpdateProfileSchema = z.object({
  full_name: z.string().trim().min(1).max(80).optional(),
  job_title: z.string().trim().max(80).optional(),
  avatar_preset: z.string().trim().max(40).optional(),
  timezone: z.string().trim().max(60).optional(),
  working_hours_start: z.string().trim().max(10).optional(),
  working_hours_end: z.string().trim().max(10).optional(),
  working_days: z.array(z.string().trim().max(5)).max(7).optional(),
  working_schedule: z
    .record(
      z.enum(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]),
      z.object({
        enabled: z.boolean(),
        start: z.string().trim().max(10).optional(),
        end: z.string().trim().max(10).optional(),
        intervals: z
          .array(
            z.object({
              start: z.string().trim().max(10),
              end: z.string().trim().max(10),
            })
          )
          .max(8)
          .optional(),
      })
    )
    .optional(),
  preferences: z
    .object({
      density: z.enum(["comfortable", "compact"]).optional(),
      reduce_motion: z.boolean().optional(),
      date_format: z.enum(["MMM D, YYYY", "DD/MM/YYYY", "YYYY-MM-DD"]).optional(),
      default_landing_view: z.enum(["dashboard", "ask", "notes", "inbox"]).optional(),
    })
    .optional(),
  notifications: z
    .object({
      digest_enabled: z.boolean().optional(),
      digest_frequency: z.enum(["daily", "weekly", "off"]).optional(),
      mentions_enabled: z.boolean().optional(),
      ai_completion_alerts: z.boolean().optional(),
      quiet_hours_enabled: z.boolean().optional(),
      quiet_hours_start: z.string().trim().max(10).optional(),
      quiet_hours_end: z.string().trim().max(10).optional(),
    })
    .optional(),
  sidebar_sections: z
    .object({
      knowledge: z.boolean().optional(),
      yourSpace: z.boolean().optional(),
      company: z.boolean().optional(),
      finance: z.boolean().optional(),
    })
    .optional(),
  whiteboard_preferences: z
    .object({
      gridStyle: z.enum(["dots", "lines", "cross", "none"]).optional(),
      gridSize: z.enum(["compact", "normal", "spacious"]).optional(),
      gridOpacity: z.enum(["subtle", "medium", "strong"]).optional(),
      canvasBackground: z.enum(["auto", "paper", "warm", "slate", "obsidian"]).optional(),
      showMinimap: z.boolean().optional(),
      dockCompact: z.boolean().optional(),
      snapToGrid: z.boolean().optional(),
    })
    .optional(),
  ai_preferences: z
    .object({
      default_agent: z.enum(["core", "researcher", "summarizer", "architect"]).optional(),
      response_style: z.enum(["concise", "balanced", "detailed"]).optional(),
      show_citations: z.boolean().optional(),
      auto_include_context: z.boolean().optional(),
    })
    .optional(),
  security_preferences: z
    .object({
      email_2fa_enabled: z.boolean().optional(),
    })
    .optional(),
  connected_integrations: z.array(z.string().trim().max(40)).max(30).optional(),
  keybinds: z
    .record(z.string().trim().max(40), z.string().trim().max(40))
    .refine((obj) => Object.keys(obj).length <= 40, "Too many keybind entries")
    .optional(),
});

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = await checkDistributedRateLimit(`profile-read:${user.id}`, 120, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    return NextResponse.json({
      profile: sanitizeUserMetadata(user.user_metadata as Record<string, unknown> | undefined),
      email: user.email ?? "",
    });
  } catch (err) {
    logger.error("Unexpected error in GET /api/profile", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = await checkDistributedRateLimit(`profile-patch:${user.id}`, 30, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile settings payload" },
        { status: 400 }
      );
    }

    const existing = sanitizeUserMetadata(
      (user.user_metadata ?? {}) as Record<string, unknown>
    );
    const patch = parsed.data;

    const nextMeta: Record<string, unknown> = {
      ...existing,
      ...(patch.full_name !== undefined ? { full_name: patch.full_name } : {}),
      ...(patch.job_title !== undefined ? { job_title: patch.job_title } : {}),
      ...(patch.avatar_preset !== undefined ? { avatar_preset: patch.avatar_preset } : {}),
      ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
      ...(patch.working_hours_start !== undefined
        ? { working_hours_start: patch.working_hours_start }
        : {}),
      ...(patch.working_hours_end !== undefined
        ? { working_hours_end: patch.working_hours_end }
        : {}),
      ...(patch.working_days !== undefined ? { working_days: patch.working_days } : {}),
      ...(patch.working_schedule !== undefined
        ? { working_schedule: patch.working_schedule }
        : {}),
      ...(patch.preferences
        ? {
            preferences: {
              ...((existing.preferences as Record<string, unknown>) ?? {}),
              ...patch.preferences,
            },
          }
        : {}),
      ...(patch.notifications
        ? {
            notifications: {
              ...((existing.notifications as Record<string, unknown>) ?? {}),
              ...patch.notifications,
            },
          }
        : {}),
      ...(patch.sidebar_sections
        ? {
            sidebar_sections: {
              ...((existing.sidebar_sections as Record<string, unknown>) ?? {}),
              ...patch.sidebar_sections,
            },
          }
        : {}),
      ...(patch.whiteboard_preferences
        ? {
            whiteboard_preferences: {
              ...((existing.whiteboard_preferences as Record<string, unknown>) ?? {}),
              ...patch.whiteboard_preferences,
            },
          }
        : {}),
      ...(patch.ai_preferences
        ? {
            ai_preferences: {
              ...((existing.ai_preferences as Record<string, unknown>) ?? {}),
              ...patch.ai_preferences,
            },
          }
        : {}),
      ...(patch.security_preferences
        ? {
            security_preferences: {
              ...((existing.security_preferences as Record<string, unknown>) ?? {}),
              ...patch.security_preferences,
            },
          }
        : {}),
      ...(patch.connected_integrations !== undefined
        ? { connected_integrations: patch.connected_integrations }
        : {}),
      ...(patch.keybinds !== undefined ? { keybinds: patch.keybinds } : {}),
    };

    const { data, error: updateError } = await supabase.auth.updateUser({
      data: nextMeta,
    });

    if (updateError || !data.user) {
      logger.error("Failed to update user profile", { error: updateError?.message });
      return NextResponse.json(
        { error: "Failed to update profile" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      profile: sanitizeUserMetadata(
        (data.user.user_metadata ?? nextMeta) as Record<string, unknown>
      ),
    });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/profile", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
