import {
  readBoundedResponseText,
  safeOutboundFetch,
  signWebhookPayload,
} from "@/lib/security";
import { isValidShopifyDomain } from "./oauth";
import { humanizeIntegrationError } from "./humanize-error";

export interface VerificationResult {
  ok: boolean;
  displayLabel?: string;
  externalAccountId?: string;
  reconnectRequired?: boolean;
  permissionDenied?: boolean;
  rateLimited?: boolean;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 8000;

async function fetchJsonCheck(
  url: string,
  init: RequestInit = {},
  ssrfValidate = false
): Promise<{
  ok: boolean;
  status: number;
  data: Record<string, unknown> | unknown[] | null;
}> {
  const res = ssrfValidate
    ? await safeOutboundFetch(url, init, {
        allowRedirects: false,
        timeoutMs: REQUEST_TIMEOUT_MS,
      })
    : await fetch(url, {
        ...init,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });

  const text = await readBoundedResponseText(res);
  let data: Record<string, unknown> | unknown[] | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown> | unknown[];
    } catch {
      data = null;
    }
  }
  const isNonJsonOk = res.ok && text.trim().length > 0 && data === null;
  return { ok: res.ok && !isNonJsonOk, status: res.status, data };
}

function mapFailure(providerName: string, status: number, detail?: string): VerificationResult {
  if (status === 401) {
    return {
      ok: false,
      reconnectRequired: true,
      error: `${providerName} credentials expired or were revoked. Please reconnect.`,
    };
  }
  if (status === 403) {
    return {
      ok: false,
      permissionDenied: true,
      error: `${providerName} denied access (missing required permissions or admin consent).`,
    };
  }
  if (status === 429) {
    return {
      ok: false,
      rateLimited: true,
      error: `${providerName} rate limit reached. Try again shortly.`,
    };
  }
  if (status >= 500) {
    return {
      ok: false,
      error: `${providerName} is temporarily unavailable (HTTP ${status}).`,
    };
  }
  return {
    ok: false,
    error: humanizeIntegrationError(detail, providerName, status),
  };
}

function asObj(
  data: Record<string, unknown> | unknown[] | null
): Record<string, unknown> | null {
  return data && !Array.isArray(data) ? data : null;
}

/**
 * Performs a real, lightweight, read-only verification request against the
 * official provider API (or signed webhook delivery). Never returns a false
 * healthy status merely because credentials are stored.
 */
