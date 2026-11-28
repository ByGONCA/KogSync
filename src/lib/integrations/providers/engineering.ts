import {
  fetchIntegrationJson,
  IntegrationApiError,
  sanitizeSourceUrl,
  stripHtmlToText,
} from "@/lib/integrations/http";
import { validateOutboundUrl } from "@/lib/security";
import type {
  NormalizedIntegrationItem,
  ProviderSyncContext,
  SyncBatchResult,
} from "@/lib/integrations/types";

const GITHUB_ORIGIN = "https://api.github.com";
const GITLAB_ORIGIN = "https://gitlab.com";
const LINEAR_ORIGIN = "https://api.linear.app";
const ATLASSIAN_ORIGIN = "https://api.atlassian.com";
const FIGMA_ORIGIN = "https://api.figma.com";
const SENTRY_ORIGIN = "https://sentry.io";

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "KogSync-Integrations",
};

// ── GitHub ──────────────────────────────────────────────────────────────────
export async function syncGitHub(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const user = await fetchIntegrationJson<{
    id?: number;
    login?: string;
    name?: string;
    html_url?: string;
    updated_at?: string;
  }>(`${GITHUB_ORIGIN}/user`, {
    providerName: "GitHub",
    accessToken: ctx.accessToken,
    allowedOrigins: [GITHUB_ORIGIN],
    headers: GITHUB_HEADERS,
  });

  const items: NormalizedIntegrationItem[] = [];
  let partialWarning: string | undefined;

  if (user.id) {
    items.push({
      externalId: `user:${user.id}`,
      resourceType: "document",
      title: stripHtmlToText(`GitHub: @${user.login || user.id}`, 500),
      excerpt: stripHtmlToText(user.name || user.login || "GitHub profile", 1200),
      sourceUrl: sanitizeSourceUrl(user.html_url),
      authorOrSender: user.login ?? null,
      occurredAt: user.updated_at ?? null,
      visibility: "owner_only",
      metadata: { login: user.login ?? null },
    });
  }

  try {
    const repos = await fetchIntegrationJson<
      Array<{
        id?: number;
        full_name?: string;
        description?: string | null;
        html_url?: string;
        updated_at?: string;
        private?: boolean;
      }>
    >(`${GITHUB_ORIGIN}/user/repos?sort=updated&per_page=15`, {
      providerName: "GitHub",
      accessToken: ctx.accessToken,
      allowedOrigins: [GITHUB_ORIGIN],
      headers: GITHUB_HEADERS,
    });
    for (const r of Array.isArray(repos) ? repos : []) {
      if (!r.id) continue;
      items.push({
        externalId: `repo:${r.id}`,
        resourceType: "document",
        title: stripHtmlToText(r.full_name || `Repo ${r.id}`, 500),
        excerpt: stripHtmlToText(r.description || "GitHub repository", 1200) || "GitHub repository",
        sourceUrl: sanitizeSourceUrl(r.html_url),
        authorOrSender: null,
        occurredAt: r.updated_at ?? null,
        visibility: r.private ? "owner_only" : "workspace",
        metadata: { private: Boolean(r.private) },
      });
    }

    const issues = await fetchIntegrationJson<
      Array<{
        id?: number;
        number?: number;
        title?: string;
        body?: string | null;
        html_url?: string;
        updated_at?: string;
        state?: string;
        pull_request?: Record<string, unknown>;
        user?: { login?: string };
      }>
    >(`${GITHUB_ORIGIN}/issues?filter=assigned&per_page=15`, {
      providerName: "GitHub",
      accessToken: ctx.accessToken,
      allowedOrigins: [GITHUB_ORIGIN],
      headers: GITHUB_HEADERS,
    });
    for (const iss of Array.isArray(issues) ? issues : []) {
      if (!iss.id) continue;
      const isPr = Boolean(iss.pull_request);
      items.push({
        externalId: `${isPr ? "pr" : "issue"}:${iss.id}`,
        resourceType: isPr ? "pull_request" : "issue",
        title: stripHtmlToText(`#${iss.number ?? ""} ${iss.title || "Untitled"}`.trim(), 500),
        excerpt: stripHtmlToText(iss.body || `${iss.state || "open"}`, 1200) || "GitHub item",
        sourceUrl: sanitizeSourceUrl(iss.html_url),
        authorOrSender: iss.user?.login ?? null,
        occurredAt: iss.updated_at ?? null,
        visibility: "owner_only",
        metadata: { state: iss.state ?? null },
      });
    }
  } catch (err) {
    if (err instanceof IntegrationApiError && (err.permissionDenied || err.status === 404)) {
      partialWarning =
        "Synced GitHub profile; repository and issue sync requires repo/issues read scope.";
    } else {
      throw err;
    }
  }

  return { items, deletedExternalIds: [], nextCursor: null, partialWarning };
}

