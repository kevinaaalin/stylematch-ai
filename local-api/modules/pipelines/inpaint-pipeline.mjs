import {
  ORIG_COMFY_SDXL_RENDER,
  SDXL_ALLOWED_INPAINT_MODES,
  buildOrigComfySdxlPrompts,
  resolveSdxlCanvasDimensions,
} from "../../comfy-parity.mjs";
import { formatUserErrorMessage } from "../vgpu-gateway/index.mjs";
import {
  SDXL_INPAINT_BACKEND,
  runVideoMcpImageRender,
} from "./img2img-pipeline.mjs";

export { SDXL_INPAINT_BACKEND };

/**
 * Guards that `sdxl_inpaint` `render` never carries `width`, `height`, or `denoise`.
 */
export function assertInpaintRenderSpec(render = {}) {
  if (!render || typeof render !== "object") return;
  if (Object.hasOwn(render, "width") || Object.hasOwn(render, "height")) {
    const err = new Error("sdxl_inpaint forbids render.width and render.height.");
    err.code = "VMCP_RENDER_PARAM_OUT_OF_RANGE";
    err.status = 422;
    err.details = { render };
    throw err;
  }
  if (Object.hasOwn(render, "denoise")) {
    const err = new Error("sdxl_inpaint forbids render.denoise (denoise belongs on clips[]).");
    err.code = "VMCP_RENDER_PARAM_OUT_OF_RANGE";
    err.status = 422;
    err.details = { render };
    throw err;
  }
}

/**
 * Pure A53 payload & compute spec builder for `sdxl_inpaint`.
 * Enforces `grow_mask_by` & `inpaint_mode` and strictly forbids `render.width` / `render.height`.
 */
export function buildComputeSpec({
  payload = {},
  operation = {},
  route = {},
  sourceDims = null,
  primarySource = null,
  maskSource = null,
  origComfyParity = false,
  defaultNegativePrompt = "low quality, blurry, distorted, watermark, text, unsafe construction detail",
  fallbackWidth = 1024,
  fallbackHeight = 1024,
} = {}) {
  const sdxlCanvas = origComfyParity
    ? resolveSdxlCanvasDimensions({
        requestedWidth: payload.width,
        requestedHeight: payload.height,
        sourceWidth: sourceDims?.width,
        sourceHeight: sourceDims?.height,
      })
    : null;
  const initW = sdxlCanvas?.width || sourceDims?.width || fallbackWidth;
  const initH = sdxlCanvas?.height || sourceDims?.height || fallbackHeight;

  const rawGrow = payload.grow_mask_by ?? payload.render?.grow_mask_by;
  const growMaskBy = Number.isInteger(Number(rawGrow))
    ? Math.min(64, Math.max(0, Number(rawGrow)))
    : ORIG_COMFY_SDXL_RENDER.grow_mask_by;

  const rawInpaintMode = payload.inpaint_mode || payload.render?.inpaint_mode;
  const inpaintMode = rawInpaintMode
    ? String(rawInpaintMode).trim()
    : (origComfyParity ? "latent_noise_mask" : "vae_encode_for_inpaint");
  if (!SDXL_ALLOWED_INPAINT_MODES.includes(inpaintMode)) {
    const err = new Error(`Unsupported inpaint_mode: ${inpaintMode}`);
    err.code = "VMCP_RENDER_PARAM_OUT_OF_RANGE";
    err.status = 422;
    err.details = { inpaint_mode: inpaintMode, allowed: SDXL_ALLOWED_INPAINT_MODES };
    throw err;
  }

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
    : (route.defaultDenoise ?? 0.78);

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
  const stylePrompt = parityPrompts ? parityPrompts.prompt : String(payload.prompt || "").trim();
  const negPrompt = parityPrompts ? parityPrompts.negativePrompt : defaultNegativePrompt;

  // Strictly build `render` WITHOUT width, height, or denoise.
  const render = {
    grow_mask_by: growMaskBy,
    ...(origComfyParity || rawInpaintMode ? { inpaint_mode: inpaintMode } : {}),
    ...(steps !== undefined ? { steps } : {}),
    ...(cfg !== undefined ? { cfg } : {}),
    ...(samplerName ? { sampler_name: samplerName } : {}),
    ...(scheduler ? { scheduler } : {}),
  };
  assertInpaintRenderSpec(render);

  const parityRenderSpec = origComfyParity ? render : undefined;

  const createPayload = {
    reference_image: primarySource?.dataUrl || null,
    mask_image: maskSource?.dataUrl || null,
    grow_mask_by: growMaskBy,
    ...(origComfyParity || rawInpaintMode ? { inpaint_mode: inpaintMode } : {}),
    ...(origComfyParity ? { target_width: initW, target_height: initH } : {}),
    mode: "sdxl_inpaint",
    raw_prompt: true,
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

  return {
    mode: "sdxl_inpaint",
    backend: route.backend || SDXL_INPAINT_BACKEND,
    workflowVersion: route.workflowVersion || "vgpumcp-sdxl-inpaint-colab-v1",
    canvas: { width: initW, height: initH },
    render,
    denoise,
    grow_mask_by: growMaskBy,
    inpaint_mode: origComfyParity ? inpaintMode : null,
    steps,
    cfg,
    sampler_name: samplerName,
    scheduler,
    negativePrompt: parityPrompts?.negativePrompt ?? defaultNegativePrompt,
    createPayload,
  };
}

export function createInpaintPipeline({
  videoMcp,
  origComfyParity = false,
  recordWarmSettlement,
  persistVideoResult,
} = {}) {
  async function execute({
    aiTaskId,
    payload,
    spec,
    route,
    sourceMetaBase,
    videoCtx,
    videoAuth,
    taskStore,
  }) {
    assertInpaintRenderSpec(spec.render);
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
        backendUsed: route.backend || SDXL_INPAINT_BACKEND,
        workflowUsed: route.workflowVersion || "vgpumcp-sdxl-inpaint-colab-v1",
        rendered: primaryRes,
        sourceMetaBase,
        initW: spec.canvas.width,
        initH: spec.canvas.height,
      });
    }
    throw Object.assign(new Error(`${route.backend || SDXL_INPAINT_BACKEND} 局部或畫面變化幅度過小，請嘗試調整提示詞後再試。`), {
      code: "VGPUMCP_LOW_CHANGE",
      details: {
        job_id: primaryRes.createdRender?.videomcp_job_id || null,
        render_id: primaryRes.createdRender?.render_id || null,
        createdRender: primaryRes.createdRender || null,
      },
    });
  }

  function formatFailure(error, sourceMetaBase) {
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
      refundReason: safeMessage || "遮罩重繪失敗自動退回點數",
      modelName: SDXL_INPAINT_BACKEND,
    };
  }

  return {
    name: "inpaint",
    buildComputeSpec: (args) => buildComputeSpec({ origComfyParity, ...args }),
    execute,
    formatFailure,
  };
}
