import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { checkDistributedRateLimit, verifySameOrigin } from "@/lib/security";
import { INTEGRATION_BY_ID, INTEGRATION_CATALOG } from "@/lib/integrations/catalog";
import {
  generateOAuthState,
  generatePkcePair,
  getIntegrationScopes,
  getOAuthCredentials,
  isValidShopifyDomain,
} from "@/lib/integrations/oauth";

const ALLOWED_REDIRECT_PATHS = new Set([
  "/settings/integrations",
  "/emails",
  "/inbox",
  "/calendar",
]);

const OAuthStartBodySchema = z
  .object({
    shopDomain: z.string().trim().max(128).optional(),
    environment: z.enum(["live", "sandbox"]).optional(),
    redirectAfter: z.string().trim().max(64).optional(),
    bundleEcosystem: z.enum(["google_workspace", "microsoft365"]).optional(),
  })
  .optional();

export async function POST(
  req: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { provider } = await context.params;
    const appUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

    const { workspace, membership, error: wsError } = await getCurrentUserWorkspace();
    if (!workspace || !membership) {
      return NextResponse.json(
        { error: wsError === "Unauthorized" ? "Unauthorized" : "Workspace not found" },
        { status: wsError === "Unauthorized" ? 401 : 404 }
      );
    }

    if (membership.role !== "owner") {
      return NextResponse.json(
        { error: "Only workspace owners can connect OAuth integrations." },
        { status: 403 }
      );
    }

    const rate = await checkDistributedRateLimit(
      `oauth-start:${workspace.id}`,
      20,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many attempts. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const item = INTEGRATION_BY_ID.get(provider);
    if (!item || (item.authMode !== "oauth2" && item.authMode !== "oauth2_or_key")) {
      return NextResponse.json(
        { error: "OAuth is not supported for this integration." },
        { status: 400 }
      );
    }

    const creds = getOAuthCredentials(provider);
    if (!creds) {
      return NextResponse.json(
        { error: `OAuth app credentials are not configured for ${item.name}.` },
        { status: 400 }
      );
    }

    const rawBody = await req.json().catch(() => undefined);
    const parsedBody = OAuthStartBodySchema.safeParse(rawBody);
    const reqUrl = new URL(req.url);

    const extraConfig: Record<string, string> = {};
    if (provider === "shopify") {
      const shopDomain = (
        (parsedBody.success ? parsedBody.data?.shopDomain : undefined) ||
        reqUrl.searchParams.get("shopDomain") ||
        ""
      )
        .trim()
        .toLowerCase();
      if (!isValidShopifyDomain(shopDomain)) {
        return NextResponse.json(
          { error: "Enter a valid *.myshopify.com domain." },
          { status: 400 }
        );
      }
      extraConfig.shopDomain = shopDomain;
    }

    if (provider === "paypal") {
      const requestedEnv = parsedBody.success ? parsedBody.data?.environment : undefined;
      extraConfig.environment =
        requestedEnv ?? (process.env.PAYPAL_SANDBOX === "true" ? "sandbox" : "live");
    }

    const requestedBundle = parsedBody.success ? parsedBody.data?.bundleEcosystem : undefined;
    if (requestedBundle) {
      if (item.ecosystem !== requestedBundle) {
        return NextResponse.json(
          { error: "Bundle ecosystem does not match the selected provider." },
          { status: 400 }
        );
      }
      extraConfig.bundleEcosystem = requestedBundle;
    }

    const { rawState, stateHash } = generateOAuthState();
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const requestedRedirect = parsedBody.success ? parsedBody.data?.redirectAfter : undefined;
    const redirectAfter =
      requestedRedirect && ALLOWED_REDIRECT_PATHS.has(requestedRedirect)
        ? requestedRedirect
        : "/settings/integrations";

    const supabase = await createClient();
    const { error: stateErr } = await supabase.from("oauth_states").insert({
      state_hash: stateHash,
      workspace_id: workspace.id,
      user_id: membership.user_id,
      provider_id: provider,
      code_verifier: codeVerifier,
      redirect_after: redirectAfter,
      extra_config: extraConfig,
      expires_at: expiresAt,
    });

    if (stateErr) {
      logger.error("Failed to persist OAuth state", { error: stateErr.message, provider });
      return NextResponse.json(
        { error: "Failed to initialize OAuth session." },
        { status: 500 }
      );
    }

    const authorizeBase =
      typeof creds.spec.authorizeUrl === "function"
        ? creds.spec.authorizeUrl(extraConfig)
        : creds.spec.authorizeUrl;

    const authUrl = new URL(authorizeBase);
    authUrl.searchParams.set("client_id", creds.clientId);
    authUrl.searchParams.set(
      "redirect_uri",
      `${appUrl}/api/integrations/oauth/${provider}/callback`
    );
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("state", rawState);

    const scopes = extraConfig.bundleEcosystem
      ? Array.from(
          new Set(
            INTEGRATION_CATALOG.filter((c) => c.ecosystem === extraConfig.bundleEcosystem).flatMap(
              (c) => getIntegrationScopes(c.id)
            )
          )
        )
      : getIntegrationScopes(provider);
    if (scopes.length > 0) {
      authUrl.searchParams.set("scope", scopes.join(" "));
    }

    if (creds.spec.usePkce) {
      authUrl.searchParams.set("code_challenge", codeChallenge);
      authUrl.searchParams.set("code_challenge_method", "S256");
    }

    if (creds.spec.extraAuthParams) {
      for (const [k, v] of Object.entries(creds.spec.extraAuthParams)) {
        authUrl.searchParams.set(k, v);
      }
    }

    return NextResponse.json({ authUrl: authUrl.toString() });
  } catch (err) {
    logger.error("Unexpected error in POST /api/integrations/oauth/[provider]/start", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
