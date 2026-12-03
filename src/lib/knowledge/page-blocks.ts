import type {
  WidgetConfig,
  WidgetDataSource,
  WidgetType,
} from "@/components/dashboard/overview/types";

export const PAGE_CONTENT_MAX_BYTES = 150_000;
export const PAGE_CONTENT_WARN_BYTES = 112_500;

export type CalloutTone = "info" | "tip" | "warning" | "note";

export type PageBlock =
  | { id: string; type: "paragraph"; text: string }
  | { id: string; type: "h1" | "h2" | "h3"; text: string }
  | { id: string; type: "bullet" | "numbered"; text: string }
  | { id: string; type: "todo"; text: string; checked: boolean }
  | { id: string; type: "quote"; text: string }
  | { id: string; type: "divider" }
  | { id: string; type: "code"; language: string; code: string }
  | { id: string; type: "callout"; tone: CalloutTone; text: string }
  | { id: string; type: "toggle"; title: string; body: string }
  | { id: string; type: "table"; headers: string[]; rows: string[][] }
  | { id: string; type: "bookmark"; url: string; title: string; description?: string }
  | { id: string; type: "page_link"; pageId: string; title: string }
  | { id: string; type: "database"; databaseId: string; title: string }
  | {
      id: string;
      type: "widget";
      title: string;
      subtitle?: string;
      widgetType: WidgetType;
      dataSource: WidgetDataSource;
      config: WidgetConfig;
    };

export type PageBlockType = PageBlock["type"];

const DATA_URI_RE = /data:(?:image|application|video|audio)\/[a-z0-9.+-]+(?:;[a-z0-9=+-]+)*,/i;

export function hasForbiddenDataUri(text: string): boolean {
  return DATA_URI_RE.test(text);
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function createBlockId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `blk-${Math.random().toString(36).slice(2, 10)}`;
}

export function createDefaultBlock(type: PageBlockType): PageBlock {
  const id = createBlockId();
  switch (type) {
    case "h1":
      return { id, type: "h1", text: "" };
    case "h2":
      return { id, type: "h2", text: "" };
    case "h3":
      return { id, type: "h3", text: "" };
    case "bullet":
      return { id, type: "bullet", text: "" };
    case "numbered":
      return { id, type: "numbered", text: "" };
    case "todo":
      return { id, type: "todo", text: "", checked: false };
    case "quote":
      return { id, type: "quote", text: "" };
    case "divider":
      return { id, type: "divider" };
    case "code":
      return { id, type: "code", language: "typescript", code: "" };
    case "callout":
      return { id, type: "callout", tone: "info", text: "" };
    case "toggle":
      return { id, type: "toggle", title: "Toggle section", body: "" };
    case "table":
      return {
        id,
        type: "table",
        headers: ["Column 1", "Column 2", "Column 3"],
        rows: [
          ["", "", ""],
          ["", "", ""],
        ],
      };
    case "bookmark":
      return { id, type: "bookmark", url: "https://", title: "", description: "" };
    case "page_link":
      return { id, type: "page_link", pageId: "", title: "" };
    case "database":
      return { id, type: "database", databaseId: "", title: "Structured Database" };
    case "widget":
      return {
        id,
        type: "widget",
        title: "Key Metric",
        subtitle: "Workspace snapshot",
        widgetType: "kpi",
        dataSource: "custom",
        config: {
          accent: "emerald",
          labels: ["W1", "W2", "W3", "W4", "Now"],
          series: [{ name: "Value", values: [24, 38, 45, 62, 78], color: "emerald" }],
          deltaLabel: "+25% vs prior period",
        },
      };
    case "paragraph":
    default:
      return { id, type: "paragraph", text: "" };
  }
}

