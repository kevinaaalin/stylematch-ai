export const GEMINI_IMAGE_MODELS = Object.freeze({ standard: "gemini-3.1-flash-image", high: "gemini-3-pro-image" });
export const GEMINI_FLOORPLAN_DEFAULT_MODEL = "gemini-2.5-flash-image";

export function selectGeminiImageModel(quality = "standard", config = {}) {
  return ["high", "professional", "ultra"].includes(String(quality).toLowerCase())
    ? (config.highModel || GEMINI_IMAGE_MODELS.high)
    : (config.defaultModel || GEMINI_IMAGE_MODELS.standard);
}

export const closestAspectRatio = (width, height) => [[1, 1], [4, 3], [3, 4], [16, 9], [9, 16], [3, 2], [2, 3], [21, 9]]
  .reduce((best, item) => Math.abs(item[0] / item[1] - width / height) < Math.abs(best[0] / best[1] - width / height) ? item : best).join(":");

export function extractImage(payload) {
  const direct = (payload?.outputs || []).find((item) => item?.type === "image" && item?.data);
  const parts = payload?.candidates?.flatMap((candidate) => candidate?.content?.parts || []) || [];
  const inline = parts.find((part) => part?.inlineData?.data || part?.inline_data?.data);
  const data = direct?.data || inline?.inlineData?.data || inline?.inline_data?.data;
  if (!data) throw Object.assign(new Error("Gemini did not return an image."), { code: "GEMINI_IMAGE_MISSING" });
  return { bytes: Buffer.from(data, "base64"), mimeType: inline?.inlineData?.mimeType || inline?.inline_data?.mime_type || "image/png" };
}

export async function generateGeminiImage(options, dependencies = {}) {
  const apiKey = options.apiKey || process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) throw Object.assign(new Error("Google Gemini Image is not configured."), { code: "GOOGLE_IMAGE_PROVIDER_NOT_CONFIGURED" });
  const model = selectGeminiImageModel(options.quality, options);
  const input = [{ type: "text", text: options.prompt }];
  for (const source of options.sourceImages || []) input.push({ type: "image", mime_type: source.mimeType, data: source.data.toString("base64") });
  const body = { model, input, response_format: { type: "image", mime_type: options.mimeType || "image/png", aspect_ratio: closestAspectRatio(options.width || 1024, options.height || 1024), image_size: Math.max(options.width || 1024, options.height || 1024) > 1536 ? "2K" : "1K" } };
  const response = await (dependencies.fetch || fetch)(`${options.baseUrl || "https://generativelanguage.googleapis.com/v1beta"}/interactions`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload?.error?.message || `Gemini image request failed (${response.status}).`), { code: "GEMINI_IMAGE_REQUEST_FAILED", status: response.status });
  return { ...extractImage(payload), provider: "google_gemini", model, synthid: true, requestContract: "gemini-interactions-single-image-v1" };
}

export async function generateGeminiImageBatch(options, dependencies = {}) {
  const results = [];
  for (let index = 0; index < Math.max(1, Number(options.count) || 1); index += 1) results.push(await generateGeminiImage({ ...options, prompt: typeof options.prompt === "function" ? options.prompt(index) : options.prompt }, dependencies));
  return results;
}

/** Resolve configuration for the direct Google Gemini API (`generativelanguage.googleapis.com`) floorplan route. */
export function geminiFloorplanConfig(env = process.env) {
  return {
    apiKey: String(env.FLOORPLAN_GEMINI_API_KEY || env.GEMINI_API_KEY || "").trim() || null,
    model: String(env.FLOORPLAN_GEMINI_MODEL || env.GEMINI_IMAGE_MODEL || GEMINI_FLOORPLAN_DEFAULT_MODEL).trim() || GEMINI_FLOORPLAN_DEFAULT_MODEL,
    baseUrl: String(env.GEMINI_API_BASE_URL || "").trim().replace(/\/+$/, "") || null,
  };
}

export function isGeminiFloorplanConfigured(env = process.env) {
  return Boolean(geminiFloorplanConfig(env).apiKey);
}

