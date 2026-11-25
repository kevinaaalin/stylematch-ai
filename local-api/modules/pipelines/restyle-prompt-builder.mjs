import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  SDXL_ALLOWED_SAMPLERS,
  SDXL_ALLOWED_SCHEDULERS,
  sanitizeSdxlRenderParams,
} from "../../comfy-parity.mjs";
import {
  DEFAULT_NEGATIVE_PROMPT,
  DENOISE_BOUNDS,
  LOW_CHANGE_RMSE_THRESHOLD,
  buildRenderPrompt,
  measureChangeRmse,
  selectRenderStrength,
} from "../../render-prompt.mjs";
import {
  SDXL_INPAINT_MASK_COVERAGE_BOUNDS,
  STAGING_BACKEND,
  STAGING_ENABLED_ENV,
  STAGING_LOW_CHANGE_RMSE_THRESHOLD,
  canonicalizeInpaintMask,
  canonicalizeMask,
  measureMaskedChangeRmse,
  resolveStagingRender,
  suggestFloorMask,
} from "../../staging-mask.mjs";
import {
  CANVAS_POLICY,
  SDXL_CANVAS_POLICY,
  normalizeReferenceImage,
  normalizeStyleReferenceImage,
  normalizedCanvas,
} from "../media/media-facade.mjs";

export {
  CANVAS_POLICY,
  DEFAULT_NEGATIVE_PROMPT,
  DENOISE_BOUNDS,
  LOW_CHANGE_RMSE_THRESHOLD,
  SDXL_ALLOWED_SAMPLERS,
  SDXL_ALLOWED_SCHEDULERS,
  SDXL_CANVAS_POLICY,
  SDXL_INPAINT_MASK_COVERAGE_BOUNDS,
  STAGING_BACKEND,
  STAGING_ENABLED_ENV,
  STAGING_LOW_CHANGE_RMSE_THRESHOLD,
  buildRenderPrompt,
  canonicalizeInpaintMask,
  canonicalizeMask,
  measureChangeRmse,
  measureMaskedChangeRmse,
  normalizeReferenceImage,
  normalizeStyleReferenceImage,
  normalizedCanvas,
  resolveStagingRender,
  sanitizeSdxlRenderParams,
  selectRenderStrength,
  suggestFloorMask,
};

export const VIDEOMCP_BACKEND = "interior-restyle-colab";
export const SDXL_INPAINT_BACKEND = "sdxl-inpaint-colab";
export const SDXL_IMG2IMG_BACKEND = "sdxl-img2img-colab";
export const SDXL_IPADAPTER_BACKEND = "sdxl-ipadapter-colab";
export const DAILY_RENDER_LIMIT = 10;
export const TRIAL_BUDGET_TOTAL_CAP = 200.0;
export const DAILY_LIMIT_ENV = "STYLEMATCH_VIDEOMCP_DAILY_LIMIT";
export const TRIAL_BUDGET_CAP_ENV = "STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP";
export const CONSERVATIVE_JOB_MAX_UNITS = 5.0;

export const SDXL_DENOISE_BOUNDS = Object.freeze({ min: 0.1, max: 1.0 });
export const SDXL_DEFAULT_DENOISE = 0.72;
export const SDXL_IPADAPTER_DENOISE_BOUNDS = Object.freeze({ min: 0.3, max: 1.0 });
export const SDXL_IPADAPTER_DEFAULT_DENOISE = 0.75;
export const SDXL_DEFAULT_GROW_MASK_BY = 12;
export const SDXL_INPAINT_LOW_CHANGE_THRESHOLD = 0.02;
export const SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD = 0.02;
export const QUOTA_TIME_ZONE = "Asia/Taipei";
export const RENDER_MEMBER_TIERS = Object.freeze(["headquarter", "dealer", "certified_member"]);
export const RUN_ENABLED_ENV = "STYLEMATCH_VIDEOMCP_RUN_ENABLED";
export const TERMINAL_STATUSES = new Set(["completed", "failed", "failed_verification", "low_change"]);
export const LOW_CHANGE_MESSAGE = "本次生成變化過小，未扣除試用額度，請調整風格描述後重試";
const MAX_SWEEP_CLIPS = 4;

