// Vertex AI Gemini multimodal image provider (FloorPlanVisualizer 2D floor plan -> top-down 1:1 / 3D cutaway / room view).
// Contract: POST {endpoint}/...:generateContent with responseModalities ["TEXT","IMAGE"] and the source floor plan as inlineData.
// Auth: google-auth-library (ADC / service-account keyFile) or a static VERTEX_ACCESS_TOKEN override. Tokens are never logged.
import { closestAspectRatio, extractImage } from "./gemini-image-provider.mjs";

export const VERTEX_DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image";
export const VERTEX_DEFAULT_LOCATION = "global";
export const DEFAULT_FLOORPLAN_OUTPUT_TYPE = "floorplan_topdown";
export const VERTEX_FLOORPLAN_OUTPUT_TYPES = Object.freeze(["floorplan_topdown", "floorplan_birdseye", "floorplan_room_view"]);
export const FLOORPLAN_OUTPUT_TYPES = VERTEX_FLOORPLAN_OUTPUT_TYPES;
const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

export function vertexGeminiConfig(env = process.env) {
  return {
    projectId: String(env.VERTEX_PROJECT_ID || env.VERTEX_PROJECT || "").trim(),
    location: String(env.VERTEX_LOCATION || VERTEX_DEFAULT_LOCATION).trim() || VERTEX_DEFAULT_LOCATION,
    model: String(env.VERTEX_IMAGE_MODEL || VERTEX_DEFAULT_IMAGE_MODEL).trim() || VERTEX_DEFAULT_IMAGE_MODEL,
    keyFile: String(env.VERTEX_SA_JSON || env.GOOGLE_APPLICATION_CREDENTIALS || "").trim() || null,
    accessToken: String(env.VERTEX_ACCESS_TOKEN || "").trim() || null,
    // Test/proxy override for the API origin only (e.g. a local fake server); production leaves it unset.
    baseUrl: String(env.VERTEX_API_BASE_URL || "").trim().replace(/\/+$/, "") || null,
  };
}

/** Configured = a project id plus some credential source (static token, key file, or ADC explicitly enabled). */
export function isVertexGeminiConfigured(env = process.env) {
  const config = vertexGeminiConfig(env);
  if (!config.projectId) return false;
  return Boolean(config.accessToken || config.keyFile || String(env.VERTEX_USE_ADC || "").trim() === "1");
}

