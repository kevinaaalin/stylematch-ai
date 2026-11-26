import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { imageDimensions } from "../../ai-quality.mjs";
import {
  SDXL_PARITY_CANVAS_POLICY,
  isValidSdxlCanvas,
  resolveSdxlCanvasDimensions,
} from "../../comfy-parity.mjs";
import { validateDirectionCompletion } from "../../direction-completion.mjs";
import {
  compositeKnownPixelsOnEquirectangular,
  ensurePanorama2to1Png,
  extractNodeImageTraits,
} from "../../png-utils.mjs";

export const CANVAS_POLICY = Object.freeze({ multiple: 64, minPixels: 786432, maxPixels: 1310720 });
export const SDXL_CANVAS_POLICY = Object.freeze({ multiple: 64, minPixels: 262144, maxPixels: 2097152 });
export const PANORAMA_WORKFLOW_VERSION = "stylematch-panorama-4dir-v1";

export {
  SDXL_PARITY_CANVAS_POLICY,
  compositeKnownPixelsOnEquirectangular,
  ensurePanorama2to1Png,
  extractNodeImageTraits,
  imageDimensions,
  isValidSdxlCanvas,
  resolveSdxlCanvasDimensions,
};

function mediaError(message, code, status = 422, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  err.details = details;
  return err;
}

/**
 * Computes the nearest multiple-of-64 canvas within pixel policy bounds preserving aspect ratio.
 */
export function normalizedCanvas(width, height, policy = CANVAS_POLICY) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw mediaError("Image dimensions must be positive numbers.", "VIDEO_IMAGE_DIMENSIONS_INVALID", 422);
  }
  const { multiple, minPixels, maxPixels } = policy;
  const sourcePixels = width * height;
  const targetPixels = Math.min(maxPixels, Math.max(minPixels, sourcePixels));
  const sourceAspect = width / height;
  let best = null;
  for (let candidateWidth = multiple; candidateWidth * multiple <= maxPixels; candidateWidth += multiple) {
    const exact = candidateWidth / sourceAspect / multiple;
    for (const units of new Set([Math.floor(exact), Math.ceil(exact)])) {
      const candidateHeight = Math.max(1, units) * multiple;
      const pixels = candidateWidth * candidateHeight;
      if (pixels < minPixels || pixels > maxPixels) continue;
      const aspectError = Math.abs(Math.log((candidateWidth / candidateHeight) / sourceAspect));
      const areaError = Math.abs(pixels - targetPixels) / targetPixels;
      const score = aspectError * 10 + areaError;
      if (!best || score < best.score) best = { width: candidateWidth, height: candidateHeight, score };
    }
  }
  if (!best) throw mediaError("No legal canvas could be calculated.", "VIDEO_CANVAS_UNSUPPORTED", 422);
  return { width: best.width, height: best.height, pixels: best.width * best.height };
}

export function resolveTargetCanvas(targetCanvas, policy = CANVAS_POLICY) {
  const w = Number(targetCanvas?.width);
  const h = Number(targetCanvas?.height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
    throw mediaError("Target canvas dimensions must be positive integers.", "VIDEO_CANVAS_UNSUPPORTED", 422, { targetCanvas });
  }
  const pixels = w * h;
  if (w % policy.multiple !== 0 || h % policy.multiple !== 0 || pixels < policy.minPixels || pixels > policy.maxPixels) {
    throw mediaError("Target canvas violates backend pixel/multiple bounds.", "VIDEO_CANVAS_UNSUPPORTED", 422, { width: w, height: h, pixels, policy });
  }
  return { width: w, height: h, pixels };
}

export function inspectImage(path, identifyCommand = "identify") {
  const result = spawnSync(identifyCommand, ["-format", "%w %h %[orientation]\n", path], {
    encoding: "utf8",
    timeout: 30000,
  });
  if (result.error || result.status !== 0) {
    throw mediaError("Image metadata could not be read.", "VIDEO_IMAGE_INSPECTION_FAILED", 422, {
      stderr: String(result.stderr || result.error?.message || "").slice(0, 500),
    });
  }
  const [first] = result.stdout.trim().split(/\n/u);
  const [rawWidth, rawHeight, orientation = "Undefined"] = String(first || "").split(/\s+/u);
  const width = Number(rawWidth);
  const height = Number(rawHeight);
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw mediaError("Image metadata is invalid.", "VIDEO_IMAGE_INSPECTION_FAILED", 422);
  }
  return { width, height, orientation };
}

/**
 * Strips EXIF orientation, flattens alpha onto black, converts to sRGB PNG24, and enforces 64px bounds.
 */
