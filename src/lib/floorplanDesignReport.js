import { CAMERA_FOV_OPTIONS } from './floorplanCamera.js';
const furnitureNames = { sofa: "沙發", table: "桌几", cabinet: "收納櫃" };
const suggestions = {
  neutral: "以低彩度牆面及中性色地材為底，光澤與對比集中於局部。",
  oak: "保留暖木底色，以低反光牆面、淺色織物及少量金屬收邊建立層次。",
  stone: "用石紋建立主要材質，搭配霧面牆漆與木質或織物，避免全室高反光。",
  sage: "以灰綠搭配自然木色，主要動線維持低對比，色彩重點留給單一端景。",
};
const isRender = image => typeof image === "string" && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(image);
const caption = (view, i) => `視角 ${i + 1}｜朝向 ${view.direction}°，水平視野 ${view.fov}°`;

export function buildFloorplanDesignReport({ title, theme, notes, filename, finish, model, snapshot, birdseye, views }) {
  if (!isRender(birdseye) || !views.length || views.length > 4
    || views.some(view => !isRender(view.image) || !Number.isFinite(view.direction) || !CAMERA_FOV_OPTIONS.includes(view.fov))) {
    throw new Error("請先完成鳥瞰和已設定的透視圖。");
  }
  const name = title.trim() || "平面圖室內設計提案";
  const style = theme.trim() || "現有材質配色";
  const rooms = snapshot?.structured_space?.rooms || [];
  const openings = model?.openingStatus.filter(item => item.mapped) || [];
  const furniture = model?.furniture.map(item => furnitureNames[item.kind] || "提案家具") || [];
  const sections = [
    { title: "一、整體設計理念", entries: [
      ["風格定位", `${style}。沿用原平面圖的分區與開口；以材質、色彩及家具呈現設計方向，不透過改動格局來達成風格。`],
      ["需求條件", notes.trim() || "未另填需求。房間用途、收納量與家具配置仍須與使用者核對。"],
    ] },
    { title: "二、空間配置與機能", entries: [
      ["來源與範圍", model ? `${model.rooms.length} 個空間底面、${openings.length} 個已納入模型的開口。${filename || ""}`
        : `以 ${filename || "本次工作區平面圖"} 為參考的寫實概念圖，未自動認定房間數、門窗尺寸或家具清單。`],
      ["空間註記", rooms.length ? rooms.slice(0, 12).map((room, i) => {
        const label = typeof room.name === "string" ? room.name.trim() : "";
        return !label || /^待確認空間/.test(label) ? `空間 ${i + 1}（用途待確認）` : `空間 ${i + 1}：${label}（圖面註記待核對）`;
      }).join("；") : "尚未確認空間名稱與用途。"],
      ["提案家具", furniture.length ? furniture.join("、") + "。這是本次模型配置，不代表既有家具或採購清單。"
        : model ? "本次模型未放置提案家具。" : "請依圖面、使用者提供的條件及渲染圖核對家具，不將渲染內容當作採購清單。"],
    ] },
    { title: "三、材質與色彩建議", entries: [
      ["建議方向", suggestions[finish] || suggestions.neutral],
      ["材質與光線", "地坪、牆面與織物先以實樣比對色差、防滑、耐磨與反光；燈光以不同色溫實測後再決定。"],
    ] },
    { title: "四、相機視角與後續核對", entries: [
      ...views.map((view, i) => [caption(view, i), `平面圖定位：橫向 ${Math.round(view.x)}%、縱向 ${Math.round(view.y)}%。以此視角對照動線、開口及家具。`]),
      ["使用範圍", "概念提案不是施工圖或現況證明。尚未核對的尺寸、機能及材料規格，以原圖與實測為準。"],
    ] },
  ];
  return { name, style, sections, images: [{ label: "正上方 3D 鳥瞰", image: birdseye }, ...views.map((view, i) => ({ label: caption(view, i), image: view.image }))] };
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, token => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[token]));

export function floorplanReportHtml(report) {
  const figures = report.images.filter(item => isRender(item.image)).map(({ label, image }) =>
    `<figure><img src="${image}" alt="${escapeHtml(label)}"><figcaption>${escapeHtml(label)}</figcaption></figure>`).join("");
  const sections = report.sections.map(({ title, entries }) => `<section><h2>${escapeHtml(title)}</h2><dl>${
    entries.map(([label, text]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(text)}</dd>`).join("")}</dl></section>`).join("");
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(report.name)}</title><style>
  body{max-width:850px;margin:2rem auto;padding:0 1.25rem;color:#222;font:16px/1.65 system-ui,sans-serif}
  h2{margin-top:1.5em}dt{font-weight:650}dd{margin:0 0 .75rem;white-space:pre-wrap}
  figure{margin:1rem 0;break-inside:avoid}img{display:block;max-width:100%;max-height:520px}
  @media print{body{margin:0}h2{break-after:avoid}}</style>
  <h1>${escapeHtml(report.name)}</h1><p>${escapeHtml(report.style)}</p>${sections}<h2>圖面與透視成果</h2>${figures}</html>`;
}
