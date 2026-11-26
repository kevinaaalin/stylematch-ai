import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { imageDimensions, inspectGeneratedImage } from "../../ai-quality.mjs";
import {
  ORIG_COMFY_CHECKPOINT,
  ORIG_COMFY_PANORAMA_RENDER,
  buildOrigComfyPanoramaPrompts,
} from "../../comfy-parity.mjs";
import {
  compositeKnownPixelsOnEquirectangular,
  ensurePanorama2to1Png,
  resolvePanoramaCanvas,
} from "../media/media-facade.mjs";
import {
  FIXED_TXT2IMG_CANVAS,
  VGPUMCP_TXT2IMG_BACKEND,
  extractWarmReceiptFields,
  formatUserErrorMessage,
} from "../vgpu-gateway/index.mjs";
import {
  SDXL_IMG2IMG_BACKEND,
  SDXL_INPAINT_BACKEND,
  VGPUMCP_PRE_S1_FALLBACK_CODES,
  extractVideoRenderMeta,
  formatGpuHardware,
  runVideoMcpImageRender,
} from "./img2img-pipeline.mjs";
import { assertInpaintRenderSpec } from "./inpaint-pipeline.mjs";

export function isPano360CubemapPolesEnabled(env = process.env) {
  return !["0", "false", "off", "no"].includes(String(env.PANO360_CUBEMAP_POLES ?? "true").trim().toLowerCase());
}

