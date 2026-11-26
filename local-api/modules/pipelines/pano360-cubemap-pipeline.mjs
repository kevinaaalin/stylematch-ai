import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
import {
  PITCHED_RING_SEQUENCE,
  PITCHED_VIEW_CFG,
  PITCHED_VIEW_DENOISE,
  PITCHED_VIEW_FOV,
  PITCHED_VIEW_SIZE,
  PITCHED_VIEW_STEPS,
  buildPano360PitchedPrompts,
  buildPano360PolePrompts,
  buildStageWarmEntry,
  runPano360Python,
} from "./pano360-v2-helpers.mjs";

export { buildPano360PitchedPrompts, buildPano360PolePrompts };

export function isPano360CubemapPolesEnabled(env = process.env) {
  return !["0", "false", "off", "no"].includes(String(env.PANO360_CUBEMAP_POLES ?? "true").trim().toLowerCase());
}

export function resolvePano360PoleStaggerMs(env = process.env) {
  const parsed = Number(env.PANO360_POLE_STAGGER_MS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 6000;
}

export const PANO360_HYBRID_MODES = Object.freeze(["auto", "full_6dir_stitch", "pitch_locked_4dir", "ai_polar_4dir"]);

export function resolvePano360Mode(payload = {}) {
  const raw = String(
    payload?.pano360_mode
      || payload?.operation?.pano360_mode
      || payload?.source_content?.panorama_capture?.pano360_mode
      || "auto",
  ).trim();
  return PANO360_HYBRID_MODES.includes(raw) ? raw : "auto";
}

/**
 * Pure A55 compute spec builder for Hybrid V3 (6-dir full stitch, 4-dir pitch-locked CPU,
 * V2 Human-Eye 3D Continuous 360°) & legacy ERP / txt2img fallback.
 * Strictly forbids `render.width`, `render.height`, and `render.denoise` on all `sdxl_inpaint` stage specs.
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
    || (!sourceUrls.length && !panoPrep?.manifest?.has_ceiling && !panoPrep?.manifest?.has_floor)
    || (Number.isFinite(maskRatio) && maskRatio > 0.99),
  );
  const requestedPanoMode = resolvePano360Mode(payload);
  const hasCeiling = Boolean(panoPrep?.manifest?.has_ceiling);
  const hasFloor = Boolean(panoPrep?.manifest?.has_floor);
  const missingAfterSliverRaw = Number(panoPrep?.manifest?.missing_ratio_after_sliver_fill ?? panoPrep?.manifest?.missing_ratio);
  const missingAfterSliver = Number.isFinite(missingAfterSliverRaw) ? missingAfterSliverRaw : null;
  const horizontalGapRatioRaw = Number(panoPrep?.manifest?.horizontal_stitch?.horizontal_gap_ratio ?? panoPrep?.manifest?.horizontal_gap_ratio);
  const horizontalGapRatio = Number.isFinite(horizontalGapRatioRaw) ? horizontalGapRatioRaw : null;

  const full6DirEligible = Boolean(
    hasPanoDraft
    && !isConceptOnly
    && hasCeiling
    && hasFloor
    && (requestedPanoMode === "auto" || requestedPanoMode === "full_6dir_stitch")
    && missingAfterSliver !== null
    && missingAfterSliver <= 0.005,
  );
  const pitchLocked4DirEligible = Boolean(
    hasPanoDraft
    && !isConceptOnly
    && !full6DirEligible
    && requestedPanoMode === "pitch_locked_4dir",
  );
  const cpuOnly = full6DirEligible || pitchLocked4DirEligible;

  const validPanoMaskRange = !Number.isFinite(maskRatio) || (maskRatio >= 0.01 && maskRatio <= 0.99);
  const panoUseInpaint = !cpuOnly && (origComfyParity
    ? Boolean(videoRunReady && hasPanoDraft && hasPanoMask && validPanoMaskRange)
    : Boolean(videoRunReady && !panoPrep?.manifest?.concept_only && hasPanoDraft && hasPanoMask && validPanoMaskRange));
  const panoUseImg2Img = !cpuOnly && (origComfyParity
    ? Boolean(videoRunReady && !panoUseInpaint && !isConceptOnly && hasPanoDraft && Number.isFinite(maskRatio) && maskRatio < 0.01)
    : Boolean(videoRunReady && !panoPrep?.manifest?.concept_only && hasPanoDraft && Number.isFinite(maskRatio) && maskRatio < 0.01));

  const panoUseCubemapPoles = Boolean(!cpuOnly && cubemapEnabled && panoUseInpaint);
  const skipStage1 = Boolean(
    panoUseCubemapPoles
    && horizontalGapRatio !== null
    && horizontalGapRatio === 0
    && !isConceptOnly,
  );
  const panoStitchMode = full6DirEligible
    ? "full_6dir_stitch"
    : pitchLocked4DirEligible
      ? "pitch_locked_4dir"
      : panoUseCubemapPoles
        ? "ai_polar_4dir"
        : "legacy_erp_v1";
  const manifestBounds = panoPrep?.manifest?.valid_pitch_bounds || {};
  const viewerConstraints = full6DirEligible
    ? { pitch_locked: false, min_pitch_deg: -90, max_pitch_deg: 90 }
    : pitchLocked4DirEligible
      ? {
          pitch_locked: true,
          min_pitch_deg: Number.isFinite(Number(manifestBounds.min_pitch_deg)) ? Number(manifestBounds.min_pitch_deg) : -30,
          max_pitch_deg: Number.isFinite(Number(manifestBounds.max_pitch_deg)) ? Number(manifestBounds.max_pitch_deg) : 30,
        }
      : { pitch_locked: false, min_pitch_deg: -85, max_pitch_deg: 85 };

  const initialPanoBackend = full6DirEligible
    ? "cpu-pano360-6dir-stitch"
    : pitchLocked4DirEligible
      ? "cpu-pano360-4dir-pitchlock"
      : panoUseInpaint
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
  const panoInpaintMode = panoUseInpaint ? (panoUseCubemapPoles ? "latent_noise_mask" : "vae_encode_for_inpaint") : null;
  const panoDenoise = panoUseCubemapPoles
    ? (skipStage1 ? PITCHED_VIEW_DENOISE : 1.0)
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

  const polePrompts = buildPano360PolePrompts({
    userPrompt: payload.prompt,
    baseNegativePrompt: panoPrompts.negativePrompt,
  });
  const pitchedCeilingPrompts = buildPano360PitchedPrompts({
    userPrompt: payload.prompt,
    baseNegativePrompt: panoPrompts.negativePrompt,
    ring: "ceiling",
  });
  const pitchedFloorPrompts = buildPano360PitchedPrompts({
    userPrompt: payload.prompt,
    baseNegativePrompt: panoPrompts.negativePrompt,
    ring: "floor",
  });

  const poleRender = {
    steps: 26,
    cfg: 6.5,
    sampler_name: panoSampler || ORIG_COMFY_PANORAMA_RENDER.sampler_name,
    scheduler: panoScheduler || ORIG_COMFY_PANORAMA_RENDER.scheduler,
    grow_mask_by: stage1Grow,
  };
  assertInpaintRenderSpec(poleRender);

  const pitchedRender = {
    steps: PITCHED_VIEW_STEPS,
    cfg: PITCHED_VIEW_CFG,
    sampler_name: panoSampler || ORIG_COMFY_PANORAMA_RENDER.sampler_name,
    scheduler: panoScheduler || ORIG_COMFY_PANORAMA_RENDER.scheduler,
    grow_mask_by: stage1Grow,
    inpaint_mode: "latent_noise_mask",
  };
  assertInpaintRenderSpec(pitchedRender);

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
    mode: full6DirEligible ? "pano360_full_6dir_stitch" : pitchLocked4DirEligible ? "pano360_pitch_locked_4dir" : (panoUseCubemapPoles ? "pano360_cubemap" : "pano360_legacy"),
    requestedPanoMode,
    panoStitchMode,
    cpuOnly,
    gpuUsed: !cpuOnly,
    viewerConstraints,
    hasCeiling,
    hasFloor,
    targetWidth: w,
    targetHeight: h,
    hasPanoDraft,
    hasPanoMask,
    isConceptOnly,
    panoUseInpaint,
    panoUseImg2Img,
    panoUseCubemapPoles,
    horizontalGapRatio,
    skipStage1,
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
      skipped: skipStage1,
    },
    pitchedCeilingSpec: {
      mode: "sdxl_inpaint",
      backend: SDXL_INPAINT_BACKEND,
      render: { ...pitchedRender },
      denoise: PITCHED_VIEW_DENOISE,
      target_width: PITCHED_VIEW_SIZE,
      target_height: PITCHED_VIEW_SIZE,
      prompt: pitchedCeilingPrompts.prompt,
      negative_prompt: pitchedCeilingPrompts.negativePrompt,
    },
    pitchedFloorSpec: {
      mode: "sdxl_inpaint",
      backend: SDXL_INPAINT_BACKEND,
      render: { ...pitchedRender },
      denoise: PITCHED_VIEW_DENOISE,
      target_width: PITCHED_VIEW_SIZE,
      target_height: PITCHED_VIEW_SIZE,
      prompt: pitchedFloorPrompts.prompt,
      negative_prompt: pitchedFloorPrompts.negativePrompt,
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
  skipStage1 = false,
  videoCtx,
  videoAuth,
  aiTaskId,
  videoMcp,
  rootDir,
  pythonBin = "python3",
  taskStore = null,
  recordWarmSettlement = null,
}) {
  const scriptPath = join(rootDir, "scripts", "pano360_polar_cubemap.py");
  const runPy = (args) => runPano360Python({ scriptPath, args, rootDir, pythonBin });

  const taskDir = panoPrep.taskDir;
  const baseSeed = Number.isSafeInteger(payload.seed) ? payload.seed : undefined;
  const stage1Grow = Number.isInteger(Number(growMaskBy)) ? Number(growMaskBy) : 12;
  const perStageTimeout = Math.max(Number(payload.exec_timeout_seconds) || 0, 900);

  const workingErpPath = join(taskDir, "v2-working-erp.png");
  const workingKnownMaskPath = join(taskDir, "v2-working-known.png");
  let stage1Rendered = null;
  let rollMeta = null;

  if (!skipStage1) {
    const rolledPath = join(taskDir, "erp-rolled.png");
    const rolledMaskPath = join(taskDir, "erp-rolled-mask.png");
    const rollManifestPath = join(taskDir, "roll-manifest.json");
    rollMeta = await runPy([
      "prepare-horizontal-roll",
      "--erp", panoPrep.erpDraftPath,
      "--seam-mask", panoPrep.maskPath,
      ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
      "--output", rolledPath,
      "--mask-output", rolledMaskPath,
      "--manifest-output", rollManifestPath,
    ]);

    const stage1Steps = 28;
    const stage1Cfg = 6.5;
    const stage1Render = { steps: stage1Steps, cfg: stage1Cfg, sampler_name: samplerName, scheduler, grow_mask_by: stage1Grow };
    assertInpaintRenderSpec(stage1Render);

    stage1Rendered = await runVideoMcpImageRender({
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
      execTimeoutSeconds: perStageTimeout,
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
    await runPy([
      "unroll-and-extract-poles",
      "--inpainted-erp", stage1OutPath,
      "--draft-erp", panoPrep.erpDraftPath,
      "--seam-mask", panoPrep.maskPath,
      ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
      "--rolled-mask", rolledMaskPath,
      "--unrolled-output", workingErpPath,
      "--known-mask-output", workingKnownMaskPath,
      "--zenith-face", join(taskDir, "stage1-zenith-tmp.png"),
      "--zenith-mask", join(taskDir, "stage1-zenith-mask-tmp.png"),
      "--nadir-face", join(taskDir, "stage1-nadir-tmp.png"),
      "--nadir-mask", join(taskDir, "stage1-nadir-mask-tmp.png"),
      "--face-size", "256",
      "--face-fov", "124",
    ]);
  } else {
    copyFileSync(panoPrep.erpDraftPath, workingErpPath);
    if (panoPrep.validMaskPath && existsSync(panoPrep.validMaskPath)) {
      copyFileSync(panoPrep.validMaskPath, workingKnownMaskPath);
    } else {
      await runPy([
        "prepare-horizontal-roll",
        "--erp", panoPrep.erpDraftPath,
        "--seam-mask", panoPrep.maskPath,
        "--output", join(taskDir, "tmp-roll.png"),
        "--mask-output", workingKnownMaskPath,
      ]);
      copyFileSync(panoPrep.erpDraftPath, workingErpPath);
    }
  }

  const pitchedPrompts = {
    ceiling: buildPano360PitchedPrompts({ userPrompt: payload.prompt, baseNegativePrompt: panoPrompts.negativePrompt, ring: "ceiling" }),
    floor: buildPano360PitchedPrompts({ userPrompt: payload.prompt, baseNegativePrompt: panoPrompts.negativePrompt, ring: "floor" }),
  };

  const pitchedStages = [];
  const pitchedRender = {
    steps: PITCHED_VIEW_STEPS,
    cfg: PITCHED_VIEW_CFG,
    sampler_name: samplerName,
    scheduler,
    grow_mask_by: stage1Grow,
    inpaint_mode: "latent_noise_mask",
  };
  assertInpaintRenderSpec(pitchedRender);

  for (let idx = 0; idx < PITCHED_RING_SEQUENCE.length; idx += 1) {
    const { ring, yaw, pitch, stage } = PITCHED_RING_SEQUENCE[idx];
    const viewInPath = join(taskDir, `${stage}-in.png`);
    const viewMaskPath = join(taskDir, `${stage}-mask.png`);
    const viewAfterPath = join(taskDir, `${stage}-after.png`);
    const prepView = await runPy([
      "prepare-pitched-view",
      "--erp", workingErpPath,
      "--known-mask", workingKnownMaskPath,
      "--yaw", String(yaw),
      "--pitch", String(pitch),
      "--fov", String(PITCHED_VIEW_FOV),
      "--size", String(PITCHED_VIEW_SIZE),
      "--output", viewInPath,
      "--mask-output", viewMaskPath,
    ]);

    const cov = Number(prepView.mask_coverage_ratio);
    if (!Number.isFinite(cov) || cov < 0.01 || cov > 0.99) {
      pitchedStages.push({ stage, rendered: null, skipped: true, mask_coverage_ratio: cov });
      continue;
    }

    const activePrompt = pitchedPrompts[ring];
    const rendered = await runVideoMcpImageRender({
      videoMcp,
      createPayload: {
        mode: "sdxl_inpaint",
        raw_prompt: true,
        reference_image: `data:image/png;base64,${readFileSync(viewInPath).toString("base64")}`,
        mask_image: `data:image/png;base64,${readFileSync(viewMaskPath).toString("base64")}`,
        allow_mask_resize: false,
        grow_mask_by: stage1Grow,
        inpaint_mode: "latent_noise_mask",
        target_width: PITCHED_VIEW_SIZE,
        target_height: PITCHED_VIEW_SIZE,
        free_text: activePrompt.prompt,
        negative_prompt: activePrompt.negativePrompt,
        denoise: PITCHED_VIEW_DENOISE,
        steps: PITCHED_VIEW_STEPS,
        cfg: PITCHED_VIEW_CFG,
        sampler_name: samplerName,
        scheduler,
        render: { ...pitchedRender },
        seed: baseSeed !== undefined ? baseSeed + idx + 1 : undefined,
        project_id: payload.stylematch_project_id || null,
      },
      videoCtx,
      videoAuth,
      aiTaskId,
      execTimeoutSeconds: perStageTimeout,
      taskStore,
      recordWarmSettlement,
    });

    if (rendered.ok) {
      writeFileSync(viewAfterPath, rendered.imgOut.bytes);
      pitchedStages.push({ stage, rendered, skipped: false, mask_coverage_ratio: cov });
    } else if (rendered.lowChange && idx > 0) {
      copyFileSync(viewInPath, viewAfterPath);
      pitchedStages.push({ stage, rendered: null, skipped: false, low_change_harmonic_kept: true, mask_coverage_ratio: cov });
    } else {
      throw Object.assign(new Error(`${SDXL_INPAINT_BACKEND} ${stage} returned low_change`), {
        code: "VGPUMCP_PANORAMA_LOW_CHANGE",
        details: {
          job_id: rendered.createdRender?.videomcp_job_id || null,
          render_id: rendered.createdRender?.render_id || null,
          createdRender: rendered.createdRender || null,
        },
      });
    }

    await runPy([
      "merge-pitched-view",
      "--erp", workingErpPath,
      "--known-mask", workingKnownMaskPath,
      "--view-after", viewAfterPath,
      "--view-mask", viewMaskPath,
      "--yaw", String(yaw),
      "--pitch", String(pitch),
      "--fov", String(PITCHED_VIEW_FOV),
      ...(panoPrep.validMaskPath ? ["--strict-photo-mask", panoPrep.validMaskPath] : []),
      "--output-erp", workingErpPath,
      "--output-known-mask", workingKnownMaskPath,
    ]);
  }

  const finalPanoPath = join(taskDir, "final-erp.png");
  const metricsPath = join(taskDir, "compose-metrics.json");
  const metrics = await runPy([
    "close-polar-caps",
    "--erp", workingErpPath,
    "--known-mask", workingKnownMaskPath,
    ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
    "--seam-mask", panoPrep.maskPath,
    "--draft-erp", panoPrep.erpDraftPath,
    "--output", finalPanoPath,
    "--metrics-output", metricsPath,
  ]);

  return {
    bytes: readFileSync(finalPanoPath),
    metrics,
    rollMeta,
    skipStage1,
    stage1Rendered,
    pitchedStages,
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

      if (spec.cpuOnly) {
        const cpuSourcePath = (panoPrep?.erpRgbPath && existsSync(panoPrep.erpRgbPath)) ? panoPrep.erpRgbPath : panoPrep?.erpDraftPath;
        const rawCpuBytes = readFileSync(cpuSourcePath);
        const erpBytes = panoPrep?.erpRgbPath && existsSync(panoPrep.erpRgbPath)
          ? rawCpuBytes
          : ensurePanorama2to1Png(rawCpuBytes, { targetWidth: spec.targetWidth, targetHeight: spec.targetHeight, pythonBin });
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
        const manifestErp = panoPrep?.manifest?.erp_metrics || {};
        const pano360Metrics = {
          ...manifestErp,
          coverage_ratio: panoPrep?.manifest?.coverage_ratio ?? null,
          missing_ratio: panoPrep?.manifest?.missing_ratio ?? null,
          missing_ratio_after_sliver_fill: panoPrep?.manifest?.missing_ratio_after_sliver_fill ?? null,
          horizontal_gap_ratio: spec.horizontalGapRatio,
        };
        return {
          outcome: "pipeline_completed",
          status: "completed",
          promptId: `cpu_${aiTaskId}`,
          modelId: spec.initialPanoBackend,
          outputPath: finalPath,
          outputMimeType: "image/png",
          outputSha256: finalSha,
          qualityReport,
          colabAccount: null,
          receipt: { compute_units: 0, gpu_seconds: 0 },
          usageProvider: "cpu",
          providerMetadata: {
            ...panoMetaBase,
            pano360_mode: spec.panoStitchMode,
            pano360_stitch_mode: spec.panoStitchMode,
            gpu_used: false,
            viewer_constraints: spec.viewerConstraints,
            coverage_ratio: panoPrep?.manifest?.coverage_ratio ?? null,
            missing_ratio: panoPrep?.manifest?.missing_ratio ?? null,
            missing_ratio_after_sliver_fill: panoPrep?.manifest?.missing_ratio_after_sliver_fill ?? null,
            horizontal_gap_ratio: spec.horizontalGapRatio,
            y0_std: manifestErp.y0_std ?? null,
            y_last_std: manifestErp.y_last_std ?? null,
            wrap_seam_mae: manifestErp.wrap_seam_mae ?? null,
            wrap_ratio: manifestErp.wrap_ratio ?? null,
            pano360_metrics: pano360Metrics,
            backend: spec.initialPanoBackend,
            job_id: `cpu_${aiTaskId}`,
            stage_renders: [{ stage: spec.panoStitchMode, engine: "cpu", gpu_used: false, skipped: false }],
            postprocessed: true,
            bytes: erpBytes.length,
            sha256: finalSha,
          },
        };
      }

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
            skipStage1: spec.skipStage1,
            videoCtx,
            videoAuth,
            aiTaskId,
            videoMcp,
            rootDir,
            pythonBin,
            taskStore,
            recordWarmSettlement,
          });
          const allRendered = [
            cubemapResult.stage1Rendered,
            ...cubemapResult.pitchedStages.map((s) => s.rendered),
          ].filter(Boolean);
          const primaryStage = allRendered[0] || null;
          rawGeneratedBytes = cubemapResult.bytes;
          usedBackend = spec.initialPanoBackend;
          if (primaryStage) {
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
            const stageUnits = allRendered.reduce((sum, r) => sum + (Number(r.renderStat?.actual_cost_units) || 0), 0);
            receipt = { compute_units: stageUnits, ...(primaryStage.renderStat.backend?.data?.result || {}) };
          }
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
      const cubemapMeta = cubemapResult
        ? {
            pano360_mode: "human_eye_pitched_v2",
            pano360_stitch_mode: spec.panoStitchMode,
            gpu_used: true,
            viewer_constraints: spec.viewerConstraints,
            stage1_skipped: Boolean(cubemapResult.skipStage1),
            horizontal_gap_ratio: spec.horizontalGapRatio,
            y0_std: cubemapResult.metrics.y0_std,
            y_last_std: cubemapResult.metrics.y_last_std,
            wrap_seam_mae: cubemapResult.metrics.wrap_seam_mae,
            y0_span: cubemapResult.metrics.y0_span,
            y_last_span: cubemapResult.metrics.y_last_span,
            wrap_ratio: cubemapResult.metrics.wrap_ratio,
            pano360_metrics: cubemapResult.metrics,
            stage_renders: [
              ...(cubemapResult.stage1Rendered
                ? [buildStageWarmEntry("horizontal_roll", cubemapResult.stage1Rendered)]
                : [{ stage: "horizontal_roll", skipped: true }]),
              ...cubemapResult.pitchedStages.map((s) =>
                buildStageWarmEntry(s.stage, s.rendered, {
                  ...(s.skipped ? { skipped: true } : {}),
                  ...(s.low_change_harmonic_kept ? { low_change_harmonic_kept: true } : {}),
                  mask_coverage_ratio: s.mask_coverage_ratio,
                }),
              ),
            ],
          }
        : {
            pano360_mode: "legacy_erp_v1",
            pano360_stitch_mode: spec.panoStitchMode,
            gpu_used: true,
            viewer_constraints: spec.viewerConstraints,
          };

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
