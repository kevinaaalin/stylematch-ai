import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { ORIG_COMFY_CHECKPOINT, isOrigComfyParityEnabled } from "../../comfy-parity.mjs";
import { createMediaService } from "../media/media-facade.mjs";
import { VGPUMCP_TXT2IMG_BACKEND, formatUserErrorMessage } from "../vgpu-gateway/index.mjs";
import { VERTEX_FLOORPLAN_OUTPUT_TYPES, createFloorplanLockPipeline } from "./floorplan-lock-pipeline.mjs";
import { createImg2ImgPipeline, formatGpuHardware, selectVgpuSourceRoute } from "./img2img-pipeline.mjs";
import { createInpaintPipeline } from "./inpaint-pipeline.mjs";
import { createPano360CubemapPipeline } from "./pano360-cubemap-pipeline.mjs";
import {
  createSqliteTaskStore,
  dispatchComfyUiQueue,
  dispatchGoogleGeminiSync,
  extractReceiptMetrics,
  validateTaskInput,
} from "./task-dispatch-helpers.mjs";
import { DEFAULT_NEGATIVE_PROMPT, createTxt2ImgPipeline } from "./txt2img-pipeline.mjs";

export const GRAFCET_STATES = Object.freeze({
  S0_IDLE: "S0",
  S1_VALIDATE: "S1",
  S2_HOLD: "S2",
  S3_MEDIA_PREP: "S3",
  S4_DISPATCH: "S4",
  S5_POST_PROCESS: "S5",
  S6_COMMIT: "S6",
  S7_REFUND: "S7",
});

/**
 * Executes a single generation job through the GRAFCET `S0`–`S7` state machine.
 */
