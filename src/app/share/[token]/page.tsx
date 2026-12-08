import React from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { checkDistributedRateLimit } from "@/lib/security";
import { hashShareToken } from "@/lib/knowledge/share-token";
import { isSafeHttpUrl, parseMarkdownToBlocks, type PageBlock } from "@/lib/knowledge/page-blocks";

const TOKEN_REGEX = /^[A-Za-z0-9_-]{24,128}$/;

type RenderGroup =
  | { kind: "list"; ordered: boolean; items: Extract<PageBlock, { type: "bullet" | "numbered" }>[] }
  | { kind: "block"; block: PageBlock };

function groupBlocks(blocks: PageBlock[]): RenderGroup[] {
  const groups: RenderGroup[] = [];
  for (const block of blocks) {
    if (block.type === "bullet" || block.type === "numbered") {
      const ordered = block.type === "numbered";
      const prev = groups[groups.length - 1];
      if (prev && prev.kind === "list" && prev.ordered === ordered) {
        prev.items.push(block);
      } else {
        groups.push({ kind: "list", ordered, items: [block] });
      }
    } else {
      groups.push({ kind: "block", block });
    }
  }
  return groups;
}

export default async function SharedPageView({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!TOKEN_REGEX.test(token)) {
    notFound();
  }

  const hdrs = await headers();
  const ip =
    hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    hdrs.get("x-real-ip") ||
    "unknown";
  const rate = await checkDistributedRateLimit(`public-share:${ip}`, 60, 15 * 60 * 1000);
  if (!rate.allowed) {
    return (
      <main className="min-h-screen bg-canvas text-fg-default py-16 px-4">
        <div className="mx-auto w-[90%] max-w-lg rounded-2xl border border-border-subtle bg-surface p-6 text-center space-y-2">
          <h1 className="text-lg font-semibold">Too many requests</h1>
          <p className="text-xs text-fg-muted">
            Please try again in {rate.retryAfterSeconds} seconds.
          </p>
        </div>
      </main>
    );
  }

  const tokenHash = hashShareToken(token);
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_shared_page_by_token", {
    p_token_hash: tokenHash,
  });

  const row = Array.isArray(data) ? data[0] : data ?? null;
  if (!row) {
    notFound();
  }

  const groups = groupBlocks(parseMarkdownToBlocks(row.content || ""));

  return (
    <main className="min-h-screen bg-canvas text-fg-default py-12 px-4">
      <article className="mx-auto w-[90%] max-w-4xl rounded-2xl border border-border-subtle bg-surface p-8 shadow-sm space-y-6">
        <header className="border-b border-border-subtle pb-4 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-fg-default">
            {row.title}
          </h1>
          <p className="text-xs text-fg-muted">
            Shared read-only view · Updated{" "}
            {new Date(row.updated_at).toLocaleDateString()} · Expires{" "}
            {new Date(row.expires_at).toLocaleDateString()}
          </p>
        </header>

        <div className="space-y-3 text-sm leading-relaxed text-fg-default">
          {groups.map((group, gIdx) => {
            if (group.kind === "list") {
              const ListTag = group.ordered ? "ol" : "ul";
              return (
                <ListTag
                  key={`list-${gIdx}`}
                  className={`ml-5 space-y-1 ${group.ordered ? "list-decimal" : "list-disc"}`}
                >
                  {group.items.map((item) => (
                    <li key={item.id}>{item.text}</li>
                  ))}
                </ListTag>
              );
            }

            const block = group.block;
            if (block.type === "h1") {
              return (
                <h2 key={block.id} className="pt-2 text-xl font-semibold">
                  {block.text}
                </h2>
              );
            }
            if (block.type === "h2") {
              return (
                <h3 key={block.id} className="pt-2 text-lg font-semibold">
                  {block.text}
                </h3>
              );
            }
            if (block.type === "h3") {
              return (
                <h4 key={block.id} className="pt-1 text-base font-semibold">
                  {block.text}
                </h4>
              );
            }
            if (block.type === "todo") {
              return (
                <label key={block.id} className="flex items-center gap-2 cursor-default">
                  <input
                    type="checkbox"
                    checked={block.checked}
                    disabled
                    aria-label={block.text || "To-do item"}
                  />
                  <span className={block.checked ? "line-through text-fg-subtle" : ""}>
                    {block.text}
                  </span>
                </label>
              );
            }
            if (block.type === "quote") {
              return (
                <blockquote
                  key={block.id}
                  className="border-l-2 border-brand-primary pl-3 italic text-fg-muted"
                >
                  {block.text}
                </blockquote>
              );
            }
            if (block.type === "callout") {
              return (
                <div
                  key={block.id}
                  className="rounded-lg border border-border-subtle bg-elevated px-3.5 py-2.5 text-xs text-fg-default"
                >
                  {block.text}
                </div>
              );
            }
            if (block.type === "toggle") {
              return (
                <details
                  key={block.id}
                  className="rounded-lg border border-border-subtle bg-elevated/60 px-3.5 py-2"
                >
                  <summary className="cursor-pointer font-medium">{block.title}</summary>
                  <p className="mt-2 whitespace-pre-wrap text-xs text-fg-muted">{block.body}</p>
                </details>
              );
            }
            if (block.type === "table") {
              return (
                <div key={block.id} className="overflow-x-auto rounded-lg border border-border-subtle">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-border-subtle bg-elevated">
                      <tr>
                        {block.headers.map((h, i) => (
                          <th key={i} className="px-3 py-2 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {block.rows.map((r, rIdx) => (
                        <tr key={rIdx}>
                          {block.headers.map((_, cIdx) => (
                            <td key={cIdx} className="px-3 py-2">
                              {r[cIdx] ?? ""}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }
            if (block.type === "bookmark") {
              return (
                <div
                  key={block.id}
                  className="rounded-lg border border-border-subtle bg-elevated/60 px-3.5 py-2.5 text-xs"
                >
                  <div className="font-medium text-fg-default">{block.title || block.url}</div>
                  {isSafeHttpUrl(block.url) && (
                    <a
                      href={block.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-brand-primary underline"
                    >
                      {block.url}
                    </a>
                  )}
                </div>
              );
            }
            if (block.type === "page_link") {
              return (
                <div
                  key={block.id}
                  className="rounded-lg border border-border-subtle bg-elevated/60 px-3 py-2 text-xs text-fg-muted"
                >
                  Linked Page: {block.title}
                </div>
              );
            }
            if (block.type === "widget") {
              return (
                <div
                  key={block.id}
                  className="rounded-lg border border-border-subtle bg-elevated/60 px-3 py-2 text-xs text-fg-muted"
                >
                  Embedded Widget: {block.title}
                </div>
              );
            }
            if (block.type === "code") {
              return (
                <pre
                  key={block.id}
                  className="overflow-x-auto rounded-lg border border-border-subtle bg-elevated p-3 text-xs font-mono"
                >
                  <code>{block.code}</code>
                </pre>
              );
            }
            if (block.type === "divider") {
              return <hr key={block.id} className="border-border-subtle" />;
            }
            if (block.type === "database") {
              return (
                <div
                  key={block.id}
                  className="rounded-lg border border-border-subtle bg-elevated/60 px-3 py-2 text-xs text-fg-muted"
                >
                  Embedded Database: {block.title}
                </div>
              );
            }
            return (
              <p key={block.id} className="whitespace-pre-wrap">
                {"text" in block ? block.text : ""}
              </p>
            );
          })}
        </div>
      </article>
    </main>
  );
}
