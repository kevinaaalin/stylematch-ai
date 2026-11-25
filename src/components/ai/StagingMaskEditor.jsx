import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Brush, Eraser, RotateCcw } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";

// Staging mask editor: white = area AI may repaint (furnish), black = keep. The mask canvas is kept at the
// normalized reference size so the submitted PNG matches the vgpumcp canvas exactly (no resize on the server).
const OVERLAY_RGB = [245, 158, 11];
const OVERLAY_ALPHA = 0.45;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function coverageOf(ctx, width, height) {
  const data = ctx.getImageData(0, 0, width, height).data;
  let white = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] >= 128) white += 1;
  return white / (width * height);
}

const StagingMaskEditor = forwardRef(function StagingMaskEditor({ imageUrl, maskUrl, floorTop, onCoverage, disabled }, ref) {
  const viewRef = useRef(null);
  const maskRef = useRef(null);
  const photoRef = useRef(null);
  const drawing = useRef(false);
  const [tool, setTool] = useState("brush");
  const [brush, setBrush] = useState(48);
  const [line, setLine] = useState(Math.round((floorTop ?? 0.5) * 100));
  const [ready, setReady] = useState(false);

  const redraw = useCallback(() => {
    const view = viewRef.current;
    const mask = maskRef.current;
    const photo = photoRef.current;
    if (!view || !mask || !photo) return;
    const ctx = view.getContext("2d");
    ctx.drawImage(photo, 0, 0, view.width, view.height);
    const m = mask.getContext("2d").getImageData(0, 0, mask.width, mask.height);
    const tint = ctx.getImageData(0, 0, view.width, view.height);
    for (let i = 0; i < m.data.length; i += 4) {
      const a = (m.data[i] / 255) * OVERLAY_ALPHA;
      if (!a) continue;
      for (let c = 0; c < 3; c += 1) tint.data[i + c] = Math.round(tint.data[i + c] * (1 - a) + OVERLAY_RGB[c] * a);
    }
    ctx.putImageData(tint, 0, 0);
    onCoverage?.(coverageOf(mask.getContext("2d"), mask.width, mask.height));
  }, [onCoverage]);

  const applySuggestion = useCallback(async () => {
    if (!imageUrl || !maskUrl) return;
    const [photo, suggested] = await Promise.all([loadImage(imageUrl), loadImage(maskUrl)]);
    photoRef.current = photo;
    for (const canvas of [viewRef.current, maskRef.current]) {
      canvas.width = photo.naturalWidth;
      canvas.height = photo.naturalHeight;
    }
    const mctx = maskRef.current.getContext("2d");
    mctx.fillStyle = "#000";
    mctx.fillRect(0, 0, photo.naturalWidth, photo.naturalHeight);
    mctx.drawImage(suggested, 0, 0, photo.naturalWidth, photo.naturalHeight);
    setLine(Math.round((floorTop ?? 0.5) * 100));
    setReady(true);
    redraw();
  }, [imageUrl, maskUrl, floorTop, redraw]);

  useEffect(() => {
    applySuggestion().catch(() => setReady(false));
  }, [applySuggestion]);

  useImperativeHandle(ref, () => ({
    toDataUrl: () => (ready ? maskRef.current.toDataURL("image/png") : null),
  }), [ready]);

  const paintAt = (event) => {
    const view = viewRef.current;
    const mask = maskRef.current;
    if (!view || !mask) return;
    const rect = view.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * mask.width;
    const y = ((event.clientY - rect.top) / rect.height) * mask.height;
    const ctx = mask.getContext("2d");
    ctx.fillStyle = tool === "brush" ? "#fff" : "#000";
    ctx.beginPath();
    ctx.arc(x, y, (brush / rect.width) * mask.width, 0, Math.PI * 2);
    ctx.fill();
    redraw();
  };

  const onPointerDown = (event) => {
    if (disabled || !ready) return;
    drawing.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    paintAt(event);
  };
  const onPointerMove = (event) => {
    if (drawing.current) paintAt(event);
  };
  const onPointerUp = () => {
    drawing.current = false;
  };

  // Floor line: everything below the line becomes repaint area, everything above becomes keep.
  const applyLine = (value) => {
    setLine(value);
    const mask = maskRef.current;
    if (!mask || !ready) return;
    const ctx = mask.getContext("2d");
    const top = Math.round((value / 100) * mask.height);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, mask.width, top);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, top, mask.width, mask.height - top);
    redraw();
  };

  return (
    <div
      data-interactive-widget="true"
      data-swipe-ignore="true"
      className="h-full min-h-0 flex flex-col gap-1.5 overflow-hidden"
    >
      <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden rounded-lg bg-stone-100">
        <canvas
          ref={viewRef}
          data-interactive-widget="true"
          data-swipe-ignore="true"
          data-canvas-surface="true"
          aria-label="擺設範圍預覽"
          className="max-h-full max-w-full touch-none cursor-crosshair rounded-lg"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
        />
        <canvas ref={maskRef} className="hidden" aria-hidden="true" />
      </div>
      <div className="shrink-0 flex flex-wrap items-center gap-1.5 text-[11px]">
        <IconTooltipButton
          variant="ghost"
          size="icon"
          disabled={disabled || !ready}
          aria-pressed={tool === "brush"}
          onClick={() => setTool("brush")}
          label="加入"
          className={`h-7 w-7 rounded ${tool === "brush" ? "bg-amber-600 text-white hover:bg-amber-600 hover:text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`}
          icon={<Brush className="h-3.5 w-3.5" />}
        />
        <IconTooltipButton
          variant="ghost"
          size="icon"
          disabled={disabled || !ready}
          aria-pressed={tool === "erase"}
          onClick={() => setTool("erase")}
          label="排除"
          className={`h-7 w-7 rounded ${tool === "erase" ? "bg-stone-900 text-white hover:bg-stone-900 hover:text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`}
          icon={<Eraser className="h-3.5 w-3.5" />}
        />
        <label className="inline-flex items-center gap-1 text-stone-600">
          筆刷
          <input type="range" min="12" max="120" value={brush} disabled={disabled || !ready} onChange={(e) => setBrush(Number(e.target.value))} className="w-16" />
        </label>
        <label className="inline-flex items-center gap-1 text-stone-600">
          地板線
          <input type="range" min="30" max="80" value={line} disabled={disabled || !ready} onChange={(e) => applyLine(Number(e.target.value))} className="w-16" />
        </label>
        <IconTooltipButton
          variant="ghost"
          size="icon"
          disabled={disabled || !ready}
          onClick={() => applySuggestion()}
          label="重設"
          className="h-7 w-7 rounded bg-stone-100 text-stone-700 hover:bg-stone-200"
          icon={<RotateCcw className="h-3.5 w-3.5" />}
        />
      </div>
    </div>
  );
});

export default StagingMaskEditor;
