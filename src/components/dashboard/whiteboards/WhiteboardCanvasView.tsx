"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  CreditCard,
  Diamond,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Frame as FrameIcon,
  Grid3X3,
  Hand,
  Image as ImageIcon,
  Layers,
  Link2,
  Maximize2,
  MoreHorizontal,
  MousePointer2,
  PenLine,
  Play,
  Redo2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  StickyNote,
  ThumbsUp,
  Timer,
  Trash2,
  Type,
  Undo2,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { FastSpinner } from "@/components/motion";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  buildConnectorSvgPath,
  buildSketchShapePath,
  buildSmoothFreehandPath,
  findSnapTarget,
  getBoardBounds,
  getElementBounds,
  getFrameChildrenIds,
  rectsIntersect,
  resolveConnectorEndpoints,
  translateElement,
  type Rect,
} from "@/lib/whiteboards/geometry";
import {
  FILL_COLORS,
  STICKY_PALETTE,
  STROKE_COLORS,
  type CardType,
  type ConnectorElement,
  type CurveStyle,
  type FrameElement,
  type PathElement,
  type ShapeElement,
  type ShapeKind,
  type StickyColorId,
  type WhiteboardData,
  type WhiteboardElement,
  type WhiteboardRecord,
  type WhiteboardToolId,
} from "@/lib/whiteboards/types";
import {
  arrangeClusteredElements,
  computeFrameViewport,
  countUserVotes,
  extractSynthesizableElements,
  getOrderedFrames,
  toggleElementVote,
} from "@/lib/whiteboards/facilitation";
import {
  AiSynthesisDrawer,
  ConvertSelectionModal,
  EmbedWorkspaceObjectModal,
  type EmbeddableWorkspaceItem,
  type SynthesisDraftResult,
} from "./WhiteboardPowerUps";
import {
  GRID_SIZE_PX,
  getGridOpacityMultiplier,
  mergeWhiteboardUiSettings,
  resolveCanvasTheme,
  resolveContrastingInk,
  resolveFrameStyle,
  resolveShapeTextColor,
  type WhiteboardCanvasBackground,
  type WhiteboardGridOpacity,
  type WhiteboardGridSize,
  type WhiteboardGridStyle,
  type WhiteboardUiSettings,
} from "@/lib/whiteboards/settings";
import { WhiteboardThumbnail } from "./WhiteboardThumbnail";

interface WhiteboardCanvasViewProps {
  board: WhiteboardRecord;
  currentUserId: string;
  saveStatus: "saved" | "saving" | "unsaved";
  userInitials: string;
  initialUiPreferences?: Partial<WhiteboardUiSettings>;
  onBackToGallery: () => void;
  onUpdateMeta: (patch: {
    title?: string;
    category?: string;
    starred?: boolean;
  }) => void;
  onChangeBoardData: (data: WhiteboardData) => void;
  onDuplicateBoard: () => void;
  onDeleteBoard: () => void;
}

type HandleDir = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

type DragState =
  | { kind: "none" }
  | { kind: "pan"; startClientX: number; startClientY: number; origX: number; origY: number }
  | {
      kind: "move";
      startWorldX: number;
      startWorldY: number;
      ids: string[];
      snapshot: WhiteboardElement[];
    }
  | {
      kind: "resize";
      id: string;
      dir: HandleDir;
      startWorldX: number;
      startWorldY: number;
      origBox: Rect;
      snapshot: WhiteboardElement[];
    }
  | {
      kind: "marquee";
      startWorldX: number;
      startWorldY: number;
      currWorldX: number;
      currWorldY: number;
    }
  | {
      kind: "draw-shape";
      id: string;
      startWorldX: number;
      startWorldY: number;
    }
  | {
      kind: "draw-connector";
      id: string;
      startWorldX: number;
      startWorldY: number;
    }
  | {
      kind: "draw-path";
      id: string;
    }
  | {
      kind: "erase";
    };

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

const CARD_TONE_CLASSES: Record<string, string> = {
  success: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  info: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  neutral: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
};

