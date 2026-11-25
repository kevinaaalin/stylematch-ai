// Admin output preview (「後台預覽區」): read-only listing of every generated customer artefact the server already
// persists (ai_image_tasks + stylematch_video_render_jobs). No new storage, no public URLs: images stream only through
// admin-gated routes. Serialization is a whitelist — file-system paths, capability tokens, bearers and ADC data never leave.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { resolveHostBinary } from "./comfy-parity.mjs";
import { labelForAccountId, parseAccountGroupKey, pickRotationInfo } from "./vgpu-account-selection.mjs";

const execFileAsync = promisify(execFile);

export const ADMIN_OUTPUTS_DEFAULT_LIMIT = 50;
export const ADMIN_OUTPUTS_MAX_LIMIT = 200;
export const ADMIN_THUMB_MAX_DIM = 240;
export const ADMIN_THUMB_QUALITY = 78;
export const ADMIN_THUMB_MAX_CONCURRENCY = 4;
const SCAN_CAP = 2000;
const KINDS = ["render", "image_task"]; // total order tie-break: created_at DESC, kind DESC, id DESC

export const STATUS_GROUPS = {
  completed: ["completed"],
  failed: ["failed", "failed_verification", "low_change", "cancelled"],
  indeterminate: ["unknown", "undecided", "indeterminate"],
  running: ["queued", "running", "pending"],
};

export function statusGroup(status) {
  for (const [group, list] of Object.entries(STATUS_GROUPS)) if (list.includes(status)) return group;
  return "other";
}

const parse = (value, fallback = {}) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const clip = (value, max) => { const text = String(value ?? ""); return text.length > max ? `${text.slice(0, max)}…` : text; };
// vgpumcp gpu_hardware is { devices: [{ name, vram_total_mib, driver_version }] } (vgpumcp src/colab/exec.ts parseGpuIdentity);
// the API exposes it as one display string so clients never receive an object where they expect text.
export function formatGpuHardware(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" || typeof value === "number") return String(value);
  const devices = Array.isArray(value?.devices) ? value.devices : Array.isArray(value) ? value : null;
  if (devices) {
    const text = devices.map((d) => (typeof d === "string" ? d : [d?.name, d?.vram_total_mib ? `${d.vram_total_mib} MiB` : null, d?.driver_version ? `driver ${d.driver_version}` : null].filter(Boolean).join(" · "))).filter(Boolean).join("; ");
    return text || null;
  }
  try { return JSON.stringify(value); } catch { return null; }
}
const shortId = (value) => (value && /^[a-f0-9]{64}$/i.test(String(value)) ? `${String(value).slice(0, 12)}…` : value || null);

export function encodeCursor(row) {
  return Buffer.from(JSON.stringify([row.created_at, row.kind, row.id])).toString("base64url");
}

export function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const [createdAt, kind, id] = JSON.parse(Buffer.from(String(cursor), "base64url").toString("utf8"));
    if (typeof createdAt !== "string" || !KINDS.includes(kind) || typeof id !== "string") return null;
    return { createdAt, kind, id };
  } catch { return null; }
}

function imageTaskFeature(row, op) {
  if (row.cost_feature_key) return row.cost_feature_key;
  if (op.task_scope === "style_test" || op.source_page === "style_test") return "style_test_free";
  if (row.requested_output_type === "equirectangular_2_1") return "ai_panorama_360";
  if (Number(row.source_media_count || 0) > 0) return "ai_img2img";
  return "ai_txt2img";
}

function errorText(raw) {
  if (!raw) return null;
  const parsed = parse(raw, null);
  if (Array.isArray(parsed)) return clip(parsed.map((m) => (Array.isArray(m) ? m.join(" ") : typeof m === "string" ? m : JSON.stringify(m))).join("; "), 600);
  return clip(raw, 600);
}

