import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { IntegrationApiError } from "@/lib/integrations/http";
import { getValidIntegrationToken } from "@/lib/integrations/tokens";
import {
  postDiscordMessage,
  postSlackMessage,
} from "@/lib/integrations/providers/communication";
import { dispatchWebhookEvent } from "@/lib/integrations/providers/automation";
import {
  createGitHubIssue,
  createJiraIssue,
  createLinearIssue,
} from "@/lib/integrations/providers/engineering";

const ActionRequestSchema = z.object({
  providerId: z.enum(["slack", "discord", "webhooks", "zapier", "github", "linear", "jira"]),
  action: z.enum(["post_message", "dispatch_event", "create_issue"]),
  targetId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.:/-]{1,128}$/, "Invalid target identifier")
    .optional(),
  title: z.string().trim().min(1).max(250).optional(),
  message: z.string().trim().min(1).max(3000),
  eventName: z
    .string()
    .trim()
    .regex(/^[a-z0-9_.-]{2,64}$/i, "Invalid event name")
    .default("kogsync.workspace.digest"),
  metadata: z
    .record(z.string().min(1).max(40), z.union([z.string().max(500), z.number(), z.boolean()]))
    .refine((rec) => Object.keys(rec).length <= 12, "Too many metadata fields")
    .optional(),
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
        { error: "Only workspace owners can trigger integration actions" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations-action:${workspace.id}`,
      30,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = ActionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid action payload" },
        { status: 400 }
      );
    }

    const { providerId, action, targetId, title, message, eventName, metadata } = parsed.data;
    const supabase = await createClient();
    const tokenRes = await getValidIntegrationToken({
      supabase,
      workspaceId: workspace.id,
      providerId,
    });

    if (!tokenRes.ok) {
      return NextResponse.json(
        { ok: false, reconnectRequired: tokenRes.reconnectRequired, error: tokenRes.error },
        { status: tokenRes.statusCode }
      );
    }

    const executeAction = async (accessToken: string) => {
      if (providerId === "slack" && action === "post_message") {
        if (!targetId) {
          return {
            status: 400,
            payload: { ok: false, error: "targetId (Slack channel ID) is required." },
          };
        }
        const out = await postSlackMessage({ accessToken, channelId: targetId, text: message });
        return { status: 200, payload: { ok: true, providerId, result: out } };
      }

      if (providerId === "discord" && action === "post_message") {
        if (!targetId) {
          return {
            status: 400,
            payload: { ok: false, error: "targetId (Discord channel ID) is required." },
          };
        }
        const out = await postDiscordMessage({
          accessToken,
          authType: tokenRes.authType,
          channelId: targetId,
          content: message,
        });
        return { status: 200, payload: { ok: true, providerId, result: out } };
      }

      if ((providerId === "webhooks" || providerId === "zapier") && action === "dispatch_event") {
        const out = await dispatchWebhookEvent({
          providerId,
          webhookUrl: tokenRes.config.webhookUrl || "",
          signingSecret: accessToken,
          event: eventName,
          workspaceId: workspace.id,
          data: { message, ...(metadata ?? {}) },
        });
        return { status: 200, payload: { ok: true, providerId, result: out } };
      }

      if (action === "create_issue") {
        const issueTitle = title || message.slice(0, 120);
        if (providerId === "github") {
          const repo = targetId || (tokenRes.config.repos || "").split(",")[0]?.trim() || "";
          if (!repo) {
            return {
              status: 400,
              payload: { ok: false, error: "targetId (owner/repo) is required for GitHub." },
            };
          }
          const out = await createGitHubIssue({ accessToken, repo, title: issueTitle, body: message });
          return { status: 200, payload: { ok: true, providerId, result: out } };
        }
        if (providerId === "linear") {
          if (!targetId) {
            return {
              status: 400,
              payload: { ok: false, error: "targetId (Linear teamId) is required." },
            };
          }
          const out = await createLinearIssue({
            accessToken,
            authType: tokenRes.authType,
            teamId: targetId,
            title: issueTitle,
            description: message,
          });
          return { status: 200, payload: { ok: true, providerId, result: out } };
        }
        if (providerId === "jira") {
          const [cloudId, projectKey] = (targetId || "").split(":");
          if (!cloudId || !projectKey) {
            return {
              status: 400,
              payload: {
                ok: false,
                error: "targetId (cloudId:projectKey) is required for Jira.",
              },
            };
          }
          const out = await createJiraIssue({
            accessToken,
            cloudId,
            projectKey,
            summary: issueTitle,
            description: message,
          });
          return { status: 200, payload: { ok: true, providerId, result: out } };
        }
      }

      return {
        status: 400,
        payload: { ok: false, error: `Action ${action} is not supported for ${providerId}.` },
      };
    };

    try {
      const outcome = await executeAction(tokenRes.accessToken);
      return NextResponse.json(outcome.payload, { status: outcome.status });
    } catch (err) {
      let finalErr: unknown = err;
      if (
        err instanceof IntegrationApiError &&
        err.reconnectRequired &&
        tokenRes.authType === "oauth2" &&
        tokenRes.hasRefreshToken
      ) {
        const refreshed = await tokenRes.refresh();
        if (refreshed.ok) {
          try {
            const retryOutcome = await executeAction(refreshed.accessToken);
            return NextResponse.json(retryOutcome.payload, { status: retryOutcome.status });
          } catch (retryErr) {
            finalErr = retryErr;
          }
        }
      }
      if (finalErr instanceof IntegrationApiError) {
        return NextResponse.json(
          {
            ok: false,
            reconnectRequired: finalErr.reconnectRequired,
            permissionDenied: finalErr.permissionDenied,
            error: finalErr.message,
          },
          { status: finalErr.status }
        );
      }
      throw finalErr;
    }
  } catch (err) {
    logger.error("Unexpected error in POST /api/integrations/actions", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
