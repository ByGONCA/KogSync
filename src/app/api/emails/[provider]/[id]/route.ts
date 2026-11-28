import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { IntegrationApiError } from "@/lib/integrations/http";
import { getValidIntegrationToken } from "@/lib/integrations/tokens";
import {
  fetchGmailThreadDetail,
  performGmailThreadAction,
} from "@/lib/integrations/providers/google";
import {
  fetchOutlookMessageDetail,
  performOutlookMessageAction,
} from "@/lib/integrations/providers/microsoft";

const ParamsSchema = z.object({
  provider: z.enum(["gmail", "outlook"]),
  id: z.string().trim().min(1).max(256).regex(/^[A-Za-z0-9_=-]+$/),
});

const PatchActionSchema = z.object({
  action: z.enum(["mark_read", "mark_unread", "star", "unstar", "archive", "trash"]),
});

async function withAutoRefresh<T>(
  tokenRes: Extract<Awaited<ReturnType<typeof getValidIntegrationToken>>, { ok: true }>,
  fn: (accessToken: string) => Promise<T>
): Promise<T> {
  try {
    return await fn(tokenRes.accessToken);
  } catch (err) {
    if (err instanceof IntegrationApiError && err.reconnectRequired && tokenRes.hasRefreshToken) {
      const refreshed = await tokenRes.refresh();
      if (refreshed.ok) {
        return await fn(refreshed.accessToken);
      }
    }
    throw err;
  }
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ provider: string; id: string }> }
) {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can read connected emails" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `emails-detail:${workspace.id}`,
      120,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const rawParams = await context.params;
    const parsed = ParamsSchema.safeParse(rawParams);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid email identifier" }, { status: 400 });
    }

    const { provider, id } = parsed.data;
    const supabase = await createClient();
    const tokenRes = await getValidIntegrationToken({
      supabase,
      workspaceId: workspace.id,
      providerId: provider,
    });

    if (!tokenRes.ok) {
      return NextResponse.json(
        { reconnectRequired: tokenRes.reconnectRequired, error: tokenRes.error },
        { status: tokenRes.statusCode }
      );
    }

    const messages = await withAutoRefresh(tokenRes, (accessToken) =>
      provider === "gmail"
        ? fetchGmailThreadDetail({ accessToken, threadId: id })
        : fetchOutlookMessageDetail({ accessToken, messageId: id })
    );

    return NextResponse.json({ messages });
  } catch (err) {
    if (err instanceof IntegrationApiError) {
      return NextResponse.json(
        {
          reconnectRequired: err.reconnectRequired,
          rateLimited: err.rateLimited,
          error: err.message,
        },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
      );
    }
    logger.error("Unexpected error in GET /api/emails/[provider]/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ provider: string; id: string }> }
) {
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
        { error: "Only workspace owners can modify emails" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `emails-action:${workspace.id}`,
      120,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const rawParams = await context.params;
    const parsedParams = ParamsSchema.safeParse(rawParams);
    if (!parsedParams.success) {
      return NextResponse.json({ error: "Invalid email identifier" }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsedBody = PatchActionSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json({ error: "Invalid email action" }, { status: 400 });
    }

    const { provider, id } = parsedParams.data;
    const { action } = parsedBody.data;
    const supabase = await createClient();
    const tokenRes = await getValidIntegrationToken({
      supabase,
      workspaceId: workspace.id,
      providerId: provider,
    });

    if (!tokenRes.ok) {
      return NextResponse.json(
        { reconnectRequired: tokenRes.reconnectRequired, error: tokenRes.error },
        { status: tokenRes.statusCode }
      );
    }

    await withAutoRefresh(tokenRes, (accessToken) =>
      provider === "gmail"
        ? performGmailThreadAction({ accessToken, threadId: id, action })
        : performOutlookMessageAction({ accessToken, messageId: id, action })
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof IntegrationApiError) {
      return NextResponse.json(
        {
          ok: false,
          reconnectRequired: err.reconnectRequired,
          permissionDenied: err.permissionDenied,
          rateLimited: err.rateLimited,
          error: err.message,
        },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
      );
    }
    logger.error("Unexpected error in PATCH /api/emails/[provider]/[id]", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
