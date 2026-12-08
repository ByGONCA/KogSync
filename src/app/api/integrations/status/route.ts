import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { checkDistributedRateLimit } from "@/lib/security";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rate = await checkDistributedRateLimit(
    `integrations:status:get:${user.id}`,
    120,
    60 * 1000
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const encryptionReady = Boolean(
    process.env.KOGSYNC_ENCRYPTION_KEY || process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY
  );

  return NextResponse.json({ encryptionReady });
}
