import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Workspace, WorkspaceMembership } from "@/types/database";

export interface UserWorkspaceContext {
  workspace: Workspace | null;
  membership: WorkspaceMembership | null;
  error?: string;
}

/**
 * Server-side workspace resolver (single-trip joined query, memoized per request).
 * Strictly verifies authenticated user's workspace membership from PostgreSQL.
 * Never trusts client-supplied workspace IDs.
 */
export const getCurrentUserWorkspace = cache(async (): Promise<UserWorkspaceContext> => {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { workspace: null, membership: null, error: "Unauthorized" };
  }

  const { data: rows, error: memberError } = await supabase
    .from("workspace_memberships")
    .select(
      "id, workspace_id, user_id, role, created_at, workspaces(id, name, slug, created_at, updated_at)"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1);

  if (memberError) {
    return { workspace: null, membership: null, error: "Failed to load workspace membership" };
  }

  const row = rows?.[0];
  if (!row) {
    return { workspace: null, membership: null };
  }

  const membership: WorkspaceMembership = {
    id: row.id,
    workspace_id: row.workspace_id,
    user_id: row.user_id,
    role: row.role,
    created_at: row.created_at,
  };

  const joinedWorkspace = Array.isArray(row.workspaces)
    ? row.workspaces[0]
    : row.workspaces;

  if (!joinedWorkspace) {
    return { workspace: null, membership, error: "Workspace not found" };
  }

  return {
    workspace: joinedWorkspace as Workspace,
    membership,
  };
});
