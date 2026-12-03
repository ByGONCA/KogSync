"use client";

import React, { useId, useMemo } from "react";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  buildConnectorSvgPath,
  buildSketchShapePath,
  buildSmoothFreehandPath,
  getBoardBounds,
  resolveConnectorEndpoints,
} from "@/lib/whiteboards/geometry";
import {
  resolveCanvasTheme,
  resolveContrastingInk,
  resolveFrameStyle,
} from "@/lib/whiteboards/settings";
import { STICKY_PALETTE, type WhiteboardElement } from "@/lib/whiteboards/types";

interface WhiteboardThumbnailProps {
  elements: WhiteboardElement[];
  className?: string;
  showDots?: boolean;
  /** Optional viewport indicator for Minimap mode */
  viewportRect?: { x: number; y: number; width: number; height: number } | null;
}

export const WhiteboardThumbnail = React.memo(function WhiteboardThumbnail({
  elements,
  className = "",
  showDots = true,
  viewportRect = null,
}: WhiteboardThumbnailProps) {
  const { theme } = useTheme();
  const patternId = useId();
  const canvasTheme = useMemo(
    () => resolveCanvasTheme("auto", theme === "dark" ? "dark" : "light"),
    [theme]
  );

  const { viewBox, sorted, elementMap } = useMemo(() => {
    const bounds = getBoardBounds(elements);
    const padX = Math.max(60, bounds.width * 0.12);
    const padY = Math.max(50, bounds.height * 0.12);
    const vx = bounds.x - padX;
    const vy = bounds.y - padY;
    const vw = Math.max(320, bounds.width + padX * 2);
    const vh = Math.max(200, bounds.height + padY * 2);

    const map = new Map<string, WhiteboardElement>();
    for (const el of elements) map.set(el.id, el);

    const ordered = [...elements].sort((a, b) => a.zIndex - b.zIndex);
    return {
      viewBox: `${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`,
      sorted: ordered,
      elementMap: map,
    };
  }, [elements]);

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{ backgroundColor: canvasTheme.bgHex }}
    >
      {showDots && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <pattern id={patternId} width={14} height={14} patternUnits="userSpaceOnUse">
              <circle cx={7} cy={7} r={0.85} fill={canvasTheme.dotColor} />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${patternId})`} />
        </svg>
      )}
      <svg
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="relative z-10 h-full w-full select-none"
        aria-hidden="true"
      >
        {sorted.map((el) => {
          if (el.type === "frame") {
            const frameColors = resolveFrameStyle(
              el.backgroundColor,
              el.borderColor,
              canvasTheme
            );
            return (
              <g key={el.id}>
                <rect
                  x={el.x}
                  y={el.y}
                  width={el.width}
                  height={el.height}
                  rx={10}
                  fill={frameColors.backgroundColor}
                  stroke={frameColors.borderColor}
                  strokeWidth={2}
                />
                <text
                  x={el.x + 10}
                  y={el.y - 6}
                  fontSize={12}
                  fill={canvasTheme.frameTitleColor}
                  fontWeight={500}
                >
                  {el.title.slice(0, 28)}
                </text>
              </g>
            );
          }

          if (el.type === "sticky") {
            const pal = STICKY_PALETTE[el.color] ?? STICKY_PALETTE.yellow;
            return (
              <g key={el.id}>
                <rect
                  x={el.x}
                  y={el.y}
                  width={el.width}
                  height={el.height}
                  rx={6}
                  fill={pal.bg}
                  stroke={pal.border}
                  strokeWidth={1.5}
                />
                {el.text && (
                  <text
                    x={el.x + 12}
                    y={el.y + 26}
                    fontSize={Math.max(11, el.fontSize)}
                    fill={pal.text}
                    fontWeight={500}
                  >
                    {el.text.split("\n")[0].slice(0, 22)}
                  </text>
                )}
              </g>
            );
          }

          if (el.type === "shape") {
            const stroke = resolveContrastingInk(el.strokeColor, canvasTheme.isDark);
            if (el.roughStyle === "sketch") {
              const d = buildSketchShapePath(
                el.shapeKind,
                el.x,
                el.y,
                el.width,
                el.height,
                el.id
              );
              return (
                <path
                  key={el.id}
                  d={d}
                  fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                  stroke={stroke}
                  strokeWidth={el.strokeWidth}
                  strokeDasharray={el.lineStyle === "dashed" ? "8 6" : undefined}
                />
              );
            }
            if (el.shapeKind === "ellipse") {
              return (
                <ellipse
                  key={el.id}
                  cx={el.x + el.width / 2}
                  cy={el.y + el.height / 2}
                  rx={el.width / 2}
                  ry={el.height / 2}
                  fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                  stroke={stroke}
                  strokeWidth={el.strokeWidth}
                />
              );
            }
            if (el.shapeKind === "diamond") {
              const pts = `${el.x + el.width / 2},${el.y} ${el.x + el.width},${el.y + el.height / 2} ${el.x + el.width / 2},${el.y + el.height} ${el.x},${el.y + el.height / 2}`;
              return (
                <polygon
                  key={el.id}
                  points={pts}
                  fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                  stroke={stroke}
                  strokeWidth={el.strokeWidth}
                />
              );
            }
            return (
              <rect
                key={el.id}
                x={el.x}
                y={el.y}
                width={el.width}
                height={el.height}
                rx={el.shapeKind === "rounded" ? 12 : 2}
                fill={el.fillColor === "transparent" ? "none" : el.fillColor}
                stroke={stroke}
                strokeWidth={el.strokeWidth}
              />
            );
          }

          if (el.type === "connector") {
            const { x1, y1, x2, y2 } = resolveConnectorEndpoints(el, elementMap);
            const { d } = buildConnectorSvgPath(el, x1, y1, x2, y2);
            return (
              <path
                key={el.id}
                d={d}
                fill="none"
                stroke={resolveContrastingInk(el.strokeColor, canvasTheme.isDark)}
                strokeWidth={Math.max(2, el.strokeWidth)}
                strokeDasharray={el.lineStyle === "dashed" ? "8 6" : undefined}
              />
            );
          }

          if (el.type === "path") {
            const d = buildSmoothFreehandPath(el.points);
            return (
              <path
                key={el.id}
                d={d}
                fill="none"
                stroke={resolveContrastingInk(el.strokeColor, canvasTheme.isDark)}
                strokeWidth={Math.max(2, el.strokeWidth)}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={el.opacity}
              />
            );
          }

          if (el.type === "card") {
            return (
              <g key={el.id}>
                <rect
                  x={el.x}
                  y={el.y}
                  width={el.width}
                  height={el.height}
                  rx={8}
                  fill="#ffffff"
                  stroke="rgba(148,163,184,0.45)"
                  strokeWidth={1.5}
                />
                <rect
                  x={el.x + 12}
                  y={el.y + 14}
                  width={48}
                  height={10}
                  rx={4}
                  fill="rgba(99,102,241,0.2)"
                />
                <rect
                  x={el.x + 12}
                  y={el.y + 34}
                  width={Math.max(40, el.width - 28)}
                  height={12}
                  rx={4}
                  fill="rgba(15,23,42,0.22)"
                />
              </g>
            );
          }

          if (el.type === "text") {
            return (
              <text
                key={el.id}
                x={el.x}
                y={el.y + el.fontSize}
                fontSize={el.fontSize}
                fontWeight={600}
                fill={resolveContrastingInk(el.color, canvasTheme.isDark)}
              >
                {el.text.split("\n")[0].slice(0, 32)}
              </text>
            );
          }

          if (el.type === "image") {
            return (
              <rect
                key={el.id}
                x={el.x}
                y={el.y}
                width={el.width}
                height={el.height}
                rx={6}
                fill="rgba(148,163,184,0.2)"
                stroke="rgba(148,163,184,0.5)"
                strokeWidth={1.5}
              />
            );
          }

          return null;
        })}

        {viewportRect && (
          <rect
            x={viewportRect.x}
            y={viewportRect.y}
            width={viewportRect.width}
            height={viewportRect.height}
            fill="rgba(37, 99, 235, 0.08)"
            stroke="#2563eb"
            strokeWidth={6}
            rx={6}
          />
        )}
      </svg>
    </div>
  );
});
