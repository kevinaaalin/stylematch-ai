// Shared helpers for floor-plan image vs. PDF detection and GPU source-media filtering.

export function isPdfFile(file) {
  if (!file) return false;
  const type = String(file.type || "").toLowerCase();
  const name = String(file.name || "");
  return type === "application/pdf" || type === "application/x-pdf" || /\.pdf$/i.test(name);
}

export function isImageFile(file) {
  if (!file) return false;
  const type = String(file.type || "").toLowerCase();
  const name = String(file.name || "");
  return type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(name);
}

export function isPdfMediaUrl(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  return /^data:application\/(?:x-)?pdf(?:;[^,]*)?,/i.test(trimmed) || /\.pdf(?:$|[?#])/i.test(trimmed);
}

export function normalizeFloorPlanFile(file) {
  if (!file || !isPdfFile(file)) return file;
  if (String(file.type || "").toLowerCase() === "application/pdf") return file;
  return new File([file], file.name || "floorplan.pdf", {
    type: "application/pdf",
    lastModified: file.lastModified || Date.now(),
  });
}

// FloorPlanVisualizer Vertex route: images and PDFs (server renders PDF page 1 to PNG), deduplicated.
export function normalizeFloorPlanSourceMediaUrls(urls) {
  return [...new Set((Array.isArray(urls) ? urls : []).filter((url) => typeof url === "string" && url.trim()))];
}

export function normalizeImageSourceMediaUrls(urls) {
  return [...new Set((Array.isArray(urls) ? urls : []).filter((url) => Boolean(url) && !isPdfMediaUrl(url)))];
}
