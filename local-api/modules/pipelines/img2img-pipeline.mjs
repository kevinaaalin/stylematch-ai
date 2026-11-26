import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { photoDesignPolicy } from "../../../src/lib/photoDesignPolicy.js";
import { imageDimensions, inspectGeneratedImage } from "../../ai-quality.mjs";
import {
  ORIG_COMFY_CHECKPOINT,
  ORIG_COMFY_SDXL_RENDER,
  buildOrigComfySdxlPrompts,
  resolveSdxlCanvasDimensions,
  selectVgpuSourceRoute as selectVgpuSourceRouteHelper,
} from "../../comfy-parity.mjs";
import { extractNodeImageTraits } from "../media/media-facade.mjs";
import {
  FIXED_TXT2IMG_CANVAS,
  VGPUMCP_TXT2IMG_BACKEND,
  VIDEOMCP_PRE_S1_FAILOVER_CODES,
  extractWarmReceiptFields,
  formatUserErrorMessage,
  interpretVideoJobStatus,
  pickRotationInfo,
} from "../vgpu-gateway/index.mjs";

export const VIDEOMCP_BACKEND_NAME = "interior-restyle-colab";
export const SDXL_INPAINT_BACKEND = "sdxl-inpaint-colab";
export const SDXL_IMG2IMG_BACKEND = "sdxl-img2img-colab";
export const SDXL_IPADAPTER_BACKEND = "sdxl-ipadapter-colab";

export const VGPUMCP_PRE_S1_FALLBACK_CODES = new Set([
  ...VIDEOMCP_PRE_S1_FAILOVER_CODES,
  "VIDEO_RUN_DISABLED",
  "VIDEOMCP_UNAVAILABLE",
  "VGPU_ACCOUNT_BLOCKED",
  "VIDEOMCP_REFUSED",
  "VMCP_ACCOUNT_COOLDOWN_ACTIVE",
  "VMCP_ACCOUNT_COOLDOWN",
  "VMCP_QUOTA_EXCEEDED",
  "VMCP_INSUFFICIENT_CREDITS",
  "VMCP_ACCOUNT_INVALID",
  "VIDEOMCP_PRE_S1_EXHAUSTED",
]);

