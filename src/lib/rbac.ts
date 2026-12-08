import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace, type UserWorkspaceContext } from "@/lib/workspace";
import type {
  Workspace,
  WorkspaceMembership,
  WorkspaceVisibilityRuleRow,
} from "@/types/database";
import {
  ALL_PERMISSION_KEYS,
  evaluateTargetAccess,
  extractRolePermissions,
  type VisibilityTargetType,
} from "./rbac-shared";

export * from "./rbac-shared";

export interface ResolvedWorkspaceAccess {
  workspace: Workspace | null;
  membership: WorkspaceMembership | null;
  isOwner: boolean;
  permissions: Set<string>;
  roleIds: string[];
  rules: WorkspaceVisibilityRuleRow[];
  error?: string;
}

const getWorkspaceAccessContextCached = cache(
  async (includeOwnerRules: boolean): Promise<ResolvedWorkspaceAccess> => {
    const { workspace, membership, error } = await getCurrentUserWorkspace();
    return resolveWorkspaceAccess({ workspace, membership, error }, includeOwnerRules);
  }
);

async function resolveWorkspaceAccess(
  ctx: UserWorkspaceContext,
  includeOwnerRules: boolean
): Promise<ResolvedWorkspaceAccess> {
  const { workspace, membership, error } = ctx;
    if (!workspace || !membership) {
      return {
        workspace,
        membership,
        isOwner: false,
        permissions: new Set(),
        roleIds: [],
        rules: [],
        error,
      };
    }

    const isOwner = membership.role === "owner";
    // Owners bypass all role/visibility restrictions; skip 3 DB queries unless rules are explicitly requested.
    if (isOwner && !includeOwnerRules) {
      return {
        workspace,
        membership,
        isOwner: true,
        permissions: new Set(ALL_PERMISSION_KEYS),
        roleIds: [],
        rules: [],
      };
    }

    const supabase = await createClient();

    const [rolesRes, memberRolesRes, rulesRes] = await Promise.all([
      supabase
        .from("workspace_roles")
        .select("id, workspace_id, name, color, position, permissions, is_default, created_at, updated_at")
        .eq("workspace_id", workspace.id)
        .order("position", { ascending: true })
        .limit(100),
      supabase
        .from("workspace_member_roles")
        .select("role_id")
        .eq("workspace_id", workspace.id)
        .eq("user_id", membership.user_id)
        .limit(100),
      supabase
        .from("workspace_visibility_rules")
        .select(
          "id, workspace_id, target_type, target_key, mode, allowed_role_ids, denied_role_ids, allowed_user_ids, denied_user_ids, updated_by, created_at, updated_at"
        )
        .eq("workspace_id", workspace.id)
        .limit(200),
    ]);

    if (rolesRes.error || memberRolesRes.error || rulesRes.error) {
      return {
        workspace: null,
        membership: null,
        isOwner: false,
        permissions: new Set(),
        roleIds: [],
        rules: [],
        error: "Failed to load workspace permissions",
      };
    }

    const allRoles = rolesRes.data ?? [];
    const assignedIds = new Set((memberRolesRes.data ?? []).map((r) => r.role_id));
    const activeRoles = allRoles.filter((r) => assignedIds.has(r.id) || r.is_default);
    const roleIds = activeRoles.map((r) => r.id);
    const permissions = isOwner ? new Set(ALL_PERMISSION_KEYS) : extractRolePermissions(activeRoles);

    return {
      workspace,
      membership,
      isOwner,
      permissions,
      roleIds,
      rules: rulesRes.data ?? [],
    };
}

export async function getWorkspaceAccessContext(options?: {
  includeOwnerRules?: boolean;
  workspaceContext?: UserWorkspaceContext;
}): Promise<ResolvedWorkspaceAccess> {
  if (options?.workspaceContext) {
    return resolveWorkspaceAccess(options.workspaceContext, Boolean(options.includeOwnerRules));
  }
  return getWorkspaceAccessContextCached(Boolean(options?.includeOwnerRules));
}

export function canAccessTarget(
  ctx: ResolvedWorkspaceAccess,
  targetType: VisibilityTargetType,
  targetKey: string
): boolean {
  if (!ctx.workspace || !ctx.membership) return false;
  const rule = ctx.rules.find(
    (r) => r.target_type === targetType && r.target_key === targetKey
  );
  return evaluateTargetAccess({
    isOwner: ctx.isOwner,
    userId: ctx.membership.user_id,
    userRoleIds: ctx.roleIds,
    rule,
  });
}

export function hasPermission(ctx: ResolvedWorkspaceAccess, perm: string): boolean {
  if (ctx.isOwner) return true;
  return ctx.permissions.has(perm);
}