export async function verifyIntegrationConnection(
  providerId: string,
  secretToken: string,
  config: Record<string, string> = {}
): Promise<VerificationResult> {
  try {
    switch (providerId) {
      // ── AI Providers ────────────────────────────────────────────────────
      case "openai": {
        const res = await fetchJsonCheck("https://api.openai.com/v1/models", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        return res.ok
          ? { ok: true, displayLabel: "OpenAI API" }
          : mapFailure("OpenAI", res.status);
      }
      case "anthropic": {
        const res = await fetchJsonCheck("https://api.anthropic.com/v1/models", {
          headers: {
            "x-api-key": secretToken,
            "anthropic-version": "2023-06-01",
          },
        });
        return res.ok
          ? { ok: true, displayLabel: "Anthropic API" }
          : mapFailure("Anthropic", res.status);
      }
      case "google-gemini": {
        const res = await fetchJsonCheck(
          "https://generativelanguage.googleapis.com/v1beta/models",
          { headers: { "x-goog-api-key": secretToken } }
        );
        return res.ok
          ? { ok: true, displayLabel: "Google Gemini API" }
          : mapFailure("Google Gemini", res.status);
      }
      case "mistral": {
        const res = await fetchJsonCheck("https://api.mistral.ai/v1/models", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        return res.ok
          ? { ok: true, displayLabel: "Mistral AI API" }
          : mapFailure("Mistral AI", res.status);
      }
      case "deepseek": {
        const res = await fetchJsonCheck("https://api.deepseek.com/models", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        return res.ok
          ? { ok: true, displayLabel: "DeepSeek API" }
          : mapFailure("DeepSeek", res.status);
      }
      case "grok": {
        const res = await fetchJsonCheck("https://api.x.ai/v1/models", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        return res.ok
          ? { ok: true, displayLabel: "Grok (xAI) API" }
          : mapFailure("Grok (xAI)", res.status);
      }
      case "vercel-ai": {
        const res = await fetchJsonCheck("https://ai-gateway.vercel.sh/v1/models", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        return res.ok
          ? { ok: true, displayLabel: "Vercel AI Gateway" }
          : mapFailure("Vercel AI Gateway", res.status);
      }

      // ── Microsoft 365 (Graph API + resource-level check) ────────────────
      case "outlook":
      case "outlook-calendar":
      case "microsoft-teams":
      case "onedrive":
      case "sharepoint": {
        const headers = { Authorization: `Bearer ${secretToken}` };
        const meRes = await fetchJsonCheck("https://graph.microsoft.com/v1.0/me", {
          headers,
        });
        if (!meRes.ok) {
          return mapFailure("Microsoft 365", meRes.status);
        }
        const meObj = asObj(meRes.data);
        const label =
          (typeof meObj?.mail === "string" && meObj.mail) ||
          (typeof meObj?.userPrincipalName === "string" && meObj.userPrincipalName) ||
          "Microsoft 365";
        const id = typeof meObj?.id === "string" ? meObj.id : undefined;

        const resourceUrlMap: Record<string, string> = {
          outlook: "https://graph.microsoft.com/v1.0/me/messages?$top=1&$select=id",
          "outlook-calendar":
            "https://graph.microsoft.com/v1.0/me/calendars?$top=1&$select=id",
          "microsoft-teams": "https://graph.microsoft.com/v1.0/me/joinedTeams?$top=1",
          onedrive: "https://graph.microsoft.com/v1.0/me/drive",
          sharepoint: "https://graph.microsoft.com/v1.0/sites/root?$select=id,displayName",
        };
        const resourceRes = await fetchJsonCheck(resourceUrlMap[providerId], { headers });
        if (!resourceRes.ok) {
          if (
            (providerId === "microsoft-teams" || providerId === "sharepoint") &&
            (resourceRes.status === 400 || resourceRes.status === 401 || resourceRes.status === 403)
          ) {
            return {
              ok: false,
              error: `${
                providerId === "microsoft-teams" ? "Microsoft Teams" : "SharePoint"
              } requires a Microsoft 365 Work or School account (personal accounts are not supported).`,
            };
          }
          return mapFailure("Microsoft 365", resourceRes.status);
        }
        return { ok: true, displayLabel: label, externalAccountId: id };
      }

      // ── Google Workspace (userinfo + service/scope check) ───────────────
      case "gmail":
      case "google-calendar":
      case "google-meet":
      case "google-drive":
      case "google-docs":
      case "google-sheets": {
        const headers = { Authorization: `Bearer ${secretToken}` };
        const userRes = await fetchJsonCheck(
          "https://www.googleapis.com/oauth2/v2/userinfo",
          { headers }
        );
        if (!userRes.ok) {
          return mapFailure("Google Workspace", userRes.status);
        }
        const userObj = asObj(userRes.data);
        const email =
          typeof userObj?.email === "string" ? userObj.email : "Google Workspace";
        const id = typeof userObj?.id === "string" ? userObj.id : undefined;

        if (providerId === "gmail") {
          const r = await fetchJsonCheck(
            "https://gmail.googleapis.com/gmail/v1/users/me/profile",
            { headers }
          );
          if (!r.ok) return mapFailure("Gmail", r.status);
        } else if (providerId === "google-calendar") {
          const r = await fetchJsonCheck(
            "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1",
            { headers }
          );
          if (!r.ok) return mapFailure("Google Calendar", r.status);
        } else if (providerId === "google-drive") {
          const r = await fetchJsonCheck(
            "https://www.googleapis.com/drive/v3/about?fields=user",
            { headers }
          );
          if (!r.ok) return mapFailure("Google Drive", r.status);
        } else {
          // Verify granted scopes via POST tokeninfo (token in body, never query string)
          const requiredScopeMap: Record<string, string> = {
            "google-meet": "https://www.googleapis.com/auth/meetings.space.readonly",
            "google-docs": "https://www.googleapis.com/auth/documents.readonly",
            "google-sheets": "https://www.googleapis.com/auth/spreadsheets.readonly",
          };
          const infoRes = await fetchJsonCheck(
            "https://oauth2.googleapis.com/tokeninfo",
            {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ access_token: secretToken }).toString(),
            }
          );
          if (!infoRes.ok) return mapFailure("Google Workspace", infoRes.status);
          const infoObj = asObj(infoRes.data);
          const granted = typeof infoObj?.scope === "string" ? infoObj.scope.split(/\s+/) : [];
          if (!granted.includes(requiredScopeMap[providerId])) {
            return {
              ok: false,
              permissionDenied: true,
              error: `Missing required Google permission for ${providerId}. Please reconnect.`,
            };
          }
        }
        return { ok: true, displayLabel: email, externalAccountId: id };
      }

      // ── Communication ───────────────────────────────────────────────────
      case "slack": {
        const res = await fetchJsonCheck("https://slack.com/api/auth.test", {
          method: "POST",
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        if (!res.ok) return mapFailure("Slack", res.status);
        const obj = asObj(res.data);
        if (obj?.ok !== true) {
          const errCode = typeof obj?.error === "string" ? obj.error : "";
          const revoked = errCode === "invalid_auth" || errCode === "token_revoked";
          return {
            ok: false,
            reconnectRequired: revoked,
            error: revoked
              ? "Slack token expired or was revoked. Please reconnect."
              : "Slack token verification failed.",
          };
        }
        const team = typeof obj.team === "string" ? obj.team : "Slack Workspace";
        const teamId = typeof obj.team_id === "string" ? obj.team_id : undefined;
        return { ok: true, displayLabel: team, externalAccountId: teamId };
      }
      case "discord": {
        const authHeader = secretToken.startsWith("Bot ")
          ? secretToken
          : `Bearer ${secretToken}`;
        const res = await fetchJsonCheck("https://discord.com/api/v10/users/@me", {
          headers: { Authorization: authHeader },
        });
        if (!res.ok) return mapFailure("Discord", res.status);
        const obj = asObj(res.data);
        const username = typeof obj?.username === "string" ? obj.username : "Discord";
        const id = typeof obj?.id === "string" ? obj.id : undefined;
        return { ok: true, displayLabel: username, externalAccountId: id };
      }
      case "zoom": {
        const res = await fetchJsonCheck("https://api.zoom.us/v2/users/me", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        if (!res.ok) return mapFailure("Zoom", res.status);
        const obj = asObj(res.data);
        const email = typeof obj?.email === "string" ? obj.email : "Zoom";
        const id = typeof obj?.id === "string" ? obj.id : undefined;
        return { ok: true, displayLabel: email, externalAccountId: id };
      }

      // ── Engineering ─────────────────────────────────────────────────────
      case "github": {
        const res = await fetchJsonCheck("https://api.github.com/user", {
          headers: {
            Authorization: `Bearer ${secretToken}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "KogSync-Integrations",
          },
        });
        if (!res.ok) return mapFailure("GitHub", res.status);
        const obj = asObj(res.data);
        const login = typeof obj?.login === "string" ? `@${obj.login}` : "GitHub";
        const id = obj?.id !== undefined ? String(obj.id) : undefined;
        return { ok: true, displayLabel: login, externalAccountId: id };
      }
      case "gitlab": {
        const rawHost = (config.host || "https://gitlab.com").trim();
        let origin: string;
        try {
          origin = new URL(rawHost).origin;
        } catch {
          return { ok: false, error: "Invalid GitLab host URL" };
        }
        const res = await fetchJsonCheck(
          `${origin}/api/v4/user`,
          { headers: { Authorization: `Bearer ${secretToken}` } },
          Boolean(config.host)
        );
        if (!res.ok) return mapFailure("GitLab", res.status);
        const obj = asObj(res.data);
        const username = typeof obj?.username === "string" ? `@${obj.username}` : "GitLab";
        const id = obj?.id !== undefined ? String(obj.id) : undefined;
        return { ok: true, displayLabel: username, externalAccountId: id };
      }
      case "linear": {
        const res = await fetchJsonCheck("https://api.linear.app/graphql", {
          method: "POST",
          headers: {
            Authorization: secretToken.startsWith("lin_api_")
              ? secretToken
              : `Bearer ${secretToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ query: "{ viewer { id name email } }" }),
        });
        if (!res.ok) return mapFailure("Linear", res.status);
        const obj = asObj(res.data);
        const viewer = (obj?.data as Record<string, unknown> | undefined)?.viewer as
          | Record<string, unknown>
          | undefined;
        if (!viewer) {
          return { ok: false, error: "Linear token verification failed." };
        }
        const label =
          (typeof viewer.email === "string" && viewer.email) ||
          (typeof viewer.name === "string" && viewer.name) ||
          "Linear";
        const id = typeof viewer.id === "string" ? viewer.id : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }
      case "jira": {
        const res = await fetchJsonCheck("https://api.atlassian.com/me", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        if (!res.ok) return mapFailure("Jira", res.status);
        const obj = asObj(res.data);
        const email = typeof obj?.email === "string" ? obj.email : "Jira";
        const id = typeof obj?.account_id === "string" ? obj.account_id : undefined;
        return { ok: true, displayLabel: email, externalAccountId: id };
      }
      case "figma": {
        const headerName = secretToken.startsWith("figd_") ? "X-Figma-Token" : "Authorization";
        const headerVal = secretToken.startsWith("figd_")
          ? secretToken
          : `Bearer ${secretToken}`;
        const res = await fetchJsonCheck("https://api.figma.com/v1/me", {
          headers: { [headerName]: headerVal },
        });
        if (!res.ok) return mapFailure("Figma", res.status);
        const obj = asObj(res.data);
        const label =
          (typeof obj?.email === "string" && obj.email) ||
          (typeof obj?.handle === "string" && obj.handle) ||
          "Figma";
        const id = typeof obj?.id === "string" ? obj.id : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }
      case "sentry": {
        const org = (config.orgSlug || "").trim();
        if (!org) return { ok: false, error: "Organization slug is required" };
        const rawHost = (config.host || "https://sentry.io").trim();
        let origin: string;
        try {
          origin = new URL(rawHost).origin;
        } catch {
          return { ok: false, error: "Invalid Sentry host URL" };
        }
        const res = await fetchJsonCheck(
          `${origin}/api/0/organizations/${encodeURIComponent(org)}/`,
          { headers: { Authorization: `Bearer ${secretToken}` } },
          Boolean(config.host)
        );
        if (!res.ok) return mapFailure("Sentry", res.status);
        const obj = asObj(res.data);
        const name = typeof obj?.name === "string" ? obj.name : org;
        return { ok: true, displayLabel: name, externalAccountId: org };
      }
      case "posthog": {
        const rawHost = (config.host || "https://us.posthog.com").trim();
        let origin: string;
        try {
          origin = new URL(rawHost).origin;
        } catch {
          return { ok: false, error: "Invalid PostHog host URL" };
        }
        const res = await fetchJsonCheck(
          `${origin}/api/users/@me/`,
          { headers: { Authorization: `Bearer ${secretToken}` } },
          true
        );
        if (!res.ok) return mapFailure("PostHog", res.status);
        const obj = asObj(res.data);
        const email =
          typeof obj?.email === "string" ? obj.email : new URL(rawHost).hostname;
        return { ok: true, displayLabel: email };
      }

      // ── Project Management ──────────────────────────────────────────────
      case "asana": {
        const res = await fetchJsonCheck("https://app.asana.com/api/1.0/users/me", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        if (!res.ok) return mapFailure("Asana", res.status);
        const obj = asObj(res.data);
        const data = obj?.data as Record<string, unknown> | undefined;
        const label =
          (typeof data?.email === "string" && data.email) ||
          (typeof data?.name === "string" && data.name) ||
          "Asana";
        const id = typeof data?.gid === "string" ? data.gid : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }
      case "clickup": {
        const res = await fetchJsonCheck("https://api.clickup.com/api/v2/user", {
          headers: { Authorization: secretToken },
        });
        if (!res.ok) return mapFailure("ClickUp", res.status);
        const obj = asObj(res.data);
        const user = obj?.user as Record<string, unknown> | undefined;
        const label =
          (typeof user?.email === "string" && user.email) ||
          (typeof user?.username === "string" && user.username) ||
          "ClickUp";
        const id = user?.id !== undefined ? String(user.id) : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }
      case "trello": {
        const apiKey = (config.apiKey || "").trim();
        if (!apiKey) return { ok: false, error: "Trello API Key is required" };
        const res = await fetchJsonCheck("https://api.trello.com/1/members/me", {
          headers: {
            Authorization: `OAuth oauth_consumer_key="${encodeURIComponent(apiKey)}", oauth_token="${encodeURIComponent(secretToken)}"`,
          },
        });
        if (!res.ok) return mapFailure("Trello", res.status);
        const obj = asObj(res.data);
        const label =
          (typeof obj?.username === "string" && `@${obj.username}`) || "Trello";
        const id = typeof obj?.id === "string" ? obj.id : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }

      // ── Finance & Payments ──────────────────────────────────────────────
      case "stripe": {
        const res = await fetchJsonCheck("https://api.stripe.com/v1/account", {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        if (!res.ok) return mapFailure("Stripe", res.status);
        const obj = asObj(res.data);
        const label =
          (typeof obj?.email === "string" && obj.email) ||
          (typeof obj?.id === "string" && obj.id) ||
          "Stripe";
        const id = typeof obj?.id === "string" ? obj.id : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }
      case "paypal": {
        const isSandbox =
          config.environment?.toLowerCase() === "sandbox" ||
          (config.environment?.toLowerCase() !== "live" && process.env.PAYPAL_SANDBOX === "true");
        const base = isSandbox
          ? "https://api-m.sandbox.paypal.com"
          : "https://api-m.paypal.com";
        const res = await fetchJsonCheck(
          `${base}/v1/identity/oauth2/userinfo?schema=paypalv1.1`,
          { headers: { Authorization: `Bearer ${secretToken}` } }
        );
        if (!res.ok) return mapFailure("PayPal", res.status);
        const obj = asObj(res.data);
        const label =
          (typeof obj?.name === "string" && obj.name) ||
          (typeof obj?.user_id === "string" && obj.user_id) ||
          "PayPal";
        return { ok: true, displayLabel: label };
      }
      case "square": {
        const sqBase =
          config.environment?.toLowerCase() === "sandbox"
            ? "https://connect.squareupsandbox.com"
            : "https://connect.squareup.com";
        const res = await fetchJsonCheck(`${sqBase}/v2/merchants/me`, {
          headers: { Authorization: `Bearer ${secretToken}` },
        });
        if (!res.ok) return mapFailure("Square", res.status);
        const obj = asObj(res.data);
        const merchant = obj?.merchant as Record<string, unknown> | undefined;
        const label =
          (typeof merchant?.business_name === "string" && merchant.business_name) ||
          "Square";
        const id = typeof merchant?.id === "string" ? merchant.id : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }

      // ── E-commerce ──────────────────────────────────────────────────────
      case "shopify": {
        const domain = (config.shopDomain || "").trim().toLowerCase();
        if (!domain) return { ok: false, error: "Shop domain is required" };
        if (!isValidShopifyDomain(domain)) {
          return { ok: false, error: "Invalid Shopify domain (*.myshopify.com)" };
        }
        const res = await fetchJsonCheck(
          `https://${domain}/admin/api/2025-01/shop.json`,
          { headers: { "X-Shopify-Access-Token": secretToken } },
          true
        );
        if (!res.ok) return mapFailure("Shopify", res.status);
        const obj = asObj(res.data);
        const shop = obj?.shop as Record<string, unknown> | undefined;
        const label = (typeof shop?.name === "string" && shop.name) || domain;
        return { ok: true, displayLabel: label, externalAccountId: domain };
      }

      // ── Accounting (Real upstream checks) ───────────────────────────────
      case "quickbooks": {
        const realmId = (config.realmId || "").trim();
        if (!realmId) {
          return {
            ok: false,
            reconnectRequired: true,
            error: "Missing QuickBooks Company ID (realmId). Please reconnect.",
          };
        }
        const isQbSandbox =
          config.environment?.toLowerCase() === "sandbox" ||
          (config.environment?.toLowerCase() !== "live" && process.env.QUICKBOOKS_SANDBOX === "true");
        const base = isQbSandbox
          ? "https://sandbox-quickbooks.api.intuit.com"
          : "https://quickbooks.api.intuit.com";
        const res = await fetchJsonCheck(
          `${base}/v3/company/${encodeURIComponent(realmId)}/companyinfo/${encodeURIComponent(realmId)}`,
          {
            headers: {
              Authorization: `Bearer ${secretToken}`,
              Accept: "application/json",
            },
          }
        );
        if (!res.ok) return mapFailure("QuickBooks", res.status);
        const obj = asObj(res.data);
        const info = obj?.CompanyInfo as Record<string, unknown> | undefined;
        const label =
          (typeof info?.CompanyName === "string" && info.CompanyName) ||
          `Company ${realmId}`;
        return { ok: true, displayLabel: label, externalAccountId: realmId };
      }
      case "xero": {
        const res = await fetchJsonCheck("https://api.xero.com/connections", {
          headers: {
            Authorization: `Bearer ${secretToken}`,
            Accept: "application/json",
          },
        });
        if (!res.ok) return mapFailure("Xero", res.status);
        const tenants = Array.isArray(res.data) ? res.data : [];
        const first = tenants[0] as Record<string, unknown> | undefined;
        if (!first) {
          return {
            ok: false,
            permissionDenied: true,
            error: "No Xero organization authorized. Please reconnect.",
          };
        }
        const label =
          (typeof first.tenantName === "string" && first.tenantName) || "Xero";
        const id = typeof first.tenantId === "string" ? first.tenantId : undefined;
        return { ok: true, displayLabel: label, externalAccountId: id };
      }

      // ── Automation (Webhooks / Zapier) ──────────────────────────────────
      case "webhooks":
      case "zapier": {
        const rawUrl = (config.webhookUrl || "").trim();
        const timestamp = Math.floor(Date.now() / 1000);
        const payload = JSON.stringify({
          event: "kogsync.webhook.test",
          provider: providerId,
          timestamp,
        });
        const signature = signWebhookPayload(payload, secretToken, timestamp);
        const res = await safeOutboundFetch(
          rawUrl,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-KogSync-Timestamp": String(timestamp),
              "X-KogSync-Signature-256": signature,
            },
            body: payload,
          },
          { allowHttpInDev: true, allowRedirects: false, timeoutMs: REQUEST_TIMEOUT_MS }
        );
        return res.ok
          ? { ok: true, displayLabel: new URL(rawUrl).hostname }
          : mapFailure(
              providerId === "zapier" ? "Zapier" : "Webhook",
              res.status,
              `Endpoint responded with status ${res.status}.`
            );
      }

      default:
        return { ok: false, error: "Unsupported integration provider" };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Verification request failed",
    };
  }
}
