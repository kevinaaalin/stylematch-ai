import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspectGeneratedImage } from "../../ai-quality.mjs";
import {
  ORIG_COMFY_CHECKPOINT,
  ORIG_COMFY_SDXL_RENDER,
  resolveSdxlCanvasDimensions,
} from "../../comfy-parity.mjs";
import { validateDirectionCompletion } from "../../direction-completion.mjs";
import { GEMINI_IMAGE_MODELS, generateGeminiImage } from "../../gemini-image-provider.mjs";
import {
  FIXED_TXT2IMG_CANVAS,
  VGPUMCP_TXT2IMG_BACKEND,
  extractWarmReceiptFields,
  formatUserErrorMessage,
} from "../vgpu-gateway/index.mjs";

export const DEFAULT_NEGATIVE_PROMPT = "low quality, blurry, distorted, watermark, text, unsafe construction detail";

function hydrateWorkflowTemplate(value, replacements) {
  if (Array.isArray(value)) return value.map((item) => hydrateWorkflowTemplate(item, replacements));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hydrateWorkflowTemplate(v, replacements)]));
  }
  return typeof value === "string" && Object.hasOwn(replacements, value) ? replacements[value] : value;
}

export function buildPanoramaComfyWorkflow({
  template,
  prompt,
  negativePrompt,
  seed,
  filenamePrefix,
  sourceImage,
  conceptOnly = false,
  checkpoint = ORIG_COMFY_CHECKPOINT,
} = {}) {
  const workflow = hydrateWorkflowTemplate(template, {
    "{{seed}}": seed,
    "{{checkpoint}}": checkpoint,
    "{{prompt}}": `${prompt} Preserve all unmasked geometry. Fill only masked unknown regions and polar gaps, blending seams continuously across the left/right ERP boundary.`,
    "{{negative_prompt}}": `${negativePrompt}, changed room layout, changed doors, changed windows, duplicated objects, visible seams, broken panorama boundary`,
    "{{filename_prefix}}": filenamePrefix,
    "{{source_image}}": sourceImage,
  });
  if (conceptOnly) workflow["3"].inputs.denoise = 1;
  return workflow;
}

export function buildSdxlComfyWorkflow({
  prompt,
  negativePrompt,
  seed,
  width,
  height,
  filenamePrefix,
  sourceImage = null,
  denoise = 0.72,
  checkpoint = ORIG_COMFY_CHECKPOINT,
} = {}) {
  const latentInput = sourceImage ? ["12", 0] : ["5", 0];
  return {
    3: {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 24,
        cfg: 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: sourceImage ? denoise : 1,
        model: ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: latentInput,
      },
    },
    4: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint } },
    5: { class_type: "EmptyLatentImage", inputs: { width, height, batch_size: 1 } },
    6: { class_type: "CLIPTextEncode", inputs: { text: prompt, clip: ["4", 1] } },
    7: { class_type: "CLIPTextEncode", inputs: { text: negativePrompt, clip: ["4", 1] } },
    8: { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    9: { class_type: "SaveImage", inputs: { filename_prefix: filenamePrefix, images: ["8", 0] } },
    ...(sourceImage
      ? {
          10: { class_type: "LoadImage", inputs: { image: sourceImage } },
          11: {
            class_type: "ImageScale",
            inputs: { image: ["10", 0], upscale_method: "lanczos", width, height, crop: "center" },
          },
          12: { class_type: "VAEEncode", inputs: { pixels: ["11", 0], vae: ["4", 2] } },
        }
      : {}),
  };
}

/**
 * Pure A51 payload & compute spec builder for `txt2img` (`txt2img-sdxl-colab` / `sdxl-txt2img-colab`).
 */
