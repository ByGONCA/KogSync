import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { getWorkspaceCreditSummary } from "@/lib/ai/credits";
import { logger } from "@/lib/logger";

export async function GET() {
  try {
    const { workspace, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const supabase = await createClient();
    const summary = await getWorkspaceCreditSummary(supabase, workspace.id);
    return NextResponse.json(summary);
  } catch (err) {
    logger.error("Unexpected error in GET /api/ai/credits", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
