import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_NEGATIVE_PROMPT, DENOISE_BOUNDS, LOW_CHANGE_RMSE_THRESHOLD, buildRenderPrompt, measureChangeRmse, selectRenderStrength,
} from "./render-prompt.mjs";
import {
  SDXL_INPAINT_MASK_COVERAGE_BOUNDS, STAGING_BACKEND, STAGING_ENABLED_ENV, STAGING_LOW_CHANGE_RMSE_THRESHOLD,
  canonicalizeInpaintMask, canonicalizeMask, measureMaskedChangeRmse, resolveStagingRender, suggestFloorMask,
} from "./staging-mask.mjs";
import {
  SDXL_ALLOWED_SAMPLERS,
  SDXL_ALLOWED_SCHEDULERS,
  sanitizeSdxlRenderParams,
} from "./comfy-parity.mjs";
import {
  BLOCKED_VGPU_ACCOUNTS,
  DEFAULT_DAV_SOCKET_PATH,
  DEFAULT_TOOL_TIMEOUT_MS,
  DEFAULT_VGPU_ACCOUNT_PRIORITY,
  DEFAULT_VGPU_CLIENT_BIN,
  MCP_APPS_PATH,
  RUN_TOOL_TIMEOUT_MS,
  VIDEOMCP_PRE_S1_FAILOVER_CODES,
  accountGroupKey,
  classifyStatus,
  createStdioAccountRouter,
  createStdioMcpClient,
  createVgpuGateway,
  createWebDavSocketClient,
  createWebDavStager,
  executeWebDavColabJob,
  extractFailoverErrorCode,
  extractWarmReceiptFields,
  extractWorkspaceToken,
  interpretVideoJobStatus,
  isPreS1FailoverCandidate,
  labelForAccountId,
  parseAccountGroupKey,
  partitionAccountGroups,
  pickRotationInfo,
  resolveMaxAccountsPerJob,
  resolveVgpuClientBin,
  resolveVideoMcpAccountPriority,
  resolveVideoMcpCommand,
} from "./modules/vgpu-gateway/index.mjs";

export {
  SDXL_ALLOWED_SAMPLERS,
  SDXL_ALLOWED_SCHEDULERS,
  sanitizeSdxlRenderParams,
  extractWarmReceiptFields,
  DEFAULT_VGPU_CLIENT_BIN,
  BLOCKED_VGPU_ACCOUNTS,
  VIDEOMCP_PRE_S1_FAILOVER_CODES,
  resolveVgpuClientBin,
  resolveVideoMcpAccountPriority,
  DEFAULT_DAV_SOCKET_PATH,
  MCP_APPS_PATH,
  DEFAULT_TOOL_TIMEOUT_MS,
  RUN_TOOL_TIMEOUT_MS,
  createWebDavSocketClient,
  resolveVideoMcpCommand,
  createStdioMcpClient,
  classifyStatus,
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

export const CANVAS_POLICY = Object.freeze({ multiple: 64, minPixels: 786432, maxPixels: 1310720 });
export const SDXL_CANVAS_POLICY = Object.freeze({ multiple: 64, minPixels: 262144, maxPixels: 2097152 });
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
const TERMINAL_STATUSES = new Set(["completed", "failed", "failed_verification", "low_change"]);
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

const FILTER_PATTERNS = [
  /\bnatural\s+light(?:ing)?\b/giu, /\bday\s*light(?:ing)?\b/giu, /\bsun\s*light\b/giu, /\bsunlit\b/giu,
  /\bsunshine\b/giu, /\bsun[-\s]?drenched\b/giu, /\bsky\s*lights?\b/giu,
  /\bwindows?\b/giu, /\bglazing\b/giu, /窗(?:戶|户|口|景|簾|帘|台|框)?/gu,
  /採光/gu, /日光/gu, /陽光/gu, /自然光/gu, /天窗/gu,
];

function adapterError(message, code, status = 400, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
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

export function normalizedCanvas(width, height, policy = CANVAS_POLICY) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw adapterError("Image dimensions must be positive numbers.", "VIDEO_IMAGE_DIMENSIONS_INVALID", 422);
  }
  const { multiple, minPixels, maxPixels } = policy;
  const sourcePixels = width * height;
  const targetPixels = Math.min(maxPixels, Math.max(minPixels, sourcePixels));
  const sourceAspect = width / height;
  let best = null;
  for (let candidateWidth = multiple; candidateWidth * multiple <= maxPixels; candidateWidth += multiple) {
    const exact = candidateWidth / sourceAspect / multiple;
    for (const units of new Set([Math.floor(exact), Math.ceil(exact)])) {
      const candidateHeight = Math.max(1, units) * multiple;
      const pixels = candidateWidth * candidateHeight;
      if (pixels < minPixels || pixels > maxPixels) continue;
      const aspectError = Math.abs(Math.log((candidateWidth / candidateHeight) / sourceAspect));
      const areaError = Math.abs(pixels - targetPixels) / targetPixels;
      const score = aspectError * 10 + areaError;
      if (!best || score < best.score) best = { width: candidateWidth, height: candidateHeight, score };
    }
  }
  if (!best) throw adapterError("No legal videomcp canvas could be calculated.", "VIDEO_CANVAS_UNSUPPORTED", 422);
  return { width: best.width, height: best.height, pixels: best.width * best.height };
}

function resolveTargetCanvas(targetCanvas, policy) {
  const w = Number(targetCanvas?.width);
  const h = Number(targetCanvas?.height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
    throw adapterError("Target canvas dimensions must be positive integers.", "VIDEO_CANVAS_UNSUPPORTED", 422, { targetCanvas });
  }
  const pixels = w * h;
  if (w % policy.multiple !== 0 || h % policy.multiple !== 0 || pixels < policy.minPixels || pixels > policy.maxPixels) {
    throw adapterError("Target canvas violates backend pixel/multiple bounds.", "VIDEO_CANVAS_UNSUPPORTED", 422, { width: w, height: h, pixels, policy });
  }
  return { width: w, height: h, pixels };
}

function inspectImage(path, identifyCommand) {
  const result = spawnSync(identifyCommand, ["-format", "%w %h %[orientation]\n", path], { encoding: "utf8", timeout: 30000 });
  if (result.error || result.status !== 0) {
    throw adapterError("Image metadata could not be read.", "VIDEO_IMAGE_INSPECTION_FAILED", 422, { stderr: String(result.stderr || result.error?.message || "").slice(0, 500) });
  }
  const [first] = result.stdout.trim().split(/\n/u);
  const [rawWidth, rawHeight, orientation = "Undefined"] = String(first || "").split(/\s+/u);
  const width = Number(rawWidth);
  const height = Number(rawHeight);
  if (!Number.isInteger(width) || !Number.isInteger(height)) throw adapterError("Image metadata is invalid.", "VIDEO_IMAGE_INSPECTION_FAILED", 422);
  return { width, height, orientation };
}

