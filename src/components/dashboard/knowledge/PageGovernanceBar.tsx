"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Link2,
  Lock,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FastSpinner } from "@/components/motion";
import {
  getPageVerificationStatus,
  type PageApprovalRecord,
  type ResourceShareLinkRecord,
} from "@/lib/knowledge/stage3";

const OPTION_CLASS = "bg-surface text-fg-default";
const FOCUS_RING_CLASS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary";

export function PageGovernanceBar({
  pageId,
  visibility,
  verifiedAt,
  verifiedUntil,
  onMetaUpdated,
}: {
  pageId: string;
  visibility: "workspace" | "owner_only";
  verifiedAt: string | null;
  verifiedUntil: string | null;
  onMetaUpdated: (patch: {
    visibility?: "workspace" | "owner_only";
    verifiedAt?: string | null;
    verifiedUntil?: string | null;
  }) => void;
}) {
  const [verifying, setVerifying] = useState(false);
  const [togglingVisibility, setTogglingVisibility] = useState(false);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [sharesOpen, setSharesOpen] = useState(false);
  const [approvals, setApprovals] = useState<PageApprovalRecord[]>([]);
  const [shares, setShares] = useState<ResourceShareLinkRecord[]>([]);
  const [loadingDrawer, setLoadingDrawer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [decisionNote, setDecisionNote] = useState("");
  const [shareLabel, setShareLabel] = useState("Guest review link");
  const [shareHours, setShareHours] = useState<1 | 24 | 168 | 720>(168);
  const [newShareUrl, setNewShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [barError, setBarError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const approvalsTitleId = useId();
  const sharesTitleId = useId();

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const verificationStatus = getPageVerificationStatus(verifiedAt, verifiedUntil);

  const handleVerify = async (durationDays: 30 | 90 | 180, clear = false) => {
    setVerifying(true);
    setBarError(null);
    try {
      const res = await fetch(`/api/knowledge/pages/${pageId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(clear ? { clear: true } : { durationDays }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to update verification");
      onMetaUpdated({
        verifiedAt: data.page?.verified_at ?? null,
        verifiedUntil: data.page?.verified_until ?? null,
      });
    } catch (err) {
      setBarError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setVerifying(false);
    }
  };

  const handleToggleVisibility = async () => {
    if (togglingVisibility) return;
    const next = visibility === "workspace" ? "owner_only" : "workspace";
    setTogglingVisibility(true);
    setBarError(null);
    try {
      const res = await fetch(`/api/knowledge/pages/${pageId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to update visibility");
      onMetaUpdated({ visibility: next });
    } catch (err) {
      setBarError(err instanceof Error ? err.message : "Failed to update visibility");
    } finally {
      setTogglingVisibility(false);
    }
  };

  const loadApprovals = useCallback(async () => {
    setLoadingDrawer(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/knowledge/pages/${pageId}/approvals`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load approvals");
      setApprovals(Array.isArray(data.approvals) ? data.approvals : []);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to load approvals");
    } finally {
      setLoadingDrawer(false);
    }
  }, [pageId]);

  const loadShares = useCallback(async () => {
    setLoadingDrawer(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/knowledge/pages/${pageId}/shares`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load share links");
      setShares(Array.isArray(data.links) ? data.links : []);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to load share links");
    } finally {
      setLoadingDrawer(false);
    }
  }, [pageId]);

  useEffect(() => {
    if (approvalsOpen) void loadApprovals();
  }, [approvalsOpen, loadApprovals]);

  useEffect(() => {
    if (sharesOpen) {
      setNewShareUrl(null);
      void loadShares();
    }
  }, [sharesOpen, loadShares]);

  useEffect(() => {
    if (!approvalsOpen && !sharesOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setApprovalsOpen(false);
        setSharesOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [approvalsOpen, sharesOpen]);

  const handleRequestApproval = async () => {
    if (submitting) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/knowledge/pages/${pageId}/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decisionNote: decisionNote.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to request approval");
      if (data.approval) {
        setApprovals((prev) => [data.approval as PageApprovalRecord, ...prev]);
      }
      setDecisionNote("");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to request approval");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecide = async (
    approvalId: string,
    status: "approved" | "changes_requested" | "rejected"
  ) => {
    if (submitting) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/knowledge/pages/${pageId}/approvals`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          approvalId,
          status,
          decisionNote: decisionNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to record decision");
      if (data.approval) {
        setApprovals((prev) =>
          prev.map((a) => (a.id === approvalId ? (data.approval as PageApprovalRecord) : a))
        );
      }
      setDecisionNote("");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to record decision");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateShare = async () => {
    if (submitting) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/knowledge/pages/${pageId}/shares`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: shareLabel.trim() || "Guest link",
          expiresInHours: shareHours,
          accessLevel: "view",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to create share link");
      if (data.link) {
        setShares((prev) => [data.link as ResourceShareLinkRecord, ...prev]);
      }
      if (typeof data.sharePath === "string") {
        setNewShareUrl(`${window.location.origin}${data.sharePath}`);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to create share link");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeShare = async (linkId: string) => {
    if (submitting) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await fetch(
        `/api/knowledge/pages/${pageId}/shares?linkId=${encodeURIComponent(linkId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Failed to revoke link");
      setShares((prev) =>
        prev.map((l) =>
          l.id === linkId ? { ...l, revoked_at: new Date().toISOString() } : l
        )
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to revoke link");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={verifying}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${FOCUS_RING_CLASS} ${
                verificationStatus === "verified"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : verificationStatus === "stale"
                  ? "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "border-border-subtle bg-elevated text-fg-muted hover:text-fg-default"
              }`}
            >
              {verifying ? (
                <FastSpinner className="h-3.5 w-3.5" />
              ) : verificationStatus === "verified" ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : verificationStatus === "stale" ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>
                {verificationStatus === "verified" && verifiedUntil
                  ? `Verified until ${new Date(verifiedUntil).toLocaleDateString()}`
                  : verificationStatus === "stale"
                  ? "Stale — Needs Review"
                  : "Verify Page"}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuItem onClick={() => void handleVerify(30)}>
              Verify for 30 days
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void handleVerify(90)}>
              Verify for 90 days (Default)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void handleVerify(180)}>
              Verify for 180 days
            </DropdownMenuItem>
            {verifiedAt && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void handleVerify(90, true)}>
                  Clear verification
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          onClick={() => setApprovalsOpen(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-fg-muted hover:text-fg-default ${FOCUS_RING_CLASS}`}
        >
          <ClipboardCheck className="h-3.5 w-3.5" />
          <span>Approvals</span>
        </button>

        <button
          type="button"
          disabled={togglingVisibility}
          onClick={() => void handleToggleVisibility()}
          title="Toggle page visibility"
          className={`inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-fg-muted hover:text-fg-default disabled:opacity-50 ${FOCUS_RING_CLASS}`}
        >
          {visibility === "owner_only" ? (
            <>
              <Lock className="h-3.5 w-3.5" />
              <span>Private</span>
            </>
          ) : (
            <>
              <Users className="h-3.5 w-3.5" />
              <span>Workspace</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSharesOpen(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-fg-muted hover:text-fg-default ${FOCUS_RING_CLASS}`}
        >
          <Link2 className="h-3.5 w-3.5" />
          <span>Share</span>
        </button>
      </div>

      {barError && (
        <div role="alert" className="text-xs text-status-error">
          {barError}
        </div>
      )}

      {/* Approvals Drawer */}
      {approvalsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setApprovalsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={approvalsTitleId}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 id={approvalsTitleId} className="text-base font-semibold text-fg-default">
                Decision Log &amp; Approvals
              </h2>
              <button
                type="button"
                aria-label="Close approvals dialog"
                onClick={() => setApprovalsOpen(false)}
                className={`rounded-lg p-1 text-fg-muted hover:bg-elevated hover:text-fg-default ${FOCUS_RING_CLASS}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <textarea
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder="Add context or decision note..."
                aria-label="Decision note"
                rows={2}
                maxLength={2000}
                className="w-full rounded-lg border border-border-subtle bg-elevated px-3 py-2 text-xs text-fg-default focus:outline-none focus:ring-2 focus:ring-brand-primary/40"
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={submitting}
                  onClick={() => void handleRequestApproval()}
                >
                  {submitting ? (
                    <span className="inline-flex items-center gap-1.5">
                      <FastSpinner className="h-3.5 w-3.5" />
                      Submitting...
                    </span>
                  ) : (
                    "Request Sign-off"
                  )}
                </Button>
              </div>
            </div>

            {modalError && (
              <div
                role="alert"
                className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
              >
                {modalError}
              </div>
            )}

            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {loadingDrawer ? (
                <div className="flex items-center justify-center py-6 text-xs text-fg-muted">
                  <FastSpinner className="mr-2 h-4 w-4" />
                  Loading approvals...
                </div>
              ) : approvals.length === 0 ? (
                <p className="py-6 text-center text-xs text-fg-subtle">
                  No approval requests yet.
                </p>
              ) : (
                approvals.map((app) => (
                  <div
                    key={app.id}
                    className="rounded-xl border border-border-subtle bg-elevated/60 p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold uppercase tracking-wide text-fg-default">
                        {app.status.replace("_", " ")}
                      </span>
                      <span className="text-[11px] text-fg-subtle">
                        {new Date(app.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    {app.decision_note && (
                      <p className="text-fg-muted">{app.decision_note}</p>
                    )}
                    {app.status === "pending" && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={submitting}
                          onClick={() => void handleDecide(app.id, "approved")}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="tertiary"
                          disabled={submitting}
                          onClick={() => void handleDecide(app.id, "changes_requested")}
                        >
                          Request Changes
                        </Button>
                        <Button
                          size="sm"
                          variant="tertiary"
                          disabled={submitting}
                          onClick={() => void handleDecide(app.id, "rejected")}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Share Links Modal */}
      {sharesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSharesOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={sharesTitleId}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 id={sharesTitleId} className="text-base font-semibold text-fg-default">
                Expiring Guest Share Links
              </h2>
              <button
                type="button"
                aria-label="Close share dialog"
                onClick={() => setSharesOpen(false)}
                className={`rounded-lg p-1 text-fg-muted hover:bg-elevated hover:text-fg-default ${FOCUS_RING_CLASS}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
              <input
                type="text"
                value={shareLabel}
                onChange={(e) => setShareLabel(e.target.value)}
                placeholder="Link label"
                aria-label="Share link label"
                maxLength={120}
                className={`rounded-lg border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
              />
              <select
                value={shareHours}
                onChange={(e) =>
                  setShareHours(Number(e.target.value) as 1 | 24 | 168 | 720)
                }
                aria-label="Link expiration"
                className={`rounded-lg border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs text-fg-default ${FOCUS_RING_CLASS}`}
              >
                <option value={1} className={OPTION_CLASS}>
                  1 hour
                </option>
                <option value={24} className={OPTION_CLASS}>
                  24 hours
                </option>
                <option value={168} className={OPTION_CLASS}>
                  7 days
                </option>
                <option value={720} className={OPTION_CLASS}>
                  30 days
                </option>
              </select>
              <Button
                size="sm"
                disabled={submitting}
                onClick={() => void handleCreateShare()}
              >
                {submitting ? (
                  <span className="inline-flex items-center gap-1.5">
                    <FastSpinner className="h-3.5 w-3.5" />
                    Creating...
                  </span>
                ) : (
                  "Create Link"
                )}
              </Button>
            </div>

            {newShareUrl && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-brand-primary/30 bg-brand-primary/10 px-3 py-2 text-xs">
                <span className="truncate font-mono text-fg-default">{newShareUrl}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(newShareUrl)
                      .then(() => {
                        setCopied(true);
                        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                        copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
                      })
                      .catch(() => {});
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 rounded bg-surface px-2 py-1 text-[11px] font-medium text-fg-default ${FOCUS_RING_CLASS}`}
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}

            {modalError && (
              <div
                role="alert"
                className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error"
              >
                {modalError}
              </div>
            )}

            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {loadingDrawer ? (
                <div className="flex items-center justify-center py-6 text-xs text-fg-muted">
                  <FastSpinner className="mr-2 h-4 w-4" />
                  Loading links...
                </div>
              ) : shares.length === 0 ? (
                <p className="py-6 text-center text-xs text-fg-subtle">
                  No share links created for this page.
                </p>
              ) : (
                shares.map((link) => {
                  const isRevoked = Boolean(link.revoked_at);
                  const isExpired = Date.parse(link.expires_at) <= Date.now();
                  return (
                    <div
                      key={link.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-elevated/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-fg-default">
                          {link.label || "Guest link"}
                        </div>
                        <div className="text-[11px] text-fg-subtle">
                          {isRevoked
                            ? "Revoked"
                            : isExpired
                            ? "Expired"
                            : `Expires ${new Date(link.expires_at).toLocaleString()}`}
                        </div>
                      </div>
                      {!isRevoked && !isExpired && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleRevokeShare(link.id)}
                          aria-label={`Revoke ${link.label || "link"}`}
                          className={`rounded p-1.5 text-fg-muted hover:bg-status-error/10 hover:text-status-error disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
