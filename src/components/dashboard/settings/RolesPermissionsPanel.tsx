"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Eye, Lock, Plus, Shield, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShimmerSkeleton } from "@/components/motion";
import {
  FINANCE_PROVIDER_IDS,
  FINANCE_TAB_TARGETS,
  VISIBILITY_MODULE_TARGETS,
  WORKSPACE_PERMISSION_GROUPS,
} from "@/lib/rbac-shared";

interface WorkspaceRoleItem {
  id: string;
  name: string;
  color: string;
  position: number;
  permissions: string[];
  is_default: boolean;
}

interface WorkspaceMemberItem {
  id: string;
  user_id: string;
  role: string;
}

interface MemberRoleLink {
  user_id: string;
  role_id: string;
}

interface VisibilityRuleItem {
  id?: string;
  target_type: "module" | "integration" | "finance_tab" | "widget";
  target_key: string;
  mode: "all_members" | "restricted";
  allowed_role_ids: string[];
  denied_role_ids: string[];
  allowed_user_ids: string[];
  denied_user_ids: string[];
}

const ROLE_COLORS = [
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#f59e0b",
  "#ec4899",
  "#14b8a6",
  "#71717a",
];

export function RolesPermissionsPanel() {
  const [roles, setRoles] = useState<WorkspaceRoleItem[]>([]);
  const [members, setMembers] = useState<WorkspaceMemberItem[]>([]);
  const [memberRoles, setMemberRoles] = useState<MemberRoleLink[]>([]);
  const [rules, setRules] = useState<VisibilityRuleItem[]>([]);
  const [canManageRoles, setCanManageRoles] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"roles" | "visibility">("roles");

  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [newRoleName, setNewRoleName] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, vRes] = await Promise.all([
        fetch("/api/workspace/roles", { cache: "no-store" }),
        fetch("/api/workspace/visibility", { cache: "no-store" }),
      ]);
      if (rRes.ok) {
        const rData = await rRes.json();
        const nextRoles: WorkspaceRoleItem[] = rData.roles ?? [];
        setRoles(nextRoles);
        setMembers(rData.members ?? []);
        setMemberRoles(rData.memberRoles ?? []);
        setCanManageRoles(Boolean(rData.canManageRoles));
        setSelectedRoleId((prev) => prev ?? nextRoles[0]?.id ?? null);
      }
      if (vRes.ok) {
        const vData = await vRes.json();
        setRules(vData.rules ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? null;

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim() || !canManageRoles) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/workspace/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_role",
          name: newRoleName.trim(),
          color: ROLE_COLORS[roles.length % ROLE_COLORS.length],
          position: roles.length,
          permissions: ["view:dashboard"],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setNewRoleName("");
        setSelectedRoleId(data.role?.id ?? null);
        await loadAll();
      } else {
        const body = await res.json().catch(() => ({}));
        setStatusMsg(body.error || "Failed to create role");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePermission = async (role: WorkspaceRoleItem, permKey: string) => {
    if (!canManageRoles) return;
    const current = new Set(Array.isArray(role.permissions) ? role.permissions : []);
    if (current.has(permKey)) current.delete(permKey);
    else current.add(permKey);
    const nextPerms = Array.from(current);

    setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, permissions: nextPerms } : r)));
    await fetch("/api/workspace/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_role",
        roleId: role.id,
        permissions: nextPerms,
      }),
    });
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!canManageRoles) return;
    await fetch("/api/workspace/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_role", roleId }),
    });
    if (selectedRoleId === roleId) setSelectedRoleId(null);
    await loadAll();
  };

  const handleToggleMemberRole = async (userId: string, roleId: string) => {
    if (!canManageRoles) return;
    const currentIds = memberRoles.filter((m) => m.user_id === userId).map((m) => m.role_id);
    const nextIds = currentIds.includes(roleId)
      ? currentIds.filter((id) => id !== roleId)
      : [...currentIds, roleId];

    await fetch("/api/workspace/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "assign_member_roles",
        userId,
        roleIds: nextIds,
      }),
    });
    await loadAll();
  };

  const handleUpdateVisibility = async (
    targetType: VisibilityRuleItem["target_type"],
    targetKey: string,
    patch: Partial<VisibilityRuleItem>
  ) => {
    if (!canManageRoles) return;
    const existing = rules.find((r) => r.target_type === targetType && r.target_key === targetKey);
    const next: VisibilityRuleItem = {
      target_type: targetType,
      target_key: targetKey,
      mode: patch.mode ?? existing?.mode ?? "all_members",
      allowed_role_ids: patch.allowed_role_ids ?? existing?.allowed_role_ids ?? [],
      denied_role_ids: patch.denied_role_ids ?? existing?.denied_role_ids ?? [],
      allowed_user_ids: patch.allowed_user_ids ?? existing?.allowed_user_ids ?? [],
      denied_user_ids: patch.denied_user_ids ?? existing?.denied_user_ids ?? [],
    };

    setRules((prev) => {
      const rest = prev.filter((r) => !(r.target_type === targetType && r.target_key === targetKey));
      return [...rest, next];
    });

    await fetch("/api/workspace/visibility", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType,
        targetKey,
        mode: next.mode,
        allowedRoleIds: next.allowed_role_ids,
        deniedRoleIds: next.denied_role_ids,
        allowedUserIds: next.allowed_user_ids,
        deniedUserIds: next.denied_user_ids,
      }),
    });
  };

  if (loading) {
    return <ShimmerSkeleton className="h-64 rounded-2xl" />;
  }

  return (
    <div className="surface-card rounded-2xl border border-border-subtle p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-fg-default flex items-center gap-2">
            <Shield className="h-4 w-4 text-brand-primary" />
            Workspace Roles &amp; Visibility
          </h3>
          <p className="text-xs text-fg-subtle mt-0.5">
            Create custom roles and restrict specific modules, financial integrations, and tabs by role or member.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-border-subtle bg-elevated p-1">
          <button
            type="button"
            onClick={() => setTab("roles")}
            className={`rounded-lg px-3 py-1 text-xs font-medium cursor-pointer ${
              tab === "roles" ? "bg-surface text-fg-default shadow-sm" : "text-fg-muted"
            }`}
          >
            <Users className="h-3.5 w-3.5 inline mr-1.5" />
            Roles &amp; Members
          </button>
          <button
            type="button"
            onClick={() => setTab("visibility")}
            className={`rounded-lg px-3 py-1 text-xs font-medium cursor-pointer ${
              tab === "visibility" ? "bg-surface text-fg-default shadow-sm" : "text-fg-muted"
            }`}
          >
            <Eye className="h-3.5 w-3.5 inline mr-1.5" />
            Module &amp; Integration Visibility
          </button>
        </div>
      </div>

      {statusMsg && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
          {statusMsg}
        </p>
      )}

      {tab === "roles" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Left: Role List */}
          <div className="space-y-3">
            {canManageRoles && (
              <form onSubmit={handleCreateRole} className="flex gap-2">
                <input
                  type="text"
                  placeholder="New role (e.g. Finance)"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  className="flex-1 rounded-xl border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default"
                />
                <Button type="submit" variant="primary" size="sm" disabled={saving || !newRoleName.trim()}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </form>
            )}

            <div className="space-y-1.5">
              {roles.length === 0 ? (
                <p className="text-xs text-fg-subtle py-4 text-center border border-dashed border-border-subtle rounded-xl">
                  No custom roles yet. Create one to scope access.
                </p>
              ) : (
                roles.map((r) => (
                  <div
                    key={r.id}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                      selectedRoleId === r.id
                        ? "border-brand-primary/50 bg-brand-primary/10"
                        : "border-border-subtle bg-elevated/40 hover:bg-elevated"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedRoleId(r.id)}
                      className="flex flex-1 items-center gap-2 min-w-0 text-left cursor-pointer"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: r.color }}
                      />
                      <span className="text-xs font-medium text-fg-default truncate">{r.name}</span>
                    </button>
                    {canManageRoles && (
                      <button
                        type="button"
                        aria-label={`Delete role ${r.name}`}
                        onClick={() => handleDeleteRole(r.id)}
                        className="text-fg-subtle hover:text-rose-400 p-1 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Permissions & Member Assignments */}
          <div className="lg:col-span-2 space-y-4">
            {selectedRole ? (
              <>
                <div className="rounded-xl border border-border-subtle bg-elevated/30 p-4 space-y-3">
                  <h4 className="text-xs font-semibold text-fg-default">
                    Permissions for {selectedRole.name}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {WORKSPACE_PERMISSION_GROUPS.map((grp) => (
                      <div key={grp.group} className="space-y-1.5">
                        <p className="text-[11px] font-medium text-fg-subtle">{grp.group}</p>
                        {grp.permissions.map((perm) => {
                          const checked = selectedRole.permissions?.includes(perm.key) ?? false;
                          return (
                            <label
                              key={perm.key}
                              className="flex items-center gap-2 text-xs text-fg-default cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                disabled={!canManageRoles}
                                checked={checked}
                                onChange={() => handleTogglePermission(selectedRole, perm.key)}
                                className="rounded border-border-subtle"
                              />
                              <span>{perm.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-border-subtle bg-elevated/30 p-4 space-y-2">
                  <h4 className="text-xs font-semibold text-fg-default">Assign to Members</h4>
                  <div className="divide-y divide-border-subtle">
                    {members.map((m) => {
                      const assigned = memberRoles.some(
                        (link) => link.user_id === m.user_id && link.role_id === selectedRole.id
                      );
                      return (
                        <div key={m.id} className="flex items-center justify-between py-2 text-xs">
                          <span className="text-fg-default font-mono text-[11px]">
                            {m.user_id.slice(0, 8)}... ({m.role})
                          </span>
                          <input
                            type="checkbox"
                            disabled={!canManageRoles || m.role === "owner"}
                            checked={m.role === "owner" || assigned}
                            onChange={() => handleToggleMemberRole(m.user_id, selectedRole.id)}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-dashed border-border-subtle p-8 text-center text-xs text-fg-subtle">
                Select or create a role to configure permissions and member assignments.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {[
            {
              title: "KogSync Modules",
              targetType: "module" as const,
              items: VISIBILITY_MODULE_TARGETS.map((m) => ({ key: m.key, label: m.label })),
            },
            {
              title: "Financial Integrations",
              targetType: "integration" as const,
              items: FINANCE_PROVIDER_IDS.map((pid) => ({
                key: pid,
                label: pid.charAt(0).toUpperCase() + pid.slice(1),
              })),
            },
            {
              title: "Finance Ledger Tabs",
              targetType: "finance_tab" as const,
              items: FINANCE_TAB_TARGETS.map((t) => ({ key: t.key, label: t.label })),
            },
          ].map((section) => (
            <div key={section.title} className="space-y-2">
              <h4 className="text-xs font-semibold text-fg-default">{section.title}</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {section.items.map((item) => {
                  const rule = rules.find(
                    (r) => r.target_type === section.targetType && r.target_key === item.key
                  );
                  const isRestricted = rule?.mode === "restricted";

                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-border-subtle bg-elevated/30 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-fg-default flex items-center gap-1.5">
                          {isRestricted && <Lock className="h-3 w-3 text-amber-400" />}
                          {item.label}
                        </span>
                        <select
                          aria-label={`Visibility mode for ${item.label}`}
                          disabled={!canManageRoles}
                          value={isRestricted ? "restricted" : "all_members"}
                          onChange={(e) =>
                            handleUpdateVisibility(section.targetType, item.key, {
                              mode: e.target.value as "all_members" | "restricted",
                            })
                          }
                          className="rounded-lg border border-border-subtle bg-surface px-2 py-1 text-[11px] text-fg-default"
                        >
                          <option value="all_members">All Members</option>
                          <option value="restricted">Restricted by Role</option>
                        </select>
                      </div>

                      {isRestricted && roles.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {roles.map((r) => {
                            const allowed = rule?.allowed_role_ids.includes(r.id) ?? false;
                            return (
                              <button
                                key={r.id}
                                type="button"
                                disabled={!canManageRoles}
                                onClick={() => {
                                  const nextIds = allowed
                                    ? (rule?.allowed_role_ids ?? []).filter((id) => id !== r.id)
                                    : [...(rule?.allowed_role_ids ?? []), r.id];
                                  handleUpdateVisibility(section.targetType, item.key, {
                                    mode: "restricted",
                                    allowed_role_ids: nextIds,
                                  });
                                }}
                                className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                                  allowed
                                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : "border-border-subtle bg-surface text-fg-subtle"
                                }`}
                              >
                                {r.name}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {isRestricted && members.filter((m) => m.role !== "owner").length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border-subtle/60">
                          <span className="text-[10px] text-fg-subtle">Members:</span>
                          {members
                            .filter((m) => m.role !== "owner")
                            .map((m) => {
                              const allowedUser = rule?.allowed_user_ids.includes(m.user_id) ?? false;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  disabled={!canManageRoles}
                                  onClick={() => {
                                    const nextUsers = allowedUser
                                      ? (rule?.allowed_user_ids ?? []).filter((id) => id !== m.user_id)
                                      : [...(rule?.allowed_user_ids ?? []), m.user_id];
                                    handleUpdateVisibility(section.targetType, item.key, {
                                      mode: "restricted",
                                      allowed_user_ids: nextUsers,
                                    });
                                  }}
                                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-mono cursor-pointer ${
                                    allowedUser
                                      ? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                      : "border-border-subtle bg-surface text-fg-subtle"
                                  }`}
                                >
                                  {m.user_id.slice(0, 8)}
                                </button>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