export function resolvePano360PoleStaggerMs(env = process.env) {
  const parsed = Number(env.PANO360_POLE_STAGGER_MS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 6000;
}

const POLAR_TONE_KEYWORDS = new Set([
  "warm", "cool", "light", "dark", "soft", "matte", "honed", "brushed", "smooth", "textured",
  "beige", "cream", "ivory", "white", "off-white", "grey", "gray", "taupe", "sand", "honey", "golden", "natural",
]);
const ZENITH_MATERIAL_KEYWORDS = new Set([
  "plaster", "stucco", "limewash", "gypsum", "drywall", "concrete", "wood", "oak", "walnut", "timber", "acoustic", "coffered",
]);
const NADIR_MATERIAL_KEYWORDS = new Set([
  "terrazzo", "limestone", "travertine", "marble", "stone", "tile", "tiles", "hardwood", "parquet", "oak", "walnut", "wood", "plank", "planks", "concrete", "microcement", "slate", "linen", "wool", "jute",
]);

function extractSafePolarMaterialHints(userPrompt, materialAllowlist) {
  const words = String(userPrompt || "").toLowerCase().match(/[a-z][a-z-]*/g) || [];
  const picked = [];
  const seen = new Set();
  for (const w of words) {
    if (seen.has(w)) continue;
    if (POLAR_TONE_KEYWORDS.has(w) || materialAllowlist.has(w)) {
      seen.add(w);
      picked.push(w);
      if (picked.length >= 6) break;
    }
  }
  return picked.join(" ");
}

export function buildPano360PolePrompts({ userPrompt, baseNegativePrompt }) {
  const baseNeg = String(baseNegativePrompt || "").trim();
  const zenithHints = extractSafePolarMaterialHints(userPrompt, ZENITH_MATERIAL_KEYWORDS);
  const nadirHints = extractSafePolarMaterialHints(userPrompt, NADIR_MATERIAL_KEYWORDS);
  const polarExclusions = "walls, room interior, upright perspective, side view, horizon, furniture, kitchen, island, countertop, stove, sink, cabinets, dining table, oval table, chairs, stools, sofa, bed, desk, windows, doors, skylight, trees, garden, plants, sky, outdoor view, radial seams, visible square frame, distortion";
  const zenithSuffix = zenithHints ? `, ${zenithHints} ceiling finish` : "";
  const nadirSuffix = nadirHints ? `, ${nadirHints} floor surface` : "";
  return {
    zenithPrompt: `pure orthogonal looking-straight-up zenith ceiling view, seamless flat architectural ceiling viewed from straight below, continuous uniform ceiling plane matching surrounding perimeter edge texture and color, subtle matte surface, no horizon, no walls, no room perspective${zenithSuffix}`,
    zenithNegative: `${baseNeg ? `${baseNeg}, ` : ""}${polarExclusions}, floor, chandelier, pendant lamp`,
    nadirPrompt: `pure orthogonal looking-straight-down nadir floor view, seamless architectural floor viewed from straight above, continuous uniform floor surface matching surrounding perimeter edge texture and tone, flat top-down nadir texture, no horizon, no walls, no room perspective${nadirSuffix}`,
    nadirNegative: `${baseNeg ? `${baseNeg}, ` : ""}${polarExclusions}, ceiling, chandelier, recessed lights`,
  };
}

/**
 * Pure A55 compute spec builder for Option A 3-stage cubemap poles & legacy ERP / txt2img fallback.
 * Strictly forbids `render.width` / `render.height` on all `sdxl_inpaint` stage specs (stage 1, zenith, nadir).
 */
export function buildComputeSpec({
  payload = {},
  panoPrep = null,
  targetWidth = null,
  targetHeight = null,
  origComfyParity = false,
  cubemapEnabled = true,
  videoRunReady = false,
  txt2imgReady = false,
  negativePrompt = "low quality, blurry, distorted, watermark, text, unsafe construction detail",
  seed = 0,
} = {}) {
  const dims = (targetWidth && targetHeight)
    ? { targetWidth, targetHeight }
    : resolvePanoramaCanvas({ width: payload.width, height: payload.height, origComfyParity });
  const w = dims.targetWidth;
  const h = dims.targetHeight;

  const maskRatio = Number(panoPrep?.manifest?.mask?.coverage_ratio);
  const hasPanoDraft = Boolean(panoPrep?.erpDraftPath && existsSync(panoPrep.erpDraftPath));
  const hasPanoMask = Boolean(panoPrep?.maskPath && existsSync(panoPrep.maskPath));
  const directionCaptureMode = payload.source_content?.panorama_capture?.input_mode;
  const sourceUrls = Array.isArray(payload.source_media_urls) ? payload.source_media_urls.filter(Boolean) : [];
  const isConceptOnly = Boolean(
    panoPrep?.manifest?.concept_only
    || directionCaptureMode === "concept_direction_completion"
    || !sourceUrls.length
    || (Number.isFinite(maskRatio) && maskRatio > 0.99),
  );
  const validPanoMaskRange = !Number.isFinite(maskRatio) || (maskRatio >= 0.01 && maskRatio <= 0.99);
  const panoUseInpaint = origComfyParity
    ? Boolean(videoRunReady && hasPanoDraft && hasPanoMask && validPanoMaskRange)
    : Boolean(videoRunReady && !panoPrep?.manifest?.concept_only && hasPanoDraft && hasPanoMask && validPanoMaskRange);
  const panoUseImg2Img = origComfyParity
    ? Boolean(videoRunReady && !panoUseInpaint && !isConceptOnly && hasPanoDraft && Number.isFinite(maskRatio) && maskRatio < 0.01)
    : Boolean(videoRunReady && !panoPrep?.manifest?.concept_only && hasPanoDraft && Number.isFinite(maskRatio) && maskRatio < 0.01);

  const panoUseCubemapPoles = Boolean(cubemapEnabled && panoUseInpaint);
  const initialPanoBackend = panoUseInpaint
    ? SDXL_INPAINT_BACKEND
    : panoUseImg2Img
      ? SDXL_IMG2IMG_BACKEND
      : VGPUMCP_TXT2IMG_BACKEND;

  const panoPrompts = (origComfyParity || panoUseCubemapPoles)
    ? buildOrigComfyPanoramaPrompts({ prompt: payload.prompt, negativePrompt })
    : {
        prompt: `360-degree full-sphere equirectangular interior panorama (exact 2:1 projection, 360x180 FOV), seamless left-right horizontal wrap boundary, single shared camera center, continuous ceiling and floor, photorealistic architectural interior visualization, ${String(payload.prompt || "").trim()}`,
        negativePrompt: `${negativePrompt}, split screen, visible vertical seam, duplicated furniture, human figure, text, watermark`,
      };

  const panoSteps = panoUseCubemapPoles
    ? 28
    : origComfyParity
      ? ORIG_COMFY_PANORAMA_RENDER.steps
      : (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : undefined);
  const panoCfg = panoUseCubemapPoles
    ? 6.5
    : origComfyParity
      ? ORIG_COMFY_PANORAMA_RENDER.cfg
      : (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : undefined);
  const panoSampler = (panoUseCubemapPoles || origComfyParity) ? ORIG_COMFY_PANORAMA_RENDER.sampler_name : undefined;
  const panoScheduler = (panoUseCubemapPoles || origComfyParity) ? ORIG_COMFY_PANORAMA_RENDER.scheduler : undefined;
  const panoGrowMaskBy = panoUseInpaint ? ORIG_COMFY_PANORAMA_RENDER.grow_mask_by : null;
  const panoInpaintMode = panoUseInpaint ? "vae_encode_for_inpaint" : null;
  const panoDenoise = panoUseCubemapPoles
    ? 1.0
    : origComfyParity
      ? (panoUseInpaint ? ORIG_COMFY_PANORAMA_RENDER.denoise : panoUseImg2Img ? 0.72 : 1.0)
      : (panoUseInpaint ? 0.72 : 0.35);

  const stage1Grow = Number.isInteger(Number(panoGrowMaskBy)) ? Number(panoGrowMaskBy) : 12;
  const stage1Render = {
    steps: 28,
    cfg: 6.5,
    sampler_name: panoSampler || ORIG_COMFY_PANORAMA_RENDER.sampler_name,
    scheduler: panoScheduler || ORIG_COMFY_PANORAMA_RENDER.scheduler,
    grow_mask_by: stage1Grow,
  };
  assertInpaintRenderSpec(stage1Render);

  const poleSteps = 26;
  const poleCfg = 6.5;
  const polePrompts = buildPano360PolePrompts({
    userPrompt: payload.prompt,
    baseNegativePrompt: panoPrompts.negativePrompt,
  });
  const poleRender = {
    steps: poleSteps,
    cfg: poleCfg,
    sampler_name: panoSampler || ORIG_COMFY_PANORAMA_RENDER.sampler_name,
    scheduler: panoScheduler || ORIG_COMFY_PANORAMA_RENDER.scheduler,
    grow_mask_by: stage1Grow,
  };
  assertInpaintRenderSpec(poleRender);

  const legacyErpRender = origComfyParity
    ? {
        steps: panoSteps,
        cfg: panoCfg,
        sampler_name: panoSampler,
        scheduler: panoScheduler,
        ...(panoUseInpaint ? { grow_mask_by: panoGrowMaskBy } : { width: w, height: h }),
      }
    : undefined;
  if (panoUseInpaint && legacyErpRender) {
    assertInpaintRenderSpec(legacyErpRender);
  }

  return {
    mode: panoUseCubemapPoles ? "pano360_cubemap" : "pano360_legacy",
    targetWidth: w,
    targetHeight: h,
    hasPanoDraft,
    hasPanoMask,
    isConceptOnly,
    panoUseInpaint,
    panoUseImg2Img,
    panoUseCubemapPoles,
    initialPanoBackend,
    panoPrompts,
    panoSteps,
    panoCfg,
    panoSampler,
    panoScheduler,
    panoGrowMaskBy,
    panoInpaintMode,
    panoDenoise,
    stage1Spec: {
      mode: "sdxl_inpaint",
      backend: SDXL_INPAINT_BACKEND,
      render: stage1Render,
      denoise: 1.0,
      target_width: w,
      target_height: h,
    },
    zenithSpec: {
      mode: "sdxl_inpaint",
      backend: SDXL_INPAINT_BACKEND,
      render: { ...poleRender },
      denoise: 1.0,
      target_width: 1024,
      target_height: 1024,
      prompt: polePrompts.zenithPrompt,
      negative_prompt: polePrompts.zenithNegative,
    },
    nadirSpec: {
      mode: "sdxl_inpaint",
      backend: SDXL_INPAINT_BACKEND,
      render: { ...poleRender },
      denoise: 1.0,
      target_width: 1024,
      target_height: 1024,
      prompt: polePrompts.nadirPrompt,
      negative_prompt: polePrompts.nadirNegative,
    },
    legacyErpSpec: {
      mode: panoUseInpaint ? "sdxl_inpaint" : "sdxl_img2img",
      backend: panoUseInpaint ? SDXL_INPAINT_BACKEND : SDXL_IMG2IMG_BACKEND,
      render: legacyErpRender,
      denoise: panoDenoise,
      target_width: w,
      target_height: h,
    },
    txt2imgFallbackSpec: {
      backend: VGPUMCP_TXT2IMG_BACKEND,
      seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
      ...(origComfyParity
        ? {
            width: w,
            height: h,
            steps: panoSteps,
            cfg: panoCfg,
            sampler_name: panoSampler,
            scheduler: panoScheduler,
            denoise: 1.0,
          }
        : {
            steps: payload.steps,
            cfg: payload.cfg,
          }),
    },
    txt2imgReady,
  };
}

export async function runPano360CubemapPolesPipeline({
  panoPrep,
  payload,
  panoPrompts,
  targetWidth,
  targetHeight,
  samplerName,
  scheduler,
  growMaskBy,
  videoCtx,
  videoAuth,
  aiTaskId,
  videoMcp,
  rootDir,
  pythonBin = "python3",
  poleStaggerMs = 6000,
  taskStore = null,
  recordWarmSettlement = null,
}) {
  const scriptPath = join(rootDir, "scripts", "pano360_polar_cubemap.py");
  const runPano360Python = (args) => new Promise((resolve, reject) => {
    const child = spawn(pythonBin, [scriptPath, ...args], {
      cwd: rootDir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(Object.assign(new Error("pano360_polar_cubemap timed out"), { code: "PANO360_GEOMETRY_FAILED" }));
    }, 120000);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(`pano360_polar_cubemap failed: ${err?.message || "unknown error"}`), { code: "PANO360_GEOMETRY_FAILED" }));
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      if (status !== 0) {
        reject(Object.assign(new Error(`pano360_polar_cubemap failed: ${stderr || `exit ${status}`}`), { code: "PANO360_GEOMETRY_FAILED" }));
        return;
      }
      const lines = stdout.trim().split("\n").filter(Boolean);
      try {
        resolve(lines.length ? JSON.parse(lines[lines.length - 1]) : {});
      } catch (parseErr) {
        reject(Object.assign(new Error(`pano360_polar_cubemap invalid output: ${parseErr.message}`), { code: "PANO360_GEOMETRY_FAILED" }));
      }
    });
  });

  const taskDir = panoPrep.taskDir;
  const rolledPath = join(taskDir, "erp-rolled.png");
  const rolledMaskPath = join(taskDir, "erp-rolled-mask.png");
  const rollManifestPath = join(taskDir, "roll-manifest.json");
  const rollMeta = await runPano360Python([
    "prepare-horizontal-roll",
    "--erp", panoPrep.erpDraftPath,
    "--seam-mask", panoPrep.maskPath,
    ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
    "--output", rolledPath,
    "--mask-output", rolledMaskPath,
    "--manifest-output", rollManifestPath,
  ]);

  const baseSeed = Number.isSafeInteger(payload.seed) ? payload.seed : undefined;
  const stage1Steps = 28;
  const stage1Cfg = 6.5;
  const stage1Grow = Number.isInteger(Number(growMaskBy)) ? Number(growMaskBy) : 12;
  const stage1Render = { steps: stage1Steps, cfg: stage1Cfg, sampler_name: samplerName, scheduler, grow_mask_by: stage1Grow };
  assertInpaintRenderSpec(stage1Render);

  const stage1Rendered = await runVideoMcpImageRender({
    videoMcp,
    createPayload: {
      mode: "sdxl_inpaint",
      raw_prompt: true,
      reference_image: `data:image/png;base64,${readFileSync(rolledPath).toString("base64")}`,
      mask_image: `data:image/png;base64,${readFileSync(rolledMaskPath).toString("base64")}`,
      allow_mask_resize: false,
      grow_mask_by: stage1Grow,
      target_width: targetWidth,
      target_height: targetHeight,
      free_text: panoPrompts.prompt,
      negative_prompt: panoPrompts.negativePrompt,
      denoise: 1.0,
      steps: stage1Steps,
      cfg: stage1Cfg,
      sampler_name: samplerName,
      scheduler,
      render: stage1Render,
      seed: baseSeed,
      project_id: payload.stylematch_project_id || null,
    },
    videoCtx,
    videoAuth,
    aiTaskId,
    execTimeoutSeconds: payload.exec_timeout_seconds,
    taskStore,
    recordWarmSettlement,
  });
  if (!stage1Rendered.ok) {
    throw Object.assign(new Error(`${SDXL_INPAINT_BACKEND} stage 1 returned low_change`), {
      code: "VGPUMCP_PANORAMA_LOW_CHANGE",
      details: {
        job_id: stage1Rendered.createdRender?.videomcp_job_id || null,
        render_id: stage1Rendered.createdRender?.render_id || null,
        createdRender: stage1Rendered.createdRender || null,
      },
    });
  }

  const stage1OutPath = join(taskDir, "erp-stage1-inpainted.png");
  writeFileSync(stage1OutPath, stage1Rendered.imgOut.bytes);

  const unrolledPath = join(taskDir, "erp-unrolled.png");
  const knownMaskPath = join(taskDir, "erp-known-mask.png");
  const zenithFacePath = join(taskDir, "zenith-face.png");
  const zenithMaskPath = join(taskDir, "zenith-mask.png");
  const nadirFacePath = join(taskDir, "nadir-face.png");
  const nadirMaskPath = join(taskDir, "nadir-mask.png");
  const polesManifestPath = join(taskDir, "poles-manifest.json");
  const polesManifest = await runPano360Python([
    "unroll-and-extract-poles",
    "--inpainted-erp", stage1OutPath,
    "--draft-erp", panoPrep.erpDraftPath,
    "--seam-mask", panoPrep.maskPath,
    ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
    "--rolled-mask", rolledMaskPath,
    "--unrolled-output", unrolledPath,
    "--known-mask-output", knownMaskPath,
    "--zenith-face", zenithFacePath,
    "--zenith-mask", zenithMaskPath,
    "--nadir-face", nadirFacePath,
    "--nadir-mask", nadirMaskPath,
    "--manifest-output", polesManifestPath,
    "--face-size", "1024",
    "--face-fov", "128",
  ]);

  const polePrompts = buildPano360PolePrompts({
    userPrompt: payload.prompt,
    baseNegativePrompt: panoPrompts.negativePrompt,
  });
  const poleSteps = 26;
  const poleCfg = 6.5;
  const poleSize = 1024;
  const canInpaintZenith = Number(polesManifest.zenith_mask_coverage_ratio) >= 0.01 && Number(polesManifest.zenith_mask_coverage_ratio) <= 0.99;
  const canInpaintNadir = Number(polesManifest.nadir_mask_coverage_ratio) >= 0.01 && Number(polesManifest.nadir_mask_coverage_ratio) <= 0.99;

  let poleAborted = false;
  const runPoleRender = async ({ facePath, maskPath, prompt, negPrompt, seedOffset, delayMs }) => {
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (poleAborted) {
      throw Object.assign(new Error("Parallel pole render aborted after sibling failure."), { code: "PANO360_POLE_ABORTED" });
    }
    const poleRender = { steps: poleSteps, cfg: poleCfg, sampler_name: samplerName, scheduler, grow_mask_by: stage1Grow };
    assertInpaintRenderSpec(poleRender);
    const rendered = await runVideoMcpImageRender({
      videoMcp,
      createPayload: {
        mode: "sdxl_inpaint",
        raw_prompt: true,
        reference_image: `data:image/png;base64,${readFileSync(facePath).toString("base64")}`,
        mask_image: `data:image/png;base64,${readFileSync(maskPath).toString("base64")}`,
        allow_mask_resize: false,
        grow_mask_by: stage1Grow,
        target_width: poleSize,
        target_height: poleSize,
        free_text: prompt,
        negative_prompt: negPrompt,
        denoise: 1.0,
        steps: poleSteps,
        cfg: poleCfg,
        sampler_name: samplerName,
        scheduler,
        render: poleRender,
        seed: baseSeed !== undefined ? baseSeed + seedOffset : undefined,
        project_id: payload.stylematch_project_id || null,
      },
      videoCtx,
      videoAuth,
      aiTaskId,
      execTimeoutSeconds: payload.exec_timeout_seconds,
      taskStore,
      recordWarmSettlement,
    });
    if (!rendered.ok) {
      throw Object.assign(new Error(`${SDXL_INPAINT_BACKEND} pole pass returned low_change`), {
        code: "VGPUMCP_PANORAMA_LOW_CHANGE",
        details: {
          job_id: rendered.createdRender?.videomcp_job_id || null,
          render_id: rendered.createdRender?.render_id || null,
          createdRender: rendered.createdRender || null,
        },
      });
    }
    return rendered;
  };

  const zenithPromise = canInpaintZenith
    ? runPoleRender({
        facePath: zenithFacePath,
        maskPath: zenithMaskPath,
        prompt: polePrompts.zenithPrompt,
        negPrompt: polePrompts.zenithNegative,
        seedOffset: 1,
        delayMs: 0,
      }).catch((err) => {
        poleAborted = true;
        throw err;
      })
    : Promise.resolve(null);
  const nadirPromise = canInpaintNadir
    ? runPoleRender({
        facePath: nadirFacePath,
        maskPath: nadirMaskPath,
        prompt: polePrompts.nadirPrompt,
        negPrompt: polePrompts.nadirNegative,
        seedOffset: 2,
        delayMs: canInpaintZenith ? poleStaggerMs : 0,
      }).catch((err) => {
        poleAborted = true;
        throw err;
      })
    : Promise.resolve(null);

  const [zenithRendered, nadirRendered] = await Promise.all([zenithPromise, nadirPromise]);

  const zenithAfterPath = join(taskDir, "zenith-after.png");
  const nadirAfterPath = join(taskDir, "nadir-after.png");
  writeFileSync(zenithAfterPath, zenithRendered ? zenithRendered.imgOut.bytes : readFileSync(zenithFacePath));
  writeFileSync(nadirAfterPath, nadirRendered ? nadirRendered.imgOut.bytes : readFileSync(nadirFacePath));

  const finalPanoPath = join(taskDir, "final-erp.png");
  const metricsPath = join(taskDir, "compose-metrics.json");
  const metrics = await runPano360Python([
    "compose-poles",
    "--unrolled-erp", unrolledPath,
    "--zenith-after", zenithAfterPath,
    "--nadir-after", nadirAfterPath,
    "--known-mask", knownMaskPath,
    ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
    "--seam-mask", panoPrep.maskPath,
    "--draft-erp", panoPrep.erpDraftPath,
    "--output", finalPanoPath,
    "--metrics-output", metricsPath,
    "--face-fov", "128",
  ]);

  return {
    bytes: readFileSync(finalPanoPath),
    metrics,
    rollMeta,
    polesManifest,
    stage1Rendered,
    zenithRendered,
    nadirRendered,
  };
}

