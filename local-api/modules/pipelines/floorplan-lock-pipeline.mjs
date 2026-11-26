import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { imageDimensions, inspectGeneratedImage } from "../../ai-quality.mjs";
import { isOrigComfyParityEnabled } from "../../comfy-parity.mjs";
import {
  DEFAULT_COMFY_LOCK_PROFILE,
  runFloorplanObjectLockHarness,
} from "../../floorplan-object-lock-harness.mjs";
import { geminiFloorplanConfig, generateGeminiContentImage, isGeminiFloorplanConfigured } from "../../gemini-image-provider.mjs";
import {
  DEFAULT_FLOORPLAN_OUTPUT_TYPE,
  VERTEX_FLOORPLAN_OUTPUT_TYPES,
  buildFloorplanVertexPrompt,
  generateVertexGeminiImage,
  isVertexGeminiConfigured,
  vertexGeminiConfig,
} from "../../vertex-gemini-image-provider.mjs";
import { extractWarmReceiptFields, formatUserErrorMessage } from "../vgpu-gateway/index.mjs";
import { VIDEOMCP_BACKEND_NAME, formatGpuHardware } from "./img2img-pipeline.mjs";

export const DISABLED_FLOORPLAN_MODES = new Set(["off", "disabled", "none", "false", "comfyui", "vgpumcp"]);
export const VALID_FLOORPLAN_TOPDOWN_ENGINES = new Set(["comfy_harness", "vertex", "gemini_api", "auto"]);
export const FLOORPLAN_LOCK_WORKFLOW_VERSION = "comfy-floorplan-object-lock-v1";

export { DEFAULT_FLOORPLAN_OUTPUT_TYPE, VERTEX_FLOORPLAN_OUTPUT_TYPES };

export function resolveFloorplanProvider(env = process.env) {
  const rawMode = String(env.FLOORPLAN_IMAGE_PROVIDER || "").trim().toLowerCase();
  const mode = rawMode || "auto";
  const geminiConfigured = isGeminiFloorplanConfigured(env);
  const vertexConfigured = isVertexGeminiConfigured(env);
  if (DISABLED_FLOORPLAN_MODES.has(mode)) {
    return { provider: null, mode, disabled: true };
  }
  if (mode === "gemini_api") {
    if (!geminiConfigured) {
      return { provider: null, mode, code: "FLOORPLAN_IMAGE_NOT_CONFIGURED", error: "平面圖 3D 彩現服務（Gemini API）尚未完成設定，請稍後再試。" };
    }
    return { provider: "gemini_api", mode };
  }
  if (mode === "vertex") {
    if (!vertexConfigured) {
      return { provider: null, mode, code: "VERTEX_IMAGE_NOT_CONFIGURED", error: "平面圖 3D 彩現服務（Vertex AI Gemini）尚未完成設定，請稍後再試。" };
    }
    return { provider: "vertex", mode };
  }
  if (mode === "auto") {
    if (geminiConfigured) return { provider: "gemini_api", mode };
    if (vertexConfigured) return { provider: "vertex", mode };
    if (!rawMode && isOrigComfyParityEnabled(env)) {
      return { provider: null, mode, disabled: true, fallback: "comfy_parity" };
    }
    return { provider: null, mode, code: "FLOORPLAN_IMAGE_NOT_CONFIGURED", error: "平面圖 3D 彩現服務（Gemini API / Vertex AI）尚未完成設定，請稍後再試。" };
  }
  return { provider: null, mode, code: "FLOORPLAN_IMAGE_NOT_CONFIGURED", error: `不支援的平面圖渲染服務設定：${mode}` };
}