export function formatGpuHardware(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" || typeof value === "number") return String(value);
  const devices = Array.isArray(value?.devices) ? value.devices : Array.isArray(value) ? value : null;
  if (devices) {
    const text = devices
      .map((d) =>
        typeof d === "string"
          ? d
          : [d?.name, d?.vram_total_mib ? `${d.vram_total_mib} MiB` : null, d?.driver_version ? `driver ${d.driver_version}` : null]
              .filter(Boolean)
              .join(" · "),
      )
      .filter(Boolean)
      .join("; ");
    return text || null;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

export function selectVgpuSourceRoute(options = {}) {
  return selectVgpuSourceRouteHelper({
    ...options,
    origComfyParity: options.origComfyParity ?? false,
    backends: options.backends || {
      inpaint: SDXL_INPAINT_BACKEND,
      img2img: SDXL_IMG2IMG_BACKEND,
      ipadapter: SDXL_IPADAPTER_BACKEND,
      restyle: VIDEOMCP_BACKEND_NAME,
      txt2img: VGPUMCP_TXT2IMG_BACKEND,
    },
  });
}

export function extractVideoRenderMeta(renderStat = {}, createdRender = {}) {
  const rotation =
    pickRotationInfo(
      renderStat?.backend?.data,
      renderStat?.backend?.data?.rotation,
      renderStat?.backend?.data?.result?.data,
      renderStat?.backend,
      renderStat,
    ) || null;
  const gpuHardwareRaw =
    rotation?.gpu_hardware ??
    renderStat?.backend?.data?.gpu_hardware ??
    renderStat?.backend?.data?.rotation?.gpu_hardware ??
    renderStat?.backend?.data?.result?.data?.gpu_hardware ??
    null;
  const warm = extractWarmReceiptFields(
    renderStat,
    renderStat?.backend?.data?.result?.data,
    renderStat?.backend?.data?.result,
    renderStat?.backend?.data,
    renderStat?.backend,
  );
  return {
    account: renderStat?.account || null,
    account_label: renderStat?.account_label || createdRender?.client_account || renderStat?.account || null,
    supplied_accounts: renderStat?.supplied_accounts || null,
    rotation,
    gpu_hardware: formatGpuHardware(gpuHardwareRaw),
    warm,
  };
}

/**
 * Shared render polling loop across A52 (`img2img`), A53 (`inpaint`), and A55 (`pano360`).
 */
export async function runVideoMcpImageRender({
  videoMcp,
  createPayload,
  videoCtx,
  videoAuth,
  aiTaskId,
  execTimeoutSeconds,
  taskStore = null,
  recordWarmSettlement = null,
  pollIntervalMs = 1500,
}) {
  let createdRender = null;
  try {
    createdRender = await videoMcp.create(createPayload, videoCtx, videoAuth);
    await videoMcp.authorizeAndRun(createdRender.render_id, videoCtx, videoAuth, {
      bypassDailyQuota: true,
      bypassTrialBudget: true,
    });
    taskStore?.markRunning(aiTaskId, createdRender.videomcp_job_id || createdRender.render_id);
    recordWarmSettlement?.(null);

    let renderStat = await videoMcp.status(createdRender.render_id, videoCtx, videoAuth);
    const pollDeadline = Date.now() + (Number(execTimeoutSeconds) || 600) * 1000;
    while (!renderStat.final && ["running", "queued"].includes(renderStat.status) && Date.now() < pollDeadline) {
      await new Promise((r) => setTimeout(r, pollIntervalMs));
      renderStat = await videoMcp.status(createdRender.render_id, videoCtx, videoAuth);
    }
    if (renderStat.status === "completed") {
      recordWarmSettlement?.({
        ...extractWarmReceiptFields(
          renderStat,
          renderStat?.backend?.data?.result?.data,
          renderStat?.backend?.data?.result,
          renderStat?.backend?.data,
          renderStat?.backend,
        ),
        ...(renderStat?.account ? { account_id: renderStat.account } : {}),
        ...(renderStat?.account_label ? { account_label: renderStat.account_label } : {}),
      });
      const imgOut = videoMcp.readImage(createdRender.render_id, videoCtx, "after", videoAuth);
      return { ok: true, createdRender, renderStat, imgOut };
    }
    if (renderStat.status === "low_change") {
      return { ok: false, lowChange: true, createdRender, renderStat };
    }
    if (["running", "queued"].includes(renderStat.status)) {
      throw Object.assign(
        new Error(`vgpumcp render ${createdRender.videomcp_job_id || createdRender.render_id} timed out waiting for completion.`),
        {
          code: "VIDEOMCP_TIMEOUT",
          status: 504,
          details: { job_id: createdRender.videomcp_job_id, outcome_class: "indeterminate", createdRender },
        },
      );
    }
    const interpreted = renderStat.backend ? interpretVideoJobStatus(renderStat.backend) : null;
    const errCode =
      (interpreted?.code && interpreted.code !== "VMCP_OK" ? interpreted.code : null) ||
      renderStat.receipt_code ||
      renderStat.transport_error ||
      (interpreted?.indeterminate || renderStat.status === "unknown"
        ? "VGPUMCP_JOB_INDETERMINATE"
        : "VGPUMCP_IMG2IMG_FAILED");
    const outcomeClass =
      interpreted?.indeterminate || renderStat.status === "unknown"
        ? "indeterminate"
        : interpreted?.outcome || renderStat.status;
    throw Object.assign(
      new Error(renderStat.message || interpreted?.message || `vgpumcp render ${outcomeClass} (${errCode})`),
      {
        code: errCode,
        details: {
          job_id: createdRender.videomcp_job_id,
          outcome_class: outcomeClass,
          outcome: interpreted?.outcome || null,
          phase: interpreted?.phase || null,
          teardown_code: interpreted?.teardownCode || null,
          createdRender,
        },
      },
    );
  } catch (err) {
    if (err && typeof err === "object") {
      err.details = { ...(err.details || {}), createdRender };
    }
    throw err;
  }
}

/**
 * Pure A52 payload & compute spec builder for `sdxl_img2img`, `sdxl_ipadapter`, and `interior-restyle-colab`.
 * Explicitly sets `render.width` and `render.height` (plus IP-Adapter weights when applicable).
 */
export function buildComputeSpec({
  payload = {},
  operation = {},
  route = {},
  sourceDims = null,
  primarySource = null,
  extraSources = [],
  origComfyParity = false,
  runVideoRoute = true,
  defaultNegativePrompt = "low quality, blurry, distorted, watermark, text, unsafe construction detail",
  fallbackWidth = 1024,
  fallbackHeight = 1024,
} = {}) {
  const mode = route.mode || (runVideoRoute ? "interior_restyle" : "reference_conditioned_txt2img");
  const isIpAdapter = mode === "sdxl_ipadapter";
  const isSdxlImg2Img = mode === "sdxl_img2img" || isIpAdapter;
  const sdxlCanvas = (origComfyParity || isSdxlImg2Img)
    ? resolveSdxlCanvasDimensions({
        requestedWidth: payload.width,
        requestedHeight: payload.height,
        sourceWidth: sourceDims?.width,
        sourceHeight: sourceDims?.height,
      })
    : null;

  const initW = sdxlCanvas?.width || sourceDims?.width || (runVideoRoute ? fallbackWidth : FIXED_TXT2IMG_CANVAS.width);
  const initH = sdxlCanvas?.height || sourceDims?.height || (runVideoRoute ? fallbackHeight : FIXED_TXT2IMG_CANVAS.height);

  const steps = origComfyParity
    ? (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : ORIG_COMFY_SDXL_RENDER.steps)
    : (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : undefined);
  const cfg = origComfyParity
    ? (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : ORIG_COMFY_SDXL_RENDER.cfg)
    : (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : undefined);
  const samplerName = origComfyParity ? (payload.sampler_name || ORIG_COMFY_SDXL_RENDER.sampler_name) : undefined;
  const scheduler = origComfyParity ? (payload.scheduler || ORIG_COMFY_SDXL_RENDER.scheduler) : undefined;
  const denoise = origComfyParity
    ? (Number.isFinite(Number(payload.denoise)) ? Number(payload.denoise) : (route.defaultDenoise ?? ORIG_COMFY_SDXL_RENDER.denoise))
    : route.defaultDenoise;

  const creativeMode = operation.creative_mode || payload.source_content?.creative_mode || null;
  const space = operation.space || payload.room || null;
  const parityPrompts = origComfyParity
    ? buildOrigComfySdxlPrompts({
        prompt: payload.prompt,
        negativePrompt: defaultNegativePrompt,
        creativeMode,
        space,
        applyPhotoPolicy: true,
      })
    : null;
  const legacyPhotoPolicy = !origComfyParity && creativeMode ? photoDesignPolicy(creativeMode, space) : null;
  const stylePrompt = parityPrompts
    ? parityPrompts.prompt
    : legacyPhotoPolicy
      ? `${legacyPhotoPolicy.prompt} ${String(payload.prompt || "").trim()}`
      : String(payload.prompt || "").trim();
  const negPrompt = parityPrompts
    ? parityPrompts.negativePrompt
    : legacyPhotoPolicy?.negative
      ? `${defaultNegativePrompt}, ${legacyPhotoPolicy.negative}`
      : defaultNegativePrompt;

  const ipWeight = isIpAdapter && Number.isFinite(Number(operation.ipadapter_weight))
    ? Number(operation.ipadapter_weight)
    : undefined;
  const ipEndAt = isIpAdapter && Number.isFinite(Number(operation.ipadapter_end_at))
    ? Number(operation.ipadapter_end_at)
    : undefined;

  const render = {
    ...(steps !== undefined ? { steps } : {}),
    ...(cfg !== undefined ? { cfg } : {}),
    ...(samplerName ? { sampler_name: samplerName } : {}),
    ...(scheduler ? { scheduler } : {}),
    ...(isSdxlImg2Img ? { width: initW, height: initH } : {}),
    ...(ipWeight !== undefined ? { ipadapter_weight: ipWeight } : {}),
    ...(ipEndAt !== undefined ? { ipadapter_end_at: ipEndAt } : {}),
  };

  const parityRenderSpec = origComfyParity ? render : undefined;

  const createPayload = {
    reference_image: primarySource?.dataUrl || null,
    ...(origComfyParity ? { target_width: initW, target_height: initH } : {}),
    ...(isIpAdapter
      ? {
          extra_reference_images: extraSources.map((entry) => entry.dataUrl),
          ...(ipWeight !== undefined ? { ipadapter_weight: ipWeight } : {}),
          ...(ipEndAt !== undefined ? { ipadapter_end_at: ipEndAt } : {}),
        }
      : {}),
    ...(route.mode ? { mode: route.mode } : {}),
    ...(route.rawPrompt ? { raw_prompt: true } : {}),
    ...(denoise != null ? { denoise } : {}),
    ...(steps !== undefined ? { steps } : {}),
    ...(cfg !== undefined ? { cfg } : {}),
    ...(samplerName ? { sampler_name: samplerName } : {}),
    ...(scheduler ? { scheduler } : {}),
    ...(parityRenderSpec ? { render: parityRenderSpec } : {}),
    style_id: payload.style_id || "modern",
    room: payload.room || operation.space || "客廳",
    free_text: stylePrompt,
    negative_prompt: negPrompt,
    seed: Number.isSafeInteger(payload.seed) ? payload.seed : undefined,
    project_id: payload.stylematch_project_id || null,
  };

  const backend = runVideoRoute ? (route.backend || SDXL_IMG2IMG_BACKEND) : VGPUMCP_TXT2IMG_BACKEND;
  const workflowVersion = runVideoRoute ? (route.workflowVersion || "vgpumcp-sdxl-img2img-colab-v1") : "vgpumcp-img2img-synthesis-v1";

  return {
    mode,
    backend,
    workflowVersion,
    canvas: { width: initW, height: initH },
    render,
    denoise,
    steps,
    cfg,
    sampler_name: samplerName,
    scheduler,
    negativePrompt: parityPrompts?.negativePrompt ?? defaultNegativePrompt,
    createPayload,
  };
}

export function createImg2ImgPipeline({
  vgpuGateway,
  videoMcp,
  dataDir,
  pythonBin = "python3",
  origComfyParity = false,
  checkpoint = ORIG_COMFY_CHECKPOINT,
  recordWarmSettlement,
} = {}) {
  function persistVideoResult({ aiTaskId, payload, backendUsed, workflowUsed, rendered, sourceMetaBase, initW, initH }) {
    const vgpuOutputDir = join(dataDir, "vgpumcp-txt2img");
    mkdirSync(vgpuOutputDir, { recursive: true });
    const { createdRender, renderStat, imgOut } = rendered;
    const finalPath = join(vgpuOutputDir, `${aiTaskId}.png`);
    writeFileSync(finalPath, imgOut.bytes);
    const actualSha = createHash("sha256").update(imgOut.bytes).digest("hex");
    const outDims = imageDimensions(imgOut.bytes, imgOut.contentType);
    const outW = outDims?.width || createdRender.normalization?.canvas?.width || initW;
    const outH = outDims?.height || createdRender.normalization?.canvas?.height || initH;
    const qualityReport = inspectGeneratedImage({
      bytes: imgOut.bytes,
      contentType: imgOut.contentType,
      expectedWidth: outW,
      expectedHeight: outH,
      outputType: payload.output_type || "perspective_draft",
    });
    const extracted = extractVideoRenderMeta(renderStat, createdRender);
    return {
      outcome: "pipeline_completed",
      status: "completed",
      promptId: createdRender.videomcp_job_id || createdRender.render_id,
      workflowVersion: workflowUsed,
      modelId: backendUsed,
      width: outW,
      height: outH,
      outputPath: finalPath,
      outputMimeType: imgOut.contentType,
      outputSha256: actualSha,
      qualityReport,
      colabAccount: extracted.account_label,
      receipt: { compute_units: renderStat.actual_cost_units, ...(renderStat.backend?.data?.result || {}) },
      providerMetadata: {
        ...sourceMetaBase,
        backend: backendUsed,
        render_id: createdRender.render_id,
        job_id: createdRender.videomcp_job_id,
        account: extracted.account,
        account_label: extracted.account_label,
        supplied_accounts: extracted.supplied_accounts,
        rotation: extracted.rotation,
        ...(extracted.warm || {}),
        ...(extracted.gpu_hardware ? { gpu_hardware: extracted.gpu_hardware } : {}),
        width: outW,
        height: outH,
        bytes: imgOut.bytes.length,
        sha256: actualSha,
      },
    };
  }

  async function synthViaTxt2Img({
    aiTaskId,
    payload,
    primarySource,
    negativePrompt,
    seed,
    sourceMetaBase,
    reasonNote,
    taskStore,
  }) {
    const vgpuOutputDir = join(dataDir, "vgpumcp-txt2img");
    mkdirSync(vgpuOutputDir, { recursive: true });
    let traitSummary = "";
    try {
      const traits = extractNodeImageTraits(primarySource.bytes, { pythonBin });
      traitSummary = `Reference visual cues: ${traits.dimensions.color.value}, ${traits.dimensions.material.value}, ${traits.dimensions.lighting.value}, ${traits.dimensions.composition.value}. `;
    } catch {
      /* Non-fatal if pixel cue extraction fails */
    }
    const conditionedPrompt = `${traitSummary}${payload.prompt.trim()}`;
    const generated = await vgpuGateway.generate({
      taskId: aiTaskId,
      prompt: conditionedPrompt,
      negativePrompt,
      seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
      steps: payload.steps,
      cfg: payload.cfg,
      execTimeoutSeconds: payload.exec_timeout_seconds,
      outputDir: vgpuOutputDir,
      onSlotAcquired: () => {
        recordWarmSettlement?.(null);
        taskStore?.markRunning(aiTaskId);
      },
    });
    const qualityReport = inspectGeneratedImage({
      bytes: generated.bytes,
      contentType: generated.mimeType,
      expectedWidth: FIXED_TXT2IMG_CANVAS.width,
      expectedHeight: FIXED_TXT2IMG_CANVAS.height,
      outputType: payload.output_type || "perspective_draft",
    });
    const txtBackend = generated.backend || VGPUMCP_TXT2IMG_BACKEND;
    const synthWarm = extractWarmReceiptFields(generated);
    recordWarmSettlement?.({
      ...synthWarm,
      ...(generated.accountId ? { account_id: generated.accountId } : {}),
      ...(generated.account ? { account_label: generated.account } : {}),
    });
    return {
      outcome: "pipeline_completed",
      status: "completed",
      promptId: generated.jobId,
      workflowVersion: "vgpumcp-img2img-synthesis-v1",
      modelId: txtBackend,
      width: FIXED_TXT2IMG_CANVAS.width,
      height: FIXED_TXT2IMG_CANVAS.height,
      outputPath: generated.outputPath,
      outputMimeType: generated.mimeType,
      outputSha256: generated.sha256,
      qualityReport,
      colabAccount: generated.account || null,
      receipt: generated.receipt,
      providerMetadata: {
        ...sourceMetaBase,
        backend: txtBackend,
        mode: "reference_conditioned_txt2img",
        fallback_note: reasonNote || null,
        job_id: generated.jobId,
        account: generated.account,
        account_id: generated.accountId,
        supplied_accounts: generated.suppliedAccounts || null,
        rotation: generated.rotation || null,
        ...synthWarm,
        gpu_hardware: formatGpuHardware(generated.rotation?.gpu_hardware),
        bytes: generated.bytesLength,
        sha256: generated.sha256,
      },
    };
  }

  async function execute({
    aiTaskId,
    payload,
    spec,
    route,
    runVideoRoute,
    txt2imgReady,
    primarySource,
    negativePrompt,
    seed,
    sourceMetaBase,
    videoCtx,
    videoAuth,
    taskStore,
  }) {
    if (!runVideoRoute) {
      return synthViaTxt2Img({
        aiTaskId,
        payload,
        primarySource,
        negativePrompt,
        seed,
        sourceMetaBase,
        reasonNote: "txt2img_synthesis",
        taskStore,
      });
    }

    try {
      const primaryRes = await runVideoMcpImageRender({
        videoMcp,
        createPayload: spec.createPayload,
        videoCtx,
        videoAuth,
        aiTaskId,
        execTimeoutSeconds: payload.exec_timeout_seconds,
        taskStore,
        recordWarmSettlement,
      });
      if (primaryRes.ok) {
        return persistVideoResult({
          aiTaskId,
          payload,
          backendUsed: route.backend,
          workflowUsed: route.workflowVersion,
          rendered: primaryRes,
          sourceMetaBase,
          initW: spec.canvas.width,
          initH: spec.canvas.height,
        });
      }
      if (primaryRes.lowChange) {
        if (!origComfyParity) {
          if (route.backend === VIDEOMCP_BACKEND_NAME) {
            const img2imgRetry = await runVideoMcpImageRender({
              videoMcp,
              createPayload: { ...spec.createPayload, mode: "sdxl_img2img", raw_prompt: true, denoise: 0.78 },
              videoCtx,
              videoAuth,
              aiTaskId,
              execTimeoutSeconds: payload.exec_timeout_seconds,
              taskStore,
              recordWarmSettlement,
            });
            if (img2imgRetry.ok) {
              return persistVideoResult({
                aiTaskId,
                payload,
                backendUsed: SDXL_IMG2IMG_BACKEND,
                workflowUsed: "vgpumcp-sdxl-img2img-colab-v1",
                rendered: img2imgRetry,
                sourceMetaBase,
                initW: spec.canvas.width,
                initH: spec.canvas.height,
              });
            }
          }
          if (txt2imgReady) {
            return synthViaTxt2Img({
              aiTaskId,
              payload,
              primarySource,
              negativePrompt,
              seed,
              sourceMetaBase,
              reasonNote: `${route.backend} returned low_change; synthesized reference-conditioned draft`,
              taskStore,
            });
          }
        }
        throw Object.assign(new Error(`${route.backend} 局部或畫面變化幅度過小，請嘗試調整提示詞後再試。`), {
          code: "VGPUMCP_LOW_CHANGE",
          details: {
            job_id: primaryRes.createdRender?.videomcp_job_id || null,
            render_id: primaryRes.createdRender?.render_id || null,
            createdRender: primaryRes.createdRender || null,
          },
        });
      }
    } catch (videoErr) {
      if (
        !origComfyParity &&
        txt2imgReady &&
        VGPUMCP_PRE_S1_FALLBACK_CODES.has(videoErr?.code) &&
        videoErr?.details?.outcome_class !== "indeterminate"
      ) {
        return synthViaTxt2Img({
          aiTaskId,
          payload,
          primarySource,
          negativePrompt,
          seed,
          sourceMetaBase,
          reasonNote: `fallback_from_${videoErr.code}`,
          taskStore,
        });
      }
      throw videoErr;
    }

    throw Object.assign(new Error("img2img generation did not return an output."), { code: "VGPUMCP_IMG2IMG_FAILED" });
  }

  function formatFailure(error, sourceMetaBase, initModel) {
    const safeMessage = formatUserErrorMessage(error);
    const failedRenderId = error?.details?.render_id || error?.details?.createdRender?.render_id || null;
    const failedJobId = error?.details?.job_id || error?.details?.createdRender?.videomcp_job_id || null;
    return {
      safeMessage,
      promptId: failedJobId || failedRenderId,
      providerMetadata: {
        ...sourceMetaBase,
        error_code: error?.code || "VGPUMCP_IMG2IMG_FAILED",
        render_id: failedRenderId,
        job_id: failedJobId,
        outcome_class: error?.details?.outcome_class || null,
      },
      colabAccount: error?.details?.account || null,
      refundReason: safeMessage || "參考圖生成失敗自動退回點數",
      modelName: initModel,
    };
  }

  return {
    name: "img2img",
    buildComputeSpec: (args) => buildComputeSpec({ origComfyParity, ...args }),
    persistVideoResult,
    execute,
    formatFailure,
    checkpoint,
  };
}
