import { afterEach, describe, expect, it, vi } from "vitest";
import { sanitizeCssText, sanitizeEmailHtml } from "@/lib/emails/sanitize";
import { safeHttpUrl, safeHttpsUrl } from "@/lib/url";
import { verifySameOrigin } from "@/lib/security";
import { getEncryptionKey } from "@/lib/crypto";

describe("Security Audit Hardening Controls", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("Email HTML <style> RAWTEXT & CSS Sanitization", () => {
    it("prevents RAWTEXT quote-desynchronization breakout from <style> blocks", () => {
      const malicious = `<style>body { content: "</style><img src=x onerror=alert(1)><script>alert(1)</script>"; }</style><p>Safe body</p>`;
      const out = sanitizeEmailHtml(malicious, 120_000, { allowRichEmailLayout: true });

      expect(out).not.toContain("<script");
      expect(out).not.toContain("onerror");
      expect(out).toContain("<p>Safe body</p>");
    });

    it("strips @import, external url(), expression(), javascript:, and position: fixed in <style> and inline style", () => {
      const css = `
        @import url("https://evil.example/track.css");
        .x {
          background: url(https://evil.example/pixel.png);
          width: expr&#101;ssion(alert(1));
          position: fixed;
          color: #111;
        }
      `;
      const cleaned = sanitizeCssText(css);
      expect(cleaned.toLowerCase()).not.toContain("@import");
      expect(cleaned.toLowerCase()).not.toContain("https://evil.example");
      expect(cleaned.toLowerCase()).not.toContain("expression(");
      expect(cleaned.toLowerCase()).not.toContain("position: fixed");
      expect(cleaned).toContain("color: #111");
    });

    it("sanitizes inline style attributes inside rich email frames", () => {
      const html = `<div style="position: fixed; background-image: url('https://evil.test/1'); color: red;">Hello</div>`;
      const out = sanitizeEmailHtml(html, 120_000, { allowRichEmailLayout: true });
      expect(out).not.toContain("position: fixed");
      expect(out).not.toContain("https://evil.test");
      expect(out).toContain("color: red");
    });
  });

  describe("Client URL Scheme Validation", () => {
    it("allows only http/https in safeHttpUrl and blocks dangerous schemes", () => {
      expect(safeHttpUrl("https://kogsync.com/docs")).toBe("https://kogsync.com/docs");
      expect(safeHttpUrl("http://localhost:3000/test")).toBe("http://localhost:3000/test");
      expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
      expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
      expect(safeHttpUrl("vbscript:msgbox(1)")).toBeNull();
      expect(safeHttpUrl("")).toBeNull();
    });

    it("requires https in safeHttpsUrl except localhost/127.0.0.1", () => {
      expect(safeHttpsUrl("https://accounts.google.com/o/oauth2/v2/auth")).toBe(
        "https://accounts.google.com/o/oauth2/v2/auth"
      );
      expect(safeHttpsUrl("http://evil.example/oauth")).toBeNull();
      expect(safeHttpsUrl("http://localhost:3000/cb")).toBe("http://localhost:3000/cb");
      expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    });
  });

  describe("CSRF verifySameOrigin Production Hardening", () => {
    it("rejects spoofed X-Forwarded-Host in production when CLOUDFLARE_ORIGIN_VERIFY_SECRET is unset", () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.kogsync.com");
      vi.stubEnv("CLOUDFLARE_ORIGIN_VERIFY_SECRET", "");

      const req = new Request("https://app.kogsync.com/api/overview/widgets", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          host: "app.kogsync.com",
          "x-forwarded-host": "evil.example",
        },
      });

      expect(verifySameOrigin(req)).toBe(false);
    });

    it("accepts matching canonical NEXT_PUBLIC_APP_URL origin in production", () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.kogsync.com");

      const req = new Request("https://app.kogsync.com/api/overview/widgets", {
        method: "POST",
        headers: {
          origin: "https://app.kogsync.com",
          host: "internal-render-host:3000",
        },
      });

      expect(verifySameOrigin(req)).toBe(true);
    });
  });

  describe("Encryption Key Fail-Closed on VERCEL_ENV=production", () => {
    it("throws when VERCEL_ENV is production and no encryption key is configured", () => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("VERCEL_ENV", "production");
      vi.stubEnv("INTEGRATION_TOKEN_ENCRYPTION_KEY", "");
      vi.stubEnv("KOGSYNC_ENCRYPTION_KEY", "");

      expect(() => getEncryptionKey()).toThrow(/Missing encryption key in production/);
    });
  });
});
