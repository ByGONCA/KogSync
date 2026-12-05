import crypto from "node:crypto";
import { INTEGRATION_BY_ID } from "@/lib/integrations/catalog";

export interface OAuthProviderSpec {
  clientIdEnv: string;
  clientSecretEnv: string;
  authorizeUrl: string | ((extraConfig: Record<string, string>) => string);
  tokenUrl: string | ((extraConfig: Record<string, string>) => string);
  usePkce: boolean;
  tokenAuthMethod: "body" | "basic";
  supportsRefresh: boolean;
  includeScopeOnRefresh?: boolean;
  revokeUrl?: string;
  revokeStyle?: "rfc7009_body" | "rfc7009_basic" | "bearer_post" | "square";
  extraAuthParams?: Record<string, string>;
}

const MICROSOFT_OAUTH: OAuthProviderSpec = {
  clientIdEnv: "MICROSOFT_CLIENT_ID",
  clientSecretEnv: "MICROSOFT_CLIENT_SECRET",
  authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
  tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  usePkce: true,
  tokenAuthMethod: "body",
  supportsRefresh: true,
  includeScopeOnRefresh: true,
  extraAuthParams: { response_mode: "query" },
};

const GOOGLE_OAUTH: OAuthProviderSpec = {
  clientIdEnv: "GOOGLE_CLIENT_ID",
  clientSecretEnv: "GOOGLE_CLIENT_SECRET",
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  usePkce: true,
  tokenAuthMethod: "body",
  supportsRefresh: true,
  revokeUrl: "https://oauth2.googleapis.com/revoke",
  revokeStyle: "rfc7009_body",
  extraAuthParams: {
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
  },
};

