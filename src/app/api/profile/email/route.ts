import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import {
  checkDistributedRateLimit,
  requireAal2IfEnrolled,
  verifyCurrentPassword,
  verifySameOrigin,
} from "@/lib/security";

const ChangeEmailSchema = z.object({
  newEmail: z.string().trim().email("Enter a valid email address").max(254),
  currentPassword: z.string().min(1, "Current password is required").max(128),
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

    const rate = await checkDistributedRateLimit(`email-change:${user.id}`, 5, 15 * 60 * 1000, {
      failClosedInProd: true,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many email change attempts. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const aal = await requireAal2IfEnrolled(supabase);
    if (!aal.ok) {
      return NextResponse.json({ error: aal.error }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const parsed = ChangeEmailSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid email change request" },
        { status: 400 }
      );
    }

    const normalizedNewEmail = parsed.data.newEmail.toLowerCase();
    const currentEmail = user.email?.toLowerCase();
    if (currentEmail && normalizedNewEmail === currentEmail) {
      return NextResponse.json(
        { error: "New email address must be different from your current email." },
        { status: 400 }
      );
    }

    const passwordValid = await verifyCurrentPassword(user.email, parsed.data.currentPassword);
    if (!passwordValid) {
      logger.warn("Email change rejected due to invalid password verification", {
        userId: user.id,
      });
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 403 }
      );
    }

    const { error } = await supabase.auth.updateUser({
      email: parsed.data.newEmail,
    });

    if (error) {
      logger.error("Failed to initiate email change", {
        userId: user.id,
        error: error.message,
      });
      return NextResponse.json(
        { error: "Unable to initiate email change. Please try again." },
        { status: 400 }
      );
    }

    logger.info("Email change confirmation requested", { userId: user.id });

    return NextResponse.json({
      ok: true,
      pendingEmail: parsed.data.newEmail,
      message: "Confirmation link sent. Check your inbox to finalize the email change.",
    });
  } catch (err) {
    logger.error("Unexpected error in POST /api/profile/email", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
