"use client";

import React, { useEffect, useState } from "react";
import { Folder, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { KnowledgeFolder } from "./types";

export type KnowledgeModalState =
  | { type: "create-folder"; parentId: string | null }
  | { type: "create-page"; folderId: string }
  | { type: "rename"; kind: "folder" | "page"; id: string; currentName: string }
  | { type: "move-page"; pageId: string; currentFolderId: string }
  | null;

interface KnowledgeModalsProps {
  modal: KnowledgeModalState;
  folders: KnowledgeFolder[];
  onClose: () => void;
  onCreateFolder: (name: string, description: string, parentId: string | null) => void;
  onCreatePage: (title: string, folderId: string) => void;
  onRename: (kind: "folder" | "page", id: string, newName: string) => void;
  onMovePage: (pageId: string, targetFolderId: string) => void;
}

export function KnowledgeModals({
  modal,
  folders,
  onClose,
  onCreateFolder,
  onCreatePage,
  onRename,
  onMovePage,
}: KnowledgeModalsProps) {
  const [nameInput, setNameInput] = useState("");
  const [descInput, setDescInput] = useState("");
  const [folderQuery, setFolderQuery] = useState("");

  useEffect(() => {
    if (!modal) return;
    if (modal.type === "rename") {
      setNameInput(modal.currentName);
    } else {
      setNameInput("");
    }
    setDescInput("");
    setFolderQuery("");
  }, [modal]);

  if (!modal) return null;

  const getFolderPath = (folder: KnowledgeFolder): string => {
    const map = new Map(folders.map((f) => [f.id, f]));
    const parts: string[] = [folder.name];
    let cur = folder;
    while (cur.parentId) {
      const parent = map.get(cur.parentId);
      if (!parent) break;
      parts.unshift(parent.name);
      cur = parent;
    }
    return parts.join(" / ");
  };

  if (modal.type === "create-folder") {
    const parent = modal.parentId ? folders.find((f) => f.id === modal.parentId) : null;
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{parent ? `New Subfolder in ${parent.name}` : "New Folder"}</DialogTitle>
            <DialogDescription>
              Organize workspace pages into a dedicated folder destination.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!nameInput.trim()) return;
              onCreateFolder(nameInput.trim(), descInput.trim(), modal.parentId);
              onClose();
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="ks-folder-name" className="block text-xs font-medium text-fg-muted mb-1">
                Folder name
              </label>
              <input
                id="ks-folder-name"
                autoFocus
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Architecture"
                className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="ks-folder-desc" className="block text-xs font-medium text-fg-muted mb-1">
                Description (optional)
              </label>
              <input
                id="ks-folder-desc"
                type="text"
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                placeholder="Short 1-line summary..."
                className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={!nameInput.trim()}>
                Create Folder
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  if (modal.type === "create-page") {
    const targetFolder = folders.find((f) => f.id === modal.folderId);
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Page</DialogTitle>
            <DialogDescription>
              Create a new page inside {targetFolder?.name ?? "this folder"}.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!nameInput.trim()) return;
              onCreatePage(nameInput.trim(), modal.folderId);
              onClose();
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="ks-page-title" className="block text-xs font-medium text-fg-muted mb-1">
                Page title
              </label>
              <input
                id="ks-page-title"
                autoFocus
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Q1 Security Review"
                className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={!nameInput.trim()}>
                Create Page
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  if (modal.type === "rename") {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename {modal.kind === "folder" ? "Folder" : "Page"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!nameInput.trim()) return;
              onRename(modal.kind, modal.id, nameInput.trim());
              onClose();
            }}
            className="space-y-3"
          >
            <input
              autoFocus
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-fg-default focus:border-brand-primary focus:outline-none"
            />
            <DialogFooter>
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={!nameInput.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  // Move Page Picker
  const matchingFolders = folders.filter((f) =>
    getFolderPath(f).toLowerCase().includes(folderQuery.trim().toLowerCase())
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move to folder</DialogTitle>
          <DialogDescription>Select a destination folder for this page.</DialogDescription>
        </DialogHeader>

        <div className="relative flex items-center">
          <Search
            strokeWidth={1.5}
            className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-fg-subtle"
          />
          <input
            autoFocus
            type="text"
            value={folderQuery}
            onChange={(e) => setFolderQuery(e.target.value)}
            placeholder="Search folders..."
            className="w-full rounded-lg border border-border-subtle bg-surface pl-8 pr-3 py-2 text-sm text-fg-default placeholder:text-fg-subtle focus:border-brand-primary focus:outline-none"
          />
        </div>

        <div className="max-h-60 overflow-y-auto divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
          {matchingFolders.length === 0 ? (
            <div className="py-6 text-center text-xs text-fg-subtle">No matching folders</div>
          ) : (
            matchingFolders.map((f) => {
              const isCurrent = f.id === modal.currentFolderId;
              return (
                <button
                  key={f.id}
                  type="button"
                  disabled={isCurrent}
                  onClick={() => {
                    onMovePage(modal.pageId, f.id);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-elevated disabled:opacity-50 transition cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Folder strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                    <span className="truncate font-medium text-fg-default">
                      {getFolderPath(f)}
                    </span>
                  </span>
                  {isCurrent && (
                    <span className="text-[10px] text-fg-subtle shrink-0">Current</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