export async function runGenerationJob(modePlugin, payload = {}, ctx = {}, deps = {}) {
  const transitions = [GRAFCET_STATES.S0_IDLE];
  const now = deps.now || (() => new Date().toISOString());
  const uid = deps.uid || ((p) => `${p}_${randomUUID()}`);
  const aiTaskId = deps.aiTaskId || uid("aitask");
  const startedMs = Date.now();
  const ledger = deps.ledger;
  const taskStore = deps.taskStore;

  transitions.push(GRAFCET_STATES.S1_VALIDATE);
  if (!payload.prompt?.trim()) {
    throw Object.assign(new Error("prompt is required."), { code: "AI_PROMPT_REQUIRED", status: 400 });
  }
  await modePlugin.validatePreconditions?.({ payload, ctx, aiTaskId });

  const featureKey = deps.featureKey || modePlugin.featureKey || "ai_txt2img";
  const costFeatureKey = deps.costFeatureKey || featureKey;
  const units = deps.units || 1;
  const costUserId = ctx.user_id || payload.user_id || "anonymous";

  transitions.push(GRAFCET_STATES.S2_HOLD);
  let spendResult = null;
  if (ledger?.isEnforced?.() && ctx.charge_member_points && ctx.user_id) {
    spendResult = ledger.spendForFeature({
      userId: ctx.user_id,
      featureKey,
      referenceId: aiTaskId,
      units,
      note: deps.holdNote || `AI 生成 (${modePlugin.name || featureKey})`,
    });
  }
  ledger?.recordUsageCostStart?.({
    txId: spendResult?.tx?.id ?? null,
    userId: costUserId,
    email: ctx.user_email || null,
    featureKey: costFeatureKey,
    referenceId: aiTaskId,
    pointsCharged: spendResult?.charged || 0,
    provider: deps.providerId || modePlugin.providerId || "vgpumcp",
    modelName: deps.modelName || modePlugin.modelName || null,
    colabAccount: null,
  });
  await taskStore?.insertQueued?.({
    aiTaskId,
    tenantId: ctx.tenant_id || "tenant_local_tigi",
    organizationId: ctx.organization_id || "org_local_headquarter",
    purpose: ctx.purpose || "stylematch_design",
    consentRef: ctx.consent_ref || "consent_local",
    traceId: ctx.trace_id || `tr_${aiTaskId}`,
    idempotencyKey: ctx.idempotency_key || `idem_${aiTaskId}`,
    prompt: payload.prompt.trim(),
    negativePrompt: payload.negative_prompt || DEFAULT_NEGATIVE_PROMPT,
    workflowVersion: deps.workflowVersion || modePlugin.workflowVersion || `${modePlugin.name || "job"}-v1`,
    checkpoint: deps.checkpoint || "sdxl",
    seed: Number.isSafeInteger(payload.seed) ? payload.seed : 0,
    width: Number(payload.width) || 1024,
    height: Number(payload.height) || 1024,
    at: now(),
    outputType: payload.output_type || "perspective_draft",
    operation: payload.operation || {},
    userId: ctx.user_id || payload.user_id || null,
  });

  try {
    transitions.push(GRAFCET_STATES.S3_MEDIA_PREP);
    const prepared = modePlugin.prepareMedia ? await modePlugin.prepareMedia({ payload, ctx, aiTaskId }) : null;

    transitions.push(GRAFCET_STATES.S4_DISPATCH);
    const dispatched = await modePlugin.dispatch({ payload, ctx, aiTaskId, prepared, taskStore });

    transitions.push(GRAFCET_STATES.S5_POST_PROCESS);
    const result = modePlugin.postProcess
      ? await modePlugin.postProcess({ payload, ctx, aiTaskId, prepared, dispatched })
      : dispatched;

    transitions.push(GRAFCET_STATES.S6_COMMIT);
    await taskStore?.markCompleted?.(aiTaskId, result);
    const metrics = extractReceiptMetrics(result?.receipt, startedMs);
    ledger?.finalizeUsageCost?.({
      referenceId: aiTaskId,
      status: "completed",
      pointsRefunded: 0,
      provider: result?.usageProvider || deps.providerId || "vgpumcp",
      modelName: result?.modelId || deps.modelName || null,
      colabAccount: result?.colabAccount || null,
      ...metrics,
      imageCount: 1,
    });
    return {
      outcome: "pipeline_completed",
      state: GRAFCET_STATES.S6_COMMIT,
      transitions,
      aiTaskId,
      spendResult,
      refundResult: null,
      result,
      task: taskStore?.getById?.(aiTaskId) || null,
    };
  } catch (error) {
    transitions.push(GRAFCET_STATES.S7_REFUND);
    const safeMessage = formatUserErrorMessage(error);
    const failure = modePlugin.formatFailure
      ? modePlugin.formatFailure(error)
      : { safeMessage, providerMetadata: { error_code: error?.code || "PIPELINE_FAILED" } };
    await taskStore?.markFailed?.(aiTaskId, failure);
    const refundResult = spendResult?.charged
      ? ledger?.refundFeature?.({ userId: ctx.user_id, referenceId: aiTaskId, reason: safeMessage || "AI 生成失敗自動退回點數" })
      : null;
    const metrics = extractReceiptMetrics(null, startedMs);
    ledger?.finalizeUsageCost?.({
      referenceId: aiTaskId,
      status: refundResult?.refunded ? "refunded" : "failed",
      pointsRefunded: refundResult?.refunded ? refundResult.amount : 0,
      provider: failure.usageProvider || deps.providerId || "vgpumcp",
      modelName: failure.modelName || deps.modelName || null,
      colabAccount: failure.colabAccount || null,
      ...metrics,
      imageCount: 0,
    });
    return {
      outcome: "pipeline_failed",
      state: GRAFCET_STATES.S7_REFUND,
      transitions,
      aiTaskId,
      spendResult,
      refundResult,
      error: Object.assign(error, { code: error?.code || "PIPELINE_FAILED" }),
      task: taskStore?.getById?.(aiTaskId) || null,
    };
  }
}

/**
 * A5 Unified Pipeline Facade & GRAFCET S0-S7 Job Runner.
 */
