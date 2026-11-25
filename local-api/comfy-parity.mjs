import { photoDesignPolicy } from "../src/lib/photoDesignPolicy.js";

export const ORIG_COMFY_CHECKPOINT = "sd_xl_base_1.0.safetensors";
export const ORIG_COMFY_TXT2IMG_BACKEND = "sdxl-txt2img-colab";
export const DEFAULT_TXT2IMG_BACKEND = "txt2img-sdxl-colab";

export const SDXL_ALLOWED_SAMPLERS = Object.freeze([
  "euler",
  "dpmpp_2m",
  "euler_ancestral",
  "dpmpp_2m_sde",
  "dpmpp_sde",
]);

export const SDXL_ALLOWED_SCHEDULERS = Object.freeze([
  "normal",
  "karras",
  "exponential",
  "sgm_uniform",
]);

export const SDXL_ALLOWED_INPAINT_MODES = Object.freeze([
  "vae_encode_for_inpaint",
  "latent_noise_mask",
]);

export const SDXL_PARITY_CANVAS_POLICY = Object.freeze({
  multiple: 64,
  minSide: 512,
  maxSide: 2048,
  minPixels: 262144,
  maxPixels: 2097152,
});

export const ORIG_COMFY_PANORAMA_RENDER = Object.freeze({
  steps: 28,
  cfg: 6.5,
  sampler_name: "dpmpp_2m",
  scheduler: "karras",
  // Owner decision 2026-11-25: VAEEncodeForInpaint overwrites empty polar/seam gaps with 0.5 flat gray,
  // so denoise = 1.0 is required on sd_xl_base_1.0 for clean full-sphere completion.
  denoise: 1.0,
  grow_mask_by: 12,
});

export const ORIG_COMFY_SDXL_RENDER = Object.freeze({
  steps: 24,
  cfg: 7,
  sampler_name: "euler",
  scheduler: "normal",
  denoise: 0.72,
  grow_mask_by: 12,
});

/**
 * Resolves a host binary command across POSIX and Windows hosts without ever
 * leaking a Windows backslash path onto Linux/macOS runtimes.
 */
export function resolveHostBinary(envValue, unixDefault, winDefault, platform = process.platform) {
  const configured = String(envValue || "").trim();
  if (configured && (platform === "win32" || !configured.includes("\\"))) return configured;
  if (platform !== "win32") return unixDefault;
  return configured || winDefault;
}

export function isOrigComfyParityEnabled(env = process.env) {
  return String(env?.STYLEMATCH_ORIG_COMFY_PARITY || "").trim().toLowerCase() === "true";
}

export function resolveTxt2ImgBackend(env = process.env) {
  const explicit = String(env?.VGPUMCP_TXT2IMG_BACKEND || "").trim();
  if (explicit) return explicit;
  return isOrigComfyParityEnabled(env) ? ORIG_COMFY_TXT2IMG_BACKEND : DEFAULT_TXT2IMG_BACKEND;
}

function fitAspectCanvas64(width, height, policy = SDXL_PARITY_CANVAS_POLICY) {
  const { multiple, minSide, maxSide, minPixels, maxPixels } = policy;
  const sourcePixels = width * height;
  const targetPixels = Math.min(maxPixels, Math.max(minPixels, sourcePixels));
  const aspect = width / height;
  let best = null;
  for (let w = minSide; w <= maxSide; w += multiple) {
    const exactH = w / aspect / multiple;
    for (const units of new Set([Math.floor(exactH), Math.ceil(exactH)])) {
      const h = units * multiple;
      if (h < minSide || h > maxSide) continue;
      const pixels = w * h;
      if (pixels < minPixels || pixels > maxPixels) continue;
      const aspectErr = Math.abs(Math.log((w / h) / aspect));
      const areaErr = Math.abs(pixels - targetPixels) / targetPixels;
      const score = aspectErr * 10 + areaErr;
      if (!best || score < best.score) best = { width: w, height: h, score };
    }
  }
  return best ? { width: best.width, height: best.height } : { width: 1024, height: 1024 };
}

export function isValidSdxlCanvas(width, height, policy = SDXL_PARITY_CANVAS_POLICY) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isInteger(w) || !Number.isInteger(h)) return false;
  if (w < policy.minSide || w > policy.maxSide || h < policy.minSide || h > policy.maxSide) return false;
  if (w % policy.multiple !== 0 || h % policy.multiple !== 0) return false;
  const pixels = w * h;
  return pixels >= policy.minPixels && pixels <= policy.maxPixels;
}

