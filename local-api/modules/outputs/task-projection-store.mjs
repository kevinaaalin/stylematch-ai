import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { resolveHostBinary } from "../../comfy-parity.mjs";

const execFileAsync = promisify(execFile);

export const ADMIN_OUTPUTS_DEFAULT_LIMIT = 50;
export const ADMIN_OUTPUTS_MAX_LIMIT = 200;
export const ADMIN_THUMB_MAX_DIM = 240;
export const ADMIN_THUMB_QUALITY = 78;
export const ADMIN_THUMB_MAX_CONCURRENCY = 4;
const KINDS = ["render", "image_task"]; // total order tie-break: created_at DESC, kind DESC, id DESC
const HEX64_RE = /^[a-f0-9]{64}$/i;
const DEFAULT_CANONICAL_ACCOUNT_IDS = Object.freeze({
  kinmencabin: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3",
  braworm: "680d5a072d270f80751e6b5f6ac2808450b0b6b6f05c0dadf355d8dad32cb0d0",
  bigdatadog: "bafdc89819d5cf708be3718bdbc85f3d06817ca138cb4bc5dc2a717dd2c7d007",
  fraworm: "9c95f43294ffed5b7beba4dc01b6b7cb9d20e0d3cf5e8203a7f147dec4dfda1d",
  "jewery-101": "a1ff530baf44b87bd632c5aea57a1663e784389e36de6d0b991cd3e4f75e3a82",
  buyao2014: "050039ee22d22544a3e69caca702e4f03523f909dbf98917ccc23fe57c31e83c",
  "raw.sob.com.tw": "40a197a403266eacc410040cc8c48fb433c199a17f445e57489ea2db736e0534",
  yeatsluo: "766ca0e670451857e856cd6e09dfdb92a66449831179d0ee16dc44cb0de1cbf",
});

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
const shortId = (value) => (value && HEX64_RE.test(String(value)) ? `${String(value).slice(0, 12)}…` : value || null);
const storedSourceName = (meta) => (typeof meta?.source_filename === "string" && meta.source_filename ? basename(meta.source_filename) : null);

function parseAccountGroupKey(key) {
  return String(key || "").split(",").map((label) => label.trim()).filter(Boolean);
}

function labelForAccountId(accountId, labels = [], idsOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON) {
  const id = String(accountId || "").trim().toLowerCase();
  if (!HEX64_RE.test(id)) return null;
  let extra = {};
  try {
    if (typeof idsOverride === "string" && idsOverride.trim()) {
      const parsed = JSON.parse(idsOverride);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) extra = parsed;
    }
  } catch { /* ignore invalid override */ }
  const map = { ...DEFAULT_CANONICAL_ACCOUNT_IDS, ...extra };
  for (const label of labels) {
    const entry = Object.entries(map).find(([key]) => key.toLowerCase() === String(label).toLowerCase());
    if (entry && String(entry[1]).toLowerCase() === id) return label;
  }
  return null;
}

function pickRotationInfo(...sources) {
  const out = {};
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const key of ["charged_account_id", "account_id", "actual_shape", "shapes_tried", "shape_attempts", "gpu_hardware"]) {
      if (out[key] === undefined && source[key] !== undefined && source[key] !== null) out[key] = source[key];
    }
  }
  return Object.keys(out).length ? out : null;
}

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
    account_label: meta.account_label || (meta.account && !HEX64_RE.test(meta.account) ? meta.account : null),
    account_id_short: shortId(meta.account_id || (HEX64_RE.test(meta.account || "") ? meta.account : null)),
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
    location: typeof meta.location === "string" ? meta.location : null,
    source_kind: typeof meta.source_kind === "string" ? meta.source_kind : null,
    input_tokens: numOrNull(meta.input_tokens),
    output_tokens: numOrNull(meta.output_tokens),
    finish_reason: typeof meta.finish_reason === "string" ? meta.finish_reason : null,
    pano360_mode: typeof meta.pano360_mode === "string" ? meta.pano360_mode : null,
    pano360_stitch_mode: typeof meta.pano360_stitch_mode === "string" ? meta.pano360_stitch_mode : null,
    gpu_used: typeof meta.gpu_used === "boolean" ? meta.gpu_used : null,
    viewer_constraints: meta.viewer_constraints && typeof meta.viewer_constraints === "object" ? meta.viewer_constraints : null,
  };
}

