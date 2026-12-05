import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import {
  canAccessTarget,
  FINANCE_PROVIDER_IDS,
  FINANCE_TAB_TARGETS,
  getWorkspaceAccessContext,
  hasPermission,
  VISIBILITY_MODULE_TARGETS,
} from "@/lib/rbac";

const UpsertVisibilityRuleSchema = z.object({
  targetType: z.enum(["module", "integration", "finance_tab", "widget"]),
  targetKey: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/),
  mode: z.enum(["all_members", "restricted"]),
  allowedRoleIds: z.array(z.string().uuid()).max(50).default([]),
  deniedRoleIds: z.array(z.string().uuid()).max(50).default([]),
  allowedUserIds: z.array(z.string().uuid()).max(100).default([]),
  deniedUserIds: z.array(z.string().uuid()).max(100).default([]),
});

export async function GET() {
  try {
    const access = await getWorkspaceAccessContext({ includeOwnerRules: true });
    if (!access.workspace || !access.membership) {
      return NextResponse.json(
        { error: access.error === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: access.error === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `workspace:visibility:get:${access.membership.user_id}`,
      120,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const visibleModules: Record<string, boolean> = {};
    for (const mod of VISIBILITY_MODULE_TARGETS) {
      visibleModules[mod.key] = canAccessTarget(access, "module", mod.key);
    }

    const visibleIntegrations: Record<string, boolean> = {};
    for (const pid of FINANCE_PROVIDER_IDS) {
      visibleIntegrations[pid] = canAccessTarget(access, "integration", pid);
    }

    const visibleFinanceTabs: Record<string, boolean> = {};
    for (const tab of FINANCE_TAB_TARGETS) {
      visibleFinanceTabs[tab.key] = canAccessTarget(access, "finance_tab", tab.key);
    }

    return NextResponse.json(
      {
        isOwner: access.isOwner,
        permissions: Array.from(access.permissions),
        rules: hasPermission(access, "manage:roles") ? access.rules : [],
        resolved: {
          modules: visibleModules,
          integrations: visibleIntegrations,
          financeTabs: visibleFinanceTabs,
        },
      },
      { headers: { "Cache-Control": "private, max-age=15, stale-while-revalidate=30" } }
    );
  } catch (err) {
    logger.error("Unexpected error in GET /api/workspace/visibility", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const access = await getWorkspaceAccessContext();
    if (!access.workspace || !access.membership) {
      return NextResponse.json(
        { error: access.error === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: access.error === "Unauthorized" ? 401 : 404 }
      );
    }

    if (!hasPermission(access, "manage:roles")) {
      return NextResponse.json(
        { error: "Missing permission to manage visibility rules" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `workspace-visibility:${access.workspace.id}:${access.membership.user_id}`,
      60,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = UpsertVisibilityRuleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid visibility rule payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const roleIdsToCheck = Array.from(
      new Set([...parsed.data.allowedRoleIds, ...parsed.data.deniedRoleIds])
    );
    const userIdsToCheck = Array.from(
      new Set([...parsed.data.allowedUserIds, ...parsed.data.deniedUserIds])
    );

    const [rolesCheck, usersCheck] = await Promise.all([
      roleIdsToCheck.length > 0
        ? supabase
            .from("workspace_roles")
            .select("id")
            .eq("workspace_id", access.workspace.id)
            .in("id", roleIdsToCheck)
        : Promise.resolve({ data: [], error: null }),
      userIdsToCheck.length > 0
        ? supabase
            .from("workspace_memberships")
            .select("user_id")
            .eq("workspace_id", access.workspace.id)
            .in("user_id", userIdsToCheck)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (rolesCheck.error || (rolesCheck.data?.length ?? 0) !== roleIdsToCheck.length) {
      return NextResponse.json(
        { error: "One or more role IDs do not belong to this workspace" },
        { status: 400 }
      );
    }
    if (usersCheck.error || (usersCheck.data?.length ?? 0) !== userIdsToCheck.length) {
      return NextResponse.json(
        { error: "One or more user IDs do not belong to this workspace" },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("workspace_visibility_rules")
      .upsert(
        {
          workspace_id: access.workspace.id,
          target_type: parsed.data.targetType,
          target_key: parsed.data.targetKey,
          mode: parsed.data.mode,
          allowed_role_ids: parsed.data.allowedRoleIds,
          denied_role_ids: parsed.data.deniedRoleIds,
          allowed_user_ids: parsed.data.allowedUserIds,
          denied_user_ids: parsed.data.deniedUserIds,
          updated_by: access.membership.user_id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,target_type,target_key" }
      )
      .select(
        "id, workspace_id, target_type, target_key, mode, allowed_role_ids, denied_role_ids, allowed_user_ids, denied_user_ids, updated_by, created_at, updated_at"
      )
      .single();

    if (error) {
      logger.error("Failed to upsert visibility rule", { error: error.message });
      return NextResponse.json({ error: "Failed to save visibility rule" }, { status: 500 });
    }

    return NextResponse.json({ rule: data });
  } catch (err) {
    logger.error("Unexpected error in PUT /api/workspace/visibility", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
