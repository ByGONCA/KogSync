import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, getTrustedClientIpFromHeaders } from "@/lib/security";
import { hashShareToken } from "@/lib/knowledge/share-token";

const TOKEN_REGEX = /^[A-Za-z0-9_-]{24,128}$/;

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const ip = getTrustedClientIpFromHeaders(req.headers);
    const rate = await checkDistributedRateLimit(`public-share:${ip}`, 60, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { token } = await context.params;
    if (!TOKEN_REGEX.test(token)) {
      return NextResponse.json({ error: "Share link not found or expired" }, { status: 404 });
    }

    const tokenHash = hashShareToken(token);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_shared_page_by_token", {
      p_token_hash: tokenHash,
    });

    if (error) {
      logger.error("Failed to resolve shared page", { error: error.message });
      return NextResponse.json({ error: "Unable to load shared page" }, { status: 500 });
    }

    const row = Array.isArray(data) ? data[0] : data ?? null;
    if (!row) {
      return NextResponse.json({ error: "Share link not found or expired" }, { status: 404 });
    }

    return NextResponse.json(
      {
        page: {
          title: row.title,
          content: row.content,
          updated_at: row.updated_at,
          expires_at: row.expires_at,
          access_level: row.access_level,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    logger.error("Unexpected error in GET /api/share/[token]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
