import { spawnSync } from "node:child_process";
import { getStyleById, normalizeStyleId } from "../src/data/styleCatalog.js";

// Server-side prompt composition for the single-image interior render (interior-restyle-colab, SDXL).
// The client sends structured style/room plus optional free text; the English prompt is built here so a
// Chinese or emoji-only client prompt can no longer reach the sampler as the whole conditioning.

export const DEFAULT_NEGATIVE_PROMPT = "empty room, unfurnished, bare walls, vacant, no furniture, blurry, distorted, deformed architecture";
export const RENDER_MODES = Object.freeze(["furnish", "restyle"]);
export const DEFAULT_RENDER_MODE = "furnish";
// Backend bounds (vgpumcp interior-restyle-colab clip denoise schema: min 0.4, max 1.0).
export const DENOISE_BOUNDS = Object.freeze({ min: 0.4, max: 1.0 });
// Per-mode strength. furnish: calibrated on GPU sweeps mvwphfy8 / mvwqe9ub (sample living room). With the backend
// ControlNet defaults no denoise up to 0.85 added furniture; with depth 0.35 / end 0.5 and canny 0.15, denoise 0.80
// was the lowest clip that furnished the room (QA furnish 2/3) while keeping its geometry (2/3); 0.88+ re-laid walls.
// restyle keeps the backend defaults (0.55, depth 0.8 / end 0.8, canny 0.35 / end 0.5).
export const RENDER_STRENGTH = Object.freeze({
  furnish: Object.freeze({ denoise: 0.8, render: Object.freeze({ depth_strength: 0.35, depth_end: 0.5, canny_strength: 0.15 }) }),
  restyle: Object.freeze({ denoise: 0.55, render: Object.freeze({}) }),
});
// Normalized RMSE (0..1) between the normalized input and the output; below this the render is a near-copy.
// Measured: near-copies 0.079-0.087 (3 live runs + sweep clip at 0.55); furnished clip at 0.80 = 0.169.
export const LOW_CHANGE_RMSE_THRESHOLD = 0.12;

const ROOMS = Object.freeze({
  living_room: { name: "living room", terms: "sofa, coffee table, area rug, floor lamp, side table, wall art" },
  dining_room: { name: "dining room", terms: "dining table, dining chairs, pendant light, sideboard, area rug, wall art" },
  open_living_dining: { name: "open-plan living and dining room", terms: "sofa, coffee table, area rug, floor lamp, dining table with chairs, pendant light, wall art" },
  bedroom: { name: "bedroom", terms: "bed with headboard and layered bedding, nightstands, table lamps, area rug, wardrobe, wall art" },
  study: { name: "home study", terms: "desk, office chair, bookshelf, desk lamp, area rug, wall art" },
  kitchen: { name: "kitchen", terms: "kitchen cabinets, countertop, kitchen island with bar stools, pendant lights, open shelving" },
  bathroom: { name: "bathroom", terms: "vanity with sink, framed mirror, towels, storage cabinet, potted plant" },
  office: { name: "office", terms: "desks, office chairs, storage shelving, meeting table, potted plants" },
  commercial: { name: "commercial interior", terms: "display shelving, lounge seating, service counter, feature lighting, potted plants" },
  reception_retail: { name: "reception and retail store", terms: "reception desk, lounge seating, display shelves, feature lighting, potted plants" },
  room: { name: "room", terms: "furniture, area rug, floor lamp, wall art" },
});
const ROOM_ALIASES = new Map(Object.entries({
  "客廳": "living_room", "餐廳": "dining_room", "客餐廳（開放式）": "open_living_dining", "客餐廳": "open_living_dining",
  "主臥室": "bedroom", "次臥室": "bedroom", "臥室": "bedroom", "書房": "study", "廚房": "kitchen", "衛浴": "bathroom",
  "辦公室": "office", "商業空間": "commercial", "接待／門市": "reception_retail", "其他": "room",
}));

export function normalizeRoomKey(value) {
  const raw = String(value || "").trim();
  if (!raw) return "living_room";
  if (Object.hasOwn(ROOMS, raw)) return raw;
  return ROOM_ALIASES.get(raw) || "room";
}

/** Remove emoji, pictographs, variation selectors and joiners; collapse the whitespace they leave. */
export function stripEmoji(value) {
  return String(value || "")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}]/gu, " ")
    .replace(/\s{2,}/gu, " ")
    .trim();
}

