import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { photoDesignPolicy } from "../../../src/lib/photoDesignPolicy.js";
import { normalizeVisualEditOperation } from "../../visual-editing.mjs";
import { isStyleTestAiPayload } from "./style-test-proposal-pipeline.mjs";
import {
  DEFAULT_NEGATIVE_PROMPT,
  buildPanoramaComfyWorkflow,
  buildSdxlComfyWorkflow,
} from "./txt2img-pipeline.mjs";

export function extractReceiptMetrics(receipt, startedMs) {
  const r = receipt && typeof receipt === "object" ? receipt : {};
  const d = r.data && typeof r.data === "object" ? r.data : r;
  const gpuSecRaw = d.gpu_seconds ?? d.telemetry?.gpu_seconds ?? r.gpu_seconds;
  const cuRaw = d.compute_units ?? d.spent_units ?? d.spend?.data?.spent_units ?? r.compute_units;
  const inTok = Number(d.input_tokens ?? d.usage?.input_tokens ?? r.input_tokens ?? 0) || 0;
  const outTok = Number(d.output_tokens ?? d.usage?.output_tokens ?? r.output_tokens ?? 0) || 0;
  const totTok = d.total_tokens ?? d.usage?.total_tokens ?? r.total_tokens;
  const elapsed = Number(Math.max(0, (Date.now() - startedMs) / 1000).toFixed(2));
  return {
    gpuSeconds: Number.isFinite(Number(gpuSecRaw)) && Number(gpuSecRaw) > 0 ? Number(gpuSecRaw) : elapsed,
    computeUnits: Number.isFinite(Number(cuRaw)) && Number(cuRaw) >= 0 ? Number(cuRaw) : 0,
    inputTokens: inTok,
    outputTokens: outTok,
    totalTokens: totTok !== undefined && totTok !== null ? Number(totTok) : null,
  };
}

