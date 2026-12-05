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

const VerifySchema = z.object({
  factorId: z.string().min(1).max(128),
  code: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit code"),
});

const UnenrollSchema = z.object({
  factorId: z.string().min(1).max(128),
  currentPassword: z.string().min(1, "Current password is required").max(128),
});

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = await checkDistributedRateLimit(
      `profile:mfa:get:${user.id}`,
      120,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) {
      logger.error("Failed to list MFA factors", { error: error.message });
      return NextResponse.json({ error: "Failed to load MFA factors" }, { status: 500 });
    }

    const totp = (data?.totp ?? []).map((f) => ({
      id: f.id,
      friendly_name: f.friendly_name ?? "Authenticator App",
      status: f.status,
      created_at: f.created_at,
    }));

    return NextResponse.json({ totp });
  } catch (err) {
    logger.error("Unexpected error in GET /api/profile/mfa", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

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

    const rate = await checkDistributedRateLimit(`mfa-enroll:${user.id}`, 10, 15 * 60 * 1000, {
      failClosedInProd: true,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const aal = await requireAal2IfEnrolled(supabase);
    if (!aal.ok) {
      return NextResponse.json({ error: aal.error }, { status: 403 });
    }

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Authenticator (${new Date().toLocaleDateString()})`,
    });

    if (error || !data) {
      logger.error("Failed to enroll MFA factor", { error: error?.message });
      return NextResponse.json(
        { error: "Could not start authenticator setup" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      id: data.id,
      qr_code: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    });
  } catch (err) {
    logger.error("Unexpected error in POST /api/profile/mfa", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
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

    const rate = await checkDistributedRateLimit(`mfa-verify:${user.id}`, 10, 15 * 60 * 1000, {
      failClosedInProd: true,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many verification attempts. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = VerifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid verification code" },
        { status: 400 }
      );
    }

    const { error } = await supabase.auth.mfa.challengeAndVerify({
      factorId: parsed.data.factorId,
      code: parsed.data.code,
    });

    if (error) {
      logger.warn("MFA verification failed", { userId: user.id, error: error.message });
      return NextResponse.json({ error: "Invalid verification code." }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in PUT /api/profile/mfa", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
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

    const rate = await checkDistributedRateLimit(`mfa-unenroll:${user.id}`, 5, 15 * 60 * 1000, {
      failClosedInProd: true,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many attempts. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const aal = await requireAal2IfEnrolled(supabase);
    if (!aal.ok) {
      return NextResponse.json({ error: aal.error }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const parsed = UnenrollSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request" },
        { status: 400 }
      );
    }

    const passwordValid = await verifyCurrentPassword(user.email, parsed.data.currentPassword);
    if (!passwordValid) {
      logger.warn("MFA removal rejected due to invalid password verification", {
        userId: user.id,
      });
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 403 }
      );
    }

    const { error } = await supabase.auth.mfa.unenroll({
      factorId: parsed.data.factorId,
    });

    if (error) {
      logger.error("Failed to unenroll MFA factor", { userId: user.id, error: error.message });
      return NextResponse.json({ error: "Unable to remove MFA factor." }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/profile/mfa", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
