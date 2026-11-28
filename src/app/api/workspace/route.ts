import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";

const UpdateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(60),
});

export async function PATCH(req: Request) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership?.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can update workspace settings" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(`workspace-update:${workspace.id}`, 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many workspace update requests. Please wait." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateWorkspaceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Workspace name must be 2–60 characters" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: updated, error } = await supabase
      .from("workspaces")
      .update({
        name: parsed.data.name,
        updated_at: new Date().toISOString(),
      })
      .eq("id", workspace.id)
      .select("id, name, slug, created_at, updated_at")
      .single();

    if (error || !updated) {
      logger.error("Failed to update workspace", { error: error?.message });
      return NextResponse.json(
        { error: "Failed to update workspace" },
        { status: 500 }
      );
    }

    return NextResponse.json({ workspace: updated });
  } catch (err) {
    logger.error("Unexpected error in PATCH /api/workspace", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