export const OAUTH_PROVIDER_REGISTRY: Record<string, OAuthProviderSpec> = {
  // Shared Microsoft 365 OAuth infrastructure
  outlook: MICROSOFT_OAUTH,
  "outlook-calendar": MICROSOFT_OAUTH,
  "microsoft-teams": MICROSOFT_OAUTH,
  onedrive: MICROSOFT_OAUTH,
  sharepoint: MICROSOFT_OAUTH,

  // Shared Google Workspace OAuth infrastructure
  gmail: GOOGLE_OAUTH,
  "google-calendar": GOOGLE_OAUTH,
  "google-meet": GOOGLE_OAUTH,
  "google-drive": GOOGLE_OAUTH,
  "google-docs": GOOGLE_OAUTH,
  "google-sheets": GOOGLE_OAUTH,

  // Communication
  slack: {
    clientIdEnv: "SLACK_CLIENT_ID",
    clientSecretEnv: "SLACK_CLIENT_SECRET",
    authorizeUrl: "https://slack.com/oauth/v2/authorize",
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    usePkce: false,
    tokenAuthMethod: "body",
    supportsRefresh: false,
    revokeUrl: "https://slack.com/api/auth.revoke",
    revokeStyle: "bearer_post",
  },
  discord: {
    clientIdEnv: "DISCORD_CLIENT_ID",
    clientSecretEnv: "DISCORD_CLIENT_SECRET",
    authorizeUrl: "https://discord.com/api/oauth2/authorize",
    tokenUrl: "https://discord.com/api/oauth2/token",
    usePkce: true,
    tokenAuthMethod: "body",
    supportsRefresh: true,
    revokeUrl: "https://discord.com/api/oauth2/token/revoke",
    revokeStyle: "rfc7009_body",
  },
  zoom: {
    clientIdEnv: "ZOOM_CLIENT_ID",
    clientSecretEnv: "ZOOM_CLIENT_SECRET",
    authorizeUrl: "https://zoom.us/oauth/authorize",
    tokenUrl: "https://zoom.us/oauth/token",
    usePkce: true,
    tokenAuthMethod: "basic",
    supportsRefresh: true,
    revokeUrl: "https://zoom.us/oauth/revoke",
    revokeStyle: "rfc7009_basic",
  },

  // Engineering
  github: {
    clientIdEnv: "GITHUB_CLIENT_ID",
    clientSecretEnv: "GITHUB_CLIENT_SECRET",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    usePkce: true,
    tokenAuthMethod: "body",
    supportsRefresh: false,
  },
  gitlab: {
    clientIdEnv: "GITLAB_CLIENT_ID",
    clientSecretEnv: "GITLAB_CLIENT_SECRET",
    authorizeUrl: "https://gitlab.com/oauth/authorize",
    tokenUrl: "https://gitlab.com/oauth/token",
    usePkce: true,
    tokenAuthMethod: "body",
    supportsRefresh: true,
    revokeUrl: "https://gitlab.com/oauth/revoke",
    revokeStyle: "rfc7009_body",
  },
  linear: {
    clientIdEnv: "LINEAR_CLIENT_ID",
    clientSecretEnv: "LINEAR_CLIENT_SECRET",
    authorizeUrl: "https://linear.app/oauth/authorize",
    tokenUrl: "https://api.linear.app/oauth/token",
    usePkce: true,
    tokenAuthMethod: "body",
    supportsRefresh: false,
    revokeUrl: "https://api.linear.app/oauth/revoke",
    revokeStyle: "bearer_post",
  },
  jira: {
    clientIdEnv: "ATLASSIAN_CLIENT_ID",
    clientSecretEnv: "ATLASSIAN_CLIENT_SECRET",
    authorizeUrl: "https://auth.atlassian.com/authorize",
    tokenUrl: "https://auth.atlassian.com/oauth/token",
    usePkce: true,
    tokenAuthMethod: "body",
    supportsRefresh: true,
    extraAuthParams: { audience: "api.atlassian.com", prompt: "consent" },
  },
  figma: {
    clientIdEnv: "FIGMA_CLIENT_ID",
    clientSecretEnv: "FIGMA_CLIENT_SECRET",
    authorizeUrl: "https://www.figma.com/oauth",
    tokenUrl: "https://api.figma.com/v1/oauth/token",
    usePkce: true,
    tokenAuthMethod: "basic",
    supportsRefresh: true,
  },

  // Project Management
  asana: {
    clientIdEnv: "ASANA_CLIENT_ID",
    clientSecretEnv: "ASANA_CLIENT_SECRET",
    authorizeUrl: "https://app.asana.com/-/oauth_authorize",
    tokenUrl: "https://app.asana.com/-/oauth_token",
    usePkce: true,
    tokenAuthMethod: "body",
    supportsRefresh: true,
    revokeUrl: "https://app.asana.com/-/oauth_revoke",
    revokeStyle: "rfc7009_body",
  },
  clickup: {
    clientIdEnv: "CLICKUP_CLIENT_ID",
    clientSecretEnv: "CLICKUP_CLIENT_SECRET",
    authorizeUrl: "https://app.clickup.com/api",
    tokenUrl: "https://api.clickup.com/api/v2/oauth/token",
    usePkce: false,
    tokenAuthMethod: "body",
    supportsRefresh: false,
  },

  // Finance & Payments
  stripe: {
    clientIdEnv: "STRIPE_CLIENT_ID",
    clientSecretEnv: "STRIPE_SECRET_KEY",
    authorizeUrl: "https://connect.stripe.com/oauth/authorize",
    tokenUrl: "https://connect.stripe.com/oauth/token",
    usePkce: false,
    tokenAuthMethod: "body",
    supportsRefresh: false,
  },
  paypal: {
    clientIdEnv: "PAYPAL_CLIENT_ID",
    clientSecretEnv: "PAYPAL_CLIENT_SECRET",
    authorizeUrl: (cfg) =>
      cfg.environment === "sandbox"
        ? "https://www.sandbox.paypal.com/signin/authorize"
        : "https://www.paypal.com/signin/authorize",
    tokenUrl: (cfg) =>
      cfg.environment === "sandbox"
        ? "https://api-m.sandbox.paypal.com/v1/oauth2/token"
        : "https://api-m.paypal.com/v1/oauth2/token",
    usePkce: false,
    tokenAuthMethod: "basic",
    supportsRefresh: true,
  },
  square: {
    clientIdEnv: "SQUARE_CLIENT_ID",
    clientSecretEnv: "SQUARE_CLIENT_SECRET",
    authorizeUrl: "https://connect.squareup.com/oauth2/authorize",
    tokenUrl: "https://connect.squareup.com/oauth2/token",
    usePkce: true,
    tokenAuthMethod: "body",
    supportsRefresh: true,
    revokeUrl: "https://connect.squareup.com/oauth2/revoke",
    revokeStyle: "square",
  },

  // E-commerce
  shopify: {
    clientIdEnv: "SHOPIFY_CLIENT_ID",
    clientSecretEnv: "SHOPIFY_CLIENT_SECRET",
    authorizeUrl: (cfg) => `https://${cfg.shopDomain}/admin/oauth/authorize`,
    tokenUrl: (cfg) => `https://${cfg.shopDomain}/admin/oauth/access_token`,
    usePkce: false,
    tokenAuthMethod: "body",
    supportsRefresh: false,
  },

  // Accounting
  quickbooks: {
    clientIdEnv: "QUICKBOOKS_CLIENT_ID",
    clientSecretEnv: "QUICKBOOKS_CLIENT_SECRET",
    authorizeUrl: "https://appcenter.intuit.com/connect/oauth2",
    tokenUrl: "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
    usePkce: false,
    tokenAuthMethod: "basic",
    supportsRefresh: true,
    revokeUrl: "https://developer.api.intuit.com/v2/oauth2/tokens/revoke",
    revokeStyle: "rfc7009_basic",
  },
  xero: {
    clientIdEnv: "XERO_CLIENT_ID",
    clientSecretEnv: "XERO_CLIENT_SECRET",
    authorizeUrl: "https://login.xero.com/identity/connect/authorize",
    tokenUrl: "https://identity.xero.com/connect/token",
    usePkce: true,
    tokenAuthMethod: "basic",
    supportsRefresh: true,
    revokeUrl: "https://identity.xero.com/connect/revocation",
    revokeStyle: "rfc7009_basic",
  },
};

