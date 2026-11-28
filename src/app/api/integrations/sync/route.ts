import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import {
  isSyncSupportedProvider,
  syncWorkspaceIntegration,
} from "@/lib/integrations/sync";

const SyncRequestSchema = z.object({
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
        { error: "Only workspace owners can synchronize integrations" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations-sync:${workspace.id}`,
      20,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many sync requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = SyncRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid providerId" }, { status: 400 });
    }

    if (!isSyncSupportedProvider(parsed.data.providerId)) {
      return NextResponse.json(
        { error: `Synchronization is not supported for ${parsed.data.providerId}` },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const outcome = await syncWorkspaceIntegration({
      supabase,
      workspaceId: workspace.id,
      providerId: parsed.data.providerId,
      userId: membership.user_id,
    });

    return NextResponse.json(outcome, {
      status: outcome.ok ? 200 : outcome.statusCode || 422,
    });
  } catch (err) {
    logger.error("Unexpected error in POST /api/integrations/sync", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
