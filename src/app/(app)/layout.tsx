import React from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  return (parts[0] || "U").slice(0, 2).toUpperCase();
}

function formatDisplayName(
  email?: string,
  fullName?: string
): { displayName: string; initials: string } {
  if (fullName && fullName.trim()) {
    const trimmed = fullName.trim();
    return { displayName: trimmed, initials: computeInitials(trimmed) };
  }
  if (!email) return { displayName: "User", initials: "U" };
  const raw = email.split("@")[0] || "User";
  const cleaned = raw.replace(/[._-]+/g, " ").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  const displayName = parts
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
  return { displayName, initials: computeInitials(displayName) };
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { workspace, membership, error } = await getCurrentUserWorkspace();
  const rawMetadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const { ai_provider_keys: _omitted, ...safeMetadata } = rawMetadata;
  void _omitted;

  // Load masked AI credential hints (never encrypted_key) from RLS-protected table
  let aiProviderHints: Record<string, { masked: string; updatedAt: string }> = {};
  if (workspace) {
    const { data: credRows } = await supabase
      .from("workspace_ai_credentials")
      .select("provider_id, key_hint, updated_at")
      .eq("workspace_id", workspace.id)
      .limit(20);

    if (credRows) {
      aiProviderHints = Object.fromEntries(
        credRows.map((r) => [r.provider_id, { masked: r.key_hint, updatedAt: r.updated_at }])
      );
    }
  }

  const metadata: Record<string, unknown> = {
    ...safeMetadata,
    ai_provider_keys: aiProviderHints,
  };
  const fullName = typeof metadata.full_name === "string" ? metadata.full_name : undefined;
  const avatarPreset = typeof metadata.avatar_preset === "string" ? metadata.avatar_preset : undefined;
  const { displayName, initials } = formatDisplayName(user.email, fullName);

  return (
    <DashboardShell
      user={{
        id: user.id,
        email: user.email || "",
        displayName,
        initials,
        avatarPreset,
        metadata,
      }}
      workspace={workspace}
      membership={membership}
      workspaceError={error}
    >
      {children}
    </DashboardShell>
  );
}