export function normalizeReferenceImage({
  sourcePath,
  outputPath,
  canvasPolicy = CANVAS_POLICY,
  targetCanvas = null,
  convertCommand = "convert",
  identifyCommand = "identify",
}) {
  const source = inspectImage(sourcePath, identifyCommand);
  const swapped = ["LeftTop", "RightTop", "RightBottom", "LeftBottom"].includes(source.orientation);
  const canvas = targetCanvas
    ? resolveTargetCanvas(targetCanvas, canvasPolicy)
    : (swapped ? normalizedCanvas(source.height, source.width, canvasPolicy) : normalizedCanvas(source.width, source.height, canvasPolicy));
  mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });
  const converted = spawnSync(
    convertCommand,
    [
      `${sourcePath}[0]`,
      "-auto-orient",
      "-strip",
      "-background",
      "black",
      "-alpha",
      "remove",
      "-alpha",
      "off",
      "-colorspace",
      "sRGB",
      "-resize",
      `${canvas.width}x${canvas.height}!`,
      `PNG24:${outputPath}`,
    ],
    { encoding: "utf8", timeout: 120000 },
  );
  if (converted.error || converted.status !== 0) {
    throw mediaError("Image normalization failed.", "VIDEO_IMAGE_NORMALIZATION_FAILED", 422, {
      stderr: String(converted.stderr || converted.error?.message || "").slice(0, 500),
    });
  }
  const output = inspectImage(outputPath, identifyCommand);
  if (output.width !== canvas.width || output.height !== canvas.height) {
    throw mediaError("Normalized image dimensions do not match the requested canvas.", "VIDEO_IMAGE_NORMALIZATION_MISMATCH", 500);
  }
  if (!["Undefined", "TopLeft"].includes(output.orientation)) {
    throw mediaError("Normalized image still carries an EXIF orientation.", "VIDEO_IMAGE_ORIENTATION_REMAINS", 500, {
      orientation: output.orientation,
    });
  }
  return { source, output, canvas, sha256: createHash("sha256").update(readFileSync(outputPath)).digest("hex") };
}

/**
 * Strips EXIF orientation and converts a style reference image to sRGB PNG24 without resizing.
 */
export function normalizeStyleReferenceImage({
  sourcePath,
  outputPath,
  convertCommand = "convert",
  identifyCommand = "identify",
}) {
  const source = inspectImage(sourcePath, identifyCommand);
  mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });
  const converted = spawnSync(
    convertCommand,
    [`${sourcePath}[0]`, "-auto-orient", "-strip", "-background", "white", "-alpha", "remove", "-alpha", "off", "-colorspace", "sRGB", `PNG24:${outputPath}`],
    { encoding: "utf8", timeout: 120000 },
  );
  if (converted.error || converted.status !== 0) {
    throw mediaError("Style reference image normalization failed.", "VIDEO_IMAGE_NORMALIZATION_FAILED", 422, {
      stderr: String(converted.stderr || converted.error?.message || "").slice(0, 500),
    });
  }
  const output = inspectImage(outputPath, identifyCommand);
  if (!["Undefined", "TopLeft"].includes(output.orientation)) {
    throw mediaError("Normalized style reference still carries an EXIF orientation.", "VIDEO_IMAGE_ORIENTATION_REMAINS", 500, {
      orientation: output.orientation,
    });
  }
  return { source, output, sha256: createHash("sha256").update(readFileSync(outputPath)).digest("hex") };
}

/**
 * Resolves exact 2:1 equirectangular target dimensions within SDXL multiple-of-64 bounds.
 */
export function resolvePanoramaCanvas({ width = null, height = null, origComfyParity = false } = {}) {
  const reqW = Number(width);
  const reqH = Number(height);
  const validCustom2to1 = Number.isInteger(reqW) && Number.isInteger(reqH)
    && reqW >= 1536 && reqW === reqH * 2
    && reqW % 64 === 0 && reqH % 64 === 0
    && reqW * reqH <= 2097152;
  const targetWidth = validCustom2to1 ? reqW : (origComfyParity ? 1536 : 2048);
  const targetHeight = Math.round(targetWidth / 2);
  return { targetWidth, targetHeight };
}

/**
 * Prepares 2:1 equirectangular draft + seam/valid masks from 4-direction, 6-direction, or partial/concept capture inputs.
 */
