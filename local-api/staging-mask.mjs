import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

// Mask-based virtual staging (vgpumcp interior-staging-colab, graph_kind image_inpaint).
// The suggested mask is a CPU heuristic: a "lower room" band below the detected floor/wall boundary. No model, no GPU.
// The user sees and edits it before submit; the server only canonicalizes and validates the bytes the user approved.

export const STAGING_BACKEND = "interior-staging-colab";
export const STAGING_ENABLED_ENV = "STYLEMATCH_STAGING_ENABLED";
// vgpumcp contract (proposal rev 2): white (>=128) = repaint, coverage 1-90 %, same canvas as the normalized reference.
export const MASK_COVERAGE_BOUNDS = Object.freeze({ min: 0.01, max: 0.9 });
export const SDXL_INPAINT_MASK_COVERAGE_BOUNDS = Object.freeze({ min: 0.01, max: 0.99 });
export const MASK_WHITE_LEVEL = 128;
// Detection works on a reduced copy; the band is where a floor/wall boundary sits in an eye-level room photo.
const ANALYSIS_WIDTH = 160;
const FLOOR_SEARCH_BAND = Object.freeze({ top: 0.45, bottom: 0.88 });
const FLOOR_FALLBACK_Y = 0.62;
const MIN_EDGE_CONFIDENCE = 1.4;
// Furniture stands on the floor and rises above the contact line, so the band starts a little above the boundary.
// vgpumcp V3: a 50 % mask (floor + tall wall band) let the model add architecture; keep the wall band low and modest.
// 0.05 puts the 5871d1d3 sample at ~38 % coverage. Glass, windows and doors are NOT excluded: users paint them in/out.
export const FURNITURE_LIFT = 0.05;
const MASK_TOP_BOUNDS = Object.freeze({ min: 0.3, max: 0.8 });
// Proposal rev 2 defaults; the live descriptor's render_params bounds always win (resolveStagingRender).
export const STAGING_RENDER_DEFAULTS = Object.freeze({ grow_mask_px: 8, feather_px: 16 });
// vgpumcp V1-V3 validation (3 runs, 11 clips): denoise 0.8 adds almost no furniture, 1.0 furnishes; longest run 292 s.
export const STAGING_DENOISE = 1.0;
export const STAGING_EXEC_TIMEOUT_SECONDS = 600;
// Offline calibration on vgpumcp V1-V3 (9 clips, sample 5871d1d3, in-mask RMSE): denoise 0.8 clips that added almost no
// furniture 0.077 / 0.116; furnished denoise 1.0 clips 0.157-0.223 (own masks), 0.143-0.228 (our suggested mask).
// 0.13 sits between the two groups. One room and one style: recalibrate once more rooms have run.
export const STAGING_LOW_CHANGE_RMSE_THRESHOLD = 0.13;