export const STAGING_REFUSAL_MESSAGES = Object.freeze({
  VMCP_MASK_REQUIRED: "擺設範圍遮罩遺失，請重設遮罩後再試。",
  VMCP_MASK_UNSUPPORTED: "此生成模式不支援擺設範圍遮罩，請改用一般風格示意。",
  VMCP_MASK_UNREADABLE: "擺設範圍遮罩無法讀取，請重設遮罩後再試。",
  VMCP_MASK_NOT_GREYSCALE: "擺設範圍遮罩格式不正確，請重設遮罩後再試。",
  VMCP_MASK_CANVAS_MISMATCH: "擺設範圍遮罩與照片尺寸不一致，請重新上傳照片並重設遮罩。",
  VMCP_MASK_COVERAGE_OUT_OF_RANGE: "擺設範圍需佔照片的 1% 至 90%，請調整遮罩範圍後再試。",
  VMCP_RENDER_PARAM_OUT_OF_RANGE: "生成參數超出服務允許範圍，請稍後再試。",
});

const FILTER_PATTERNS = [
  /\bnatural\s+light(?:ing)?\b/giu, /\bday\s*light(?:ing)?\b/giu, /\bsun\s*light\b/giu, /\bsunlit\b/giu,
  /\bsunshine\b/giu, /\bsun[-\s]?drenched\b/giu, /\bsky\s*lights?\b/giu,
  /\bwindows?\b/giu, /\bglazing\b/giu, /窗(?:戶|户|口|景|簾|帘|台|框)?/gu,
  /採光/gu, /日光/gu, /陽光/gu, /自然光/gu, /天窗/gu,
];

