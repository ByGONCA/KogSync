import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit } from "@/lib/security";
import { extractDomainFromEmail } from "@/lib/emails/stage4";

const EmailParamSchema = z.string().trim().email().max(254);

function escapeIlikeToken(raw: string): string {
  return raw.replace(/[,()*"%_\\]/g, " ").trim().slice(0, 80);
}

export async function GET(req: Request) {
  try {
    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `email-context-read:${workspace.id}:${membership.user_id}`,
      90,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const url = new URL(req.url);
    const parsedEmail = EmailParamSchema.safeParse(url.searchParams.get("email") ?? "");
    if (!parsedEmail.success) {
      return NextResponse.json({ error: "Valid email parameter is required" }, { status: 400 });
    }

    const domainInfo = extractDomainFromEmail(parsedEmail.data);
    if (!domainInfo) {
      return NextResponse.json({ error: "Invalid email domain" }, { status: 400 });
    }

    const searchTerm = escapeIlikeToken(
      domainInfo.isCorporateDomain ? domainInfo.domain : `${domainInfo.localPart}@${domainInfo.domain}`
    );
    if (!searchTerm) {
      return NextResponse.json({ error: "Invalid email parameter" }, { status: 400 });
    }
    const pattern = `%${searchTerm}%`;

    const supabase = await createClient();
    const isOwner = membership.role === "owner";

    let tasksQ = supabase
      .from("tasks")
      .select("id, title, status, priority, due_at")
      .eq("workspace_id", workspace.id)
      .or(`title.ilike.${pattern},description.ilike.${pattern}`)
      .order("updated_at", { ascending: false })
      .limit(8);
    if (!isOwner) {
      tasksQ = tasksQ.or(
        `visibility.eq.workspace,created_by.eq.${membership.user_id},assignee_id.eq.${membership.user_id}`
      );
    }

    let pagesQ = supabase
      .from("knowledge_pages")
      .select("id, title, excerpt, updated_at")
      .eq("workspace_id", workspace.id)
      .or(`title.ilike.${pattern},excerpt.ilike.${pattern}`)
      .order("updated_at", { ascending: false })
      .limit(8);
    if (!isOwner) {
      pagesQ = pagesQ.or(`visibility.eq.workspace,created_by.eq.${membership.user_id}`);
    }

    let calQ = supabase
      .from("workspace_calendar_items")
      .select("id, title, start_at, status")
      .eq("workspace_id", workspace.id)
      .or(`title.ilike.${pattern},description.ilike.${pattern}`)
      .order("start_at", { ascending: false })
      .limit(6);
    if (!isOwner) {
      calQ = calQ.or(`visibility.eq.workspace,created_by.eq.${membership.user_id}`);
    }

    let draftsQ = supabase
      .from("email_drafts")
      .select("id, subject, status, updated_at")
      .eq("workspace_id", workspace.id)
      .ilike("subject", pattern)
      .order("updated_at", { ascending: false })
      .limit(6);
    if (!isOwner) {
      draftsQ = draftsQ.or(
        `visibility.eq.workspace,created_by.eq.${membership.user_id},reviewer_id.eq.${membership.user_id}`
      );
    }

    const [tasksRes, pagesRes, calRes, draftsRes] = await Promise.all([
      tasksQ,
      pagesQ,
      calQ,
      draftsQ,
    ]);

    if (tasksRes.error || pagesRes.error || calRes.error || draftsRes.error) {
      logger.error("Failed to load email contact context", {
        tasksError: tasksRes.error?.message,
        pagesError: pagesRes.error?.message,
        calError: calRes.error?.message,
        draftsError: draftsRes.error?.message,
      });
      return NextResponse.json({ error: "Failed to load contact context" }, { status: 500 });
    }

    return NextResponse.json({
      contact: {
        email: `${domainInfo.localPart}@${domainInfo.domain}`,
        domain: domainInfo.domain,
        isCorporateDomain: domainInfo.isCorporateDomain,
      },
      tasks: tasksRes.data ?? [],
      pages: pagesRes.data ?? [],
      calendarItems: calRes.data ?? [],
      drafts: draftsRes.data ?? [],
    });
  } catch (err) {
    logger.error("Unexpected error in GET /api/emails/context", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
