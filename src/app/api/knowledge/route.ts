import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit } from "@/lib/security";
import {
  INITIAL_KNOWLEDGE_FOLDERS,
  INITIAL_KNOWLEDGE_PAGES,
} from "@/components/dashboard/knowledge/knowledgeData";

const seedingLocks = new Map<string, Promise<void>>();

async function seedWorkspaceKnowledge(workspaceId: string) {
  const existingLock = seedingLocks.get(workspaceId);
  if (existingLock) {
    await existingLock;
    return;
  }

  const task = (async () => {
    const supabase = await createClient();
    const { data: checkFolders } = await supabase
      .from("knowledge_folders")
      .select("id")
      .eq("workspace_id", workspaceId)
      .limit(1);

    if (checkFolders && checkFolders.length > 0) return;

    const idMap = new Map<string, string>();
    for (const f of INITIAL_KNOWLEDGE_FOLDERS) {
      idMap.set(f.id, crypto.randomUUID());
    }

    // Insert root folders first, then nested folders so parent_id FKs resolve cleanly
    const roots = INITIAL_KNOWLEDGE_FOLDERS.filter((f) => !f.parentId);
    const children = INITIAL_KNOWLEDGE_FOLDERS.filter((f) => Boolean(f.parentId));

    if (roots.length > 0) {
      const { error: rootErr } = await supabase.from("knowledge_folders").insert(
        roots.map((f) => ({
          id: idMap.get(f.id),
          workspace_id: workspaceId,
          parent_id: null,
          name: f.name,
          description: f.description ?? null,
        }))
      );
      if (rootErr) {
        logger.error("Failed to seed root knowledge folders", { error: rootErr.message });
      }
    }

    // Insert children level by level
    const inserted = new Set(roots.map((r) => r.id));
    let remaining = [...children];
    let guard = 0;
    while (remaining.length > 0 && guard < 10) {
      guard++;
      const ready = remaining.filter((f) => f.parentId && inserted.has(f.parentId));
      if (ready.length === 0) break;
      const { error: childErr } = await supabase.from("knowledge_folders").insert(
        ready.map((f) => ({
          id: idMap.get(f.id),
          workspace_id: workspaceId,
          parent_id: f.parentId ? idMap.get(f.parentId) ?? null : null,
          name: f.name,
          description: f.description ?? null,
        }))
      );
      if (childErr) {
        logger.error("Failed to seed child knowledge folders", { error: childErr.message });
      }
      ready.forEach((f) => inserted.add(f.id));
      remaining = remaining.filter((f) => !inserted.has(f.id));
    }

    if (INITIAL_KNOWLEDGE_PAGES.length > 0) {
      const { error: pageErr } = await supabase.from("knowledge_pages").insert(
        INITIAL_KNOWLEDGE_PAGES.map((p) => ({
          workspace_id: workspaceId,
          folder_id: idMap.get(p.folderId) ?? null,
          title: p.title,
          excerpt: p.excerpt,
          content: `# ${p.title}\n\n${p.excerpt}`,
          starred: p.starred,
        }))
      );
      if (pageErr) {
        logger.error("Failed to seed starter knowledge pages", { error: pageErr.message });
      }
    }
  })().finally(() => {
    seedingLocks.delete(workspaceId);
  });

  seedingLocks.set(workspaceId, task);
  await task;
}

export async function GET() {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError || "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `knowledge-read:${workspace.id}:${membership.user_id}`,
      60,
      60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const supabase = await createClient();
    let pagesQuery = supabase
      .from("knowledge_pages")
      .select(
        "id, title, folder_id, excerpt, icon, cover_url, starred, visibility, ai_indexable, verified_at, verified_by, verified_until, created_by, updated_at"
      )
      .eq("workspace_id", workspace.id)
      .order("updated_at", { ascending: false })
      .limit(200);

    if (membership.role !== "owner") {
      pagesQuery = pagesQuery.or(`visibility.eq.workspace,created_by.eq.${membership.user_id}`);
    }

    const [foldersRes, pagesRes] = await Promise.all([
      supabase
        .from("knowledge_folders")
        .select("id, name, description, parent_id, updated_at")
        .eq("workspace_id", workspace.id)
        .order("updated_at", { ascending: false })
        .limit(200),
      pagesQuery,
    ]);

    if (foldersRes.error || pagesRes.error) {
      logger.error("Failed to fetch knowledge", {
        folderError: foldersRes.error?.message,
        pageError: pagesRes.error?.message,
      });
      return NextResponse.json({ error: "Failed to load pages" }, { status: 500 });
    }

    let folders = foldersRes.data ?? [];
    let pages = pagesRes.data ?? [];

    if (folders.length === 0 && pages.length === 0) {
      await seedWorkspaceKnowledge(workspace.id);
      const [seededFolders, seededPages] = await Promise.all([
        supabase
          .from("knowledge_folders")
          .select("id, name, description, parent_id, updated_at")
          .eq("workspace_id", workspace.id)
          .order("updated_at", { ascending: false })
          .limit(200),
        supabase
          .from("knowledge_pages")
          .select(
            "id, title, folder_id, excerpt, icon, cover_url, starred, visibility, ai_indexable, verified_at, verified_by, verified_until, created_by, updated_at"
          )
          .eq("workspace_id", workspace.id)
          .order("updated_at", { ascending: false })
          .limit(200),
      ]);
      folders = seededFolders.data ?? [];
      pages = seededPages.data ?? [];
    }

    return NextResponse.json({ folders, pages });
  } catch (err) {
    logger.error("Unexpected error in GET /api/knowledge", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