function escapeTableCell(cell: string): string {
  return cell.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function unescapeTableCell(cell: string): string {
  return cell.replace(/\\\|/g, "|").trim();
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.startsWith("|") ? trimmed.slice(1) : trimmed;
  const end = inner.endsWith("|") ? inner.slice(0, -1) : inner;
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < end.length; i++) {
    if (end[i] === "\\" && end[i + 1] === "|") {
      current += "\\|";
      i++;
    } else if (end[i] === "|") {
      cells.push(unescapeTableCell(current));
      current = "";
    } else {
      current += end[i];
    }
  }
  cells.push(unescapeTableCell(current));
  return cells;
}

const ALLOWED_WIDGET_TYPES = new Set<WidgetType>([
  "kpi",
  "area",
  "bar",
  "stacked_bar",
  "donut",
  "radar",
  "heatmap",
  "funnel",
  "gauge",
  "scatter",
  "treemap",
  "table",
]);

const ALLOWED_TONES = new Set<CalloutTone>(["info", "tip", "warning", "note"]);

export function serializeBlocksToMarkdown(blocks: PageBlock[]): string {
  const lines: string[] = [];
  let numberedIndex = 0;

  for (const block of blocks) {
    if (block.type !== "numbered") {
      numberedIndex = 0;
    }

    switch (block.type) {
      case "paragraph":
        lines.push(block.text.trimEnd());
        break;
      case "h1":
        lines.push(`# ${block.text.trimEnd()}`);
        break;
      case "h2":
        lines.push(`## ${block.text.trimEnd()}`);
        break;
      case "h3":
        lines.push(`### ${block.text.trimEnd()}`);
        break;
      case "bullet":
        lines.push(`- ${block.text.trimEnd()}`);
        break;
      case "numbered":
        numberedIndex += 1;
        lines.push(`${numberedIndex}. ${block.text.trimEnd()}`);
        break;
      case "todo":
        lines.push(`- [${block.checked ? "x" : " "}] ${block.text.trimEnd()}`);
        break;
      case "quote":
        lines.push(
          block.text
            .split(/\r?\n/)
            .map((l) => `> ${l.trimEnd()}`)
            .join("\n")
        );
        break;
      case "divider":
        lines.push("---");
        break;
      case "code": {
        const lang = block.language.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
        lines.push(`\`\`\`${lang}\n${block.code}\n\`\`\``);
        break;
      }
      case "callout": {
        const tone = ALLOWED_TONES.has(block.tone) ? block.tone : "info";
        lines.push(`:::callout ${JSON.stringify({ tone })}\n${block.text.trimEnd()}\n:::`);
        break;
      }
      case "toggle": {
        lines.push(
          `:::toggle ${JSON.stringify({ title: block.title })}\n${block.body.trimEnd()}\n:::`
        );
        break;
      }
      case "table": {
        const colCount = Math.max(1, block.headers.length);
        const headers = block.headers.slice(0, colCount).map(escapeTableCell);
        const sep = headers.map(() => "---");
        const rowLines = block.rows.map((row) => {
          const padded = Array.from({ length: colCount }, (_, idx) =>
            escapeTableCell(row[idx] ?? "")
          );
          return `| ${padded.join(" | ")} |`;
        });
        lines.push(
          [`| ${headers.join(" | ")} |`, `| ${sep.join(" | ")} |`, ...rowLines].join("\n")
        );
        break;
      }
      case "bookmark": {
        const safeUrl = isSafeHttpUrl(block.url) ? block.url.trim() : "";
        lines.push(
          `:::bookmark ${JSON.stringify({
            url: safeUrl,
            title: block.title,
            ...(block.description ? { description: block.description } : {}),
          })}\n:::`
        );
        break;
      }
      case "page_link": {
        lines.push(
          `:::page_link ${JSON.stringify({
            pageId: block.pageId,
            title: block.title,
          })}\n:::`
        );
        break;
      }
      case "database": {
        lines.push(
          `:::database ${JSON.stringify({
            databaseId: block.databaseId,
            title: block.title,
          })}\n:::`
        );
        break;
      }
      case "widget": {
        lines.push(
          `:::widget ${JSON.stringify({
            title: block.title,
            ...(block.subtitle ? { subtitle: block.subtitle } : {}),
            widgetType: block.widgetType,
            dataSource: block.dataSource,
            config: block.config,
          })}\n:::`
        );
        break;
      }
    }
  }

  return lines.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function parseMarkdownToBlocks(rawContent: string): PageBlock[] {
  const normalized = (rawContent ?? "").replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [createDefaultBlock("paragraph")];
  }

  const lines = normalized.split("\n");
  const blocks: PageBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (trimmed === "") {
      i++;
      continue;
    }

    // Fenced custom blocks: :::callout, :::toggle, :::bookmark, :::page_link, :::database, :::widget
    const fenceMatch = /^:::(callout|toggle|bookmark|page_link|database|widget)\s*(\{.*\})?$/.exec(trimmed);
    if (fenceMatch) {
      const kind = fenceMatch[1];
      const metaRaw = fenceMatch[2] ?? "{}";
      let meta: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(metaRaw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          meta = parsed as Record<string, unknown>;
        }
      } catch {
        meta = {};
      }

      const bodyLines: string[] = [];
      i++;
      while (i < lines.length && lines[i]?.trim() !== ":::") {
        bodyLines.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length && lines[i]?.trim() === ":::") {
        i++;
      }
      const bodyText = bodyLines.join("\n").trim();

      if (kind === "callout") {
        const toneRaw = typeof meta.tone === "string" ? (meta.tone as CalloutTone) : "info";
        blocks.push({
          id: createBlockId(),
          type: "callout",
          tone: ALLOWED_TONES.has(toneRaw) ? toneRaw : "info",
          text: bodyText,
        });
      } else if (kind === "toggle") {
        blocks.push({
          id: createBlockId(),
          type: "toggle",
          title: typeof meta.title === "string" ? meta.title : "Toggle section",
          body: bodyText,
        });
      } else if (kind === "bookmark") {
        const rawUrl = typeof meta.url === "string" ? meta.url : "";
        blocks.push({
          id: createBlockId(),
          type: "bookmark",
          url: isSafeHttpUrl(rawUrl) ? rawUrl : "https://",
          title: typeof meta.title === "string" ? meta.title : "",
          description: typeof meta.description === "string" ? meta.description : "",
        });
      } else if (kind === "page_link") {
        blocks.push({
          id: createBlockId(),
          type: "page_link",
          pageId: typeof meta.pageId === "string" ? meta.pageId : "",
          title: typeof meta.title === "string" ? meta.title : "Linked Page",
        });
      } else if (kind === "database") {
        blocks.push({
          id: createBlockId(),
          type: "database",
          databaseId: typeof meta.databaseId === "string" ? meta.databaseId : "",
          title: typeof meta.title === "string" ? meta.title : "Structured Database",
        });
      } else if (kind === "widget") {
        const wtRaw = typeof meta.widgetType === "string" ? (meta.widgetType as WidgetType) : "kpi";
        const dsRaw = meta.dataSource === "live_workspace" ? "live_workspace" : "custom";
        const cfg =
          meta.config && typeof meta.config === "object" && !Array.isArray(meta.config)
            ? (meta.config as WidgetConfig)
            : {};
        blocks.push({
          id: createBlockId(),
          type: "widget",
          title: typeof meta.title === "string" ? meta.title : "Widget",
          subtitle: typeof meta.subtitle === "string" ? meta.subtitle : undefined,
          widgetType: ALLOWED_WIDGET_TYPES.has(wtRaw) ? wtRaw : "kpi",
          dataSource: dsRaw,
          config: cfg,
        });
      }
      continue;
    }

    // Code fence: ```lang
    if (trimmed.startsWith("```")) {
      const language = trimmed.slice(3).trim().slice(0, 32);
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]?.trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length && lines[i]?.trim().startsWith("```")) {
        i++;
      }
      blocks.push({
        id: createBlockId(),
        type: "code",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Divider
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ id: createBlockId(), type: "divider" });
      i++;
      continue;
    }

    // Table
    if (trimmed.startsWith("|") && i + 1 < lines.length) {
      const nextTrimmed = (lines[i + 1] ?? "").trim();
      if (/^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(nextTrimmed)) {
        const headers = splitTableRow(trimmed);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
          rows.push(splitTableRow(lines[i] ?? ""));
          i++;
        }
        blocks.push({
          id: createBlockId(),
          type: "table",
          headers,
          rows: rows.length > 0 ? rows : [headers.map(() => "")],
        });
        continue;
      }
    }

    // Headings
    if (trimmed.startsWith("### ")) {
      blocks.push({ id: createBlockId(), type: "h3", text: trimmed.slice(4) });
      i++;
      continue;
    }
    if (trimmed.startsWith("## ")) {
      blocks.push({ id: createBlockId(), type: "h2", text: trimmed.slice(3) });
      i++;
      continue;
    }
    if (trimmed.startsWith("# ")) {
      blocks.push({ id: createBlockId(), type: "h1", text: trimmed.slice(2) });
      i++;
      continue;
    }

    // Todo
    const todoMatch = /^[-*]\s+\[([ xX])\]\s*(.*)$/.exec(trimmed);
    if (todoMatch) {
      blocks.push({
        id: createBlockId(),
        type: "todo",
        checked: todoMatch[1].toLowerCase() === "x",
        text: todoMatch[2] ?? "",
      });
      i++;
      continue;
    }

    // Bullet
    if (/^[-*]\s+/.test(trimmed)) {
      blocks.push({ id: createBlockId(), type: "bullet", text: trimmed.replace(/^[-*]\s+/, "") });
      i++;
      continue;
    }

    // Numbered list
    const numMatch = /^\d+\.\s+(.*)$/.exec(trimmed);
    if (numMatch) {
      blocks.push({ id: createBlockId(), type: "numbered", text: numMatch[1] ?? "" });
      i++;
      continue;
    }

    // Quote (group consecutive > lines)
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ id: createBlockId(), type: "quote", text: quoteLines.join("\n") });
      continue;
    }

    // Paragraph (consume until blank line or structural marker)
    const paraLines: string[] = [line];
    i++;
    while (i < lines.length) {
      const next = lines[i] ?? "";
      const nextTrim = next.trim();
      if (
        nextTrim === "" ||
        nextTrim.startsWith("#") ||
        nextTrim.startsWith("```") ||
        nextTrim.startsWith(":::") ||
        nextTrim.startsWith(">") ||
        /^[-*]\s+/.test(nextTrim) ||
        /^\d+\.\s+/.test(nextTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrim)
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }
    blocks.push({ id: createBlockId(), type: "paragraph", text: paraLines.join("\n") });
  }

  return blocks.length > 0 ? blocks : [createDefaultBlock("paragraph")];
}

export function extractPlainExcerpt(content: string, maxLen = 240): string {
  const blocks = parseMarkdownToBlocks(content);
  const parts: string[] = [];

  for (const b of blocks) {
    if (b.type === "divider" || b.type === "widget" || b.type === "database") continue;
    if (b.type === "table") {
      parts.push(b.headers.join(" "));
    } else if (b.type === "toggle") {
      if (b.title) parts.push(b.title);
      if (b.body) parts.push(b.body);
    } else if (b.type === "bookmark") {
      if (b.title) parts.push(b.title);
    } else if (b.type === "page_link") {
      if (b.title) parts.push(b.title);
    } else if (b.type === "code") {
      if (b.code) parts.push(b.code);
    } else if ("text" in b && b.text.trim()) {
      parts.push(b.text.trim());
    }
    if (parts.join(" ").length >= maxLen) break;
  }

  const joined = parts.join(" ").replace(/\s+/g, " ").trim();
  if (!joined) return "Empty workspace page.";
  if (joined.length <= maxLen) return joined;
  return `${joined.slice(0, maxLen - 1).trimEnd()}…`;
}
