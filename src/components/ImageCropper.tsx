"use client";

import { useRef, useState } from "react";
import {
  ChevronLeft,
  LoaderCircle,
  RotateCw,
  SquareDashedMousePointer,
  X,
} from "lucide-react";
import type { DetectedQuestionRegion, NormalizedBox } from "@/types/study";

type DragState =
  | { kind: "draw"; startX: number; startY: number; curX: number; curY: number }
  | {
      kind: "move";
      id: string;
      startX: number;
      startY: number;
      orig: NormalizedBox;
    }
  | {
      kind: "resize";
      id: string;
      startX: number;
      startY: number;
      orig: NormalizedBox;
    };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function ImageCropper({
  imageDataUrl,
  regions,
  activeRegionId,
  interactionMode,
  detecting,
  solvingId,
  solvedIds,
  savedIds,
  rotationDeg = 0,
  onModeChange,
  onSelectRegion,
  onAddManualRegion,
  onUpdateRegionBox,
  onFinishEditRegion,
  onDeleteRegion,
  onRotate,
  onBack,
  onUseOriginal,
}: {
  imageDataUrl: string;
  regions: DetectedQuestionRegion[];
  activeRegionId: string;
  interactionMode: "pick" | "draw";
  detecting: boolean;
  solvingId: string;
  solvedIds: Record<string, boolean>;
  savedIds: Record<string, boolean>;
  rotationDeg?: number;
  onModeChange: (mode: "pick" | "draw") => void;
  onSelectRegion: (region: DetectedQuestionRegion) => void;
  onAddManualRegion: (bbox: NormalizedBox) => void;
  onUpdateRegionBox: (id: string, bbox: NormalizedBox) => void;
  onFinishEditRegion?: (id: string, bbox: NormalizedBox) => void;
  onDeleteRegion: (id: string) => void;
  onRotate: () => void;
  onBack: () => void;
  onUseOriginal: () => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  function toNormalizedPoint(clientX: number, clientY: number): { x: number; y: number } {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: clamp((clientX - rect.left) / rect.width, 0, 1),
      y: clamp((clientY - rect.top) / rect.height, 0, 1),
    };
  }

  function handleStagePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (interactionMode !== "draw") return;
    if ((e.target as HTMLElement).closest("[data-region-control='true']")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toNormalizedPoint(e.clientX, e.clientY);
    setDrag({ kind: "draw", startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
  }

  function handleStagePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag) return;
    const pt = toNormalizedPoint(e.clientX, e.clientY);

    if (drag.kind === "draw") {
      setDrag({ ...drag, curX: pt.x, curY: pt.y });
      return;
    }

    const dx = pt.x - drag.startX;
    const dy = pt.y - drag.startY;

    if (drag.kind === "move") {
      const nextX = clamp(drag.orig.x + dx, 0, 1 - drag.orig.width);
      const nextY = clamp(drag.orig.y + dy, 0, 1 - drag.orig.height);
      onUpdateRegionBox(drag.id, { ...drag.orig, x: nextX, y: nextY });
      return;
    }

    if (drag.kind === "resize") {
      const nextW = clamp(drag.orig.width + dx, 0.06, 1 - drag.orig.x);
      const nextH = clamp(drag.orig.height + dy, 0.05, 1 - drag.orig.y);
      onUpdateRegionBox(drag.id, { ...drag.orig, width: nextW, height: nextH });
    }
  }

  function handleStagePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (drag.kind === "draw") {
      const x = Math.min(drag.startX, drag.curX);
      const y = Math.min(drag.startY, drag.curY);
      const width = Math.abs(drag.curX - drag.startX);
      const height = Math.abs(drag.curY - drag.startY);
      if (width >= 0.05 && height >= 0.04) {
        onAddManualRegion({ x, y, width, height });
      }
    } else if (drag.kind === "move" || drag.kind === "resize") {
      const pt = toNormalizedPoint(e.clientX, e.clientY);
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (Math.abs(dx) > 0.004 || Math.abs(dy) > 0.004) {
        const finalBox: NormalizedBox =
          drag.kind === "move"
            ? {
                ...drag.orig,
                x: clamp(drag.orig.x + dx, 0, 1 - drag.orig.width),
                y: clamp(drag.orig.y + dy, 0, 1 - drag.orig.height),
              }
            : {
                ...drag.orig,
                width: clamp(drag.orig.width + dx, 0.06, 1 - drag.orig.x),
                height: clamp(drag.orig.height + dy, 0.05, 1 - drag.orig.y),
              };
        onFinishEditRegion?.(drag.id, finalBox);
      }
    }
    setDrag(null);
  }

  const draftBox =
    drag?.kind === "draw"
      ? {
          x: Math.min(drag.startX, drag.curX),
          y: Math.min(drag.startY, drag.curY),
          width: Math.abs(drag.curX - drag.startX),
          height: Math.abs(drag.curY - drag.startY),
        }
      : null;

  return (
    <div className="zyb-canvas-wrap">
      <div className="zyb-float-bar">
        <button
          type="button"
          className="zyb-float-back"
          title="重新选择或拍摄作业"
          aria-label="返回重拍"
          onClick={onBack}
        >
          <ChevronLeft size={20} />
        </button>

        <div className="zyb-float-actions">
          <button
            type="button"
            className={`zyb-float-pill ${interactionMode === "draw" ? "active" : ""}`}
            onClick={() => onModeChange(interactionMode === "draw" ? "pick" : "draw")}
          >
            <SquareDashedMousePointer size={13} />
            <span>{interactionMode === "draw" ? "完成框题" : "手动框题"}</span>
          </button>

          <button type="button" className="zyb-float-pill" onClick={onRotate} title="顺时针旋转 90°">
            <RotateCw size={13} />
            <span>{rotationDeg ? `旋转 ${rotationDeg}°` : "旋转"}</span>
          </button>

          <button type="button" className="zyb-float-pill" onClick={onUseOriginal}>
            <span>使用原图</span>
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`zyb-stage ${interactionMode === "draw" ? "is-drawing" : ""}`}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
      >
        <img src={imageDataUrl} alt="作业或试卷预览" className="zyb-img" draggable={false} />

        {detecting && (
          <div className="zyb-detect-overlay">
            <LoaderCircle size={22} className="spin" />
            <span>正在智能切题定位…</span>
          </div>
        )}

        {regions.map((r, idx) => {
          const isActive = r.id === activeRegionId;
          const isSolving = solvingId === r.id;
          const isSaved = !!savedIds[r.id];
          const isSolved = !!solvedIds[r.id];
          const isWrongLike =
            r.hasRedMark || r.statusGuess === "wrong" || r.statusGuess === "corrected";

          let pillText = "";
          let pillTone: "coral" | "ok" | "slate" = "coral";
          if (isSolving) {
            pillText = "讲解中";
            pillTone = "coral";
          } else if (isSaved) {
            pillText = "已收录";
            pillTone = "ok";
          }

          return (
            <div
              key={r.id}
              className={`zyb-box ${isActive ? "active" : "inactive"} ${
                isWrongLike ? "is-wrong" : ""
              }`}
              style={{
                left: `${r.bbox.x * 100}%`,
                top: `${r.bbox.y * 100}%`,
                width: `${r.bbox.width * 100}%`,
                height: `${r.bbox.height * 100}%`,
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (interactionMode === "draw") return;
                onSelectRegion(r);
              }}
              onPointerDown={(e) => {
                if (interactionMode !== "draw") return;
                if ((e.target as HTMLElement).closest("[data-region-control='true']")) return;
                e.stopPropagation();
                stageRef.current?.setPointerCapture(e.pointerId);
                const pt = toNormalizedPoint(e.clientX, e.clientY);
                setDrag({
                  kind: "move",
                  id: r.id,
                  startX: pt.x,
                  startY: pt.y,
                  orig: { ...r.bbox },
                });
              }}
            >
              <div className="zyb-box-footer">
                {pillText && (
                  <span className={`zyb-status-pill ${pillTone}`}>
                    {isSolving && <span className="zyb-wave-dot" />}
                    {pillText}
                  </span>
                )}
                <span className={`zyb-badge-num ${isActive ? "active" : ""}`}>
                  {idx + 1}
                  {!isActive && isWrongLike && <span className="zyb-dot-flag" />}
                </span>
              </div>

              {interactionMode === "draw" && (
                <>
                  <button
                    type="button"
                    data-region-control="true"
                    className="cropper-del"
                    aria-label={`移除第 ${idx + 1} 题`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRegion(r.id);
                    }}
                  >
                    <X size={12} />
                  </button>
                  <span
                    data-region-control="true"
                    className="cropper-resize-handle"
                    title="拖动调整选框大小"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      stageRef.current?.setPointerCapture(e.pointerId);
                      const pt = toNormalizedPoint(e.clientX, e.clientY);
                      setDrag({
                        kind: "resize",
                        id: r.id,
                        startX: pt.x,
                        startY: pt.y,
                        orig: { ...r.bbox },
                      });
                    }}
                  />
                </>
              )}
            </div>
          );
        })}

        {draftBox && (
          <div
            className="zyb-box draft"
            style={{
              left: `${draftBox.x * 100}%`,
              top: `${draftBox.y * 100}%`,
              width: `${draftBox.width * 100}%`,
              height: `${draftBox.height * 100}%`,
            }}
          />
        )}
      </div>

      {interactionMode === "draw" && (
        <div className="zyb-draw-hint">
          拖动画面画新框，或拖动框移动 / 拉右下角微调，松手即自动按新框刷新解析
        </div>
      )}
    </div>
  );
}
