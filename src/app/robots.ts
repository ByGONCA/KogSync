import type { MetadataRoute } from "next";
import { PROTECTED_APP_PATHS } from "@/lib/routes";

const PRIVATE_DISALLOW_PATHS = [
  "/api/",
  "/login",
  "/signup",
  "/share/",
  ...PROTECTED_APP_PATHS,
];

const AI_AND_SEARCH_AGENTS = [
  "*",
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "anthropic-ai",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
];

function getBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  return "https://kogsync.com";
}

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getBaseUrl();

  return {
    rules: AI_AND_SEARCH_AGENTS.map((userAgent) => ({
      userAgent,
      allow: ["/", "/llms.txt", "/sitemap.xml"],
      disallow: PRIVATE_DISALLOW_PATHS,
    })),
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