function maskError(message, code, status = 422, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

function run(command, args, { input, timeout = 60000 } = {}) {
  return spawnSync(command, args, { input, timeout, maxBuffer: 64 * 1024 * 1024 });
}

function imageSize(path, identifyCommand) {
  const r = spawnSync(identifyCommand, ["-format", "%w %h", `${path}[0]`], { encoding: "utf8", timeout: 30000 });
  if (r.error || r.status !== 0) return null;
  const [w, h] = r.stdout.trim().split(/\s+/u).map(Number);
  return Number.isInteger(w) && Number.isInteger(h) ? { width: w, height: h } : null;
}

/** 8-bit grey samples of an image, optionally resized (exact size, aspect not kept). */
export function readGreyRaw(path, { width, height, convertCommand = "convert" } = {}) {
  const args = [`${path}[0]`, "-alpha", "off", "-colorspace", "Gray"];
  if (width && height) args.push("-resize", `${width}x${height}!`);
  args.push("-depth", "8", "gray:-");
  const r = run(convertCommand, args);
  if (r.error || r.status !== 0) throw maskError("Image samples could not be read.", "VIDEO_MASK_UNREADABLE", 422, { stderr: String(r.stderr || r.error?.message || "").slice(0, 300) });
  return r.stdout;
}

/**
 * Row-wise horizontal-edge energy in the search band; the strongest row is the floor/wall boundary.
 * Returns a fraction of the height. A weak peak (no clear boundary) falls back to a fixed eye-level estimate.
 */
export function detectFloorLine(grey, width, height) {
  if (!grey || grey.length !== width * height || height < 8) throw maskError("Grey samples do not match the stated size.", "VIDEO_MASK_UNREADABLE");
  const energy = new Float64Array(height);
  for (let y = 1; y < height - 1; y += 1) {
    let sum = 0;
    const up = (y - 1) * width;
    const down = (y + 1) * width;
    for (let x = 0; x < width; x += 1) sum += Math.abs(grey[down + x] - grey[up + x]);
    energy[y] = sum / width;
  }
  const smooth = new Float64Array(height);
  for (let y = 1; y < height - 1; y += 1) smooth[y] = (energy[y - 1] + energy[y] + energy[y + 1]) / 3;
  const from = Math.max(1, Math.floor(height * FLOOR_SEARCH_BAND.top));
  const to = Math.min(height - 2, Math.ceil(height * FLOOR_SEARCH_BAND.bottom));
  let bestY = -1;
  let best = -1;
  const band = [];
  for (let y = from; y <= to; y += 1) {
    band.push(smooth[y]);
    if (smooth[y] > best) { best = smooth[y]; bestY = y; }
  }
  band.sort((a, b) => a - b);
  const median = band.length ? band[Math.floor(band.length / 2)] : 0;
  const confidence = median > 0 ? best / median : (best > 0 ? Infinity : 0);
  if (bestY < 0 || !(confidence >= MIN_EDGE_CONFIDENCE)) {
    return { floor_y: FLOOR_FALLBACK_Y, confidence: Number.isFinite(confidence) ? Math.round(confidence * 100) / 100 : null, method: "fallback_eye_level" };
  }
  return { floor_y: Math.round((bestY / (height - 1)) * 1000) / 1000, confidence: Number.isFinite(confidence) ? Math.round(confidence * 100) / 100 : null, method: "edge_profile" };
}

/** Mask top (fraction of height) for a floor line: lifted by the furniture height and kept inside the legal band. */
export function maskTopForFloor(floorY) {
  return Math.round(Math.min(MASK_TOP_BOUNDS.max, Math.max(MASK_TOP_BOUNDS.min, floorY - FURNITURE_LIFT)) * 1000) / 1000;
}

/** Binary grey samples: white from the top line (fraction of height) to the bottom edge, black above. */
export function maskFromTopLine(width, height, topFraction) {
  const raw = Buffer.alloc(width * height, 0);
  const startRow = Math.min(height, Math.max(0, Math.round(topFraction * height)));
  raw.fill(255, startRow * width);
  return raw;
}

export function maskCoverage(raw) {
  let white = 0;
  for (let i = 0; i < raw.length; i += 1) if (raw[i] >= MASK_WHITE_LEVEL) white += 1;
  return raw.length ? white / raw.length : 0;
}

/** 8-bit greyscale PNG (colour type 0, no alpha), the only form vgpumcp guarantees to accept. */
export function encodeGreyPng(raw, width, height, { convertCommand = "convert" } = {}) {
  const r = run(convertCommand, ["-size", `${width}x${height}`, "-depth", "8", "gray:-", "-define", "png:color-type=0", "-define", "png:bit-depth=8", "PNG:-"], { input: raw });
  if (r.error || r.status !== 0 || !r.stdout?.length) throw maskError("Mask PNG could not be encoded.", "VIDEO_MASK_ENCODE_FAILED", 500, { stderr: String(r.stderr || r.error?.message || "").slice(0, 300) });
  return r.stdout;
}

/** Suggested lower-room mask for a normalized reference photo (CPU only). */
export function suggestFloorMask({ referencePath, convertCommand = "convert", identifyCommand = "identify" }) {
  const size = imageSize(referencePath, identifyCommand);
  if (!size) throw maskError("Reference image could not be read.", "VIDEO_MASK_UNREADABLE");
  const analysisHeight = Math.max(8, Math.round((ANALYSIS_WIDTH * size.height) / size.width));
  const grey = readGreyRaw(referencePath, { width: ANALYSIS_WIDTH, height: analysisHeight, convertCommand });
  const floor = detectFloorLine(grey, ANALYSIS_WIDTH, analysisHeight);
  const top = maskTopForFloor(floor.floor_y);
  const raw = maskFromTopLine(size.width, size.height, top);
  const png = encodeGreyPng(raw, size.width, size.height, { convertCommand });
  return {
    canvas: size,
    floor_y: floor.floor_y,
    mask_top_y: top,
    furniture_lift: FURNITURE_LIFT,
    confidence: floor.confidence,
    method: floor.method,
    coverage: Math.round(maskCoverage(raw) * 10000) / 10000,
    coverage_bounds: MASK_COVERAGE_BOUNDS,
    mask_png: png,
    mask_sha256: createHash("sha256").update(png).digest("hex"),
  };
}

/**
 * Re-encode a user-edited mask (any PNG/WebP from a browser canvas) as 8-bit greyscale and check the vgpumcp contract:
 * same canvas as the normalized reference (no resize), coverage of pixels >= 128 within 1-90 %.
 */
export function canonicalizeMask({ sourcePath, outputPath, expectedWidth, expectedHeight, convertCommand = "convert", identifyCommand = "identify" }) {
  const size = imageSize(sourcePath, identifyCommand);
  if (!size) throw maskError("Mask image could not be read.", "VIDEO_MASK_UNREADABLE");
  if (size.width !== expectedWidth || size.height !== expectedHeight) {
    throw maskError("Mask size must equal the normalized reference canvas.", "VIDEO_MASK_CANVAS_MISMATCH", 422, { mask: size, canvas: { width: expectedWidth, height: expectedHeight } });
  }
  // Transparent pixels count as "keep": flatten on black before dropping alpha.
  const r = run(convertCommand, [`${sourcePath}[0]`, "-background", "black", "-alpha", "remove", "-alpha", "off", "-colorspace", "Gray", "-depth", "8", "-define", "png:color-type=0", "-define", "png:bit-depth=8", `PNG:${outputPath}`]);
  if (r.error || r.status !== 0) throw maskError("Mask image could not be converted.", "VIDEO_MASK_UNREADABLE", 422, { stderr: String(r.stderr || r.error?.message || "").slice(0, 300) });
  const coverage = maskCoverage(readGreyRaw(outputPath, { convertCommand }));
  if (coverage < MASK_COVERAGE_BOUNDS.min || coverage > MASK_COVERAGE_BOUNDS.max) {
    throw maskError("Mask coverage must be between 1 % and 90 % of the photo.", "VIDEO_MASK_COVERAGE_OUT_OF_RANGE", 422, { coverage, bounds: MASK_COVERAGE_BOUNDS });
  }
  return { width: size.width, height: size.height, coverage: Math.round(coverage * 10000) / 10000, sha256: createHash("sha256").update(readFileSync(outputPath)).digest("hex") };
}

/**
 * Re-encode a mask (either opaque 8-bit greyscale/RGB or a transparent browser brush overlay such as FloorPlanVisualizer's
 * red stroke canvas) as a binary non-interlaced 8-bit greyscale PNG (colour type 0, white=255 repaint, black=0 preserve)
 * matching the normalized target dimensions, enforcing `coverageBounds` (default 1-99 % for `sdxl-inpaint-colab`).
 */
export function canonicalizeInpaintMask({
  sourcePath,
  outputPath,
  expectedWidth,
  expectedHeight,
  allowResize = true,
  coverageBounds = SDXL_INPAINT_MASK_COVERAGE_BOUNDS,
  convertCommand = "convert",
  identifyCommand = "identify",
}) {
  const size = imageSize(sourcePath, identifyCommand);
  if (!size) throw maskError("Mask image could not be read.", "VIDEO_MASK_UNREADABLE");
  const needsResize = size.width !== expectedWidth || size.height !== expectedHeight;
  if (needsResize && !allowResize) {
    throw maskError("Mask size must equal the normalized reference canvas.", "VIDEO_MASK_CANVAS_MISMATCH", 422, { mask: size, canvas: { width: expectedWidth, height: expectedHeight } });
  }
  const rgbaArgs = [
    `${sourcePath}[0]`,
    "-auto-orient",
    "-alpha", "on",
    "-colorspace", "sRGB",
    ...(needsResize ? ["-filter", "Point", "-resize", `${expectedWidth}x${expectedHeight}!`] : []),
    "-depth", "8",
    "rgba:-",
  ];
  const rgbaRes = run(convertCommand, rgbaArgs);
  const pixelCount = expectedWidth * expectedHeight;
  if (rgbaRes.error || rgbaRes.status !== 0 || !rgbaRes.stdout || rgbaRes.stdout.length !== pixelCount * 4) {
    throw maskError("Mask image could not be decoded.", "VIDEO_MASK_UNREADABLE", 422, {
      stderr: String(rgbaRes.stderr || rgbaRes.error?.message || "").slice(0, 300),
    });
  }
  const rgba = rgbaRes.stdout;
  let hasTransparent = false;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 250) {
      hasTransparent = true;
      break;
    }
  }
  const raw = Buffer.alloc(pixelCount, 0);
  if (hasTransparent) {
    // Browser brush canvas overlay (e.g. rgba(220,38,38,.58) on transparent background): painted pixels carry alpha >= 24.
    for (let i = 0; i < pixelCount; i += 1) {
      const o = i * 4;
      const a = rgba[o + 3];
      if (a >= 24) raw[i] = 255;
    }
  } else {
    for (let i = 0; i < pixelCount; i += 1) {
      const o = i * 4;
      const luma = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
      if (luma >= MASK_WHITE_LEVEL) raw[i] = 255;
    }
  }
  const coverage = maskCoverage(raw);
  if (coverage < coverageBounds.min || coverage > coverageBounds.max) {
    const minPct = Math.round(coverageBounds.min * 100);
    const maxPct = Math.round(coverageBounds.max * 100);
    throw maskError(`Mask coverage must be between ${minPct} % and ${maxPct} % of the photo.`, "VIDEO_MASK_COVERAGE_OUT_OF_RANGE", 422, {
      coverage,
      bounds: coverageBounds,
    });
  }
  const png = encodeGreyPng(raw, expectedWidth, expectedHeight, { convertCommand });
  writeFileSync(outputPath, png, { mode: 0o600 });
  return {
    width: expectedWidth,
    height: expectedHeight,
    coverage: Math.round(coverage * 10000) / 10000,
    sha256: createHash("sha256").update(png).digest("hex"),
  };
}