function providerSummaryFromRender(row) {
  const backend = parse(row.backend_result, {});
  const supplied = parseAccountGroupKey(row.client_account);
  const rotation = pickRotationInfo(backend?.data, backend?.data?.rotation, backend?.data?.result?.data, backend?.data?.result?.data?.rotation, backend) || {};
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

function buildAdminOutputsQueries(db) {
  const colsOf = (table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  const taskCols = colsOf("ai_image_tasks");
  const renderCols = colsOf("stylematch_video_render_jobs");
  const costCols = colsOf("usage_cost_records");
  const hasPointTx = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_point_transactions'").get());
  const hasRenderTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='stylematch_video_render_jobs'").get());

  const imageSql = `SELECT t.ai_task_id AS id, ${taskCols.has("prompt_id") ? "t.prompt_id" : "NULL AS prompt_id"},
    ${taskCols.has("trace_id") ? "t.trace_id" : "NULL AS trace_id"},
    t.created_at, t.updated_at, t.status, t.purpose, t.prompt, t.style_id, t.case_code,
    t.stylematch_project_id, t.width, t.height, t.error, t.output_sha256, t.output_path, t.output_filename, t.provider_id, t.model_id,
    t.requested_output_type, t.source_media_count, t.operation_metadata, t.provider_metadata, t.user_id,
    u.email AS member_email, u.name AS member_name,
    c.feature_key AS cost_feature_key, c.points_charged, c.points_refunded,
    ${costCols.has("net_points") ? "c.net_points" : "NULL AS net_points"},
    ${costCols.has("status") ? "c.status AS cost_status" : "NULL AS cost_status"}
    FROM ai_image_tasks t LEFT JOIN users u ON u.user_id = t.user_id LEFT JOIN usage_cost_records c ON c.reference_id = t.ai_task_id`;

  const renderSql = hasRenderTable
    ? `SELECT r.render_id AS id, r.created_at, r.updated_at, r.settled_at, r.status, r.prompt, r.project_id, r.render_mode,
      r.videomcp_job_id, r.render_id, ${renderCols.has("trace_id") ? "r.trace_id" : "NULL AS trace_id"},
      r.account_id, r.client_account, r.receipt_code, r.backend_result, r.output_sha256, r.output_path,
      r.normalized_image_path, r.create_spec, r.user_id,
      u.email AS member_email, u.name AS member_name,
      c.feature_key AS cost_feature_key, c.points_charged, c.points_refunded,
      ${costCols.has("net_points") ? "c.net_points" : "NULL AS net_points"},
      ${costCols.has("status") ? "c.status AS cost_status" : "NULL AS cost_status"}
      FROM stylematch_video_render_jobs r LEFT JOIN users u ON u.user_id = r.user_id LEFT JOIN usage_cost_records c ON c.reference_id = r.render_id`
    : null;

  return { imageSql, renderSql, hasPointTx };
}

function member(row) {
  if (!row.user_id && !row.member_email) return { user_id: null, email: null, name: null };
  return { user_id: row.user_id || null, email: row.member_email || null, name: row.member_name || (row.user_id === "anonymous_style_test" ? "匿名風格測驗" : null) };
}

function durationSeconds(start, end) {
  const ms = Date.parse(end || "") - Date.parse(start || "");
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 100) / 10 : null;
}

function computeRefundFields(row, ledgerEntry = null) {
  const costCharged = Number(row.points_charged || 0);
  const costRefunded = Number(row.points_refunded || 0);
  const txSpent = Number(ledgerEntry?.spent || 0);
  const txRefunded = Number(ledgerEntry?.refunded || 0);
  const pointsCharged = Math.max(costCharged, txSpent);
  const pointsRefundedAmount = Math.max(costRefunded, txRefunded);
  const pointsRefunded = pointsRefundedAmount > 0 || row.cost_status === "refunded";
  const hasExplicitNet = row.net_points !== null && row.net_points !== undefined && Number.isFinite(Number(row.net_points));
  const pointsNet = hasExplicitNet && costCharged === pointsCharged && txRefunded <= costRefunded
    ? Math.max(0, Number(row.net_points))
    : Math.max(0, pointsCharged - pointsRefundedAmount);
  return {
    points_charged: pointsCharged,
    points_refunded: pointsRefunded,
    points_refunded_amount: pointsRefundedAmount,
    points_net: pointsNet,
  };
}

export function serializeImageTaskOutput(row, ledgerEntry = null) {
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
    ...computeRefundFields(row, ledgerEntry),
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
    stage_renders: Array.isArray(meta.stage_renders) ? meta.stage_renders : null,
    render_job_id: meta.render_id || null,
    render_status: null,
    render_diagnostics: null,
    pano360_stitch_mode: typeof meta.pano360_stitch_mode === "string" ? meta.pano360_stitch_mode : null,
    viewer_constraints: meta.viewer_constraints && typeof meta.viewer_constraints === "object" ? meta.viewer_constraints : null,
  };
}