/**
 * Resolves paired multiple-of-64 dimensions within SDXL Colab pixel bounds (262144..2097152).
 */
export function resolveSdxlCanvasDimensions({
  requestedWidth = null,
  requestedHeight = null,
  sourceWidth = null,
  sourceHeight = null,
  defaultWidth = 1024,
  defaultHeight = 1024,
  policy = SDXL_PARITY_CANVAS_POLICY,
} = {}) {
  const reqW = Number(requestedWidth);
  const reqH = Number(requestedHeight);
  if (Number.isFinite(reqW) && reqW > 0 && Number.isFinite(reqH) && reqH > 0) {
    if (isValidSdxlCanvas(reqW, reqH, policy)) return { width: reqW, height: reqH };
    return fitAspectCanvas64(reqW, reqH, policy);
  }
  const srcW = Number(sourceWidth);
  const srcH = Number(sourceHeight);
  if (Number.isFinite(srcW) && srcW > 0 && Number.isFinite(srcH) && srcH > 0) {
    if (isValidSdxlCanvas(srcW, srcH, policy)) return { width: srcW, height: srcH };
    return fitAspectCanvas64(srcW, srcH, policy);
  }
  return { width: defaultWidth, height: defaultHeight };
}

export function buildOrigComfyPanoramaPrompts({ prompt, negativePrompt }) {
  const cleanPrompt = String(prompt || "").trim();
  const cleanNeg = String(negativePrompt || "").trim();
  return {
    prompt: `${cleanPrompt} Preserve all unmasked geometry. Fill only masked unknown regions and polar gaps, blending seams continuously across the left/right ERP boundary.`,
    negativePrompt: cleanNeg
      ? `${cleanNeg}, changed room layout, changed doors, changed windows, duplicated objects, visible seams, broken panorama boundary`
      : "changed room layout, changed doors, changed windows, duplicated objects, visible seams, broken panorama boundary",
  };
}

export function buildOrigComfySdxlPrompts({
  prompt,
  negativePrompt,
  creativeMode = null,
  space = null,
  applyPhotoPolicy = false,
} = {}) {
  const cleanPrompt = String(prompt || "").trim();
  const cleanNeg = String(negativePrompt || "").trim();
  const photoPolicy = applyPhotoPolicy && creativeMode ? photoDesignPolicy(creativeMode, space) : null;
  if (!photoPolicy) {
    return {
      prompt: cleanPrompt,
      negativePrompt: cleanNeg,
      denoise: null,
      photoPolicy: null,
    };
  }
  return {
    prompt: `${photoPolicy.prompt} ${cleanPrompt}`.trim(),
    negativePrompt: photoPolicy.negative
      ? (cleanNeg ? `${cleanNeg}, ${photoPolicy.negative}` : photoPolicy.negative)
      : cleanNeg,
    denoise: photoPolicy.denoise,
    photoPolicy,
  };
}

function paramError(message, code = "VIDEO_RENDER_PARAM_OUT_OF_RANGE", details = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = 422;
  err.details = details;
  return err;
}

/**
 * Normalizes and validates SDXL `render` wire contract fields:
 * `steps`, `cfg`, `sampler_name`, `scheduler`, `grow_mask_by`, `inpaint_mode`, paired `width`/`height`,
 * and IP-Adapter weights. Single-side `width`/`height` (or 0) is omitted so single-side is never sent.
 */