export async function prepareVgpuPanoramaSources({
  payload,
  aiTaskId,
  targetWidth,
  targetHeight,
  dataDir = ".",
  rootDir = ".",
  pythonBin = "python3",
  resolveSourceMediaEntry,
}) {
  const capture = payload.source_content?.panorama_capture;
  if (!capture) return null;
  const ordered = Array.isArray(capture.ordered_sources) ? capture.ordered_sources : [];
  const expected = ["front", "right", "back", "left"];
  const polarDirs = ["ceiling", "floor"];
  const allDirs = [...expected, ...polarDirs];
  const concept = capture.input_mode === "concept_direction_completion";
  const completion = concept || capture.input_mode === "partial_direction_completion";
  const explicitCeiling = capture.ceiling_image || payload.ceiling_image || ordered.find((item) => item?.id === "ceiling")?.media_url || "";
  const explicitFloor = capture.floor_image || payload.floor_image || ordered.find((item) => item?.id === "floor")?.media_url || "";
  const isMultiDir = ["four_direction_photos", "six_direction_photos"].includes(capture.input_mode);
  if (completion) {
    try {
      validateDirectionCompletion(capture);
    } catch (error) {
      throw mediaError(error.message, "DIRECTION_COMPLETION_INVALID", 400);
    }
  } else if (isMultiDir) {
    const horizOrdered = ordered.filter((item) => expected.includes(item?.id));
    if (horizOrdered.length !== 4 || expected.some((d, idx) => horizOrdered[idx]?.id !== d || !horizOrdered[idx]?.media_url)) {
      throw mediaError(
        "Panorama generation requires four ordered horizontal sources: front, right, back, left.",
        "PANORAMA_FOUR_DIRECTION_SOURCES_REQUIRED",
        400,
        { expected_order: expected },
      );
    }
    const allMediaUrls = [
      ...horizOrdered.map((entry) => entry.media_url),
      ...(explicitCeiling ? [explicitCeiling] : []),
      ...(explicitFloor ? [explicitFloor] : []),
    ];
    if (new Set(allMediaUrls).size !== allMediaUrls.length) {
      throw mediaError("Each direction must use a different source photo.", "PANORAMA_DUPLICATE_SOURCE", 400);
    }
  } else {
    return null;
  }

  const taskDir = join(dataDir, "panorama-tasks", aiTaskId);
  mkdirSync(taskDir, { recursive: true });
  const sourceByDir = new Map();
  for (const direction of expected) {
    const entry = ordered.find((item) => item?.id === direction);
    if (entry?.media_url) sourceByDir.set(direction, entry.media_url);
  }
  if (!completion) {
    if (explicitCeiling) sourceByDir.set("ceiling", explicitCeiling);
    if (explicitFloor) sourceByDir.set("floor", explicitFloor);
  }

  const inputPaths = {};
  for (const direction of allDirs) {
    const mediaUrl = sourceByDir.get(direction);
    if (!mediaUrl) continue;
    const resolved = await resolveSourceMediaEntry(mediaUrl);
    if (resolved) {
      const ext = resolved.mimeType.includes("png") ? "png" : resolved.mimeType.includes("webp") ? "webp" : "jpg";
      const filePath = join(taskDir, `${direction}.${ext}`);
      writeFileSync(filePath, resolved.bytes);
      inputPaths[direction] = filePath;
    }
  }
  if (!Object.keys(inputPaths).length && !concept) return null;

  const requestedMode = String(payload.pano360_mode || payload.operation?.pano360_mode || capture.pano360_mode || "auto").trim();
  const erpDraftPath = join(taskDir, "erp-draft.png");
  const erpRgbPath = join(taskDir, "erp-rgb.png");
  const maskPath = join(taskDir, "erp-mask.png");
  const validMaskPath = join(taskDir, "erp-valid-mask.png");
  const manifestPath = join(taskDir, "manifest.json");
  const script = join(rootDir, "scripts", "four_direction_to_erp.py");
  const polarHfov = Number(capture.polar_fov_degrees);
  const args = [
    script,
    ...Object.entries(inputPaths).flatMap(([direction, p]) => [`--${direction}`, p]),
    ...(completion ? ["--allow-partial"] : []),
    ...(concept ? ["--concept-only"] : []),
    ...(requestedMode === "pitch_locked_4dir" ? ["--fill-gaps"] : []),
    "--output", erpDraftPath,
    "--rgb-output", erpRgbPath,
    "--mask-output", maskPath,
    "--valid-mask-output", validMaskPath,
    "--manifest-output", manifestPath,
    "--width", String(targetWidth),
    "--height", String(targetHeight),
    "--hfov", String(Number(capture.horizontal_fov_degrees) || 100),
    ...(Number.isFinite(polarHfov) && polarHfov >= 60 && polarHfov < 180 ? ["--polar-hfov", String(polarHfov)] : []),
  ];
  const pyRes = spawnSync(pythonBin, args, { cwd: rootDir, encoding: "utf8", timeout: 120000, windowsHide: true });
  if (pyRes.error || pyRes.status !== 0 || !existsSync(manifestPath)) {
    return {
      taskDir,
      erpDraftPath: null,
      erpRgbPath: null,
      maskPath: null,
      validMaskPath: null,
      manifest: {
        workflow_version: completion
          ? (concept ? "stylematch-concept-room-v1" : "stylematch-partial-room-completion-v1")
          : PANORAMA_WORKFLOW_VERSION,
        concept_only: concept,
      },
    };
  }
  return {
    taskDir,
    erpDraftPath: existsSync(erpDraftPath) ? erpDraftPath : null,
    erpRgbPath: existsSync(erpRgbPath) ? erpRgbPath : null,
    maskPath: existsSync(maskPath) ? maskPath : null,
    validMaskPath: existsSync(validMaskPath) ? validMaskPath : null,
    manifest: JSON.parse(readFileSync(manifestPath, "utf8")),
  };
}