export function serializeRenderOutput(row, ledgerEntry = null) {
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
    ...computeRefundFields(row, ledgerEntry),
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
    stage_renders: null,
    render_job_id: row.render_id,
    render_status: row.status,
    render_diagnostics: null,
  };
}

function normalizeFilters(params = {}) {
  const get = (key) => String(params[key] ?? "").trim();
  const rawLimit = Number(get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(ADMIN_OUTPUTS_MAX_LIMIT, Math.floor(rawLimit)) : ADMIN_OUTPUTS_DEFAULT_LIMIT;
  const rawOffset = Number(get("offset"));
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const rawStatus = get("status");
  const status = rawStatus === "all" ? "" : rawStatus;
  return { kind: get("kind"), status, user: get("user").toLowerCase(), q: get("q").toLowerCase(), from: get("from"), to: get("to"), limit, offset, cursor: decodeCursor(get("cursor")) };
}

function statusList(status) {
  if (!status) return null;
  return STATUS_GROUPS[status] || [status];
}

function isAfterCursor(item, cursor) {
  if (!cursor) return true;
  if (item.created_at < cursor.createdAt) return true;
  if (item.created_at > cursor.createdAt) return false;
  if (item.kind < cursor.kind) return true;
  if (item.kind > cursor.kind) return false;
  return item.id < cursor.id;
}

const LEGACY_TRACE_MIN_LENGTH = 6;
const LEGACY_TRACE_WINDOW_MS = 2 * 3600 * 1000;

function mergeTasksAndRenders(taskRows, renderRows, ledgerByRef) {
  const taskEntries = taskRows.map((row) => ({
    row,
    meta: parse(row.provider_metadata, {}),
    item: serializeImageTaskOutput(row, ledgerByRef.get(row.id) || null),
    rawPrompt: String(row.prompt || "").toLowerCase(),
    renders: [],
  }));

  const taskByRenderId = new Map();
  const taskByJobId = new Map();
  const tasksBySha = new Map();
  const tasksByTrace = new Map();

  for (let i = 0; i < taskEntries.length; i += 1) {
    const { row, meta } = taskEntries[i];
    if (meta.render_id) taskByRenderId.set(meta.render_id, i);
    if (row.prompt_id) {
      taskByJobId.set(row.prompt_id, i);
      if (!taskByRenderId.has(row.prompt_id)) taskByRenderId.set(row.prompt_id, i);
    }
    if (meta.job_id) taskByJobId.set(meta.job_id, i);
    if (row.output_sha256) {
      const list = tasksBySha.get(row.output_sha256) || [];
      list.push(i);
      tasksBySha.set(row.output_sha256, list);
    }
    const trace = String(row.trace_id || "").trim();
    if (trace.length >= LEGACY_TRACE_MIN_LENGTH) {
      const list = tasksByTrace.get(trace) || [];
      list.push(i);
      tasksByTrace.set(trace, list);
    }
  }

  const standaloneRenders = [];

  for (const rRow of renderRows) {
    let matchedIdx = taskByRenderId.get(rRow.render_id);
    if (matchedIdx === undefined && rRow.videomcp_job_id) {
      matchedIdx = taskByJobId.get(rRow.videomcp_job_id);
    }
    if (matchedIdx === undefined && rRow.output_sha256) {
      const candidates = tasksBySha.get(rRow.output_sha256) || [];
      matchedIdx = candidates.find((idx) => !taskEntries[idx].row.user_id || !rRow.user_id || taskEntries[idx].row.user_id === rRow.user_id);
    }
    if (matchedIdx === undefined) {
      const rTrace = String(rRow.trace_id || "").trim();
      if (rTrace.length >= LEGACY_TRACE_MIN_LENGTH && tasksByTrace.has(rTrace)) {
        const rMs = Date.parse(rRow.created_at || "");
        const candidates = tasksByTrace.get(rTrace).filter((idx) => {
          const tRow = taskEntries[idx].row;
          if (tRow.user_id && rRow.user_id && tRow.user_id !== rRow.user_id) return false;
          const tMs = Date.parse(tRow.created_at || "");
          if (Number.isFinite(rMs) && Number.isFinite(tMs) && Math.abs(rMs - tMs) > LEGACY_TRACE_WINDOW_MS) return false;
          return true;
        });
        if (candidates.length === 1) {
          matchedIdx = candidates[0];
        } else if (candidates.length > 1) {
          candidates.sort((a, b) => {
            const aProj = rRow.project_id && taskEntries[a].row.stylematch_project_id === rRow.project_id ? 0 : 1;
            const bProj = rRow.project_id && taskEntries[b].row.stylematch_project_id === rRow.project_id ? 0 : 1;
            if (aProj !== bProj) return aProj - bProj;
            const da = Number.isFinite(rMs) ? Math.abs(rMs - Date.parse(taskEntries[a].row.created_at || "")) : 0;
            const db = Number.isFinite(rMs) ? Math.abs(rMs - Date.parse(taskEntries[b].row.created_at || "")) : 0;
            return da - db;
          });
          matchedIdx = candidates[0];
        }
      }
    }

    if (matchedIdx !== undefined) {
      taskEntries[matchedIdx].renders.push(rRow);
    } else {
      standaloneRenders.push({
        item: serializeRenderOutput(rRow, ledgerByRef.get(rRow.id) || null),
        rawPrompt: String(rRow.prompt || "").toLowerCase(),
      });
    }
  }

  const unified = [];
  for (const entry of taskEntries) {
    const { row, meta, item, renders, rawPrompt } = entry;
    if (renders.length > 0) {
      const sorted = [...renders].sort((a, b) => (a.created_at === b.created_at ? (a.render_id < b.render_id ? 1 : -1) : (a.created_at < b.created_at ? 1 : -1)));
      const primary = sorted.find((r) => (meta.render_id && r.render_id === meta.render_id) || (row.prompt_id && (r.render_id === row.prompt_id || r.videomcp_job_id === row.prompt_id))) || sorted[0];
      const rProvider = providerSummaryFromRender(primary);

      item.render_job_id = primary.render_id;
      item.render_status = primary.status;
      item.render_diagnostics = {
        render_id: primary.render_id,
        videomcp_job_id: primary.videomcp_job_id || null,
        status: primary.status,
        render_mode: primary.render_mode || null,
        receipt_code: primary.receipt_code || null,
        actual_shape: rProvider.actual_shape,
        gpu_hardware: rProvider.gpu_hardware,
        shape_attempts: rProvider.shape_attempts,
        account_label: rProvider.account_label,
        account_id_short: rProvider.account_id_short,
        supplied_accounts: rProvider.supplied_accounts,
        created_at: primary.created_at,
        updated_at: primary.updated_at,
        settled_at: primary.settled_at || null,
        render_count: renders.length,
      };
      item.provider = {
        ...item.provider,
        render_id: item.provider.render_id || primary.render_id,
        job_id: item.provider.job_id || primary.videomcp_job_id || null,
        backend: item.provider.backend || rProvider.backend,
        mode: item.provider.mode || primary.render_mode || null,
        account_label: item.provider.account_label || rProvider.account_label,
        account_id_short: item.provider.account_id_short || rProvider.account_id_short,
        supplied_accounts: item.provider.supplied_accounts || rProvider.supplied_accounts,
        actual_shape: item.provider.actual_shape ?? rProvider.actual_shape,
        gpu_hardware: item.provider.gpu_hardware || rProvider.gpu_hardware,
        shape_attempts: item.provider.shape_attempts || rProvider.shape_attempts,
        error_code: item.provider.error_code || (primary.status !== "completed" ? primary.receipt_code : null) || null,
        render_status: primary.status,
        render_receipt_code: primary.receipt_code || null,
      };
      if (!item.before_image_url && primary.normalized_image_path) {
        item.before_image_url = `/api/v1/admin/outputs/render/${encodeURIComponent(primary.render_id)}/before`;
      }
      if (!item.duration_seconds && primary.settled_at) {
        item.duration_seconds = durationSeconds(primary.created_at, primary.settled_at);
      }
      if (item.points_charged === 0) {
        const renderLedger = ledgerByRef.get(primary.id) || null;
        const mergedRefund = computeRefundFields(primary, renderLedger);
        if (mergedRefund.points_charged > 0 || mergedRefund.points_refunded) {
          item.points_charged = mergedRefund.points_charged;
          item.points_refunded = mergedRefund.points_refunded;
          item.points_refunded_amount = mergedRefund.points_refunded_amount;
          item.points_net = mergedRefund.points_net;
        }
      }
    }
    unified.push({ item, rawPrompt });
  }

  for (const rEntry of standaloneRenders) unified.push(rEntry);

  unified.sort((a, b) => {
    const x = a.item;
    const y = b.item;
    if (x.created_at !== y.created_at) return x.created_at < y.created_at ? 1 : -1;
    if (x.kind !== y.kind) return x.kind < y.kind ? 1 : -1;
    return x.id < y.id ? 1 : -1;
  });

  return unified;
}

function matchesFilters(entry, filters) {
  const { item, rawPrompt } = entry;
  if (filters.kind) {
    if (KINDS.includes(filters.kind)) {
      if (item.kind !== filters.kind) return false;
    } else if (item.feature_key !== filters.kind) {
      return false;
    }
  }
  const statuses = statusList(filters.status);
  if (statuses && !statuses.includes(item.status)) return false;
  if (filters.from && item.created_at < filters.from) return false;
  if (filters.to) {
    const toBound = filters.to.length <= 10 ? `${filters.to}T23:59:59.999Z` : filters.to;
    if (item.created_at > toBound) return false;
  }
  if (filters.user) {
    const email = String(item.member?.email || "").toLowerCase();
    const name = String(item.member?.name || "").toLowerCase();
    const uid = String(item.member?.user_id || "").toLowerCase();
    if (!email.includes(filters.user) && !name.includes(filters.user) && uid !== filters.user) return false;
  }
  if (filters.q) {
    const q = filters.q;
    const fields = [
      item.member?.email,
      item.member?.name,
      rawPrompt,
      item.case_code,
      item.project_id,
      item.id,
      item.render_job_id,
      item.provider?.job_id,
    ];
    if (!fields.some((val) => String(val || "").toLowerCase().includes(q))) return false;
  }
  return true;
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

/**
 * A6 Task Projection Store: single-table `ai_image_tasks` projection + nested `stage_renders[]`,
 * read-only compatibility merging for legacy `stylematch_video_render_jobs`, and WebP/JPEG thumb cache.
 */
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
  const queries = buildAdminOutputsQueries(db);

  function loadLedgerByReference() {
    const map = new Map();
    if (!queries.hasPointTx) return map;
    const rows = db.prepare(`
      SELECT reference_id,
        COALESCE(SUM(CASE WHEN tx_type = 'feature_spend' THEN ABS(delta) ELSE 0 END), 0) AS spent,
        COALESCE(SUM(CASE WHEN tx_type = 'feature_refund' THEN ABS(delta) ELSE 0 END), 0) AS refunded
      FROM user_point_transactions
      WHERE reference_id IS NOT NULL AND reference_id != '' AND tx_type IN ('feature_spend', 'feature_refund')
      GROUP BY reference_id
    `).all();
    for (const r of rows) map.set(r.reference_id, { spent: Number(r.spent || 0), refunded: Number(r.refunded || 0) });
    return map;
  }

  function list(params = {}) {
    const filters = normalizeFilters(params);
    const ledgerByRef = loadLedgerByReference();
    const taskRows = db.prepare(`${queries.imageSql} ORDER BY t.created_at DESC, t.ai_task_id DESC`).all();
    const renderRows = queries.renderSql ? db.prepare(`${queries.renderSql} ORDER BY r.created_at DESC, r.render_id DESC`).all() : [];
    const deduplicated = mergeTasksAndRenders(taskRows, renderRows, ledgerByRef);
    const filtered = deduplicated.filter((entry) => matchesFilters(entry, filters)).map((entry) => entry.item);

    const slicedBase = filters.cursor
      ? filtered.filter((item) => isAfterCursor(item, filters.cursor))
      : filtered.slice(filters.offset);
    const page = slicedBase.slice(0, filters.limit);
    const hasMore = slicedBase.length > filters.limit;
    const last = page.at(-1);
    const nextCursor = hasMore && last ? encodeCursor(last) : null;
    return {
      items: page,
      count: page.length,
      total: filtered.length,
      limit: filters.limit,
      offset: filters.cursor ? null : filters.offset,
      has_more: hasMore,
      next_cursor: nextCursor,
      filters: { kind: filters.kind || null, status: filters.status || null, user: filters.user || null, q: filters.q || null, from: filters.from || null, to: filters.to || null },
    };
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
