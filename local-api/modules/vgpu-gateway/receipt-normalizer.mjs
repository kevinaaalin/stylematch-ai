import { createHash } from "node:crypto";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HEX64_RE = /^[a-f0-9]{64}$/u;

export const VGPU_OUTCOME_CLASSES = Object.freeze(["ok", "failed", "empty", "not-run", "indeterminate"]);

export const OK_VGPU_JOB_OUTCOMES = new Set(["ok", "completed", "succeeded"]);
export const FAILED_VGPU_JOB_OUTCOMES = new Set(["failed", "not-run", "empty", "cancelled", "canceled", "error", "rejected"]);
export const TERMINAL_VGPU_JOB_OUTCOMES = new Set([...OK_VGPU_JOB_OUTCOMES, ...FAILED_VGPU_JOB_OUTCOMES, "indeterminate"]);
export const UNDECIDED_VGPU_STATUS_CODES = new Set(["VMCP_STATE_STALE", "VMCP_RESULT_RECEIPT_UNREADABLE"]);

export function providerError(message, code = "VGPUMCP_ERROR", status = 502, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  err.details = details;
  return err;
}

function pickMeaningfulVgpuCode(...candidates) {
  for (const raw of candidates) {
    const code = typeof raw === "string" ? raw.trim() : "";
    if (code && code !== "VMCP_OK") return code;
  }
  for (const raw of candidates) {
    const code = typeof raw === "string" ? raw.trim() : "";
    if (code) return code;
  }
  return null;
}

export function isPromptUnsafe(code, message = "") {
  return code === "VMCP_PROMPT_UNSAFE" || String(message).includes("VMCP_PROMPT_UNSAFE");
}

export function isIndeterminateVgpuStatus(code = "", status = "") {
  const c = String(code || "").trim();
  const s = String(status || "").trim().toLowerCase();
  return s === "indeterminate"
    || UNDECIDED_VGPU_STATUS_CODES.has(c)
    || c === "VGPUMCP_INDETERMINATE"
    || c === "VIDEOMCP_INDETERMINATE"
    || c === "VIDEOMCP_TIMEOUT"
    || c.endsWith("_UNKNOWN")
    || c.endsWith("_UNDECIDED");
}

export function isIndeterminateCode(code = "", status = "") {
  return isIndeterminateVgpuStatus(code, status);
}

/**
 * Normalizes a raw vgpumcp `video_job_status` response so every poll loop exits immediately
 * whenever `data.final === true`, `phase === "settled"`, or a terminal `outcome` is reported.
 */