export function getOAuthCredentials(providerId: string): {
  spec: OAuthProviderSpec;
  clientId: string;
  clientSecret: string;
} | null {
  const spec = OAUTH_PROVIDER_REGISTRY[providerId];
  if (!spec) return null;
  const clientId = process.env[spec.clientIdEnv]?.trim();
  const clientSecret = process.env[spec.clientSecretEnv]?.trim();
  if (!clientId || !clientSecret) return null;
  return { spec, clientId, clientSecret };
}

export function getOAuthReadinessMap(): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const [providerId] of Object.entries(OAUTH_PROVIDER_REGISTRY)) {
    map[providerId] = Boolean(getOAuthCredentials(providerId));
  }
  return map;
}

export function generateOAuthState(): { rawState: string; stateHash: string } {
  const rawState = crypto.randomBytes(32).toString("base64url");
  const stateHash = hashOAuthState(rawState);
  return { rawState, stateHash };
}

export function hashOAuthState(rawState: string): string {
  return crypto.createHash("sha256").update(rawState, "utf8").digest("hex");
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(48).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier, "utf8")
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function isValidShopifyDomain(domain: string): boolean {
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(domain.trim());
}

export function getIntegrationScopes(providerId: string): string[] {
  return INTEGRATION_BY_ID.get(providerId)?.scopes ?? [];
}

/**
 * Returns true if an OAuth access token is expired or within `skewSeconds` of expiring.
 */
export function isTokenExpiredOrExpiring(
  tokenExpiresAt: string | null | undefined,
  skewSeconds = 120,
  nowMs = Date.now()
): boolean {
  if (!tokenExpiresAt) return false;
  const expiresMs = Date.parse(tokenExpiresAt);
  if (Number.isNaN(expiresMs)) return false;
  return expiresMs <= nowMs + skewSeconds * 1000;
}

export interface RefreshTokenOutcome {
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiresAt?: string | null;
  scopes?: string[];
  reconnectRequired?: boolean;
  error?: string;
}

// Per-(workspaceId, providerId) coalescing map to prevent concurrent refresh-token rotation races
const inFlightRefreshes = new Map<string, Promise<RefreshTokenOutcome>>();

export interface DistributedRefreshLock {
  acquire: (lockOwner: string) => Promise<boolean>;
  release: (lockOwner: string) => Promise<void>;
  readLatestToken?: () => Promise<{
    accessToken: string;
    refreshToken: string | null;
    tokenExpiresAt: string | null;
  } | null>;
}