export function WhiteboardCanvasView({
  board,
  currentUserId,
  saveStatus,
  userInitials,
  initialUiPreferences,
  onBackToGallery,
  onUpdateMeta,
  onChangeBoardData,
  onDuplicateBoard,
  onDeleteBoard,
}: WhiteboardCanvasViewProps) {
  const { theme } = useTheme();
  const gridPatternId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uiSettings, setUiSettings] = useState<WhiteboardUiSettings>(() => {
    const base = mergeWhiteboardUiSettings(initialUiPreferences);
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem("kogsync_whiteboard_ui_prefs");
        if (raw) {
          return mergeWhiteboardUiSettings({ ...base, ...JSON.parse(raw) });
        }
      } catch {
        // ignore storage errors
      }
    }
    return base;
  });
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<WhiteboardUiSettings>>).detail;
      if (detail) {
        setUiSettings((prev) => mergeWhiteboardUiSettings({ ...prev, ...detail }));
      }
    };
    window.addEventListener("kogsync:whiteboard-prefs", handler);
    return () => window.removeEventListener("kogsync:whiteboard-prefs", handler);
  }, []);

  const updateUiSettings = useCallback((patch: Partial<WhiteboardUiSettings>) => {
    setUiSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem("kogsync_whiteboard_ui_prefs", JSON.stringify(next));
      } catch {
        // ignore
      }
      void fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whiteboard_preferences: next }),
      }).catch(() => {});
      return next;
    });
  }, []);

  const canvasTheme = useMemo(
    () =>
      resolveCanvasTheme(
        uiSettings.canvasBackground,
        theme === "dark" ? "dark" : "light"
      ),
    [theme, uiSettings.canvasBackground]
  );

  const [data, setData] = useState<WhiteboardData>(board.board_data);
  const [history, setHistory] = useState<WhiteboardElement[][]>([]);
  const [redoStack, setRedoStack] = useState<WhiteboardElement[][]>([]);

  const [tool, setTool] = useState<WhiteboardToolId>("select");
  const [activeShapeKind, setActiveShapeKind] = useState<ShapeKind>("rectangle");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [snapPreview, setSnapPreview] = useState<{ x: number; y: number } | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 1200, height: 760 });

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(board.title);
  const [editingCategory, setEditingCategory] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState(board.category);

  // Stage 2 Power-Ups state
  const [embedModalOpen, setEmbedModalOpen] = useState(false);
  const [convertMode, setConvertMode] = useState<"task" | "page" | null>(null);
  const [votingMode, setVotingMode] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [presentFrameIndex, setPresentFrameIndex] = useState(0);
  const [timerSecondsLeft, setTimerSecondsLeft] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [aiBusy, setAiBusy] = useState<"cluster" | "synthesize" | null>(null);
  const [synthesisResult, setSynthesisResult] = useState<SynthesisDraftResult | null>(null);
  const [powerUpNotice, setPowerUpNotice] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);

  const voterId = currentUserId;

  const orderedFrames = useMemo(
    () => getOrderedFrames(data.elements),
    [data.elements]
  );

  const usedVotes = useMemo(
    () => countUserVotes(data.elements, voterId),
    [data.elements, voterId]
  );

  const dragRef = useRef<DragState>({ kind: "none" });
  const [marqueeRect, setMarqueeRect] = useState<Rect | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  const lastBoardIdRef = useRef(board.id);

  // Facilitation timer countdown
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (timerRunning && timerSecondsLeft <= 0) {
      setTimerRunning(false);
    }
  }, [timerRunning, timerSecondsLeft]);

  // Refresh live embedded workspace objects on mount / board change
  useEffect(() => {
    const targetBoardId = board.id;
    const linkedCards = board.board_data.elements.filter(
      (el): el is Extract<WhiteboardElement, { type: "card" }> =>
        el.type === "card" && Boolean(el.linkedObject)
    );
    if (linkedCards.length === 0) return;

    let cancelled = false;
    const refreshLinked = async () => {
      try {
        const now = new Date();
        const start = new Date(now.getTime() - 7 * 86_400_000).toISOString();
        const end = new Date(now.getTime() + 30 * 86_400_000).toISOString();

        const [tasksRes, pagesRes, calRes] = await Promise.all([
          linkedCards.some((c) => c.linkedObject?.kind === "task")
            ? fetch("/api/tasks?limit=150", { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : { tasks: [] }))
                .catch(() => ({ tasks: [] }))
            : Promise.resolve({ tasks: [] }),
          linkedCards.some((c) => c.linkedObject?.kind === "page")
            ? fetch("/api/knowledge", { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : { pages: [] }))
                .catch(() => ({ pages: [] }))
            : Promise.resolve({ pages: [] }),
          linkedCards.some((c) => c.linkedObject?.kind === "calendar")
            ? fetch(
                `/api/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
                { cache: "no-store" }
              )
                .then((r) => (r.ok ? r.json() : { items: [] }))
                .catch(() => ({ items: [] }))
            : Promise.resolve({ items: [] }),
        ]);

        if (cancelled || lastBoardIdRef.current !== targetBoardId) return;

        const taskMap = new Map<string, { title: string; status: string; priority: string }>(
          (Array.isArray(tasksRes.tasks) ? tasksRes.tasks : []).map(
            (t: { id: string; title: string; status: string; priority: string }) => [
              t.id,
              t,
            ]
          )
        );
        const pageMap = new Map<string, { title: string; excerpt: string }>(
          (Array.isArray(pagesRes.pages) ? pagesRes.pages : []).map(
            (p: { id: string; title: string; excerpt: string }) => [p.id, p]
          )
        );
        const calMap = new Map<string, { title: string; status?: string }>(
          (Array.isArray(calRes.items) ? calRes.items : []).map(
            (c: { id: string; title: string; status?: string }) => [
              String(c.id).replace(/^native:/, ""),
              c,
            ]
          )
        );

        setData((prev) => {
          let changed = false;
          const nextElements = prev.elements.map((el) => {
            if (el.type !== "card" || !el.linkedObject) return el;
            if (el.linkedObject.kind === "task") {
              const live = taskMap.get(el.linkedObject.id);
              if (!live) return el;
              const nextStatus = live.status.replace("_", " ");
              if (live.title !== el.title || nextStatus !== el.status) {
                changed = true;
                return {
                  ...el,
                  title: live.title,
                  status: nextStatus,
                  statusTone: (live.status === "done"
                    ? "success"
                    : live.status === "blocked"
                    ? "warning"
                    : live.status === "in_progress"
                    ? "info"
                    : "neutral") as "success" | "warning" | "info" | "neutral",
                };
              }
            } else if (el.linkedObject.kind === "page") {
              const live = pageMap.get(el.linkedObject.id);
              if (!live) return el;
              if (live.title !== el.title) {
                changed = true;
                return { ...el, title: live.title, subtitle: live.excerpt || el.subtitle };
              }
            } else if (el.linkedObject.kind === "calendar") {
              const live = calMap.get(el.linkedObject.id);
              if (!live) return el;
              if (live.title !== el.title || (live.status && live.status !== el.status)) {
                changed = true;
                return { ...el, title: live.title, status: live.status ?? el.status };
              }
            }
            return el;
          });
          return changed ? { ...prev, elements: nextElements } : prev;
        });
      } catch {
        // Ignore transient network errors when refreshing embedded cards
      }
    };

    void refreshLinked();
    return () => {
      cancelled = true;
    };
  }, [board.id, board.board_data.elements]);

  // Sync if board prop changes ID
  useEffect(() => {
    if (lastBoardIdRef.current === board.id) return;
    lastBoardIdRef.current = board.id;
    setData(board.board_data);
    setTitleDraft(board.title);
    setCategoryDraft(board.category);
    setSelectedIds([]);
    setEditingId(null);
    setHistory([]);
    setRedoStack([]);
  }, [board]);

  // Track container dimensions for minimap & fit-to-screen
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerSize({
          width: Math.max(320, entry.contentRect.width),
          height: Math.max(240, entry.contentRect.height),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const commitData = useCallback(
    (next: WhiteboardData, recordHistory = true) => {
      if (recordHistory) {
        setHistory((prev) => [...prev.slice(-39), dataRef.current.elements]);
        setRedoStack([]);
      }
      setData(next);
      onChangeBoardData(next);
    },
    [onChangeBoardData]
  );

  const updateElementsLive = useCallback((elements: WhiteboardElement[]) => {
    setData((prev) => ({ ...prev, elements }));
  }, []);

  const updateViewport = useCallback(
    (viewport: WhiteboardData["viewport"]) => {
      const next = { ...dataRef.current, viewport };
      setData(next);
      onChangeBoardData(next);
    },
    [onChangeBoardData]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setRedoStack((r) => [...r, dataRef.current.elements]);
      const next = { ...dataRef.current, elements: previous };
      setData(next);
      onChangeBoardData(next);
      setSelectedIds([]);
      return prev.slice(0, -1);
    });
  }, [onChangeBoardData]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setHistory((h) => [...h, dataRef.current.elements]);
      const next = { ...dataRef.current, elements: restored };
      setData(next);
      onChangeBoardData(next);
      setSelectedIds([]);
      return prev.slice(0, -1);
    });
  }, [onChangeBoardData]);

  const deleteSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const nextElements = dataRef.current.elements.filter((el) => !idSet.has(el.id));
    commitData({ ...dataRef.current, elements: nextElements });
    setSelectedIds([]);
    setEditingId(null);
  }, [commitData, selectedIds]);

  const duplicateSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const maxZ = dataRef.current.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const clones: WhiteboardElement[] = [];
    const newIds: string[] = [];
    dataRef.current.elements.forEach((el, idx) => {
      if (!idSet.has(el.id)) return;
      const newId = makeId(el.type);
      newIds.push(newId);
      clones.push({
        ...translateElement(el, 28, 28),
        id: newId,
        zIndex: maxZ + idx + 1,
      });
    });
    commitData({
      ...dataRef.current,
      elements: [...dataRef.current.elements, ...clones],
    });
    setSelectedIds(newIds);
  }, [commitData, selectedIds]);

  const zoomAtClientPoint = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const mouseX = clientX - rect.left;
      const mouseY = clientY - rect.top;
      const vp = dataRef.current.viewport;
      const nextZoom = Math.min(3, Math.max(0.25, vp.zoom * factor));
      const worldX = (mouseX - vp.x) / vp.zoom;
      const worldY = (mouseY - vp.y) / vp.zoom;
      updateViewport({
        x: mouseX - worldX * nextZoom,
        y: mouseY - worldY * nextZoom,
        zoom: nextZoom,
      });
    },
    [updateViewport]
  );

  const zoomAroundCenter = useCallback(
    (factor: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      zoomAtClientPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
    },
    [zoomAtClientPoint]
  );

  const fitToScreen = useCallback(() => {
    const bounds = getBoardBounds(dataRef.current.elements);
    const pad = 80;
    const scaleX = (containerSize.width - pad * 2) / Math.max(1, bounds.width);
    const scaleY = (containerSize.height - pad * 2) / Math.max(1, bounds.height);
    const zoom = Math.min(1.25, Math.max(0.25, Math.min(scaleX, scaleY)));
    const x = containerSize.width / 2 - (bounds.x + bounds.width / 2) * zoom;
    const y = containerSize.height / 2 - (bounds.y + bounds.height / 2) * zoom;
    updateViewport({ x, y, zoom });
  }, [containerSize.height, containerSize.width, updateViewport]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (presenting) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.code === "Space" && !isTyping) {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }

      if (isTyping) {
        if (e.key === "Escape") {
          setEditingId(null);
          setEditingTitle(false);
          setEditingCategory(false);
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        e.stopPropagation();
        fitToScreen();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "1") {
        e.preventDefault();
        e.stopPropagation();
        updateViewport({ ...dataRef.current.viewport, zoom: 1 });
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key === "=" || e.key === "+" || e.code === "Equal" || e.code === "NumpadAdd")
      ) {
        e.preventDefault();
        e.stopPropagation();
        zoomAroundCenter(1.15);
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key === "-" || e.key === "_" || e.code === "Minus" || e.code === "NumpadSubtract")
      ) {
        e.preventDefault();
        e.stopPropagation();
        zoomAroundCenter(0.87);
        return;
      }

      if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 120 : 48;
        const nudge = e.shiftKey ? 16 : 4;
        if (selectedIds.length > 0 && tool !== "hand") {
          const dx = e.key === "ArrowLeft" ? -nudge : e.key === "ArrowRight" ? nudge : 0;
          const dy = e.key === "ArrowUp" ? -nudge : e.key === "ArrowDown" ? nudge : 0;
          const idSet = new Set(selectedIds);
          commitData({
            ...dataRef.current,
            elements: dataRef.current.elements.map((el) =>
              idSet.has(el.id) ? translateElement(el, dx, dy) : el
            ),
          });
        } else {
          const dx = e.key === "ArrowLeft" ? step : e.key === "ArrowRight" ? -step : 0;
          const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
          const vp = dataRef.current.viewport;
          updateViewport({ ...vp, x: vp.x + dx, y: vp.y + dy });
        }
        return;
      }

      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        zoomAroundCenter(1.15);
        return;
      }
      if (e.key === "-") {
        e.preventDefault();
        zoomAroundCenter(0.87);
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key === "Escape") {
        setSelectedIds([]);
        setEditingId(null);
        setTool("select");
        return;
      }

      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "h") setTool("hand");
      else if (k === "s") setTool("sticky");
      else if (k === "t") setTool("text");
      else if (k === "r") {
        setActiveShapeKind("rectangle");
        setTool("rect");
      } else if (k === "o") {
        setActiveShapeKind("ellipse");
        setTool("ellipse");
      } else if (k === "d") {
        setActiveShapeKind("diamond");
        setTool("diamond");
      } else if (k === "a") setTool("connector");
      else if (k === "p") setTool("pen");
      else if (k === "e") setTool("eraser");
      else if (k === "f") setTool("frame");
      else if (k === "c") setTool("card");
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceHeld(false);
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    commitData,
    deleteSelected,
    duplicateSelected,
    fitToScreen,
    handleRedo,
    handleUndo,
    selectedIds,
    tool,
    updateViewport,
    zoomAroundCenter,
  ]);

  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const vp = dataRef.current.viewport;
    if (!rect) return { x: clientX, y: clientY };
    return {
      x: (clientX - rect.left - vp.x) / vp.zoom,
      y: (clientY - rect.top - vp.y) / vp.zoom,
    };
  }, []);

  const elementMap = useMemo(() => {
    const map = new Map<string, WhiteboardElement>();
    for (const el of data.elements) map.set(el.id, el);
    return map;
  }, [data.elements]);

  const sortedElements = useMemo(
    () => [...data.elements].sort((a, b) => a.zIndex - b.zIndex),
    [data.elements]
  );

  const selectedElements = useMemo(
    () => data.elements.filter((el) => selectedIds.includes(el.id)),
    [data.elements, selectedIds]
  );

  const nextZIndex = useCallback(
    () => dataRef.current.elements.reduce((m, e) => Math.max(m, e.zIndex), 0) + 1,
    []
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editingId) setEditingId(null);

    const world = screenToWorld(e.clientX, e.clientY);

    // Pan with Hand tool, Spacebar, or Middle mouse
    if (tool === "hand" || spaceHeld || e.button === 1) {
      dragRef.current = {
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: data.viewport.x,
        origY: data.viewport.y,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    // One-click placement tools: sticky, text, card
    if (tool === "sticky") {
      const id = makeId("sticky");
      const el: WhiteboardElement = {
        id,
        type: "sticky",
        zIndex: nextZIndex(),
        x: world.x - 85,
        y: world.y - 80,
        width: 170,
        height: 160,
        text: "New note",
        color: "yellow",
        fontSize: 14,
      };
      commitData({ ...data, elements: [...data.elements, el] });
      setSelectedIds([id]);
      setEditingId(id);
      setTool("select");
      return;
    }

    if (tool === "text") {
      const id = makeId("text");
      const el: WhiteboardElement = {
        id,
        type: "text",
        zIndex: nextZIndex(),
        x: world.x - 10,
        y: world.y - 16,
        width: 240,
        height: 40,
        text: "Type something...",
        fontSize: 18,
        fontWeight: "semibold",
        color: canvasTheme.defaultInk,
        align: "left",
      };
      commitData({ ...data, elements: [...data.elements, el] });
      setSelectedIds([id]);
      setEditingId(id);
      setTool("select");
      return;
    }

    if (tool === "card") {
      const id = makeId("card");
      const el: WhiteboardElement = {
        id,
        type: "card",
        zIndex: nextZIndex(),
        x: world.x - 110,
        y: world.y - 44,
        width: 220,
        height: 88,
        cardType: "Note",
        title: "Workspace Item",
        subtitle: "Click to edit details",
        status: "Active",
        statusTone: "info",
      };
      commitData({ ...data, elements: [...data.elements, el] });
      setSelectedIds([id]);
      setEditingId(id);
      setTool("select");
      return;
    }

    // Drag-to-create tools: frame, shape
    if (
      tool === "frame" ||
      tool === "rect" ||
      tool === "rounded" ||
      tool === "ellipse" ||
      tool === "diamond"
    ) {
      const id = makeId(tool === "frame" ? "frame" : "shape");
      const newEl: WhiteboardElement =
        tool === "frame"
          ? {
              id,
              type: "frame",
              zIndex: 1,
              x: world.x,
              y: world.y,
              width: 10,
              height: 10,
              title: "New Frame",
              backgroundColor: canvasTheme.frameBg,
              borderColor: canvasTheme.frameBorder,
            }
          : {
              id,
              type: "shape",
              shapeKind: activeShapeKind,
              zIndex: nextZIndex(),
              x: world.x,
              y: world.y,
              width: 10,
              height: 10,
              strokeColor: canvasTheme.defaultInk,
              fillColor: canvasTheme.isDark ? "#1e293b" : "#ffffff",
              strokeWidth: 2,
              roughStyle: "sketch",
              lineStyle: "solid",
              text: "",
              fontSize: 14,
            };

      setHistory((prev) => [...prev.slice(-39), data.elements]);
      setRedoStack([]);
      updateElementsLive([...data.elements, newEl]);
      dragRef.current = {
        kind: "draw-shape",
        id,
        startWorldX: world.x,
        startWorldY: world.y,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    // Connector tool
    if (tool === "connector") {
      const id = makeId("conn");
      const snap = findSnapTarget(world.x, world.y, data.elements);
      const sx = snap ? snap.point.x : world.x;
      const sy = snap ? snap.point.y : world.y;
      const newConn: ConnectorElement = {
        id,
        type: "connector",
        zIndex: nextZIndex(),
        x1: sx,
        y1: sy,
        x2: sx + 2,
        y2: sy + 2,
        fromId: snap?.elementId,
        strokeColor: canvasTheme.defaultSecondaryInk,
        strokeWidth: 2,
        arrowEnd: "arrow",
        lineStyle: "solid",
        curveStyle: "curved",
        roughStyle: "sketch",
      };
      setHistory((prev) => [...prev.slice(-39), data.elements]);
      setRedoStack([]);
      updateElementsLive([...data.elements, newConn]);
      dragRef.current = {
        kind: "draw-connector",
        id,
        startWorldX: sx,
        startWorldY: sy,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    // Freehand Pen tool
    if (tool === "pen") {
      const id = makeId("path");
      const newPath: PathElement = {
        id,
        type: "path",
        zIndex: nextZIndex(),
        points: [{ x: world.x, y: world.y }],
        strokeColor: canvasTheme.defaultInk,
        strokeWidth: 3,
        opacity: 1,
      };
      setHistory((prev) => [...prev.slice(-39), data.elements]);
      setRedoStack([]);
      updateElementsLive([...data.elements, newPath]);
      dragRef.current = { kind: "draw-path", id };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (tool === "eraser") {
      dragRef.current = { kind: "erase" };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    // Default Select tool -> start marquee selection
    setSelectedIds([]);
    dragRef.current = {
      kind: "marquee",
      startWorldX: world.x,
      startWorldY: world.y,
      currWorldX: world.x,
      currWorldY: world.y,
    };
    setMarqueeRect({ x: world.x, y: world.y, width: 0, height: 0 });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleElementPointerDown = (
    e: React.PointerEvent,
    el: WhiteboardElement
  ) => {
    if (tool === "hand" || spaceHeld || e.button === 1) return;
    e.stopPropagation();

    if (tool === "eraser") {
      commitData({
        ...data,
        elements: data.elements.filter((item) => item.id !== el.id),
      });
      return;
    }

    if (tool === "connector") {
      const world = screenToWorld(e.clientX, e.clientY);
      const id = makeId("conn");
      const snap = findSnapTarget(world.x, world.y, data.elements);
      const sx = snap ? snap.point.x : world.x;
      const sy = snap ? snap.point.y : world.y;
      const newConn: ConnectorElement = {
        id,
        type: "connector",
        zIndex: nextZIndex(),
        x1: sx,
        y1: sy,
        x2: sx + 2,
        y2: sy + 2,
        fromId: snap?.elementId ?? el.id,
        strokeColor: canvasTheme.defaultSecondaryInk,
        strokeWidth: 2,
        arrowEnd: "arrow",
        lineStyle: "solid",
        curveStyle: "curved",
        roughStyle: "sketch",
      };
      setHistory((prev) => [...prev.slice(-39), data.elements]);
      setRedoStack([]);
      updateElementsLive([...data.elements, newConn]);
      dragRef.current = {
        kind: "draw-connector",
        id,
        startWorldX: sx,
        startWorldY: sy,
      };
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    if (votingMode && (el.type === "sticky" || el.type === "card" || el.type === "shape")) {
      const res = toggleElementVote(data.elements, el.id, voterId, 5);
      if (res.outcome === "limit_reached") {
        setPowerUpNotice({
          tone: "info",
          text: "Vote limit reached (5 votes per board). Click a voted item to remove a vote.",
        });
        return;
      }
      if (res.outcome === "added" || res.outcome === "removed") {
        commitData({ ...data, elements: res.elements });
      }
      return;
    }

    if (tool !== "select") return;

    const nextSelected = e.shiftKey
      ? selectedIds.includes(el.id)
        ? selectedIds.filter((id) => id !== el.id)
        : [...selectedIds, el.id]
      : selectedIds.includes(el.id)
      ? selectedIds
      : [el.id];

    setSelectedIds(nextSelected);

    // Include frame children when moving a frame
    const moveSet = new Set<string>(nextSelected);
    for (const id of nextSelected) {
      const item = elementMap.get(id);
      if (item && item.type === "frame") {
        for (const childId of getFrameChildrenIds(item, data.elements)) {
          moveSet.add(childId);
        }
      }
    }

    const world = screenToWorld(e.clientX, e.clientY);
    dragRef.current = {
      kind: "move",
      startWorldX: world.x,
      startWorldY: world.y,
      ids: Array.from(moveSet),
      snapshot: data.elements,
    };
    containerRef.current?.setPointerCapture(e.pointerId);
  };

  const handleResizePointerDown = (
    e: React.PointerEvent,
    el: WhiteboardElement,
    dir: HandleDir
  ) => {
    e.stopPropagation();
    const world = screenToWorld(e.clientX, e.clientY);
    const box = getElementBounds(el);
    dragRef.current = {
      kind: "resize",
      id: el.id,
      dir,
      startWorldX: world.x,
      startWorldY: world.y,
      origBox: box,
      snapshot: data.elements,
    };
    containerRef.current?.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.kind === "none") {
      if (tool === "connector") {
        const world = screenToWorld(e.clientX, e.clientY);
        const snap = findSnapTarget(world.x, world.y, data.elements);
        setSnapPreview(snap ? snap.point : null);
      } else if (snapPreview) {
        setSnapPreview(null);
      }
      return;
    }

    if (drag.kind === "pan") {
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      setData((prev) => ({
        ...prev,
        viewport: { ...prev.viewport, x: drag.origX + dx, y: drag.origY + dy },
      }));
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY);

    if (drag.kind === "move") {
      let dx = world.x - drag.startWorldX;
      let dy = world.y - drag.startWorldY;
      if (uiSettings.snapToGrid) {
        const step = GRID_SIZE_PX[uiSettings.gridSize];
        dx = Math.round(dx / step) * step;
        dy = Math.round(dy / step) * step;
      }
      const moveSet = new Set(drag.ids);
      updateElementsLive(
        drag.snapshot.map((el) => (moveSet.has(el.id) ? translateElement(el, dx, dy) : el))
      );
      return;
    }

    if (drag.kind === "resize") {
      const dx = world.x - drag.startWorldX;
      const dy = world.y - drag.startWorldY;
      const { origBox, dir } = drag;
      let nx = origBox.x;
      let ny = origBox.y;
      let nw = origBox.width;
      let nh = origBox.height;

      if (dir.includes("e")) nw = Math.max(40, origBox.width + dx);
      if (dir.includes("s")) nh = Math.max(36, origBox.height + dy);
      if (dir.includes("w")) {
        const nextW = Math.max(40, origBox.width - dx);
        nx = origBox.x + (origBox.width - nextW);
        nw = nextW;
      }
      if (dir.includes("n")) {
        const nextH = Math.max(36, origBox.height - dy);
        ny = origBox.y + (origBox.height - nextH);
        nh = nextH;
      }

      updateElementsLive(
        drag.snapshot.map((el) =>
          el.id === drag.id && el.type !== "connector" && el.type !== "path"
            ? { ...el, x: nx, y: ny, width: nw, height: nh }
            : el
        )
      );
      return;
    }

    if (drag.kind === "marquee") {
      drag.currWorldX = world.x;
      drag.currWorldY = world.y;
      setMarqueeRect({
        x: Math.min(drag.startWorldX, world.x),
        y: Math.min(drag.startWorldY, world.y),
        width: Math.abs(world.x - drag.startWorldX),
        height: Math.abs(world.y - drag.startWorldY),
      });
      return;
    }

    if (drag.kind === "draw-shape") {
      const x = Math.min(drag.startWorldX, world.x);
      const y = Math.min(drag.startWorldY, world.y);
      const width = Math.max(24, Math.abs(world.x - drag.startWorldX));
      const height = Math.max(24, Math.abs(world.y - drag.startWorldY));
      updateElementsLive(
        dataRef.current.elements.map((el) =>
          el.id === drag.id && (el.type === "shape" || el.type === "frame")
            ? { ...el, x, y, width, height }
            : el
        )
      );
      return;
    }

    if (drag.kind === "draw-connector") {
      const snap = findSnapTarget(world.x, world.y, dataRef.current.elements);
      setSnapPreview(snap ? snap.point : null);
      const tx = snap ? snap.point.x : world.x;
      const ty = snap ? snap.point.y : world.y;
      updateElementsLive(
        dataRef.current.elements.map((el) =>
          el.id === drag.id && el.type === "connector"
            ? { ...el, x2: tx, y2: ty, toId: snap?.elementId }
            : el
        )
      );
      return;
    }

    if (drag.kind === "draw-path") {
      updateElementsLive(
        dataRef.current.elements.map((el) => {
          if (el.id !== drag.id || el.type !== "path") return el;
          const last = el.points[el.points.length - 1];
          if (last && Math.hypot(world.x - last.x, world.y - last.y) < 3) return el;
          return { ...el, points: [...el.points, { x: world.x, y: world.y }] };
        })
      );
      return;
    }

    if (drag.kind === "erase") {
      const hit = dataRef.current.elements.find((el) => {
        if (el.type === "frame") return false;
        const b = getElementBounds(el);
        return (
          world.x >= b.x &&
          world.x <= b.x + b.width &&
          world.y >= b.y &&
          world.y <= b.y + b.height
        );
      });
      if (hit) {
        updateElementsLive(dataRef.current.elements.filter((el) => el.id !== hit.id));
      }
    }
  };

  const handleCanvasPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = { kind: "none" };
    setSnapPreview(null);

    if (drag.kind === "pan") {
      onChangeBoardData(dataRef.current);
      return;
    }

    if (drag.kind === "marquee") {
      const rect: Rect = {
        x: Math.min(drag.startWorldX, drag.currWorldX),
        y: Math.min(drag.startWorldY, drag.currWorldY),
        width: Math.abs(drag.currWorldX - drag.startWorldX),
        height: Math.abs(drag.currWorldY - drag.startWorldY),
      };
      setMarqueeRect(null);
      if (rect.width > 4 || rect.height > 4) {
        const hits = dataRef.current.elements
          .filter((el) => rectsIntersect(rect, getElementBounds(el)))
          .map((el) => el.id);
        setSelectedIds(hits);
      }
      return;
    }

    if (drag.kind === "move" || drag.kind === "resize") {
      setHistory((prev) => [...prev.slice(-39), drag.snapshot]);
      setRedoStack([]);
      onChangeBoardData(dataRef.current);
      return;
    }

    if (drag.kind === "draw-shape") {
      // Ensure minimum sensible size if user just clicked
      const nextElements = dataRef.current.elements.map((el) => {
        if (el.id !== drag.id) return el;
        if ((el.type === "shape" || el.type === "frame") && el.width < 36 && el.height < 36) {
          return {
            ...el,
            width: el.type === "frame" ? 340 : 160,
            height: el.type === "frame" ? 220 : 96,
          };
        }
        return el;
      });
      commitData({ ...dataRef.current, elements: nextElements }, false);
      setSelectedIds([drag.id]);
      setTool("select");
      return;
    }

    if (drag.kind === "draw-connector") {
      onChangeBoardData(dataRef.current);
      setSelectedIds([drag.id]);
      setTool("select");
      return;
    }

    if (drag.kind === "draw-path" || drag.kind === "erase") {
      onChangeBoardData(dataRef.current);
    }
  };

  // Attach a non-passive wheel listener so Ctrl/Cmd+Wheel and trackpad pinch zoom
  // the whiteboard canvas instead of zooming or scrolling the entire browser page.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.09 : 0.91;
        zoomAtClientPoint(e.clientX, e.clientY, factor);
      } else {
        const vp = dataRef.current.viewport;
        const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        updateViewport({
          ...vp,
          x: vp.x - dx,
          y: vp.y - dy,
        });
      }
    };

    el.addEventListener("wheel", onWheelNative, { passive: false });
    return () => el.removeEventListener("wheel", onWheelNative);
  }, [updateViewport, zoomAtClientPoint]);

  const handlePatchSelected = useCallback(
    (updater: (el: WhiteboardElement) => WhiteboardElement) => {
      const idSet = new Set(selectedIds);
      const nextElements = dataRef.current.elements.map((el) =>
        idSet.has(el.id) ? updater(el) : el
      );
      commitData({ ...dataRef.current, elements: nextElements });
    },
    [commitData, selectedIds]
  );

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      return;
    }
    if (file.size > 400_000) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : "";
      if (!src) return;
      const vp = dataRef.current.viewport;
      const cx = (containerSize.width / 2 - vp.x) / vp.zoom;
      const cy = (containerSize.height / 2 - vp.y) / vp.zoom;
      const id = makeId("img");
      const newImg: WhiteboardElement = {
        id,
        type: "image",
        zIndex: nextZIndex(),
        x: cx - 140,
        y: cy - 100,
        width: 280,
        height: 200,
        src,
        alt: file.name.slice(0, 120),
      };
      commitData({
        ...dataRef.current,
        elements: [...dataRef.current.elements, newImg],
      });
      setSelectedIds([id]);
      setTool("select");
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${board.title.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "whiteboard"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const focusFrameAt = useCallback(
    (idx: number) => {
      const frame = orderedFrames[idx];
      if (!frame) return;
      const vp = computeFrameViewport(frame, containerSize.width, containerSize.height);
      updateViewport(vp);
      setPresentFrameIndex(idx);
    },
    [containerSize.height, containerSize.width, orderedFrames, updateViewport]
  );

  const startPresentation = () => {
    if (orderedFrames.length === 0) {
      setPowerUpNotice({
        tone: "info",
        text: "Add at least one Frame to use Presentation Mode.",
      });
      return;
    }
    setSelectedIds([]);
    setEditingId(null);
    setVotingMode(false);
    setTool("select");
    setPresenting(true);
    focusFrameAt(0);
  };

  useEffect(() => {
    if (!presenting) return;
    if (orderedFrames.length === 0) {
      setPresenting(false);
      return;
    }
    if (presentFrameIndex >= orderedFrames.length) {
      setPresentFrameIndex(orderedFrames.length - 1);
    }
  }, [orderedFrames.length, presentFrameIndex, presenting]);

  useEffect(() => {
    if (!presenting) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isTyping) return;

      if (ev.key === "Escape") {
        setPresenting(false);
      } else if (ev.key === "ArrowRight" || ev.key === " ") {
        ev.preventDefault();
        focusFrameAt(Math.min(orderedFrames.length - 1, presentFrameIndex + 1));
      } else if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        focusFrameAt(Math.max(0, presentFrameIndex - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusFrameAt, orderedFrames.length, presentFrameIndex, presenting]);

  const handleEmbedObject = (item: EmbeddableWorkspaceItem) => {
    const cx = (containerSize.width / 2 - data.viewport.x) / data.viewport.zoom;
    const cy = (containerSize.height / 2 - data.viewport.y) / data.viewport.zoom;
    const id = makeId("card");
    const newCard: WhiteboardElement = {
      id,
      type: "card",
      zIndex: nextZIndex(),
      x: cx - 135,
      y: cy - 64,
      width: 270,
      height: 128,
      cardType: item.cardType,
      title: item.title.slice(0, 240),
      subtitle: item.subtitle.slice(0, 400),
      status: item.status?.slice(0, 40),
      statusTone: item.statusTone ?? "neutral",
      linkedObject: { kind: item.kind, id: item.id },
    };
    commitData({ ...data, elements: [...data.elements, newCard] });
    setSelectedIds([id]);
    setTool("select");
  };

  const synthesizableSelected = useMemo(
    () => extractSynthesizableElements(selectedElements),
    [selectedElements]
  );

  const canConvertSelection = useMemo(
    () => selectedElements.some((el) => el.type === "sticky" || el.type === "card"),
    [selectedElements]
  );

  const conversionDefaults = useMemo(() => {
    const first = selectedElements.find(
      (el) => el.type === "sticky" || el.type === "card"
    );
    if (!first) return { title: "", body: "" };
    if (first.type === "card") {
      return {
        title: first.title,
        body: [first.subtitle, ...selectedElements.slice(1).map((e) => ("text" in e ? e.text : "title" in e ? e.title : ""))]
          .filter(Boolean)
          .join("\n\n"),
      };
    }
    const lines = first.text.split("\n");
    const extra = selectedElements
      .slice(1)
      .map((e) => ("text" in e ? e.text : "title" in e ? e.title : ""))
      .filter(Boolean);
    return {
      title: lines[0]?.trim().slice(0, 160) || "Whiteboard Action Item",
      body: [...lines.slice(1), ...extra].join("\n").trim(),
    };
  }, [selectedElements]);

  const handleConverted = (created: {
    kind: "task" | "page";
    id: string;
    title: string;
  }) => {
    if (selectedElements.length === 1 && selectedElements[0]?.type === "card") {
      const targetId = selectedElements[0].id;
      commitData({
        ...data,
        elements: data.elements.map((el) =>
          el.id === targetId && el.type === "card"
            ? {
                ...el,
                linkedObject: { kind: created.kind, id: created.id },
                status: created.kind === "task" ? "todo" : "Page",
                statusTone: "info",
              }
            : el
        ),
      });
    }
    setPowerUpNotice({
      tone: "info",
      text: `Created ${created.kind === "task" ? "Task" : "Page"}: "${created.title}"`,
    });
  };

  const handleRunAi = async (mode: "cluster" | "synthesize") => {
    if (synthesizableSelected.length < 2 || aiBusy) return;
    const targetBoardId = board.id;
    const firstPos = selectedElements.find((el) => "x" in el && "y" in el);
    const anchor =
      firstPos && "x" in firstPos && "y" in firstPos
        ? { x: firstPos.x, y: firstPos.y }
        : { x: 120, y: 120 };

    setAiBusy(mode);
    setPowerUpNotice(null);

    try {
      const res = await fetch(`/api/whiteboards/${targetBoardId}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, elements: synthesizableSelected }),
      });
      const payload = await res.json().catch(() => ({}));
      if (lastBoardIdRef.current !== targetBoardId) return;
      if (!res.ok) {
        throw new Error(payload.error || "AI synthesis failed");
      }

      if (mode === "cluster" && Array.isArray(payload.result?.clusters)) {
        const latestData = dataRef.current;
        const arranged = arrangeClusteredElements(
          latestData.elements,
          payload.result.clusters,
          anchor
        );
        if (arranged.createdFrameIds.length === 0) {
          setPowerUpNotice({
            tone: "info",
            text: "No clusters could be formed from the selected elements.",
          });
          return;
        }
        commitData({ ...latestData, elements: arranged.elements });
        setSelectedIds(arranged.createdFrameIds);
        setPowerUpNotice({
          tone: "info",
          text: `Grouped selected items into ${arranged.createdFrameIds.length} themed frames (Ctrl+Z to undo).`,
        });
      } else if (mode === "synthesize" && payload.result) {
        setSynthesisResult(payload.result as SynthesisDraftResult);
      }
    } catch (err) {
      if (lastBoardIdRef.current === targetBoardId) {
        setPowerUpNotice({
          tone: "error",
          text: err instanceof Error ? err.message : "AI synthesis failed",
        });
      }
    } finally {
      setAiBusy(null);
    }
  };

  const viewportRectForMinimap = useMemo(() => {
    const vp = data.viewport;
    return {
      x: -vp.x / vp.zoom,
      y: -vp.y / vp.zoom,
      width: containerSize.width / vp.zoom,
      height: containerSize.height / vp.zoom,
    };
  }, [containerSize.height, containerSize.width, data.viewport]);

  const singleSelected = selectedElements.length === 1 ? selectedElements[0] : null;
  const zoomPercent = Math.round(data.viewport.zoom * 100);

  const gridConfig = useMemo(() => {
    const basePx = GRID_SIZE_PX[uiSettings.gridSize];
    let step = basePx * data.viewport.zoom;
    while (step < 12) {
      step *= 2;
    }
    const opacityMult = getGridOpacityMultiplier(uiSettings.gridOpacity);
    return { step, opacityMult };
  }, [data.viewport.zoom, uiSettings.gridOpacity, uiSettings.gridSize]);

  return (
    <div
      className="relative flex h-[calc(100vh-3.5rem)] w-full flex-col overflow-hidden"
      style={{ backgroundColor: canvasTheme.bgHex }}
    >
      {/* Top Canvas Header Bar (Miro-inspired, matching Screenshot 2) */}
      <div className="z-20 flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-surface/90 px-4 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBackToGallery}
            className="text-xs font-medium text-fg-muted hover:text-fg-default"
          >
            Whiteboards
          </button>
          <span className="text-xs text-fg-muted">/</span>

          {editingTitle ? (
            <input
              type="text"
              value={titleDraft}
              autoFocus
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                setEditingTitle(false);
                const trimmed = titleDraft.trim();
                if (trimmed && trimmed !== board.title) {
                  onUpdateMeta({ title: trimmed });
                } else {
                  setTitleDraft(board.title);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              className="h-7 rounded-md border border-border-strong bg-elevated px-2 text-xs font-semibold text-fg-default focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              className="truncate text-xs font-semibold text-fg-default hover:underline"
            >
              {board.title}
            </button>
          )}

          <button
            type="button"
            onClick={() => onUpdateMeta({ starred: !board.starred })}
            aria-label={board.starred ? "Unstar board" : "Star board"}
            className="rounded-md p-1 text-fg-muted hover:text-amber-500"
          >
            <Star
              className={`h-3.5 w-3.5 ${
                board.starred ? "fill-amber-400 text-amber-500" : ""
              }`}
            />
          </button>

          {editingCategory ? (
            <input
              type="text"
              value={categoryDraft}
              autoFocus
              placeholder="Add tag..."
              onChange={(e) => setCategoryDraft(e.target.value)}
              onBlur={() => {
                setEditingCategory(false);
                const trimmed = categoryDraft.trim();
                if (trimmed !== board.category) {
                  onUpdateMeta({ category: trimmed });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              className="h-6 w-28 rounded-md border border-border-strong bg-elevated px-2 text-[11px] text-fg-default focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingCategory(true)}
              className="hidden rounded-full border border-border-subtle bg-elevated/70 px-2.5 py-0.5 text-[11px] font-medium text-fg-muted hover:text-fg-default sm:inline-flex"
            >
              {board.category || "Add tag"}
            </button>
          )}

          <span className="hidden text-[11px] text-fg-muted md:inline">
            {saveStatus === "saving"
              ? "Saving..."
              : saveStatus === "unsaved"
              ? "Unsaved"
              : "Saved"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEmbedModalOpen(true)}
            title="Embed live Task, Page, or Calendar item"
            aria-label="Embed workspace object"
            className="hidden h-7 items-center gap-1 rounded-lg border border-border-subtle bg-surface/80 px-2 text-xs font-medium text-fg-muted hover:text-fg-default sm:inline-flex"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>Embed</span>
          </button>

          <button
            type="button"
            onClick={() => setVotingMode((v) => !v)}
            aria-pressed={votingMode}
            aria-label={votingMode ? `Exit voting mode (${5 - usedVotes} votes left)` : "Enter dot-voting mode"}
            title="Toggle Dot-Voting Mode (5 votes per user)"
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium ${
              votingMode
                ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                : "border-border-subtle bg-surface/80 text-fg-muted hover:text-fg-default"
            }`}
          >
            <ThumbsUp className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {votingMode ? `Vote (${5 - usedVotes} left)` : "Vote"}
            </span>
          </button>

          {/* Facilitation Timer */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Facilitation timer"
                title="Facilitation countdown timer"
                className={`hidden h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium sm:inline-flex ${
                  timerRunning
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    : "border-border-subtle bg-surface/80 text-fg-muted hover:text-fg-default"
                }`}
              >
                <Timer className="h-3.5 w-3.5" />
                <span>
                  {timerSecondsLeft > 0
                    ? `${Math.floor(timerSecondsLeft / 60)}:${String(
                        timerSecondsLeft % 60
                      ).padStart(2, "0")}`
                    : "Timer"}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {[1, 3, 5, 10].map((mins) => (
                <DropdownMenuItem
                  key={mins}
                  onClick={() => {
                    setTimerSecondsLeft(mins * 60);
                    setTimerRunning(true);
                  }}
                >
                  Start {mins}m timer
                </DropdownMenuItem>
              ))}
              {timerSecondsLeft > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setTimerRunning((r) => !r)}>
                    {timerRunning ? "Pause timer" : "Resume timer"}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setTimerRunning(false);
                      setTimerSecondsLeft(0);
                    }}
                  >
                    Reset timer
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onClick={startPresentation}
            aria-label="Present frames"
            title="Present Frames"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border-subtle bg-surface/80 px-2.5 text-xs font-medium text-fg-default hover:bg-elevated"
          >
            <Play className="h-3 w-3 fill-current" />
            <span className="hidden sm:inline">Present</span>
          </button>

          <span className="hidden h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-blue-500/80 via-indigo-500/80 to-amber-400/80 text-[10px] font-semibold text-white sm:inline-flex">
            {userInitials}
          </span>

          <button
            type="button"
            onClick={() =>
              commitData({ ...data, gridVisible: !data.gridVisible }, false)
            }
            title="Toggle canvas grid"
            className={`flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle text-xs ${
              data.gridVisible
                ? "bg-elevated text-fg-default"
                : "bg-surface/60 text-fg-muted"
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>

          {/* Quick Canvas UI Settings Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              title="Canvas UI settings"
              aria-label="Canvas UI settings"
              className={`flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle text-xs ${
                settingsOpen
                  ? "bg-elevated text-fg-default"
                  : "bg-surface/80 text-fg-muted hover:text-fg-default"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            {settingsOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setSettingsOpen(false)}
                />
                <div className="absolute right-0 top-9 z-40 w-72 rounded-xl border border-border-subtle bg-surface/95 p-3.5 shadow-xl backdrop-blur-xl">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-semibold text-fg-default">
                      Canvas UI Settings
                    </span>
                    <Link
                      href="/settings/whiteboard"
                      onClick={() => setSettingsOpen(false)}
                      className="text-[11px] font-medium text-brand-primary hover:underline"
                    >
                      All settings
                    </Link>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-fg-muted">
                        Surface
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {(
                          [
                            { id: "auto", label: "Auto" },
                            { id: "paper", label: "Paper" },
                            { id: "warm", label: "Warm" },
                            { id: "slate", label: "Slate" },
                            { id: "obsidian", label: "Dark" },
                          ] as { id: WhiteboardCanvasBackground; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateUiSettings({ canvasBackground: opt.id })}
                            className={`rounded-md border px-1.5 py-1 text-[10px] font-medium ${
                              uiSettings.canvasBackground === opt.id
                                ? "border-brand-primary/50 bg-brand-primary/15 text-fg-default"
                                : "border-border-subtle text-fg-muted hover:text-fg-default"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-fg-muted">
                        Grid pattern
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            { id: "dots", label: "Dots" },
                            { id: "lines", label: "Lines" },
                            { id: "cross", label: "Cross" },
                            { id: "none", label: "None" },
                          ] as { id: WhiteboardGridStyle; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateUiSettings({ gridStyle: opt.id })}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                              uiSettings.gridStyle === opt.id
                                ? "border-brand-primary/50 bg-brand-primary/15 text-fg-default"
                                : "border-border-subtle text-fg-muted hover:text-fg-default"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="mb-1 text-[11px] font-medium text-fg-muted">
                          Spacing
                        </div>
                        <div className="flex gap-1">
                          {(
                            [
                              { id: "compact", label: "S" },
                              { id: "normal", label: "M" },
                              { id: "spacious", label: "L" },
                            ] as { id: WhiteboardGridSize; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateUiSettings({ gridSize: opt.id })}
                              className={`flex-1 rounded-md border py-1 text-[11px] font-medium ${
                                uiSettings.gridSize === opt.id
                                  ? "border-brand-primary/50 bg-brand-primary/15 text-fg-default"
                                  : "border-border-subtle text-fg-muted hover:text-fg-default"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 text-[11px] font-medium text-fg-muted">
                          Contrast
                        </div>
                        <div className="flex gap-1">
                          {(
                            [
                              { id: "subtle", label: "Low" },
                              { id: "medium", label: "Med" },
                              { id: "strong", label: "High" },
                            ] as { id: WhiteboardGridOpacity; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateUiSettings({ gridOpacity: opt.id })}
                              className={`flex-1 rounded-md border py-1 text-[10px] font-medium ${
                                uiSettings.gridOpacity === opt.id
                                  ? "border-brand-primary/50 bg-brand-primary/15 text-fg-default"
                                  : "border-border-subtle text-fg-muted hover:text-fg-default"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-border-subtle pt-2.5">
                      {(
                        [
                          { key: "snapToGrid", label: "Snap to grid" },
                          { key: "showMinimap", label: "Show minimap" },
                          { key: "dockCompact", label: "Compact toolbar dock" },
                        ] as const
                      ).map((toggle) => (
                        <button
                          key={toggle.key}
                          type="button"
                          onClick={() =>
                            updateUiSettings({ [toggle.key]: !uiSettings[toggle.key] })
                          }
                          className="flex w-full items-center justify-between rounded-md px-1.5 py-1 text-left text-xs text-fg-default hover:bg-elevated/70"
                        >
                          <span>{toggle.label}</span>
                          <span
                            className={`h-4 w-7 rounded-full p-0.5 transition-colors ${
                              uiSettings[toggle.key] ? "bg-brand-primary" : "bg-border-strong"
                            }`}
                          >
                            <span
                              className={`block h-3 w-3 rounded-full bg-white transition-transform ${
                                uiSettings[toggle.key] ? "translate-x-3" : "translate-x-0"
                              }`}
                            />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="More board options"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface/80 text-fg-muted hover:text-fg-default"
              >
                <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setEmbedModalOpen(true)} className="sm:hidden">
                <Link2 className="mr-2 h-3.5 w-3.5" />
                <span>Embed object</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setTimerSecondsLeft(5 * 60);
                  setTimerRunning(true);
                }}
                className="sm:hidden"
              >
                <Timer className="mr-2 h-3.5 w-3.5" />
                <span>Start 5m timer</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={fitToScreen}>
                <Maximize2 className="mr-2 h-3.5 w-3.5" />
                <span>Fit to screen</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleExportJson}>
                <Download className="mr-2 h-3.5 w-3.5" />
                <span>Export JSON</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDuplicateBoard}>
                <Copy className="mr-2 h-3.5 w-3.5" />
                <span>Duplicate board</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => commitData({ ...data, elements: [] })}
                className="text-amber-600 dark:text-amber-400"
              >
                <Eraser className="mr-2 h-3.5 w-3.5" />
                <span>Clear canvas</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={onDeleteBoard}
                className="text-status-error focus:text-status-error"
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" />
                <span>Delete board</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onClick={onBackToGallery}
            aria-label="Close board"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface/80 text-fg-muted hover:text-fg-default"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Contextual Floating Properties Bar when 1+ elements are selected */}
      {selectedElements.length > 0 && (
        <div className="absolute left-1/2 top-16 z-30 flex -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-xl border border-border-subtle bg-surface/95 px-2.5 py-1.5 shadow-lg backdrop-blur-xl">
          {singleSelected?.type === "sticky" && (
            <div className="flex items-center gap-1 pr-1.5">
              {(Object.keys(STICKY_PALETTE) as StickyColorId[]).map((cid) => (
                <button
                  key={cid}
                  type="button"
                  onClick={() =>
                    handlePatchSelected((el) =>
                      el.type === "sticky" ? { ...el, color: cid } : el
                    )
                  }
                  aria-label={`Sticky color ${cid}`}
                  className={`h-5 w-5 rounded-full border ${
                    singleSelected.color === cid
                      ? "ring-2 ring-brand-primary ring-offset-1"
                      : "border-black/10"
                  }`}
                  style={{ backgroundColor: STICKY_PALETTE[cid].swatch }}
                />
              ))}
            </div>
          )}

          {(singleSelected?.type === "shape" ||
            singleSelected?.type === "connector" ||
            singleSelected?.type === "path" ||
            singleSelected?.type === "text") && (
            <div className="flex items-center gap-1 pr-1.5">
              {STROKE_COLORS.slice(0, 7).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() =>
                    handlePatchSelected((el) => {
                      if (el.type === "shape" || el.type === "connector" || el.type === "path") {
                        return { ...el, strokeColor: c };
                      }
                      if (el.type === "text") return { ...el, color: c };
                      return el;
                    })
                  }
                  className="h-4 w-4 rounded-full border border-black/15"
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          )}

          {singleSelected?.type === "shape" && (
            <>
              <div className="h-4 w-px bg-border-subtle" />
              <div className="flex items-center gap-1 px-1">
                {FILL_COLORS.slice(0, 6).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() =>
                      handlePatchSelected((el) =>
                        el.type === "shape" ? { ...el, fillColor: c } : el
                      )
                    }
                    title={`Fill ${c}`}
                    className="h-4 w-4 rounded-sm border border-border-strong"
                    style={{
                      backgroundColor: c === "transparent" ? "transparent" : c,
                    }}
                  />
                ))}
              </div>
              <div className="h-4 w-px bg-border-subtle" />
              <button
                type="button"
                onClick={() =>
                  handlePatchSelected((el) =>
                    el.type === "shape"
                      ? {
                          ...el,
                          roughStyle: el.roughStyle === "sketch" ? "clean" : "sketch",
                        }
                      : el
                  )
                }
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                  singleSelected.roughStyle === "sketch"
                    ? "bg-brand-primary/15 text-brand-primary"
                    : "text-fg-muted hover:text-fg-default"
                }`}
              >
                <Sparkles className="h-3 w-3" />
                <span>
                  {singleSelected.roughStyle === "sketch" ? "Sketch" : "Clean"}
                </span>
              </button>
            </>
          )}

          {singleSelected?.type === "connector" && (
            <>
              <div className="h-4 w-px bg-border-subtle" />
              {(["straight", "curved", "elbow"] as CurveStyle[]).map((cs) => (
                <button
                  key={cs}
                  type="button"
                  onClick={() =>
                    handlePatchSelected((el) =>
                      el.type === "connector" ? { ...el, curveStyle: cs } : el
                    )
                  }
                  className={`rounded-md px-2 py-0.5 text-[11px] capitalize ${
                    singleSelected.curveStyle === cs
                      ? "bg-elevated font-semibold text-fg-default"
                      : "text-fg-muted hover:text-fg-default"
                  }`}
                >
                  {cs}
                </button>
              ))}
            </>
          )}

          {singleSelected?.type === "card" && (
            <>
              <div className="h-4 w-px bg-border-subtle" />
              {(["Note", "Task", "Metric", "Spec"] as CardType[]).map((ct) => (
                <button
                  key={ct}
                  type="button"
                  onClick={() =>
                    handlePatchSelected((el) =>
                      el.type === "card" ? { ...el, cardType: ct } : el
                    )
                  }
                  className={`rounded-md px-2 py-0.5 text-[11px] ${
                    singleSelected.cardType === ct
                      ? "bg-elevated font-semibold text-fg-default"
                      : "text-fg-muted hover:text-fg-default"
                  }`}
                >
                  {ct}
                </button>
              ))}
            </>
          )}

          {canConvertSelection && (
            <>
              <div className="h-4 w-px bg-border-subtle" />
              <button
                type="button"
                onClick={() => setConvertMode("task")}
                title="Convert selection to Workspace Task"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-fg-default hover:bg-elevated"
              >
                <CheckSquare className="h-3.5 w-3.5 text-brand-primary" />
                <span>To Task</span>
              </button>
              <button
                type="button"
                onClick={() => setConvertMode("page")}
                title="Convert selection to Knowledge Page"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-fg-default hover:bg-elevated"
              >
                <FileText className="h-3.5 w-3.5 text-brand-primary" />
                <span>To Page</span>
              </button>
            </>
          )}

          {synthesizableSelected.length >= 2 && (
            <>
              <div className="h-4 w-px bg-border-subtle" />
              <button
                type="button"
                disabled={aiBusy !== null}
                onClick={() => void handleRunAi("cluster")}
                title="AI Cluster selected elements into themed frames"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-fg-default hover:bg-elevated disabled:opacity-50"
              >
                {aiBusy === "cluster" ? (
                  <FastSpinner className="h-3.5 w-3.5 text-brand-primary" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 text-brand-primary" />
                )}
                <span>{aiBusy === "cluster" ? "Clustering..." : "AI Cluster"}</span>
              </button>
              <button
                type="button"
                disabled={aiBusy !== null}
                onClick={() => void handleRunAi("synthesize")}
                title="AI Synthesize selected elements into themes & draft tasks"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-fg-default hover:bg-elevated disabled:opacity-50"
              >
                {aiBusy === "synthesize" ? (
                  <FastSpinner className="h-3.5 w-3.5 text-brand-primary" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-brand-primary" />
                )}
                <span>{aiBusy === "synthesize" ? "Synthesizing..." : "AI Synthesize"}</span>
              </button>
            </>
          )}

          <div className="h-4 w-px bg-border-subtle" />
          <button
            type="button"
            onClick={() =>
              handlePatchSelected((el) => ({ ...el, zIndex: el.zIndex + 5 }))
            }
            title="Bring forward"
            className="rounded-md p-1 text-fg-muted hover:bg-elevated hover:text-fg-default"
          >
            <Layers className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={duplicateSelected}
            title="Duplicate (Ctrl+D)"
            className="rounded-md p-1 text-fg-muted hover:bg-elevated hover:text-fg-default"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={deleteSelected}
            title="Delete"
            className="rounded-md p-1 text-fg-muted hover:bg-rose-500/10 hover:text-status-error"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Infinite Canvas */}
      <div
        ref={containerRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        className={`relative flex-1 touch-none overflow-hidden select-none ${
          tool === "hand" || spaceHeld
            ? "cursor-grab active:cursor-grabbing"
            : tool === "select"
            ? "cursor-default"
            : "cursor-crosshair"
        }`}
      >
        {/* Crisp SVG Grid Layer (Dots / Lines / Crosshairs) */}
        {data.gridVisible && uiSettings.gridStyle !== "none" && (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <defs>
              <pattern
                id={gridPatternId}
                width={gridConfig.step}
                height={gridConfig.step}
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(${data.viewport.x % gridConfig.step}, ${data.viewport.y % gridConfig.step})`}
              >
                {uiSettings.gridStyle === "dots" && (
                  <circle
                    cx={gridConfig.step / 2}
                    cy={gridConfig.step / 2}
                    r={1.15}
                    fill={canvasTheme.dotColor}
                    fillOpacity={gridConfig.opacityMult}
                  />
                )}
                {uiSettings.gridStyle === "lines" && (
                  <path
                    d={`M ${gridConfig.step} 0 L 0 0 0 ${gridConfig.step}`}
                    fill="none"
                    stroke={canvasTheme.lineColor}
                    strokeWidth={1}
                    strokeOpacity={gridConfig.opacityMult}
                  />
                )}
                {uiSettings.gridStyle === "cross" && (
                  <path
                    d={`M ${gridConfig.step / 2 - 2.5} ${gridConfig.step / 2} h 5 M ${gridConfig.step / 2} ${gridConfig.step / 2 - 2.5} v 5`}
                    fill="none"
                    stroke={canvasTheme.dotColor}
                    strokeWidth={1}
                    strokeOpacity={gridConfig.opacityMult}
                    strokeLinecap="round"
                  />
                )}
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${gridPatternId})`} />
          </svg>
        )}
        {/* World Transform Layer */}
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate(${data.viewport.x}px, ${data.viewport.y}px) scale(${data.viewport.zoom})`,
          }}
        >
          {/* SVG Layer for Connectors, Freehand Paths, and Shapes */}
          <svg
            className="pointer-events-none absolute left-0 top-0 overflow-visible"
            width={1}
            height={1}
          >
            {sortedElements.map((el) => {
              if (el.type === "connector") {
                const { x1, y1, x2, y2 } = resolveConnectorEndpoints(el, elementMap);
                const { d, angle } = buildConnectorSvgPath(el, x1, y1, x2, y2);
                const selected = selectedIds.includes(el.id);
                const resolvedStroke = resolveContrastingInk(
                  el.strokeColor,
                  canvasTheme.isDark
                );
                const headLen = 10;
                const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
                const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
                const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
                const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);

                return (
                  <g
                    key={el.id}
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  >
                    <path d={d} fill="none" stroke="transparent" strokeWidth={16} />
                    <path
                      d={d}
                      fill="none"
                      stroke={selected ? "#2563eb" : resolvedStroke}
                      strokeWidth={el.strokeWidth}
                      strokeDasharray={el.lineStyle === "dashed" ? "8 6" : undefined}
                      strokeLinecap="round"
                    />
                    {el.arrowEnd === "arrow" && (
                      <path
                        d={`M ${ax1.toFixed(1)} ${ay1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ax2.toFixed(1)} ${ay2.toFixed(1)}`}
                        fill="none"
                        stroke={selected ? "#2563eb" : resolvedStroke}
                        strokeWidth={el.strokeWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </g>
                );
              }

              if (el.type === "path") {
                const d = buildSmoothFreehandPath(el.points);
                const selected = selectedIds.includes(el.id);
                const resolvedStroke = resolveContrastingInk(
                  el.strokeColor,
                  canvasTheme.isDark
                );
                return (
                  <g
                    key={el.id}
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  >
                    <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                    <path
                      d={d}
                      fill="none"
                      stroke={selected ? "#2563eb" : resolvedStroke}
                      strokeWidth={el.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={el.opacity}
                    />
                  </g>
                );
              }

              return null;
            })}

            {snapPreview && (
              <circle
                cx={snapPreview.x}
                cy={snapPreview.y}
                r={7}
                fill="rgba(37,99,235,0.22)"
                stroke="#2563eb"
                strokeWidth={2}
              />
            )}
          </svg>

          {/* HTML / Interactive Element Layer */}
          {sortedElements.map((el) => {
            if (el.type === "connector" || el.type === "path") return null;
            const selected = selectedIds.includes(el.id);
            const isEditing = editingId === el.id;

            if (el.type === "frame") {
              const frameColors = resolveFrameStyle(
                el.backgroundColor,
                el.borderColor,
                canvasTheme
              );
              return (
                <div
                  key={el.id}
                  onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    setEditingId(el.id);
                  }}
                  style={{
                    left: el.x,
                    top: el.y,
                    width: el.width,
                    height: el.height,
                    zIndex: el.zIndex,
                    backgroundColor: frameColors.backgroundColor,
                    borderColor: selected ? "#2563eb" : frameColors.borderColor,
                  }}
                  className={`absolute rounded-xl border ${
                    selected ? "ring-2 ring-blue-500/40" : ""
                  }`}
                >
                  <div className="absolute -top-6 left-0 flex items-center">
                    {isEditing ? (
                      <input
                        type="text"
                        value={el.title}
                        autoFocus
                        onChange={(ev) =>
                          updateElementsLive(
                            data.elements.map((item) =>
                              item.id === el.id && item.type === "frame"
                                ? { ...item, title: ev.target.value }
                                : item
                            )
                          )
                        }
                        onBlur={() => {
                          setEditingId(null);
                          onChangeBoardData(dataRef.current);
                        }}
                        className="rounded bg-surface px-1.5 py-0.5 text-xs font-medium text-fg-default shadow-xs focus:outline-none"
                      />
                    ) : (
                      <span
                        className="text-xs font-medium"
                        style={{ color: canvasTheme.frameTitleColor }}
                      >
                        {el.title}
                      </span>
                    )}
                  </div>
                  {selected && (
                    <ResizeHandles
                      onResize={(ev, dir) => handleResizePointerDown(ev, el, dir)}
                    />
                  )}
                </div>
              );
            }

            if (el.type === "sticky") {
              const pal = STICKY_PALETTE[el.color] ?? STICKY_PALETTE.yellow;
              return (
                <div
                  key={el.id}
                  onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    setEditingId(el.id);
                  }}
                  style={{
                    left: el.x,
                    top: el.y,
                    width: el.width,
                    height: el.height,
                    zIndex: el.zIndex,
                    backgroundColor: pal.bg,
                    color: pal.text,
                    fontSize: el.fontSize,
                  }}
                  className={`absolute flex flex-col rounded-md p-3.5 shadow-[0_6px_18px_-6px_rgba(15,23,42,0.18)] ${
                    selected ? "ring-2 ring-blue-600" : ""
                  }`}
                >
                  {isEditing ? (
                    <textarea
                      value={el.text}
                      autoFocus
                      onChange={(ev) =>
                        updateElementsLive(
                          data.elements.map((item) =>
                            item.id === el.id && item.type === "sticky"
                              ? { ...item, text: ev.target.value }
                              : item
                          )
                        )
                      }
                      onBlur={() => {
                        setEditingId(null);
                        onChangeBoardData(dataRef.current);
                      }}
                      className="h-full w-full resize-none bg-transparent leading-snug focus:outline-none"
                      style={{ color: pal.text, fontSize: el.fontSize }}
                    />
                  ) : (
                    <div className="whitespace-pre-wrap break-words leading-snug">
                      {el.text}
                    </div>
                  )}
                  {(votingMode || (el.votes?.length ?? 0) > 0) && (
                    <span
                      className={`mt-auto inline-flex w-fit items-center gap-1 self-end rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        el.votes?.includes(voterId)
                          ? "bg-brand-primary text-white"
                          : "bg-black/10 text-current"
                      }`}
                    >
                      <ThumbsUp className="h-2.5 w-2.5" />
                      {el.votes?.length ?? 0}
                    </span>
                  )}
                  {selected && (
                    <ResizeHandles
                      onResize={(ev, dir) => handleResizePointerDown(ev, el, dir)}
                    />
                  )}
                </div>
              );
            }

            if (el.type === "text") {
              const resolvedTextColor = resolveContrastingInk(
                el.color,
                canvasTheme.isDark
              );
              return (
                <div
                  key={el.id}
                  onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    setEditingId(el.id);
                  }}
                  style={{
                    left: el.x,
                    top: el.y,
                    width: el.width,
                    minHeight: el.height,
                    zIndex: el.zIndex,
                    color: resolvedTextColor,
                    fontSize: el.fontSize,
                    textAlign: el.align,
                  }}
                  className={`absolute rounded px-1 py-0.5 ${
                    el.fontWeight === "bold"
                      ? "font-bold"
                      : el.fontWeight === "semibold"
                      ? "font-semibold"
                      : "font-normal"
                  } ${selected ? "ring-2 ring-blue-600/60" : ""}`}
                >
                  {isEditing ? (
                    <textarea
                      value={el.text}
                      autoFocus
                      onChange={(ev) =>
                        updateElementsLive(
                          data.elements.map((item) =>
                            item.id === el.id && item.type === "text"
                              ? { ...item, text: ev.target.value }
                              : item
                          )
                        )
                      }
                      onBlur={() => {
                        setEditingId(null);
                        onChangeBoardData(dataRef.current);
                      }}
                      className="w-full resize-none bg-transparent focus:outline-none"
                    />
                  ) : (
                    <div className="whitespace-pre-wrap break-words">{el.text}</div>
                  )}
                  {selected && (
                    <ResizeHandles
                      onResize={(ev, dir) => handleResizePointerDown(ev, el, dir)}
                    />
                  )}
                </div>
              );
            }

            if (el.type === "shape") {
              const resolvedStroke = resolveContrastingInk(
                el.strokeColor,
                canvasTheme.isDark
              );
              const resolvedText = resolveShapeTextColor(
                el.fillColor,
                canvasTheme.isDark
              );
              const sketchPath =
                el.roughStyle === "sketch"
                  ? buildSketchShapePath(
                      el.shapeKind,
                      2,
                      2,
                      Math.max(10, el.width - 4),
                      Math.max(10, el.height - 4),
                      el.id
                    )
                  : "";
              return (
                <div
                  key={el.id}
                  onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    setEditingId(el.id);
                  }}
                  style={{
                    left: el.x,
                    top: el.y,
                    width: el.width,
                    height: el.height,
                    zIndex: el.zIndex,
                  }}
                  className={`absolute flex items-center justify-center ${
                    selected ? "ring-2 ring-blue-600 ring-offset-2" : ""
                  }`}
                >
                  <svg
                    width={el.width}
                    height={el.height}
                    className="pointer-events-none absolute inset-0 overflow-visible"
                  >
                    {el.roughStyle === "sketch" ? (
                      <path
                        d={sketchPath}
                        fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                        stroke={resolvedStroke}
                        strokeWidth={el.strokeWidth}
                        strokeDasharray={el.lineStyle === "dashed" ? "8 6" : undefined}
                      />
                    ) : el.shapeKind === "ellipse" ? (
                      <ellipse
                        cx={el.width / 2}
                        cy={el.height / 2}
                        rx={Math.max(4, el.width / 2 - 2)}
                        ry={Math.max(4, el.height / 2 - 2)}
                        fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                        stroke={resolvedStroke}
                        strokeWidth={el.strokeWidth}
                        strokeDasharray={el.lineStyle === "dashed" ? "8 6" : undefined}
                      />
                    ) : el.shapeKind === "diamond" ? (
                      <polygon
                        points={`${el.width / 2},2 ${el.width - 2},${el.height / 2} ${el.width / 2},${el.height - 2} 2,${el.height / 2}`}
                        fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                        stroke={resolvedStroke}
                        strokeWidth={el.strokeWidth}
                        strokeDasharray={el.lineStyle === "dashed" ? "8 6" : undefined}
                      />
                    ) : (
                      <rect
                        x={2}
                        y={2}
                        width={Math.max(8, el.width - 4)}
                        height={Math.max(8, el.height - 4)}
                        rx={el.shapeKind === "rounded" ? 12 : 2}
                        fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                        stroke={resolvedStroke}
                        strokeWidth={el.strokeWidth}
                        strokeDasharray={el.lineStyle === "dashed" ? "8 6" : undefined}
                      />
                    )}
                  </svg>

                  {isEditing ? (
                    <input
                      type="text"
                      value={el.text}
                      autoFocus
                      onChange={(ev) =>
                        updateElementsLive(
                          data.elements.map((item) =>
                            item.id === el.id && item.type === "shape"
                              ? { ...item, text: ev.target.value }
                              : item
                          )
                        )
                      }
                      onBlur={() => {
                        setEditingId(null);
                        onChangeBoardData(dataRef.current);
                      }}
                      className="relative z-10 w-4/5 bg-transparent text-center text-xs font-medium focus:outline-none"
                      style={{ color: resolvedText }}
                    />
                  ) : (
                    el.text && (
                      <span
                        className="relative z-10 px-2 text-center font-medium"
                        style={{ fontSize: el.fontSize, color: resolvedText }}
                      >
                        {el.text}
                      </span>
                    )
                  )}

                  {selected && (
                    <ResizeHandles
                      onResize={(ev, dir) => handleResizePointerDown(ev, el, dir)}
                    />
                  )}
                </div>
              );
            }

            if (el.type === "card") {
              const tone = CARD_TONE_CLASSES[el.statusTone ?? "neutral"];
              return (
                <div
                  key={el.id}
                  onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    setEditingId(el.id);
                  }}
                  style={{
                    left: el.x,
                    top: el.y,
                    width: el.width,
                    height: el.height,
                    zIndex: el.zIndex,
                  }}
                  className={`absolute flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 shadow-sm dark:border-zinc-700/80 dark:bg-zinc-900 ${
                    selected ? "ring-2 ring-blue-600" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      {el.cardType}
                    </span>
                    {el.status && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${tone}`}
                      >
                        {el.status}
                      </span>
                    )}
                  </div>
                  {isEditing ? (
                    <input
                      type="text"
                      value={el.title}
                      autoFocus
                      onChange={(ev) =>
                        updateElementsLive(
                          data.elements.map((item) =>
                            item.id === el.id && item.type === "card"
                              ? { ...item, title: ev.target.value }
                              : item
                          )
                        )
                      }
                      onBlur={() => {
                        setEditingId(null);
                        onChangeBoardData(dataRef.current);
                      }}
                      className="rounded border border-slate-300 px-1 text-xs font-semibold text-slate-900 focus:outline-none dark:bg-zinc-800 dark:text-zinc-100"
                    />
                  ) : (
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      {el.title}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] text-slate-500 dark:text-zinc-400">
                      {el.subtitle}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {(votingMode || (el.votes?.length ?? 0) > 0) && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            el.votes?.includes(voterId)
                              ? "bg-brand-primary text-white"
                              : "border border-border-subtle bg-elevated text-fg-muted"
                          }`}
                        >
                          <ThumbsUp className="h-2.5 w-2.5" />
                          {el.votes?.length ?? 0}
                        </span>
                      )}
                      {el.linkedObject && (
                        <Link
                          href={
                            el.linkedObject.kind === "task"
                              ? "/tasks"
                              : el.linkedObject.kind === "page"
                              ? "/pages"
                              : "/calendar"
                          }
                          onPointerDown={(ev) => ev.stopPropagation()}
                          title="Open linked workspace item"
                          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-brand-primary hover:bg-brand-primary/10"
                        >
                          <span>Open</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                  {selected && (
                    <ResizeHandles
                      onResize={(ev, dir) => handleResizePointerDown(ev, el, dir)}
                    />
                  )}
                </div>
              );
            }

            if (el.type === "image") {
              return (
                <div
                  key={el.id}
                  onPointerDown={(ev) => handleElementPointerDown(ev, el)}
                  style={{
                    left: el.x,
                    top: el.y,
                    width: el.width,
                    height: el.height,
                    zIndex: el.zIndex,
                  }}
                  className={`absolute overflow-hidden rounded-lg border border-border-subtle bg-white shadow-sm ${
                    selected ? "ring-2 ring-blue-600" : ""
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={el.src}
                    alt={el.alt}
                    draggable={false}
                    className="h-full w-full object-contain"
                  />
                  {selected && (
                    <ResizeHandles
                      onResize={(ev, dir) => handleResizePointerDown(ev, el, dir)}
                    />
                  )}
                </div>
              );
            }

            return null;
          })}

          {/* Marquee Selection Box */}
          {marqueeRect && (
            <div
              className="pointer-events-none absolute border border-blue-500 bg-blue-500/10"
              style={{
                left: marqueeRect.x,
                top: marqueeRect.y,
                width: marqueeRect.width,
                height: marqueeRect.height,
              }}
            />
          )}
        </div>

        {/* Bottom Floating Dock (Miro + Excalidraw Hybrid, matching Screenshot 2) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className={`absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center rounded-2xl border border-border-subtle bg-surface/95 shadow-xl backdrop-blur-xl ${
            uiSettings.dockCompact ? "gap-0.5 p-1" : "gap-1 p-1.5"
          }`}
        >
          <DockButton
            active={tool === "select"}
            label="Select (V)"
            onClick={() => setTool("select")}
          >
            <MousePointer2 className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={tool === "hand"}
            label="Hand / Pan (H)"
            onClick={() => setTool("hand")}
          >
            <Hand className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={tool === "sticky"}
            label="Sticky Note (S)"
            onClick={() => setTool("sticky")}
          >
            <StickyNote className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={tool === "text"}
            label="Text (T)"
            onClick={() => setTool("text")}
          >
            <Type className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>

          {/* Shapes Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="Shapes (R / O / D)"
                className={`flex h-8 items-center gap-0.5 rounded-xl px-2 text-xs ${
                  tool === "rect" ||
                  tool === "rounded" ||
                  tool === "ellipse" ||
                  tool === "diamond"
                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                    : "text-fg-muted hover:bg-elevated hover:text-fg-default"
                }`}
              >
                {activeShapeKind === "ellipse" ? (
                  <Circle className="h-4 w-4" strokeWidth={1.75} />
                ) : activeShapeKind === "diamond" ? (
                  <Diamond className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Square className="h-4 w-4" strokeWidth={1.75} />
                )}
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" side="top" className="w-40">
              <DropdownMenuItem
                onClick={() => {
                  setActiveShapeKind("rectangle");
                  setTool("rect");
                }}
              >
                <Square className="mr-2 h-3.5 w-3.5" />
                <span>Rectangle (R)</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setActiveShapeKind("rounded");
                  setTool("rounded");
                }}
              >
                <Square className="mr-2 h-3.5 w-3.5 rounded" />
                <span>Rounded Box</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setActiveShapeKind("ellipse");
                  setTool("ellipse");
                }}
              >
                <Circle className="mr-2 h-3.5 w-3.5" />
                <span>Ellipse (O)</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setActiveShapeKind("diamond");
                  setTool("diamond");
                }}
              >
                <Diamond className="mr-2 h-3.5 w-3.5" />
                <span>Diamond (D)</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DockButton
            active={tool === "connector"}
            label="Connector / Arrow (A)"
            onClick={() => setTool("connector")}
          >
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={tool === "pen"}
            label="Freehand Pen (P)"
            onClick={() => setTool("pen")}
          >
            <PenLine className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={tool === "eraser"}
            label="Eraser (E)"
            onClick={() => setTool("eraser")}
          >
            <Eraser className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={tool === "frame"}
            label="Frame (F)"
            onClick={() => setTool("frame")}
          >
            <FrameIcon className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={tool === "card"}
            label="Workspace Card (C)"
            onClick={() => setTool("card")}
          >
            <CreditCard className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={false}
            label="Insert Image"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImageIcon className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={handleImageUpload}
          />

          <div className="mx-1 h-5 w-px bg-border-subtle" />

          <DockButton
            active={false}
            disabled={history.length === 0}
            label="Undo (Ctrl+Z)"
            onClick={handleUndo}
          >
            <Undo2 className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>
          <DockButton
            active={false}
            disabled={redoStack.length === 0}
            label="Redo (Ctrl+Y)"
            onClick={handleRedo}
          >
            <Redo2 className="h-4 w-4" strokeWidth={1.75} />
          </DockButton>

          <div className="mx-1 h-5 w-px bg-border-subtle" />

          {/* Zoom Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-fg-default hover:bg-elevated"
              >
                <span>{zoomPercent}%</span>
                <ChevronDown className="h-3 w-3 text-fg-muted" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="w-40">
              <DropdownMenuItem
                onClick={() =>
                  updateViewport({
                    ...data.viewport,
                    zoom: Math.min(3, data.viewport.zoom * 1.2),
                  })
                }
              >
                <ZoomIn className="mr-2 h-3.5 w-3.5" />
                <span>Zoom in</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  updateViewport({
                    ...data.viewport,
                    zoom: Math.max(0.25, data.viewport.zoom * 0.8),
                  })
                }
              >
                <ZoomOut className="mr-2 h-3.5 w-3.5" />
                <span>Zoom out</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={fitToScreen}>
                <Maximize2 className="mr-2 h-3.5 w-3.5" />
                <span>Fit to screen</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  updateViewport({ ...data.viewport, zoom: 1 })
                }
              >
                <Check className="mr-2 h-3.5 w-3.5" />
                <span>Reset to 100%</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Bottom-Right Live Minimap */}
        {uiSettings.showMinimap && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={fitToScreen}
            title="Click to fit board to screen"
            className="absolute bottom-4 right-4 z-20 hidden h-28 w-44 cursor-pointer overflow-hidden rounded-xl border border-border-subtle bg-surface/95 shadow-lg backdrop-blur-md md:block"
          >
            <WhiteboardThumbnail
              elements={data.elements}
              showDots={false}
              viewportRect={viewportRectForMinimap}
              className="h-full w-full"
            />
          </div>
        )}

        {/* Presentation Mode Floating Controls */}
        {presenting && orderedFrames.length > 0 && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-border-subtle bg-surface/95 px-3 py-2 shadow-2xl backdrop-blur-xl"
          >
            <button
              type="button"
              disabled={presentFrameIndex <= 0}
              onClick={() => focusFrameAt(Math.max(0, presentFrameIndex - 1))}
              aria-label="Previous frame"
              className="rounded-lg p-1.5 text-fg-default hover:bg-elevated disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span
              aria-live="polite"
              className="max-w-56 min-w-36 truncate text-center text-xs font-medium text-fg-default"
            >
              Frame {presentFrameIndex + 1} / {orderedFrames.length}:{" "}
              {orderedFrames[presentFrameIndex]?.title || "Untitled"}
            </span>
            <button
              type="button"
              disabled={presentFrameIndex >= orderedFrames.length - 1}
              onClick={() =>
                focusFrameAt(Math.min(orderedFrames.length - 1, presentFrameIndex + 1))
              }
              aria-label="Next frame"
              className="rounded-lg p-1.5 text-fg-default hover:bg-elevated disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="h-4 w-px bg-border-subtle" />
            <button
              type="button"
              onClick={() => setPresenting(false)}
              className="rounded-lg px-2 py-1 text-xs font-medium text-fg-muted hover:bg-elevated hover:text-fg-default"
            >
              Exit (Esc)
            </button>
          </div>
        )}

        {/* Stage 2 Power-Up Notice */}
        {powerUpNotice && (
          <div
            role={powerUpNotice.tone === "error" ? "alert" : "status"}
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute bottom-20 right-4 z-40 flex max-w-sm items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur-md ${
              powerUpNotice.tone === "error"
                ? "border-status-error/40 bg-status-error/15 text-status-error"
                : "border-border-subtle bg-surface/95 text-fg-default"
            }`}
          >
            <span>{powerUpNotice.text}</span>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setPowerUpNotice(null)}
              className="rounded p-0.5 hover:bg-elevated"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <EmbedWorkspaceObjectModal
        open={embedModalOpen}
        boardVisibility={board.visibility === "owner_only" ? "owner_only" : "workspace"}
        onClose={() => setEmbedModalOpen(false)}
        onEmbed={handleEmbedObject}
      />

      <ConvertSelectionModal
        mode={convertMode}
        initialTitle={conversionDefaults.title}
        initialBody={conversionDefaults.body}
        boardId={board.id}
        onClose={() => setConvertMode(null)}
        onConverted={handleConverted}
      />

      <AiSynthesisDrawer
        result={synthesisResult}
        boardId={board.id}
        boardTitle={board.title}
        onClose={() => setSynthesisResult(null)}
        onTasksCreated={(count) =>
          setPowerUpNotice({
            tone: "info",
            text: `Created ${count} task${count === 1 ? "" : "s"} in Workspace Tasks.`,
          })
        }
      />
    </div>
  );
}

function DockButton({
  active,
  disabled,
  label,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
        active
          ? "bg-zinc-900 text-white shadow-xs dark:bg-white dark:text-zinc-900"
          : disabled
          ? "cursor-not-allowed text-fg-muted/40"
          : "text-fg-muted hover:bg-elevated hover:text-fg-default"
      }`}
    >
      {children}
    </button>
  );
}

function ResizeHandles({
  onResize,
}: {
  onResize: (e: React.PointerEvent, dir: HandleDir) => void;
}) {
  const handles: { dir: HandleDir; cls: string }[] = [
    { dir: "nw", cls: "-left-1.5 -top-1.5 cursor-nwse-resize" },
    { dir: "ne", cls: "-right-1.5 -top-1.5 cursor-nesw-resize" },
    { dir: "se", cls: "-right-1.5 -bottom-1.5 cursor-nwse-resize" },
    { dir: "sw", cls: "-left-1.5 -bottom-1.5 cursor-nesw-resize" },
  ];
  return (
    <>
      {handles.map((h) => (
        <div
          key={h.dir}
          onPointerDown={(e) => onResize(e, h.dir)}
          className={`absolute h-3 w-3 rounded-sm border border-blue-600 bg-white shadow-xs ${h.cls}`}
        />
      ))}
    </>
  );
}