export function normalizeReferenceImage({ sourcePath, outputPath, canvasPolicy = CANVAS_POLICY, targetCanvas = null, convertCommand = "convert", identifyCommand = "identify" }) {
  const source = inspectImage(sourcePath, identifyCommand);
  const swapped = ["LeftTop", "RightTop", "RightBottom", "LeftBottom"].includes(source.orientation);
  const canvas = targetCanvas
    ? resolveTargetCanvas(targetCanvas, canvasPolicy)
    : (swapped ? normalizedCanvas(source.height, source.width, canvasPolicy) : normalizedCanvas(source.width, source.height, canvasPolicy));
  mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });
  const converted = spawnSync(convertCommand, [`${sourcePath}[0]`, "-auto-orient", "-strip", "-background", "black", "-alpha", "remove", "-alpha", "off", "-colorspace", "sRGB", "-resize", `${canvas.width}x${canvas.height}!`, `PNG24:${outputPath}`], { encoding: "utf8", timeout: 120000 });
  if (converted.error || converted.status !== 0) {
    throw adapterError("Image normalization failed.", "VIDEO_IMAGE_NORMALIZATION_FAILED", 422, { stderr: String(converted.stderr || converted.error?.message || "").slice(0, 500) });
  }
  const output = inspectImage(outputPath, identifyCommand);
  if (output.width !== canvas.width || output.height !== canvas.height) throw adapterError("Normalized image dimensions do not match the requested canvas.", "VIDEO_IMAGE_NORMALIZATION_MISMATCH", 500);
  if (!["Undefined", "TopLeft"].includes(output.orientation)) throw adapterError("Normalized image still carries an EXIF orientation.", "VIDEO_IMAGE_ORIENTATION_REMAINS", 500, { orientation: output.orientation });
  return { source, output, canvas, sha256: createHash("sha256").update(readFileSync(outputPath)).digest("hex") };
}

export function normalizeStyleReferenceImage({ sourcePath, outputPath, convertCommand = "convert", identifyCommand = "identify" }) {
  const source = inspectImage(sourcePath, identifyCommand);
  mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });
  const converted = spawnSync(convertCommand, [`${sourcePath}[0]`, "-auto-orient", "-strip", "-background", "white", "-alpha", "remove", "-alpha", "off", "-colorspace", "sRGB", `PNG24:${outputPath}`], { encoding: "utf8", timeout: 120000 });
  if (converted.error || converted.status !== 0) {
    throw adapterError("Style reference image normalization failed.", "VIDEO_IMAGE_NORMALIZATION_FAILED", 422, { stderr: String(converted.stderr || converted.error?.message || "").slice(0, 500) });
  }
  const output = inspectImage(outputPath, identifyCommand);
  if (!["Undefined", "TopLeft"].includes(output.orientation)) throw adapterError("Normalized style reference still carries an EXIF orientation.", "VIDEO_IMAGE_ORIENTATION_REMAINS", 500, { orientation: output.orientation });
  return { source, output, sha256: createHash("sha256").update(readFileSync(outputPath)).digest("hex") };
}