const clean = (value, max = 400) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Dedicated floor-plan prompts (`floorplan_topdown` prioritized #1 default for 1:1 CAD alignment). */
export function buildFloorplanVertexPrompt(outputType = DEFAULT_FLOORPLAN_OUTPUT_TYPE, { userPrompt = "", operation = {} } = {}) {
  const style = clean(operation.style, 80);
  const notes = clean(userPrompt, 800);
  if (outputType === "floorplan_room_view") {
    const cam = operation.camera_point && typeof operation.camera_point === "object" ? operation.camera_point : null;
    const camText = cam ? `The camera stands at about ${Number(cam.x) || 50}% from the left and ${Number(cam.y) || 50}% from the top of the floor plan` : "The camera stands inside the main living area of the floor plan";
    const dir = Number.isFinite(Number(operation.direction)) ? `, facing ${Number(operation.direction)} degrees (0 = up on the plan, clockwise)` : "";
    const fov = Number.isFinite(Number(operation.fov)) ? ` with a ${Number(operation.fov)}-degree horizontal field of view` : "";
    return [
      "Using the attached image as the authoritative layout reference (a 2D architectural floor plan, or a colored plan rendering derived from it),",
      "render one photorealistic eye-level interior perspective photograph of a single room at about 1.5 m camera height.",
      `${camText}${dir}${fov}.`,
      "Strictly respect the wall positions, door and window openings, room proportions and furniture placement implied by the plan visible from that viewpoint.",
      style ? `Interior design style: ${style}.` : "",
      "Realistic materials, natural daylight through the windows, balanced soft shadows, believable furniture scale.",
      "Absolutely no text, labels, dimensions, arrows, gridlines, watermarks or annotation artifacts anywhere in the image.",
      notes ? `Design notes from the client: ${notes}` : "",
    ].filter(Boolean).join(" ");
  }
  const area = clean(operation.area, 40);
  const height = clean(operation.height, 40);
  const beams = clean(operation.beam_notes, 200);
  if (outputType === "floorplan_birdseye") {
    return [
      "Convert the attached 2D architectural floor plan into one photorealistic 3D top-down cutaway architectural rendering (dollhouse visualization), viewed from a high three-quarter overhead angle with the roof and ceiling removed.",
      "Strictly preserve every room partition, wall, door, window opening and furniture position exactly as drawn on the uploaded floor plan; do not add, remove or move rooms.",
      "Completely remove ALL Chinese and English text labels, room names, dimensions, dimension lines, gridlines, north arrows, legends and title blocks — the output must contain no text at all.",
      `Extrude the walls into clean cutaway walls of uniform height${height ? ` (ceiling height about ${height})` : ""}, with crisp white wall tops.`,
      "Render realistic flooring, furniture, kitchen cabinetry and bathroom fixtures with physically plausible materials, soft natural sunlight and gentle shadows, on a warm neutral backdrop.",
      style ? `Interior design style: ${style}.` : "",
      area ? `Approximate floor area: ${area}.` : "",
      beams ? `Structural beam notes: ${beams}.` : "",
      notes ? `Design notes from the client: ${notes}` : "",
    ].filter(Boolean).join(" ");
  }
  // Priority #1 / default: floorplan_topdown — strict 90° orthographic top-down 1:1 CAD-aligned colored plan.
  return [
    "Convert the attached 2D CAD architectural floor plan into one photorealistic, strictly 90-degree vertical top-down orthographic colored architectural floor plan (true 0-degree overhead plan projection).",
    "The virtual camera must be directly overhead looking straight down at exact 90 degrees vertical (0-degree tilt, ZERO isometric angle, ZERO three-quarter angle, ZERO 3D perspective slant, ZERO foreshortening, ZERO rotation, ZERO mirroring).",
    "Maintain strict 1:1 geometric alignment with the input 2D CAD floor plan: preserve the exact exterior wall outline, every interior partition wall, wall thickness, doorway and door-swing position, window span, balcony, kitchen cabinetry, bathroom fixtures, and furniture layout at the exact same relative coordinates, proportions, and scale so the colored floor plan aligns 1:1 when overlaid on the original CAD drawing; do not add, remove, resize, shift, or rotate any room or structural element.",
    "Completely remove ALL CAD text labels, Chinese and English room names, dimensions, dimension lines, arrows, gridlines, borders, legends, and any right-hand or margin title block — the output must contain no text at all.",
    "Replace monochrome CAD linework inside rooms with crisp solid filled cut walls and realistic top-down architectural finishes and materials (wood flooring, tiles, rugs, sofas, beds, dining tables, cabinetry, kitchen and bath fixtures) with subtle top-down ambient occlusion depth shadows directly beneath elements (no skewed perspective cast shadows), and place the floorplan footprint on a clean neutral light background.",
    style ? `Interior design style: ${style}.` : "",
    area ? `Approximate floor area: ${area}.` : "",
    height ? `Ceiling height reference: ${height}.` : "",
    beams ? `Structural beam notes: ${beams}.` : "",
    notes ? `Design notes from the client: ${notes}` : "",
  ].filter(Boolean).join(" ");
}

export const buildFloorplanImagePrompt = buildFloorplanVertexPrompt;

export function vertexGenerateContentUrl({ projectId, location = VERTEX_DEFAULT_LOCATION, model = VERTEX_DEFAULT_IMAGE_MODEL, baseUrl = null }) {
  const host = baseUrl ? baseUrl : location === "global" ? "https://aiplatform.googleapis.com" : `https://${location}-aiplatform.googleapis.com`;
  return `${host}/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
}

async function defaultGetAccessToken(config) {
  if (config.accessToken) return config.accessToken;
  const { GoogleAuth } = await import("google-auth-library");
  const auth = new GoogleAuth({ scopes: [CLOUD_PLATFORM_SCOPE], ...(config.keyFile ? { keyFile: config.keyFile } : {}) });
  const client = await auth.getClient();
  const result = await client.getAccessToken();
  const token = typeof result === "string" ? result : result?.token;
  if (!token) throw Object.assign(new Error("Vertex AI access token is unavailable."), { code: "VERTEX_AUTH_FAILED", status: 503 });
  return token;
}

const vertexError = (message, code, status) => Object.assign(new Error(message), { code, status });

export async function generateVertexGeminiImage(options = {}, deps = {}) {
  const config = { ...vertexGeminiConfig(deps.env || process.env), ...(options.config || {}) };
  if (!config.projectId) throw vertexError("Vertex AI Gemini image provider is not configured.", "VERTEX_IMAGE_NOT_CONFIGURED", 503);
  if (!options.prompt) throw vertexError("prompt is required.", "VERTEX_PROMPT_REQUIRED", 400);
  const sourceImages = Array.isArray(options.sourceImages) ? options.sourceImages : [];
  const parts = [{ text: options.prompt }];
  for (const image of sourceImages) {
    const data = image.base64 || (Buffer.isBuffer(image.bytes) ? image.bytes.toString("base64") : null);
    if (!data) continue;
    parts.push({ inlineData: { mimeType: image.mimeType || "image/png", data } });
  }
  const body = {
    contents: [{ role: "user", parts }],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: closestAspectRatio(options.width || 1024, options.height || 1024) } },
  };
  let token;
  try {
    token = await (deps.getAccessToken || defaultGetAccessToken)(config);
  } catch (error) {
    throw vertexError(`Vertex AI authentication failed: ${String(error?.message || "unknown").slice(0, 200)}`, "VERTEX_AUTH_FAILED", 503);
  }
  const url = vertexGenerateContentUrl(config);
  const response = await (deps.fetch || fetch)(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Number(options.timeoutMs) || 180000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw vertexError(payload?.error?.message || `Vertex AI image request failed (${response.status}).`, "VERTEX_IMAGE_REQUEST_FAILED", response.status >= 500 ? 502 : response.status);
  }
  const candidate = payload?.candidates?.[0] || {};
  const finishReason = candidate.finishReason || null;
  const textResponse = (candidate.content?.parts || []).map((part) => part?.text).filter((t) => typeof t === "string" && t).join("\n").slice(0, 2000) || null;
  let image;
  try {
    image = extractImage(payload);
  } catch {
    throw vertexError(`Vertex AI did not return an image${finishReason ? ` (finishReason=${finishReason})` : ""}.`, "VERTEX_IMAGE_MISSING", 502);
  }
  const usage = payload?.usageMetadata || {};
  return {
    bytes: image.bytes,
    mimeType: image.mimeType,
    model: config.model,
    location: config.location,
    usage: {
      input_tokens: Number(usage.promptTokenCount) || 0,
      output_tokens: Number(usage.candidatesTokenCount) || 0,
      total_tokens: Number(usage.totalTokenCount) || 0,
    },
    finishReason,
    textResponse,
  };
}
