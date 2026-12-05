"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  ListPlus,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FastSpinner, ShimmerSkeleton, StaggerItem } from "@/components/motion";
import { useNotifications } from "@/components/notifications/NotificationProvider";

export interface EngineeringIntegrationItem {
  id: string;
  provider_id: string;
  external_id: string;
  resource_type: string;
  title: string;
  excerpt: string;
  source_url: string | null;
  author_or_sender: string | null;
  occurred_at: string | null;
  visibility: "owner_only" | "workspace";
  updated_at: string;
}

const ENGINEERING_PROVIDERS: ReadonlyArray<{
  id: string;
  label: string;
  logoSrc: string;
  darkInvert?: boolean;
}> = [
  { id: "github", label: "GitHub", logoSrc: "/Logos/github-icon.svg", darkInvert: true },
  { id: "gitlab", label: "GitLab", logoSrc: "/Logos/gitlab-icon.svg" },
  { id: "linear", label: "Linear", logoSrc: "/Logos/linear-icon.svg", darkInvert: true },
  { id: "jira", label: "Jira", logoSrc: "/Logos/jira.svg" },
  { id: "figma", label: "Figma", logoSrc: "/Logos/figma.svg" },
  { id: "sentry", label: "Sentry", logoSrc: "/Logos/sentry-icon.svg", darkInvert: true },
  { id: "posthog", label: "PostHog", logoSrc: "/Logos/posthog-icon.svg" },
];

const ENGINEERING_ID_SET = new Set(ENGINEERING_PROVIDERS.map((p) => p.id));
const PROVIDER_BY_ID = new Map(ENGINEERING_PROVIDERS.map((p) => [p.id, p]));

interface EngineeringContextDrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  actionLabel?: string;
  onAction: (item: EngineeringIntegrationItem) => Promise<void>;
}

/**
 * Shared drawer/modal for browsing synced workspace Engineering items
 * (GitHub, GitLab, Linear, Jira, Figma, Sentry, PostHog) and importing them
 * into Tasks, Ideas Databases, or Knowledge Pages.
 */
export function EngineeringContextDrawer({
  open,
  onClose,
  title = "Import from Engineering",
  subtitle = "Browse synced issues, pull requests, designs, errors, and feature flags from your workspace integrations.",
  actionLabel = "Import",
  onAction,
}: EngineeringContextDrawerProps) {
  const { notify } = useNotifications();
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [items, setItems] = useState<EngineeringIntegrationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const setError = useCallback(
    (msg: string | null) => {
      if (msg) notify({ title: msg, tone: "error" });
    },
    [notify]
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => clearTimeout(t);
  }, [query]);

  const loadItems = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "35" });
      if (providerFilter !== "all") {
        params.set("providerId", providerFilter);
      }
      if (debouncedQuery) {
        params.set("q", debouncedQuery);
      }
      const res = await fetch(`/api/integrations/items?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || "Failed to load engineering items");
      }
      const data = (await res.json()) as { items?: EngineeringIntegrationItem[] };
      const filtered = (data.items ?? []).filter((item) =>
        ENGINEERING_ID_SET.has(item.provider_id)
      );
      setItems(filtered);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load engineering items");
    } finally {
      setLoading(false);
    }
  }, [open, providerFilter, debouncedQuery]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  if (!open) return null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleAction = async (item: EngineeringIntegrationItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      await onAction(item);
      setDoneIds((prev) => new Set(prev).add(item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="kogsync-scrim-enter fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="kogsync-tab-enter w-[92%] max-w-4xl max-h-[85vh] flex flex-col rounded-2xl border border-border-subtle bg-surface shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-fg-default flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-primary" />
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close engineering drawer"
            className="rounded-lg p-1.5 text-fg-subtle hover:bg-elevated hover:text-fg-default cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-border-subtle px-5 py-3 space-y-2.5 bg-elevated/35">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-fg-subtle" />
            <input
              type="text"
              autoFocus
              aria-label="Search engineering items"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search issues, pull requests, designs, Sentry errors, PostHog flags..."
              className="w-full rounded-lg border border-border-subtle bg-surface pl-8 pr-3 py-1.5 text-xs text-fg-default placeholder:text-fg-subtle focus:border-border-strong focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setProviderFilter("all")}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer border ${
                providerFilter === "all"
                  ? "border-brand-primary bg-brand-primary/10 text-brand-primary"
                  : "border-border-subtle bg-surface text-fg-muted hover:text-fg-default"
              }`}
            >
              All Engineering
            </button>
            {ENGINEERING_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setProviderFilter(p.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer border ${
                  providerFilter === p.id
                    ? "border-brand-primary bg-brand-primary/10 text-brand-primary"
                    : "border-border-subtle bg-surface text-fg-muted hover:text-fg-default"
                }`}
              >
                <img
                  src={p.logoSrc}
                  alt=""
                  className={`h-3.5 w-3.5 object-contain ${p.darkInvert ? "dark:invert" : ""}`}
                />
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2 [contain:content]">
          {loading ? (
            <div className="space-y-2 py-2">
              <ShimmerSkeleton className="h-16 w-full rounded-xl" />
              <ShimmerSkeleton className="h-16 w-full rounded-xl" />
              <ShimmerSkeleton className="h-16 w-full rounded-xl" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-fg-default">
                No synced Engineering items found
              </p>
              <p className="mt-1 text-xs text-fg-muted max-w-md mx-auto">
                Workspace owners can connect and sync GitHub, GitLab, Linear, Jira, Figma,
                Sentry, or PostHog in Settings → Integrations.
              </p>
            </div>
          ) : (
            items.map((item, idx) => {
              const provider = PROVIDER_BY_ID.get(item.provider_id);
              const isBusy = busyId === item.id;
              const isDone = doneIds.has(item.id);
              return (
                <StaggerItem key={item.id} index={idx}>
                  <div className="flex items-start justify-between gap-3 rounded-xl border border-border-subtle bg-elevated/40 p-3 hover:border-border-strong">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {provider && (
                          <img
                            src={provider.logoSrc}
                            alt={provider.label}
                            className={`h-4 w-4 shrink-0 object-contain ${
                              provider.darkInvert ? "dark:invert" : ""
                            }`}
                          />
                        )}
                        <span className="text-[10px] font-medium uppercase tracking-wide text-fg-subtle">
                          {provider?.label || item.provider_id} · {item.resource_type.replace("_", " ")}
                        </span>
                        {item.occurred_at && (
                          <span className="text-[10px] text-fg-subtle">
                            · {new Date(item.occurred_at).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs font-semibold text-fg-default">
                        {item.title}
                      </p>
                      {item.excerpt && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-fg-muted">
                          {item.excerpt}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.source_url && (
                        <a
                          href={item.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.title} in ${provider?.label || item.provider_id}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface text-fg-muted hover:text-fg-default"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <Button
                        type="button"
                        variant={isDone ? "secondary" : "primary"}
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleAction(item)}
                      >
                        {isBusy ? (
                          <FastSpinner className="h-3.5 w-3.5" />
                        ) : isDone ? (
                          <>
                            <Check className="h-3.5 w-3.5 mr-1" />
                            Added
                          </>
                        ) : (
                          <>
                            {actionLabel === "Create Task" ? (
                              <ListPlus className="h-3.5 w-3.5 mr-1" />
                            ) : (
                              <Plus className="h-3.5 w-3.5 mr-1" />
                            )}
                            {actionLabel}
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </StaggerItem>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
