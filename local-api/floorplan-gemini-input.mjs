const counts = { floorplan_birdseye: 1, floorplan_region_redraw: 2, floorplan_room_view: 1 };
const inputError = message => Object.assign(new Error(message), { code: "FLOORPLAN_GEMINI_INPUT_INVALID", status: 400 });

export async function floorplanGeminiInputs(type, inputs, rasterizePdf, cameraPipeline) {
  const blender = type === "floorplan_room_view" && cameraPipeline === "blender-gemini-v1";
  const restyle = type === "floorplan_birdseye" && cameraPipeline === "confirmed-bird-restyle-v1";
  const hasOriginal = type === "floorplan_region_redraw" && inputs?.length === 3;
  if (!Array.isArray(inputs) || (!hasOriginal && inputs.length !== (blender || restyle ? 2 : counts[type]))) throw inputError("平面圖生圖需要正確的原圖、遮罩或相機標記。");
  let total = 0;
  return Promise.all(inputs.map(async (source, index) => {
    const match = typeof source === "string" && /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(source);
    if (!match || match[2].length > 14_000_000) throw inputError("僅可傳送本次上傳的 PDF、JPG、PNG 或 WebP，單張資料不可超過 10 MB。");
    let mimeType = match[1].toLowerCase();
    if (blender && mimeType !== "image/png") throw inputError("Blender 成像與結構圖須為 PNG。");
    if (mimeType === "application/pdf" && !(type === "floorplan_birdseye" && index === (restyle ? 1 : 0) || hasOriginal && index === 2)) throw inputError("只有原平面圖可使用 PDF。");
    if (type === "floorplan_region_redraw" && index === 1 && mimeType !== "image/png") throw inputError("局部重繪需要 PNG 遮罩。");
    let data = Buffer.from(match[2], "base64");
    if (mimeType === "application/pdf") {
      data = await rasterizePdf(data);
      mimeType = "image/png";
    }
    total += data.byteLength;
    if (!data.byteLength || total > 14 * 1024 * 1024) throw inputError("圖片資料總量超過 14 MB。");
    return { data, mimeType };
  }));
}