function providerSummaryFromImage(meta) {
  const rotation = meta.rotation && typeof meta.rotation === "object" ? meta.rotation : pickRotationInfo(meta) || {};
  const numOrNull = (value) => (Number.isFinite(Number(value)) && value !== null && value !== undefined ? Number(value) : null);
  return {
    backend: meta.backend || null,
    mode: meta.mode || null,
    job_id: meta.job_id || null,
    render_id: meta.render_id || null,
    account_label: meta.account_label || (meta.account && !/^[a-f0-9]{64}$/i.test(meta.account) ? meta.account : null),
    account_id_short: shortId(meta.account_id || (/^[a-f0-9]{64}$/i.test(meta.account || "") ? meta.account : null)),
    supplied_accounts: Array.isArray(meta.supplied_accounts) ? meta.supplied_accounts : null,
    actual_shape: rotation.actual_shape ?? null,
    gpu_hardware: formatGpuHardware(rotation.gpu_hardware ?? meta.gpu_hardware),
    shape_attempts: Array.isArray(rotation.shape_attempts) ? rotation.shape_attempts.map((a) => a?.gpu_shape || a?.shape || null).filter(Boolean) : null,
    error_code: meta.error_code || null,
    outcome_class: meta.outcome_class || null,
    orig_comfy_parity: typeof meta.orig_comfy_parity === "boolean" ? meta.orig_comfy_parity : null,
    checkpoint: typeof meta.checkpoint === "string" ? meta.checkpoint : null,
    steps: numOrNull(meta.steps),
    cfg: numOrNull(meta.cfg),
    sampler_name: typeof meta.sampler_name === "string" ? meta.sampler_name : null,
    scheduler: typeof meta.scheduler === "string" ? meta.scheduler : null,
    denoise: numOrNull(meta.denoise),
    grow_mask_by: numOrNull(meta.grow_mask_by),
    inpaint_mode: typeof meta.inpaint_mode === "string" ? meta.inpaint_mode : null,
    render_width: numOrNull(meta.width),
    render_height: numOrNull(meta.height),
    // Vertex / Gemini floor-plan & vgpumcp tasks: primitives only; source_filename stays server-side.
    location: typeof meta.location === "string" ? meta.location : null,
    source_kind: typeof meta.source_kind === "string" ? meta.source_kind : null,
    input_tokens: numOrNull(meta.input_tokens),
    output_tokens: numOrNull(meta.output_tokens),
    finish_reason: typeof meta.finish_reason === "string" ? meta.finish_reason : null,
  };
}

const storedSourceName = (meta) => (typeof meta?.source_filename === "string" && meta.source_filename ? basename(meta.source_filename) : null);

function providerSummaryFromRender(row) {
  const backend = parse(row.backend_result, {});
  const supplied = parseAccountGroupKey(row.client_account);
  const rotation = pickRotationInfo(backend?.data, backend?.data?.result?.data, backend) || {};
  return {
    backend: "vgpumcp-videomcp",
    mode: row.render_mode || null,
    job_id: row.videomcp_job_id || null,
    render_id: row.render_id,
    account_label: labelForAccountId(row.account_id, supplied) || null,
    account_id_short: shortId(row.account_id),
    supplied_accounts: supplied.length ? supplied : null,
    actual_shape: rotation.actual_shape ?? null,
    gpu_hardware: formatGpuHardware(rotation.gpu_hardware),
    shape_attempts: Array.isArray(rotation.shape_attempts) ? rotation.shape_attempts.map((a) => a?.gpu_shape || a?.shape || null).filter(Boolean) : null,
    error_code: row.status === "completed" ? null : (row.receipt_code || null),
    outcome_class: null,
  };
}

const IMAGE_SQL = `SELECT t.ai_task_id AS id, t.created_at, t.updated_at, t.status, t.purpose, t.prompt, t.style_id, t.case_code,
  t.stylematch_project_id, t.width, t.height, t.error, t.output_sha256, t.output_path, t.output_filename, t.provider_id, t.model_id,
  t.requested_output_type, t.source_media_count, t.operation_metadata, t.provider_metadata, t.user_id,
  u.email AS member_email, u.name AS member_name,
  c.feature_key AS cost_feature_key, c.points_charged, c.points_refunded
  FROM ai_image_tasks t LEFT JOIN users u ON u.user_id = t.user_id LEFT JOIN usage_cost_records c ON c.reference_id = t.ai_task_id`;
