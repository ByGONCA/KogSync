import { describe, expect, it } from "vitest";
import {
  decodeHtmlEntities,
  sanitizeEmailHtml,
  stripLightBackgroundsForDarkMode,
} from "../sanitize";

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

describe("stripLightBackgroundsForDarkMode", () => {
  it("strips white and light-gray backgrounds while preserving dark and colored buttons", () => {
    const html = `
      <style>
        .wrapper { background-color: #ffffff !important; padding: 16px; }
        .cta { background-color: #000000; color: #ffffff; }
      </style>
      <table bgcolor="#ffffff" style="background-color: #ffffff; width: 100%">
        <tr>
          <td bgcolor="white" style="background: rgb(250, 250, 250); padding: 24px">
            <div style="background-color: #f4f4f5">Hello</div>
            <a href="https://vercel.com" style="background-color: #000000; color: #ffffff">Deploy project</a>
            <a href="https://kogsync.com" style="background-color: #16a34a; color: #ffffff">Open</a>
          </td>
        </tr>
      </table>
    `;

    const result = stripLightBackgroundsForDarkMode(html);
    expect(result).toContain(".wrapper { background-color: transparent; padding: 16px; }");
    expect(result).toContain(".cta { background-color: #000000; color: #ffffff; }");
    expect(result).not.toContain('bgcolor="#ffffff"');
    expect(result).not.toContain('bgcolor="white"');
    expect(result).not.toContain("rgb(250, 250, 250)");
    expect(result).not.toContain("#f4f4f5");
    expect(result).toContain('style="width: 100%"');
    expect(result).toContain('style="padding: 24px"');
    expect(result).toContain('style="background-color: #000000; color: #ffffff"');
    expect(result).toContain('style="background-color: #16a34a; color: #ffffff"');
  });
});