export function interpretVideoJobStatus(statusResult) {
  const data = statusResult?.data && typeof statusResult.data === "object" ? statusResult.data : {};
  const rawResult = data.result;
  const receipt = rawResult && typeof rawResult === "object" ? rawResult : null;
  const receiptData = receipt?.data && typeof receipt.data === "object" ? receipt.data : {};

  const topStatus = statusResult?.status != null ? String(statusResult.status).trim().toLowerCase() : null;
  const phase = String(data.phase || receipt?.phase || "").trim().toLowerCase() || null;
  const dataOutcome = data.outcome != null ? String(data.outcome).trim().toLowerCase() : null;
  const receiptOutcome = receipt?.outcome != null ? String(receipt.outcome).trim().toLowerCase() : null;
  const receiptStatus = typeof rawResult === "string"
    ? rawResult.trim().toLowerCase()
    : (receipt?.status != null ? String(receipt.status).trim().toLowerCase() : null);

  const code = pickMeaningfulVgpuCode(
    receipt?.code,
    receipt?.error_code,
    data.code,
    data.error_code,
    statusResult?.code,
    statusResult?.error_code,
  );
  const message = [receipt?.message, data.message, statusResult?.message]
    .find((m) => typeof m === "string" && m.trim()) || null;
  const teardownCode = receiptData?.teardown?.code ?? data?.teardown?.code ?? null;

  const isFinal = data.final === true;
  const isSettled = phase === "settled";
  const hasUndecidedCode = UNDECIDED_VGPU_STATUS_CODES.has(statusResult?.code)
    || UNDECIDED_VGPU_STATUS_CODES.has(receipt?.code)
    || UNDECIDED_VGPU_STATUS_CODES.has(data?.code)
    || UNDECIDED_VGPU_STATUS_CODES.has(data?.error_code);

  const explicitIndeterminate = topStatus === "indeterminate"
    || dataOutcome === "indeterminate"
    || receiptOutcome === "indeterminate"
    || receiptStatus === "indeterminate"
    || hasUndecidedCode
    || isIndeterminateVgpuStatus(code, "");

  const failedOutcome = [receiptStatus, receiptOutcome, dataOutcome, topStatus]
    .find((s) => s && FAILED_VGPU_JOB_OUTCOMES.has(s)) || null;
  const okOutcome = [receiptStatus, receiptOutcome, dataOutcome]
    .find((s) => s && OK_VGPU_JOB_OUTCOMES.has(s)) || null;
  const rawNonTerminalOutcome = dataOutcome || receiptOutcome || receiptStatus || null;

  if (explicitIndeterminate) {
    return {
      terminal: true,
      ok: false,
      indeterminate: true,
      outcome: "indeterminate",
      phase,
      code,
      message,
      teardownCode,
      isFinal,
      isSettled,
      receipt,
      receiptStatus,
    };
  }

  if (failedOutcome) {
    return {
      terminal: true,
      ok: false,
      indeterminate: false,
      outcome: failedOutcome,
      phase,
      code,
      message,
      teardownCode,
      isFinal,
      isSettled,
      receipt,
      receiptStatus,
    };
  }

  if (isFinal || isSettled || okOutcome || (topStatus && topStatus !== "ok")) {
    if (okOutcome && (!topStatus || topStatus === "ok")) {
      return {
        terminal: true,
        ok: true,
        indeterminate: false,
        outcome: okOutcome,
        phase,
        code,
        message,
        teardownCode,
        isFinal,
        isSettled,
        receipt,
        receiptStatus,
      };
    }
    const settledOutcome = rawNonTerminalOutcome || (topStatus && topStatus !== "ok" ? topStatus : null);
    return {
      terminal: true,
      ok: false,
      indeterminate: !settledOutcome || settledOutcome === "unknown",
      outcome: settledOutcome || "indeterminate",
      phase,
      code,
      message,
      teardownCode,
      isFinal,
      isSettled,
      receipt,
      receiptStatus,
    };
  }

  return {
    terminal: false,
    ok: false,
    indeterminate: false,
    outcome: rawNonTerminalOutcome,
    phase,
    code,
    message,
    teardownCode,
    isFinal,
    isSettled,
    receipt,
    receiptStatus,
  };
}

/**
 * Legacy adapter helper: `video_job_status` -> local job state.
 */
export function classifyStatus(result) {
  const interpreted = interpretVideoJobStatus(result);
  if (!interpreted.terminal) return { final: false, status: "running" };
  if (interpreted.indeterminate) return { final: false, status: "unknown" };
  if (interpreted.ok) {
    const receipt = result?.data?.result;
    if (!receipt || typeof receipt !== "object") return { final: false, status: "unknown" };
    return { final: true, status: "completed" };
  }
  if (interpreted.outcome && ["failed", "not-run", "empty", "cancelled", "canceled", "error", "rejected"].includes(interpreted.outcome)) {
    return { final: true, status: "failed" };
  }
  return { final: false, status: "unknown" };
}

/**
 * Exhaustive 5-way A4 outcome classifier (`ok` / `failed` / `empty` / `not-run` / `indeterminate`).
 */