/** Normalized RMSE (0..1, RGB) over the mask's white pixels only; output resized to the mask canvas. Null when unmeasurable. */
export function measureMaskedChangeRmse({ inputPath, outputPath, maskPath, convertCommand = "convert", identifyCommand = "identify" }) {
  try {
    const size = imageSize(maskPath, identifyCommand);
    if (!size) return null;
    const rgb = (path) => {
      const r = run(convertCommand, [`${path}[0]`, "-alpha", "off", "-colorspace", "sRGB", "-resize", `${size.width}x${size.height}!`, "-depth", "8", "rgb:-"]);
      return r.status === 0 && r.stdout.length === size.width * size.height * 3 ? r.stdout : null;
    };
    const a = rgb(inputPath);
    const b = rgb(outputPath);
    const mask = readGreyRaw(maskPath, { convertCommand });
    if (!a || !b || mask.length !== size.width * size.height) return null;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i] < MASK_WHITE_LEVEL) continue;
      for (let c = 0; c < 3; c += 1) { const d = a[i * 3 + c] - b[i * 3 + c]; sum += d * d; }
      count += 3;
    }
    return count ? Math.sqrt(sum / count) / 255 : null;
  } catch {
    return null;
  }
}

function clampParam(spec, value) {
  if (!spec || typeof spec !== "object") return value;
  let next = Number.isFinite(spec.min) ? Math.max(spec.min, value) : value;
  next = Number.isFinite(spec.max) ? Math.min(spec.max, next) : next;
  return spec.type === "integer" ? Math.round(next) : next;
}

