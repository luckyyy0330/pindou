import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eraser,
  PaintBucket,
  Pencil,
  Pipette,
  Redo2,
  Undo2,
} from 'lucide-react';
import { BeadPattern, CanvasTool } from '../types/bead';
import { lookupColor } from '../data/palettes';
import { getContrastTextColor } from '../utils/colorMath';

interface BeadCanvasProps {
  pattern: BeadPattern;
  editMode: boolean;
  activeTool: CanvasTool;
  brushCode: string;
  highlightCode: string | null;
  completedCodes: string[];
  showCodes: boolean;
  beadStyle: boolean;
  mirrored: boolean;
  fitTrigger: number;
  canUndo: boolean;
  canRedo: boolean;
  onToolChange: (tool: CanvasTool) => void;
  onExitEditMode: () => void;
  onOpenBrushPicker: () => void;
  onPaintCell: (x: number, y: number, isStartOfStroke: boolean) => void;
  onStrokeEnd: () => void;
  onBucketFill: (x: number, y: number) => void;
  onEyedrop: (code: string) => void;
  onTapBead: (code: string | null) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const BeadCanvas: React.FC<BeadCanvasProps> = ({
  pattern,
  editMode,
  activeTool,
  brushCode,
  highlightCode,
  completedCodes,
  showCodes,
  beadStyle,
  mirrored,
  fitTrigger,
  canUndo,
  canRedo,
  onToolChange,
  onExitEditMode,
  onOpenBrushPicker,
  onPaintCell,
  onStrokeEnd,
  onBucketFill,
  onEyedrop,
  onTapBead,
  onUndo,
  onRedo,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    startZoom: number;
    startOffset: { x: number; y: number };
  } | null>(null);
  const tapCandidateRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const isDraggingRef = useRef(false);
  const isPaintingRef = useRef(false);
  const lastPanRef = useRef({ x: 0, y: 0 });
  const lastCellRef = useRef<string | null>(null);

  const viewRef = useRef({ zoom, offset });
  viewRef.current = { zoom, offset };

  const baseCellSize = 28;
  const rulerSize = 18;

  const completedSet = useMemo(() => new Set(completedCodes), [completedCodes]);
  const brushColor = useMemo(
    () => lookupColor(brushCode, pattern.paletteId),
    [brushCode, pattern.paletteId]
  );

  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const contentW = pattern.width * baseCellSize + rulerSize * 2;
    const contentH = pattern.height * baseCellSize + rulerSize * 2;
    const pad = 12;
    const nextZoom = Math.min(
      2.4,
      Math.max(0.22, Math.min((rect.width - pad) / contentW, (rect.height - pad) / contentH))
    );
    setZoom(nextZoom);
    setOffset({
      x: Math.round((rect.width - contentW * nextZoom) / 2),
      y: Math.round((rect.height - contentH * nextZoom) / 2),
    });
  }, [pattern.width, pattern.height]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => fitToView());
    return () => cancelAnimationFrame(raf);
  }, [pattern.id, pattern.width, pattern.height, fitTrigger, fitToView]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const cellPx = baseCellSize * zoom;
    const rulerPx = rulerSize * zoom;
    const gridX = offset.x + rulerPx;
    const gridY = offset.y + rulerPx;
    const gridW = pattern.width * cellPx;
    const gridH = pattern.height * cellPx;

    // 柔和纯白画板卡片
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(
      offset.x - 4,
      offset.y - 4,
      gridW + rulerPx * 2 + 8,
      gridH + rulerPx * 2 + 8,
      14
    );
    ctx.fill();
    ctx.restore();

    // 不放大也直接清晰显示色号（适配手机高分屏，maxWidth 限制防止 3 位色号越界）
    const shouldDrawText = showCodes && cellPx >= 3.5;
    const fontSize = Math.max(3, Math.min(13, cellPx * 0.45));
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const startCol = Math.max(0, Math.floor(-gridX / cellPx));
    const endCol = Math.min(pattern.width - 1, Math.ceil((rect.width - gridX) / cellPx));
    const startRow = Math.max(0, Math.floor(-gridY / cellPx));
    const endRow = Math.min(pattern.height - 1, Math.ceil((rect.height - gridY) / cellPx));

    for (let y = startRow; y <= endRow; y++) {
      const cy = gridY + y * cellPx;
      for (let x = startCol; x <= endCol; x++) {
        const cx = gridX + x * cellPx;
        const dataX = mirrored ? pattern.width - 1 - x : x;
        const code = pattern.cells[y * pattern.width + dataX];

        if (!code) {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#fafbfc' : '#f1f3f6';
          ctx.fillRect(cx, cy, cellPx, cellPx);
          continue;
        }

        const color = lookupColor(code, pattern.paletteId);
        const hex = color?.hex ?? '#cbd5e1';

        const isDimmed =
          (highlightCode !== null && code !== highlightCode) ||
          (highlightCode === null && completedSet.has(code));

        if (isDimmed) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(cx, cy, cellPx, cellPx);
          ctx.save();
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = hex;
          ctx.fillRect(cx, cy, cellPx, cellPx);
          ctx.restore();
        } else if (beadStyle && cellPx >= 10) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(cx, cy, cellPx, cellPx);
          const centerX = cx + cellPx / 2;
          const centerY = cy + cellPx / 2;
          ctx.beginPath();
          ctx.arc(centerX, centerY, cellPx * 0.45, 0, Math.PI * 2);
          ctx.fillStyle = hex;
          ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,0.14)';
          ctx.lineWidth = 0.8;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(centerX, centerY, cellPx * 0.16, 0, Math.PI * 2);
          ctx.fillStyle = '#f8fafc';
          ctx.fill();
        } else {
          ctx.fillStyle = hex;
          ctx.fillRect(cx, cy, cellPx, cellPx);
        }

        if (highlightCode !== null && code === highlightCode) {
          ctx.strokeStyle = '#111827';
          ctx.lineWidth = Math.max(1.6, cellPx * 0.08);
          ctx.strokeRect(cx + 0.8, cy + 0.8, cellPx - 1.6, cellPx - 1.6);
        }

        if (shouldDrawText && !isDimmed && !beadStyle) {
          ctx.fillStyle = getContrastTextColor(hex);
          ctx.fillText(code, cx + cellPx / 2, cy + cellPx / 2 + 0.3, cellPx * 0.92);
        }
      }
    }

    // 精致网格线（每 5 格深灰、每 10 格柔靛蓝）
    for (let x = 0; x <= pattern.width; x++) {
      const px = gridX + x * cellPx;
      if (px < -2 || px > rect.width + 2) continue;
      ctx.beginPath();
      ctx.moveTo(px, gridY);
      ctx.lineTo(px, gridY + gridH);
      if (x === 0 || x === pattern.width) {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.4;
      } else if (x % 10 === 0) {
        ctx.strokeStyle = '#6366f1';
        ctx.lineWidth = 1.35;
      } else if (x % 5 === 0) {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 0.95;
      } else if (cellPx >= 5) {
        ctx.strokeStyle = 'rgba(15,23,42,0.09)';
        ctx.lineWidth = 0.6;
      } else {
        continue;
      }
      ctx.stroke();
    }

    for (let y = 0; y <= pattern.height; y++) {
      const py = gridY + y * cellPx;
      if (py < -2 || py > rect.height + 2) continue;
      ctx.beginPath();
      ctx.moveTo(gridX, py);
      ctx.lineTo(gridX + gridW, py);
      if (y === 0 || y === pattern.height) {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.4;
      } else if (y % 10 === 0) {
        ctx.strokeStyle = '#6366f1';
        ctx.lineWidth = 1.35;
      } else if (y % 5 === 0) {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 0.95;
      } else if (cellPx >= 5) {
        ctx.strokeStyle = 'rgba(15,23,42,0.09)';
        ctx.lineWidth = 0.6;
      } else {
        continue;
      }
      ctx.stroke();
    }

    // 清晰标尺
    const labelStep = cellPx < 13 ? 5 : 1;
    const rulerFont = Math.max(8, Math.min(11, Math.floor(rulerPx * 0.45)));
    ctx.font = `600 ${rulerFont}px ui-monospace, SFMono-Regular, monospace`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let x = 0; x < pattern.width; x++) {
      if (labelStep > 1 && (x + 1) % labelStep !== 0 && x !== 0) continue;
      const cx = gridX + x * cellPx + cellPx / 2;
      ctx.fillText(String(x + 1), cx, gridY - rulerPx / 2);
      ctx.fillText(String(x + 1), cx, gridY + gridH + rulerPx / 2);
    }

    for (let y = 0; y < pattern.height; y++) {
      if (labelStep > 1 && (y + 1) % labelStep !== 0 && y !== 0) continue;
      const cy = gridY + y * cellPx + cellPx / 2;
      ctx.fillText(String(y + 1), gridX - rulerPx / 2, cy);
      ctx.fillText(String(y + 1), gridX + gridW + rulerPx / 2, cy);
    }
  }, [pattern, zoom, offset, showCodes, beadStyle, mirrored, highlightCode, completedSet]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let lastW = el.clientWidth;
    let lastH = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const nextW = el.clientWidth;
      const nextH = el.clientHeight;
      if (Math.abs(nextW - lastW) > 12 || Math.abs(nextH - lastH) > 12) {
        lastW = nextW;
        lastH = nextH;
        fitToView();
      } else {
        draw();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw, fitToView]);

  const screenToCell = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const cellPx = baseCellSize * zoom;
      const rulerPx = rulerSize * zoom;
      const visualX = Math.floor((px - offset.x - rulerPx) / cellPx);
      const y = Math.floor((py - offset.y - rulerPx) / cellPx);
      if (visualX < 0 || y < 0 || visualX >= pattern.width || y >= pattern.height) return null;
      const dataX = mirrored ? pattern.width - 1 - visualX : visualX;
      return { x: dataX, y };
    },
    [zoom, offset, pattern.width, pattern.height, mirrored]
  );

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.14 : 0.88;
    const nextZoom = Math.min(4.2, Math.max(0.2, zoom * factor));
    const ratio = nextZoom / zoom;

    setOffset({
      x: mouseX - (mouseX - offset.x) * ratio,
      y: mouseY - (mouseY - offset.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      tapCandidateRef.current = null;
      if (isPaintingRef.current) {
        onStrokeEnd();
        isPaintingRef.current = false;
      }
      isDraggingRef.current = false;
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = canvasRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      pinchStateRef.current = {
        dist: Math.max(10, dist),
        midX,
        midY,
        startZoom: viewRef.current.zoom,
        startOffset: { ...viewRef.current.offset },
      };
      return;
    }

    if (pointersRef.current.size > 2) return;

    if (!editMode || activeTool === 'pan' || e.button === 1 || e.button === 2) {
      isDraggingRef.current = true;
      lastPanRef.current = { x: e.clientX, y: e.clientY };
      tapCandidateRef.current = { x: e.clientX, y: e.clientY, moved: false };
      return;
    }

    const cell = screenToCell(e.clientX, e.clientY);
    if (!cell) {
      isDraggingRef.current = true;
      lastPanRef.current = { x: e.clientX, y: e.clientY };
      return;
    }

    if (activeTool === 'eyedropper') {
      const code = pattern.cells[cell.y * pattern.width + cell.x];
      if (code) onEyedrop(code);
      return;
    }

    if (activeTool === 'bucket') {
      onBucketFill(cell.x, cell.y);
      return;
    }

    isPaintingRef.current = true;
    lastCellRef.current = `${cell.x},${cell.y}`;
    onPaintCell(cell.x, cell.y, true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size === 2 && pinchStateRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = canvasRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      const st = pinchStateRef.current;
      const nextZoom = Math.min(4.2, Math.max(0.2, st.startZoom * (dist / st.dist)));
      const ratio = nextZoom / st.startZoom;

      setZoom(nextZoom);
      setOffset({
        x: midX - (st.midX - st.startOffset.x) * ratio,
        y: midY - (st.midY - st.startOffset.y) * ratio,
      });
      return;
    }

    if (isDraggingRef.current) {
      const dx = e.clientX - lastPanRef.current.x;
      const dy = e.clientY - lastPanRef.current.y;
      lastPanRef.current = { x: e.clientX, y: e.clientY };
      if (
        tapCandidateRef.current &&
        Math.hypot(e.clientX - tapCandidateRef.current.x, e.clientY - tapCandidateRef.current.y) > 7
      ) {
        tapCandidateRef.current.moved = true;
      }
      setOffset((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
      return;
    }

    if (isPaintingRef.current) {
      const cell = screenToCell(e.clientX, e.clientY);
      if (cell) {
        const key = `${cell.x},${cell.y}`;
        if (lastCellRef.current !== key) {
          lastCellRef.current = key;
          onPaintCell(cell.x, cell.y, false);
        }
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);

    // 浏览模式下轻点任意豆子 → 直接高亮同色号（轻点空白取消高亮）
    if (tapCandidateRef.current && !tapCandidateRef.current.moved && !editMode) {
      const cell = screenToCell(e.clientX, e.clientY);
      const code = cell ? pattern.cells[cell.y * pattern.width + cell.x] : null;
      onTapBead(code);
    }
    tapCandidateRef.current = null;

    if (pointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      lastPanRef.current = { x: remaining.x, y: remaining.y };
      isDraggingRef.current = !editMode || activeTool === 'pan';
    } else if (pointersRef.current.size === 0) {
      if (isPaintingRef.current) onStrokeEnd();
      isDraggingRef.current = false;
      isPaintingRef.current = false;
      lastCellRef.current = null;
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#eef0f4]">
      {/* 仅在主动开启“像素微调”时才浮现的极简墨黑编辑胶囊 */}
      {editMode && (
        <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex justify-center">
          <div className="no-scrollbar pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-slate-900/95 p-1.5 text-white shadow-xl backdrop-blur">
            {(
              [
                { id: 'brush', icon: Pencil, label: '画笔' },
                { id: 'eraser', icon: Eraser, label: '橡皮' },
                { id: 'bucket', icon: PaintBucket, label: '填充' },
                { id: 'eyedropper', icon: Pipette, label: '吸管' },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                onClick={() => onToolChange(id)}
                className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  activeTool === id ? 'bg-white text-slate-900' : 'text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}

            <button
              onClick={onOpenBrushPicker}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
            >
              <span
                className="h-4 w-4 rounded-full ring-1 ring-white/40"
                style={{ backgroundColor: brushColor?.hex ?? '#fff' }}
              />
              <span className="font-mono">{brushCode}</span>
            </button>

            <button
              onClick={onUndo}
              disabled={!canUndo}
              className="shrink-0 rounded-full p-1.5 text-slate-200 disabled:opacity-30"
              title="撤销"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className="shrink-0 rounded-full p-1.5 text-slate-200 disabled:opacity-30"
              title="重做"
            >
              <Redo2 className="h-4 w-4" />
            </button>

            <button
              onClick={onExitEditMode}
              className="ml-0.5 shrink-0 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white"
            >
              完成
            </button>
          </div>
        </div>
      )}

      {/* 镜像状态微提示 */}
      {mirrored && !editMode && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-slate-900/75 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur">
          已水平镜像（烫豆对照）
        </div>
      )}

      {/* 纯净无遮挡画布 */}
      <div
        ref={containerRef}
        className={`relative flex-1 touch-none select-none overflow-hidden ${
          !editMode || activeTool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : 'cursor-crosshair'
        }`}
      >
        <canvas
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
          className="block h-full w-full"
        />
      </div>
    </div>
  );
};