export function createSqliteTaskStore(db, now) {
  return {
    getById: (aiTaskId) => db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId),
    getByIdempotencyKey: (key) => db.prepare("SELECT * FROM ai_image_tasks WHERE idempotency_key=?").get(key),
    insertQueued(row) {
      db.prepare(
        `INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        row.aiTaskId,
        row.promptId ?? null,
        row.tenantId,
        row.organizationId,
        row.purpose,
        row.consentRef,
        row.traceId,
        row.idempotencyKey,
        row.projectId ?? null,
        row.caseCode ?? null,
        row.prompt,
        row.negativePrompt,
        row.workflowVersion,
        row.checkpoint,
        row.seed,
        row.width,
        row.height,
        row.status || "queued",
        row.at,
        row.at,
        row.styleId ?? null,
        row.styleCatalogVersion ?? null,
        row.sourceMediaCount ?? 0,
        row.outputType || "perspective_draft",
        JSON.stringify(row.operation || {}),
      );
      if (row.providerId || row.modelId || row.providerMetadata || row.userId || row.synthidRequired) {
        db.prepare(
          "UPDATE ai_image_tasks SET provider_id=COALESCE(?,provider_id),model_id=COALESCE(?,model_id),synthid_required=COALESCE(?,synthid_required),provider_metadata=COALESCE(?,provider_metadata),user_id=COALESCE(?,user_id) WHERE ai_task_id=?",
        ).run(
          row.providerId ?? null,
          row.modelId ?? null,
          row.synthidRequired ? 1 : null,
          row.providerMetadata ? JSON.stringify(row.providerMetadata) : null,
          row.userId ?? null,
          row.aiTaskId,
        );
      }
      if (row.outputPath) {
        db.prepare(
          "UPDATE ai_image_tasks SET output_path=?,output_mime_type=?,quality_report=?,output_sha256=? WHERE ai_task_id=?",
        ).run(
          row.outputPath,
          row.outputMimeType || "image/png",
          row.qualityReport ? JSON.stringify(row.qualityReport) : null,
          row.outputSha256 || null,
          row.aiTaskId,
        );
      }
    },
    markRunning(aiTaskId, promptId = null) {
      if (promptId) {
        db.prepare("UPDATE ai_image_tasks SET status='running',prompt_id=?,updated_at=? WHERE ai_task_id=? AND status='queued'").run(
          promptId,
          now(),
          aiTaskId,
        );
      } else {
        db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=? AND status='queued'").run(now(), aiTaskId);
      }
    },
    markCompleted(aiTaskId, result) {
      db.prepare(
        "UPDATE ai_image_tasks SET status='completed',prompt_id=COALESCE(?,prompt_id),workflow_version=COALESCE(?,workflow_version),model_id=COALESCE(?,model_id),width=COALESCE(?,width),height=COALESCE(?,height),output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?",
      ).run(
        result.promptId ?? null,
        result.workflowVersion ?? null,
        result.modelId ?? null,
        result.width ?? null,
        result.height ?? null,
        result.outputPath ?? null,
        result.outputMimeType || "image/png",
        result.outputSha256 ?? null,
        result.qualityReport ? JSON.stringify(result.qualityReport) : null,
        result.providerMetadata ? JSON.stringify(result.providerMetadata) : null,
        now(),
        aiTaskId,
      );
    },
    markFailed(aiTaskId, failure) {
      db.prepare(
        "UPDATE ai_image_tasks SET status='failed',prompt_id=COALESCE(prompt_id,?),error=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?",
      ).run(failure.promptId ?? null, failure.safeMessage, JSON.stringify(failure.providerMetadata || {}), now(), aiTaskId);
    },
  };
}

export function validateTaskInput({
  payload,
  ctx,
  dataDir,
  taskStore,
  assertAiTaskAuthorization,
  fail,
  defaultAiProvider,
}) {
  if (!payload.prompt?.trim()) fail("prompt is required.", "AI_PROMPT_REQUIRED");
  let operation;
  try {
    operation = normalizeVisualEditOperation(payload.operation || {}, payload.source_media_urls || []);
  } catch (error) {
    fail(error.message, error.code || "VISUAL_EDIT_CONTRACT_INVALID", 400, error.details);
  }
  const existing = taskStore.getByIdempotencyKey(ctx.idempotency_key);
  if (operation.derived_direction_task_id) {
    assertAiTaskAuthorization?.(operation.derived_direction_task_id, ctx);
    const sourceTask = taskStore.getById(operation.derived_direction_task_id);
    if (
      sourceTask.tenant_id !== ctx.tenant_id ||
      sourceTask.organization_id !== ctx.organization_id ||
      sourceTask.stylematch_project_id !== (payload.stylematch_project_id || null)
    ) {
      fail("Direction source belongs to another project or tenant", "DIRECTION_SCOPE_MISMATCH", 403);
    }
    if (operation.direction_review_confirmed !== true) {
      fail("Review inferred room views before stitching", "DIRECTION_REVIEW_REQUIRED", 400);
    }
    const referencesPath = join(dataDir, "panorama-tasks", sourceTask.ai_task_id, "direction-references.json");
    if (sourceTask.status !== "completed" || !existsSync(referencesPath)) {
      fail("Direction references not ready", "DIRECTION_REFERENCES_REQUIRED", 409);
    }
    const references = JSON.parse(readFileSync(referencesPath, "utf8"));
    const supplied = payload.source_content?.panorama_capture?.ordered_sources || [];
    if (
      supplied.length !== 4 ||
      references.ordered_sources.some((v) => !supplied.some((item) => item.id === v.id && item.yaw === v.yaw && item.media_url === v.media_url))
    ) {
      fail("Direction references changed; review the new set", "DIRECTION_LINEAGE_MISMATCH", 400);
    }
  }
  if (existing) return { existing, operation };

  const panorama = payload.output_type === "equirectangular_2_1";
  const sourceUrls = Array.isArray(payload.source_media_urls) ? payload.source_media_urls.filter(Boolean) : [];
  const sourceMedia = sourceUrls[0] || null;
  const explicitProvider = payload.provider ? String(payload.provider).trim() : null;
  if (["txt2img-sdxl-colab", "sdxl-txt2img-colab"].includes(explicitProvider) && panorama) {
    fail(`vgpumcp ${explicitProvider} 不支援 360° 環景生成。`, "VGPUMCP_PANORAMA_UNSUPPORTED", 422);
  }
  if (["txt2img-sdxl-colab", "sdxl-txt2img-colab"].includes(explicitProvider) && sourceMedia) {
    fail(`vgpumcp ${explicitProvider} 僅支援純文字生成，不可傳入參考圖片。`, "VGPUMCP_SOURCE_IMAGES_UNSUPPORTED", 422);
  }

  const directionCaptureMode = payload.source_content?.panorama_capture?.input_mode;
  const directionFill = panorama && ["partial_direction_completion", "concept_direction_completion"].includes(directionCaptureMode);
  const knownDirectionCount = directionFill
    ? new Set(
        (payload.source_content?.panorama_capture?.ordered_sources || [])
          .filter((v) => v?.media_url && ["front", "right", "back", "left"].includes(v.id))
          .map((v) => v.id),
      ).size
    : 0;
  const directionFillUnits = directionFill ? Math.max(1, 4 - knownDirectionCount) : 1;
  const featureKey = directionFill ? "ai_direction_fill" : panorama ? "ai_panorama_360" : sourceMedia ? "ai_img2img" : "ai_txt2img";

  return {
    existing: null,
    operation,
    panorama,
    sourceUrls,
    sourceMedia,
    requestedProvider: explicitProvider || defaultAiProvider,
    directionFill,
    directionFillUnits,
    featureKey,
    costFeatureKey: isStyleTestAiPayload(payload) ? "style_test_free" : featureKey,
    negativePrompt: payload.negative_prompt || DEFAULT_NEGATIVE_PROMPT,
    seed: Number.isSafeInteger(payload.seed) ? payload.seed : Math.floor(Math.random() * 2147483647),
    width: Math.min(2048, Math.max(512, Number(payload.width) || 1024)),
    height: Math.min(1536, Math.max(512, Number(payload.height) || 1024)),
  };
}

export async function dispatchGoogleGeminiSync({
  aiTaskId,
  payload,
  ctx,
  parsed,
  baseRowFields,
  startedMs,
  holdPointsOnce,
  startUsage,
  pointMeta,
  txt2img,
  ledger,
  taskStore,
  serializeImageTask,
  fulfillCheckoutSession,
  googleDefaultModel,
  fail,
}) {
  const { width, height, negativePrompt, seed, panorama, featureKey, operation } = parsed;
  const spendResult = holdPointsOnce();
  startUsage("google_gemini", googleDefaultModel || "gemini-3.1-flash-image");
  let gemRes;
  try {
    gemRes = await txt2img.executeGeminiSync({ aiTaskId, payload, width, height, negativePrompt });
  } catch (error) {
    const refundRes = spendResult?.charged
      ? ledger.refundFeature({ userId: ctx.user_id, referenceId: aiTaskId, reason: error.message || "Gemini 圖片生成失敗自動退回點數" })
      : null;
    ledger.finalizeUsageCost({
      referenceId: aiTaskId,
      status: refundRes?.refunded ? "refunded" : "failed",
      pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
      provider: "google_gemini",
      ...extractReceiptMetrics(null, startedMs),
    });
    fail(error.message, error.code || "GEMINI_IMAGE_REQUEST_FAILED", error.status || 502);
  }
  ledger.finalizeUsageCost({
    referenceId: aiTaskId,
    status: "completed",
    provider: gemRes.generated.provider || "google_gemini",
    modelName: gemRes.generated.model,
    ...extractReceiptMetrics(gemRes.generated.usage ? { usage: gemRes.generated.usage } : null, startedMs),
    imageCount: 1,
  });
  taskStore.insertQueued({
    ...baseRowFields,
    negativePrompt,
    workflowVersion: gemRes.generated.requestContract,
    checkpoint: gemRes.generated.model,
    seed,
    width,
    height,
    status: "completed",
    sourceMediaCount: Number(payload.source_media_count) || 0,
    outputType: payload.output_type || "perspective_draft",
    operation,
    providerId: gemRes.generated.provider,
    modelId: gemRes.generated.model,
    synthidRequired: true,
    providerMetadata: { synthid: true, output_count_per_request: 1 },
    outputPath: gemRes.outputPath,
    outputMimeType: gemRes.generated.mimeType,
    qualityReport: gemRes.qualityReport,
    outputSha256: gemRes.outputSha256,
  });
  if (panorama && spendResult?.charged > 0) {
    fulfillCheckoutSession?.({
      id: `points_${aiTaskId}`,
      client_reference_id: aiTaskId,
      payment_status: "paid",
      amount_total: spendResult.charged,
      currency: "points",
      metadata: { ai_task_id: aiTaskId, unlocked_by_points: true, feature_key: featureKey },
    });
  }
  return {
    task: serializeImageTask(taskStore.getById(aiTaskId)),
    created: true,
    ...pointMeta(),
    ...(panorama && spendResult?.charged > 0 ? { unlocked_by_points: true } : {}),
  };
}

export async function dispatchComfyUiQueue({
  aiTaskId,
  payload,
  ctx,
  parsed,
  baseRowFields,
  startedMs,
  holdPointsOnce,
  startUsage,
  pointMeta,
  txt2img,
  media,
  ledger,
  taskStore,
  serializeImageTask,
  fulfillCheckoutSession,
  rootDir,
  pythonBin,
  checkpoint,
  conceptPanoramaVerified,
  panoramaWorkflowTemplate,
  panoramaWorkflowVersion,
  fail,
}) {
  const { width, height, negativePrompt, seed, panorama, sourceMedia, featureKey, operation } = parsed;
  let sourceImage = null;
  let panoramaManifest = null;
  try {
    if (panorama) {
      const prepared = await txt2img.prepareComfyPanoramaInput({
        payload,
        aiTaskId,
        width,
        height,
        rootDir,
        pythonBin,
        conceptPanoramaVerified,
        materializeImageSource: media.materializeImageSource,
      });
      sourceImage = prepared.sourceImage;
      panoramaManifest = prepared.manifest;
    } else {
      sourceImage = await txt2img.uploadComfySource(sourceMedia, aiTaskId);
    }
  } catch (error) {
    if (error?.status) throw error;
    fail(
      panorama ? "The four panorama sources could not be projected and imported into ComfyUI." : "The project reference image could not be imported into ComfyUI.",
      panorama ? "PANORAMA_PREPROCESS_FAILED" : "COMFYUI_SOURCE_IMPORT_FAILED",
      502,
      { cause: error.message },
    );
  }
  const photoPolicy = sourceImage && !panorama && operation.creative_mode ? photoDesignPolicy(operation.creative_mode, operation.space) : null;
  if (photoPolicy) operation.photo_design_policy = { ...photoPolicy, version: "photo-design-v1", geometry_preservation_verified: false };
  const workflow = panorama
    ? buildPanoramaComfyWorkflow({
        template: panoramaWorkflowTemplate,
        prompt: payload.prompt.trim(),
        negativePrompt,
        seed,
        filenamePrefix: `StyleMatchAI/${aiTaskId}`,
        sourceImage,
        conceptOnly: panoramaManifest?.concept_only === true,
        checkpoint,
      })
    : buildSdxlComfyWorkflow({
        prompt: photoPolicy ? `${photoPolicy.prompt} ${payload.prompt.trim()}` : payload.prompt.trim(),
        negativePrompt: photoPolicy ? `${negativePrompt}, ${photoPolicy.negative}` : negativePrompt,
        seed,
        width,
        height,
        filenamePrefix: `StyleMatchAI/${aiTaskId}`,
        sourceImage,
        denoise: photoPolicy?.denoise,
        checkpoint,
      });
  const spendResult = holdPointsOnce();
  startUsage("comfyui", checkpoint);
  let queued;
  try {
    queued = await txt2img.queueComfyWorkflow({ aiTaskId, workflow });
  } catch (error) {
    const refundRes = spendResult?.charged
      ? ledger.refundFeature({
          userId: ctx.user_id,
          referenceId: aiTaskId,
          reason: error.code === "COMFYUI_OFFLINE" ? "ComfyUI 連線失敗自動退回點數" : "ComfyUI 拒絕工作流程自動退回點數",
        })
      : null;
    ledger.finalizeUsageCost({
      referenceId: aiTaskId,
      status: refundRes?.refunded ? "refunded" : "failed",
      pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
      provider: "comfyui",
      modelName: checkpoint,
      ...extractReceiptMetrics(null, startedMs),
    });
    fail(error.message, error.code, error.status || 502, error.details);
  }
  taskStore.insertQueued({
    ...baseRowFields,
    promptId: queued.prompt_id,
    negativePrompt,
    workflowVersion: panorama ? panoramaWorkflowVersion : sourceImage ? "stylematch-sdxl-img2img-v1" : "stylematch-sdxl-v1",
    checkpoint,
    seed,
    width,
    height,
    sourceMediaCount: Number(payload.source_media_count) || 0,
    outputType: payload.output_type || "perspective_draft",
    operation: panoramaManifest ? { ...operation, panorama_capture: panoramaManifest } : operation,
  });
  if (panorama && spendResult?.charged > 0) {
    fulfillCheckoutSession?.({
      id: `points_${aiTaskId}`,
      client_reference_id: aiTaskId,
      payment_status: "paid",
      amount_total: spendResult.charged,
      currency: "points",
      metadata: { ai_task_id: aiTaskId, unlocked_by_points: true, feature_key: featureKey },
    });
  }
  return {
    task: serializeImageTask(taskStore.getById(aiTaskId)),
    created: true,
    ...pointMeta(),
    ...(panorama && spendResult?.charged > 0 ? { unlocked_by_points: true } : {}),
  };
}