const RENDER_SQL = `SELECT r.render_id AS id, r.created_at, r.updated_at, r.settled_at, r.status, r.prompt, r.project_id, r.render_mode,
  r.videomcp_job_id, r.render_id, r.account_id, r.client_account, r.receipt_code, r.backend_result, r.output_sha256, r.output_path,
  r.normalized_image_path, r.create_spec, r.user_id,
  u.email AS member_email, u.name AS member_name,
  c.feature_key AS cost_feature_key, c.points_charged, c.points_refunded
  FROM stylematch_video_render_jobs r LEFT JOIN users u ON u.user_id = r.user_id LEFT JOIN usage_cost_records c ON c.reference_id = r.render_id`;

function member(row) {
  if (!row.user_id && !row.member_email) return { user_id: null, email: null, name: null };
  return { user_id: row.user_id || null, email: row.member_email || null, name: row.member_name || (row.user_id === "anonymous_style_test" ? "匿名風格測驗" : null) };
}

function durationSeconds(start, end) {
  const ms = Date.parse(end || "") - Date.parse(start || "");
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 100) / 10 : null;
}

export function serializeImageTaskOutput(row) {
  const op = parse(row.operation_metadata, {});
  const meta = parse(row.provider_metadata, {});
  const terminal = ["completed", ...STATUS_GROUPS.failed].includes(row.status);
  const completedAt = terminal ? row.updated_at : null;
  const base = `/api/v1/admin/outputs/image_task/${encodeURIComponent(row.id)}`;
  return {
    kind: "image_task",
    id: row.id,
    feature_key: imageTaskFeature(row, op),
    purpose: row.purpose || null,
    output_type: row.requested_output_type || null,
    status: row.status,
    status_group: statusGroup(row.status),
    created_at: row.created_at,
    completed_at: completedAt,
    duration_seconds: completedAt ? durationSeconds(row.created_at, completedAt) : null,
    member: member(row),
    case_code: row.case_code || null,
    project_id: row.stylematch_project_id || null,
    provider: { provider_id: row.provider_id || null, model_id: row.model_id || null, ...providerSummaryFromImage(meta) },
    points_charged: Number(row.points_charged || 0),
    points_refunded: Number(row.points_refunded || 0),
    prompt_summary: clip(row.prompt, 400),
    style: [row.style_id, op.style, op.target?.style].find((v) => typeof v === "string" && v) || null,
    error: errorText(row.error),
    width: Number(row.width) || null,
    height: Number(row.height) || null,
    output_sha256: row.output_sha256 || null,
    source_media_count: Number(row.source_media_count || 0),
    image_url: row.status === "completed" && (row.output_path || row.output_filename) ? `${base}/image` : null,
    thumb_url: row.status === "completed" && (row.output_path || row.output_filename) ? `${base}/thumb` : null,
    before_image_url: storedSourceName(meta) ? `${base}/before` : null,
  };
}

export function serializeRenderOutput(row) {
  const spec = parse(row.create_spec, {});
  const completedAt = row.settled_at || null;
  const base = `/api/v1/admin/outputs/render/${encodeURIComponent(row.id)}`;
  return {
    kind: "render",
    id: row.id,
    feature_key: row.cost_feature_key || (row.render_mode === "staging" ? "ai_staging" : "ai_restyle"),
    purpose: row.render_mode === "staging" ? "videomcp_staging" : "videomcp_restyle",
    output_type: row.render_mode || null,
    status: row.status,
    status_group: statusGroup(row.status),
    created_at: row.created_at,
    completed_at: completedAt,
    duration_seconds: completedAt ? durationSeconds(row.created_at, completedAt) : null,
    member: member(row),
    case_code: null,
    project_id: row.project_id || null,
    provider: { provider_id: "vgpumcp", model_id: spec.model || spec.preset || null, ...providerSummaryFromRender(row) },
    points_charged: Number(row.points_charged || 0),
    points_refunded: Number(row.points_refunded || 0),
    prompt_summary: clip(row.prompt, 400),
    style: spec.style || spec.style_id || null,
    error: row.status === "completed" ? null : (row.receipt_code || null),
    width: Number(spec.width) || null,
    height: Number(spec.height) || null,
    output_sha256: row.output_sha256 || null,
    source_media_count: row.normalized_image_path ? 1 : 0,
    image_url: row.status === "completed" && row.output_path ? `${base}/image` : null,
    thumb_url: row.status === "completed" && row.output_path ? `${base}/thumb` : null,
    before_image_url: row.normalized_image_path ? `${base}/before` : null,
  };
}

