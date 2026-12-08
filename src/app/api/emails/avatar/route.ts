import crypto from "node:crypto";
import dns from "node:dns/promises";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserWorkspace } from "@/lib/workspace";
import { checkDistributedRateLimit, validateOutboundUrl } from "@/lib/security";

const QuerySchema = z.object({
  email: z.string().trim().email().max(320),
});

const PERSONAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
]);

function extractRootDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at === -1) return null;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain || PERSONAL_DOMAINS.has(domain)) return null;
  const parts = domain.split(".");
  return parts.length >= 3 ? parts.slice(-2).join(".") : domain;
}

async function resolveBimiLogo(domain: string): Promise<string | null> {
  const candidates = [domain];
  try {
    for (const d of candidates) {
      const records = await Promise.race([
        dns.resolveTxt(`default._bimi.${d}`),
        new Promise<string[][]>((resolve) => setTimeout(() => resolve([]), 1500)),
      ]);
      const joined = records.flat().join("");
      const match = joined.match(/\bl\s*=\s*(https:\/\/[^\s;]+)/i);
      if (match?.[1]) {
        try {
          const checkedUrl = await validateOutboundUrl(match[1].trim());
          return checkedUrl.toString();
        } catch {
          // Invalid BIMI URL
        }
      }
    }
  } catch {
    // No BIMI record
  }
  return null;
}

async function resolveGravatar(email: string): Promise<string | null> {
  const hash = crypto.createHash("md5").update(email.trim().toLowerCase()).digest("hex");
  const url = `https://www.gravatar.com/avatar/${hash}?d=404&s=64`;
  try {
    const res = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(1500),
      cache: "force-cache",
    });
    return res.ok ? url : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const { workspace, membership } = await getCurrentUserWorkspace();
  if (!workspace || !membership) {
    return new NextResponse(null, { status: 401 });
  }

  const rate = await checkDistributedRateLimit(
    `email-avatar:${workspace.id}:${membership.user_id}`,
    120,
    60 * 1000
  );
  if (!rate.allowed) {
    return new NextResponse(null, {
      status: 429,
      headers: { "Retry-After": String(rate.retryAfterSeconds) },
    });
  }

  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    email: url.searchParams.get("email") ?? "",
  });
  if (!parsed.success) {
    return new NextResponse(null, { status: 400 });
  }

  const email = parsed.data.email;
  const domain = extractRootDomain(email);

  if (domain) {
    const bimiUrl = await resolveBimiLogo(domain);
    if (bimiUrl) {
      return NextResponse.redirect(bimiUrl, {
        status: 302,
        headers: { "Cache-Control": "private, max-age=86400" },
      });
    }
  }

  const gravatarUrl = await resolveGravatar(email);
  if (gravatarUrl) {
    return NextResponse.redirect(gravatarUrl, {
      status: 302,
      headers: { "Cache-Control": "private, max-age=86400" },
    });
  }

  return new NextResponse(null, {
    status: 404,
    headers: { "Cache-Control": "private, max-age=3600" },
  });
}