export function resolveFloorplanTopdownEngine({ env = process.env, videoRunReady = false } = {}) {
  const rawMode = String(env.FLOORPLAN_TOPDOWN_ENGINE || "").trim().toLowerCase();
  const mode = rawMode || "auto";
  if (!VALID_FLOORPLAN_TOPDOWN_ENGINES.has(mode)) {
    return { engine: null, mode, code: "FLOORPLAN_TOPDOWN_ENGINE_INVALID", error: `不支援的平面圖俯視引擎設定：${mode}` };
  }
  if (mode === "comfy_harness") {
    if (!videoRunReady) {
      return { engine: null, mode, code: "VGPUMCP_NOT_CONFIGURED", error: "平面圖 1:1 ComfyUI 鎖定彩現服務（vgpumcp）尚未啟用。" };
    }
    return { engine: "comfy_harness", mode };
  }
  if (mode === "auto") {
    if (videoRunReady) {
      return { engine: "comfy_harness", mode };
    }
    const fpRoute = resolveFloorplanProvider(env);
    return { engine: fpRoute.provider || null, mode, fallbackRoute: fpRoute };
  }
  const fpRoute = resolveFloorplanProvider({ ...env, FLOORPLAN_IMAGE_PROVIDER: mode });
  return { engine: fpRoute.provider || null, mode, fallbackRoute: fpRoute };
}

/**
 * Pure A54 compute spec builder for `floorplan_topdown`, `floorplan_birdseye`, and `floorplan_room_view`.
 */
export function buildComputeSpec({
  payload = {},
  operation = {},
  floorplanOutputType = DEFAULT_FLOORPLAN_OUTPUT_TYPE,
  env = process.env,
  videoRunReady = false,
  seed = 0,
  width = 1024,
  height = 1024,
} = {}) {
  const topdownEngine = floorplanOutputType === "floorplan_topdown"
    ? resolveFloorplanTopdownEngine({ env, videoRunReady })
    : null;

  if (topdownEngine && topdownEngine.engine === "comfy_harness") {
    const styleLabel = String(operation.style || "").trim();
    const trimmedPrompt = String(payload.prompt || "").trim();
    const stylePrompt = styleLabel ? `${styleLabel}, ${trimmedPrompt}` : trimmedPrompt;
    return {
      mode: "floorplan_lock",
      engine: "comfy_harness",
      floorplanOutputType,
      backend: VIDEOMCP_BACKEND_NAME,
      providerId: "vgpumcp",
      workflowVersion: FLOORPLAN_LOCK_WORKFLOW_VERSION,
      seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
      width,
      height,
      prompt: stylePrompt,
      negativePrompt: payload.negative_prompt || "",
      render: {
        depth_strength: DEFAULT_COMFY_LOCK_PROFILE.depth_strength,
        depth_end: DEFAULT_COMFY_LOCK_PROFILE.depth_end,
        canny_strength: DEFAULT_COMFY_LOCK_PROFILE.canny_strength,
        canny_end: DEFAULT_COMFY_LOCK_PROFILE.canny_end,
        control_strength: DEFAULT_COMFY_LOCK_PROFILE.control_strength,
        control_start: DEFAULT_COMFY_LOCK_PROFILE.control_start,
        control_end: DEFAULT_COMFY_LOCK_PROFILE.control_end,
        steps: DEFAULT_COMFY_LOCK_PROFILE.steps,
        cfg: DEFAULT_COMFY_LOCK_PROFILE.cfg,
      },
      denoise: DEFAULT_COMFY_LOCK_PROFILE.denoise,
      topdownEngine,
      floorplanRoute: null,
    };
  }

  if (topdownEngine && topdownEngine.code && !topdownEngine.fallbackRoute) {
    return {
      mode: "floorplan_lock",
      engine: null,
      error: topdownEngine.error,
      code: topdownEngine.code,
      status: 503,
      topdownEngine,
      floorplanRoute: null,
    };
  }

  const floorplanRoute = topdownEngine?.fallbackRoute || resolveFloorplanProvider(env);
  if (floorplanRoute.disabled) {
    return {
      mode: "floorplan_fallback",
      engine: null,
      disabled: true,
      topdownEngine,
      floorplanRoute,
    };
  }
  if (!floorplanRoute.provider) {
    return {
      mode: "floorplan_cloud",
      engine: null,
      error: floorplanRoute.error,
      code: floorplanRoute.code,
      status: 503,
      topdownEngine,
      floorplanRoute,
    };
  }

  const useGeminiApi = floorplanRoute.provider === "gemini_api";
  const geminiConfig = useGeminiApi ? geminiFloorplanConfig(env) : null;
  const vertexConfig = useGeminiApi ? null : vertexGeminiConfig(env);
  const selectedModel = useGeminiApi ? geminiConfig.model : vertexConfig.model;
  const usageProvider = useGeminiApi ? "gemini-api" : "vertex-gemini";
  const wfVariant = floorplanOutputType === "floorplan_topdown" ? "topdown-v1" : "3d-v1";
  const workflowVersion = useGeminiApi ? `gemini-api-floorplan-${wfVariant}` : `vertex-gemini-floorplan-${wfVariant}`;
  const floorplanPrompt = buildFloorplanVertexPrompt(floorplanOutputType, {
    userPrompt: String(payload.prompt || "").trim(),
    operation,
  });

  return {
    mode: "floorplan_cloud",
    engine: floorplanRoute.provider,
    useGeminiApi,
    geminiConfig,
    vertexConfig,
    selectedModel,
    usageProvider,
    floorplanOutputType,
    backend: useGeminiApi ? "gemini_api" : "vertex",
    providerId: "google_gemini",
    workflowVersion,
    prompt: floorplanPrompt,
    width,
    height,
    render: { width, height },
    topdownEngine,
    floorplanRoute,
  };
}