/**
 * Grow/feather and the clip denoise from the live descriptor (render_params / clip_params), never hard-coded bounds.
 * A descriptor without grow_mask_px/feather_px is not the staging backend vgpumcp promised: refuse.
 */
export function resolveStagingRender(descriptor) {
  const params = descriptor?.render_params || {};
  if (!params.grow_mask_px || !params.feather_px) {
    throw maskError("The staging backend descriptor has no grow_mask_px/feather_px bounds.", "VIDEO_STAGING_DESCRIPTOR_INVALID", 503, { render_params: Object.keys(params) });
  }
  const render = {};
  for (const key of ["grow_mask_px", "feather_px"]) {
    const spec = params[key];
    render[key] = clampParam(spec, Number.isFinite(spec.default) ? spec.default : STAGING_RENDER_DEFAULTS[key]);
  }
  const denoiseSpec = descriptor?.clip_params?.denoise || {};
  const denoiseBounds = { min: Number.isFinite(denoiseSpec.min) ? denoiseSpec.min : 0.6, max: Number.isFinite(denoiseSpec.max) ? denoiseSpec.max : 1.0 };
  const denoise = clampParam(denoiseSpec, STAGING_DENOISE);
  // Never below the descriptor's recommended minimum, always inside its bounds.
  const [timeoutMin, timeoutMax] = Array.isArray(descriptor?.exec_timeout_bounds) ? descriptor.exec_timeout_bounds : [300, 3600];
  const recommended = Number.isFinite(descriptor?.exec_timeout_recommended_min_seconds) ? descriptor.exec_timeout_recommended_min_seconds : 0;
  const execTimeout = Math.min(timeoutMax, Math.max(timeoutMin, recommended, STAGING_EXEC_TIMEOUT_SECONDS));
  return { render, denoise, denoise_bounds: denoiseBounds, exec_timeout_seconds: execTimeout };
}
