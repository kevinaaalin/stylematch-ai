// Convert the recognizer's mixed units (mm for walls, metres for furniture)
// back to the full page frame. Do not independently fit rooms to their bounds.
export function birdLayoutGuide(plan) {
  const extent = plan?.sourceExtentMm;
  if (!Array.isArray(extent) || extent.length !== 2 || !extent.every(n => Number.isFinite(n) && n > 0))
    throw new Error("無法對齊原圖座標，尚未送出生圖。");
  const point = p => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))
      throw new Error("格局座標不完整，尚未送出生圖。");
    return p.map((v, i) => {
      const scaled = Math.round(v / extent[i] * 1000);
      if (scaled < -1 || scaled > 1001) throw new Error("格局座標超出原圖，尚未送出生圖。");
      return Math.max(0, Math.min(1000, scaled));
    });
  };
  if (!plan.rooms?.length || !plan.walls?.length || !Array.isArray(plan.openings) || !Array.isArray(plan.furniture))
    throw new Error("無法建立格局參考，尚未送出生圖。");
  return {
    rooms: plan.rooms.map(r => ({name:r.name, polygon:r.polygon.map(point)})),
    walls: plan.walls.map(w => [point(w.start), point(w.end)]),
    openings: plan.openings.map(o => [o.kind, point(o.start), point(o.end)]),
    objects: plan.furniture.map(f => {
      if (![f.x,f.z,f.w,f.d].every(Number.isFinite) || f.w <= 0 || f.d <= 0)
        throw new Error("家具位置不完整，尚未送出生圖。");
      return {room:f.room, type:f.label || f.kind, kind:f.kind, head:f.head,
        box:[point([1000*(f.x-f.w/2),1000*(f.z-f.d/2)]),point([1000*(f.x+f.w/2),1000*(f.z+f.d/2)])]};
    }),
  };
}

export function birdRenderConstraints(guide, style, catalogEntry) {
  const finish = catalogEntry ? {style, palette:catalogEntry.palette, materials:catalogEntry.materials} : {style};
  return [
    "Produce one orthographic roof-off render of the supplied drawing. Preserve its aspect, orientation, exterior silhouette including recesses, and every partition and opening. Leave the exterior blank and neutral.",
    "The layout inventory below uses the ENTIRE source sheet on a 0..1000 grid, origin upper left. Each object entry represents one instance only. Match room, count, footprint and head/back orientation; do not merge adjacent beds, duplicate furniture, or swap room functions. Use the drawing where a symbol and the inferred inventory disagree. Ignore sheet borders, captions and dimensions.",
    JSON.stringify(guide),
    "Finish brief (surface materials, textiles, lighting and palette only). Do not change architecture or replace the specified furniture to illustrate a style: "+JSON.stringify(finish),
  ].join("\n");
}
