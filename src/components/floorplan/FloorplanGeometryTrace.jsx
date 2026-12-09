import React, { useState } from "react";
import { DoorOpen, Minus, RotateCcw, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const MODES = [
  { id: "room", label: "空間邊界", icon: Square },
  { id: "wall", label: "牆線", icon: Minus },
  { id: "door", label: "門洞", icon: DoorOpen },
  { id: "window", label: "窗洞", icon: Square },
];
const empty = () => ({ rooms: [], walls: [], openings: [] });
const project = (point, wall) => {
  const [x, y] = wall.start;
  const dx = wall.end[0] - x, dy = wall.end[1] - y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return null;
  const t = Math.max(0, Math.min(1, ((point[0] - x) * dx + (point[1] - y) * dy) / lengthSquared));
  const snapped = [Math.round(x + t * dx), Math.round(y + t * dy)];
  return { wall, snapped, distance: Math.hypot(point[0] - snapped[0], point[1] - snapped[1]) };
};

export default function FloorplanGeometryTrace({ source, candidates, disabled, onRender }) {
  const [size, setSize] = useState(null);
  const [geometry, setGeometry] = useState(empty);
  const [mode, setMode] = useState("room");
  const [points, setPoints] = useState([]);
  const [openingWall, setOpeningWall] = useState(null);
  const [selected, setSelected] = useState("");
  const [notice, setNotice] = useState("");
  const scale = candidates?.mm_per_pixel || 10;
  const entries = Object.entries(geometry).flatMap(([group, list]) => list.map((item, index) => ({
    group, item, label: group === "rooms" ? `空間 ${index + 1}` : group === "walls" ? `牆線 ${index + 1}` : `${item.kind === "door" ? "門洞" : "窗洞"} ${index + 1}`,
  })));
  const selectedItem = entries.find(entry => entry.item.id === selected);
  const clearPoints = () => { setPoints([]); setOpeningWall(null); setNotice(""); };
  const addPoint = (event) => {
    if (disabled || !size || event.button !== 0) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    let point = [
      Math.round((event.clientX - left) / width * size.width * scale),
      Math.round((event.clientY - top) / height * size.height * scale),
    ];
    setNotice("");
    if (mode === "door" || mode === "window") {
      const walls = openingWall ? geometry.walls.filter(wall => wall.id === openingWall) : geometry.walls;
      const nearest = walls.map(wall => project(point, wall)).filter(Boolean).sort((a, b) => a.distance - b.distance)[0];
      if (!nearest || nearest.distance > 14 * size.width / width * scale) {
        setNotice("請在同一條牆線上標出開口的兩端。");
        return;
      }
      point = nearest.snapped;
      setOpeningWall(nearest.wall.id);
    }
    if (mode === "room" || !points.length) {
      setPoints([...points, point]);
      return;
    }
    if (Math.hypot(point[0] - points[0][0], point[1] - points[0][1]) < 3 * scale) return;
    const id = crypto.randomUUID(), start = points[0], end = point;
    const group = mode === "wall" ? "walls" : "openings";
    const item = mode === "wall" ? { id, start, end, thickness_mm: 150 } : { id, start, end, kind: mode, wall_id: openingWall };
    setGeometry(current => ({ ...current, [group]: [...current[group], item] }));
    clearPoints();
  };
  const closeRoom = () => {
    const area = Math.abs(points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      return sum + x * ny - nx * y;
    }, 0));
    if (area < 50 * scale * scale) { setNotice("空間邊界面積不足，請沿格局角點依序標記。"); return; }
    const room = { id: crypto.randomUUID(), polygon: points };
    setGeometry(current => ({ ...current, rooms: [...current.rooms, room] }));
    clearPoints();
  };
  const remove = () => {
    if (!selectedItem) return;
    const { group, item } = selectedItem;
    setGeometry(current => ({ ...current, [group]: current[group].filter(shape => shape.id !== selected),
      ...(group === "walls" && { openings: current.openings.filter(opening => opening.wall_id !== item.id) }) }));
    setSelected("");
    clearPoints();
  };
  const xy = ([x, y]) => [x / scale, y / scale];
  return <section className="space-y-3 border-y py-4" aria-labelledby="trace-title">
    <h2 id="trace-title" className="font-semibold">手動校正格局</h2>
    <div className="flex flex-wrap gap-2" aria-label="繪製項目">
      {MODES.map(({ id, label, icon: Icon }) => <Button key={id} type="button" size="sm" variant={id === mode ? "default" : "outline"} aria-pressed={id === mode}
        disabled={disabled} onClick={() => { setMode(id); clearPoints(); }}><Icon className="mr-1.5 h-4 w-4" />{label}</Button>)}
    </div>
    <p className="text-sm text-stone-700">{mode === "room" ? "依序點選空間角點，再按「封閉空間」。空間邊界不會自動新增牆。"
      : mode === "wall" ? "點選牆線的起點和終點。" : "在已繪製的牆線上點選開口兩端。"}</p>
    <div className="relative mx-auto max-w-3xl overflow-hidden border bg-white">
      <img src={source} alt="手動校正用原始平面圖" draggable={false} className="block h-auto w-full"
        onLoad={event => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
      {size && <svg aria-label="格局標註畫布" className="absolute inset-0 h-full w-full cursor-crosshair" viewBox={`0 0 ${size.width} ${size.height}`}
        onClick={addPoint}>
        {entries.map(({ group, item }) => {
          const color = item.id === selected ? "#db2763" : group === "rooms" ? "#0f766e" : group === "walls" ? "#1d4ed8" : "#b45309";
          if (group === "rooms") return <polygon key={item.id} points={item.polygon.map(xy).join(" ")} fill={color} fillOpacity=".12" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />;
          const [x1, y1] = xy(item.start), [x2, y2] = xy(item.end);
          return <line key={item.id} x1={x1} x2={x2} y1={y1} y2={y2} stroke={color} strokeWidth={group === "walls" ? 3 : 5} strokeDasharray={group === "openings" ? "6 4" : undefined} vectorEffect="non-scaling-stroke" />;
        })}
        <polyline points={points.map(xy).join(" ")} fill="none" stroke="#b45309" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {points.map((point, index) => <circle key={index} cx={xy(point)[0]} cy={xy(point)[1]} r={size.width / 150} fill="#b45309" />)}
      </svg>}
    </div>
    {notice && <p role="status" className="text-sm text-red-700">{notice}</p>}
    <div className="flex flex-wrap gap-2">
      {mode === "room" && <Button type="button" size="sm" variant="outline" disabled={disabled || points.length < 3} onClick={closeRoom}>封閉空間</Button>}
      <Button type="button" size="sm" variant="outline" disabled={disabled || !points.length} onClick={() => {
        if (points.length === 1) clearPoints(); else setPoints(points.slice(0, -1));
      }}><RotateCcw className="mr-1.5 h-4 w-4" />復原上一點</Button>
      {!!candidates?.walls?.length && !geometry.walls.length && <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => {
        setGeometry(current => ({ ...current, walls: candidates.walls })); clearPoints();
      }}>載入待核對牆線</Button>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <select className="h-9 min-w-40 rounded-md border bg-white px-2 text-sm" aria-label="選取要移除的標註" value={selected}
        disabled={disabled || !entries.length} onChange={event => setSelected(event.target.value)}>
        <option value="">選取要移除的標註</option>
        {entries.map(({ item, label }) => <option key={item.id} value={item.id}>{label}</option>)}
      </select>
      <Button type="button" size="sm" variant="outline" title="移除所選標註" aria-label="移除所選標註" disabled={disabled || !selectedItem} onClick={remove}><Trash2 className="h-4 w-4" /></Button>
      <Button type="button" size="sm" disabled={disabled || !!points.length || !geometry.rooms.length || !geometry.walls.length}
        onClick={() => onRender({ ...geometry, units: "mm" })}>用校正格局建立 3D 鳥瞰（不扣點）</Button>
    </div>
  </section>;
}
