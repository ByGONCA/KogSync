import type {
  WorkspaceRoleRow,
  WorkspaceVisibilityRuleRow,
} from "@/types/database";

export const WORKSPACE_PERMISSION_GROUPS = [
  {
    group: "Modules",
    permissions: [
      { key: "view:dashboard", label: "Overview & Analytics" },
      { key: "view:finance", label: "Finance & Invoices" },
      { key: "view:contracts", label: "Contracts" },
      { key: "view:documents", label: "Documents & Knowledge" },
      { key: "view:emails", label: "Emails" },
      { key: "view:calendar", label: "Calendar" },
      { key: "view:tasks", label: "Tasks" },
      { key: "view:whiteboards", label: "Whiteboards" },
      { key: "view:integrations", label: "Integrations" },
    ],
  },
  {
    group: "Finance & Widgets",
    permissions: [
      { key: "finance:view_invoices", label: "View Invoices" },
      { key: "finance:view_transactions", label: "View Transactions & Payouts" },
      { key: "finance:view_orders", label: "View E-Commerce Orders" },
      { key: "finance:sync", label: "Trigger Financial Syncs" },
      { key: "manage:widgets", label: "Customize Finance & Overview Widgets" },
    ],
  },
  {
    group: "Administration",
    permissions: [
      { key: "manage:integrations", label: "Connect & Configure Integrations" },
      { key: "manage:roles", label: "Manage Roles & Visibility Rules" },
    ],
  },
] as const;

export const ALL_PERMISSION_KEYS: string[] = WORKSPACE_PERMISSION_GROUPS.flatMap((g) =>
  g.permissions.map((p) => p.key)
);

export const VISIBILITY_MODULE_TARGETS = [
  { key: "dashboard", label: "Overview" },
  { key: "analytics", label: "Analytics" },
  { key: "invoices", label: "Finance & Invoices" },
  { key: "contracts", label: "Contracts" },
  { key: "documents", label: "Documents" },
  { key: "emails", label: "Emails" },
  { key: "calendar", label: "Calendar" },
  { key: "tasks", label: "Tasks" },
  { key: "whiteboards", label: "Whiteboards" },
  { key: "automations", label: "Automations" },
] as const;

export const FINANCE_PROVIDER_IDS = [
  "stripe",
  "paypal",
  "square",
  "shopify",
  "quickbooks",
  "xero",
] as const;

export const FINANCE_TAB_TARGETS = [
  { key: "all", label: "All Activity" },
  { key: "invoices", label: "Invoices" },
  { key: "transactions", label: "Transactions & Payouts" },
  { key: "orders", label: "Orders" },
] as const;

export type VisibilityTargetType = "module" | "integration" | "finance_tab" | "widget";

/**
 * Pure Discord-style visibility evaluator mirroring SQL `can_access_workspace_target`.
 */
export function evaluateTargetAccess(params: {
  isOwner: boolean;
  userId: string;
  userRoleIds: string[];
  rule?: Pick<
    WorkspaceVisibilityRuleRow,
    "mode" | "allowed_role_ids" | "denied_role_ids" | "allowed_user_ids" | "denied_user_ids"
  > | null;
}): boolean {
  if (params.isOwner) return true;
  const rule = params.rule;
  if (!rule) return true;

  if (rule.denied_user_ids.includes(params.userId)) return false;
  if (rule.allowed_user_ids.includes(params.userId)) return true;

  const roleSet = new Set(params.userRoleIds);
  if (rule.denied_role_ids.some((id) => roleSet.has(id))) return false;
  if (rule.mode === "all_members") return true;

  return rule.allowed_role_ids.some((id) => roleSet.has(id));
}

export function extractRolePermissions(roles: Pick<WorkspaceRoleRow, "permissions">[]): Set<string> {
  const perms = new Set<string>();
  for (const r of roles) {
    if (Array.isArray(r.permissions)) {
      for (const p of r.permissions) {
        if (typeof p === "string") perms.add(p);
      }
    }
  }
  return perms;
}