export function sanitizeSdxlRenderParams(
  payload = {},
  {
    baseRender = {},
    allowRenderOverride = true,
    isInpaint = false,
    isIpAdapter = false,
    defaultGrowMaskBy = 12,
    policy = SDXL_PARITY_CANVAS_POLICY,
  } = {},
) {
  const rawOverride = allowRenderOverride && payload?.render && typeof payload.render === "object" ? payload.render : {};
  const pick = (key, ...aliases) => {
    for (const k of [key, ...aliases]) {
      if (rawOverride[k] !== undefined && rawOverride[k] !== null && rawOverride[k] !== "") return rawOverride[k];
      if (payload?.[k] !== undefined && payload?.[k] !== null && payload?.[k] !== "") return payload[k];
      if (baseRender?.[k] !== undefined && baseRender?.[k] !== null && baseRender?.[k] !== "") return baseRender[k];
    }
    return undefined;
  };

  const render = {};

  if (isInpaint) {
    const rawGrow = pick("grow_mask_by");
    render.grow_mask_by = rawGrow !== undefined && Number.isInteger(Number(rawGrow))
      ? Math.min(64, Math.max(0, Number(rawGrow)))
      : defaultGrowMaskBy;

    const rawInpaintMode = pick("inpaint_mode");
    if (rawInpaintMode !== undefined) {
      const inpaintMode = String(rawInpaintMode).trim();
      if (!SDXL_ALLOWED_INPAINT_MODES.includes(inpaintMode)) {
        throw paramError(
          `Unsupported inpaint_mode: ${inpaintMode}`,
          "VIDEO_RENDER_PARAM_OUT_OF_RANGE",
          { inpaint_mode: inpaintMode, allowed: SDXL_ALLOWED_INPAINT_MODES },
        );
      }
      render.inpaint_mode = inpaintMode;
    }
  }

  const rawSteps = pick("steps");
  if (rawSteps !== undefined) {
    const parsedSteps = Number(rawSteps);
    if (!Number.isInteger(parsedSteps) || parsedSteps < 10 || parsedSteps > 60) {
      throw paramError("render.steps must be an integer between 10 and 60.", "VIDEO_RENDER_PARAM_OUT_OF_RANGE", { steps: rawSteps });
    }
    render.steps = parsedSteps;
  }

  const rawCfg = pick("cfg");
  if (rawCfg !== undefined) {
    const parsedCfg = Number(rawCfg);
    if (!Number.isFinite(parsedCfg) || parsedCfg < 1 || parsedCfg > 15) {
      throw paramError("render.cfg must be a number between 1 and 15.", "VIDEO_RENDER_PARAM_OUT_OF_RANGE", { cfg: rawCfg });
    }
    render.cfg = parsedCfg;
  }

  const rawSampler = pick("sampler_name", "samplerName");
  if (rawSampler !== undefined) {
    const sampler = String(rawSampler).trim();
    if (!SDXL_ALLOWED_SAMPLERS.includes(sampler)) {
      throw paramError(`Unsupported sampler_name: ${sampler}`, "VIDEO_RENDER_PARAM_OUT_OF_RANGE", { sampler_name: sampler, allowed: SDXL_ALLOWED_SAMPLERS });
    }
    render.sampler_name = sampler;
  }

  const rawScheduler = pick("scheduler");
  if (rawScheduler !== undefined) {
    const scheduler = String(rawScheduler).trim();
    if (!SDXL_ALLOWED_SCHEDULERS.includes(scheduler)) {
      throw paramError(`Unsupported scheduler: ${scheduler}`, "VIDEO_RENDER_PARAM_OUT_OF_RANGE", { scheduler, allowed: SDXL_ALLOWED_SCHEDULERS });
    }
    render.scheduler = scheduler;
  }

  // vgpumcp rejects `render.denoise` (VMCP_RENDER_PARAM_OUT_OF_RANGE) and expects `denoise` exclusively on `clips[].denoise`.

  const rawW = pick("width");
  const rawH = pick("height");
  const numW = Number(rawW);
  const numH = Number(rawH);
  // Only forward width/height when BOTH sides are positive; if either is unset or 0, omit both.
  if (rawW !== undefined && rawH !== undefined && Number.isFinite(numW) && Number.isFinite(numH) && numW > 0 && numH > 0) {
    if (!isValidSdxlCanvas(numW, numH, policy)) {
      throw paramError(
        `render canvas ${numW}x${numH} must be multiples of ${policy.multiple} within ${policy.minPixels}..${policy.maxPixels} pixels.`,
        "VMCP_CANVAS_UNSUPPORTED",
        { width: numW, height: numH },
      );
    }
    render.width = numW;
    render.height = numH;
  }

  if (isIpAdapter) {
    const rawWeight = pick("ipadapter_weight");
    if (rawWeight !== undefined && Number.isFinite(Number(rawWeight))) {
      render.ipadapter_weight = Math.min(1.5, Math.max(0.0, Number(rawWeight)));
    }
    const rawEndAt = pick("ipadapter_end_at");
    if (rawEndAt !== undefined && Number.isFinite(Number(rawEndAt))) {
      render.ipadapter_end_at = Math.min(1.0, Math.max(0.1, Number(rawEndAt)));
    }
  }

  return render;
}