export function geminiGenerateContentUrl({ model = GEMINI_FLOORPLAN_DEFAULT_MODEL, baseUrl = null } = {}) {
  const originOrPrefix = String(baseUrl || "https://generativelanguage.googleapis.com").trim().replace(/\/+$/, "");
  const v1betaPrefix = originOrPrefix.endsWith("/v1beta") ? originOrPrefix : `${originOrPrefix}/v1beta`;
  return `${v1betaPrefix}/models/${encodeURIComponent(model)}:generateContent`;
}

function sanitizeGeminiMessage(message, apiKey) {
  let text = String(message || "unknown").slice(0, 400);
  if (apiKey) text = text.split(apiKey).join("[REDACTED]");
  return text;
}

const geminiContentError = (message, code, status) => Object.assign(new Error(message), { code, status });

/**
 * Call Google Gemini API `:generateContent` directly with `x-goog-api-key` for multimodal image generation
 * (e.g. FloorPlanVisualizer 2D floor plan -> top-down 1:1 / 3D cutaway / room view). Never logs or echoes the API key.
 */
export async function generateGeminiContentImage(options = {}, deps = {}) {
  const envConfig = geminiFloorplanConfig(deps.env || process.env);
  const config = {
    ...envConfig,
    ...(options.config || {}),
    ...(options.apiKey !== undefined ? { apiKey: String(options.apiKey || "").trim() || null } : {}),
    ...(options.model ? { model: String(options.model).trim() } : {}),
    ...(options.baseUrl !== undefined ? { baseUrl: String(options.baseUrl || "").trim().replace(/\/+$/, "") || null } : {}),
  };
  if (!config.apiKey) {
    throw geminiContentError("Floorplan Gemini API key is not configured.", "FLOORPLAN_IMAGE_NOT_CONFIGURED", 503);
  }
  if (!options.prompt) {
    throw geminiContentError("prompt is required.", "GEMINI_PROMPT_REQUIRED", 400);
  }
  const sourceImages = Array.isArray(options.sourceImages) ? options.sourceImages : [];
  const parts = [{ text: options.prompt }];
  for (const image of sourceImages) {
    const data = image.base64 || (Buffer.isBuffer(image.bytes) ? image.bytes.toString("base64") : null);
    if (!data) continue;
    parts.push({ inlineData: { mimeType: image.mimeType || "image/png", data } });
  }
  const body = {
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: { aspectRatio: closestAspectRatio(options.width || 1024, options.height || 1024) },
    },
  };
  const url = geminiGenerateContentUrl(config);
  let response;
  try {
    response = await (deps.fetch || fetch)(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Number(options.timeoutMs) || 180000),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError" || /timed?\s*out/i.test(String(error?.message || ""))) {
      throw geminiContentError("Gemini API image request timed out.", "GEMINI_IMAGE_TIMEOUT", 504);
    }
    throw geminiContentError(
      `Gemini API image request failed: ${sanitizeGeminiMessage(error?.message, config.apiKey)}`,
      "GEMINI_IMAGE_UPSTREAM_ERROR",
      502,
    );
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const upstreamMsg = sanitizeGeminiMessage(
      payload?.error?.message || `Gemini API image request failed (${response.status}).`,
      config.apiKey,
    );
    throw geminiContentError(upstreamMsg, "GEMINI_IMAGE_UPSTREAM_ERROR", response.status >= 500 ? 502 : response.status);
  }
  const candidate = payload?.candidates?.[0] || {};
  const finishReason = candidate.finishReason || null;
  const textResponse = (candidate.content?.parts || []).map((part) => part?.text).filter((t) => typeof t === "string" && t).join("\n").slice(0, 2000) || null;
  let image;
  try {
    image = extractImage(payload);
  } catch {
    throw geminiContentError(
      `Gemini API did not return an image${finishReason ? ` (finishReason=${finishReason})` : ""}.`,
      "GEMINI_IMAGE_NO_IMAGE",
      502,
    );
  }
  const usage = payload?.usageMetadata || {};
  const inputTokens = Number(usage.promptTokenCount) || 0;
  const outputTokens = Number(usage.candidatesTokenCount) || 0;
  const totalTokens = Number(usage.totalTokenCount) || (inputTokens + outputTokens);
  return {
    bytes: image.bytes,
    mimeType: image.mimeType,
    provider: "gemini-api",
    model: config.model,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
    },
    finishReason,
    textResponse,
  };
}