export function classifyVgpuOutcome(input) {
  if (!input || typeof input !== "object") {
    return { outcome_class: "indeterminate", outcome_code: "VGPUMCP_INDETERMINATE", message: null };
  }

  if (input instanceof Error || input.details || (input.code && !input.status && !input.data)) {
    const errClass = String(input.details?.outcome_class || "").trim().toLowerCase();
    const errCode = String(input.code || input.details?.code || "").trim();
    if (isIndeterminateVgpuStatus(errCode, errClass)) {
      return {
        outcome_class: "indeterminate",
        outcome_code: errCode || "VGPUMCP_JOB_INDETERMINATE",
        message: input.message || null,
      };
    }
    if (errClass === "empty" || errCode === "VMCP_WARM_EMPTY") {
      return { outcome_class: "empty", outcome_code: errCode || "VMCP_WARM_EMPTY", message: input.message || null };
    }
    if (
      errClass === "not-run"
      || errCode === "VGPUMCP_NOT_CONFIGURED"
      || errCode === "VIDEO_RUN_DISABLED"
      || errCode === "VIDEOMCP_UNAVAILABLE"
      || input.details?.pre_s1 === true
    ) {
      return {
        outcome_class: "not-run",
        outcome_code: errCode || "VGPUMCP_NOT_CONFIGURED",
        message: input.message || null,
      };
    }
    return {
      outcome_class: "failed",
      outcome_code: errCode || "VGPUMCP_JOB_FAILED",
      message: input.message || null,
    };
  }

  // Status envelope / warm envelope
  const unwrapped = unwrapWarmToolEnvelope(input);
  const rawStatus = String(unwrapped?.status || "").trim().toLowerCase();
  const rawOutcome = String(unwrapped?.outcome || unwrapped?.data?.outcome || "").trim().toLowerCase();
  const rawCode = String(unwrapped?.code || unwrapped?.data?.code || "").trim();
  const rawMsg = unwrapped?.message || unwrapped?.data?.message || null;

  if (unwrapped?.data && (unwrapped.data.final !== undefined || unwrapped.data.result !== undefined || unwrapped.data.phase !== undefined)) {
    const interpreted = interpretVideoJobStatus(unwrapped);
    if (interpreted.indeterminate || !interpreted.terminal) {
      return {
        outcome_class: "indeterminate",
        outcome_code: interpreted.code || "VGPUMCP_JOB_INDETERMINATE",
        message: interpreted.message,
      };
    }
    if (interpreted.ok) {
      return {
        outcome_class: "ok",
        outcome_code: interpreted.code || "VMCP_OK",
        message: interpreted.message,
      };
    }
    if (interpreted.outcome === "empty") {
      return { outcome_class: "empty", outcome_code: interpreted.code || "VMCP_EMPTY", message: interpreted.message };
    }
    if (interpreted.outcome === "not-run") {
      return { outcome_class: "not-run", outcome_code: interpreted.code || "VMCP_NOT_RUN", message: interpreted.message };
    }
    return { outcome_class: "failed", outcome_code: interpreted.code || "VGPUMCP_JOB_FAILED", message: interpreted.message };
  }

  if (isIndeterminateVgpuStatus(rawCode, rawOutcome || rawStatus)) {
    return { outcome_class: "indeterminate", outcome_code: rawCode || "VGPUMCP_JOB_INDETERMINATE", message: rawMsg };
  }
  if (rawStatus === "empty" || rawOutcome === "empty") {
    return { outcome_class: "empty", outcome_code: rawCode || "VMCP_WARM_EMPTY", message: rawMsg };
  }
  if (rawStatus === "not-run" || rawOutcome === "not-run" || rawStatus === "unsupported" || rawCode === "VGPUMCP_NOT_CONFIGURED") {
    return { outcome_class: "not-run", outcome_code: rawCode || "VGPUMCP_NOT_CONFIGURED", message: rawMsg };
  }
  if (OK_VGPU_JOB_OUTCOMES.has(rawOutcome || rawStatus)) {
    return { outcome_class: "ok", outcome_code: rawCode || "VMCP_OK", message: rawMsg };
  }
  if (rawStatus === "error" || rawStatus === "failed" || rawOutcome === "failed") {
    return { outcome_class: "failed", outcome_code: rawCode || "VGPUMCP_JOB_FAILED", message: rawMsg };
  }
  return { outcome_class: "indeterminate", outcome_code: rawCode || "VGPUMCP_JOB_INDETERMINATE", message: rawMsg };
}