export function createPano360CubemapPipeline({
  vgpuGateway,
  videoMcp,
  dataDir,
  rootDir,
  pythonBin = "python3",
  origComfyParity = false,
  env = process.env,
  recordWarmSettlement,
} = {}) {
  const cubemapEnabled = isPano360CubemapPolesEnabled(env);
  const poleStaggerMs = resolvePano360PoleStaggerMs(env);

  async function execute({
    aiTaskId,
    payload,
    panoPrep,
    spec,
    panoMetaBase,
    seed,
    videoCtx,
    videoAuth,
    taskStore,
  }) {
    const vgpuOutputDir = join(dataDir, "vgpumcp-txt2img");
    mkdirSync(vgpuOutputDir, { recursive: true });
    let renderJobId = null;
    try {
      let rawGeneratedBytes = null;
      let usedBackend = VGPUMCP_TXT2IMG_BACKEND;
      let jobId = null;
      let colabAccount = null;
      let accountId = null;
      let accountLabel = null;
      let suppliedAccounts = null;
      let rotation = null;
      let gpuHardware = null;
      let warmMeta = {};
      let receipt = null;
      let fallbackNote = null;
      let cubemapResult = null;

      if (spec.panoUseCubemapPoles) {
        try {
          cubemapResult = await runPano360CubemapPolesPipeline({
            panoPrep,
            payload,
            panoPrompts: spec.panoPrompts,
            targetWidth: spec.targetWidth,
            targetHeight: spec.targetHeight,
            samplerName: spec.panoSampler,
            scheduler: spec.panoScheduler,
            growMaskBy: spec.panoGrowMaskBy,
            videoCtx,
            videoAuth,
            aiTaskId,
            videoMcp,
            rootDir,
            pythonBin,
            poleStaggerMs,
            taskStore,
            recordWarmSettlement,
          });
          const primaryStage = cubemapResult.stage1Rendered;
          rawGeneratedBytes = cubemapResult.bytes;
          usedBackend = spec.initialPanoBackend;
          jobId = primaryStage.createdRender.videomcp_job_id || primaryStage.createdRender.render_id;
          renderJobId = primaryStage.createdRender.render_id || null;
          const extracted = extractVideoRenderMeta(primaryStage.renderStat, primaryStage.createdRender);
          colabAccount = extracted.account_label;
          accountLabel = extracted.account_label;
          accountId = extracted.account;
          suppliedAccounts = extracted.supplied_accounts;
          rotation = extracted.rotation;
          gpuHardware = extracted.gpu_hardware;
          warmMeta = extracted.warm || {};
          const stageUnits = [cubemapResult.stage1Rendered, cubemapResult.zenithRendered, cubemapResult.nadirRendered]
            .filter(Boolean)
            .reduce((sum, r) => sum + (Number(r.renderStat?.actual_cost_units) || 0), 0);
          receipt = { compute_units: stageUnits, ...(primaryStage.renderStat.backend?.data?.result || {}) };
        } catch (panoCubemapErr) {
          if (
            !origComfyParity &&
            spec.txt2imgReady &&
            VGPUMCP_PRE_S1_FALLBACK_CODES.has(panoCubemapErr?.code) &&
            panoCubemapErr?.details?.outcome_class !== "indeterminate"
          ) {
            fallbackNote = `fallback_from_${panoCubemapErr.code}`;
          } else {
            throw panoCubemapErr;
          }
        }
      } else if (spec.panoUseInpaint || spec.panoUseImg2Img) {
        try {
          const erpDraftDataUrl = `data:image/png;base64,${readFileSync(panoPrep.erpDraftPath).toString("base64")}`;
          const erpMaskDataUrl = spec.panoUseInpaint
            ? `data:image/png;base64,${readFileSync(panoPrep.maskPath).toString("base64")}`
            : null;
          const rendered = await runVideoMcpImageRender({
            videoMcp,
            createPayload: {
              mode: spec.panoUseInpaint ? "sdxl_inpaint" : "sdxl_img2img",
              raw_prompt: true,
              reference_image: erpDraftDataUrl,
              ...(spec.panoUseInpaint ? { mask_image: erpMaskDataUrl, allow_mask_resize: false, grow_mask_by: spec.panoGrowMaskBy } : {}),
              target_width: spec.targetWidth,
              target_height: spec.targetHeight,
              free_text: spec.panoPrompts.prompt,
              negative_prompt: spec.panoPrompts.negativePrompt,
              denoise: spec.panoDenoise,
              ...(spec.panoSteps !== undefined ? { steps: spec.panoSteps } : {}),
              ...(spec.panoCfg !== undefined ? { cfg: spec.panoCfg } : {}),
              ...(spec.panoSampler ? { sampler_name: spec.panoSampler } : {}),
              ...(spec.panoScheduler ? { scheduler: spec.panoScheduler } : {}),
              ...(spec.legacyErpSpec.render ? { render: spec.legacyErpSpec.render } : {}),
              seed: Number.isSafeInteger(payload.seed) ? payload.seed : undefined,
              project_id: payload.stylematch_project_id || null,
            },
            videoCtx,
            videoAuth,
            aiTaskId,
            execTimeoutSeconds: payload.exec_timeout_seconds,
            taskStore,
            recordWarmSettlement,
          });
          if (rendered.ok) {
            rawGeneratedBytes = rendered.imgOut.bytes;
            usedBackend = spec.initialPanoBackend;
            jobId = rendered.createdRender.videomcp_job_id || rendered.createdRender.render_id;
            renderJobId = rendered.createdRender.render_id || null;
            const extracted = extractVideoRenderMeta(rendered.renderStat, rendered.createdRender);
            colabAccount = extracted.account_label;
            accountLabel = extracted.account_label;
            accountId = extracted.account;
            suppliedAccounts = extracted.supplied_accounts;
            rotation = extracted.rotation;
            gpuHardware = extracted.gpu_hardware;
            warmMeta = extracted.warm || {};
            receipt = { compute_units: rendered.renderStat.actual_cost_units, ...(rendered.renderStat.backend?.data?.result || {}) };
          } else if (!origComfyParity && rendered.lowChange && spec.txt2imgReady) {
            fallbackNote = `${spec.initialPanoBackend} returned low_change; fell back to txt2img-sdxl-colab`;
          } else {
            throw Object.assign(new Error(`${spec.initialPanoBackend} returned low_change`), {
              code: "VGPUMCP_PANORAMA_LOW_CHANGE",
              details: {
                job_id: rendered.createdRender?.videomcp_job_id || null,
                render_id: rendered.createdRender?.render_id || null,
                createdRender: rendered.createdRender || null,
              },
            });
          }
        } catch (panoVideoErr) {
          if (
            !origComfyParity &&
            spec.txt2imgReady &&
            VGPUMCP_PRE_S1_FALLBACK_CODES.has(panoVideoErr?.code) &&
            panoVideoErr?.details?.outcome_class !== "indeterminate"
          ) {
            fallbackNote = `fallback_from_${panoVideoErr.code}`;
          } else {
            throw panoVideoErr;
          }
        }
      }

      if (!rawGeneratedBytes) {
        const generated = await vgpuGateway.generate({
          taskId: aiTaskId,
          prompt: spec.panoPrompts.prompt,
          negativePrompt: spec.panoPrompts.negativePrompt,
          ...spec.txt2imgFallbackSpec,
          execTimeoutSeconds: payload.exec_timeout_seconds,
          outputDir: vgpuOutputDir,
          onSlotAcquired: () => {
            recordWarmSettlement?.(null);
            taskStore?.markRunning(aiTaskId);
          },
        });
        rawGeneratedBytes = generated.bytes;
        usedBackend = generated.backend || VGPUMCP_TXT2IMG_BACKEND;
        jobId = generated.jobId;
        colabAccount = generated.account || null;
        accountLabel = generated.account || null;
        accountId = generated.accountId || null;
        suppliedAccounts = generated.suppliedAccounts || null;
        rotation = generated.rotation || null;
        gpuHardware = formatGpuHardware(generated.rotation?.gpu_hardware);
        warmMeta = extractWarmReceiptFields(generated);
        recordWarmSettlement?.({
          ...warmMeta,
          ...(generated.accountId ? { account_id: generated.accountId } : {}),
          ...(generated.account ? { account_label: generated.account } : {}),
        });
        receipt = generated.receipt;
      }

      let erpBytes = rawGeneratedBytes;
      if (cubemapResult) {
        erpBytes = cubemapResult.bytes;
      } else if (origComfyParity) {
        const rawDims = imageDimensions(rawGeneratedBytes, "image/png");
        if (usedBackend === VGPUMCP_TXT2IMG_BACKEND || !rawDims || rawDims.width !== spec.targetWidth || rawDims.height !== spec.targetHeight) {
          erpBytes = ensurePanorama2to1Png(rawGeneratedBytes, { targetWidth: spec.targetWidth, targetHeight: spec.targetHeight, pythonBin });
        }
      } else {
        erpBytes = ensurePanorama2to1Png(rawGeneratedBytes, { targetWidth: spec.targetWidth, targetHeight: spec.targetHeight, pythonBin });
        if (panoPrep?.erpDraftPath && existsSync(panoPrep.erpDraftPath)) {
          erpBytes = compositeKnownPixelsOnEquirectangular(readFileSync(panoPrep.erpDraftPath), erpBytes, { pythonBin });
        }
      }

      const finalPath = join(vgpuOutputDir, `${aiTaskId}.png`);
      writeFileSync(finalPath, erpBytes);
      const finalSha = createHash("sha256").update(erpBytes).digest("hex");
      const qualityReport = inspectGeneratedImage({
        bytes: erpBytes,
        contentType: "image/png",
        expectedWidth: spec.targetWidth,
        expectedHeight: spec.targetHeight,
        outputType: "equirectangular_2_1",
      });
      const stageWarmEntry = (stageRendered) => {
        if (!stageRendered) return {};
        return extractVideoRenderMeta(stageRendered.renderStat, stageRendered.createdRender).warm || {};
      };
      const cubemapMeta = cubemapResult
        ? {
            pano360_mode: "cubemap_poles_v1",
            y0_std: cubemapResult.metrics.y0_std,
            y_last_std: cubemapResult.metrics.y_last_std,
            wrap_seam_mae: cubemapResult.metrics.wrap_seam_mae,
            y0_span: cubemapResult.metrics.y0_span,
            y_last_span: cubemapResult.metrics.y_last_span,
            wrap_ratio: cubemapResult.metrics.wrap_ratio,
            pano360_metrics: cubemapResult.metrics,
            stage_renders: [
              {
                stage: "horizontal_roll",
                render_id: cubemapResult.stage1Rendered?.createdRender?.render_id || null,
                job_id: cubemapResult.stage1Rendered?.createdRender?.videomcp_job_id || null,
                ...stageWarmEntry(cubemapResult.stage1Rendered),
              },
              ...(cubemapResult.zenithRendered
                ? [{
                    stage: "zenith_pole",
                    render_id: cubemapResult.zenithRendered.createdRender?.render_id || null,
                    job_id: cubemapResult.zenithRendered.createdRender?.videomcp_job_id || null,
                    ...stageWarmEntry(cubemapResult.zenithRendered),
                  }]
                : []),
              ...(cubemapResult.nadirRendered
                ? [{
                    stage: "nadir_pole",
                    render_id: cubemapResult.nadirRendered.createdRender?.render_id || null,
                    job_id: cubemapResult.nadirRendered.createdRender?.videomcp_job_id || null,
                    ...stageWarmEntry(cubemapResult.nadirRendered),
                  }]
                : []),
            ],
          }
        : { pano360_mode: "legacy_erp_v1" };

      return {
        outcome: "pipeline_completed",
        status: "completed",
        promptId: jobId,
        modelId: usedBackend,
        outputPath: finalPath,
        outputMimeType: "image/png",
        outputSha256: finalSha,
        qualityReport,
        colabAccount,
        receipt,
        providerMetadata: {
          ...panoMetaBase,
          ...cubemapMeta,
          backend: usedBackend,
          ...(renderJobId ? { render_id: renderJobId } : {}),
          job_id: jobId,
          account: colabAccount,
          account_label: accountLabel,
          account_id: accountId,
          supplied_accounts: suppliedAccounts,
          rotation,
          ...warmMeta,
          ...(gpuHardware ? { gpu_hardware: gpuHardware } : {}),
          fallback_note: fallbackNote,
          postprocessed: cubemapResult ? true : !origComfyParity,
          bytes: erpBytes.length,
          sha256: finalSha,
        },
      };
    } catch (error) {
      error._renderJobId = renderJobId;
      throw error;
    }
  }

  function formatFailure(error, panoMetaBase, initialPanoBackend) {
    const safeMessage = formatUserErrorMessage(error);
    const failedRenderId = error?.details?.render_id || error?.details?.createdRender?.render_id || error?._renderJobId || null;
    const failedJobId = error?.details?.job_id || error?.details?.createdRender?.videomcp_job_id || null;
    return {
      safeMessage,
      promptId: failedJobId || failedRenderId,
      providerMetadata: {
        ...panoMetaBase,
        error_code: error?.code || "VGPUMCP_PANORAMA_FAILED",
        render_id: failedRenderId,
        job_id: failedJobId,
        account: error?.details?.account || null,
        outcome_class: error?.details?.outcome_class || null,
      },
      colabAccount: error?.details?.account || null,
      refundReason: safeMessage || "360° 全景生圖失敗自動退回點數",
      modelName: initialPanoBackend,
    };
  }

  return {
    name: "pano360_cubemap",
    cubemapEnabled,
    poleStaggerMs,
    buildComputeSpec: (args) => buildComputeSpec({ origComfyParity, cubemapEnabled, ...args }),
    execute,
    formatFailure,
  };
}
