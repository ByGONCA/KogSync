import { describe, expect, it } from "vitest";
import { decodeHtmlEntities, sanitizeEmailHtml } from "../sanitize";

describe("sanitizeEmailHtml", () => {
  it("strips script, style, iframe, and event handlers", () => {
    const dirty = `
      <div>
        <style>body { color: red; }</style>
        <p onclick="alert(1)" style="position:fixed;inset:0">Hello <strong>World</strong></p>
        <script>fetch('https://evil.test')</script>
        <iframe title=">" srcdoc="<script>alert(1)</script>"></iframe>
      </div>
    `;
    const clean = sanitizeEmailHtml(dirty);
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<style");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("style=");
    expect(clean).not.toContain("srcdoc");
    expect(clean).toContain("<p>Hello <strong>World</strong></p>");
  });

  it("blocks nested-tag, slash-separator, entity-encoded URI, and unclosed svg bypasses", () => {
    const nested = `<scr<script></script>ipt>alert(1)</script>`;
    expect(sanitizeEmailHtml(nested)).not.toContain("<script");

    const slashBypass = `<img/src="https://example.com/a.png"/onerror=alert(1)>`;
    const cleanedImg = sanitizeEmailHtml(slashBypass);
    expect(cleanedImg).not.toContain("onerror");
    expect(cleanedImg).toBe('<img src="https://example.com/a.png">');

    const entityLink = `<a/href="java&#x09;script:alert(1)">Bad</a><a href="&#106;avascript:alert(2)">Bad2</a>`;
    const cleanedLinks = sanitizeEmailHtml(entityLink);
    expect(cleanedLinks).not.toContain("javascript:");
    expect(cleanedLinks).toContain('href="#"');

    const unclosedSvg = `<p>Safe</p><svg><animate onbegin="alert(1)"/>`;
    expect(sanitizeEmailHtml(unclosedSvg)).toBe("<p>Safe</p>");
  });

  it("preserves safe https links with noopener noreferrer and decodes entities", () => {
    const clean = sanitizeEmailHtml(`<a href="https://kogsync.com">Docs</a>`);
    expect(clean).toBe('<a href="https://kogsync.com" target="_blank" rel="noopener noreferrer">Docs</a>');
    expect(decodeHtmlEntities("Alice &amp; Bob &lt;team@kogsync.com&gt;")).toBe(
      "Alice & Bob <team@kogsync.com>"
    );
  });
});