/** Non-secret rotation evidence a status/receipt exposes. */
export function pickRotationInfo(...sources) {
  const out = {};
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const key of ["charged_account_id", "account_id", "actual_shape", "shapes_tried", "shape_attempts", "gpu_hardware"]) {
      if (out[key] === undefined && source[key] !== undefined && source[key] !== null) out[key] = source[key];
    }
  }
  return Object.keys(out).length ? out : null;
}

export const WARM_RECEIPT_BOOLEAN_KEYS = Object.freeze([
  "warm_reused",
  "warm_retained",
  "prep_skipped",
  "teardown_deferred",
]);

export const WARM_RECEIPT_STRING_KEYS = Object.freeze([
  "warm_refusal_reason",
  "warm_lease_id",
  "warm_family",
  "runtime_id",
  "warm_idle_deadline",
  "warm_effective_stop_at",
]);

export const WARM_RECEIPT_NUMBER_KEYS = Object.freeze([
  "prep_seconds",
  "warm_queue_wait_ms",
]);

/** Extracts only non-secret warm-VM receipt fields from status/result/run_report payloads. */
export function extractWarmReceiptFields(...sources) {
  const out = {};
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const key of WARM_RECEIPT_BOOLEAN_KEYS) {
      if (out[key] === undefined && typeof source[key] === "boolean") out[key] = source[key];
    }
    for (const key of WARM_RECEIPT_STRING_KEYS) {
      if (out[key] === undefined && typeof source[key] === "string" && source[key].trim()) out[key] = source[key].trim();
    }
    for (const key of WARM_RECEIPT_NUMBER_KEYS) {
      if (out[key] === undefined && source[key] !== undefined && source[key] !== null && source[key] !== "") {
        const parsed = Number(source[key]);
        if (Number.isFinite(parsed)) out[key] = parsed;
      }
    }
  }
  return out;
}

const WARM_UNSUPPORTED_CODES = new Set([
  "-32601",
  "METHOD_NOT_FOUND",
  "UNKNOWN_TOOL",
  "TOOL_NOT_FOUND",
  "VMCP_TOOL_NOT_FOUND",
  "VGPUMCP_TOOL_NOT_FOUND",
  "VGPUMCP_WARM_UNSUPPORTED",
  "NOT_IMPLEMENTED",
  "UNSUPPORTED",
]);

export function isWarmUnsupportedError(codeOrErr, messageOverride = "") {
  const code = typeof codeOrErr === "object" && codeOrErr !== null
    ? String(codeOrErr.code || codeOrErr.details?.vmcp_code || codeOrErr.details?.rpc_error?.code || "")
    : String(codeOrErr || "");
  const message = messageOverride || (typeof codeOrErr === "object" && codeOrErr !== null ? String(codeOrErr.message || "") : "");
  const normalizedCode = code.trim().toUpperCase();
  if (WARM_UNSUPPORTED_CODES.has(normalizedCode)) return true;
  return /unknown\s+tool|tool\s+[^\s]+\s+not\s+found|method\s+not\s+found|not\s+implemented|unsupported\s+tool/i.test(message);
}