export function assertRenderIdentity(ctx, { authenticated }) {
  if (!authenticated) throw adapterError("An authenticated user is required for online rendering.", "VIDEO_AUTH_REQUIRED", 401);
  const userId = String(ctx?.user_id || "").trim();
  if (!userId || userId === "local-admin") throw adapterError("A named user identity is required for online rendering.", "VIDEO_USER_IDENTITY_REQUIRED", 401);
  if (!RENDER_MEMBER_TIERS.includes(ctx.member_tier)) throw adapterError("This membership cannot use online rendering.", "VIDEO_MEMBERSHIP_FORBIDDEN", 403, { member_tier: ctx.member_tier || null });
  return userId;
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

function sha256Hex(bytes) { return createHash("sha256").update(bytes).digest("hex"); }

export function createVideoMcpAdapter(db, options = {}) {
  const dataDir = resolve(options.dataDir || ".");
  const exportDir = resolve(options.exportDir || join(homedir(), "Pictures", "videomcp"));
  const configuredAccounts = Array.isArray(options.accountPriority) && options.accountPriority.length
    ? options.accountPriority.map((a) => String(a).trim()).filter((a) => a && !BLOCKED_VGPU_ACCOUNTS.has(a.toLowerCase()))
    : resolveVideoMcpAccountPriority();
  if (!configuredAccounts.length) {
    throw adapterError("No permitted vgpumcp account is configured (miatlab.api is blocked).", "VGPU_ACCOUNT_BLOCKED", 500);
  }
  const maxAccountsPerJob = Number.isInteger(options.maxAccountsPerJob) && options.maxAccountsPerJob >= 1
    ? Math.min(16, options.maxAccountsPerJob)
    : resolveMaxAccountsPerJob();
  const accountList = partitionAccountGroups(configuredAccounts, maxAccountsPerJob).map(accountGroupKey);
  const logFn = options.log || ((line) => console.warn(line));

  const router = createStdioAccountRouter({
    configuredAccounts,
    accountList,
    command: options.command || null,
    timeouts: options.timeouts,
    callTool: options.callTool || null,
    mcpAppsPath: MCP_APPS_PATH,
    log: logFn,
  });
  const { effectiveGroupKey, callToolForAccount } = router;
  const callTool = (name, body) => callToolForAccount(accountList[0], name, body);

  const davSocketPath = options.davSocketPath !== undefined ? options.davSocketPath : DEFAULT_DAV_SOCKET_PATH;
  const webdavClient = options.webdavClient || (davSocketPath ? createWebDavSocketClient({ davSocketPath }) : null);
  const stager = createWebDavStager({ webdavClient, callTool: callToolForAccount });

  const gateway = createVgpuGateway({
    accountPriority: configuredAccounts,
    davSocketPath,
    webdavClient,
    callTool: (name, args, meta) => callToolForAccount(meta?.account || accountList[0], name, args),
  });

  const runEnabled = options.runEnabled ?? process.env[RUN_ENABLED_ENV] === "true";
  const quota = createDailyQuotaStore(db, options.quota);
  const trialBudget = options.trialBudgetStore || createTrialBudgetStore(db, options.trialBudget);
  const conservativeJobMax = Number(options.conservativeJobMaxUnits) || CONSERVATIVE_JOB_MAX_UNITS;
  const anonymousTrialEnabled = options.anonymousTrial !== false;
  const lowChangeThreshold = Number.isFinite(options.lowChangeThreshold) ? options.lowChangeThreshold : LOW_CHANGE_RMSE_THRESHOLD;
  const stagingEnabled = options.stagingEnabled ?? process.env[STAGING_ENABLED_ENV] === "true";
  const stagingLowChangeThreshold = Number.isFinite(options.stagingLowChangeThreshold) ? options.stagingLowChangeThreshold : STAGING_LOW_CHANGE_RMSE_THRESHOLD;

  db.exec(`
    CREATE TABLE IF NOT EXISTS stylematch_video_render_jobs (
      render_id TEXT PRIMARY KEY,
      videomcp_job_id TEXT UNIQUE,
      user_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      project_id TEXT,
      status TEXT NOT NULL,
      normalized_image_path TEXT NOT NULL,
      prompt TEXT NOT NULL,
      negative_prompt TEXT NOT NULL,
      removed_terms TEXT NOT NULL DEFAULT '[]',
      quota_day TEXT,
      backend_result TEXT,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stylematch_video_audit_log (
      audit_id TEXT PRIMARY KEY,
      render_id TEXT,
      action TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  const renderColumns = new Set(db.prepare("PRAGMA table_info(stylematch_video_render_jobs)").all().map((column) => column.name));
  for (const [name, definition] of [
    ["request_id", "TEXT"], ["account_id", "TEXT"], ["receipt_code", "TEXT"], ["output_path", "TEXT"],
    ["output_sha256", "TEXT"], ["settled_at", "TEXT"], ["capability_token", "TEXT"], ["reserved_units", "REAL DEFAULT 0"],
    ["actual_cost_units", "REAL DEFAULT 0"], ["webdav_input_path", "TEXT"], ["render_mode", "TEXT"],
    ["mask_path", "TEXT"], ["mask_sha256", "TEXT"], ["client_account", "TEXT"], ["create_spec", "TEXT"],
  ]) {
    if (!renderColumns.has(name)) db.exec(`ALTER TABLE stylematch_video_render_jobs ADD COLUMN ${name} ${definition}`);
  }

  function jobInputDavPaths(row) {
    const paths = [];
    if (row?.webdav_input_path) paths.push(row.webdav_input_path);
    const rowPrefix = row?.webdav_input_path?.match(/^(\/dav\/[^/]+\/)/)?.[1] || "";
    const pfx = rowPrefix || webdavClient?.getDavPrefix() || "";
    try {
      const spec = row?.create_spec ? JSON.parse(row.create_spec) : null;
      const extraCount = Array.isArray(spec?.extraReferencePaths) ? spec.extraReferencePaths.length : 0;
      for (let i = 0; i < extraCount; i += 1) {
        const rel = `inputs/${row.render_id}_ref_${i + 1}.png`;
        paths.push(pfx ? `${pfx}${rel}` : rel);
      }
      if (spec?.hasMask) {
        const maskRel = `inputs/${row.render_id}_mask.png`;
        paths.push(pfx ? `${pfx}${maskRel}` : maskRel);
      }
    } catch {
      // Ignore malformed create_spec.
    }
    return paths;
  }

  async function submitCreateForAccount(acct, { renderId, staging, backend = null, hasMask = false, normalizedPath, extraReferencePaths = [], maskPath, promptFiltered, negativeFiltered, denoiseList, renderSettings, execTimeoutSeconds, seed, maskExpectedSha }) {
    const targetBackend = backend || (staging ? STAGING_BACKEND : VIDEOMCP_BACKEND);
    const sendMask = Boolean(hasMask || staging);
    let referenceImages = [normalizedPath, ...(Array.isArray(extraReferencePaths) ? extraReferencePaths : [])];
    let maskImage = sendMask ? maskPath : null;
    let davInputPath = null;
    let uploadedDavPaths = [];
    if (webdavClient) {
      const filesToStage = [{ relPath: `inputs/${renderId}.png`, filePath: normalizedPath }];
      for (let i = 0; i < (extraReferencePaths || []).length; i += 1) {
        filesToStage.push({ relPath: `inputs/${renderId}_ref_${i + 1}.png`, filePath: extraReferencePaths[i] });
      }
      if (sendMask && maskPath) {
        filesToStage.push({ relPath: `inputs/${renderId}_mask.png`, filePath: maskPath });
        maskImage = `inputs/${renderId}_mask.png`;
      }
      const staged = await stager.stageFiles(acct, filesToStage);
      uploadedDavPaths = staged.uploadedPaths;
      davInputPath = staged.uploadedPaths[0] || null;
      referenceImages = filesToStage
        .filter((f) => !sendMask || !maskPath || f.relPath !== `inputs/${renderId}_mask.png`)
        .map((f) => f.relPath);
    }

    let result;
    let jobId;
    try {
      result = await callToolForAccount(acct, "video_job_create", {
        backend: targetBackend,
        gpu_shape: "L4",
        reference_images: referenceImages,
        ...(sendMask && maskImage ? { mask_image: maskImage } : {}),
        clips: denoiseList.map((denoise) => ({ prompt: promptFiltered, negative_prompt: negativeFiltered, denoise, ...(seed == null ? {} : { seed }) })),
        render: renderSettings,
        exec_timeout_seconds: execTimeoutSeconds,
        high_memory: false,
      });
      if (sendMask && result?.status !== "ok" && STAGING_REFUSAL_MESSAGES[result?.code]) {
        throw adapterError(STAGING_REFUSAL_MESSAGES[result.code], result.code, 422, { outcome_class: result.status, vmcp_message: result.message ?? null });
      }
      const data = requireOk(result, "job creation");
      jobId = data.job_id;
      if (sendMask && maskExpectedSha && (staging || data.mask?.sha256) && data.mask?.sha256 !== maskExpectedSha) {
        throw adapterError("擺設範圍遮罩核對失敗，請重設遮罩後再試。", "VIDEO_MASK_DIGEST_MISMATCH", 502, { videomcp_job_id: jobId, expected: maskExpectedSha, served: data.mask ?? null });
      }
    } catch (err) {
      await stager.cleanupPaths(uploadedDavPaths);
      throw err;
    }
    return { result, jobId, davInputPath };
  }

  const now = () => new Date().toISOString();
  function audit(renderId, action, ctx, detail) {
    db.prepare("INSERT INTO stylematch_video_audit_log VALUES (?,?,?,?,?,?,?)").run(`va_${randomUUID()}`, renderId, action, ctx.user_id || "anonymous", JSON.stringify(detail), ctx.trace_id || `tr_${Date.now()}`, now());
  }
  function requireOk(result, action) {
    if (result?.status !== "ok" || !result.data) throw adapterError(`videomcp ${action} was refused.`, result?.code || "VIDEOMCP_REFUSED", 502, { result });
    return result.data;
  }
  function decodeDataUrl(dataUrl) {
    const match = String(dataUrl || "").match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/u);
    if (!match) throw adapterError("reference_image must be a JPEG, PNG, or WebP data URL.", "VIDEO_IMAGE_REQUIRED", 422);
    const bytes = Buffer.from(match[1], "base64");
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw adapterError("Reference image must be between 1 byte and 20 MB.", "VIDEO_IMAGE_SIZE_INVALID", 413);
    return bytes;
  }
  function assertStagingDisclosure(disclosure, row) {
    const masks = Array.isArray(disclosure?.images) ? disclosure.images.filter((image) => image?.role === "mask") : [];
    const shas = Array.isArray(disclosure?.image_sha256) ? disclosure.image_sha256 : [];
    if (disclosure?.images_leaving_host !== 2 || masks.length !== 1 || masks[0].sha256 !== row.mask_sha256 || shas[1] !== row.mask_sha256) {
      throw adapterError("擺設範圍遮罩核對失敗，未送出任何圖片，請重設遮罩後再試。", "VIDEO_STAGING_DISCLOSURE_MISMATCH", 502, {
        images_leaving_host: disclosure?.images_leaving_host ?? null, mask_images: masks.length, expected_mask_sha256: row.mask_sha256,
      });
    }
  }
  function assertStagingEnabled() {
    if (!stagingEnabled) throw adapterError(`Mask-based staging is not enabled; ${STAGING_ENABLED_ENV} stays off until the staging backend is validated.`, "VIDEO_STAGING_DISABLED", 503);
  }
  async function stagingDescriptor() {
    const result = await callTool("video_backends", {});
    const list = Array.isArray(result?.data) ? result.data : [];
    const descriptor = list.find((item) => item?.backend_id === STAGING_BACKEND);
    if (result?.status !== "ok" || !descriptor) throw adapterError("The staging backend is not registered.", "VIDEO_STAGING_NOT_READY", 503, { backend: STAGING_BACKEND });
    if (descriptor.readiness !== "ready") throw adapterError("The staging backend is not ready.", "VIDEO_STAGING_NOT_READY", 503, { backend: STAGING_BACKEND, readiness: descriptor.readiness, reasons: descriptor.readiness_reasons || [] });
    return descriptor;
  }
  async function prepareStaging(payload, directory, normalized) {
    const match = String(payload.mask_image || "").match(/^data:image\/(?:png|webp);base64,([A-Za-z0-9+/=]+)$/u);
    if (!match) throw adapterError("mask_image must be a PNG or WebP data URL.", "VIDEO_MASK_REQUIRED", 422);
    const bytes = Buffer.from(match[1], "base64");
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw adapterError("Mask image must be between 1 byte and 20 MB.", "VIDEO_MASK_SIZE_INVALID", 413);
    const sourcePath = join(directory, "mask-source");
    const maskPath = join(directory, "mask.png");
    writeFileSync(sourcePath, bytes, { mode: 0o600 });
    const mask = canonicalizeMask({
      sourcePath, outputPath: maskPath, expectedWidth: normalized.canvas.width, expectedHeight: normalized.canvas.height,
      convertCommand: options.convertCommand, identifyCommand: options.identifyCommand,
    });
    const descriptor = await stagingDescriptor();
    return { path: maskPath, mask, ...resolveStagingRender(descriptor) };
  }
  function prepareSdxlInpaint(payload, directory, normalized) {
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
      convertCommand: options.convertCommand,
      identifyCommand: options.identifyCommand,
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

  return {
    quota,
    trialBudget,
    capabilities() {
      const quotaSnapshot = quota.inspect();
      return {
        backend: VIDEOMCP_BACKEND,
        sdxl_inpaint_backend: SDXL_INPAINT_BACKEND,
        sdxl_img2img_backend: SDXL_IMG2IMG_BACKEND,
        sdxl_ipadapter_backend: SDXL_IPADAPTER_BACKEND,
        daily_limit: quotaSnapshot.limit,
        quota_time_zone: QUOTA_TIME_ZONE,
        quota: quotaSnapshot,
        trial_budget: trialBudget.inspect(),
        anonymous_trial_enabled: anonymousTrialEnabled,
        authentication_required: !anonymousTrialEnabled,
        member_tiers: RENDER_MEMBER_TIERS,
        run_enabled: runEnabled,
        run_enable_env: RUN_ENABLED_ENV,
        run_requires_explicit_endpoint: true,
        canvas: CANVAS_POLICY,
        sdxl_canvas: SDXL_CANVAS_POLICY,
        webdav_socket_enabled: Boolean(davSocketPath),
        dav_socket_path: davSocketPath,
        staging_enabled: stagingEnabled,
        staging_backend: STAGING_BACKEND,
        staging_enable_env: STAGING_ENABLED_ENV,
      };
    },
    suggestMask(payload = {}) {
      assertStagingEnabled();
      const directory = join(dataDir, "videomcp-mask-suggest", randomUUID());
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      try {
        const sourcePath = join(directory, "source-image");
        const normalizedPath = join(directory, "normalized.png");
        writeFileSync(sourcePath, decodeDataUrl(payload.reference_image), { mode: 0o600 });
        const normalized = normalizeReferenceImage({ sourcePath, outputPath: normalizedPath, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand });
        const suggestion = suggestFloorMask({ referencePath: normalizedPath, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand });
        const { mask_png: maskPng, ...meta } = suggestion;
        return {
          ...meta,
          reference_sha256: normalized.sha256,
          normalized_image: `data:image/png;base64,${readFileSync(normalizedPath).toString("base64")}`,
          mask_image: `data:image/png;base64,${maskPng.toString("base64")}`,
        };
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
    async create(payload, ctx = {}, auth = {}) {
      const isAnonymous = !auth?.authenticated || !ctx?.user_id || ctx.user_id === "anonymous" || ctx.user_id === "local-admin";
      if (!isAnonymous) {
        assertRenderIdentity(ctx, auth);
      } else if (!anonymousTrialEnabled) {
        throw adapterError("An authenticated user is required for online rendering.", "VIDEO_AUTH_REQUIRED", 401);
      }
      const effectiveUserId = isAnonymous ? "anonymous" : String(ctx.user_id);
      const effectiveTenantId = isAnonymous ? "public_trial" : (String(ctx.tenant_id) || "public_trial");
      const isStaging = payload.mode === "staging";
      const isSdxlInpaint = payload.mode === "sdxl_inpaint";
      const isSdxlImg2Img = payload.mode === "sdxl_img2img";
      const isSdxlIpAdapter = payload.mode === "sdxl_ipadapter";
      const isSdxlDirect = isSdxlInpaint || isSdxlImg2Img || isSdxlIpAdapter;
      if (isStaging) assertStagingEnabled();

      const extraRefsInput = Array.isArray(payload.extra_reference_images) ? payload.extra_reference_images.filter(Boolean) : [];
      if (isSdxlIpAdapter && (extraRefsInput.length < 1 || extraRefsInput.length > 3)) {
        throw adapterError("sdxl-ipadapter-colab requires 2 to 4 reference images (1 base + 1 to 3 style refs).", "VIDEO_IMAGE_COUNT_INVALID", 422, { count: 1 + extraRefsInput.length });
      }

      const bypassBudget = auth?.bypassTrialBudget === true;
      if (!bypassBudget) {
        const budgetState = trialBudget.inspect();
        if (!budgetState.can_cover_job) {
          throw adapterError(
            "全站試用預算剩餘額度不足以支付單次彩現上限，新生成已暫停。",
            "TRIAL_BUDGET_EXHAUSTED",
            429,
            budgetState,
          );
        }
      }

      const renderId = `render_${randomUUID()}`;
      const directory = join(dataDir, "videomcp-renders", renderId);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const sourcePath = join(directory, "source-image");
      const normalizedPath = join(directory, "normalized.png");
      writeFileSync(sourcePath, decodeDataUrl(payload.reference_image), { mode: 0o600 });
      const targetCanvas = isSdxlDirect && payload.target_width && payload.target_height
        ? { width: Number(payload.target_width), height: Number(payload.target_height) }
        : null;
      const normalized = normalizeReferenceImage({
        sourcePath,
        outputPath: normalizedPath,
        canvasPolicy: isSdxlDirect ? SDXL_CANVAS_POLICY : CANVAS_POLICY,
        targetCanvas,
        convertCommand: options.convertCommand,
        identifyCommand: options.identifyCommand,
      });
      const extraReferencePaths = [];
      if (isSdxlIpAdapter) {
        for (let idx = 0; idx < extraRefsInput.length; idx += 1) {
          const extraSrc = join(directory, `style-ref-source-${idx + 1}`);
          const extraOut = join(directory, `style-ref-${idx + 1}.png`);
          writeFileSync(extraSrc, decodeDataUrl(extraRefsInput[idx]), { mode: 0o600 });
          normalizeStyleReferenceImage({
            sourcePath: extraSrc,
            outputPath: extraOut,
            convertCommand: options.convertCommand,
            identifyCommand: options.identifyCommand,
          });
          extraReferencePaths.push(extraOut);
        }
      }
      const isAdmin = ctx.member_tier === "headquarter";
      const allowOverrides = isAdmin || auth?.allowServerRenderOverrides === true;
      if ((payload.denoise != null || payload.denoise_sweep != null || payload.render != null) && !allowOverrides) {
        throw adapterError("Only administrators may override denoise.", "VIDEO_DENOISE_FORBIDDEN", 403, { member_tier: ctx.member_tier || null });
      }
      const staging = isStaging ? await prepareStaging(payload, directory, normalized) : null;
      const sdxlInpaint = isSdxlInpaint ? prepareSdxlInpaint(payload, directory, normalized) : null;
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
      audit(renderId, "video.image.normalized", ctx, normalized);
      audit(renderId, "video.prompt.filtered", ctx, { removed: [...prompt.removed, ...negative.removed] });
      audit(renderId, "video.prompt.composed", ctx, { backend: backendId, style_id: composed.style_id, room_key: composed.room_key, mode: renderMode, reference_count: 1 + extraReferencePaths.length, denoise: denoiseList, render: renderSettings, ...(activeMaskPrep ? { mask_sha256: activeMaskPrep.mask.sha256, mask_coverage: activeMaskPrep.mask.coverage } : {}) });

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
      let result;
      let jobId;
      let davInputPath = null;
      let activeAccount = accountList[0];
      for (let accountIdx = 0; accountIdx < accountList.length; accountIdx += 1) {
        const acct = accountList[accountIdx];
        activeAccount = acct;
        try {
          const submitted = await submitCreateForAccount(acct, {
            renderId,
            staging,
            backend: backendId,
            hasMask: Boolean(activeMaskPrep),
            normalizedPath,
            extraReferencePaths,
            maskPath: activeMaskPrep?.path ?? null,
            promptFiltered: prompt.filtered,
            negativeFiltered: negative.filtered,
            denoiseList,
            renderSettings,
            execTimeoutSeconds,
            seed: payload.seed,
            maskExpectedSha: activeMaskPrep?.mask?.sha256 ?? null,
          });
          result = submitted.result;
          jobId = submitted.jobId;
          davInputPath = submitted.davInputPath;
          break;
        } catch (error) {
          if (error?.code === "VIDEO_MASK_DIGEST_MISMATCH") {
            audit(renderId, "video.job.mask_digest_mismatch", ctx, error.details || {});
            throw error;
          }
          if (activeMaskPrep && STAGING_REFUSAL_MESSAGES[error?.code]) {
            audit(renderId, "video.job.create_refused", ctx, { code: error.code, message: error.details?.vmcp_message ?? error.message });
            throw error;
          }
          const rawOutcome = error?.details?.result;
          const canFailover = accountIdx + 1 < accountList.length && (isPreS1FailoverCandidate(error) || isPreS1FailoverCandidate(rawOutcome));
          if (canFailover) {
            const failCode = extractFailoverErrorCode(rawOutcome) || extractFailoverErrorCode(error);
            audit(renderId, "video.account.failover", ctx, {
              stage: "create",
              from: acct,
              to: accountList[accountIdx + 1],
              code: failCode,
            });
            continue;
          }
          if (error?.code === "VIDEOMCP_REFUSED") {
            throw error;
          }
          audit(renderId, "video.job.create_failed", ctx, { error: error.message, code: error.code, details: error.details });
          throw adapterError(
            `videomcp job creation failed: ${error.message}`,
            error.code || "VIDEOMCP_CREATE_FAILED",
            error.status || error.statusCode || 502,
            { ...(error.details || {}), outcome_class: error.details?.outcome_class || "indeterminate", cause: error.message },
          );
        }
      }
      activeAccount = effectiveGroupKey(activeAccount);
      const at = now();
      const capabilityToken = generateCapabilityToken();

      db.prepare(`INSERT INTO stylematch_video_render_jobs
        (render_id,videomcp_job_id,user_id,tenant_id,project_id,status,normalized_image_path,prompt,negative_prompt,removed_terms,quota_day,backend_result,trace_id,capability_token,reserved_units,webdav_input_path,render_mode,mask_path,mask_sha256,client_account,create_spec,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(renderId, jobId, effectiveUserId, effectiveTenantId, payload.project_id || null, "awaiting_authorization", normalizedPath, prompt.filtered, negative.filtered, JSON.stringify([...prompt.removed, ...negative.removed]), null, JSON.stringify(result), ctx.trace_id || `tr_${Date.now()}`, capabilityToken, 0.0, davInputPath, renderMode, activeMaskPrep?.path ?? null, activeMaskPrep?.mask.sha256 ?? null, activeAccount, JSON.stringify(createSpec), at, at);
      audit(renderId, "video.job.created", ctx, { backend: backendId, videomcp_job_id: jobId, capability_token: capabilityToken, client_account: activeAccount });
      return {
        render_id: renderId,
        backend: backendId,
        capability_token: capabilityToken,
        videomcp_job_id: jobId,
        status: "awaiting_authorization",
        normalization: normalized,
        removed_terms: [...prompt.removed, ...negative.removed],
        mode: renderMode,
        denoise: denoiseList,
        ...(activeMaskPrep ? { mask: activeMaskPrep.mask } : {}),
      };
    },
    async authorizeAndRun(renderId, ctx = {}, auth = {}, optionsCall = {}) {
      if (!runEnabled) throw adapterError(`Billable online rendering is disabled; set ${RUN_ENABLED_ENV}=true to enable it.`, "VIDEO_RUN_DISABLED", 503);
      const capabilityToken = optionsCall.capabilityToken || ctx?.capabilityToken;
      const row = ownedRow(renderId, ctx, capabilityToken);
      if (row.status !== "awaiting_authorization") throw adapterError("Video render is not awaiting authorization.", "VIDEO_RENDER_STATE_INVALID", 409, { status: row.status });

      let quotaReservation = null;
      if (!optionsCall.bypassDailyQuota) {
        try { quotaReservation = quota.reserve(); } catch (error) {
          audit(renderId, "video.quota.refused", ctx, { code: error.code, ...error.details });
          throw error;
        }
      }
      let budgetReservation;
      if (optionsCall.bypassTrialBudget === true) {
        budgetReservation = { reserved_amount: 0, remaining_units: trialBudget.inspect().remaining_units };
      } else {
        try {
          budgetReservation = trialBudget.reserve(conservativeJobMax);
        } catch (error) {
          if (quotaReservation) quota.release(quotaReservation.day);
          audit(renderId, "video.budget.refused", ctx, { code: error.code, ...error.details });
          throw error;
        }
      }
      audit(renderId, "video.budget.reserved", ctx, { budget: budgetReservation, quota: quotaReservation });
      db.prepare("UPDATE stylematch_video_render_jobs SET reserved_units=? WHERE render_id=?").run(budgetReservation.reserved_amount, renderId);

      const initialAccount = row.client_account || accountList[0];
      const startIndex = Math.max(0, accountList.findIndex((key) => key === initialAccount || effectiveGroupKey(key) === initialAccount));
      let activeJobId = row.videomcp_job_id;
      let activeAccount = initialAccount;
      let parsedSpec = null;
      try {
        parsedSpec = row.create_spec ? JSON.parse(row.create_spec) : null;
      } catch {
        parsedSpec = null;
      }

      let requestData;
      let runResult;
      let activeWsToken = extractWorkspaceToken(null, row.webdav_input_path);
      let wsInFlightTracked = false;
      const trackActiveWorkspace = (davPath) => {
        const nextToken = extractWorkspaceToken(null, davPath);
        if (wsInFlightTracked && activeWsToken !== nextToken) {
          stager.trackWorkspaceInFlight(activeWsToken, -1);
          wsInFlightTracked = false;
        }
        activeWsToken = nextToken;
        if (!wsInFlightTracked && activeWsToken) {
          stager.trackWorkspaceInFlight(activeWsToken, 1);
          wsInFlightTracked = true;
        }
      };
      if (webdavClient && activeWsToken) {
        stager.trackWorkspaceInFlight(activeWsToken, 1);
        wsInFlightTracked = true;
      }
      for (let accountIdx = startIndex; accountIdx < accountList.length; accountIdx += 1) {
        const acct = accountList[accountIdx];
        activeAccount = acct;
        requestData = undefined;
        runResult = undefined;
        let runAttempted = false;
        try {
          if (accountIdx > startIndex) {
            const isStaging = row.render_mode === "staging";
            const isSdxlInpaint = row.render_mode === "sdxl_inpaint";
            const isSdxlImg2Img = row.render_mode === "sdxl_img2img";
            const isSdxlIpAdapter = row.render_mode === "sdxl_ipadapter";
            const fallbackBackend = isStaging ? STAGING_BACKEND : isSdxlInpaint ? SDXL_INPAINT_BACKEND : isSdxlIpAdapter ? SDXL_IPADAPTER_BACKEND : isSdxlImg2Img ? SDXL_IMG2IMG_BACKEND : VIDEOMCP_BACKEND;
            const spec = parsedSpec || {
              backend: fallbackBackend,
              hasMask: isStaging || isSdxlInpaint,
              extraReferencePaths: [],
              denoiseList: [isSdxlIpAdapter ? SDXL_IPADAPTER_DEFAULT_DENOISE : (isSdxlInpaint || isSdxlImg2Img) ? SDXL_DEFAULT_DENOISE : selectRenderStrength(row.render_mode || "restyle").denoise],
              renderSettings: isSdxlInpaint ? { grow_mask_by: SDXL_DEFAULT_GROW_MASK_BY } : (isSdxlImg2Img || isSdxlIpAdapter) ? {} : selectRenderStrength(row.render_mode || "restyle").render,
              execTimeoutSeconds: isStaging ? 600 : isSdxlInpaint ? 900 : 1800,
              seed: null,
            };
            const recreated = await submitCreateForAccount(acct, {
              renderId,
              staging: isStaging,
              backend: spec.backend || fallbackBackend,
              hasMask: Boolean(spec.hasMask || isStaging || isSdxlInpaint),
              normalizedPath: row.normalized_image_path,
              extraReferencePaths: spec.extraReferencePaths || [],
              maskPath: row.mask_path || null,
              promptFiltered: row.prompt,
              negativeFiltered: row.negative_prompt,
              denoiseList: spec.denoiseList,
              renderSettings: spec.renderSettings,
              execTimeoutSeconds: spec.execTimeoutSeconds,
              seed: spec.seed,
              maskExpectedSha: row.mask_sha256 || null,
            });
            activeJobId = recreated.jobId;
            trackActiveWorkspace(recreated.davInputPath);
            db.prepare("UPDATE stylematch_video_render_jobs SET videomcp_job_id=?,client_account=?,webdav_input_path=?,updated_at=? WHERE render_id=?")
              .run(activeJobId, effectiveGroupKey(acct), recreated.davInputPath, now(), renderId);
          }

          requestData = requireOk(await callToolForAccount(acct, "video_consent_request", { job_id: activeJobId }), "consent request");
          if (row.render_mode === "staging") assertStagingDisclosure(requestData.disclosure, row);
          const grantData = requireOk(await callToolForAccount(acct, "video_consent_grant", { request_id: requestData.request_id }), "consent grant");
          runAttempted = true;
          runResult = await callToolForAccount(acct, "video_job_run", { job_id: activeJobId, consent_token: grantData.token });
          if (runResult?.status !== "ok") throw adapterError("videomcp run was refused.", runResult?.code || "VIDEOMCP_RUN_REFUSED", 502, { result: runResult });
          break;
        } catch (error) {
          const refused = !runAttempted || runResult !== undefined || error.details?.outcome_class === "not-run";
          const canFailover = refused && accountIdx + 1 < accountList.length && (isPreS1FailoverCandidate(runResult) || isPreS1FailoverCandidate(error));
          if (canFailover) {
            const failCode = extractFailoverErrorCode(runResult) || extractFailoverErrorCode(error);
            audit(renderId, "video.account.failover", ctx, {
              stage: "authorize_and_run",
              from: acct,
              to: accountList[accountIdx + 1],
              code: failCode,
            });
            continue;
          }
          if (refused) {
            if (wsInFlightTracked) {
              stager.trackWorkspaceInFlight(activeWsToken, -1);
              wsInFlightTracked = false;
            }
            trialBudget.release(budgetReservation.reserved_amount);
            if (quotaReservation) quota.release(quotaReservation.day);
            db.prepare("UPDATE stylematch_video_render_jobs SET reserved_units=0 WHERE render_id=?").run(renderId);
          }
          const requestId = requestData?.request_id ?? null;
          const accountId = requestData?.disclosure?.account_id ?? null;
          const newStatus = refused ? "awaiting_authorization" : "unknown";
          db.prepare("UPDATE stylematch_video_render_jobs SET status=?,quota_day=?,request_id=?,account_id=?,backend_result=?,updated_at=? WHERE render_id=?")
            .run(newStatus, refused ? null : (quotaReservation?.day || null), requestId, accountId, JSON.stringify(error.details || { message: error.message }), now(), renderId);
          audit(renderId, refused ? "video.job.run_refused" : "video.job.run_unknown", ctx, {
            code: error.code,
            request_id: requestId,
            account: accountId,
            client_account: acct,
            budget_released: refused,
            reserved_held: !refused,
            details: error.details || null,
          });
          throw error;
        }
      }
      const accountId = requestData.disclosure?.account_id ?? null;
      db.prepare("UPDATE stylematch_video_render_jobs SET status='running',quota_day=?,request_id=?,account_id=?,client_account=?,backend_result=?,updated_at=? WHERE render_id=?")
        .run(quotaReservation?.day || null, requestData.request_id, accountId, effectiveGroupKey(activeAccount), JSON.stringify(runResult), now(), renderId);
      audit(renderId, "video.job.run_authorized", ctx, { request_id: requestData.request_id, account: accountId, client_account: activeAccount, max_cost_units: requestData.disclosure?.max_cost_units ?? null, budget: budgetReservation, run: runResult });
      return { render_id: renderId, status: "running", budget: budgetReservation, quota: quotaReservation, disclosure: requestData, backend: runResult };
    },
    async status(renderId, ctx = {}, auth = {}, optionsCall = {}) {
      const capabilityToken = optionsCall.capabilityToken || ctx?.capabilityToken;
      const row = ownedRow(renderId, ctx, capabilityToken);
      if (TERMINAL_STATUSES.has(row.status) || row.status === "awaiting_authorization") return serializeRow(row, { polled: false });
      let result;
      try {
        result = await callToolForAccount(row.client_account || accountList[0], "video_job_status", { job_id: row.videomcp_job_id });
      } catch (error) {
        markPolled(renderId, "unknown", { transport_error: error.code, details: error.details || null });
        return serializeRow(ownedRow(renderId, ctx, capabilityToken), { polled: true, transport_error: error.code });
      }
      const decision = classifyStatus(result);
      const interpreted = interpretVideoJobStatus(result);
      const statusWsToken = extractWorkspaceToken(null, row.webdav_input_path);
      if (!decision.final) {
        markPolled(renderId, decision.status, result);
        if (interpreted.isFinal || interpreted.isSettled) {
          if (webdavClient && statusWsToken) stager.trackWorkspaceInFlight(statusWsToken, -1);
          const outDir = stager.jobOutputDavDir(row.webdav_input_path, row.videomcp_job_id);
          await stager.cleanupPaths([...jobInputDavPaths(row), ...(outDir ? [outDir] : [])]);
        }
        return serializeRow(ownedRow(renderId, ctx, capabilityToken), { polled: true, backend: result });
      }
      const receipt = result?.data?.result;
      let outcome = { status: decision.status, code: interpreted.code ?? receipt?.code ?? result?.code ?? null, output: null, verification: null };
      let change = null;
      const retrievedDavPaths = [];
      try {
        if (decision.status === "completed") {
          const retrieved = await retrieveOutput(renderId, receipt, row, result);
          if (Array.isArray(retrieved.retrievedPaths)) retrievedDavPaths.push(...retrieved.retrievedPaths);
          const { retrievedPaths: _ignoredPaths, ...retrievedOutcome } = retrieved;
          outcome = { ...outcome, ...retrievedOutcome };
          if (outcome.status === "completed") {
            change = assessChange(renderId, row, retrieved.copies);
            if (change.low_change) outcome = { ...outcome, status: "low_change", code: "STYLEMATCH_LOW_CHANGE" };
          }
        }
        const receiptData = receipt?.data && typeof receipt.data === "object" ? receipt.data : {};
        const spend = receiptData.spend?.data && typeof receiptData.spend.data === "object" ? receiptData.spend.data : null;
        const accountId = receiptData.account_id ?? row.account_id ?? null;
        const actualSpend = spend?.spent_units ?? 0;
        const reservedUnits = Number(row.reserved_units || 0);
        const at = now();
        const changed = db.prepare(`UPDATE stylematch_video_render_jobs SET status=?,receipt_code=?,account_id=?,output_path=?,output_sha256=?,actual_cost_units=?,backend_result=?,settled_at=?,updated_at=?
          WHERE render_id=? AND status IN ('running','unknown')`)
          .run(outcome.status, outcome.code, accountId, outcome.output?.path ?? null, outcome.output?.sha256 ?? null, actualSpend, JSON.stringify(result), at, at, renderId);
        if (Number(changed.changes) === 1) {
          let quotaReleased = false;
          if (outcome.status === "completed") {
            if (reservedUnits > 0) trialBudget.settle(reservedUnits, actualSpend);
          } else if (["failed", "failed_verification", "low_change"].includes(outcome.status)) {
            if (reservedUnits > 0) {
              if (actualSpend > 0) trialBudget.settle(reservedUnits, actualSpend);
              else trialBudget.release(reservedUnits);
            }
            if (row.quota_day) { quota.release(row.quota_day); quotaReleased = true; }
          }
          const warmAudit = extractWarmReceiptFields(receiptData, receipt, result?.data, result);
          audit(renderId, "video.job.settled", ctx, {
            status: outcome.status, receipt_status: receipt?.status ?? null, receipt_code: outcome.code,
            request_id: row.request_id ?? null, account: accountId,
            actual_cost: actualSpend, actual_cost_method: spend?.method ?? null, spend_code: receiptData.spend?.code ?? null,
            videomcp_job_id: row.videomcp_job_id, output_sha256: outcome.output?.sha256 ?? null, verification: outcome.verification,
            supplied_accounts: parseAccountGroupKey(row.client_account), rotation: pickRotationInfo(result?.data, receiptData, receipt),
            ...(Object.keys(warmAudit).length ? { warm: warmAudit } : {}),
            change, quota_released: quotaReleased,
          });
        }
      } finally {
        if (webdavClient && statusWsToken) stager.trackWorkspaceInFlight(statusWsToken, -1);
        const outDir = stager.jobOutputDavDir(row.webdav_input_path, row.videomcp_job_id);
        await stager.cleanupPaths([...jobInputDavPaths(row), ...(outDir ? [outDir] : retrievedDavPaths)]);
      }
      return serializeRow(ownedRow(renderId, ctx, capabilityToken), { polled: true, backend: result });
    },
    readImage(renderId, ctx = {}, kind, auth = {}, optionsCall = {}) {
      const capabilityToken = optionsCall.capabilityToken || ctx?.capabilityToken;
      const row = ownedRow(renderId, ctx, capabilityToken);
      if (kind === "before") return { bytes: readFileSync(row.normalized_image_path), contentType: "image/png" };
      if (row.status !== "completed" || !row.output_path) throw adapterError("Rendered image is not available.", "VIDEO_OUTPUT_NOT_READY", 409, { status: row.status });
      const bytes = readFileSync(row.output_path);
      if (sha256Hex(bytes) !== row.output_sha256) throw adapterError("Local render copy no longer matches its verified sha256.", "VIDEO_OUTPUT_TAMPERED", 500);
      return { bytes, contentType: "image/png" };
    },
    manualSettleUnknown(renderId, { action = "release", actualSpend = 0, ctx = {} } = {}) {
      const row = db.prepare("SELECT * FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
      if (!row) throw adapterError("Render job not found.", "VIDEO_RENDER_NOT_FOUND", 404);
      if (row.status !== "unknown") throw adapterError("Only unknown jobs can be manually settled.", "VIDEO_RENDER_NOT_UNKNOWN", 409, { status: row.status });
      const reserved = Number(row.reserved_units || 0);
      const at = now();
      if (action === "spend") {
        trialBudget.settle(reserved, actualSpend);
        db.prepare("UPDATE stylematch_video_render_jobs SET status='settled_manual',actual_cost_units=?,updated_at=? WHERE render_id=?")
          .run(actualSpend, at, renderId);
      } else {
        trialBudget.release(reserved);
        db.prepare("UPDATE stylematch_video_render_jobs SET status='released_manual',updated_at=? WHERE render_id=?")
          .run(at, renderId);
      }
      audit(renderId, "video.job.manual_settled", ctx, { action, reserved, actualSpend });
      return { render_id: renderId, status: action === "spend" ? "settled_manual" : "released_manual", reserved_units: 0 };
    },
    async runFloorplanComfyLockJob({
      jobSpec,
      taskId,
      workDir,
      execTimeoutSeconds = 900,
      pollIntervalMs = 1500,
      onJobStarted = null,
    } = {}) {
      if (!runEnabled) {
        throw adapterError(`Billable online rendering is disabled; set ${RUN_ENABLED_ENV}=true to enable it.`, "VIDEO_RUN_DISABLED", 503);
      }
      return executeWebDavColabJob({
        accountList,
        effectiveGroupKey,
        callToolForAccount,
        stager,
        retrieveSingleClip,
        jobSpec,
        taskId,
        workDir,
        execTimeoutSeconds,
        pollIntervalMs,
        onJobStarted,
      });
    },
    warmRenew: (args) => gateway.warmRenew(args),
    warmStop: (args) => gateway.warmStop(args),
    close() {
      gateway.close();
      router.close();
    },
  };

  function ownedRow(renderId, ctx = {}, capabilityToken = null) {
    const row = db.prepare("SELECT * FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
    if (!row) throw adapterError("Video render was not found.", "VIDEO_RENDER_NOT_FOUND", 404);
    if (capabilityToken && compareCapabilityTokens(row.capability_token, capabilityToken)) return row;
    if (ctx?.user_id && row.user_id === ctx.user_id) {
      if (!ctx.tenant_id || row.tenant_id === ctx.tenant_id) return row;
    }
    if (ctx?.user_id && row.user_id !== ctx.user_id) {
      throw adapterError("Only the authenticated creator or capability holder may access this render.", "VIDEO_RENDER_FORBIDDEN", 403);
    }
    throw adapterError("Video render was not found.", "VIDEO_RENDER_NOT_FOUND", 404);
  }
  function markPolled(renderId, status, backend) {
    db.prepare("UPDATE stylematch_video_render_jobs SET status=?,backend_result=?,updated_at=? WHERE render_id=? AND status IN ('running','unknown')").run(status, JSON.stringify(backend), now(), renderId);
  }
  function serializeRow(row, extra) {
    let backendParsed = extra?.backend || null;
    if (!backendParsed && row.backend_result) {
      try { backendParsed = JSON.parse(row.backend_result); } catch { backendParsed = null; }
    }
    const warm = extractWarmReceiptFields(
      backendParsed?.data?.result?.data,
      backendParsed?.data?.result,
      backendParsed?.data,
      backendParsed,
    );
    return {
      render_id: row.render_id, videomcp_job_id: row.videomcp_job_id, status: row.status, final: TERMINAL_STATUSES.has(row.status),
      ...(row.status === "low_change" ? { message: LOW_CHANGE_MESSAGE } : {}),
      receipt_code: row.receipt_code ?? null, request_id: row.request_id ?? null, account: row.account_id ?? null,
      supplied_accounts: parseAccountGroupKey(effectiveGroupKey(row.client_account)),
      account_label: labelForAccountId(row.account_id, parseAccountGroupKey(effectiveGroupKey(row.client_account))),
      output_sha256: row.output_sha256 ?? null, settled_at: row.settled_at ?? null, reserved_units: row.reserved_units ?? 0,
      actual_cost_units: row.actual_cost_units ?? null,
      ...warm,
      ...extra,
    };
  }
  async function retrieveSingleClip({ clip, destination, davInputPath = null, clientAccount = null, jobId = null, wsOutputs = null }) {
    if (typeof clip?.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(clip.sha256)) {
      return { ok: false, reason: "receipt carries no sha256 for the clip", details: { clip: clip?.index ?? null } };
    }
    let bytes;
    let davOutputPath = null;
    if (webdavClient) {
      try {
        const rowPrefix = davInputPath?.match(/^(\/dav\/[^/]+\/)/)?.[1];
        if (rowPrefix) webdavClient.setDavPrefix(rowPrefix);
        else if (!webdavClient.getDavPrefix()) {
          try {
            const ws = await callToolForAccount(clientAccount || accountList[0], "vgpumcp_cache_provision", {});
            if (ws?.data?.dav_path) webdavClient.setDavPrefix(ws.data.dav_path);
          } catch {}
        }
        let targetPath = clip.path;
        if (typeof targetPath !== "string" || targetPath.startsWith("/") || !targetPath.startsWith("outputs/")) {
          const fileName = wsOutputs?.files?.find((f) => f.startsWith(`clip_${clip.index}`)) || `clip_${clip.index || 1}.png`;
          const dir = wsOutputs?.directory || `outputs/${jobId}`;
          targetPath = `${dir}/${fileName}`.replace(/^\//, "");
        }
        const activePrefix = rowPrefix || webdavClient.getDavPrefix() || "";
        davOutputPath = activePrefix ? `${activePrefix}${targetPath}` : targetPath;
        bytes = await webdavClient.getOutput(targetPath);
      } catch (err) {
        return { ok: false, reason: "webdav output retrieval failed", davOutputPath, details: { clip: clip.index ?? null, path: clip.path, error: err.message } };
      }
      writeFileSync(destination, bytes);
    } else {
      const source = typeof clip.path === "string" ? resolve(clip.path) : null;
      const inside = source && isAbsolute(clip.path) && !relative(exportDir, source).startsWith("..") && relative(exportDir, source) !== "";
      if (!inside) {
        return { ok: false, reason: "clip path is missing or outside the videomcp export directory", details: { clip: clip.index ?? null, path: clip.path ?? null } };
      }
      if (!existsSync(source)) {
        return { ok: false, reason: "exported file is missing", details: { clip: clip.index ?? null, path: source } };
      }
      copyFileSync(source, destination);
      bytes = readFileSync(destination);
    }
    const actual = sha256Hex(bytes);
    if (actual !== clip.sha256) {
      return { ok: false, reason: "sha256 mismatch", davOutputPath, details: { clip: clip.index ?? null, expected: clip.sha256, actual } };
    }
    return { ok: true, path: destination, bytes, sha256: actual, davOutputPath };
  }

  async function retrieveOutput(renderId, receipt, row, backendResult = null) {
    const clips = Array.isArray(receipt?.data?.clips) ? receipt.data.clips.filter((clip) => clip?.status === "ok") : [];
    const fail = (reason, details = {}, retrievedPaths = []) => ({
      status: "failed_verification",
      output: null,
      verification: { ok: false, reason, ...details },
      retrievedPaths,
    });
    if (!clips.length) return fail("receipt lists no ok clip path");
    const directory = join(dataDir, "videomcp-renders", renderId);
    const copies = [];
    const retrievedPaths = [];
    const wsOutputs = backendResult?.data?.workspace_outputs;
    for (const clip of clips) {
      const destination = join(directory, `output_clip_${Number(clip.index) || copies.length + 1}.png`);
      const fetched = await retrieveSingleClip({
        clip,
        destination,
        davInputPath: row.webdav_input_path,
        clientAccount: row.client_account,
        jobId: row.videomcp_job_id,
        wsOutputs,
      });
      if (fetched.davOutputPath) retrievedPaths.push(fetched.davOutputPath);
      if (!fetched.ok) return fail(fetched.reason, fetched.details, retrievedPaths);
      copies.push({ path: fetched.path, sha256: fetched.sha256 });
    }
    return { status: "completed", output: copies[0], copies, verification: { ok: true, clips: copies.length }, retrievedPaths };
  }

  function assessChange(renderId, row, copies = []) {
    const directory = join(dataDir, "videomcp-renders", renderId);
    const masked = (row.render_mode === "staging" || row.render_mode === "sdxl_inpaint") && Boolean(row.mask_path);
    const inpaintThreshold = Number.isFinite(options.inpaintLowChangeThreshold) ? options.inpaintLowChangeThreshold : SDXL_INPAINT_LOW_CHANGE_THRESHOLD;
    const sdxlImg2ImgThreshold = Number.isFinite(options.sdxlImg2ImgLowChangeThreshold) ? options.sdxlImg2ImgLowChangeThreshold : SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD;
    const threshold = row.render_mode === "staging"
      ? stagingLowChangeThreshold
      : row.render_mode === "sdxl_inpaint"
        ? inpaintThreshold
        : (row.render_mode === "sdxl_img2img" || row.render_mode === "sdxl_ipadapter")
          ? sdxlImg2ImgThreshold
          : lowChangeThreshold;
    const clips = copies.map((copy, index) => ({
      index: index + 1,
      rmse: masked
        ? measureMaskedChangeRmse({ inputPath: row.normalized_image_path, outputPath: copy.path, maskPath: row.mask_path, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand })
        : measureChangeRmse({
          inputPath: row.normalized_image_path, outputPath: copy.path, probePath: join(directory, `rmse_probe_${index + 1}.png`),
          compareCommand: options.compareCommand, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand,
        }),
    }));
    const measured = clips.map((clip) => clip.rmse).filter((value) => value != null);
    const maxRmse = measured.length ? Math.max(...measured) : null;
    return { scope: masked ? "mask" : "image", threshold, clips, max_rmse: maxRmse, low_change: maxRmse != null && maxRmse < threshold };
  }
}

export async function executeFloorplanComfyLockJob({
  jobSpec,
  taskId,
  workDir,
  env = process.env,
  config = {},
  runCommand = null,
  videoMcp = null,
  callTool = null,
  webdavClient = null,
  execTimeoutSeconds = 900,
  pollIntervalMs = 1500,
  onJobStarted = null,
} = {}) {
  if (videoMcp && typeof videoMcp.runFloorplanComfyLockJob === "function") {
    return videoMcp.runFloorplanComfyLockJob({
      jobSpec,
      taskId,
      workDir,
      execTimeoutSeconds,
      pollIntervalMs,
      onJobStarted,
    });
  }
  const toolFn = typeof runCommand === "function" ? runCommand : callTool;
  const cmdOverride = Array.isArray(runCommand) ? runCommand : (config.command || null);
  const resolvedDavSock = config.davSocketPath !== undefined
    ? config.davSocketPath
    : (env?.STYLEMATCH_VGPUMCP_DAV_SOCKET || env?.VGPU_CLIENT_DAV_SOCKET || DEFAULT_DAV_SOCKET_PATH);
  const ephemeralDb = new DatabaseSync(":memory:");
  const adapter = createVideoMcpAdapter(ephemeralDb, {
    dataDir: config.dataDir || workDir || ".",
    exportDir: config.exportDir,
    davSocketPath: resolvedDavSock,
    webdavClient: webdavClient || undefined,
    callTool: toolFn || undefined,
    command: cmdOverride || undefined,
    accountPriority: config.accountPriority || resolveVideoMcpAccountPriority(env),
    maxAccountsPerJob: config.maxAccountsPerJob,
    runEnabled: config.runEnabled ?? (env?.[RUN_ENABLED_ENV] === "true" || Boolean(toolFn)),
    timeouts: config.timeouts,
  });
  try {
    return await adapter.runFloorplanComfyLockJob({
      jobSpec,
      taskId,
      workDir,
      execTimeoutSeconds,
      pollIntervalMs,
      onJobStarted,
    });
  } finally {
    adapter.close();
    ephemeralDb.close();
  }
}