export function createFloorplanLockPipeline({
  videoMcp,
  media,
  dataDir,
  pythonBin = "python3",
  env = process.env,
  recordWarmSettlement,
  fail,
} = {}) {
  function resolveTaskOutputType(payload, ctx) {
    return payload.output_type === "floorplan" || (!payload.output_type && String(ctx.purpose || "").startsWith("stylematch_floorplan"))
      ? DEFAULT_FLOORPLAN_OUTPUT_TYPE
      : payload.output_type;
  }

  async function resolveFloorplanSources(sourceUrls) {
    let resolvedSources;
    try {
      const res = await media.resolveSourceMediaList(sourceUrls, { allowPdf: true, maxCount: 3 });
      resolvedSources = res.items;
    } catch (error) {
      fail(`平面圖無法轉換為圖片：${String(error?.message || "unknown").slice(0, 200)}`, error?.code || "FLOORPLAN_SOURCE_INVALID", 400);
    }
    if (!resolvedSources.length) {
      fail("平面圖來源無法讀取，請重新上傳 JPG／PNG／PDF。", "FLOORPLAN_SOURCE_INVALID", 400);
    }
    return resolvedSources;
  }

  async function executeComfyLock({ aiTaskId, payload, spec, primarySource, seed, width, height, baseMeta, taskStore }) {
    const lockWorkDir = join(dataDir, "tmp-floorplan-lock", aiTaskId);
    mkdirSync(lockWorkDir, { recursive: true, mode: 0o700 });
    const srcExt = String(primarySource.mimeType || "").toLowerCase().includes("webp")
      ? "webp"
      : String(primarySource.mimeType || "").toLowerCase().includes("jpeg")
        ? "jpg"
        : "png";
    const stagedInputPath = join(lockWorkDir, `source.${srcExt}`);
    writeFileSync(stagedInputPath, primarySource.bytes, { mode: 0o600 });

    const vgpuOutputDir = join(dataDir, "vgpumcp-txt2img");
    const overlayDir = join(dataDir, "floorplan-lock-overlays");
    mkdirSync(vgpuOutputDir, { recursive: true });
    mkdirSync(overlayDir, { recursive: true, mode: 0o700 });

    let lastExecMeta = null;
    try {
      const harnessResult = await runFloorplanObjectLockHarness({
        inputPath: stagedInputPath,
        workDir: join(lockWorkDir, "harness"),
        stylePrompt: spec.prompt,
        negativePrompt: spec.negativePrompt,
        backendId: VIDEOMCP_BACKEND_NAME,
        seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
        maxAttempts: 2,
        pythonBin,
        runner: async (jobSpec, { attempt }) => {
          const attemptDir = join(lockWorkDir, `run-${attempt}`);
          mkdirSync(attemptDir, { recursive: true, mode: 0o700 });
          const execRes = await videoMcp.runFloorplanComfyLockJob({
            jobSpec,
            taskId: `${aiTaskId}_a${attempt}`,
            workDir: attemptDir,
            execTimeoutSeconds: payload.exec_timeout_seconds || 900,
            pollIntervalMs: Number(env.VGPU_FLOORPLAN_LOCK_POLL_INTERVAL_MS) || 1500,
            onJobStarted: ({ jobId }) => {
              recordWarmSettlement?.(null);
              taskStore.markRunning(aiTaskId, jobId);
            },
          });
          lastExecMeta = execRes;
          return { renderedPath: execRes.renderedPath };
        },
      });

      const v = harnessResult.verification;
      const m = harnessResult.manifest;
      const hardFailReasons = [];
      if (v.is_flat_gray === true) hardFailReasons.push("flat_gray_collapse");
      if (v.is_uncolored_lineart === true) hardFailReasons.push("uncolored_lineart_passthrough");
      if (v.canvas_lock_passed !== true) hardFailReasons.push("canvas_lock_failed");
      if (Number(v.edge_recall_tol3) < 0.35) hardFailReasons.push("severe_structural_drift");
      if (hardFailReasons.length > 0) {
        throw Object.assign(new Error(`平面圖 1:1 鎖定檢核未通過：${hardFailReasons.join(", ")}`), {
          code: "FLOORPLAN_LOCK_HARD_GATE_FAILED",
          details: {
            job_id: lastExecMeta?.jobId || null,
            account: lastExecMeta?.accountLabel || lastExecMeta?.account || null,
            hard_fail_reasons: hardFailReasons,
            verification: v,
          },
        });
      }

      const outBytes = readFileSync(harnessResult.rendered_path);
      const finalPath = join(vgpuOutputDir, `${aiTaskId}.png`);
      writeFileSync(finalPath, outBytes);
      const actualSha = createHash("sha256").update(outBytes).digest("hex");

      let overlayDiffPath = null;
      if (v.artifacts?.overlay_diff && existsSync(v.artifacts.overlay_diff)) {
        overlayDiffPath = join(overlayDir, `${aiTaskId}.png`);
        copyFileSync(v.artifacts.overlay_diff, overlayDiffPath);
      }

      const outDims = imageDimensions(outBytes, "image/png");
      const outW = outDims?.width || m.canvas_size[0] || width;
      const outH = outDims?.height || m.canvas_size[1] || height;
      const qualityReport = inspectGeneratedImage({
        bytes: outBytes,
        contentType: "image/png",
        expectedWidth: outW,
        expectedHeight: outH,
        outputType: spec.floorplanOutputType,
      });
      const objectLockMeta = {
        engine: "comfy_harness",
        backend_id: VIDEOMCP_BACKEND_NAME,
        workflow_version: FLOORPLAN_LOCK_WORKFLOW_VERSION,
        attempts: harnessResult.final_attempt,
        passed: Boolean(v.passed),
        canvas_lock_passed: Boolean(v.canvas_lock_passed),
        aspect_drift: v.aspect_drift,
        edge_recall_tol2: v.edge_recall_tol2,
        edge_recall_tol3: v.edge_recall_tol3,
        quadrant_min: v.quadrant_recalls?.min_recall_tol3 ?? null,
        quadrant_mean: v.quadrant_recalls?.mean_recall_tol3 ?? null,
        luma_std: v.colorization_luma_std,
        chroma_mean: v.colorization_chroma_mean,
        failure_reasons: Array.isArray(v.failure_reasons) ? v.failure_reasons : [],
        crop_box: m.crop_box,
        canvas_size: m.canvas_size,
        overlay_diff_path: overlayDiffPath,
      };
      const gpuHardwareStr = formatGpuHardware(lastExecMeta?.gpuHardware ?? lastExecMeta?.rotation?.gpu_hardware);
      const lockWarm = extractWarmReceiptFields(
        lastExecMeta,
        lastExecMeta?.backendResult?.data?.result?.data,
        lastExecMeta?.backendResult?.data?.result,
        lastExecMeta?.backendResult?.data,
        lastExecMeta?.backendResult,
      );
      recordWarmSettlement?.({
        ...lockWarm,
        ...(lastExecMeta?.accountId ? { account_id: lastExecMeta.accountId } : {}),
        ...(lastExecMeta?.accountLabel || lastExecMeta?.account ? { account_label: lastExecMeta.accountLabel || lastExecMeta.account } : {}),
      });

      return {
        outcome: "pipeline_completed",
        status: "completed",
        promptId: lastExecMeta?.jobId || null,
        workflowVersion: FLOORPLAN_LOCK_WORKFLOW_VERSION,
        modelId: VIDEOMCP_BACKEND_NAME,
        width: outW,
        height: outH,
        outputPath: finalPath,
        outputMimeType: "image/png",
        outputSha256: actualSha,
        qualityReport,
        usageProvider: "vgpumcp",
        colabAccount: lastExecMeta?.accountLabel || null,
        receipt: {
          compute_units: lastExecMeta?.spendUnits ?? 0,
          ...(lastExecMeta?.backendResult?.data?.result || {}),
        },
        providerMetadata: {
          ...baseMeta,
          job_id: lastExecMeta?.jobId || null,
          account: lastExecMeta?.account || null,
          account_label: lastExecMeta?.accountLabel || null,
          supplied_accounts: lastExecMeta?.suppliedAccounts || null,
          rotation: lastExecMeta?.rotation || null,
          ...lockWarm,
          ...(gpuHardwareStr ? { gpu_hardware: gpuHardwareStr } : {}),
          steps: harnessResult.job_spec?.lock_profile?.steps ?? null,
          cfg: harnessResult.job_spec?.lock_profile?.cfg ?? null,
          denoise: harnessResult.job_spec?.lock_profile?.denoise ?? null,
          width: outW,
          height: outH,
          bytes: outBytes.length,
          sha256: actualSha,
          object_lock: objectLockMeta,
        },
      };
    } catch (error) {
      error._lastExecMeta = lastExecMeta;
      throw error;
    } finally {
      try { rmSync(lockWorkDir, { recursive: true, force: true }); } catch { /* best-effort scratch cleanup */ }
    }
  }

  async function executeCloudFloorplan({ aiTaskId, spec, resolvedSources, width, height, baseMeta, taskStore }) {
    const cloudDir = join(dataDir, "cloud-image-tasks");
    mkdirSync(cloudDir, { recursive: true });
    taskStore.markRunning(aiTaskId);
    const sourceImages = resolvedSources.map((entry) => ({ mimeType: entry.mimeType, bytes: entry.bytes }));
    const generated = spec.useGeminiApi
      ? await generateGeminiContentImage({ prompt: spec.prompt, sourceImages, width, height })
      : await generateVertexGeminiImage({ prompt: spec.prompt, sourceImages, width, height });
    const outputPath = join(cloudDir, `${aiTaskId}.png`);
    writeFileSync(outputPath, generated.bytes);
    const outputSha256 = createHash("sha256").update(generated.bytes).digest("hex");
    const qualityReport = inspectGeneratedImage({
      bytes: generated.bytes,
      contentType: generated.mimeType,
      expectedWidth: width,
      expectedHeight: height,
      outputType: spec.floorplanOutputType,
    });
    return {
      outcome: "pipeline_completed",
      status: "completed",
      modelId: generated.model,
      width,
      height,
      outputPath,
      outputMimeType: generated.mimeType,
      outputSha256,
      qualityReport,
      usageProvider: spec.usageProvider,
      receipt: { usage: generated.usage },
      providerMetadata: {
        ...baseMeta,
        model: generated.model,
        ...(generated.location ? { location: generated.location } : {}),
        input_tokens: generated.usage.input_tokens,
        output_tokens: generated.usage.output_tokens,
        total_tokens: generated.usage.total_tokens,
        finish_reason: generated.finishReason || null,
      },
    };
  }

  function formatComfyFailure(error, baseMeta) {
    const lastExecMeta = error?._lastExecMeta || null;
    const safeMessage = formatUserErrorMessage(error);
    return {
      safeMessage,
      providerMetadata: {
        ...baseMeta,
        error_code: error?.code || "FLOORPLAN_LOCK_FAILED",
        job_id: error?.details?.job_id || lastExecMeta?.jobId || null,
        outcome_class: error?.details?.outcome_class || null,
        ...(error?.details?.outcome ? { outcome: error.details.outcome } : {}),
        ...(error?.details?.phase ? { phase: error.details.phase } : {}),
        ...(error?.details?.verification
          ? {
              object_lock: {
                engine: "comfy_harness",
                backend_id: VIDEOMCP_BACKEND_NAME,
                workflow_version: FLOORPLAN_LOCK_WORKFLOW_VERSION,
                hard_fail_reasons: error.details.hard_fail_reasons || [],
                passed: false,
                canvas_lock_passed: error.details.verification.canvas_lock_passed,
                aspect_drift: error.details.verification.aspect_drift,
                edge_recall_tol2: error.details.verification.edge_recall_tol2,
                edge_recall_tol3: error.details.verification.edge_recall_tol3,
                luma_std: error.details.verification.colorization_luma_std,
                chroma_mean: error.details.verification.colorization_chroma_mean,
                failure_reasons: error.details.verification.failure_reasons || [],
              },
            }
          : {}),
      },
      usageProvider: "vgpumcp",
      modelName: VIDEOMCP_BACKEND_NAME,
      colabAccount: error?.details?.account || lastExecMeta?.accountLabel || null,
      refundReason: safeMessage || "平面圖 1:1 鎖定彩現失敗自動退回點數",
    };
  }

  function formatCloudFailure(error, spec, baseMeta) {
    const rawMessage = String(error?.message || (spec.useGeminiApi ? "Gemini API 平面圖彩現失敗" : "Vertex AI 平面圖彩現失敗"));
    const safeMessage = (
      spec.useGeminiApi && spec.geminiConfig?.apiKey
        ? rawMessage.split(spec.geminiConfig.apiKey).join("[REDACTED]")
        : rawMessage
    ).slice(0, 400);
    const defaultErrCode = spec.useGeminiApi ? "GEMINI_IMAGE_UPSTREAM_ERROR" : "VERTEX_IMAGE_REQUEST_FAILED";
    return {
      safeMessage,
      providerMetadata: { ...baseMeta, error_code: error?.code || defaultErrCode },
      usageProvider: spec.usageProvider,
      modelName: spec.selectedModel,
      colabAccount: null,
      refundReason: "平面圖彩現失敗自動退回點數",
    };
  }

  return {
    name: "floorplan_lock",
    resolveTaskOutputType,
    resolveFloorplanSources,
    buildComputeSpec: (args) => buildComputeSpec({ env, ...args }),
    executeComfyLock,
    executeCloudFloorplan,
    formatComfyFailure,
    formatCloudFailure,
  };
}