function sanitizeWarmRenewItem(item, resolveAccountLabel = null) {
  if (!item || typeof item !== "object") return null;
  const leaseId = typeof item.lease_id === "string" ? item.lease_id.trim() : "";
  if (!leaseId) return null;
  const accountId = typeof item.account_id === "string" ? item.account_id.trim().toLowerCase() : null;
  const accountLabel = typeof resolveAccountLabel === "function" && accountId ? resolveAccountLabel(accountId) : null;
  const out = { lease_id: leaseId };
  if (accountId) out.account_id = accountId;
  if (accountLabel) out.account_label = accountLabel;
  if (typeof item.warm_family === "string" && item.warm_family.trim()) out.warm_family = item.warm_family.trim();
  if (typeof item.runtime_id === "string" && item.runtime_id.trim()) out.runtime_id = item.runtime_id.trim();
  if (typeof item.state === "string" && item.state.trim()) out.state = item.state.trim();
  if (typeof item.idle_deadline === "string" && item.idle_deadline.trim()) out.idle_deadline = item.idle_deadline.trim();
  if (typeof item.effective_stop_at === "string" && item.effective_stop_at.trim()) out.effective_stop_at = item.effective_stop_at.trim();
  if (item.token_expires_at !== undefined && item.token_expires_at !== null && (typeof item.token_expires_at === "string" || Number.isFinite(Number(item.token_expires_at)))) {
    out.token_expires_at = item.token_expires_at;
  }
  if (item.idle_remaining_seconds !== undefined && item.idle_remaining_seconds !== null && Number.isFinite(Number(item.idle_remaining_seconds))) {
    out.idle_remaining_seconds = Number(item.idle_remaining_seconds);
  }
  return out;
}

function sanitizeWarmStopItem(item, resolveAccountLabel = null) {
  if (!item || typeof item !== "object") return null;
  const leaseId = typeof item.lease_id === "string" ? item.lease_id.trim() : "";
  if (!leaseId) return null;
  const accountId = typeof item.account_id === "string" ? item.account_id.trim().toLowerCase() : null;
  const accountLabel = typeof resolveAccountLabel === "function" && accountId ? resolveAccountLabel(accountId) : null;
  const out = { lease_id: leaseId };
  if (accountId) out.account_id = accountId;
  if (accountLabel) out.account_label = accountLabel;
  if (typeof item.warm_family === "string" && item.warm_family.trim()) out.warm_family = item.warm_family.trim();
  if (typeof item.runtime_id === "string" && item.runtime_id.trim()) out.runtime_id = item.runtime_id.trim();
  if (typeof item.teardown_status === "string" && item.teardown_status.trim()) out.teardown_status = item.teardown_status.trim();
  return out;
}

export function unwrapWarmToolEnvelope(res) {
  if (!res || typeof res !== "object") return res;
  if (res.structuredContent && typeof res.structuredContent === "object" && Object.keys(res.structuredContent).length > 0) {
    return res.structuredContent;
  }
  if (Array.isArray(res.content)) {
    const textItem = res.content.find((item) => typeof item?.text === "string" && item.text.trim());
    if (textItem) {
      try {
        return JSON.parse(textItem.text);
      } catch {
        return { status: res.isError ? "error" : "ok", message: textItem.text };
      }
    }
  }
  return res;
}

export function normalizeWarmRenewResult(rawRes, resolveAccountLabel = null) {
  const res = unwrapWarmToolEnvelope(rawRes);
  const rawStatus = String(res?.status || "").trim().toLowerCase();
  const code = typeof res?.code === "string" && res.code.trim() ? res.code.trim() : null;
  const message = typeof res?.message === "string" && res.message.trim() ? res.message.trim() : undefined;
  if (rawStatus === "error" || (rawStatus && rawStatus !== "ok" && rawStatus !== "empty")) {
    if (isWarmUnsupportedError(code, message)) {
      return { status: "unsupported", outcome_class: "not-run", code: code || "VGPUMCP_WARM_UNSUPPORTED", ...(message ? { message } : {}), renewed: [] };
    }
    return { status: "error", outcome_class: "failed", code: code || "VGPUMCP_WARM_RENEW_FAILED", ...(message ? { message } : {}), renewed: [] };
  }
  const rawList = Array.isArray(res?.renewed) ? res.renewed : (Array.isArray(res?.data?.renewed) ? res.data.renewed : []);
  const renewed = rawList.map((item) => sanitizeWarmRenewItem(item, resolveAccountLabel)).filter(Boolean);
  if (rawStatus === "empty" || !renewed.length) {
    return { status: "empty", outcome_class: "empty", code: code || "VMCP_WARM_EMPTY", renewed: [] };
  }
  return { status: "ok", outcome_class: "ok", code: code || "VMCP_OK", renewed };
}

