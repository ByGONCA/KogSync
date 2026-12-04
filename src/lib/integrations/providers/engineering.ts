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

function resolveVisibility(
  config: Record<string, string>,
  fallback: "workspace" | "owner_only"
): "workspace" | "owner_only" {
  const v = (config.defaultVisibility || "").trim();
  if (v === "workspace" || v === "owner_only") return v;
  return fallback;
}

function parseCsvList(raw: string | undefined, maxItems: number): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

async function resolveSafeOrigin(
  rawHost: string | undefined,
  defaultOrigin: string
): Promise<{ origin: string; isCustom: boolean }> {
  const trimmed = (rawHost || "").trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === defaultOrigin) {
    return { origin: defaultOrigin, isCustom: false };
  }
  const validated = await validateOutboundUrl(trimmed);
  return { origin: validated.origin, isCustom: true };
}

// ── GitHub ──────────────────────────────────────────────────────────────────
export async function syncGitHub(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const defaultVis = resolveVisibility(ctx.config, "owner_only");
  const configuredRepos = parseCsvList(ctx.config.repos, 5).filter((r) =>
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r)
  );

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
    if (configuredRepos.length > 0) {
      for (const fullRepo of configuredRepos) {
        const [owner, repo] = fullRepo.split("/");
        const repoIssues = await fetchIntegrationJson<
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
        >(
          `${GITHUB_ORIGIN}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
            repo
          )}/issues?state=open&sort=updated&per_page=10`,
          {
            providerName: "GitHub",
            accessToken: ctx.accessToken,
            allowedOrigins: [GITHUB_ORIGIN],
            headers: GITHUB_HEADERS,
          }
        );
        for (const iss of Array.isArray(repoIssues) ? repoIssues : []) {
          if (!iss.id) continue;
          const isPr = Boolean(iss.pull_request);
          items.push({
            externalId: `${isPr ? "pr" : "issue"}:${iss.id}`,
            resourceType: isPr ? "pull_request" : "issue",
            title: stripHtmlToText(
              `[${fullRepo}] #${iss.number ?? ""} ${iss.title || "Untitled"}`.trim(),
              500
            ),
            excerpt: stripHtmlToText(iss.body || `${iss.state || "open"}`, 1200) || "GitHub item",
            sourceUrl: sanitizeSourceUrl(iss.html_url),
            authorOrSender: iss.user?.login ?? null,
            occurredAt: iss.updated_at ?? null,
            visibility: defaultVis,
            metadata: { repo: fullRepo, state: iss.state ?? null },
          });
        }
      }
    } else {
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
          visibility: r.private ? defaultVis : "workspace",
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
          visibility: defaultVis,
          metadata: { state: iss.state ?? null },
        });
      }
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
  const defaultVis = resolveVisibility(ctx.config, "workspace");
  const { origin, isCustom } = await resolveSafeOrigin(ctx.config.host, GITLAB_ORIGIN);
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
      >(`${origin}/api/v4/projects?membership=true&order_by=last_activity_at&per_page=15`, {
        providerName: "GitLab",
        accessToken: ctx.accessToken,
        allowedOrigins: [origin],
        useSafeOutboundFetch: isCustom,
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
      >(`${origin}/api/v4/issues?scope=assigned_to_me&per_page=15`, {
        providerName: "GitLab",
        accessToken: ctx.accessToken,
        allowedOrigins: [origin],
        useSafeOutboundFetch: isCustom,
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
      >(`${origin}/api/v4/merge_requests?scope=assigned_to_me&per_page=15`, {
        providerName: "GitLab",
        accessToken: ctx.accessToken,
        allowedOrigins: [origin],
        useSafeOutboundFetch: isCustom,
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
        visibility: defaultVis,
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
        visibility: defaultVis,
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
        visibility: defaultVis,
        metadata: { state: mr.state ?? null },
      });
    }
  } catch (err) {
    if (err instanceof IntegrationApiError && err.permissionDenied) {
      const user = await fetchIntegrationJson<{ id?: number; username?: string; web_url?: string }>(
        `${origin}/api/v4/user`,
        {
          providerName: "GitLab",
          accessToken: ctx.accessToken,
          allowedOrigins: [origin],
          useSafeOutboundFetch: isCustom,
        }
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
  const defaultVis = resolveVisibility(ctx.config, "workspace");
  const teamKeySet = new Set(
    parseCsvList(ctx.config.teamKeys, 10).map((k) => k.toUpperCase())
  );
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
    if (
      teamKeySet.size > 0 &&
      node.team?.key &&
      !teamKeySet.has(node.team.key.toUpperCase())
    ) {
      continue;
    }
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
      visibility: defaultVis,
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
  const defaultVis = resolveVisibility(ctx.config, "workspace");
  const projectKeys = parseCsvList(ctx.config.projectKeys, 10).filter((k) =>
    /^[A-Za-z0-9_]{1,20}$/.test(k)
  );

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

  const jql =
    projectKeys.length > 0
      ? `project IN (${projectKeys.map((k) => `"${k}"`).join(",")}) AND (assignee = currentUser() OR updated >= -30d) ORDER BY updated DESC`
      : "(assignee = currentUser() OR updated >= -30d) ORDER BY updated DESC";

  const items: NormalizedIntegrationItem[] = [];
  for (const site of sites.slice(0, 2)) {
    if (!site.id) continue;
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
          visibility: defaultVis,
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
  const defaultVis = resolveVisibility(ctx.config, "workspace");
  const isPat = ctx.authType === "api_key" || ctx.accessToken.startsWith("figd_");
  const figmaHeaders = isPat ? { "X-Figma-Token": ctx.accessToken } : undefined;
  const figmaToken = isPat ? "" : ctx.accessToken;

  const me = await fetchIntegrationJson<{
    id?: string;
    handle?: string;
    email?: string;
  }>(`${FIGMA_ORIGIN}/v1/me`, {
    providerName: "Figma",
    accessToken: figmaToken,
    allowedOrigins: [FIGMA_ORIGIN],
    headers: figmaHeaders,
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

  const fileKeys = parseCsvList(ctx.config.fileKeys, 10).filter((k) =>
    /^[A-Za-z0-9_-]{8,64}$/.test(k)
  );
  const teamId = (ctx.config.teamId || "").trim();
  let partialWarning: string | undefined;

  for (const key of fileKeys) {
    try {
      const file = await fetchIntegrationJson<{
        name?: string;
        lastModified?: string;
        thumbnailUrl?: string;
        version?: string;
      }>(`${FIGMA_ORIGIN}/v1/files/${encodeURIComponent(key)}?depth=1`, {
        providerName: "Figma",
        accessToken: figmaToken,
        allowedOrigins: [FIGMA_ORIGIN],
        headers: figmaHeaders,
      });
      items.push({
        externalId: `file:${key}`,
        resourceType: "design",
        title: stripHtmlToText(file.name || `Figma File ${key}`, 500),
        excerpt: stripHtmlToText(
          `Figma design file (${key})${file.version ? ` · v${file.version}` : ""}`,
          1200
        ),
        sourceUrl: sanitizeSourceUrl(`https://www.figma.com/file/${encodeURIComponent(key)}`),
        authorOrSender: me.handle ? stripHtmlToText(me.handle, 320) : null,
        occurredAt: file.lastModified ?? null,
        visibility: defaultVis,
        metadata: { fileKey: key, thumbnailUrl: file.thumbnailUrl ?? null },
      });
    } catch (err) {
      if (err instanceof IntegrationApiError && (err.permissionDenied || err.status === 404)) {
        partialWarning = "Some configured Figma file keys could not be accessed.";
        continue;
      }
      throw err;
    }
  }

  if (/^[0-9]{4,32}$/.test(teamId)) {
    try {
      const projRes = await fetchIntegrationJson<{
        projects?: Array<{ id?: number; name?: string }>;
      }>(`${FIGMA_ORIGIN}/v1/teams/${encodeURIComponent(teamId)}/projects`, {
        providerName: "Figma",
        accessToken: figmaToken,
        allowedOrigins: [FIGMA_ORIGIN],
        headers: figmaHeaders,
      });
      for (const proj of (projRes.projects ?? []).slice(0, 10)) {
        if (!proj.id) continue;
        items.push({
          externalId: `team_project:${proj.id}`,
          resourceType: "design",
          title: stripHtmlToText(`Figma Project: ${proj.name || proj.id}`, 500),
          excerpt: `Figma team project (${teamId})`,
          sourceUrl: sanitizeSourceUrl(
            `https://www.figma.com/files/project/${encodeURIComponent(String(proj.id))}`
          ),
          authorOrSender: null,
          occurredAt: null,
          visibility: defaultVis,
          metadata: { teamId, projectId: proj.id },
        });
      }
    } catch (err) {
      if (err instanceof IntegrationApiError && (err.permissionDenied || err.status === 404)) {
        partialWarning =
          partialWarning || "Figma team projects could not be accessed with this token.";
      } else {
        throw err;
      }
    }
  }

  if (fileKeys.length === 0 && !teamId) {
    partialWarning =
      "Synced Figma account identity; add Figma File Keys or Team ID in Configure to index design files.";
  }

  return { items, deletedExternalIds: [], nextCursor: null, partialWarning };
}

// ── Sentry ──────────────────────────────────────────────────────────────────
export async function syncSentry(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const defaultVis = resolveVisibility(ctx.config, "workspace");
  const orgSlug = (ctx.config.orgSlug || "").trim();
  if (!orgSlug) {
    throw new IntegrationApiError({
      message: "Sentry Organization Slug is required in integration configuration.",
      status: 400,
      providerName: "Sentry",
    });
  }

  const { origin, isCustom } = await resolveSafeOrigin(ctx.config.host, SENTRY_ORIGIN);
  const projectSlug = (ctx.config.projectSlug || "").trim();
  const sentryQuery = projectSlug
    ? `is:unresolved project:${projectSlug}`
    : "is:unresolved";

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
    `${origin}/api/0/organizations/${encodeURIComponent(
      orgSlug
    )}/issues/?query=${encodeURIComponent(sentryQuery)}&limit=20&collapse=stats`,
    {
      providerName: "Sentry",
      accessToken: ctx.accessToken,
      allowedOrigins: [origin],
      useSafeOutboundFetch: isCustom,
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
      visibility: defaultVis,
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
  const defaultVis = resolveVisibility(ctx.config, "workspace");
  const { origin } = await resolveSafeOrigin(ctx.config.host, "https://us.posthog.com");
  const pinnedProjectId = (ctx.config.projectId || "").trim();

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

  const targetProjects = (projectsRes.results ?? [])
    .filter((p) => !pinnedProjectId || String(p.id) === pinnedProjectId)
    .slice(0, 3);

  for (const proj of targetProjects) {
    if (!proj.id) continue;
    items.push({
      externalId: `project:${proj.id}`,
      resourceType: "analytics",
      title: stripHtmlToText(`PostHog Project: ${proj.name || proj.id}`, 500),
      excerpt: "PostHog analytics project",
      sourceUrl: sanitizeSourceUrl(`${origin}/project/${encodeURIComponent(String(proj.id))}`),
      authorOrSender: null,
      occurredAt: proj.created_at ?? null,
      visibility: defaultVis,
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
          visibility: defaultVis,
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

// ── Engineering Write-Back Actions (Owner-Gated) ─────────────────────────────
export async function createGitHubIssue(params: {
  accessToken: string;
  repo: string;
  title: string;
  body?: string;
}): Promise<{ id: number; number: number; url: string }> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(params.repo)) {
    throw new IntegrationApiError({
      message: "Invalid GitHub repository format. Expected owner/repo.",
      status: 400,
      providerName: "GitHub",
    });
  }
  const [owner, repo] = params.repo.split("/");
  const res = await fetchIntegrationJson<{
    id?: number;
    number?: number;
    html_url?: string;
  }>(`${GITHUB_ORIGIN}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`, {
    providerName: "GitHub",
    accessToken: params.accessToken,
    allowedOrigins: [GITHUB_ORIGIN],
    method: "POST",
    headers: { ...GITHUB_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({
      title: params.title.slice(0, 250),
      body: params.body?.slice(0, 4000) ?? "",
    }),
  });
  return {
    id: res.id ?? 0,
    number: res.number ?? 0,
    url: sanitizeSourceUrl(res.html_url) ?? "",
  };
}

export async function createLinearIssue(params: {
  accessToken: string;
  authType: string;
  teamId: string;
  title: string;
  description?: string;
}): Promise<{ id: string; identifier: string; url: string }> {
  const cleanToken = params.accessToken.startsWith("Bearer ")
    ? params.accessToken.slice(7)
    : params.accessToken;
  const isApiKey = params.authType === "api_key" || cleanToken.startsWith("lin_api_");

  const mutation = `mutation CreateIssue($teamId: String!, $title: String!, $description: String) {
    issueCreate(input: { teamId: $teamId, title: $title, description: $description }) {
      success
      issue { id identifier url }
    }
  }`;

  const res = await fetchIntegrationJson<{
    data?: {
      issueCreate?: {
        success?: boolean;
        issue?: { id?: string; identifier?: string; url?: string };
      };
    };
    errors?: Array<{ message?: string }>;
  }>(`${LINEAR_ORIGIN}/graphql`, {
    providerName: "Linear",
    accessToken: cleanToken,
    authScheme: isApiKey ? "Raw" : "Bearer",
    allowedOrigins: [LINEAR_ORIGIN],
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: mutation,
      variables: {
        teamId: params.teamId,
        title: params.title.slice(0, 250),
        description: params.description?.slice(0, 4000) ?? "",
      },
    }),
  });

  if (Array.isArray(res.errors) && res.errors.length > 0) {
    throw new IntegrationApiError({
      message: (res.errors[0]?.message || "Linear issueCreate failed").slice(0, 300),
      status: 400,
      providerName: "Linear",
    });
  }
  const issue = res.data?.issueCreate?.issue;
  return {
    id: issue?.id ?? "",
    identifier: issue?.identifier ?? "",
    url: sanitizeSourceUrl(issue?.url) ?? "",
  };
}

export async function createJiraIssue(params: {
  accessToken: string;
  cloudId: string;
  projectKey: string;
  summary: string;
  description?: string;
}): Promise<{ id: string; key: string }> {
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(params.cloudId) || !/^[A-Z0-9_]{1,20}$/i.test(params.projectKey)) {
    throw new IntegrationApiError({
      message: "Invalid Jira cloudId or projectKey.",
      status: 400,
      providerName: "Jira",
    });
  }
  const res = await fetchIntegrationJson<{ id?: string; key?: string }>(
    `${ATLASSIAN_ORIGIN}/ex/jira/${encodeURIComponent(params.cloudId)}/rest/api/3/issue`,
    {
      providerName: "Jira",
      accessToken: params.accessToken,
      allowedOrigins: [ATLASSIAN_ORIGIN],
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          project: { key: params.projectKey },
          summary: params.summary.slice(0, 250),
          issuetype: { name: "Task" },
          description: params.description
            ? {
                type: "doc",
                version: 1,
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: params.description.slice(0, 3000) }],
                  },
                ],
              }
            : undefined,
        },
      }),
    }
  );
  return { id: res.id ?? "", key: res.key ?? "" };
}