/**
 * Selects the vgpumcp route for source-image tasks.
 * When `origComfyParity` is true, non-masked img2img tasks (AIGenerate / ReferenceCanvas /
 * FloorPlanVisualizer fallback) route verbatim to `sdxl-img2img-colab` with `photoDesignPolicy`
 * denoise rather than `interior-restyle-colab` or heuristic multi-source `ipadapter`.
 */
export function selectVgpuSourceRoute({
  payload = {},
  operation = {},
  hasMask = false,
  sourceCount = 1,
  origComfyParity = false,
  backends = {
    inpaint: "sdxl-inpaint-colab",
    img2img: "sdxl-img2img-colab",
    ipadapter: "sdxl-ipadapter-colab",
    restyle: "interior-restyle-colab",
    txt2img: DEFAULT_TXT2IMG_BACKEND,
  },
} = {}) {
  const creativeMode = operation.creative_mode || payload.source_content?.creative_mode || null;
  const space = operation.space || payload.room || null;
  const policyDenoise = creativeMode ? photoDesignPolicy(creativeMode, space).denoise : 0.72;

  if (hasMask) {
    return {
      mode: "sdxl_inpaint",
      backend: backends.inpaint || "sdxl-inpaint-colab",
      workflowVersion: "vgpumcp-sdxl-inpaint-colab-v1",
      rawPrompt: true,
      defaultDenoise: Number.isFinite(Number(payload.denoise))
        ? Number(payload.denoise)
        : (origComfyParity ? policyDenoise : 0.78),
    };
  }

  if (!origComfyParity && operation.vgpumcp_mode === "txt2img_synthesis") {
    return {
      mode: "txt2img_synthesis",
      backend: backends.txt2img || DEFAULT_TXT2IMG_BACKEND,
      workflowVersion: "vgpumcp-img2img-synthesis-v1",
      rawPrompt: false,
      defaultDenoise: null,
    };
  }

  const explicitIpAdapter = operation.vgpumcp_mode === "sdxl_ipadapter"
    || operation.vgpumcp_backend === (backends.ipadapter || "sdxl-ipadapter-colab")
    || operation.intent_id === "VE-09"
    || operation.intent === "apply_reference"
    || payload.purpose === "stylemix_candidate";

  if (sourceCount >= 2 && (origComfyParity ? explicitIpAdapter : (explicitIpAdapter || operation.fusion || sourceCount <= 4))) {
    return {
      mode: "sdxl_ipadapter",
      backend: backends.ipadapter || "sdxl-ipadapter-colab",
      workflowVersion: "vgpumcp-sdxl-ipadapter-colab-v1",
      rawPrompt: true,
      defaultDenoise: Number.isFinite(Number(payload.denoise)) ? Number(payload.denoise) : 0.75,
    };
  }

  if (origComfyParity) {
    return {
      mode: "sdxl_img2img",
      backend: backends.img2img || "sdxl-img2img-colab",
      workflowVersion: "vgpumcp-sdxl-img2img-colab-v1",
      rawPrompt: true,
      defaultDenoise: Number.isFinite(Number(payload.denoise)) ? Number(payload.denoise) : policyDenoise,
    };
  }

  const inputType = payload.source_content?.input_type;
  const outputType = String(payload.output_type || "");
  const useSdxlImg2Img = (
    operation.vgpumcp_backend === (backends.img2img || "sdxl-img2img-colab")
    || operation.vgpumcp_mode === "sdxl_img2img"
    || ["allow_remodeling", "concept_reimagine"].includes(creativeMode)
    || ["floor_plan", "sketch"].includes(inputType)
    || operation.intent_id === "VE-10"
    || outputType.startsWith("floorplan_")
  );
  if (useSdxlImg2Img) {
    return {
      mode: "sdxl_img2img",
      backend: backends.img2img || "sdxl-img2img-colab",
      workflowVersion: "vgpumcp-sdxl-img2img-colab-v1",
      rawPrompt: true,
      defaultDenoise: Number.isFinite(Number(payload.denoise))
        ? Number(payload.denoise)
        : (creativeMode === "concept_reimagine" ? 0.85 : 0.72),
    };
  }

  return {
    mode: undefined,
    backend: backends.restyle || "interior-restyle-colab",
    workflowVersion: "vgpumcp-interior-restyle-colab-v1",
    rawPrompt: false,
    defaultDenoise: null,
  };
}
