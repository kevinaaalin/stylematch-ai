import React, { useEffect, useRef, useState } from 'react';
import { cameraFromDrag, drawFloorplanCamera, MAX_FLOORPLAN_VIEWS } from '@/lib/floorplanCamera';

export default function FloorplanCameraCanvas({ src, imageRef, views, disabled, onAdd }) {
  const overlay = useRef(null);
  const drag = useRef(null);
  const [draft, setDraft] = useState(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const locked = disabled || views.length >= MAX_FLOORPLAN_VIEWS;
  useEffect(() => {
    const canvas = overlay.current;
    if (!canvas || !size.width) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size.width, size.height);
    for (const view of [...views, ...(draft ? [draft] : [])]) drawFloorplanCamera(ctx, view, size.width, size.height);
  }, [views, draft, size]);
  const point = (e, rect) => ({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  const update = (e) => {
    if (drag.current?.id !== e.pointerId) return null;
    const { rect, start } = drag.current;
    return cameraFromDrag(start, point(e, rect), rect.width, rect.height);
  };
  return <div className="relative overflow-hidden rounded bg-stone-100">
    <img ref={imageRef} src={src} alt="設定相機視角的鳥瞰圖" draggable={false} className="block h-auto w-full"
      onLoad={e => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} />
    <canvas ref={overlay} width={size.width} height={size.height} aria-hidden="true"
      className={`absolute inset-0 h-full w-full touch-none ${locked ? 'pointer-events-none' : 'cursor-crosshair'}`}
      onPointerDown={e => {
        if (locked || !size.width || !e.isPrimary || e.button !== 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        drag.current = { id: e.pointerId, rect, start: point(e, rect) };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => { if (drag.current?.id === e.pointerId) setDraft(update(e)); }}
      onPointerUp={e => {
        if (drag.current?.id !== e.pointerId) return;
        const camera = update(e);
        drag.current = null;
        setDraft(null);
        if (camera && !locked) onAdd(camera);
      }}
      onPointerCancel={() => { drag.current = null; setDraft(null); }}
      onLostPointerCapture={() => { drag.current = null; setDraft(null); }} />
    {views.map((view, index) => <span key={view.id} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-800 px-1 text-xs font-bold text-white" style={{ left: `${view.x}%`, top: `${view.y}%` }}>{index + 1}</span>)}
  </div>;
}