export function buildComputeSpec({
  payload = {},
  seed = 0,
  origComfyParity = false,
  defaultBackend = VGPUMCP_TXT2IMG_BACKEND,
  checkpoint = ORIG_COMFY_CHECKPOINT,
  defaultNegativePrompt = DEFAULT_NEGATIVE_PROMPT,
  startAfterAccount = undefined,
} = {}) {
  const canvas = origComfyParity
    ? resolveSdxlCanvasDimensions({ requestedWidth: payload.width, requestedHeight: payload.height })
    : { ...FIXED_TXT2IMG_CANVAS };

  const steps = origComfyParity
    ? (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : ORIG_COMFY_SDXL_RENDER.steps)
    : (payload.steps !== undefined ? Number(payload.steps) : undefined);
  const cfg = origComfyParity
    ? (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : ORIG_COMFY_SDXL_RENDER.cfg)
    : (payload.cfg !== undefined ? Number(payload.cfg) : undefined);
  const samplerName = origComfyParity ? (payload.sampler_name || ORIG_COMFY_SDXL_RENDER.sampler_name) : undefined;
  const scheduler = origComfyParity ? (payload.scheduler || ORIG_COMFY_SDXL_RENDER.scheduler) : undefined;
  const denoise = origComfyParity ? 1.0 : undefined;
  const workflowVersion = origComfyParity ? "vgpumcp-sdxl-txt2img-colab-v1" : "vgpumcp-txt2img-sdxl-colab-v1";
  const prompt = String(payload.prompt || "").trim();
  const negativePrompt = payload.negative_prompt || defaultNegativePrompt;

  const render = {
    width: canvas.width,
    height: canvas.height,
    ...(steps !== undefined ? { steps } : {}),
    ...(cfg !== undefined ? { cfg } : {}),
    ...(samplerName ? { sampler_name: samplerName } : {}),
    ...(scheduler ? { scheduler } : {}),
  };

  const metaBase = {
    backend: defaultBackend,
    gpu_shape: "L4",
    canvas,
    ...(origComfyParity
      ? {
          orig_comfy_parity: true,
          checkpoint,
          steps,
          cfg,
          sampler_name: samplerName,
          scheduler,
          denoise,
          width: canvas.width,
          height: canvas.height,
        }
      : {}),
  };

  const gatewayArgs = {
    prompt,
    negativePrompt,
    seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
    steps,
    cfg,
    ...(origComfyParity
      ? {
          backend: defaultBackend,
          width: canvas.width,
          height: canvas.height,
          sampler_name: samplerName,
          scheduler,
          denoise,
        }
      : {}),
    execTimeoutSeconds: payload.exec_timeout_seconds,
    startAfterAccount: startAfterAccount || undefined,
  };

  return {
    mode: "txt2img",
    backend: defaultBackend,
    workflowVersion,
    checkpoint: origComfyParity ? checkpoint : defaultBackend,
    canvas,
    render,
    denoise: denoise ?? 1.0,
    prompt,
    negativePrompt,
    metaBase,
    gatewayArgs,
  };
}