// ── GitLab ──────────────────────────────────────────────────────────────────
export async function syncGitLab(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const items: NormalizedIntegrationItem[] = [];
  let partialWarning: string | undefined;

  try {
    const [projects, issues, mrs] = await Promise.all([
      fetchIntegrationJson<
        Array<{
          id?: number;
          name_with_namespace?: string;
          description?: string | null;
          web_url?: string;
          last_activity_at?: string;
        }>
      >(`${GITLAB_ORIGIN}/api/v4/projects?membership=true&order_by=last_activity_at&per_page=15`, {
        providerName: "GitLab",
        accessToken: ctx.accessToken,
        allowedOrigins: [GITLAB_ORIGIN],
      }),
      fetchIntegrationJson<
        Array<{
          id?: number;
          iid?: number;
          title?: string;
          description?: string | null;
          state?: string;
          web_url?: string;
          updated_at?: string;
          author?: { name?: string };
        }>
      >(`${GITLAB_ORIGIN}/api/v4/issues?scope=assigned_to_me&per_page=15`, {
        providerName: "GitLab",
        accessToken: ctx.accessToken,
        allowedOrigins: [GITLAB_ORIGIN],
      }),
      fetchIntegrationJson<
        Array<{
          id?: number;
          iid?: number;
          title?: string;
          description?: string | null;
          state?: string;
          web_url?: string;
          updated_at?: string;
          author?: { name?: string };
        }>
      >(`${GITLAB_ORIGIN}/api/v4/merge_requests?scope=assigned_to_me&per_page=15`, {
        providerName: "GitLab",
        accessToken: ctx.accessToken,
        allowedOrigins: [GITLAB_ORIGIN],
      }),
    ]);

    for (const p of Array.isArray(projects) ? projects : []) {
      if (!p.id) continue;
      items.push({
        externalId: `project:${p.id}`,
        resourceType: "document",
        title: stripHtmlToText(p.name_with_namespace || `Project ${p.id}`, 500),
        excerpt: stripHtmlToText(p.description || "GitLab project", 1200) || "GitLab project",
        sourceUrl: sanitizeSourceUrl(p.web_url),
        authorOrSender: null,
        occurredAt: p.last_activity_at ?? null,
        visibility: "workspace",
        metadata: {},
      });
    }
    for (const i of Array.isArray(issues) ? issues : []) {
      if (!i.id) continue;
      items.push({
        externalId: `issue:${i.id}`,
        resourceType: "issue",
        title: stripHtmlToText(`#${i.iid ?? i.id} ${i.title || "Issue"}`, 500),
        excerpt: stripHtmlToText(i.description || i.state || "GitLab issue", 1200) || "GitLab issue",
        sourceUrl: sanitizeSourceUrl(i.web_url),
        authorOrSender: i.author?.name ? stripHtmlToText(i.author.name, 320) : null,
        occurredAt: i.updated_at ?? null,
        visibility: "workspace",
        metadata: { state: i.state ?? null },
      });
    }
    for (const mr of Array.isArray(mrs) ? mrs : []) {
      if (!mr.id) continue;
      items.push({
        externalId: `mr:${mr.id}`,
        resourceType: "pull_request",
        title: stripHtmlToText(`!${mr.iid ?? mr.id} ${mr.title || "Merge Request"}`, 500),
        excerpt: stripHtmlToText(mr.description || mr.state || "GitLab MR", 1200) || "GitLab MR",
        sourceUrl: sanitizeSourceUrl(mr.web_url),
        authorOrSender: mr.author?.name ? stripHtmlToText(mr.author.name, 320) : null,
        occurredAt: mr.updated_at ?? null,
        visibility: "workspace",
        metadata: { state: mr.state ?? null },
      });
    }
  } catch (err) {
    if (err instanceof IntegrationApiError && err.permissionDenied) {
      const user = await fetchIntegrationJson<{ id?: number; username?: string; web_url?: string }>(
        `${GITLAB_ORIGIN}/api/v4/user`,
        { providerName: "GitLab", accessToken: ctx.accessToken, allowedOrigins: [GITLAB_ORIGIN] }
      );
      if (user.id) {
        items.push({
          externalId: `user:${user.id}`,
          resourceType: "document",
          title: stripHtmlToText(`GitLab: @${user.username || user.id}`, 500),
          excerpt: "GitLab user profile",
          sourceUrl: sanitizeSourceUrl(user.web_url),
          authorOrSender: user.username ?? null,
          occurredAt: null,
          visibility: "owner_only",
          metadata: {},
        });
      }
      partialWarning = "Synced GitLab profile; projects and issues require the read_api scope.";
    } else {
      throw err;
    }
  }

  return { items, deletedExternalIds: [], nextCursor: null, partialWarning };
}

