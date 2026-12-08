"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { instantiateTemplate } from "@/lib/whiteboards/templates";
import { DEFAULT_BOARD_DATA } from "@/lib/whiteboards/validation";
import type {
  WhiteboardData,
  WhiteboardRecord,
  WhiteboardTemplate,
} from "@/lib/whiteboards/types";
import type { WhiteboardUiSettings } from "@/lib/whiteboards/settings";
import { TemplatesModal } from "./TemplatesModal";
import { WhiteboardCanvasView } from "./WhiteboardCanvasView";
import { WhiteboardsGalleryView } from "./WhiteboardsGalleryView";

interface WhiteboardsWorkspaceProps {
  currentUserId: string;
  userInitials: string;
  initialUiPreferences?: Partial<WhiteboardUiSettings>;
}

export function WhiteboardsWorkspace({
  currentUserId,
  userInitials,
  initialUiPreferences,
}: WhiteboardsWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [boards, setBoards] = useState<WhiteboardRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "unsaved">("saved");

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeBoardId = useMemo(() => {
    if (!pathname) return null;
    const prefix = "/whiteboards/";
    if (!pathname.startsWith(prefix)) return null;
    const rest = pathname.slice(prefix.length).split("/")[0];
    return rest || null;
  }, [pathname]);

  const activeBoard = useMemo(
    () => (activeBoardId ? boards.find((b) => b.id === activeBoardId) ?? null : null),
    [activeBoardId, boards]
  );

  const loadBoards = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/whiteboards", { cache: "no-store" });
      if (!res.ok) {
        if (res.status >= 500) {
          setMigrationNotice(
            "Whiteboards storage is not initialized yet. Apply the latest database migration to persist boards."
          );
        }
        setBoards([]);
        return;
      }
      const json = (await res.json()) as { whiteboards?: WhiteboardRecord[] };
      setMigrationNotice(null);
      setBoards(json.whiteboards ?? []);
    } catch {
      setMigrationNotice("Unable to reach the whiteboards service.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBoards();
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [loadBoards]);

  const handleOpenBoard = useCallback(
    (boardId: string) => {
      router.push(`/whiteboards/${boardId}`);
    },
    [router]
  );

  const handleBackToGallery = useCallback(() => {
    router.push("/whiteboards");
  }, [router]);

  const createBoard = useCallback(
    async (opts: { title: string; category: string; boardData: WhiteboardData }) => {
      setCreating(true);
      try {
        const res = await fetch("/api/whiteboards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: opts.title,
            category: opts.category,
            boardData: opts.boardData,
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as { whiteboard?: WhiteboardRecord };
        if (json.whiteboard) {
          setBoards((prev) => [json.whiteboard!, ...prev]);
          router.push(`/whiteboards/${json.whiteboard.id}`);
        }
      } finally {
        setCreating(false);
      }
    },
    [router]
  );

  const handleCreateBlank = useCallback(() => {
    void createBoard({
      title: `Untitled board ${boards.length + 1}`,
      category: "",
      boardData: DEFAULT_BOARD_DATA,
    });
  }, [boards.length, createBoard]);

  const handleSelectTemplate = useCallback(
    (template: WhiteboardTemplate) => {
      const inst = instantiateTemplate(template.id);
      void createBoard({
        title: inst.name,
        category: inst.category,
        boardData: inst.data,
      });
    },
    [createBoard]
  );

  const handleUpdateMeta = useCallback(
    async (
      boardId: string,
      patch: { title?: string; category?: string; starred?: boolean }
    ) => {
      setBoards((prev) =>
        prev.map((b) =>
          b.id === boardId
            ? { ...b, ...patch, updated_at: new Date().toISOString() }
            : b
        )
      );
      try {
        const res = await fetch(`/api/whiteboards/${boardId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          const json = (await res.json()) as { whiteboard?: WhiteboardRecord };
          if (json.whiteboard) {
            setBoards((prev) =>
              prev.map((b) => (b.id === boardId ? json.whiteboard! : b))
            );
          }
        }
      } catch {
        // Keep optimistic state; next save will sync
      }
    },
    []
  );

  const handleChangeBoardData = useCallback(
    (boardId: string, nextData: WhiteboardData) => {
      setSaveStatus("unsaved");
      setBoards((prev) =>
        prev.map((b) =>
          b.id === boardId
            ? {
                ...b,
                board_data: nextData,
                element_count: nextData.elements.length,
                updated_at: new Date().toISOString(),
              }
            : b
        )
      );

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(async () => {
        setSaveStatus("saving");
        try {
          const res = await fetch(`/api/whiteboards/${boardId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ boardData: nextData }),
          });
          setSaveStatus(res.ok ? "saved" : "unsaved");
        } catch {
          setSaveStatus("unsaved");
        }
      }, 750);
    },
    []
  );

  const handleDuplicateBoard = useCallback(
    (board: WhiteboardRecord) => {
      void createBoard({
        title: `${board.title} (Copy)`,
        category: board.category,
        boardData: board.board_data,
      });
    },
    [createBoard]
  );

  const handleDeleteBoard = useCallback(
    async (boardId: string) => {
      setBoards((prev) => prev.filter((b) => b.id !== boardId));
      if (activeBoardId === boardId) {
        router.push("/whiteboards");
      }
      try {
        await fetch(`/api/whiteboards/${boardId}`, { method: "DELETE" });
      } catch {
        // Ignore network errors on delete
      }
    },
    [activeBoardId, router]
  );

  return (
    <>
      {activeBoard ? (
        <WhiteboardCanvasView
          board={activeBoard}
          currentUserId={currentUserId}
          saveStatus={saveStatus}
          userInitials={userInitials}
          initialUiPreferences={initialUiPreferences}
          onBackToGallery={handleBackToGallery}
          onUpdateMeta={(patch) => void handleUpdateMeta(activeBoard.id, patch)}
          onChangeBoardData={(next) => handleChangeBoardData(activeBoard.id, next)}
          onDuplicateBoard={() => handleDuplicateBoard(activeBoard)}
          onDeleteBoard={() => void handleDeleteBoard(activeBoard.id)}
        />
      ) : (
        <WhiteboardsGalleryView
          boards={boards}
          loading={loading}
          creating={creating}
          userInitials={userInitials}
          migrationNotice={migrationNotice}
          onOpenBoard={handleOpenBoard}
          onCreateBlank={handleCreateBlank}
          onOpenTemplates={() => setTemplatesOpen(true)}
          onToggleStar={(b) => void handleUpdateMeta(b.id, { starred: !b.starred })}
          onDuplicateBoard={handleDuplicateBoard}
          onDeleteBoard={(id) => void handleDeleteBoard(id)}
        />
      )}

      <TemplatesModal
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        onSelectTemplate={handleSelectTemplate}
      />
    </>
  );
}
