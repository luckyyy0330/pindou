import React, { useCallback, useEffect, useRef, useState } from 'react';

interface ReferenceViewerProps {
  src: string;
  mirrored: boolean;
  fitTrigger: number;
}

/**
 * 原图保真高清看图器：
 * 100% 保留用户导入的现成高清拼豆图纸，绝不重新生成变形，
 * 支持双指捏合缩放、单指拖动、滚轮缩放、水平镜像（熨烫对照）。
 */
export const ReferenceViewer: React.FC<ReferenceViewerProps> = ({
  src,
  mirrored,
  fitTrigger,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    startZoom: number;
    startOffset: { x: number; y: number };
    midX: number;
    midY: number;
  } | null>(null);
  const draggingRef = useRef(false);
  const lastPosRef = useRef({ x: 0, y: 0 });
  const viewRef = useRef({ zoom, offset });
  viewRef.current = { zoom, offset };

  const resetView = useCallback(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetView();
  }, [src, fitTrigger, resetView]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoom((z) => Math.min(6, Math.max(0.5, z * factor)));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      draggingRef.current = false;
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = {
        dist: Math.max(10, dist),
        startZoom: viewRef.current.zoom,
        startOffset: { ...viewRef.current.offset },
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
      return;
    }

    if (pointersRef.current.size === 1) {
      draggingRef.current = true;
      lastPosRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const st = pinchRef.current;
      const nextZoom = Math.min(6, Math.max(0.5, st.startZoom * (dist / st.dist)));
      setZoom(nextZoom);
      setOffset({
        x: st.startOffset.x + (midX - st.midX),
        y: st.startOffset.y + (midY - st.midY),
      });
      return;
    }

    if (draggingRef.current) {
      const dx = e.clientX - lastPosRef.current.x;
      const dy = e.clientY - lastPosRef.current.y;
      lastPosRef.current = { x: e.clientX, y: e.clientY };
      setOffset((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 1) {
      const rem = Array.from(pointersRef.current.values())[0];
      lastPosRef.current = { x: rem.x, y: rem.y };
      draggingRef.current = true;
    } else if (pointersRef.current.size === 0) {
      draggingRef.current = false;
    }
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative flex h-full w-full touch-none select-none items-center justify-center overflow-hidden bg-[#eef0f4] cursor-grab active:cursor-grabbing"
    >
      {mirrored && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-slate-900/75 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur">
          已水平镜像（烫豆对照）
        </div>
      )}

      <img
        src={src}
        alt="原图图纸"
        draggable={false}
        className="max-h-[92%] max-w-[94%] rounded-2xl object-contain shadow-[0_8px_30px_rgba(15,23,42,0.12)] transition-transform duration-75 will-change-transform"
        style={{
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom}) scaleX(${
            mirrored ? -1 : 1
          })`,
        }}
      />
    </div>
  );
};