// ── Linear ──────────────────────────────────────────────────────────────────
export async function syncLinear(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const cleanToken = ctx.accessToken.startsWith("Bearer ")
    ? ctx.accessToken.slice(7)
    : ctx.accessToken;
  const isApiKey = ctx.authType === "api_key" || cleanToken.startsWith("lin_api_");

  const query = `query KogSyncIssues {
    viewer {
      id
      name
      assignedIssues(first: 25, orderBy: updatedAt) {
        nodes {
          id
          identifier
          title
          description
          url
          updatedAt
          state { name }
          team { key name }
        }
      }
    }
  }`;

  const res = await fetchIntegrationJson<{
    data?: {
      viewer?: {
        id?: string;
        name?: string;
        assignedIssues?: {
          nodes?: Array<{
            id?: string;
            identifier?: string;
            title?: string;
            description?: string | null;
            url?: string;
            updatedAt?: string;
            state?: { name?: string };
            team?: { key?: string; name?: string };
          }>;
        };
      };
    };
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
  }>(`${LINEAR_ORIGIN}/graphql`, {
    providerName: "Linear",
    accessToken: cleanToken,
    authScheme: isApiKey ? "Raw" : "Bearer",
    allowedOrigins: [LINEAR_ORIGIN],
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });

  if (Array.isArray(res.errors) && res.errors.length > 0) {
    const code = res.errors[0]?.extensions?.code;
    const msg = res.errors[0]?.message || "Linear GraphQL error";
    throw new IntegrationApiError({
      message: msg.slice(0, 300),
      status: code === "AUTHENTICATION_ERROR" ? 401 : code === "RATELIMITED" ? 429 : 400,
      providerName: "Linear",
      reconnectRequired: code === "AUTHENTICATION_ERROR",
      rateLimited: code === "RATELIMITED",
    });
  }

  const items: NormalizedIntegrationItem[] = [];
  for (const node of res.data?.viewer?.assignedIssues?.nodes ?? []) {
    if (!node.id) continue;
    items.push({
      externalId: node.id,
      resourceType: "issue",
      title: stripHtmlToText(
        `${node.identifier ? `[${node.identifier}] ` : ""}${node.title || "Linear Issue"}`,
        500
      ),
      excerpt:
        stripHtmlToText(
          `${node.state?.name ? `Status: ${node.state.name}. ` : ""}${node.description || ""}`,
          1200
        ) || "Linear issue",
      sourceUrl: sanitizeSourceUrl(node.url),
      authorOrSender: res.data?.viewer?.name ? stripHtmlToText(res.data.viewer.name, 320) : null,
      occurredAt: node.updatedAt ?? null,
      visibility: "workspace",
      metadata: {
        identifier: node.identifier ?? null,
        teamKey: node.team?.key ?? null,
        status: node.state?.name ?? null,
      },
    });
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── Jira ────────────────────────────────────────────────────────────────────
export async function syncJira(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const resources = await fetchIntegrationJson<
    Array<{ id?: string; url?: string; name?: string }>
  >(`${ATLASSIAN_ORIGIN}/oauth/token/accessible-resources`, {
    providerName: "Jira",
    accessToken: ctx.accessToken,
    allowedOrigins: [ATLASSIAN_ORIGIN],
  });

  const sites = Array.isArray(resources) ? resources.filter((r) => r.id) : [];
  if (sites.length === 0) {
    throw new IntegrationApiError({
      message: "No accessible Jira Cloud sites found. Please reconnect and grant site access.",
      status: 403,
      providerName: "Jira",
      permissionDenied: true,
    });
  }

  const items: NormalizedIntegrationItem[] = [];
  for (const site of sites.slice(0, 2)) {
    if (!site.id) continue;
    const jql = "(assignee = currentUser() OR updated >= -30d) ORDER BY updated DESC";
    const u = new URL(
      `${ATLASSIAN_ORIGIN}/ex/jira/${encodeURIComponent(site.id)}/rest/api/3/search/jql`
    );
    u.searchParams.set("jql", jql);
    u.searchParams.set("maxResults", "20");
    u.searchParams.set("fields", "summary,status,issuetype,priority,updated,assignee,project");

    try {
      const searchRes = await fetchIntegrationJson<{
        issues?: Array<{
          id?: string;
          key?: string;
          fields?: {
            summary?: string;
            updated?: string;
            status?: { name?: string };
            issuetype?: { name?: string };
            assignee?: { displayName?: string };
            project?: { name?: string };
          };
        }>;
      }>(u.toString(), {
        providerName: "Jira",
        accessToken: ctx.accessToken,
        allowedOrigins: [ATLASSIAN_ORIGIN],
      });

      const baseSiteUrl = (site.url || "").replace(/\/+$/, "");
      for (const issue of searchRes.issues ?? []) {
        if (!issue.id && !issue.key) continue;
        const key = issue.key || issue.id || "";
        items.push({
          externalId: `${site.id}:${issue.id || key}`,
          resourceType: "issue",
          title: stripHtmlToText(`[${key}] ${issue.fields?.summary || "Jira Issue"}`, 500),
          excerpt: stripHtmlToText(
            `${issue.fields?.issuetype?.name || "Issue"} · ${
              issue.fields?.status?.name || "Open"
            }${issue.fields?.project?.name ? ` · ${issue.fields.project.name}` : ""}`,
            1200
          ),
          sourceUrl: baseSiteUrl
            ? sanitizeSourceUrl(`${baseSiteUrl}/browse/${encodeURIComponent(key)}`)
            : null,
          authorOrSender: issue.fields?.assignee?.displayName
            ? stripHtmlToText(issue.fields.assignee.displayName, 320)
            : null,
          occurredAt: issue.fields?.updated ?? null,
          visibility: "workspace",
          metadata: { siteName: site.name ?? null, key },
        });
      }
    } catch (err) {
      if (err instanceof IntegrationApiError && err.permissionDenied) {
        continue;
      }
      throw err;
    }
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── Figma ───────────────────────────────────────────────────────────────────
export async function syncFigma(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const isPat = ctx.authType === "api_key" || ctx.accessToken.startsWith("figd_");
  const me = await fetchIntegrationJson<{
    id?: string;
    handle?: string;
    email?: string;
  }>(`${FIGMA_ORIGIN}/v1/me`, {
    providerName: "Figma",
    accessToken: isPat ? "" : ctx.accessToken,
    allowedOrigins: [FIGMA_ORIGIN],
    headers: isPat ? { "X-Figma-Token": ctx.accessToken } : undefined,
  });

  const items: NormalizedIntegrationItem[] = [];
  if (me.id) {
    items.push({
      externalId: `user:${me.id}`,
      resourceType: "design",
      title: stripHtmlToText(`Figma: ${me.handle || me.email || me.id}`, 500),
      excerpt: "Connected Figma account",
      sourceUrl: "https://www.figma.com/",
      authorOrSender: me.handle ? stripHtmlToText(me.handle, 320) : null,
      occurredAt: null,
      visibility: "owner_only",
      metadata: { email: me.email ?? null },
    });
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning:
      "Synced Figma account identity; Figma REST API requires a specific Team/Project ID or File Key to enumerate design files.",
  };
}

// ── Sentry ──────────────────────────────────────────────────────────────────
export async function syncSentry(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const orgSlug = (ctx.config.orgSlug || "").trim();
  if (!orgSlug) {
    throw new IntegrationApiError({
      message: "Sentry Organization Slug is required in integration configuration.",
      status: 400,
      providerName: "Sentry",
    });
  }

  const issues = await fetchIntegrationJson<
    Array<{
      id?: string;
      shortId?: string;
      title?: string;
      culprit?: string;
      permalink?: string;
      level?: string;
      status?: string;
      count?: string;
      lastSeen?: string;
      firstSeen?: string;
      project?: { name?: string; slug?: string };
    }>
  >(
    `${SENTRY_ORIGIN}/api/0/organizations/${encodeURIComponent(
      orgSlug
    )}/issues/?query=is%3Aunresolved&limit=20&collapse=stats`,
    {
      providerName: "Sentry",
      accessToken: ctx.accessToken,
      allowedOrigins: [SENTRY_ORIGIN],
    }
  );

  const items: NormalizedIntegrationItem[] = [];
  for (const iss of Array.isArray(issues) ? issues : []) {
    if (!iss.id) continue;
    items.push({
      externalId: iss.id,
      resourceType: "issue",
      title: stripHtmlToText(
        `${iss.shortId ? `[${iss.shortId}] ` : ""}${iss.title || "Sentry Issue"}`,
        500
      ),
      excerpt: stripHtmlToText(
        `${iss.level || "error"} · ${iss.project?.slug || orgSlug} · ${
          iss.culprit || ""
        } (events: ${iss.count || "1"})`,
        1200
      ),
      sourceUrl: sanitizeSourceUrl(iss.permalink),
      authorOrSender: null,
      occurredAt: iss.lastSeen ?? iss.firstSeen ?? null,
      visibility: "workspace",
      metadata: {
        level: iss.level ?? null,
        status: iss.status ?? null,
        project: iss.project?.slug ?? null,
      },
    });
  }

  return { items, deletedExternalIds: [], nextCursor: null };
}

// ── PostHog ─────────────────────────────────────────────────────────────────
export async function syncPostHog(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const rawHost = (ctx.config.host || "https://us.posthog.com").trim().replace(/\/+$/, "");
  const validatedHost = await validateOutboundUrl(rawHost);
  const origin = validatedHost.origin;

  const projectsRes = await fetchIntegrationJson<{
    results?: Array<{ id?: number; name?: string; created_at?: string }>;
  }>(`${origin}/api/projects/`, {
    providerName: "PostHog",
    accessToken: ctx.accessToken,
    allowedOrigins: [origin],
    useSafeOutboundFetch: true,
  });

  const items: NormalizedIntegrationItem[] = [];
  let partialWarning: string | undefined;

  for (const proj of (projectsRes.results ?? []).slice(0, 3)) {
    if (!proj.id) continue;
    items.push({
      externalId: `project:${proj.id}`,
      resourceType: "analytics",
      title: stripHtmlToText(`PostHog Project: ${proj.name || proj.id}`, 500),
      excerpt: "PostHog analytics project",
      sourceUrl: sanitizeSourceUrl(`${origin}/project/${encodeURIComponent(String(proj.id))}`),
      authorOrSender: null,
      occurredAt: proj.created_at ?? null,
      visibility: "workspace",
      metadata: { projectId: proj.id },
    });

    try {
      const flagsRes = await fetchIntegrationJson<{
        results?: Array<{
          id?: number;
          name?: string;
          key?: string;
          active?: boolean;
          deleted?: boolean;
          rollout_percentage?: number | null;
          created_at?: string;
        }>;
      }>(`${origin}/api/projects/${encodeURIComponent(String(proj.id))}/feature_flags/?limit=15`, {
        providerName: "PostHog",
        accessToken: ctx.accessToken,
        allowedOrigins: [origin],
        useSafeOutboundFetch: true,
      });

      for (const flag of flagsRes.results ?? []) {
        if (!flag.id || flag.deleted) continue;
        items.push({
          externalId: `flag:${proj.id}:${flag.id}`,
          resourceType: "analytics",
          title: stripHtmlToText(`Flag: ${flag.key || flag.name || flag.id}`, 500),
          excerpt: stripHtmlToText(
            `${flag.active ? "Active" : "Inactive"}${
              typeof flag.rollout_percentage === "number"
                ? ` (${flag.rollout_percentage}%)`
                : ""
            } · ${flag.name || ""}`,
            1200
          ),
          sourceUrl: sanitizeSourceUrl(
            `${origin}/project/${encodeURIComponent(String(proj.id))}/feature_flags/${encodeURIComponent(
              String(flag.id)
            )}`
          ),
          authorOrSender: null,
          occurredAt: flag.created_at ?? null,
          visibility: "workspace",
          metadata: { active: Boolean(flag.active), key: flag.key ?? null },
        });
      }
    } catch (err) {
      if (err instanceof IntegrationApiError && err.permissionDenied) {
        partialWarning =
          "Synced PostHog projects; feature flag sync requires feature_flag:read scope.";
      } else {
        throw err;
      }
    }
  }

  return { items, deletedExternalIds: [], nextCursor: null, partialWarning };
}