export function normalizeWarmStopResult(rawRes, resolveAccountLabel = null) {
  const res = unwrapWarmToolEnvelope(rawRes);
  const rawStatus = String(res?.status || "").trim().toLowerCase();
  const code = typeof res?.code === "string" && res.code.trim() ? res.code.trim() : null;
  const message = typeof res?.message === "string" && res.message.trim() ? res.message.trim() : undefined;
  if (rawStatus === "error" || (rawStatus && rawStatus !== "ok" && rawStatus !== "empty")) {
    if (isWarmUnsupportedError(code, message)) {
      return { status: "unsupported", outcome_class: "not-run", code: code || "VGPUMCP_WARM_UNSUPPORTED", ...(message ? { message } : {}), stopped: [] };
    }
    return { status: "error", outcome_class: "failed", code: code || "VGPUMCP_WARM_STOP_FAILED", ...(message ? { message } : {}), stopped: [] };
  }
  const rawList = Array.isArray(res?.stopped) ? res.stopped : (Array.isArray(res?.data?.stopped) ? res.data.stopped : []);
  const stopped = rawList.map((item) => sanitizeWarmStopItem(item, resolveAccountLabel)).filter(Boolean);
  if (rawStatus === "empty" || !stopped.length) {
    return { status: "empty", outcome_class: "empty", code: code || "VMCP_WARM_EMPTY", stopped: [] };
  }
  return { status: "ok", outcome_class: "ok", code: code || "VMCP_OK", stopped };
}

export function normalizeWarmToolException(err, listKey = "renewed", fallbackCode = "VGPUMCP_WARM_FAILED") {
  const code = String(err?.code || err?.details?.vmcp_code || "").trim() || fallbackCode;
  const message = String(err?.message || "Warm tool call failed.").trim();
  if (isWarmUnsupportedError(err, message)) {
    return { status: "unsupported", outcome_class: "not-run", code: code || "VGPUMCP_WARM_UNSUPPORTED", message, [listKey]: [] };
  }
  return { status: "error", outcome_class: "failed", code, message, [listKey]: [] };
}

export function formatUserErrorMessage(error) {
  const code = error?.code || error?.details?.code || "";
  if (isPromptUnsafe(code, error?.message)) {
    return "提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)，請修改提示詞後再試。";
  }
  if (code === "VMCP_JOB_BUSY") {
    return "目前 GPU 忙碌中，請稍後再試。";
  }
  if (isIndeterminateCode(code, error?.details?.result_status || error?.details?.outcome_class || error?.details?.outcome)) {
    return "GPU 任務狀態未明 (indeterminate)，系統已停止自動重試以避免重複計費，請聯繫管理員確認。";
  }
  if (code === "VGPUMCP_ALL_ACCOUNTS_EXHAUSTED") {
    return "目前所有 GPU 帳號額度已達上限或暫時無法使用，請稍後再試。";
  }
  return error?.message || "vgpumcp 純文字生圖失敗，請稍後再試。";
}

export function normalizeResourcePayload(resourceResponse) {
  const first = Array.isArray(resourceResponse?.contents) ? resourceResponse.contents[0] : resourceResponse;
  if (!first || typeof first !== "object") {
    throw providerError("MCP resources/read returned no contents.", "VGPUMCP_ARTIFACT_EMPTY", 502);
  }
  const meta = first._meta || resourceResponse?._meta || {};
  let bytes = null;
  if (Buffer.isBuffer(first.bytes)) bytes = first.bytes;
  else if (typeof first.blob === "string") bytes = Buffer.from(first.blob, "base64");
  else if (typeof first.text === "string") bytes = Buffer.from(first.text, "utf8");
  return { first, meta, bytes };
}