// Staging (inpaint) repaints the masked floor area, so any wording that asks to keep the existing floor fights the
// mask and the backend replaces the floor material anyway (vgpumcp V3: "existing tile floor" clips scored lower).
const FLOOR_PRESERVATION_PATTERNS = [
  /\b(?:on\s+)?(?:the\s+)?(?:existing|original|current)\s+(?:[a-z-]+\s+){0,3}(?:floor(?:ing)?|tiles?)\b/giu,
  /\b(?:keep|preserve|retain)(?:ing)?\s+(?:the\s+)?(?:[a-z-]+\s+){0,3}(?:floor(?:ing)?|tiles?)\b/giu,
  /(?:保留|維持|沿用)(?:原有|原本|現有|既有)?(?:的)?(?:地板|地磚|磁磚|木地板|地坪)/gu,
  /(?:原有|原本|現有|既有)(?:的)?(?:地板|地磚|磁磚|木地板|地坪)/gu,
];

/** Remove floor-preservation phrases (staging only); collapse the separators they leave. */
export function stripFloorPreservation(value) {
  let text = String(value || "");
  for (const pattern of FLOOR_PRESERVATION_PATTERNS) text = text.replace(pattern, " ");
  return text.replace(/\s*([,，、;；])(?:\s*[,，、;；])+/gu, "$1").replace(/^[\s,，、;；]+|[\s,，、;；]+$/gu, "").replace(/\s{2,}/gu, " ").trim();
}

export function normalizeRenderMode(value) {
  return RENDER_MODES.includes(value) ? value : DEFAULT_RENDER_MODE;
}

/**
 * English prompt from the style catalog plus room furnishing terms; free text is a suffix only.
 * Returns the unfiltered prompt; the adapter still applies the protected-lighting filter.
 */
export function buildRenderPrompt({ style_id, room, free_text, negative_prompt, mode, staging = false } = {}) {
  const styleId = normalizeStyleId(style_id);
  const style = getStyleById(styleId);
  const roomKey = normalizeRoomKey(room);
  const roomSpec = ROOMS[roomKey];
  const renderMode = staging ? "furnish" : normalizeRenderMode(mode);
  // Staging (vgpumcp interior-staging-colab validation): name every furnishing item; never ask to keep the floor.
  const lead = staging
    ? `photorealistic interior photograph, a furnished ${style.prompt} ${roomSpec.name} with ${roomSpec.terms}, styled decor`
    : renderMode === "furnish"
      ? `photorealistic interior photograph, fully furnished ${style.prompt}, ${roomSpec.name}, ${roomSpec.terms}, styled decor`
      : `photorealistic interior photograph, ${style.prompt}, ${roomSpec.name}, restyled furniture, finishes and decor, ${roomSpec.terms}`;
  const suffix = staging ? stripFloorPreservation(stripEmoji(free_text)) : stripEmoji(free_text);
  const extraNegative = stripEmoji(negative_prompt);
  return {
    style_id: styleId,
    room_key: roomKey,
    mode: renderMode,
    prompt: suffix ? `${lead}, ${suffix}` : lead,
    negative_prompt: extraNegative ? `${DEFAULT_NEGATIVE_PROMPT}, ${extraNegative}` : DEFAULT_NEGATIVE_PROMPT,
  };
}

/** Server-chosen denoise and ControlNet schedule for a mode, clamped to the backend bounds. */
export function selectRenderStrength(mode) {
  const chosen = RENDER_STRENGTH[normalizeRenderMode(mode)];
  const denoise = Math.min(DENOISE_BOUNDS.max, Math.max(DENOISE_BOUNDS.min, chosen.denoise));
  return { denoise, render: { ...chosen.render } };
}

/**
 * Normalized RMSE between two images with ImageMagick `compare` (IM6 exits 1 when the images differ).
 * The output is resized to the input canvas first when the sizes differ. Returns null when unmeasurable.
 */
export function measureChangeRmse({ inputPath, outputPath, probePath, compareCommand = "compare", convertCommand = "convert", identifyCommand = "identify" }) {
  const size = (path) => {
    const r = spawnSync(identifyCommand, ["-format", "%w %h", `${path}[0]`], { encoding: "utf8", timeout: 30000 });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  const inputSize = size(inputPath);
  const outputSize = size(outputPath);
  if (!inputSize || !outputSize) return null;
  let candidate = outputPath;
  if (inputSize !== outputSize) {
    const [w, h] = inputSize.split(" ");
    const resized = spawnSync(convertCommand, [`${outputPath}[0]`, "-resize", `${w}x${h}!`, `PNG24:${probePath}`], { encoding: "utf8", timeout: 60000 });
    if (resized.status !== 0) return null;
    candidate = probePath;
  }
  const r = spawnSync(compareCommand, ["-metric", "RMSE", inputPath, candidate, "null:"], { encoding: "utf8", timeout: 60000 });
  if (r.error || (r.status !== 0 && r.status !== 1)) return null;
  const match = String(r.stderr || "").match(/\(([0-9.eE+-]+)\)/u);
  const value = match ? Number(match[1]) : NaN;
  return Number.isFinite(value) ? value : null;
}