function afterCursor(alias, kind, cursor) {
  if (!cursor) return { sql: "", args: [] };
  if (kind < cursor.kind) return { sql: `${alias}.created_at <= ?`, args: [cursor.createdAt] };
  if (kind > cursor.kind) return { sql: `${alias}.created_at < ?`, args: [cursor.createdAt] };
  const idCol = alias === "t" ? "t.ai_task_id" : "r.render_id";
  return { sql: `(${alias}.created_at < ? OR (${alias}.created_at = ? AND ${idCol} < ?))`, args: [cursor.createdAt, cursor.createdAt, cursor.id] };
}

function normalizeFilters(params = {}) {
  const get = (key) => String(params[key] ?? "").trim();
  const rawLimit = Number(get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(ADMIN_OUTPUTS_MAX_LIMIT, Math.floor(rawLimit)) : ADMIN_OUTPUTS_DEFAULT_LIMIT;
  return { kind: get("kind"), status: get("status"), user: get("user").toLowerCase(), q: get("q").toLowerCase(), from: get("from"), to: get("to"), limit, cursor: decodeCursor(get("cursor")) };
}

function statusList(status) {
  if (!status) return null;
  return STATUS_GROUPS[status] || [status];
}

const PIL_THUMB_SCRIPT = [
  "import sys",
  "from PIL import Image, ImageOps",
  "src, dst, max_dim, quality, fmt = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]",
  "with Image.open(src) as im:",
  "    im = ImageOps.exif_transpose(im)",
  "    im.thumbnail((max_dim, max_dim))",
  "    if fmt == 'JPEG' and im.mode not in ('RGB', 'L'):",
  "        bg = Image.new('RGB', im.size, (255, 255, 255))",
  "        if im.mode in ('RGBA', 'LA') or 'transparency' in im.info:",
  "            rgba = im.convert('RGBA')",
  "            bg.paste(rgba, mask=rgba.split()[-1])",
  "        else:",
  "            bg.paste(im.convert('RGB'))",
  "        im = bg",
  "    kw = {'quality': quality}",
  "    if fmt == 'WEBP': kw['method'] = 4",
  "    im.save(dst, format=fmt, **kw)",
].join("\n");

const THUMB_ENCODERS = [
  { tool: "convert", ext: "webp", format: "webp", contentType: "image/webp" },
  { tool: "python", ext: "webp", format: "WEBP", contentType: "image/webp" },
  { tool: "convert", ext: "jpg", format: "jpeg", contentType: "image/jpeg" },
  { tool: "python", ext: "jpg", format: "JPEG", contentType: "image/jpeg" },
];

async function runDefaultThumbEncoder({ srcPath, tmpBasePath, maxDim, quality, convertBin, pythonBin }) {
  const tryEncode = async ({ tool, ext, format, contentType }) => {
    const tmpPath = `${tmpBasePath}.${ext}`;
    const args = tool === "convert"
      ? [
        `${srcPath}[0]`,
        "-auto-orient",
        ...(ext === "jpg" ? ["-background", "white", "-alpha", "remove", "-alpha", "off"] : []),
        "-thumbnail",
        `${maxDim}x${maxDim}>`,
        "-strip",
        "-quality",
        String(quality),
        `${format}:${tmpPath}`,
      ]
      : ["-c", PIL_THUMB_SCRIPT, srcPath, tmpPath, String(maxDim), String(quality), format];
    const bin = tool === "convert" ? convertBin : pythonBin;
    try {
      await execFileAsync(bin, args, { timeout: 20_000, maxBuffer: 1024 * 1024 });
      if (existsSync(tmpPath) && statSync(tmpPath).size > 0) return { tmpPath, ext, contentType };
    } catch {
      rmSync(tmpPath, { force: true });
    }
    rmSync(tmpPath, { force: true });
    return null;
  };

  for (const encoder of THUMB_ENCODERS) {
    const encoded = await tryEncode(encoder);
    if (encoded) return encoded;
  }
  throw new Error("No thumbnail encoder (convert / python3 PIL) succeeded.");
}

function resolveDefaultThumbCacheDir(options = {}) {
  if (options.thumbCacheDir) return options.thumbCacheDir;
  if (options.dataDir) return join(options.dataDir, "admin-output-thumbs");
  if (options.cloudImageDir) return join(dirname(options.cloudImageDir), "admin-output-thumbs");
  const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
  return join(cacheHome, "scratch", "stylematch-admin-output-thumbs");
}

function createConcurrencyLimiter(limit) {
  let active = 0;
  const waiting = [];
  return async (fn) => {
    if (active >= limit) await new Promise((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await fn();
    } finally {
      active -= 1;
      const next = waiting.shift();
      if (next) next();
    }
  };
}

/** Pre-warms cached thumbnails for recent completed outputs so initial UI loads are cache-hits. */
export async function warmAdminOutputThumbs(target, { limit = ADMIN_OUTPUTS_DEFAULT_LIMIT, kind = "", concurrency = ADMIN_THUMB_MAX_CONCURRENCY, ...adapterOptions } = {}) {
  const adminOutputs = target && typeof target.list === "function" && typeof target.readThumb === "function"
    ? target
    : createAdminOutputs(target, adapterOptions);
  const { items = [] } = adminOutputs.list({ kind, status: "completed", limit });
  const targets = items.filter((it) => Boolean(it.thumb_url || it.image_url));
  const stats = { total: targets.length, hit: 0, generated: 0, fallback: 0, failed: 0 };
  const runLimited = createConcurrencyLimiter(Math.max(1, Number(concurrency) || ADMIN_THUMB_MAX_CONCURRENCY));
  await Promise.all(targets.map((item) => runLimited(async () => {
    try {
      const thumb = await adminOutputs.readThumb(item.kind, item.id);
      if (thumb.thumbStatus === "hit") stats.hit += 1;
      else if (thumb.thumbStatus === "generated") stats.generated += 1;
      else stats.fallback += 1;
    } catch {
      stats.failed += 1;
    }
  })));
  return stats;
}

/** kind: "image_task" | "render" (source) or any feature_key (e.g. ai_txt2img, ai_staging, style_test_free). */
export function createAdminOutputs(db, options = {}) {
  const {
    readImageTaskOutput,
    cloudImageDir = null,
    thumbGenerator = null,
    thumbMaxDim = ADMIN_THUMB_MAX_DIM,
    thumbQuality = ADMIN_THUMB_QUALITY,
    maxConcurrentThumbs = ADMIN_THUMB_MAX_CONCURRENCY,
  } = options;
  const thumbCacheDir = resolveDefaultThumbCacheDir(options);
  const convertBin = resolveHostBinary(options.convertCommand || process.env.STYLEMATCH_CONVERT_BIN, "convert", "magick");
  const pythonBin = resolveHostBinary(options.pythonCommand || process.env.COMFYUI_PYTHON, "python3", "python");
  const inflightThumbs = new Map();
  const limitThumbWork = createConcurrencyLimiter(Math.max(1, Number(maxConcurrentThumbs) || ADMIN_THUMB_MAX_CONCURRENCY));
  let tempSeq = 0;
  function fetchBatch(kind, filters, cursor, batch) {
    const alias = kind === "image_task" ? "t" : "r";
    const where = [];
    const args = [];
    const c = afterCursor(alias, kind, cursor);
    if (c.sql) { where.push(c.sql); args.push(...c.args); }
    const statuses = statusList(filters.status);
    if (statuses) { where.push(`${alias}.status IN (${statuses.map(() => "?").join(",")})`); args.push(...statuses); }
    if (filters.from) { where.push(`${alias}.created_at >= ?`); args.push(filters.from); }
    if (filters.to) { where.push(`${alias}.created_at <= ?`); args.push(filters.to.length <= 10 ? `${filters.to}T23:59:59.999Z` : filters.to); }
    if (filters.user) {
      where.push(`(LOWER(COALESCE(u.email,'')) LIKE ? OR LOWER(COALESCE(u.name,'')) LIKE ? OR ${alias}.user_id = ?)`);
      args.push(`%${filters.user}%`, `%${filters.user}%`, filters.user);
    }
    if (filters.q) {
      const like = `%${filters.q}%`;
      const caseCol = kind === "image_task" ? "COALESCE(t.case_code,'')" : "COALESCE(r.project_id,'')";
      const idCol = kind === "image_task" ? "t.ai_task_id" : "r.render_id";
      where.push(`(LOWER(COALESCE(u.email,'')) LIKE ? OR LOWER(COALESCE(u.name,'')) LIKE ? OR LOWER(COALESCE(${alias}.prompt,'')) LIKE ? OR LOWER(${caseCol}) LIKE ? OR LOWER(${idCol}) LIKE ?)`);
      args.push(like, like, like, like, like);
    }
    const idCol = kind === "image_task" ? "t.ai_task_id" : "r.render_id";
    const sql = `${kind === "image_task" ? IMAGE_SQL : RENDER_SQL}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY ${alias}.created_at DESC, ${idCol} DESC LIMIT ?`;
    return db.prepare(sql).all(...args, batch).map((row) => (kind === "image_task" ? serializeImageTaskOutput(row) : serializeRenderOutput(row)));
  }

  function list(params = {}) {
    const filters = normalizeFilters(params);
    const sources = KINDS.includes(filters.kind) ? [filters.kind] : KINDS;
    const featureFilter = filters.kind && !KINDS.includes(filters.kind) ? filters.kind : null;
    const items = [];
    let cursor = filters.cursor;
    let scanned = 0;
    let exhausted = false;
    // Feature filtering is derived per row, so page through merged batches until the page is full.
    while (items.length <= filters.limit && scanned < SCAN_CAP) {
      const batch = filters.limit + 1;
      const merged = sources.flatMap((kind) => fetchBatch(kind, filters, cursor, batch))
        .sort((a, b) => (a.created_at === b.created_at ? (a.kind === b.kind ? (a.id < b.id ? 1 : -1) : (a.kind < b.kind ? 1 : -1)) : (a.created_at < b.created_at ? 1 : -1)))
        .slice(0, batch);
      if (!merged.length) { exhausted = true; break; }
      scanned += merged.length;
      for (const item of merged) if (!featureFilter || item.feature_key === featureFilter) items.push(item);
      cursor = { createdAt: merged.at(-1).created_at, kind: merged.at(-1).kind, id: merged.at(-1).id };
      if (merged.length < batch) { exhausted = true; break; }
    }
    const page = items.slice(0, filters.limit);
    const hasMore = items.length > filters.limit || (!exhausted && scanned >= SCAN_CAP);
    const last = page.at(-1);
    const nextCursor = hasMore ? encodeCursor(items.length > filters.limit ? last : cursor && { created_at: cursor.createdAt, kind: cursor.kind, id: cursor.id }) : null;
    return { items: page, count: page.length, limit: filters.limit, next_cursor: nextCursor, filters: { kind: filters.kind || null, status: filters.status || null, user: filters.user || null, q: filters.q || null, from: filters.from || null, to: filters.to || null } };
  }

  async function readImage(kind, id, which = "image") {
    const fail = (message, code, status) => { const err = new Error(message); err.code = code; err.status = status; throw err; };
    if (kind === "image_task") {
      const task = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(id);
      if (!task) fail("Output not found.", "ADMIN_OUTPUT_NOT_FOUND", 404);
      if (which === "before") {
        const meta = parse(task.provider_metadata, {});
        const name = storedSourceName(meta);
        const searchDirs = [cloudImageDir, task.output_path ? dirname(task.output_path) : null].filter(Boolean);
        if (!name || !searchDirs.length) fail("No source image is stored for this output.", "ADMIN_OUTPUT_SOURCE_NOT_STORED", 404);
        const path = searchDirs.map((dir) => join(dir, name)).find((candidate) => existsSync(candidate));
        if (!path) fail("Image file is missing.", "ADMIN_OUTPUT_MISSING", 404);
        const bytes = readFileSync(path);
        if (meta.source_sha256 && createHash("sha256").update(bytes).digest("hex") !== meta.source_sha256) {
          fail("Image integrity check failed.", "ADMIN_OUTPUT_TAMPERED", 500);
        }
        return { bytes, contentType: name.endsWith(".webp") ? "image/webp" : name.endsWith(".jpg") ? "image/jpeg" : "image/png" };
      }
      if (which !== "image") fail("Unknown image variant.", "ADMIN_OUTPUT_VARIANT_INVALID", 400);
      if (task.status !== "completed") fail("Output image is not available.", "ADMIN_OUTPUT_NOT_READY", 409);
      return readImageTaskOutput(task);
    }
    if (kind === "render") {
      const row = db.prepare("SELECT status,output_path,output_sha256,normalized_image_path FROM stylematch_video_render_jobs WHERE render_id=?").get(id);
      if (!row) fail("Output not found.", "ADMIN_OUTPUT_NOT_FOUND", 404);
      const path = which === "before" ? row.normalized_image_path : row.output_path;
      if (which !== "before" && row.status !== "completed") fail("Output image is not available.", "ADMIN_OUTPUT_NOT_READY", 409);
      if (!path || !existsSync(path)) fail("Image file is missing.", "ADMIN_OUTPUT_MISSING", 404);
      const bytes = readFileSync(path);
      if (which !== "before" && row.output_sha256 && createHash("sha256").update(bytes).digest("hex") !== row.output_sha256) {
        fail("Image integrity check failed.", "ADMIN_OUTPUT_TAMPERED", 500);
      }
      return { bytes, contentType: "image/png" };
    }
    return fail("Unknown output kind.", "ADMIN_OUTPUT_KIND_INVALID", 400);
  }

  function resolveThumbTarget(kind, id) {
    const fail = (message, code, status) => { const err = new Error(message); err.code = code; err.status = status; throw err; };
    if (kind === "image_task") {
      const task = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(id);
      if (!task) fail("Output not found.", "ADMIN_OUTPUT_NOT_FOUND", 404);
      if (task.status !== "completed") fail("Output image is not available.", "ADMIN_OUTPUT_NOT_READY", 409);
      const hasLocalPath = Boolean(task.output_path);
      if (hasLocalPath && !existsSync(task.output_path)) fail("Image file is missing.", "ADMIN_OUTPUT_MISSING", 404);
      const st = hasLocalPath ? statSync(task.output_path) : null;
      return { task, sourcePath: hasLocalPath ? task.output_path : null, mtimeMs: st?.mtimeMs ?? 0, size: st?.size ?? 0, sha256: task.output_sha256 || null, filename: task.output_filename || null };
    }
    if (kind === "render") {
      const row = db.prepare("SELECT status,output_path,output_sha256 FROM stylematch_video_render_jobs WHERE render_id=?").get(id);
      if (!row) fail("Output not found.", "ADMIN_OUTPUT_NOT_FOUND", 404);
      if (row.status !== "completed") fail("Output image is not available.", "ADMIN_OUTPUT_NOT_READY", 409);
      if (!row.output_path || !existsSync(row.output_path)) fail("Image file is missing.", "ADMIN_OUTPUT_MISSING", 404);
      const st = statSync(row.output_path);
      return { task: null, sourcePath: row.output_path, mtimeMs: st.mtimeMs, size: st.size, sha256: row.output_sha256 || null, filename: null };
    }
    return fail("Unknown output kind.", "ADMIN_OUTPUT_KIND_INVALID", 400);
  }

  async function readThumb(kind, id) {
    const target = resolveThumbTarget(kind, id);
    const safeId = String(id).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64);
    const versionHash = createHash("sha256")
      .update(JSON.stringify({ kind, id, mtimeMs: target.mtimeMs, size: target.size, sha256: target.sha256, filename: target.filename }))
      .digest("hex")
      .slice(0, 24);
    const baseName = `${kind}_${safeId}_${versionHash}`;

    const readCached = () => {
      for (const [ext, contentType] of [["webp", "image/webp"], ["jpg", "image/jpeg"]]) {
        const candidate = join(thumbCacheDir, `${baseName}.${ext}`);
        if (existsSync(candidate)) {
          const bytes = readFileSync(candidate);
          if (bytes.length > 0) return { bytes, contentType, etag: `"thumb-${versionHash}-${ext}"`, thumbStatus: "hit" };
        }
      }
      return null;
    };

    const cached = readCached();
    if (cached) return cached;

    if (inflightThumbs.has(baseName)) return inflightThumbs.get(baseName);

    const work = limitThumbWork(async () => {
      const rechecked = readCached();
      if (rechecked) return rechecked;

      mkdirSync(thumbCacheDir, { recursive: true, mode: 0o700 });
      tempSeq += 1;
      const runTag = `${process.pid}-${tempSeq}`;
      const tmpBasePath = join(thumbCacheDir, `.tmp-${baseName}-${runTag}`);
      let stagedSource = null;

      try {
        let srcPath = target.sourcePath;
        if (!srcPath) {
          const loaded = await readImage(kind, id, "image");
          stagedSource = join(thumbCacheDir, `.src-${baseName}-${runTag}`);
          writeFileSync(stagedSource, loaded.bytes, { mode: 0o600 });
          srcPath = stagedSource;
        }
        const generated = thumbGenerator
          ? await thumbGenerator({ srcPath, tmpBasePath, maxDim: thumbMaxDim, quality: thumbQuality })
          : await runDefaultThumbEncoder({ srcPath, tmpBasePath, maxDim: thumbMaxDim, quality: thumbQuality, convertBin, pythonBin });
        if (!generated?.tmpPath || !existsSync(generated.tmpPath) || statSync(generated.tmpPath).size <= 0) {
          throw new Error("Thumbnail generator produced empty output.");
        }
        const ext = generated.ext === "jpg" ? "jpg" : "webp";
        const contentType = generated.contentType || (ext === "jpg" ? "image/jpeg" : "image/webp");
        const finalPath = join(thumbCacheDir, `${baseName}.${ext}`);
        renameSync(generated.tmpPath, finalPath);
        const bytes = readFileSync(finalPath);
        return { bytes, contentType, etag: `"thumb-${versionHash}-${ext}"`, thumbStatus: "generated" };
      } catch {
        const original = await readImage(kind, id, "image");
        const fallbackHash = createHash("sha256").update(original.bytes).digest("hex").slice(0, 16);
        return { bytes: original.bytes, contentType: original.contentType || "image/png", etag: `"thumb-${versionHash}-fb-${fallbackHash}"`, thumbStatus: "fallback" };
      } finally {
        if (stagedSource) rmSync(stagedSource, { force: true });
        rmSync(`${tmpBasePath}.webp`, { force: true });
        rmSync(`${tmpBasePath}.jpg`, { force: true });
      }
    }).finally(() => {
      inflightThumbs.delete(baseName);
    });

    inflightThumbs.set(baseName, work);
    return work;
  }

  function warmThumbs({ limit = ADMIN_OUTPUTS_DEFAULT_LIMIT, kind = "", concurrency = maxConcurrentThumbs } = {}) {
    return warmAdminOutputThumbs({ list, readThumb }, { limit, kind, concurrency });
  }

  return { list, readImage, readThumb, warmThumbs, thumbCacheDir };
}
