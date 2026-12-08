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

function decodeCssEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#([0-9]+);?/g, (_, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

/**
 * Strips dangerous CSS constructs (@import, external url(), expression(),
 * javascript:/vbscript:, -moz-binding, and fixed/sticky positioning) from
 * both <style> blocks and inline style attributes.
 */
export function sanitizeCssText(rawCss: string): string {
  const decoded = decodeCssEntities(rawCss)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    // Decode CSS hex escapes like \75rl or \6a avascript
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    });

  return decoded
    .replace(/@import\b[^;]*(;|$)/gi, "")
    .replace(/@charset\b[^;]*(;|$)/gi, "")
    .replace(/url\s*\([^)]*\)/gi, "none")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/vbscript\s*:/gi, "")
    .replace(/-moz-binding\s*:[^;]*(;|$)/gi, "")
    .replace(/behavior\s*:[^;]*(;|$)/gi, "")
    .replace(/position\s*:\s*(fixed|sticky)\b/gi, "position: relative");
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

    // HTML5 RAWTEXT state for <style>: quotes do NOT suppress </style>
    if (allowRich && tagName === "style") {
      const restLower = input.slice(i).toLowerCase();
      const closeRel = restLower.search(/<\/style\b[^>]*>/);
      const rawCss = closeRel === -1 ? input.slice(i) : input.slice(i, i + closeRel);
      const safeCss = sanitizeCssText(rawCss);
      out.push(`<style>${safeCss}</style>`);
      if (closeRel === -1) {
        i = len;
      } else {
        const closeEnd = input.indexOf(">", i + closeRel);
        i = closeEnd === -1 ? len : closeEnd + 1;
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
          const safeStyle = sanitizeCssText(attr.value);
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

const LIGHT_NAMED_COLORS = new Set([
  "white",
  "snow",
  "ivory",
  "ghostwhite",
  "whitesmoke",
  "floralwhite",
  "aliceblue",
  "seashell",
  "linen",
  "oldlace",
  "mintcream",
  "azure",
  "lavenderblush",
  "honeydew",
  "cornsilk",
  "beige",
  "lightyellow",
]);

function parseRgbChannels(rawColor: string): [number, number, number, number] | null {
  const c = rawColor.trim().toLowerCase();
  if (!c) return null;

  if (LIGHT_NAMED_COLORS.has(c)) {
    return [255, 255, 255, 1];
  }

  const hexMatch = c.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return [r, g, b, a];
    }
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a];
  }

  const rgbMatch = c.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch) {
    const parts = rgbMatch[1]
      .replace(/\//g, " ")
      .split(/[\s,]+/)
      .filter(Boolean);
    if (parts.length < 3) return null;
    const parseChannel = (token: string): number | null => {
      if (token.endsWith("%")) {
        const pct = Number.parseFloat(token);
        return Number.isFinite(pct) ? Math.round((pct / 100) * 255) : null;
      }
      const num = Number.parseFloat(token);
      return Number.isFinite(num) ? num : null;
    };
    const r = parseChannel(parts[0]);
    const g = parseChannel(parts[1]);
    const b = parseChannel(parts[2]);
    if (r === null || g === null || b === null) return null;
    let a = 1;
    if (parts[3] !== undefined) {
      const parsedA = parts[3].endsWith("%")
        ? Number.parseFloat(parts[3]) / 100
        : Number.parseFloat(parts[3]);
      if (Number.isFinite(parsedA)) a = parsedA;
    }
    return [r, g, b, a];
  }

  return null;
}

function isLightBackgroundValue(rawValue: string): boolean {
  const cleaned = rawValue
    .replace(/!important/gi, "")
    .trim()
    .toLowerCase();
  if (!cleaned || cleaned === "transparent" || cleaned === "none") return false;
  if (cleaned.includes("url(") || cleaned.includes("gradient(")) return false;

  // Handle `background` shorthand like `#ffffff none repeat scroll 0 0`
  const tokens = cleaned.split(/\s+(?![^(]*\))/).filter(Boolean);
  const shorthandKeywords = new Set([
    "none",
    "repeat",
    "repeat-x",
    "repeat-y",
    "no-repeat",
    "scroll",
    "fixed",
    "local",
    "top",
    "bottom",
    "left",
    "right",
    "center",
    "0",
    "0%",
    "0px",
  ]);

  let foundColor: [number, number, number, number] | null = null;
  for (const token of tokens) {
    if (shorthandKeywords.has(token)) continue;
    const parsed = parseRgbChannels(token);
    if (!parsed) {
      // Check hsl(h, s%, l%)
      const hslMatch = token.match(/^hsla?\(([^)]+)\)$/);
      if (hslMatch) {
        const parts = hslMatch[1]
          .replace(/\//g, " ")
          .split(/[\s,]+/)
          .filter(Boolean);
        const l = Number.parseFloat(parts[2] ?? "");
        const s = Number.parseFloat(parts[1] ?? "");
        if (Number.isFinite(l) && (l >= 90 || (l >= 82 && Number.isFinite(s) && s <= 25))) {
          return true;
        }
      }
      return false;
    }
    foundColor = parsed;
  }

  if (!foundColor) return false;
  const [r, g, b, a] = foundColor;
  if (a <= 0.15) return false;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  const saturation = max === 0 ? 0 : (max - min) / max;

  return brightness >= 235 || (brightness >= 210 && saturation <= 0.25);
}

/**
 * Strips white and near-white background colors from sanitized email HTML
 * so emails blend into dark surfaces without obscuring dark-mode text,
 * while preserving dark or saturated accent backgrounds (such as CTA buttons).
 */
export function stripLightBackgroundsForDarkMode(html: string): string {
  if (!html) return "";

  // 1. Neutralize light backgrounds inside <style> blocks
  let result = html.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open: string, css: string, close: string) => {
      const cleanedCss = css.replace(
        /\b(background-color|background)\s*:\s*([^;{}]+)/gi,
        (decl: string, prop: string, val: string) =>
          isLightBackgroundValue(val) ? `${prop}: transparent` : decl
      );
      return `${open}${cleanedCss}${close}`;
    }
  );

  // 2. Remove light bgcolor attributes
  result = result.replace(
    /\sbgcolor\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (attr: string, dq?: string, sq?: string, uq?: string) => {
      const val = dq ?? sq ?? uq ?? "";
      return isLightBackgroundValue(val) ? "" : attr;
    }
  );

  // 3. Remove light background/background-color declarations from inline style attributes
  result = result.replace(
    /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (attr: string, dq?: string, sq?: string) => {
      const quote = dq !== undefined ? '"' : "'";
      const styleText = dq ?? sq ?? "";
      const kept = styleText
        .split(";")
        .map((part) => part.trim())
        .filter((part) => {
          if (!part) return false;
          const colonIdx = part.indexOf(":");
          if (colonIdx === -1) return true;
          const prop = part.slice(0, colonIdx).trim().toLowerCase();
          const val = part.slice(colonIdx + 1).trim();
          if (prop === "background-color" || prop === "background") {
            return !isLightBackgroundValue(val);
          }
          return true;
        });

      if (kept.length === 0) return "";
      return ` style=${quote}${kept.join("; ")}${quote}`;
    }
  );

  return result;
}
