/**
 * Zero-dependency allowlist HTML sanitizer for email bodies.
 * Tokenizes markup and permits only safe structural/formatting tags and
 * strictly validated http(s)/mailto links, preventing nested-tag, slash-separator,
 * entity-encoded URI, unclosed-tag, and CSS UI-redressing bypasses.
 */

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "div",
  "span",
  "a",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "colgroup",
  "col",
  "tr",
  "th",
  "td",
  "img",
  "center",
  "font",
  "figure",
  "figcaption",
]);

const FRAME_ALLOWED_TAGS = new Set([...ALLOWED_TAGS, "style"]);

const FRAME_SAFE_ATTRS = new Set([
  "style",
  "width",
  "height",
  "align",
  "valign",
  "bgcolor",
  "color",
  "border",
  "cellpadding",
  "cellspacing",
  "colspan",
  "rowspan",
  "dir",
]);

const VOID_TAGS = new Set(["br", "hr", "img", "meta", "link", "base", "area", "col", "embed", "input", "param", "source", "track", "wbr"]);

const DROP_CONTENT_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "form",
  "svg",
  "math",
  "noscript",
  "template",
  "title",
  "frameset",
  "applet",
  "textarea",
  "select",
]);

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);?/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isSafeUrl(raw: string, allowMailto: boolean): string | null {
  const decoded = decodeHtmlEntities(raw)
    .replace(/[\u0000-\u0020\u007F]+/g, "")
    .trim();
  if (!decoded) return null;
  const lower = decoded.toLowerCase();
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    return decoded;
  }
  if (allowMailto && lower.startsWith("mailto:")) {
    return decoded;
  }
  return null;
}

function parseAttributes(attrSource: string): Array<{ name: string; value: string }> {
  const attrs: Array<{ name: string; value: string }> = [];
  let i = 0;
  const len = attrSource.length;

  while (i < len) {
    while (i < len && /[\s/]/.test(attrSource[i])) i += 1;
    if (i >= len) break;

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(attrSource[i])) i += 1;
    const name = attrSource.slice(nameStart, i).toLowerCase();
    if (!name) {
      i += 1;
      continue;
    }

    while (i < len && /\s/.test(attrSource[i])) i += 1;
    let value = "";
    if (i < len && attrSource[i] === "=") {
      i += 1;
      while (i < len && /\s/.test(attrSource[i])) i += 1;
      if (i < len && (attrSource[i] === '"' || attrSource[i] === "'")) {
        const quote = attrSource[i];
        i += 1;
        const valStart = i;
        while (i < len && attrSource[i] !== quote) i += 1;
        value = attrSource.slice(valStart, i);
        if (i < len && attrSource[i] === quote) i += 1;
      } else {
        const valStart = i;
        while (i < len && !/[\s>]/.test(attrSource[i])) i += 1;
        value = attrSource.slice(valStart, i);
      }
    }
    attrs.push({ name, value });
  }

  return attrs;
}

export function sanitizeEmailHtml(
  rawHtml: string | null | undefined,
  maxBytes = 120_000,
  options?: { allowRichEmailLayout?: boolean }
): string {
  if (!rawHtml) return "";
  const allowRich = Boolean(options?.allowRichEmailLayout);
  const activeAllowedTags = allowRich ? FRAME_ALLOWED_TAGS : ALLOWED_TAGS;
  const input = rawHtml.slice(0, maxBytes);
  const out: string[] = [];
  let i = 0;
  const len = input.length;
  let dropDepthTag: string | null = null;

  while (i < len) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      if (!dropDepthTag) out.push(input.slice(i));
      break;
    }

    if (lt > i && !dropDepthTag) {
      out.push(input.slice(i, lt));
    }

    if (input.startsWith("<!--", lt)) {
      const commentEnd = input.indexOf("-->", lt + 4);
      i = commentEnd === -1 ? len : commentEnd + 3;
      continue;
    }

    let cursor = lt + 1;
    let quote: string | null = null;
    while (cursor < len) {
      const ch = input[cursor];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      cursor += 1;
    }

    if (cursor >= len) {
      break;
    }

    const rawTag = input.slice(lt + 1, cursor).trim();
    i = cursor + 1;

    if (!rawTag || rawTag.startsWith("!") || rawTag.startsWith("?")) continue;

    const isClosing = rawTag.startsWith("/");
    const tagBody = isClosing ? rawTag.slice(1).trim() : rawTag;
    const nameMatch = tagBody.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (!nameMatch) continue;

    const tagName = nameMatch[1].toLowerCase();

    if (dropDepthTag) {
      if (isClosing && tagName === dropDepthTag) {
        dropDepthTag = null;
      }
      continue;
    }

    if (!isClosing && DROP_CONTENT_TAGS.has(tagName) && !(allowRich && tagName === "style")) {
      if (!rawTag.endsWith("/") && !VOID_TAGS.has(tagName)) {
        dropDepthTag = tagName;
      }
      continue;
    }

    if (!activeAllowedTags.has(tagName)) continue;

    if (isClosing) {
      if (!VOID_TAGS.has(tagName)) {
        out.push(`</${tagName}>`);
      }
      continue;
    }

    const attrSource = tagBody.slice(nameMatch[1].length);
    const parsedAttrs = parseAttributes(attrSource);
    const safeAttrs: string[] = [];

    if (tagName === "a") {
      const hrefAttr = parsedAttrs.find((a) => a.name === "href");
      const safeHref = hrefAttr ? isSafeUrl(hrefAttr.value, true) : null;
      safeAttrs.push(`href="${escapeAttr(safeHref ?? "#")}"`);
      safeAttrs.push('target="_blank"', 'rel="noopener noreferrer"');
    } else if (tagName === "img") {
      const srcAttr = parsedAttrs.find((a) => a.name === "src");
      const safeSrc = srcAttr ? isSafeUrl(srcAttr.value, false) : null;
      if (!safeSrc) continue;
      safeAttrs.push(`src="${escapeAttr(safeSrc)}"`);
      const altAttr = parsedAttrs.find((a) => a.name === "alt");
      if (altAttr) {
        safeAttrs.push(`alt="${escapeAttr(altAttr.value.slice(0, 200))}"`);
      }
    }

    if (allowRich) {
      for (const attr of parsedAttrs) {
        if (!FRAME_SAFE_ATTRS.has(attr.name)) continue;
        if (attr.name === "style") {
          const safeStyle = attr.value
            .replace(/expression\s*\(/gi, "")
            .replace(/javascript\s*:/gi, "")
            .replace(/@import/gi, "");
          safeAttrs.push(`style="${escapeAttr(safeStyle)}"`);
        } else {
          safeAttrs.push(`${attr.name}="${escapeAttr(attr.value.slice(0, 120))}"`);
        }
      }
    }

    const attrStr = safeAttrs.length > 0 ? ` ${safeAttrs.join(" ")}` : "";
    out.push(`<${tagName}${attrStr}>`);
  }

  return out.join("").trim();
}
