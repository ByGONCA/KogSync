import { NextResponse } from "next/server";
import type { Database } from "@/types/database";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import {
  ALL_PERMISSION_KEYS,
  getWorkspaceAccessContext,
  hasPermission,
} from "@/lib/rbac";

const PermissionEnum = z.enum(ALL_PERMISSION_KEYS as [string, ...string[]]);

const RoleActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_role"),
    name: z.string().trim().min(1).max(48),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#71717a"),
    position: z.number().int().min(0).max(1000).default(0),
    permissions: z.array(PermissionEnum).max(50).default([]),
    isDefault: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("update_role"),
    roleId: z.string().uuid(),
    name: z.string().trim().min(1).max(48).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    position: z.number().int().min(0).max(1000).optional(),
    permissions: z.array(PermissionEnum).max(50).optional(),
    isDefault: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("delete_role"),
    roleId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("assign_member_roles"),
    userId: z.string().uuid(),
    roleIds: z.array(z.string().uuid()).max(30),
  }),
]);

export async function GET() {
  try {
    const access = await getWorkspaceAccessContext();
    if (!access.workspace || !access.membership) {
      return NextResponse.json(
        { error: access.error === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: access.error === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `workspace:roles:get:${access.membership.user_id}`,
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
    const [rolesRes, membersRes, memberRolesRes] = await Promise.all([
      supabase
        .from("workspace_roles")
        .select("id, workspace_id, name, color, position, permissions, is_default, created_at, updated_at")
        .eq("workspace_id", access.workspace.id)
        .order("position", { ascending: true })
        .limit(100),
      supabase
        .from("workspace_memberships")
        .select("id, user_id, role, created_at")
        .eq("workspace_id", access.workspace.id)
        .order("created_at", { ascending: true })
        .limit(100),
      supabase
        .from("workspace_member_roles")
        .select("user_id, role_id")
        .eq("workspace_id", access.workspace.id)
        .limit(500),
    ]);

    if (rolesRes.error || membersRes.error || memberRolesRes.error) {
      logger.error("Failed to fetch workspace roles", {
        rolesErr: rolesRes.error?.message,
        membersErr: membersRes.error?.message,
        mrErr: memberRolesRes.error?.message,
      });
      return NextResponse.json({ error: "Failed to load roles" }, { status: 500 });
    }

    return NextResponse.json({
      roles: rolesRes.data ?? [],
      members: membersRes.data ?? [],
      memberRoles: memberRolesRes.data ?? [],
      canManageRoles: hasPermission(access, "manage:roles"),
    });
  } catch (err) {
    logger.error("Unexpected error in GET /api/workspace/roles", {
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

    const access = await getWorkspaceAccessContext();
    if (!access.workspace || !access.membership) {
      return NextResponse.json(
        { error: access.error === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: access.error === "Unauthorized" ? 401 : 404 }
      );
    }

    if (!hasPermission(access, "manage:roles")) {
      return NextResponse.json(
        { error: "Missing permission to manage workspace roles" },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `workspace-roles:${access.workspace.id}:${access.membership.user_id}`,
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
    const parsed = RoleActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid role payload" }, { status: 400 });
    }

    const supabase = await createClient();
    const wsId = access.workspace.id;
    const payload = parsed.data;

    if (
      !access.isOwner &&
      (payload.action === "create_role" || payload.action === "update_role") &&
      payload.permissions
    ) {
      const unauthorizedPerm = payload.permissions.find((p) => !access.permissions.has(p));
      if (unauthorizedPerm) {
        return NextResponse.json(
          { error: "Cannot grant permissions you do not hold" },
          { status: 403 }
        );
      }
    }

    if (payload.action === "create_role") {
      const { data, error } = await supabase
        .from("workspace_roles")
        .insert({
          workspace_id: wsId,
          name: payload.name,
          color: payload.color,
          position: payload.position,
          permissions: payload.permissions,
          is_default: payload.isDefault,
        })
        .select("id, workspace_id, name, color, position, permissions, is_default, created_at, updated_at")
        .single();

      if (error) {
        logger.error("Failed to create workspace role", { error: error.message });
        return NextResponse.json(
          { error: error.code === "23505" ? "Role name already exists" : "Failed to create role" },
          { status: error.code === "23505" ? 409 : 500 }
        );
      }
      return NextResponse.json({ role: data }, { status: 201 });
    }

    if (payload.action === "update_role") {
      if (!access.isOwner) {
        const { data: existingRole } = await supabase
          .from("workspace_roles")
          .select("id, permissions")
          .eq("id", payload.roleId)
          .eq("workspace_id", wsId)
          .maybeSingle();
        if (!existingRole) {
          return NextResponse.json({ error: "Role not found" }, { status: 404 });
        }
        const existingPerms = Array.isArray(existingRole.permissions)
          ? existingRole.permissions.filter((p): p is string => typeof p === "string")
          : [];
        if (existingPerms.some((p) => !access.permissions.has(p))) {
          return NextResponse.json(
            { error: "Cannot modify a role with permissions you do not hold" },
            { status: 403 }
          );
        }
      }

      const updates: Database["public"]["Tables"]["workspace_roles"]["Update"] = {
        updated_at: new Date().toISOString(),
      };
      if (payload.name !== undefined) updates.name = payload.name;
      if (payload.color !== undefined) updates.color = payload.color;
      if (payload.position !== undefined) updates.position = payload.position;
      if (payload.permissions !== undefined) updates.permissions = payload.permissions;
      if (payload.isDefault !== undefined) updates.is_default = payload.isDefault;

      const { data, error } = await supabase
        .from("workspace_roles")
        .update(updates)
        .eq("id", payload.roleId)
        .eq("workspace_id", wsId)
        .select("id, workspace_id, name, color, position, permissions, is_default, created_at, updated_at")
        .maybeSingle();

      if (error) {
        logger.error("Failed to update workspace role", { error: error.message });
        return NextResponse.json({ error: "Failed to update role" }, { status: 500 });
      }
      if (!data) {
        return NextResponse.json({ error: "Role not found" }, { status: 404 });
      }
      return NextResponse.json({ role: data });
    }

    if (payload.action === "delete_role") {
      if (!access.isOwner) {
        const { data: existingRole } = await supabase
          .from("workspace_roles")
          .select("id, permissions")
          .eq("id", payload.roleId)
          .eq("workspace_id", wsId)
          .maybeSingle();
        if (existingRole) {
          const existingPerms = Array.isArray(existingRole.permissions)
            ? existingRole.permissions.filter((p): p is string => typeof p === "string")
            : [];
          if (existingPerms.some((p) => !access.permissions.has(p))) {
            return NextResponse.json(
              { error: "Cannot delete a role with permissions you do not hold" },
              { status: 403 }
            );
          }
        }
      }

      const { error } = await supabase
        .from("workspace_roles")
        .delete()
        .eq("id", payload.roleId)
        .eq("workspace_id", wsId);

      if (error) {
        logger.error("Failed to delete workspace role", { error: error.message });
        return NextResponse.json({ error: "Failed to delete role" }, { status: 500 });
      }
      return NextResponse.json({ ok: true });
    }

    // assign_member_roles: pre-validate target member & roles belong to this workspace before mutating
    const uniqueIds = Array.from(new Set(payload.roleIds));
    const [memberCheck, rolesCheck] = await Promise.all([
      supabase
        .from("workspace_memberships")
        .select("user_id")
        .eq("workspace_id", wsId)
        .eq("user_id", payload.userId)
        .maybeSingle(),
      uniqueIds.length > 0
        ? supabase
            .from("workspace_roles")
            .select("id, permissions")
            .eq("workspace_id", wsId)
            .in("id", uniqueIds)
        : Promise.resolve({ data: [] as Array<{ id: string; permissions: unknown }>, error: null }),
    ]);

    if (memberCheck.error || !memberCheck.data) {
      return NextResponse.json(
        { error: "Target user is not a member of this workspace" },
        { status: 404 }
      );
    }

    if (rolesCheck.error || (rolesCheck.data?.length ?? 0) !== uniqueIds.length) {
      return NextResponse.json(
        { error: "One or more roleIds do not belong to this workspace" },
        { status: 400 }
      );
    }

    if (!access.isOwner && rolesCheck.data) {
      for (const roleRow of rolesCheck.data) {
        const rolePerms = Array.isArray(roleRow.permissions)
          ? roleRow.permissions.filter((p): p is string => typeof p === "string")
          : [];
        if (rolePerms.some((p) => !access.permissions.has(p))) {
          return NextResponse.json(
            { error: "Cannot assign a role with permissions you do not hold" },
            { status: 403 }
          );
        }
      }
    }

    const { error: delErr } = await supabase
      .from("workspace_member_roles")
      .delete()
      .eq("workspace_id", wsId)
      .eq("user_id", payload.userId);

    if (delErr) {
      logger.error("Failed to clear member roles", { error: delErr.message });
      return NextResponse.json({ error: "Failed to update member roles" }, { status: 500 });
    }

    if (uniqueIds.length > 0) {
      const { error: insErr } = await supabase.from("workspace_member_roles").insert(
        uniqueIds.map((roleId) => ({
          workspace_id: wsId,
          user_id: payload.userId,
          role_id: roleId,
          assigned_by: access.membership!.user_id,
        }))
      );
      if (insErr) {
        logger.error("Failed to assign member roles", { error: insErr.message });
        return NextResponse.json({ error: "Failed to assign member roles" }, { status: 500 });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("Unexpected error in POST /api/workspace/roles", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
