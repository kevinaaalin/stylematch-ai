import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveHostBinary } from "./comfy-parity.mjs";
import { CANVAS_POLICY } from "./modules/media/media-facade.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GEOM_SCRIPT_PATH = join(__dirname, "floorplan_lock_geom.py");

export const FLOORPLAN_LOCK_BACKENDS = Object.freeze([
  "interior-restyle-colab",
  "sdxl-floorplan-lock-colab",
]);

export const DEFAULT_FLOORPLAN_LOCK_BACKEND = "interior-restyle-colab";

export const DEFAULT_OBJECT_LOCK_THRESHOLDS = Object.freeze({
  require_canvas_lock: true,
  max_aspect_drift: 0.02,
  min_edge_recall_tol2: 0.55,
  min_edge_recall_tol3: 0.70,
  min_quadrant_recall_tol3: 0.45,
  min_luma_std: 8.0,
  min_chroma_mean: 4.0,
  min_saturated_fraction: 0.05,
});

export const DEFAULT_COMFY_LOCK_PROFILE = Object.freeze({
  backend_id: DEFAULT_FLOORPLAN_LOCK_BACKEND,
  depth_strength: 0,
  depth_end: 0,
  canny_strength: 0.95,
  canny_end: 0.95,
  control_strength: 0.95,
  control_start: 0.0,
  control_end: 0.95,
  control_preprocess: "none",
  init_mode: "empty_latent",
  denoise: 1.0,
  steps: 30,
  cfg: 5.5,
  allow_depth_control: false,
  prompt_prefix:
    "strict 90-degree vertical top-down orthographic colored architectural floor plan, true 0-degree overhead plan projection, exact 1:1 CAD wall and furniture alignment, photorealistic top-down interior materials, wood flooring, tiles, rugs, cabinetry, furniture, clean neutral white background, zero text, zero labels",
  negative_prompt:
    "perspective, 3d cutaway, isometric, three-quarter view, angled view, tilted camera, foreshortening, rotated layout, shifted furniture, moved walls, added rooms, missing furniture, text, chinese characters, room labels, dimensions, watermark, blurry, distorted, flat gray",
});

function harnessError(message, code, status = 422, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  err.details = details;
  return err;
}

function resolvePythonBin(pythonBin = null, env = process.env) {
  return resolveHostBinary(pythonBin || env?.FLOORPLAN_LOCK_PYTHON, "python3", "python");
}