export async function refreshOAuthTokenWithLock(params: {
  workspaceId: string;
  providerId: string;
  refreshToken: string;
  extraConfig?: Record<string, string>;
  distributedLock?: DistributedRefreshLock;
  onRefreshed?: (outcome: RefreshTokenOutcome) => Promise<void>;
}): Promise<RefreshTokenOutcome> {
  const lockKey = `${params.workspaceId}:${params.providerId}`;
  const existing = inFlightRefreshes.get(lockKey);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<RefreshTokenOutcome> => {
    const lockOwner = crypto.randomUUID();
    let acquiredDistributed = false;

    if (params.distributedLock) {
      acquiredDistributed = await params.distributedLock.acquire(lockOwner);
      if (!acquiredDistributed) {
        // Another instance holds the lock; wait up to ~5s and read rotated token if available
        for (const delayMs of [250, 500, 750, 1000, 1250, 1250]) {
          await new Promise((r) => setTimeout(r, delayMs));
          if (params.distributedLock.readLatestToken) {
            const latest = await params.distributedLock.readLatestToken();
            if (
              latest?.accessToken &&
              !isTokenExpiredOrExpiring(latest.tokenExpiresAt)
            ) {
              return {
                ok: true,
                accessToken: latest.accessToken,
                refreshToken: latest.refreshToken ?? undefined,
                tokenExpiresAt: latest.tokenExpiresAt,
              };
            }
          }
        }
        return {
          ok: false,
          reconnectRequired: false,
          error: "Token refresh already in progress. Please retry.",
        };
      }
    }

    try {
    const creds = getOAuthCredentials(params.providerId);
    if (!creds) {
      return {
        ok: false,
        reconnectRequired: false,
        error: "OAuth application credentials are not configured.",
      };
    }

    if (!creds.spec.supportsRefresh) {
      return {
        ok: false,
        reconnectRequired: true,
        error: "This provider does not support token refresh. Please reconnect.",
      };
    }

    const tokenUrl =
      typeof creds.spec.tokenUrl === "function"
        ? creds.spec.tokenUrl(params.extraConfig ?? {})
        : creds.spec.tokenUrl;

    const form = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: params.refreshToken,
    });

    if (creds.spec.includeScopeOnRefresh) {
      const scopes = getIntegrationScopes(params.providerId);
      if (scopes.length > 0) form.set("scope", scopes.join(" "));
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    };

    if (creds.spec.tokenAuthMethod === "basic") {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
      headers.Authorization = `Basic ${basic}`;
    } else {
      form.set("client_id", creds.clientId);
      form.set("client_secret", creds.clientSecret);
    }

    let res: Response;
    try {
      res = await fetch(tokenUrl, {
        method: "POST",
        headers,
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
    } catch {
      return {
        ok: false,
        reconnectRequired: false,
        error: "Provider unreachable during token refresh.",
      };
    }

    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const accessToken =
      typeof body?.access_token === "string" ? body.access_token : "";

    if (!res.ok || !accessToken) {
      const oauthErr = typeof body?.error === "string" ? body.error : "";
      const isRevokedOrInvalid =
        res.status === 400 ||
        res.status === 401 ||
        oauthErr === "invalid_grant" ||
        oauthErr === "invalid_token";
      return {
        ok: false,
        reconnectRequired: isRevokedOrInvalid,
        error: isRevokedOrInvalid
          ? "Authorization expired or was revoked. Please reconnect."
          : `Provider token refresh failed (${res.status}).`,
      };
    }

    const rotatedRefresh =
      typeof body?.refresh_token === "string" && body.refresh_token.length > 0
        ? body.refresh_token
        : params.refreshToken;
    const expiresIn =
      typeof body?.expires_in === "number" && Number.isFinite(body.expires_in)
        ? body.expires_in
        : null;
    const tokenExpiresAt =
      expiresIn !== null
        ? new Date(Date.now() + expiresIn * 1000).toISOString()
        : null;
    const scopeStr = typeof body?.scope === "string" ? body.scope : "";
    const scopes = scopeStr ? scopeStr.split(/[\s,]+/).filter(Boolean) : undefined;

    const outcome: RefreshTokenOutcome = {
      ok: true,
      accessToken,
      refreshToken: rotatedRefresh,
      tokenExpiresAt,
      scopes,
    };
    if (params.onRefreshed) {
      await params.onRefreshed(outcome);
    }
    return outcome;
    } finally {
      if (acquiredDistributed && params.distributedLock) {
        await params.distributedLock.release(lockOwner).catch(() => {});
      }
    }
  })();

  inFlightRefreshes.set(lockKey, run);
  try {
    return await run;
  } finally {
    inFlightRefreshes.delete(lockKey);
  }
}

/**
 * Best-effort upstream OAuth token revocation during disconnect.
 * Never throws; returns whether revocation was attempted and succeeded.
 */
export async function revokeProviderToken(
  providerId: string,
  accessToken: string | null,
  refreshToken: string | null
): Promise<{ attempted: boolean; revoked: boolean }> {
  const creds = getOAuthCredentials(providerId);
  const tokenToRevoke = refreshToken || accessToken;
  if (!creds?.spec.revokeUrl || !tokenToRevoke) {
    return { attempted: false, revoked: false };
  }

  try {
    const style = creds.spec.revokeStyle ?? "rfc7009_body";
    const headers: Record<string, string> = { Accept: "application/json" };
    let body: string | undefined;

    if (style === "bearer_post") {
      headers.Authorization = `Bearer ${accessToken || tokenToRevoke}`;
    } else if (style === "square") {
      headers.Authorization = `Client ${creds.clientSecret}`;
      headers["Content-Type"] = "application/json";
      body = JSON.stringify({
        client_id: creds.clientId,
        access_token: accessToken || tokenToRevoke,
      });
    } else if (style === "rfc7009_basic") {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
      headers.Authorization = `Basic ${basic}`;
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams({ token: tokenToRevoke }).toString();
    } else {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        token: tokenToRevoke,
      }).toString();
    }

    const res = await fetch(creds.spec.revokeUrl, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });

    return { attempted: true, revoked: res.ok };
  } catch {
    return { attempted: true, revoked: false };
  }
}
