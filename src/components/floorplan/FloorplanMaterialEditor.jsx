import React, { useRef, useState } from "react";
import { Brush, Eraser, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export default function FloorplanMaterialEditor({ image, alt, disabled, onApply, onFurniture, cost, floorOnly = false }) {
  const canvas = useRef(null);
  const pointer = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [editing, setEditing] = useState(false);
  const [painted, setPainted] = useState(false);
  const [brush, setBrush] = useState(38);
  const [instruction, setInstruction] = useState("");
  const [texture, setTexture] = useState("keep");
  const [furniture, setFurniture] = useState("table");
  const brushPixels = () => {
    const layer = canvas.current;
    return layer.getContext("2d").getImageData(0, 0, layer.width, layer.height);
  };
  const clear = () => {
    const layer = canvas.current;
    layer?.getContext("2d").clearRect(0, 0, layer.width, layer.height);
    setPainted(false);
  };
  const draw = (event, first = false) => {
    if (disabled || !size.width || (!first && pointer.current?.id !== event.pointerId)) return;
    const layer = event.currentTarget;
    const rect = layer.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * layer.width;
    const y = (event.clientY - rect.top) / rect.height * layer.height;
    const context = layer.getContext("2d");
    context.strokeStyle = context.fillStyle = "#e83943";
    context.lineWidth = brush;
    context.lineCap = "round";
    context.beginPath();
    if (first) {
      layer.setPointerCapture(event.pointerId);
      context.arc(x, y, brush / 2, 0, Math.PI * 2);
      context.fill();
      setPainted(true);
    } else {
      context.moveTo(pointer.current.x, pointer.current.y);
      context.lineTo(x, y);
      context.stroke();
    }
    pointer.current = { id: event.pointerId, x, y };
  };

  return <div className="space-y-2">
    <div className="relative mx-auto w-fit max-w-full">
      <img src={image} alt={alt} draggable={false} className="mx-auto block max-h-[65vh] max-w-full object-contain"
        onLoad={event => { setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); clear(); }} />
      {editing && <canvas ref={canvas} width={size.width} height={size.height} aria-label="材質遮罩畫布"
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none opacity-60"
        onPointerDown={event => { if (event.isPrimary && event.button === 0) draw(event, true); }}
        onPointerMove={event => draw(event)} onPointerUp={() => { pointer.current = null; }}
        onPointerCancel={() => { pointer.current = null; }} onLostPointerCapture={() => { pointer.current = null; }} />}
    </div>
    <Button type="button" variant="outline" size="sm" disabled={disabled} aria-pressed={editing}
      onClick={() => { clear(); setEditing(value => !value); }}><Brush className="mr-2 h-4 w-4" />{floorOnly ? "局部材質重繪" : "局部修圖"}</Button>
    {editing && <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">選取鳥瞰圖上的重繪區域</legend>
      <p role="status" className="text-sm text-stone-700">{painted ? "已選取紅色區域。只會修改塗紅的部分。" : "尚未選取區域。請先在上方鳥瞰圖塗滿要修改的家具或材質，再送出指令。"}</p>
      {!painted && <Button type="button" variant="outline" onClick={() => canvas.current?.scrollIntoView({block:"center"})}>前往鳥瞰圖選取</Button>}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">畫筆大小<input type="range" min="12" max="180" value={brush}
          disabled={disabled} onChange={event => setBrush(Number(event.target.value))} /></label>
        <Button type="button" variant="ghost" size="sm" disabled={disabled || !painted} onClick={clear}><Eraser className="mr-2 h-4 w-4" />清除遮罩</Button>
      </div>
      <label className="block max-w-xs text-sm">表面紋理
        <select className="mt-1 block h-9 w-full rounded-md border bg-white px-2" value={texture} disabled={disabled} onChange={event => setTexture(event.target.value)}>
          <option value="keep">保留原紋理</option><option value="wood">木紋</option><option value="stone">石材</option><option value="plaster">灰泥</option>
        </select>
      </label>
      <label className="block text-sm">{floorOnly ? "材質指令" : "局部修圖與風格指令"}<Textarea className="mt-1" value={instruction} maxLength={300}
        placeholder={floorOnly ? "例如：將選取的地板改成深藍色" : "例如：移除儲藏室圈選處的琴，改回收納櫃"} disabled={disabled} onChange={event => setInstruction(event.target.value)} /></label>
      <Button type="button" disabled={disabled || !painted || !instruction.trim()} onClick={async () => {
        if (await onApply(brushPixels(), instruction.trim(), texture)) clear();
      }}><Wand2 className="mr-2 h-4 w-4" />{floorOnly ? "生成局部材質" : "送出修圖指令"}（{cost} 點）</Button>
      {onFurniture && <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">替換家具
          <select className="mt-1 block h-9 rounded-md border bg-white px-2" value={furniture} disabled={disabled}
            onChange={event => setFurniture(event.target.value)}>
            <option value="table">桌几</option><option value="sofa">沙發</option><option value="cabinet">收納櫃</option>
          </select>
        </label>
        <Button type="button" variant="outline" disabled={disabled || !painted}
          onClick={async () => { if (await onFurniture(brushPixels(), furniture)) clear(); }}>替換遮罩內家具</Button>
      </div>}
    </fieldset>}
  </div>;
}
