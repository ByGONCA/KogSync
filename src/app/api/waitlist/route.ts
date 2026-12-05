import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  checkDistributedRateLimit,
  getTrustedClientIpFromHeaders,
  verifyTurnstileToken,
} from "@/lib/security";
import { logger } from "@/lib/logger";

const waitlistSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3, "Please enter a valid email address.")
    .max(254, "Email address is too long.")
    .email("Please enter a valid email address."),
  name: z
    .string()
    .trim()
    .max(100, "Name must be 100 characters or fewer.")
    .optional()
    .or(z.literal("")),
  website: z.string().max(100).optional().or(z.literal("")),
  turnstileToken: z.string().max(4096).optional(),
});

type WaitlistRpcResult = {
  data: Array<{ status: string }> | null;
  error: { message: string } | null;
};

export async function POST(request: NextRequest) {
  const clientIp = getTrustedClientIpFromHeaders(request.headers);

  const rateLimit = await checkDistributedRateLimit(
    `waitlist:${clientIp}`,
    5,
    10 * 60 * 1000
  );
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "Too many requests. Please wait a few minutes and try again.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 }
    );
  }

  const parsed = waitlistSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Please enter a valid email address.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  // Honeypot check: reject automated bot submissions without pretending success
  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    logger.security("Waitlist honeypot triggered", { clientIp });
    return NextResponse.json({ error: "Invalid submission." }, { status: 400 });
  }

  const turnstileOk = await verifyTurnstileToken(
    parsed.data.turnstileToken ?? null,
    clientIp === "unknown" ? undefined : clientIp
  );
  if (!turnstileOk) {
    return NextResponse.json(
      { error: "Security verification failed. Please complete the challenge and retry." },
      { status: 400 }
    );
  }

  try {
    const supabase = await createClient();
    const rpcClient = supabase as unknown as {
      rpc: (fn: string, params: Record<string, unknown>) => Promise<WaitlistRpcResult>;
    };

    const { data, error } = await rpcClient.rpc("join_beta_waitlist", {
      p_email: parsed.data.email.toLowerCase(),
      p_name: parsed.data.name ? parsed.data.name : null,
      p_source: "landing",
    });

    if (error) {
      logger.error("Waitlist registration failed", { reason: error.message });
      return NextResponse.json(
        { error: "Unable to save your early-access request right now. Please try again shortly." },
        { status: 500 }
      );
    }

    const status = data?.[0]?.status;
    if (status === "already_registered") {
      return NextResponse.json(
        {
          status: "already_registered",
          message: "You are already on the early-access list. We will be in touch as Beta opens.",
        },
        { status: 200 }
      );
    }

    if (status === "created") {
      return NextResponse.json(
        {
          status: "created",
          message: "You are on the early-access list. Thank you for following KogSync.",
        },
        { status: 201 }
      );
    }

    logger.error("Waitlist RPC returned unexpected result");
    return NextResponse.json(
      { error: "Unable to confirm your request right now. Please try again." },
      { status: 500 }
    );
  } catch (err) {
    logger.error("Waitlist route error", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json(
      { error: "Unable to save your early-access request right now. Please try again shortly." },
      { status: 500 }
    );
  }
}