export function createJobRunner({
  db,
  dataDir,
  rootDir,
  env = process.env,
  now = () => new Date().toISOString(),
  uid = (p) => `${p}_${randomUUID()}`,
  fail,
  ledger,
  vgpuGateway,
  videoMcp,
  media: injectedMedia = null,
  serializeImageTask,
  assertAiTaskAuthorization,
  fulfillCheckoutSession,
  recordWarmSettlement,
  aiConfig = {},
  panoramaWorkflowTemplate = null,
} = {}) {
  const origComfyParity = aiConfig.origComfyParity ?? isOrigComfyParityEnabled(env);
  const checkpoint = aiConfig.checkpoint || ORIG_COMFY_CHECKPOINT;
  const pythonBin = aiConfig.pythonBin || "python3";
  const comfyUrl = aiConfig.comfyUrl || "http://127.0.0.1:8188";
  const defaultAiProvider = aiConfig.defaultProvider || "comfyui";
  const conceptPanoramaVerified = Boolean(aiConfig.conceptPanoramaVerified);
  const panoramaWorkflowVersion = aiConfig.panoramaWorkflowVersion || "stylematch-panorama-4dir-v1";

  const media = injectedMedia || createMediaService({ db, dataDir, rootDir, comfyUrl, pythonBin, uid });
  const taskStore = createSqliteTaskStore(db, now);

  const txt2img = createTxt2ImgPipeline({
    vgpuGateway, dataDir, origComfyParity, checkpoint, comfyUrl,
    googleConfig: aiConfig.googleConfig || {}, formatGpuHardware, recordWarmSettlement, fail,
  });
  const img2img = createImg2ImgPipeline({ vgpuGateway, videoMcp, dataDir, pythonBin, origComfyParity, checkpoint, recordWarmSettlement });
  const inpaint = createInpaintPipeline({ videoMcp, origComfyParity, recordWarmSettlement, persistVideoResult: img2img.persistVideoResult });
  const floorplanLock = createFloorplanLockPipeline({ videoMcp, media, dataDir, pythonBin, env, recordWarmSettlement, fail });
  const pano360Cubemap = createPano360CubemapPipeline({ vgpuGateway, videoMcp, dataDir, rootDir, pythonBin, origComfyParity, env, recordWarmSettlement });

  function settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama, result, failure, usageProvider, modelName, colabAccount }) {
    const metrics = extractReceiptMetrics(result?.receipt, startedMs);
    if (result) {
      taskStore.markCompleted(aiTaskId, result);
      ledger.finalizeUsageCost({
        referenceId: aiTaskId, status: "completed", provider: result.usageProvider || usageProvider,
        modelName: result.modelId || modelName, colabAccount: result.colabAccount ?? colabAccount ?? null, ...metrics, imageCount: 1,
      });
      if (panorama && spendResult?.charged > 0) {
        fulfillCheckoutSession?.({
          id: `points_${aiTaskId}`, client_reference_id: aiTaskId, payment_status: "paid",
          amount_total: spendResult.charged, currency: "points", metadata: { ai_task_id: aiTaskId, unlocked_by_points: true, feature_key: featureKey },
        });
      }
      return;
    }
    taskStore.markFailed(aiTaskId, failure);
    const refundRes = spendResult?.charged ? ledger.refundFeature({ userId: failure.userId, referenceId: aiTaskId, reason: failure.refundReason }) : null;
    ledger.finalizeUsageCost({
      referenceId: aiTaskId, status: refundRes?.refunded ? "refunded" : "failed", pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
      provider: failure.usageProvider || usageProvider, modelName: failure.modelName || modelName, colabAccount: failure.colabAccount ?? colabAccount ?? null, ...metrics,
    });
  }

  async function createImageTask(payload, ctx) {
    const parsed = validateTaskInput({ payload, ctx, dataDir, taskStore, assertAiTaskAuthorization, fail, defaultAiProvider });
    if (parsed.existing) return { task: serializeImageTask(parsed.existing), created: false };

    const { operation, panorama, sourceUrls, sourceMedia, requestedProvider, directionFill, directionFillUnits, featureKey, costFeatureKey, negativePrompt, seed, width, height } = parsed;
    const aiTaskId = uid("aitask");
    const at = now();
    const costUserId = ctx.user_id || payload.user_id || "anonymous";
    const startedMs = Date.now();
    let spendResult = null;
    const holdPointsOnce = () => {
      if (!ledger.isEnforced() || !ctx.charge_member_points || !ctx.user_id || spendResult) return spendResult;
      spendResult = ledger.spendForFeature({
        userId: ctx.user_id, featureKey, referenceId: aiTaskId, units: directionFillUnits,
        note: directionFill ? `補生成四方向參考圖（AI 生成 ${directionFillUnits} 個方向）` : panorama ? "360° 環景草案拼接 (equirectangular_2_1)" : sourceMedia ? "AI 參考圖生圖" : "AI 純文字文生圖",
      });
      return spendResult;
    };
    const startUsage = (provider, modelName) => ledger.recordUsageCostStart({
      txId: spendResult?.tx?.id ?? null, userId: costUserId, email: ctx.user_email || null, featureKey: costFeatureKey,
      referenceId: aiTaskId, pointsCharged: spendResult?.charged || 0, provider, modelName, colabAccount: null,
    });
    const pointMeta = () => (spendResult
      ? { points_charged: spendResult.charged, points_balance_after: spendResult.balance_after, feature_key: featureKey, ...(directionFill ? { generated_direction_count: directionFillUnits } : {}) }
      : (ctx.charge_member_points && ctx.user_id ? { points_charged: 0, points_balance_after: ledger.getBalance(ctx.user_id), feature_key: featureKey } : {}));
    const baseRowFields = {
      aiTaskId, tenantId: ctx.tenant_id, organizationId: ctx.organization_id, purpose: ctx.purpose, consentRef: ctx.consent_ref,
      traceId: ctx.trace_id, idempotencyKey: ctx.idempotency_key, projectId: payload.stylematch_project_id || null, caseCode: payload.case_code || null,
      prompt: payload.prompt.trim(), at, styleId: payload.style_id || null, styleCatalogVersion: payload.style_catalog_version || null, userId: ctx.user_id || payload.user_id || null,
    };

    const floorplanOutputType = floorplanLock.resolveTaskOutputType(payload, ctx);
    if (VERTEX_FLOORPLAN_OUTPUT_TYPES.includes(floorplanOutputType)) {
      const videoRunReady = Boolean(videoMcp.capabilities().run_enabled);
      const spec = floorplanLock.buildComputeSpec({ payload, operation, floorplanOutputType, videoRunReady, seed, width, height });
      if (spec.code && !spec.disabled) fail(spec.error, spec.code, spec.status || 503);
      if (!spec.disabled) {
        if (!sourceMedia) fail("請先上傳平面圖（JPG／PNG／PDF）。", "FLOORPLAN_SOURCE_REQUIRED", 400);
        const resolvedSources = await floorplanLock.resolveFloorplanSources(sourceUrls);
        const primarySource = resolvedSources[0];
        const beforeMeta = media.persistTaskBeforeSource(aiTaskId, primarySource.bytes, primarySource.mimeType);
        const isComfyLock = spec.engine === "comfy_harness";
        const baseMeta = isComfyLock
          ? { engine: "comfy_harness", backend: spec.backend, source_kind: primarySource.sourceKind, ...beforeMeta }
          : { backend: spec.backend, model: spec.selectedModel, ...(spec.useGeminiApi ? {} : { location: spec.vertexConfig.location }), synthid: true, source_kind: primarySource.sourceKind, ...beforeMeta };
        holdPointsOnce();
        startUsage(isComfyLock ? "vgpumcp" : spec.usageProvider, isComfyLock ? spec.backend : spec.selectedModel);
        taskStore.insertQueued({ ...baseRowFields, negativePrompt, workflowVersion: spec.workflowVersion, checkpoint: isComfyLock ? checkpoint : spec.selectedModel, seed, width, height, sourceMediaCount: resolvedSources.length, outputType: floorplanOutputType, operation, providerId: spec.providerId, modelId: isComfyLock ? spec.backend : spec.selectedModel, synthidRequired: !isComfyLock, providerMetadata: baseMeta });
        void (async () => {
          try {
            const result = isComfyLock ? await floorplanLock.executeComfyLock({ aiTaskId, payload, spec, primarySource, seed, width, height, baseMeta, taskStore }) : await floorplanLock.executeCloudFloorplan({ aiTaskId, spec, resolvedSources, width, height, baseMeta, taskStore });
            settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: false, result, usageProvider: isComfyLock ? "vgpumcp" : spec.usageProvider, modelName: isComfyLock ? spec.backend : spec.selectedModel });
          } catch (error) {
            const failure = isComfyLock ? floorplanLock.formatComfyFailure(error, baseMeta) : floorplanLock.formatCloudFailure(error, spec, baseMeta);
            settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: false, failure: { ...failure, userId: ctx.user_id }, usageProvider: failure.usageProvider, modelName: failure.modelName });
          }
        })();
        return { task: serializeImageTask(taskStore.getById(aiTaskId)), created: true, ...pointMeta() };
      }
    }

    if (requestedProvider === "vgpumcp") {
      const videoRunReady = Boolean(videoMcp.capabilities().run_enabled);
      const txt2imgReady = vgpuGateway.isConfigured();
      const videoCtx = { user_id: (ctx.user_id || payload.user_id) || "member", tenant_id: ctx.tenant_id || "tenant_local_tigi", member_tier: ["headquarter", "dealer", "certified_member"].includes(ctx.member_tier) ? ctx.member_tier : "certified_member", trace_id: ctx.trace_id };
      const videoAuth = { authenticated: true, bypassTrialBudget: true, allowServerRenderOverrides: true };

      if (panorama) {
        const { targetWidth, targetHeight } = media.resolvePanoramaCanvas({ width: payload.width, height: payload.height, origComfyParity });
        const panoPrep = await media.prepareVgpuPanoramaSources({ payload, aiTaskId, targetWidth, targetHeight });
        const spec = pano360Cubemap.buildComputeSpec({ payload, panoPrep, targetWidth, targetHeight, videoRunReady, txt2imgReady, negativePrompt, seed });
        if (!spec.cpuOnly) {
          if (!txt2imgReady && (!sourceMedia || !videoRunReady)) fail("vgpumcp 服務尚未完成設定（缺少憑證、CA 或可用帳號）。", "VGPUMCP_NOT_CONFIGURED", 503);
          if (origComfyParity && !spec.panoUseInpaint && !spec.panoUseImg2Img && !spec.isConceptOnly) fail("360° 全景 ComfyUI Parity 服務 (sdxl-inpaint-colab) 尚未啟用，請確認 vgpumcp 連線設定。", "VGPUMCP_INPAINT_NOT_READY", 503);
          if (origComfyParity && !spec.panoUseInpaint && !spec.panoUseImg2Img && !txt2imgReady) fail("vgpumcp 服務尚未完成設定（缺少憑證、CA 或可用帳號）。", "VGPUMCP_NOT_CONFIGURED", 503);
        }
        const panoBeforeMeta = spec.hasPanoDraft ? media.persistTaskBeforeSource(aiTaskId, readFileSync(panoPrep.erpDraftPath), "image/png") : {};
        const panoMetaBase = { backend: spec.initialPanoBackend, gpu_shape: spec.cpuOnly ? "CPU" : "L4", projection: "equirectangular_2_1", pano360_mode: spec.cpuOnly ? spec.panoStitchMode : (spec.panoUseCubemapPoles ? "human_eye_pitched_v2" : "legacy_erp_v1"), pano360_stitch_mode: spec.panoStitchMode, gpu_used: spec.gpuUsed, viewer_constraints: spec.viewerConstraints, stage1_skipped: Boolean(spec.skipStage1), horizontal_gap_ratio: spec.horizontalGapRatio ?? null, output_canvas: { width: targetWidth, height: targetHeight }, ...(origComfyParity && !spec.cpuOnly ? { orig_comfy_parity: true, checkpoint, steps: spec.panoSteps, cfg: spec.panoCfg, sampler_name: spec.panoSampler, scheduler: spec.panoScheduler, denoise: spec.panoDenoise, grow_mask_by: spec.panoGrowMaskBy, inpaint_mode: spec.panoInpaintMode, width: targetWidth, height: targetHeight } : {}), ...panoBeforeMeta };
        holdPointsOnce();
        const usageProvider = spec.cpuOnly ? "cpu" : "vgpumcp";
        startUsage(usageProvider, spec.initialPanoBackend);
        const wfVersion = panoPrep?.manifest?.workflow_version || (spec.panoUseInpaint ? "vgpumcp-sdxl-inpaint-panorama-v1" : "vgpumcp-panorama-erp-v1");
        taskStore.insertQueued({ ...baseRowFields, negativePrompt: spec.panoPrompts.negativePrompt, workflowVersion: wfVersion, checkpoint: origComfyParity && !spec.cpuOnly ? checkpoint : spec.initialPanoBackend, seed, width: targetWidth, height: targetHeight, sourceMediaCount: sourceUrls.length, outputType: "equirectangular_2_1", operation: panoPrep?.manifest ? { ...operation, panorama_capture: panoPrep.manifest } : operation, providerId: usageProvider, modelId: spec.initialPanoBackend, providerMetadata: panoMetaBase });
        void (async () => {
          try {
            const result = await pano360Cubemap.execute({ aiTaskId, payload, panoPrep, spec, panoMetaBase, seed, videoCtx, videoAuth, taskStore });
            settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: true, result, usageProvider, modelName: spec.initialPanoBackend });
          } catch (error) {
            const failure = pano360Cubemap.formatFailure(error, panoMetaBase, spec.initialPanoBackend);
            settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: true, failure: { ...failure, userId: ctx.user_id }, usageProvider, modelName: spec.initialPanoBackend });
          }
        })();
        return { task: serializeImageTask(taskStore.getById(aiTaskId)), created: true, ...pointMeta(), unlocked_by_points: Boolean(spendResult?.charged > 0) };
      }

      if (!txt2imgReady && (!sourceMedia || !videoRunReady)) fail("vgpumcp 服務尚未完成設定（缺少憑證、CA 或可用帳號）。", "VGPUMCP_NOT_CONFIGURED", 503);

      if (sourceMedia) {
        let resolvedSources = [];
        try { resolvedSources = (await media.resolveSourceMediaList(sourceUrls, { allowPdf: VERTEX_FLOORPLAN_OUTPUT_TYPES.includes(floorplanOutputType), maxCount: 4 })).items; } catch (err) { fail(`參考圖片無法讀取：${err.message}`, "SOURCE_IMAGE_READ_FAILED", 422); }
        if (!resolvedSources.length) fail("提供的參考圖片格式不受支援或無法讀取。", "SOURCE_IMAGE_INVALID", 422);
        const primarySource = resolvedSources[0];
        const srcDims = media.imageDimensions(primarySource.bytes, primarySource.mimeType);
        if (!srcDims && primarySource.bytes.length < 32) fail("提供的參考圖片格式或尺寸無效，無法解析。", "SOURCE_IMAGE_INVALID", 422);

        const explicitMaskInput = payload.maskDataUrl || payload.mask_data_url || payload.mask_image || null;
        const isMaskedEdit = payload.output_type === "floorplan_region_redraw" || operation.intent_id === "VE-08" || operation.intent === "masked_edit" || Boolean(explicitMaskInput) || (resolvedSources.length >= 2 && Boolean(operation.mask_ref));
        let maskSource = null;
        if (isMaskedEdit) {
          maskSource = resolvedSources[1] || (operation.mask_ref ? await media.resolveSourceMediaEntry(operation.mask_ref).catch(() => null) : null) || (explicitMaskInput ? await media.resolveSourceMediaEntry(explicitMaskInput).catch(() => null) : null);
          if (!maskSource?.dataUrl) fail("遮罩區域重繪缺少遮罩圖層，請先圈選要修改的區域後再試。", "MASK_IMAGE_REQUIRED", 400);
          if (!videoRunReady) fail("遮罩重繪服務 (sdxl-inpaint-colab) 尚未啟用，請確認 vgpumcp 連線設定。", "VGPUMCP_INPAINT_NOT_READY", 503);
        }
        if (origComfyParity && !videoRunReady) fail("vgpumcp 圖片編輯服務 (sdxl-img2img-colab / sdxl-inpaint-colab) 尚未啟用。", "VGPUMCP_NOT_CONFIGURED", 503);

        const route = selectVgpuSourceRoute({ payload, operation, hasMask: isMaskedEdit, sourceCount: resolvedSources.length, origComfyParity });
        const runVideoRoute = videoRunReady && route.mode !== "txt2img_synthesis";
        const beforeMeta = media.persistTaskBeforeSource(aiTaskId, primarySource.bytes, primarySource.mimeType);
        const spec = isMaskedEdit
          ? inpaint.buildComputeSpec({ payload, operation, route, sourceDims: srcDims, primarySource, maskSource, defaultNegativePrompt: negativePrompt, fallbackWidth: width, fallbackHeight: height })
          : img2img.buildComputeSpec({ payload, operation, route, sourceDims: srcDims, primarySource, extraSources: resolvedSources.slice(1, 4), origComfyParity, runVideoRoute, defaultNegativePrompt: negativePrompt, fallbackWidth: width, fallbackHeight: height });
        const initModel = spec.backend;
        const sourceMetaBase = { backend: initModel, mode: spec.mode, source_count: resolvedSources.length, source_dimensions: srcDims, ...(origComfyParity ? { orig_comfy_parity: true, checkpoint, steps: spec.steps, cfg: spec.cfg, sampler_name: spec.sampler_name, scheduler: spec.scheduler, denoise: spec.denoise, grow_mask_by: isMaskedEdit ? spec.grow_mask_by : null, inpaint_mode: isMaskedEdit ? spec.inpaint_mode : null, width: spec.canvas.width, height: spec.canvas.height } : {}), ...beforeMeta };
        holdPointsOnce();
        startUsage("vgpumcp", initModel);
        taskStore.insertQueued({ ...baseRowFields, negativePrompt: spec.negativePrompt, workflowVersion: spec.workflowVersion, checkpoint: origComfyParity ? checkpoint : initModel, seed, width: spec.canvas.width, height: spec.canvas.height, sourceMediaCount: resolvedSources.length, outputType: payload.output_type || "perspective_draft", operation, providerId: "vgpumcp", modelId: initModel, providerMetadata: sourceMetaBase });
        void (async () => {
          try {
            const result = isMaskedEdit ? await inpaint.execute({ aiTaskId, payload, spec, route, sourceMetaBase, videoCtx, videoAuth, taskStore }) : await img2img.execute({ aiTaskId, payload, spec, route, runVideoRoute, txt2imgReady, primarySource, negativePrompt, seed, sourceMetaBase, videoCtx, videoAuth, taskStore });
            settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: false, result, usageProvider: "vgpumcp", modelName: initModel });
          } catch (error) {
            const failure = isMaskedEdit ? inpaint.formatFailure(error, sourceMetaBase) : img2img.formatFailure(error, sourceMetaBase, initModel);
            settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: false, failure: { ...failure, userId: ctx.user_id }, usageProvider: "vgpumcp", modelName: initModel });
          }
        })();
        return { task: serializeImageTask(taskStore.getById(aiTaskId)), created: true, ...pointMeta() };
      }

      const spec = txt2img.buildComputeSpec({ payload, seed, startAfterAccount: ctx.vgpu_start_after_account });
      holdPointsOnce();
      startUsage("vgpumcp", VGPUMCP_TXT2IMG_BACKEND);
      taskStore.insertQueued({ ...baseRowFields, negativePrompt, workflowVersion: spec.workflowVersion, checkpoint: spec.checkpoint, seed, width: spec.canvas.width, height: spec.canvas.height, sourceMediaCount: 0, outputType: payload.output_type || "perspective_draft", operation, providerId: "vgpumcp", modelId: VGPUMCP_TXT2IMG_BACKEND, providerMetadata: spec.metaBase });
      void (async () => {
        try {
          const result = await txt2img.executeVgpu({ aiTaskId, payload, ctx, seed, taskStore, spec });
          settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: false, result, usageProvider: "vgpumcp", modelName: VGPUMCP_TXT2IMG_BACKEND });
        } catch (error) {
          const failure = txt2img.formatFailure(error, spec);
          settleAsyncOutcome(aiTaskId, startedMs, { spendResult, featureKey, panorama: false, failure: { ...failure, userId: ctx.user_id }, usageProvider: "vgpumcp", modelName: VGPUMCP_TXT2IMG_BACKEND });
        }
      })();
      return { task: serializeImageTask(taskStore.getById(aiTaskId)), created: true, ...pointMeta() };
    }

    if (requestedProvider === "google_gemini") {
      return dispatchGoogleGeminiSync({ aiTaskId, payload, ctx, parsed, baseRowFields, startedMs, holdPointsOnce, startUsage, pointMeta, txt2img, ledger, taskStore, serializeImageTask, fulfillCheckoutSession, googleDefaultModel: aiConfig.googleConfig?.defaultModel, fail });
    }
    return dispatchComfyUiQueue({ aiTaskId, payload, ctx, parsed, baseRowFields, startedMs, holdPointsOnce, startUsage, pointMeta, txt2img, media, ledger, taskStore, serializeImageTask, fulfillCheckoutSession, rootDir, pythonBin, checkpoint, conceptPanoramaVerified, panoramaWorkflowTemplate, panoramaWorkflowVersion, fail });
  }

  return {
    createImageTask,
    runGenerationJob: (modePlugin, payload, ctx, opts = {}) =>
      runGenerationJob(modePlugin, payload, ctx, { db, ledger, taskStore, now, uid, ...opts }),
    plugins: { txt2img, img2img, inpaint, floorplanLock, pano360Cubemap },
    media,
    taskStore,
  };
}
