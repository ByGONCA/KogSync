"use client";

import React from "react";
import { LayoutTemplate, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { WHITEBOARD_TEMPLATES } from "@/lib/whiteboards/templates";
import type { WhiteboardTemplate } from "@/lib/whiteboards/types";
import { WhiteboardThumbnail } from "./WhiteboardThumbnail";

interface TemplatesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectTemplate: (template: WhiteboardTemplate) => void;
}

export function TemplatesModal({
  open,
  onOpenChange,
  onSelectTemplate,
}: TemplatesModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl border-border-subtle bg-surface/95 backdrop-blur-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-fg-default">
            <LayoutTemplate className="h-4 w-4 text-brand-primary" strokeWidth={1.75} />
            <span>Start from a whiteboard template</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-fg-muted">
            Combine structured frames, sticky notes, and hand-drawn diagrams on an infinite canvas.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {WHITEBOARD_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                onSelectTemplate(tpl);
                onOpenChange(false);
              }}
              className="group flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-elevated/60 text-left transition-all hover:border-border-strong hover:bg-elevated"
            >
              <div className="relative h-32 w-full border-b border-border-subtle">
                {tpl.data.elements.length > 0 ? (
                  <WhiteboardThumbnail
                    elements={tpl.data.elements}
                    className="h-full w-full"
                  />
                ) : (
                  <div className="relative flex h-full w-full items-center justify-center bg-slate-50 dark:bg-zinc-950">
                    <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
                      <defs>
                        <pattern id="tpl-blank-dots" width={14} height={14} patternUnits="userSpaceOnUse">
                          <circle cx={7} cy={7} r={0.85} fill="rgba(148,163,184,0.35)" />
                        </pattern>
                      </defs>
                      <rect width="100%" height="100%" fill="url(#tpl-blank-dots)" />
                    </svg>
                    <div className="relative z-10 flex h-9 w-9 items-center justify-center rounded-full border border-border-subtle bg-surface text-fg-muted group-hover:text-fg-default">
                      <Plus className="h-4 w-4" strokeWidth={1.75} />
                    </div>
                  </div>
                )}
                <span className="absolute right-2 top-2 rounded-md border border-border-subtle bg-surface/90 px-1.5 py-0.5 text-[10px] font-medium text-fg-muted">
                  {tpl.category}
                </span>
              </div>
              <div className="p-3">
                <div className="text-xs font-semibold text-fg-default">{tpl.name}</div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-fg-muted">
                  {tpl.description}
                </p>
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