export function adapterError(message, code, status = 400, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function resolveDailyRenderLimit(env = process.env) {
  const raw = env?.[DAILY_LIMIT_ENV];
  if (raw === undefined || raw === null || String(raw).trim() === "") return DAILY_RENDER_LIMIT;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DAILY_RENDER_LIMIT;
}

export function resolveTrialBudgetCap(env = process.env) {
  const raw = env?.[TRIAL_BUDGET_CAP_ENV];
  if (raw === undefined || raw === null || String(raw).trim() === "") return TRIAL_BUDGET_TOTAL_CAP;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : TRIAL_BUDGET_TOTAL_CAP;
}

export function generateCapabilityToken() {
  return "cap_" + randomBytes(32).toString("hex");
}

export function compareCapabilityTokens(expected, provided) {
  if (typeof expected !== "string" || typeof provided !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function resolveDenoiseList(payload = {}, serverDefault, bounds = DENOISE_BOUNDS) {
  const raw = payload.denoise_sweep != null ? payload.denoise_sweep : (payload.denoise != null ? [payload.denoise] : [serverDefault]);
  const list = Array.isArray(raw) ? raw.map(Number) : [];
  if (!list.length || list.length > MAX_SWEEP_CLIPS || list.some((value) => !Number.isFinite(value) || value < bounds.min || value > bounds.max)) {
    throw adapterError(`denoise must be 1-${MAX_SWEEP_CLIPS} values within ${bounds.min}-${bounds.max}.`, "VIDEO_DENOISE_INVALID", 422, { denoise: raw });
  }
  return list;
}

export function filterLightingTerms(value) {
  let filtered = String(value || "");
  const removed = [];
  for (const pattern of FILTER_PATTERNS) {
    filtered = filtered.replace(pattern, (match) => {
      removed.push(match);
      return " ";
    });
  }
  for (let previous = null; previous !== filtered;) {
    previous = filtered;
    filtered = filtered.replace(/\b(?:with|through|and|large|big|bright|lots\s+of|plenty\s+of)(?=\s*(?:[,.;:，。；：、與和及]|$))/giu, "");
  }
  filtered = filtered
    .replace(/[與和及]\s*(?=[,.;:，。；：、]|$)/gu, "")
    .replace(/\s+([,.;:，。；：、])/gu, "$1")
    .replace(/([,.;:，。；：、])(?:\s*[,.;:，。；：、])+/gu, "$1")
    .replace(/^[\s,.;:，。；：、]+|[\s,;:，；：、]+$/gu, "")
    .replace(/\s{2,}/gu, " ")
    .trim();
  return { filtered, removed };
}

export function assertRenderIdentity(ctx, { authenticated }) {
  if (!authenticated) throw adapterError("An authenticated user is required for online rendering.", "VIDEO_AUTH_REQUIRED", 401);
  const userId = String(ctx?.user_id || "").trim();
  if (!userId || userId === "local-admin") throw adapterError("A named user identity is required for online rendering.", "VIDEO_USER_IDENTITY_REQUIRED", 401);
  if (!RENDER_MEMBER_TIERS.includes(ctx.member_tier)) throw adapterError("This membership cannot use online rendering.", "VIDEO_MEMBERSHIP_FORBIDDEN", 403, { member_tier: ctx.member_tier || null });
  return userId;
}

export function decodeImageDataUrl(dataUrl) {
  const match = String(dataUrl || "").match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/u);
  if (!match) throw adapterError("reference_image must be a JPEG, PNG, or WebP data URL.", "VIDEO_IMAGE_REQUIRED", 422);
  const bytes = Buffer.from(match[1], "base64");
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw adapterError("Reference image must be between 1 byte and 20 MB.", "VIDEO_IMAGE_SIZE_INVALID", 413);
  return bytes;
}

export function assertStagingDisclosure(disclosure, row) {
  const masks = Array.isArray(disclosure?.images) ? disclosure.images.filter((image) => image?.role === "mask") : [];
  const shas = Array.isArray(disclosure?.image_sha256) ? disclosure.image_sha256 : [];
  if (disclosure?.images_leaving_host !== 2 || masks.length !== 1 || masks[0].sha256 !== row.mask_sha256 || shas[1] !== row.mask_sha256) {
    throw adapterError("擺設範圍遮罩核對失敗，未送出任何圖片，請重設遮罩後再試。", "VIDEO_STAGING_DISCLOSURE_MISMATCH", 502, {
      images_leaving_host: disclosure?.images_leaving_host ?? null, mask_images: masks.length, expected_mask_sha256: row.mask_sha256,
    });
  }
}

export function prepareStagingMaskFile(payload, directory, normalized, { convertCommand, identifyCommand } = {}) {
  const match = String(payload.mask_image || "").match(/^data:image\/(?:png|webp);base64,([A-Za-z0-9+/=]+)$/u);
  if (!match) throw adapterError("mask_image must be a PNG or WebP data URL.", "VIDEO_MASK_REQUIRED", 422);
  const bytes = Buffer.from(match[1], "base64");
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw adapterError("Mask image must be between 1 byte and 20 MB.", "VIDEO_MASK_SIZE_INVALID", 413);
  const sourcePath = join(directory, "mask-source");
  const maskPath = join(directory, "mask.png");
  writeFileSync(sourcePath, bytes, { mode: 0o600 });
  const mask = canonicalizeMask({
    sourcePath, outputPath: maskPath, expectedWidth: normalized.canvas.width, expectedHeight: normalized.canvas.height,
    convertCommand, identifyCommand,
  });
  return { path: maskPath, mask };
}

export function prepareSdxlInpaintSpec(payload, directory, normalized, { convertCommand, identifyCommand } = {}) {
  const match = String(payload.mask_image || "").match(/^data:image\/(?:png|webp|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/u);
  if (!match) throw adapterError("mask_image must be a PNG, JPEG, or WebP data URL.", "VIDEO_MASK_REQUIRED", 422);
  const bytes = Buffer.from(match[1], "base64");
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw adapterError("Mask image must be between 1 byte and 20 MB.", "VIDEO_MASK_SIZE_INVALID", 413);
  const sourcePath = join(directory, "mask-source");
  const maskPath = join(directory, "mask.png");
  writeFileSync(sourcePath, bytes, { mode: 0o600 });
  const mask = canonicalizeInpaintMask({
    sourcePath,
    outputPath: maskPath,
    expectedWidth: normalized.canvas.width,
    expectedHeight: normalized.canvas.height,
    allowResize: payload.allow_mask_resize !== false,
    coverageBounds: SDXL_INPAINT_MASK_COVERAGE_BOUNDS,
    convertCommand,
    identifyCommand,
  });
  const render = sanitizeSdxlRenderParams(payload, {
    isInpaint: true,
    allowRenderOverride: true,
    defaultGrowMaskBy: SDXL_DEFAULT_GROW_MASK_BY,
  });
  return {
    path: maskPath,
    mask,
    render,
    denoise_bounds: SDXL_DENOISE_BOUNDS,
    exec_timeout_seconds: Number(payload.exec_timeout_seconds) || 900,
  };
}

/**
 * Pure prompt, strength, denoise, and createSpec composer for restyle / staging / SDXL Colab routes.
 */
export function composeRestyleCreateSpec({
  payload = {},
  isStaging = false,
  isSdxlInpaint = false,
  isSdxlImg2Img = false,
  isSdxlIpAdapter = false,
  isSdxlDirect = false,
  allowOverrides = false,
  staging = null,
  sdxlInpaint = null,
  extraReferencePaths = [],
}) {
  const rawPromptMode = isSdxlDirect && payload.raw_prompt === true;
  const composed = rawPromptMode
    ? {
        style_id: payload.style_id || "modern",
        room_key: payload.room || "room",
        mode: isSdxlInpaint ? "sdxl_inpaint" : isSdxlIpAdapter ? "sdxl_ipadapter" : "sdxl_img2img",
        prompt: String(payload.free_text ?? payload.prompt ?? "").trim(),
        negative_prompt: String(payload.negative_prompt ?? DEFAULT_NEGATIVE_PROMPT).trim() || DEFAULT_NEGATIVE_PROMPT,
      }
    : buildRenderPrompt({
        style_id: payload.style_id ?? payload.style,
        room: payload.room ?? payload.space,
        free_text: payload.free_text ?? payload.prompt,
        negative_prompt: payload.negative_prompt,
        mode: isStaging ? "furnish" : isSdxlDirect ? (payload.base_mode || "furnish") : payload.mode,
        staging: isStaging,
      });
  const sdxlImg2ImgRender = (isSdxlImg2Img || isSdxlIpAdapter)
    ? sanitizeSdxlRenderParams(payload, { allowRenderOverride: allowOverrides, isIpAdapter: isSdxlIpAdapter })
    : {};
  const strength = staging
    ? { denoise: staging.denoise, render: staging.render }
    : isSdxlInpaint
      ? { denoise: SDXL_DEFAULT_DENOISE, render: sdxlInpaint.render }
      : isSdxlIpAdapter
        ? { denoise: SDXL_IPADAPTER_DEFAULT_DENOISE, render: sdxlImg2ImgRender }
        : isSdxlImg2Img
          ? { denoise: SDXL_DEFAULT_DENOISE, render: sdxlImg2ImgRender }
          : selectRenderStrength(composed.mode);
  const denoiseList = resolveDenoiseList(
    payload,
    strength.denoise,
    staging ? staging.denoise_bounds : isSdxlIpAdapter ? SDXL_IPADAPTER_DENOISE_BOUNDS : isSdxlDirect ? SDXL_DENOISE_BOUNDS : DENOISE_BOUNDS,
  );
  const renderSettings = isSdxlDirect
    ? strength.render
    : (allowOverrides && payload.render && typeof payload.render === "object" ? payload.render : strength.render);
  const renderMode = isStaging ? "staging" : isSdxlInpaint ? "sdxl_inpaint" : isSdxlIpAdapter ? "sdxl_ipadapter" : isSdxlImg2Img ? "sdxl_img2img" : composed.mode;
  const backendId = isStaging ? STAGING_BACKEND : isSdxlInpaint ? SDXL_INPAINT_BACKEND : isSdxlIpAdapter ? SDXL_IPADAPTER_BACKEND : isSdxlImg2Img ? SDXL_IMG2IMG_BACKEND : VIDEOMCP_BACKEND;
  const prompt = isSdxlDirect ? { filtered: composed.prompt, removed: [] } : filterLightingTerms(composed.prompt);
  const negative = isSdxlDirect ? { filtered: composed.negative_prompt, removed: [] } : filterLightingTerms(composed.negative_prompt);
  if (!prompt.filtered) throw adapterError("The style prompt is empty after protected-lighting terms are removed.", "VIDEO_PROMPT_EMPTY", 422);
  const activeMaskPrep = staging || sdxlInpaint;
  const execTimeoutSeconds = staging ? staging.exec_timeout_seconds : isSdxlInpaint ? sdxlInpaint.exec_timeout_seconds : (payload.exec_timeout_seconds || 1800);
  const createSpec = {
    backend: backendId,
    hasMask: Boolean(activeMaskPrep),
    extraReferencePaths,
    denoiseList,
    renderSettings,
    execTimeoutSeconds,
    seed: payload.seed ?? null,
  };
  return {
    composed,
    denoiseList,
    renderSettings,
    renderMode,
    backendId,
    prompt,
    negative,
    activeMaskPrep,
    execTimeoutSeconds,
    createSpec,
  };
}

export function createDailyQuotaStore(db, { limit = resolveDailyRenderLimit(), clock = () => new Date() } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stylematch_video_daily_quota (
      quota_day TEXT PRIMARY KEY,
      reserved_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: QUOTA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
  function dayKey() { return dayFormat.format(clock()); }
  return {
    inspect() {
      const day = dayKey();
      const count = Number(db.prepare("SELECT reserved_count FROM stylematch_video_daily_quota WHERE quota_day=?").get(day)?.reserved_count || 0);
      return { day, used: count, remaining: Math.max(0, limit - count), limit };
    },
    reserve() {
      const day = dayKey();
      const at = clock().toISOString();
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("INSERT INTO stylematch_video_daily_quota (quota_day,reserved_count,updated_at) VALUES (?,0,?) ON CONFLICT(quota_day) DO NOTHING").run(day, at);
        const result = db.prepare("UPDATE stylematch_video_daily_quota SET reserved_count=reserved_count+1,updated_at=? WHERE quota_day=? AND reserved_count<?").run(at, day, limit);
        if (Number(result.changes) !== 1) throw adapterError("The daily online rendering limit has been reached.", "VIDEO_DAILY_LIMIT_REACHED", 429, { day, limit });
        const used = Number(db.prepare("SELECT reserved_count FROM stylematch_video_daily_quota WHERE quota_day=?").get(day).reserved_count);
        db.exec("COMMIT");
        return { day, used, remaining: limit - used, limit };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    release(day) {
      db.prepare("UPDATE stylematch_video_daily_quota SET reserved_count=reserved_count-1,updated_at=? WHERE quota_day=? AND reserved_count>0").run(clock().toISOString(), day);
    },
  };
}

export function createTrialBudgetStore(db, { totalCap = resolveTrialBudgetCap(), conservativeJobMax = CONSERVATIVE_JOB_MAX_UNITS, clock = () => new Date() } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stylematch_trial_budget (
      budget_id TEXT PRIMARY KEY,
      total_cap REAL NOT NULL DEFAULT 200.0,
      spent_units REAL NOT NULL DEFAULT 0.0,
      reserved_units REAL NOT NULL DEFAULT 0.0,
      updated_at TEXT NOT NULL
    );
  `);
  const at = clock().toISOString();
  db.prepare(`
    INSERT INTO stylematch_trial_budget (budget_id, total_cap, spent_units, reserved_units, updated_at)
    VALUES ('global_trial', ?, 0.0, 0.0, ?)
    ON CONFLICT(budget_id) DO UPDATE SET total_cap = excluded.total_cap, updated_at = excluded.updated_at
  `).run(totalCap, at);

  return {
    inspect() {
      const row = db.prepare("SELECT total_cap, spent_units, reserved_units FROM stylematch_trial_budget WHERE budget_id='global_trial'").get();
      const cap = Number(row?.total_cap ?? totalCap);
      const spent = Math.round(Number(row?.spent_units ?? 0) * 1000) / 1000;
      const reserved = Math.round(Number(row?.reserved_units ?? 0) * 1000) / 1000;
      const remaining = Math.max(0, Math.round((cap - spent - reserved) * 1000) / 1000);
      return {
        total_cap: cap,
        spent_units: spent,
        reserved_units: reserved,
        remaining_units: remaining,
        conservative_job_max: conservativeJobMax,
        can_cover_job: remaining >= conservativeJobMax,
      };
    },
    reserve(amount = conservativeJobMax) {
      const timestamp = clock().toISOString();
      db.exec("BEGIN IMMEDIATE");
      try {
        const row = db.prepare("SELECT total_cap, spent_units, reserved_units FROM stylematch_trial_budget WHERE budget_id='global_trial'").get();
        const cap = Number(row?.total_cap ?? totalCap);
        const spent = Number(row?.spent_units ?? 0);
        const reserved = Number(row?.reserved_units ?? 0);
        const remaining = cap - spent - reserved;
        if (remaining < amount) {
          throw adapterError(
            "全站試用預算不足以支付單次彩現上限，新生成已暫停。",
            "TRIAL_BUDGET_EXHAUSTED",
            429,
            { total_cap: cap, spent_units: spent, reserved_units: reserved, remaining_units: remaining, required_units: amount },
          );
        }
        db.prepare("UPDATE stylematch_trial_budget SET reserved_units = reserved_units + ?, updated_at = ? WHERE budget_id='global_trial'")
          .run(amount, timestamp);
        db.exec("COMMIT");
        return { reserved_amount: amount, remaining_units: remaining - amount };
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    release(amount = conservativeJobMax) {
      if (amount <= 0) return;
      const timestamp = clock().toISOString();
      db.prepare("UPDATE stylematch_trial_budget SET reserved_units = MAX(0.0, reserved_units - ?), updated_at = ? WHERE budget_id='global_trial'")
        .run(amount, timestamp);
    },
    settle(reservedAmount, actualSpend) {
      const timestamp = clock().toISOString();
      const spend = Math.max(0, Number(actualSpend) || 0);
      const reserved = Math.max(0, Number(reservedAmount) || 0);
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare(`
          UPDATE stylematch_trial_budget
          SET reserved_units = MAX(0.0, reserved_units - ?),
              spent_units = spent_units + ?,
              updated_at = ?
          WHERE budget_id='global_trial'
        `).run(reserved, spend, timestamp);
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}
