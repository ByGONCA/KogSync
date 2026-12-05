import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

describe("AI Readability & Crawler Boundaries", () => {
  it("allows AI crawlers on / and /llms.txt while disallowing private and API routes", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];

    const agents = rules.map((r) => r.userAgent);
    expect(agents).toContain("GPTBot");
    expect(agents).toContain("OAI-SearchBot");
    expect(agents).toContain("ClaudeBot");
    expect(agents).toContain("PerplexityBot");

    for (const rule of rules) {
      expect(rule.allow).toContain("/");
      expect(rule.allow).toContain("/llms.txt");
      expect(rule.disallow).toContain("/api/");
      expect(rule.disallow).toContain("/dashboard");
      expect(rule.disallow).toContain("/login");
      expect(rule.disallow).toContain("/signup");
    }
  });

  it("exposes only the public landing page in sitemap.xml", () => {
    const entries = sitemap();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.url).toMatch(/\/$/);
  });

  it("provides public/llms.txt without internal stack jargon", () => {
    const llmsPath = path.join(process.cwd(), "public", "llms.txt");
    const content = fs.readFileSync(llmsPath, "utf8");
    expect(content).toContain("# KogSync");
    expect(content).toContain("Your workspace. One connected brain.");
    expect(content).not.toMatch(/PostgreSQL|pgvector|Row Level Security|AES-256-GCM|SECURITY DEFINER/i);
  });
});
