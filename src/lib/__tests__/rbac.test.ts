import { describe, expect, it } from "vitest";
import { evaluateTargetAccess, extractRolePermissions } from "@/lib/rbac";

describe("Discord-style RBAC & Visibility Evaluation", () => {
  it("grants workspace owners full access regardless of deny rules", () => {
    const allowed = evaluateTargetAccess({
      isOwner: true,
      userId: "user-1",
      userRoleIds: [],
      rule: {
        mode: "restricted",
        allowed_role_ids: [],
        denied_role_ids: [],
        allowed_user_ids: [],
        denied_user_ids: ["user-1"],
      },
    });
    expect(allowed).toBe(true);
  });

  it("defaults to open when no visibility rule exists", () => {
    const allowed = evaluateTargetAccess({
      isOwner: false,
      userId: "user-2",
      userRoleIds: [],
      rule: null,
    });
    expect(allowed).toBe(true);
  });

  it("enforces user deny over user allow and role allow", () => {
    const allowed = evaluateTargetAccess({
      isOwner: false,
      userId: "user-2",
      userRoleIds: ["role-fin"],
      rule: {
        mode: "restricted",
        allowed_role_ids: ["role-fin"],
        denied_role_ids: [],
        allowed_user_ids: ["user-2"],
        denied_user_ids: ["user-2"],
      },
    });
    expect(allowed).toBe(false);
  });

  it("enforces user allow over role deny and restricted mode", () => {
    const allowed = evaluateTargetAccess({
      isOwner: false,
      userId: "user-2",
      userRoleIds: ["role-blocked"],
      rule: {
        mode: "restricted",
        allowed_role_ids: [],
        denied_role_ids: ["role-blocked"],
        allowed_user_ids: ["user-2"],
        denied_user_ids: [],
      },
    });
    expect(allowed).toBe(true);
  });

  it("enforces role deny over role allow in all_members mode", () => {
    const allowed = evaluateTargetAccess({
      isOwner: false,
      userId: "user-2",
      userRoleIds: ["role-fin", "role-restricted"],
      rule: {
        mode: "all_members",
        allowed_role_ids: ["role-fin"],
        denied_role_ids: ["role-restricted"],
        allowed_user_ids: [],
        denied_user_ids: [],
      },
    });
    expect(allowed).toBe(false);
  });

  it("allows members in restricted mode only if they hold an allowed role", () => {
    const withRole = evaluateTargetAccess({
      isOwner: false,
      userId: "user-2",
      userRoleIds: ["role-fin"],
      rule: {
        mode: "restricted",
        allowed_role_ids: ["role-fin"],
        denied_role_ids: [],
        allowed_user_ids: [],
        denied_user_ids: [],
      },
    });
    const withoutRole = evaluateTargetAccess({
      isOwner: false,
      userId: "user-3",
      userRoleIds: ["role-eng"],
      rule: {
        mode: "restricted",
        allowed_role_ids: ["role-fin"],
        denied_role_ids: [],
        allowed_user_ids: [],
        denied_user_ids: [],
      },
    });
    expect(withRole).toBe(true);
    expect(withoutRole).toBe(false);
  });

  it("merges permissions across multiple roles", () => {
    const perms = extractRolePermissions([
      { permissions: ["view:finance", "finance:view_invoices"] },
      { permissions: ["finance:sync", "view:finance"] },
    ]);
    expect(Array.from(perms).sort()).toEqual([
      "finance:sync",
      "finance:view_invoices",
      "view:finance",
    ]);
  });
});