function runGeomCli(args, { pythonBin = null, timeoutMs = 120_000 } = {}) {
  const bin = resolvePythonBin(pythonBin);
  const res = spawnSync(bin, [GEOM_SCRIPT_PATH, ...args], {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error) {
    throw harnessError(
      `Failed to execute floorplan_lock_geom.py: ${res.error.message}`,
      "FLOORPLAN_LOCK_GEOM_EXEC_FAILED",
      500,
      { pythonBin: bin, cause: res.error.message },
    );
  }
  if (res.status !== 0) {
    throw harnessError(
      `floorplan_lock_geom.py exited with status ${res.status}: ${String(res.stderr || res.stdout || "").slice(0, 400)}`,
      "FLOORPLAN_LOCK_GEOM_FAILED",
      422,
      { status: res.status, stderr: String(res.stderr || "").slice(0, 1000) },
    );
  }
  const stdout = String(res.stdout || "").trim();
  try {
    return JSON.parse(stdout);
  } catch (parseErr) {
    throw harnessError(
      `Invalid JSON from floorplan_lock_geom.py: ${parseErr.message}`,
      "FLOORPLAN_LOCK_GEOM_JSON_INVALID",
      500,
      { stdout: stdout.slice(0, 500) },
    );
  }
}

export function prepareFloorplanObjectLock({
  inputPath,
  workDir,
  cropMode = "auto_cad_roi",
  targetLongEdge = 1024,
  suppressText = true,
  pythonBin = null,
} = {}) {
  if (!inputPath || !existsSync(inputPath)) {
    throw harnessError("Source floorplan inputPath does not exist.", "FLOORPLAN_LOCK_INPUT_MISSING", 400, { inputPath });
  }
  if (!workDir) {
    throw harnessError("workDir is required.", "FLOORPLAN_LOCK_WORKDIR_REQUIRED", 400);
  }
  mkdirSync(workDir, { recursive: true, mode: 0o700 });
  return runGeomCli(
    [
      "prepare",
      "--input",
      resolve(inputPath),
      "--out-dir",
      resolve(workDir),
      "--target-long-edge",
      String(Number(targetLongEdge) || 1024),
      "--crop-mode",
      String(cropMode || "auto_cad_roi"),
      "--suppress-text",
      suppressText === false ? "false" : "true",
    ],
    { pythonBin },
  );
}

function validateSdxlCanvasSize(canvasSize) {
  if (!Array.isArray(canvasSize) || canvasSize.length !== 2) {
    throw harnessError("manifest.canvas_size must be a [width, height] pair.", "FLOORPLAN_LOCK_CANVAS_INVALID", 422, { canvasSize });
  }
  const width = Number(canvasSize[0]);
  const height = Number(canvasSize[1]);
  const pixels = width * height;
  if (
    !Number.isInteger(width)
    || !Number.isInteger(height)
    || width <= 0
    || height <= 0
    || width % CANVAS_POLICY.multiple !== 0
    || height % CANVAS_POLICY.multiple !== 0
    || pixels < CANVAS_POLICY.minPixels
    || pixels > CANVAS_POLICY.maxPixels
  ) {
    throw harnessError(
      `Floorplan canvas ${width}x${height} must be multiples of ${CANVAS_POLICY.multiple} within ${CANVAS_POLICY.minPixels}..${CANVAS_POLICY.maxPixels} pixels.`,
      "FLOORPLAN_LOCK_CANVAS_INVALID",
      422,
      { width, height, pixels, policy: CANVAS_POLICY },
    );
  }
  return { width, height };
}

export function buildFloorplanComfyLockJobSpec({
  manifest,
  stylePrompt = "",
  negativePrompt = "",
  lockProfile = {},
  backendId = null,
  seed = null,
} = {}) {
  if (!manifest || typeof manifest !== "object") {
    throw harnessError("manifest object is required.", "FLOORPLAN_LOCK_MANIFEST_REQUIRED", 400);
  }
  const { width, height } = validateSdxlCanvasSize(manifest.canvas_size);
  const artifacts = manifest.artifacts || {};
  if (!artifacts.clean_plan || !artifacts.control_canny) {
    throw harnessError(
      "manifest.artifacts must include clean_plan and control_canny paths.",
      "FLOORPLAN_LOCK_ARTIFACTS_MISSING",
      422,
      { artifacts },
    );
  }

  const profile = { ...DEFAULT_COMFY_LOCK_PROFILE, ...(lockProfile || {}) };
  const resolvedBackendId = String(backendId || profile.backend_id || DEFAULT_FLOORPLAN_LOCK_BACKEND).trim();
  if (!FLOORPLAN_LOCK_BACKENDS.includes(resolvedBackendId)) {
    throw harnessError(
      `Unsupported floorplan lock backend: ${resolvedBackendId}`,
      "FLOORPLAN_LOCK_BACKEND_UNSUPPORTED",
      422,
      { backendId: resolvedBackendId, allowed: FLOORPLAN_LOCK_BACKENDS },
    );
  }

  const depthStrength = Number(profile.depth_strength ?? 0);
  const depthEnd = Number(profile.depth_end ?? 0);
  if (!Number.isFinite(depthStrength) || depthStrength < 0 || !Number.isFinite(depthEnd) || depthEnd < 0) {
    throw harnessError("depth_strength and depth_end must be non-negative finite numbers.", "FLOORPLAN_LOCK_PARAM_OUT_OF_RANGE", 422);
  }
  if ((depthStrength > 0 || depthEnd > 0) && profile.allow_depth_control !== true) {
    throw harnessError(
      "depth_strength > 0 is forbidden for 2D orthographic floorplan object-lock unless allow_depth_control is explicitly enabled.",
      "FLOORPLAN_LOCK_DEPTH_FORBIDDEN",
      422,
      { depth_strength: depthStrength, depth_end: depthEnd },
    );
  }

  const isDedicatedLock = resolvedBackendId === "sdxl-floorplan-lock-colab";
  const cannyStrength = Number(
    isDedicatedLock
      ? (lockProfile?.control_strength ?? lockProfile?.canny_strength ?? profile.control_strength)
      : (lockProfile?.canny_strength ?? profile.canny_strength),
  );
  const cannyEnd = Number(
    isDedicatedLock
      ? (lockProfile?.control_end ?? lockProfile?.canny_end ?? profile.control_end)
      : (lockProfile?.canny_end ?? profile.canny_end),
  );
  if (!Number.isFinite(cannyStrength) || cannyStrength < 0.70 || cannyStrength > 1.0) {
    throw harnessError(
      `ControlNet edge lock strength (${cannyStrength}) must be between 0.70 and 1.00.`,
      "FLOORPLAN_LOCK_CANNY_TOO_WEAK",
      422,
      { canny_strength: cannyStrength },
    );
  }
  if (!Number.isFinite(cannyEnd) || cannyEnd < 0.50 || cannyEnd > 1.0) {
    throw harnessError(
      `ControlNet end step (${cannyEnd}) must be between 0.50 and 1.00.`,
      "FLOORPLAN_LOCK_PARAM_OUT_OF_RANGE",
      422,
      { canny_end: cannyEnd },
    );
  }

  const denoise = Number(profile.denoise ?? 1.0);
  const minDenoise = isDedicatedLock ? 0.1 : 0.4;
  if (!Number.isFinite(denoise) || denoise < minDenoise || denoise > 1.0) {
    throw harnessError(
      `denoise (${denoise}) must be between ${minDenoise} and 1.0.`,
      "FLOORPLAN_LOCK_DENOISE_OUT_OF_RANGE",
      422,
      { denoise, minDenoise },
    );
  }

  const steps = Number(profile.steps ?? 30);
  if (!Number.isInteger(steps) || steps < 10 || steps > 60) {
    throw harnessError(`steps (${steps}) must be an integer between 10 and 60.`, "FLOORPLAN_LOCK_PARAM_OUT_OF_RANGE", 422, { steps });
  }
  const cfg = Number(profile.cfg ?? 5.5);
  if (!Number.isFinite(cfg) || cfg < 1 || cfg > 15) {
    throw harnessError(`cfg (${cfg}) must be between 1 and 15.`, "FLOORPLAN_LOCK_PARAM_OUT_OF_RANGE", 422, { cfg });
  }

  const cleanStyle = String(stylePrompt || "").trim();
  const promptPrefix = String(profile.prompt_prefix || DEFAULT_COMFY_LOCK_PROFILE.prompt_prefix).trim();
  const prompt = cleanStyle ? `${promptPrefix}, ${cleanStyle}` : promptPrefix;

  const cleanNeg = String(negativePrompt || "").trim();
  const defaultNeg = String(profile.negative_prompt || DEFAULT_COMFY_LOCK_PROFILE.negative_prompt).trim();
  const combinedNeg = cleanNeg ? `${defaultNeg}, ${cleanNeg}` : defaultNeg;

  const resolvedSeed = seed != null && Number.isSafeInteger(Number(seed)) ? Number(seed) : null;
  const vgpumcpClip = {
    denoise,
    prompt,
    negative_prompt: combinedNeg,
    ...(resolvedSeed != null ? { seed: resolvedSeed } : {}),
  };

  const controlStart = Number(profile.control_start ?? 0.0);
  const vgpumcpRender = isDedicatedLock
    ? {
      init_mode: String(profile.init_mode || "empty_latent"),
      control_preprocess: String(profile.control_preprocess || "none"),
      control_strength: cannyStrength,
      control_start: controlStart,
      control_end: cannyEnd,
      steps,
      cfg,
    }
    : {
      depth_strength: depthStrength,
      depth_end: depthEnd,
      canny_strength: cannyStrength,
      canny_end: cannyEnd,
      steps,
      cfg,
    };

  const referenceImages = isDedicatedLock ? [artifacts.control_canny] : [artifacts.clean_plan];

  return {
    schema_version: "floorplan_comfy_lock_job_v1",
    backend_id: resolvedBackendId,
    width,
    height,
    prompt,
    negative_prompt: combinedNeg,
    seed: resolvedSeed,
    control_image_path: artifacts.control_canny,
    init_image_path: artifacts.clean_plan,
    structure_mask_path: artifacts.structure_mask || null,
    reference_images: referenceImages,
    lock_profile: {
      depth_strength: depthStrength,
      depth_end: depthEnd,
      canny_strength: cannyStrength,
      canny_end: cannyEnd,
      control_strength: cannyStrength,
      control_start: controlStart,
      control_end: cannyEnd,
      denoise,
      steps,
      cfg,
    },
    vgpumcp_render: vgpumcpRender,
    vgpumcp_clip: vgpumcpClip,
    vgpumcp_payload: {
      backend: resolvedBackendId,
      reference_images: referenceImages,
      clips: [vgpumcpClip],
      render: vgpumcpRender,
    },
  };
}

export function verifyFloorplanObjectLock({
  manifestPath,
  renderedPath,
  outDir,
  thresholds = {},
  pythonBin = null,
} = {}) {
  if (!manifestPath || !existsSync(manifestPath)) {
    throw harnessError("manifestPath does not exist.", "FLOORPLAN_LOCK_MANIFEST_MISSING", 400, { manifestPath });
  }
  if (!renderedPath || !existsSync(renderedPath)) {
    throw harnessError("renderedPath does not exist.", "FLOORPLAN_LOCK_RENDERED_MISSING", 400, { renderedPath });
  }
  if (!outDir) {
    throw harnessError("outDir is required.", "FLOORPLAN_LOCK_OUTDIR_REQUIRED", 400);
  }
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const mergedThresholds = { ...DEFAULT_OBJECT_LOCK_THRESHOLDS, ...(thresholds || {}) };
  return runGeomCli(
    [
      "verify",
      "--manifest",
      resolve(manifestPath),
      "--rendered",
      resolve(renderedPath),
      "--out-dir",
      resolve(outDir),
      "--thresholds-json",
      JSON.stringify(mergedThresholds),
    ],
    { pythonBin },
  );
}

function resolveRunnerOutputPath(output, attemptDir) {
  if (typeof output === "string" && output.trim()) {
    return output.trim();
  }
  if (output && typeof output === "object") {
    if (typeof output.renderedPath === "string" && output.renderedPath.trim()) {
      return output.renderedPath.trim();
    }
    if (typeof output.outputPath === "string" && output.outputPath.trim()) {
      return output.outputPath.trim();
    }
    if (Buffer.isBuffer(output.bytes)) {
      const target = join(attemptDir, "rendered.png");
      writeFileSync(target, output.bytes, { mode: 0o600 });
      return target;
    }
    if (typeof output.base64 === "string" && output.base64.trim()) {
      const target = join(attemptDir, "rendered.png");
      writeFileSync(target, Buffer.from(output.base64, "base64"), { mode: 0o600 });
      return target;
    }
  }
  throw harnessError(
    "runner must return a file path, { renderedPath }, { outputPath }, or { bytes }.",
    "FLOORPLAN_LOCK_RUNNER_OUTPUT_INVALID",
    502,
  );
}

function escalateProfileForRetry(currentProfile, verification) {
  const next = { ...currentProfile };
  const reasons = new Set(verification?.failure_reasons || []);
  const edgeFailed = reasons.has("edge_recall_tol2_below_threshold")
    || reasons.has("edge_recall_tol3_below_threshold")
    || reasons.has("quadrant_edge_recall_below_threshold");

  if (edgeFailed) {
    const baseStrength = Number(next.canny_strength ?? DEFAULT_COMFY_LOCK_PROFILE.canny_strength);
    const bumped = Math.min(1.0, Number((baseStrength + 0.05).toFixed(4)));
    next.canny_strength = bumped;
    next.control_strength = bumped;
    const baseEnd = Number(next.canny_end ?? DEFAULT_COMFY_LOCK_PROFILE.canny_end);
    const bumpedEnd = Math.min(1.0, Number((baseEnd + 0.05).toFixed(4)));
    next.canny_end = bumpedEnd;
    next.control_end = bumpedEnd;
    const baseSteps = Number(next.steps ?? DEFAULT_COMFY_LOCK_PROFILE.steps);
    if (Number.isInteger(baseSteps)) {
      next.steps = Math.min(40, baseSteps + 4);
    }
  } else if (reasons.has("uncolored_lineart_passthrough") || reasons.has("flat_gray_collapse")) {
    const baseCfg = Number(next.cfg ?? DEFAULT_COMFY_LOCK_PROFILE.cfg);
    next.cfg = Math.min(8.5, Number((baseCfg + 0.5).toFixed(2)));
    next.denoise = 1.0;
  }
  return next;
}

export async function runFloorplanObjectLockHarness({
  inputPath,
  workDir,
  stylePrompt = "",
  negativePrompt = "",
  lockProfile = {},
  backendId = null,
  seed = null,
  cropMode = "auto_cad_roi",
  targetLongEdge = 1024,
  suppressText = true,
  thresholds = {},
  maxAttempts = 2,
  runner,
  pythonBin = null,
} = {}) {
  if (typeof runner !== "function") {
    throw harnessError("runner function is required.", "FLOORPLAN_LOCK_RUNNER_REQUIRED", 400);
  }
  const attemptsLimit = Math.max(1, Math.min(5, Number(maxAttempts) || 2));
  const prepDir = join(workDir, "prepare");
  const manifest = prepareFloorplanObjectLock({
    inputPath,
    workDir: prepDir,
    cropMode,
    targetLongEdge,
    suppressText,
    pythonBin,
  });

  // Pre-flight guardrails before calling any GPU runner
  let activeProfile = { ...DEFAULT_COMFY_LOCK_PROFILE, ...(lockProfile || {}) };
  buildFloorplanComfyLockJobSpec({
    manifest,
    stylePrompt,
    negativePrompt,
    lockProfile: activeProfile,
    backendId,
    seed,
  });

  const attempts = [];
  let lastJobSpec = null;
  let lastRenderedPath = null;
  let lastVerification = null;

  for (let attempt = 1; attempt <= attemptsLimit; attempt += 1) {
    const attemptDir = join(workDir, `attempt-${attempt}`);
    mkdirSync(attemptDir, { recursive: true, mode: 0o700 });
    const attemptSeed = seed != null && Number.isSafeInteger(Number(seed)) ? Number(seed) + attempt - 1 : null;
    const jobSpec = buildFloorplanComfyLockJobSpec({
      manifest,
      stylePrompt,
      negativePrompt,
      lockProfile: activeProfile,
      backendId,
      seed: attemptSeed,
    });
    const rawOutput = await runner(jobSpec, { attempt, manifest, workDir: attemptDir });
    const renderedPath = resolveRunnerOutputPath(rawOutput, attemptDir);
    const verification = verifyFloorplanObjectLock({
      manifestPath: manifest.artifacts.manifest,
      renderedPath,
      outDir: join(attemptDir, "verify"),
      thresholds,
      pythonBin,
    });
    attempts.push({
      attempt,
      job_spec: jobSpec,
      rendered_path: renderedPath,
      verification,
    });
    lastJobSpec = jobSpec;
    lastRenderedPath = renderedPath;
    lastVerification = verification;
    if (verification.passed) {
      return {
        passed: true,
        final_attempt: attempt,
        attempts,
        manifest,
        job_spec: jobSpec,
        rendered_path: renderedPath,
        verification,
      };
    }
    if (attempt < attemptsLimit) {
      activeProfile = escalateProfileForRetry(activeProfile, verification);
    }
  }

  return {
    passed: false,
    final_attempt: attempts.length,
    attempts,
    manifest,
    job_spec: lastJobSpec,
    rendered_path: lastRenderedPath,
    verification: lastVerification,
  };
}

export function readManifest(manifestPath) {
  return JSON.parse(readFileSync(manifestPath, "utf8"));
}