export function createTxt2ImgPipeline({
  vgpuGateway,
  dataDir,
  origComfyParity = false,
  checkpoint = ORIG_COMFY_CHECKPOINT,
  comfyUrl = "http://127.0.0.1:8188",
  googleConfig = {},
  formatGpuHardware,
  recordWarmSettlement,
  fail,
} = {}) {
  const defaultBackend = VGPUMCP_TXT2IMG_BACKEND;

  async function executeVgpu({ aiTaskId, payload, ctx, seed, taskStore, spec }) {
    const vgpuOutputDir = join(dataDir, "vgpumcp-txt2img");
    mkdirSync(vgpuOutputDir, { recursive: true });
    const generated = await vgpuGateway.generate({
      ...spec.gatewayArgs,
      taskId: aiTaskId,
      outputDir: vgpuOutputDir,
      onSlotAcquired: () => {
        recordWarmSettlement?.(null);
        taskStore.markRunning(aiTaskId);
      },
    });
    const actualW = generated.width || spec.canvas.width;
    const actualH = generated.height || spec.canvas.height;
    const qualityReport = inspectGeneratedImage({
      bytes: generated.bytes,
      contentType: generated.mimeType,
      expectedWidth: actualW,
      expectedHeight: actualH,
      outputType: payload.output_type || "perspective_draft",
    });
    const gpuHardware = formatGpuHardware?.(generated.rotation?.gpu_hardware) ?? null;
    const warm = extractWarmReceiptFields(generated);
    recordWarmSettlement?.({
      ...warm,
      ...(generated.accountId ? { account_id: generated.accountId } : {}),
      ...(generated.account ? { account_label: generated.account } : {}),
    });
    const usedBackend = generated.backend || defaultBackend;
    return {
      outcome: "pipeline_completed",
      status: "completed",
      promptId: generated.jobId,
      workflowVersion: spec.workflowVersion,
      modelId: usedBackend,
      width: actualW,
      height: actualH,
      outputPath: generated.outputPath,
      outputMimeType: generated.mimeType,
      outputSha256: generated.sha256,
      qualityReport,
      colabAccount: generated.account || null,
      receipt: generated.receipt,
      providerMetadata: {
        ...spec.metaBase,
        backend: usedBackend,
        job_id: generated.jobId,
        account: generated.account,
        account_id: generated.accountId,
        supplied_accounts: generated.suppliedAccounts || null,
        rotation: generated.rotation || null,
        ...warm,
        ...(gpuHardware ? { gpu_hardware: gpuHardware } : {}),
        width: actualW,
        height: actualH,
        bytes: generated.bytesLength,
        sha256: generated.sha256,
      },
    };
  }

  async function executeGeminiSync({ aiTaskId, payload, width, height, negativePrompt }) {
    const generated = await generateGeminiImage({
      apiKey: googleConfig.apiKey || "",
      defaultModel: googleConfig.defaultModel || GEMINI_IMAGE_MODELS.standard,
      highModel: googleConfig.highModel || GEMINI_IMAGE_MODELS.high,
      quality: payload.quality || "standard",
      prompt: payload.prompt.trim(),
      width,
      height,
      mimeType: "image/png",
    });
    const cloudDir = join(dataDir, "cloud-image-tasks");
    mkdirSync(cloudDir, { recursive: true });
    const outputPath = join(cloudDir, `${aiTaskId}.png`);
    writeFileSync(outputPath, generated.bytes);
    const qualityReport = inspectGeneratedImage({
      bytes: generated.bytes,
      contentType: generated.mimeType,
      expectedWidth: width,
      expectedHeight: height,
      outputType: payload.output_type || "perspective_draft",
    });
    const outputSha256 = createHash("sha256").update(generated.bytes).digest("hex");
    return {
      generated,
      outputPath,
      outputSha256,
      qualityReport,
      negativePrompt,
    };
  }

  async function queueComfyWorkflow({ aiTaskId, workflow }) {
    let response;
    try {
      response = await fetch(`${comfyUrl}/prompt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: workflow, client_id: "stylematch-local-api" }),
      });
    } catch (error) {
      throw Object.assign(
        new Error("ComfyUI is not reachable. Start the local ComfyUI service on port 8188."),
        { code: "COMFYUI_OFFLINE", status: 503, details: { cause: error.message, comfyui_url: comfyUrl } },
      );
    }
    if (!response.ok) {
      const bodyText = await response.text();
      throw Object.assign(new Error("ComfyUI rejected the workflow."), {
        code: "COMFYUI_WORKFLOW_REJECTED",
        status: 502,
        details: { response: bodyText },
      });
    }
    return response.json();
  }

  function formatFailure(error, spec) {
    const safeMessage = formatUserErrorMessage(error);
    return {
      safeMessage,
      providerMetadata: {
        ...spec.metaBase,
        error_code: error?.code || "VGPUMCP_FAILED",
        job_id: error?.details?.job_id || null,
        account: error?.details?.account || null,
        supplied_accounts: error?.details?.supplied_accounts || null,
        outcome_class: error?.details?.outcome_class || null,
        teardown_code: error?.details?.teardown_code || null,
      },
      colabAccount: error?.details?.account || null,
      refundReason: safeMessage || "純文字文生圖失敗自動退回點數",
      modelName: defaultBackend,
    };
  }

  async function uploadComfyFile(path, filename) {
    const bytes = readFileSync(path);
    const form = new FormData();
    form.append("image", new Blob([bytes], { type: "image/png" }), filename);
    form.append("type", "input");
    form.append("overwrite", "true");
    const response = await fetch(`${comfyUrl}/upload/image`, { method: "POST", body: form });
    if (!response.ok) throw new Error(`ComfyUI panorama upload failed (${response.status}).`);
    const uploaded = await response.json();
    return uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name;
  }

  async function uploadComfySource(sourceUrl, aiTaskId) {
    if (!sourceUrl || (!sourceUrl.startsWith("data:image/") && !/^https?:\/\//.test(sourceUrl))) return null;
    const sourceResponse = await fetch(sourceUrl);
    if (!sourceResponse.ok) throw new Error(`Source image could not be read (${sourceResponse.status}).`);
    const blob = await sourceResponse.blob();
    const extension = blob.type.includes("png") ? "png" : "jpg";
    const filename = `${aiTaskId}-source.${extension}`;
    const form = new FormData();
    form.append("image", blob, filename);
    form.append("type", "input");
    form.append("overwrite", "true");
    const response = await fetch(`${comfyUrl}/upload/image`, { method: "POST", body: form });
    if (!response.ok) throw new Error(`ComfyUI source upload failed (${response.status}).`);
    const uploaded = await response.json();
    return uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name;
  }

  async function prepareComfyPanoramaInput({ payload, aiTaskId, width, height, rootDir, pythonBin = "python3", conceptPanoramaVerified = false, materializeImageSource }) {
    const capture = payload.source_content?.panorama_capture;
    const ordered = Array.isArray(capture?.ordered_sources) ? capture.ordered_sources : [];
    const expected = ["front", "right", "back", "left"];
    const concept = capture?.input_mode === "concept_direction_completion";
    const completion = concept || capture?.input_mode === "partial_direction_completion";
    if (completion) {
      try { validateDirectionCompletion(capture); } catch (error) { fail(error.message, "DIRECTION_COMPLETION_INVALID", 400); }
      if (concept && !conceptPanoramaVerified) fail("零照片環景 Provider 尚未通過真實 ERP 品質驗收", "CONCEPT_PANORAMA_NOT_VERIFIED", 503);
    } else if (capture?.input_mode !== "four_direction_photos" || ordered.length !== 4 || expected.some((d, i) => ordered[i]?.id !== d || !ordered[i]?.media_url)) {
      fail("Panorama generation requires four ordered sources: front, right, back, left.", "PANORAMA_FOUR_DIRECTION_SOURCES_REQUIRED", 400, { expected_order: expected });
    }
    if (width !== height * 2) fail("Panorama output must use an exact 2:1 ratio.", "PANORAMA_RATIO_INVALID", 400, { width, height });
    if (new Set(ordered.map((entry) => entry.media_url)).size !== ordered.length) fail("Each direction must use a different source photo.", "PANORAMA_DUPLICATE_SOURCE", 400);

    const taskDir = join(dataDir, "panorama-tasks", aiTaskId);
    mkdirSync(taskDir, { recursive: true });
    const inputPaths = {};
    for (const direction of expected) {
      const entry = ordered.find((item) => item.id === direction);
      if (!entry && completion) continue;
      inputPaths[direction] = await materializeImageSource(entry.media_url, join(taskDir, direction));
    }
    const outputPath = join(taskDir, "erp-draft.png");
    const maskPath = join(taskDir, "erp-mask.png");
    const manifestPath = join(taskDir, "manifest.json");
    const script = join(rootDir, "scripts", "four_direction_to_erp.py");
    const args = [
      script,
      ...Object.entries(inputPaths).flatMap(([direction, p]) => [`--${direction}`, p]),
      ...(completion ? ["--allow-partial"] : []),
      ...(concept ? ["--concept-only"] : []),
      "--output", outputPath, "--mask-output", maskPath, "--manifest-output", manifestPath,
      "--width", String(width), "--height", String(height), "--hfov", String(Number(capture.horizontal_fov_degrees) || 100),
    ];
    const result = spawnSync(pythonBin, args, { cwd: rootDir, encoding: "utf8", timeout: 120000, windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr || "Panorama projection failed.");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const sourceImage = await uploadComfyFile(outputPath, `${aiTaskId}-erp-draft.png`);
    return { sourceImage, manifest };
  }

  return {
    name: "txt2img",
    buildComputeSpec: (args) => buildComputeSpec({ origComfyParity, defaultBackend, checkpoint, ...args }),
    executeVgpu,
    executeGeminiSync,
    queueComfyWorkflow,
    uploadComfyFile,
    uploadComfySource,
    prepareComfyPanoramaInput,
    formatFailure,
    fail,
  };
}
