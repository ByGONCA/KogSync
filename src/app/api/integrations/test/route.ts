import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { decryptToken } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { INTEGRATION_BY_ID } from "@/lib/integrations/catalog";
import { getValidIntegrationToken } from "@/lib/integrations/tokens";
import { verifyIntegrationConnection } from "@/lib/integrations/verify";

const TestSchema = z.object({
  providerId: z.string().trim().min(2).max(64),
});

export async function POST(req: Request) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can test integration connections" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations-test:${workspace.id}`,
      20,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = TestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
    }

    const item = INTEGRATION_BY_ID.get(parsed.data.providerId);
    if (!item) {
      return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
    }

    const supabase = await createClient();

    if (item.isAiProvider) {
      const { data: cred } = await supabase
        .from("workspace_ai_credentials")
        .select("encrypted_key")
        .eq("workspace_id", workspace.id)
        .eq("provider_id", item.id)
        .maybeSingle();

      if (!cred?.encrypted_key) {
        return NextResponse.json({ error: "No API key configured" }, { status: 404 });
      }

      let plainKey: string;
      try {
        plainKey = decryptToken(cred.encrypted_key);
      } catch {
        return NextResponse.json(
          {
            ok: false,
            reconnectRequired: true,
            error: "Stored API key could not be decrypted. Please re-save your key.",
          },
          { status: 422 }
        );
      }
      const result = await verifyIntegrationConnection(item.id, plainKey);
      return NextResponse.json(result, { status: result.ok ? 200 : 422 });
    }

    const tokenRes = await getValidIntegrationToken({
      supabase,
      workspaceId: workspace.id,
      providerId: item.id,
    });

    if (!tokenRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          reconnectRequired: tokenRes.reconnectRequired,
          error: tokenRes.error,
        },
        { status: tokenRes.statusCode }
      );
    }

    let plainToken = tokenRes.accessToken;
    let result = await verifyIntegrationConnection(item.id, plainToken, tokenRes.config);

    if (
      !result.ok &&
      result.reconnectRequired &&
      tokenRes.authType === "oauth2" &&
      tokenRes.hasRefreshToken
    ) {
      const refreshAttempt = await tokenRes.refresh();
      if (!refreshAttempt.ok) {
        return NextResponse.json(refreshAttempt, {
          status: refreshAttempt.reconnectRequired ? 401 : 422,
        });
      }
      plainToken = refreshAttempt.accessToken;
      result = await verifyIntegrationConnection(item.id, plainToken, tokenRes.config);
    }

    const nextStatus = result.ok
      ? "connected"
      : result.reconnectRequired
        ? "expired"
        : "error";

    const verifiedAt = new Date().toISOString();
    await supabase
      .from("workspace_integrations")
      .update({
        status: nextStatus,
        display_label: result.displayLabel ?? undefined,
        external_account_id: result.externalAccountId ?? undefined,
        last_verified_at: verifiedAt,
        last_error: result.ok ? null : (result.error || "Verification failed").slice(0, 500),
        updated_at: verifiedAt,
      })
      .eq("id", tokenRes.integrationId)
      .eq("workspace_id", workspace.id);

    return NextResponse.json(result, {
      status: result.ok ? 200 : result.reconnectRequired ? 401 : 422,
    });
  } catch (err) {
    logger.error("Unexpected error in POST /api/integrations/test", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
