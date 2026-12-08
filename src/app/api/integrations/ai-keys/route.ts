import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { encryptToken } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { invalidateModelCache } from "@/lib/ai/models";
import { AI_PROVIDER_IDS } from "@/lib/ai/types";

const ProviderIdSchema = z.enum(AI_PROVIDER_IDS);

const SaveKeySchema = z.object({
  providerId: ProviderIdSchema,
  apiKey: z
    .string()
    .trim()
    .min(8, "API key is too short")
    .max(300)
    .regex(/^[\x21-\x7E]+$/, "API key contains invalid characters"),
});

const DeleteKeySchema = z.object({
  providerId: ProviderIdSchema,
});

function maskKey(raw: string): string {
  if (raw.length < 16) return "••••";
  return `${raw.slice(0, 5)}••••${raw.slice(-4)}`;
}

export async function GET() {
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
        { error: "Only workspace owners can view AI provider keys" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `integrations:ai-keys:get:${membership.user_id}`,
      120,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("workspace_ai_credentials")
      .select("provider_id, key_hint, updated_at")
      .eq("workspace_id", workspace.id)
      .limit(20);

    if (error) {
      logger.error("Failed to fetch AI credential metadata", { error: error.message });
      return NextResponse.json({ error: "Failed to load AI keys" }, { status: 500 });
    }

    const keys: Record<string, { masked: string; updatedAt: string }> = {};
    for (const row of data ?? []) {
      keys[row.provider_id] = {
        masked: row.key_hint,
        updatedAt: row.updated_at,
      };
    }

    return NextResponse.json({ keys });
  } catch (err) {
    logger.error("Unexpected error in GET /api/integrations/ai-keys", {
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

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can manage AI provider keys" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(`ai-keys:${workspace.id}`, 20, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = SaveKeySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid API key" },
        { status: 400 }
      );
    }

    const encrypted = encryptToken(parsed.data.apiKey);
    const masked = maskKey(parsed.data.apiKey);
    const now = new Date().toISOString();

    const supabase = await createClient();
    const { error } = await supabase.from("workspace_ai_credentials").upsert(
      {
        workspace_id: workspace.id,
        updated_by: membership.user_id,
        provider_id: parsed.data.providerId,
        encrypted_key: encrypted,
        key_hint: masked,
        updated_at: now,
      },
      { onConflict: "workspace_id,provider_id" }
    );

    if (error) {
      logger.error("Failed to save AI provider key", { error: error.message });
      return NextResponse.json({ error: "Failed to save API key" }, { status: 500 });
    }

    invalidateModelCache(workspace.id, parsed.data.providerId);

    return NextResponse.json({
      providerId: parsed.data.providerId,
      masked,
      updatedAt: now,
    });
  } catch (err) {
    logger.error("Unexpected error in POST /api/integrations/ai-keys", {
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

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can remove AI provider keys" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(`ai-keys:${workspace.id}`, 20, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = DeleteKeySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from("workspace_ai_credentials")
      .delete()
      .eq("workspace_id", workspace.id)
      .eq("provider_id", parsed.data.providerId);

    if (error) {
      logger.error("Failed to remove AI provider key", { error: error.message });
      return NextResponse.json({ error: "Failed to remove API key" }, { status: 500 });
    }

    invalidateModelCache(workspace.id, parsed.data.providerId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in DELETE /api/integrations/ai-keys", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