export function verifyPngArtifact({ resourceResponse, resultJson = null, clipIndex = 1 }) {
  const { meta, bytes } = normalizeResourcePayload(resourceResponse);
  if (!bytes || !bytes.length) {
    throw providerError("Output PNG artifact is empty.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
  }
  if (!bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    throw providerError("Output artifact is not a valid PNG.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
  }
  const actualSha = createHash("sha256").update(bytes).digest("hex");
  const expectedBytes = meta.bytes !== undefined ? Number(meta.bytes) : null;
  const expectedSha = typeof meta.sha256 === "string" ? meta.sha256.trim().toLowerCase() : null;

  if (!Number.isInteger(expectedBytes) || expectedBytes <= 0 || bytes.length !== expectedBytes) {
    throw providerError(
      `Artifact byte-length mismatch (expected ${expectedBytes}, got ${bytes.length}).`,
      "VGPUMCP_ARTIFACT_VERIFICATION_FAILED",
      502,
    );
  }
  if (!expectedSha || !HEX64_RE.test(expectedSha) || actualSha !== expectedSha) {
    throw providerError("Artifact SHA-256 verification failed.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
  }

  if (resultJson && Array.isArray(resultJson.clips)) {
    const clipMeta = resultJson.clips.find((c) => Number(c?.index) === clipIndex) || resultJson.clips[clipIndex - 1];
    if (clipMeta?.sha256 && String(clipMeta.sha256).toLowerCase() !== actualSha) {
      throw providerError("Artifact SHA-256 differs from result.json.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
    }
    if (clipMeta?.bytes && Number(clipMeta.bytes) !== bytes.length) {
      throw providerError("Artifact bytes differ from result.json.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
    }
  }

  return { bytes, sha256: actualSha, bytesLength: bytes.length };
}

/**
 * Canonical A44 ComputeResultReceipt normalized across HTTP, Bun, and stdio transports.
 */
export function normalizeComputeReceipt({
  provider = "vgpumcp",
  backend = null,
  jobId = null,
  account = null,
  accountId = null,
  suppliedAccounts = [],
  rotated = false,
  rotation = null,
  warm = null,
  statusResult = null,
  resultJson = null,
  output = null,
  spendUnits = null,
  error = null,
} = {}) {
  const classified = error
    ? classifyVgpuOutcome(error)
    : statusResult
      ? classifyVgpuOutcome(statusResult)
      : output
        ? { outcome_class: "ok", outcome_code: "VMCP_OK", message: null }
        : { outcome_class: "indeterminate", outcome_code: "VGPUMCP_JOB_INDETERMINATE", message: null };
  const rawResult = statusResult?.data?.result;
  const rawReceipt = resultJson || (typeof rawResult === "object" ? rawResult : null);
  const receiptData = rawReceipt?.data && typeof rawReceipt.data === "object" ? rawReceipt.data : {};
  const resolvedRotation = rotation ?? pickRotationInfo(statusResult?.data, receiptData, rawReceipt, resultJson);
  const resolvedWarm = warm ?? extractWarmReceiptFields(
    resultJson,
    resultJson?.data,
    resultJson?.run_report,
    receiptData,
    rawReceipt,
    statusResult?.data,
    statusResult,
  );
  const spend = receiptData.spend?.data && typeof receiptData.spend.data === "object" ? receiptData.spend.data : null;
  const observedAtMs = Date.now();

  return {
    provider,
    backend,
    job_id: jobId,
    outcome_class: classified.outcome_class,
    outcome_code: classified.outcome_code,
    message: classified.message,
    observed_at_ms: observedAtMs,
    account,
    account_id: accountId,
    supplied_accounts: Array.isArray(suppliedAccounts) ? suppliedAccounts : [],
    rotated: Boolean(rotated),
    rotation: resolvedRotation,
    warm: Object.keys(resolvedWarm || {}).length ? resolvedWarm : {},
    gpu_hardware: resolvedRotation?.gpu_hardware ?? statusResult?.data?.gpu_hardware ?? null,
    spend_units: spendUnits ?? spend?.spent_units ?? 0,
    output,
    raw_receipt: rawReceipt,
  };
}
