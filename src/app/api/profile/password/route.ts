import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import {
  checkDistributedRateLimit,
  isPasswordBreached,
  requireAal2IfEnrolled,
  verifyCurrentPassword,
  verifySameOrigin,
} from "@/lib/security";

const PasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    password: z.string().min(8, "New password must be at least 8 characters").max(128),
  })
  .refine((data) => data.password !== data.currentPassword, {
    message: "New password must be different from your current password",
    path: ["password"],
  });

export async function POST(req: Request) {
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

    const rate = await checkDistributedRateLimit(`password-change:${user.id}`, 5, 15 * 60 * 1000, {
      failClosedInProd: true,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many password change attempts. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const aal = await requireAal2IfEnrolled(supabase);
    if (!aal.ok) {
      return NextResponse.json({ error: aal.error }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const parsed = PasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid password" },
        { status: 400 }
      );
    }

    const passwordValid = await verifyCurrentPassword(user.email, parsed.data.currentPassword);
    if (!passwordValid) {
      logger.warn("Password change rejected due to invalid current password", {
        userId: user.id,
      });
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 403 }
      );
    }

    if (await isPasswordBreached(parsed.data.password)) {
      logger.warn("Password change rejected due to breached password", { userId: user.id });
      return NextResponse.json(
        {
          error:
            "This password has appeared in a known data breach. Please choose a stronger, unique password.",
        },
        { status: 400 }
      );
    }

    const { error } = await supabase.auth.updateUser({
      password: parsed.data.password,
    });

    if (error) {
      logger.error("Failed to update password", { userId: user.id, error: error.message });
      return NextResponse.json(
        { error: "Unable to update password. Ensure it meets security requirements." },
        { status: 400 }
      );
    }

    // Revoke all other active sessions after password change
    const { error: revokeErr } = await supabase.auth.signOut({ scope: "others" });
    if (revokeErr) {
      logger.warn("Failed to revoke other sessions after password change", {
        userId: user.id,
        error: revokeErr.message,
      });
    }

    logger.info("Account password updated", { userId: user.id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in POST /api/profile/password", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
