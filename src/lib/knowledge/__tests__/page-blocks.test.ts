import { describe, expect, it } from "vitest";
import {
  extractPlainExcerpt,
  getUtf8ByteLength,
  hasForbiddenDataUri,
  isSafeHttpUrl,
  parseMarkdownToBlocks,
  serializeBlocksToMarkdown,
  type PageBlock,
} from "../page-blocks";

describe("page-blocks serialization & safety", () => {
  it("round-trips all block types cleanly", () => {
    const blocks: PageBlock[] = [
      { id: "1", type: "h1", text: "Project Roadmap" },
      { id: "2", type: "paragraph", text: "Overview of Q4 deliverables." },
      { id: "3", type: "h2", text: "Tasks" },
      { id: "4", type: "todo", text: "Ship block editor", checked: true },
      { id: "5", type: "todo", text: "Add widgets", checked: false },
      { id: "6", type: "bullet", text: "First bullet" },
      { id: "7", type: "numbered", text: "Step one" },
      { id: "8", type: "numbered", text: "Step two" },
      { id: "9", type: "quote", text: "Keep it simple and fast." },
      { id: "10", type: "divider" },
      { id: "11", type: "code", language: "ts", code: "const x = 42;" },
      { id: "12", type: "callout", tone: "warning", text: "Watch storage limits." },
      { id: "13", type: "toggle", title: "Architecture notes", body: "Compact markdown format." },
      {
        id: "14",
        type: "table",
        headers: ["Metric", "Target"],
        rows: [
          ["Latency", "< 50ms"],
          ["Cost", "Minimal"],
        ],
      },
      {
        id: "15",
        type: "bookmark",
        url: "https://kogsync.app/docs",
        title: "KogSync Docs",
        description: "Official guide",
      },
      { id: "16", type: "page_link", pageId: "abc-123", title: "Design System" },
      {
        id: "17",
        type: "widget",
        title: "Active Users",
        subtitle: "Last 30 days",
        widgetType: "area",
        dataSource: "custom",
        config: {
          accent: "emerald",
          labels: ["W1", "W2", "W3"],
          series: [{ name: "Users", values: [10, 20, 35], color: "emerald" }],
        },
      },
    ];

    const md = serializeBlocksToMarkdown(blocks);
    const parsed = parseMarkdownToBlocks(md);

    expect(parsed.map((b) => b.type)).toEqual(blocks.map((b) => b.type));
    expect(parsed[0]).toMatchObject({ type: "h1", text: "Project Roadmap" });
    expect(parsed[3]).toMatchObject({ type: "todo", text: "Ship block editor", checked: true });
    expect(parsed[4]).toMatchObject({ type: "todo", text: "Add widgets", checked: false });
    expect(parsed[10]).toMatchObject({ type: "code", language: "ts", code: "const x = 42;" });
    expect(parsed[11]).toMatchObject({ type: "callout", tone: "warning", text: "Watch storage limits." });
    expect(parsed[12]).toMatchObject({ type: "toggle", title: "Architecture notes", body: "Compact markdown format." });
    expect(parsed[13]).toMatchObject({
      type: "table",
      headers: ["Metric", "Target"],
      rows: [
        ["Latency", "< 50ms"],
        ["Cost", "Minimal"],
      ],
    });
    expect(parsed[14]).toMatchObject({
      type: "bookmark",
      url: "https://kogsync.app/docs",
      title: "KogSync Docs",
    });
    expect(parsed[15]).toMatchObject({
      type: "page_link",
      pageId: "abc-123",
      title: "Design System",
    });
    expect(parsed[16]).toMatchObject({
      type: "widget",
      title: "Active Users",
      widgetType: "area",
    });
  });

  it("handles empty content and malformed fences gracefully", () => {
    const empty = parseMarkdownToBlocks("");
    expect(empty).toHaveLength(1);
    expect(empty[0]?.type).toBe("paragraph");

    const malformed = parseMarkdownToBlocks(":::widget {broken-json}\n:::");
    expect(malformed).toHaveLength(1);
    expect(malformed[0]?.type).toBe("widget");
  });

  it("rejects unsafe URLs and embedded data URIs", () => {
    expect(isSafeHttpUrl("https://example.com")).toBe(true);
    expect(isSafeHttpUrl("http://localhost:3000")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>")).toBe(false);

    expect(hasForbiddenDataUri("hello world")).toBe(false);
    expect(hasForbiddenDataUri("![img](data:image/png;base64,iVBORw0KGgo=)")).toBe(true);
    expect(hasForbiddenDataUri("data:application/pdf;base64,AAAA")).toBe(true);
  });

  it("extracts concise plain-text excerpts and measures UTF-8 bytes", () => {
    const md = "# Title\n\n:::widget {\"title\":\"Chart\"}\n:::\n\nFirst real paragraph.";
    expect(extractPlainExcerpt(md, 60)).toBe("Title First real paragraph.");
    expect(getUtf8ByteLength("hello 🚀")).toBe(10);
  });
});
