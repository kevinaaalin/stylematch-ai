// Shared vgpumcp account selection for every www -> vgpumcp path (txt2img HTTP provider, videomcp stdio adapter).
// WO stylematch-vgpumcp-multi-account-unpinned-20261124: supply up to N accounts per job, unpinned, so the vgpumcp
// server may rotate to the next idle supplied account after every GPU shape fails capacity (delegated.ts:657-686).
// Jobs stay strictly serial; only the credential set per job changes.

export const DEFAULT_VGPU_ACCOUNT_PRIORITY = Object.freeze([
  "kinmencabin",
  "braworm",
  "bigdatadog",
  "fraworm",
  "jewery-101",
  "buyao2014",
  "raw.sob.com.tw",
  "yeatsluo",
]);

export const BLOCKED_VGPU_ACCOUNT_LABELS = new Set(["miatlab.api"]);

// Canonical vgpumcp account ids: sha256("https://accounts.google.com\n" + Google subject) (vgpumcp token-source.ts:55).
// All 8 configured accounts (including buyao2014 verified via `vgpumcp-client status`) can still be overridden via VGPU_TXT2IMG_ACCOUNT_IDS_JSON.
export const DEFAULT_CANONICAL_ACCOUNT_IDS = Object.freeze({
  kinmencabin: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3",
  braworm: "680d5a072d270f80751e6b5f6ac2808450b0b6b6f05c0dadf355d8dad32cb0d0",
  bigdatadog: "bafdc89819d5cf708be3718bdbc85f3d06817ca138cb4bc5dc2a717dd2c7d007",
  fraworm: "9c95f43294ffed5b7beba4dc01b6b7cb9d20e0d3cf5e8203a7f147dec4dfda1d",
  "jewery-101": "a1ff530baf44b87bd632c5aea57a1663e784389e36de6d0b991cd3e4f75e3a82",
  buyao2014: "050039ee22d22544a3e69caca702e4f03523f909dbf98917ccc23fe57c31e83c",
  "raw.sob.com.tw": "40a197a403266eacc410040cc8c48fb433c199a17f445e57489ea2db736e0534",
  yeatsluo: "766ca0e6704451857e856cd6e09dfdb92a66449831179d0ee16dc44cb0de1cbf",
});

function parseIdOverride(raw) {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Maps a 64-hex account_id from a receipt back to the supplied label that owns it (null when unknown). */
export function labelForAccountId(accountId, labels = [], idsOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON) {
  const id = String(accountId || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(id)) return null;
  const map = { ...DEFAULT_CANONICAL_ACCOUNT_IDS, ...parseIdOverride(idsOverride) };
  for (const label of labels) {
    const entry = Object.entries(map).find(([key]) => key.toLowerCase() === String(label).toLowerCase());
    if (entry && String(entry[1]).toLowerCase() === id) return label;
  }
  return null;
}
export const MAX_ACCOUNTS_PER_JOB_ENV = "STYLEMATCH_VGPU_MAX_ACCOUNTS_PER_JOB";
export const DEFAULT_MAX_ACCOUNTS_PER_JOB = 8;
// vgpumcp-client selectAccounts() / server parseCredentials() accept at most 16 accounts per request.
export const MAX_ACCOUNTS_PER_JOB_LIMIT = 16;

// vgpumcp-client stdio start-up refusals that name one account (src/client/token-source.ts). The shim refreshes every
// selected account before serving, so one of these kills the whole client before any consent or job exists.
export const STARTUP_ACCOUNT_ERROR_CODES = new Set([
  "VGPU_CLIENT_ACCOUNT_UNKNOWN",
  "VGPU_CLIENT_CREDENTIAL_UNREADABLE",
  "VGPU_CLIENT_CREDENTIAL_EXPOSED",
  "VGPU_CLIENT_CREDENTIAL_UNSUPPORTED",
  "VGPU_CLIENT_REFRESH_FAILED",
  "VGPU_CLIENT_IDENTITY_FAILED",
]);

export function resolveMaxAccountsPerJob(raw = process.env[MAX_ACCOUNTS_PER_JOB_ENV]) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return DEFAULT_MAX_ACCOUNTS_PER_JOB;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_MAX_ACCOUNTS_PER_JOB;
  return Math.min(MAX_ACCOUNTS_PER_JOB_LIMIT, parsed);
}

/** Ordered, de-duplicated, blocked-label-free account list from a comma list (falls back to the default priority). */
export function normalizeAccountPriority(raw, fallback = DEFAULT_VGPU_ACCOUNT_PRIORITY) {
  const input = Array.isArray(raw)
    ? raw
    : typeof raw === "string" && raw.trim()
      ? raw.split(",")
      : [...fallback];
  const seen = new Set();
  const out = [];
  for (const item of input) {
    const name = String(item || "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (BLOCKED_VGPU_ACCOUNT_LABELS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** The first `max` accounts in priority order that are not excluded. No busy signal exists client-side: plain order. */
export function selectJobAccounts(priority, { max = DEFAULT_MAX_ACCOUNTS_PER_JOB, exclude = [] } = {}) {
  const excluded = new Set([...exclude].map((item) => String(item).toLowerCase()));
  return normalizeAccountPriority(priority, []).filter((name) => !excluded.has(name.toLowerCase())).slice(0, Math.max(1, max));
}

/** Consecutive priority-ordered groups of at most `max` accounts; group N+1 is only used after a pre-S1 refusal. */
export function partitionAccountGroups(priority, max = DEFAULT_MAX_ACCOUNTS_PER_JOB) {
  const list = normalizeAccountPriority(priority, []);
  const size = Math.max(1, max);
  const groups = [];
  for (let index = 0; index < list.length; index += size) groups.push(list.slice(index, index + size));
  return groups;
}

export function accountGroupKey(labels) {
  return labels.map((label) => String(label).trim()).filter(Boolean).join(",");
}

export function parseAccountGroupKey(key) {
  return String(key || "").split(",").map((label) => label.trim()).filter(Boolean);
}

/** `--account A --account B ...` (vgpumcp-client cli.ts:155, parseArgs multiple: true). Never an account pin. */
export function accountArgv(labels) {
  return labels.flatMap((label) => ["--account", label]);
}

/** Parses the per-account start-up refusal the client prints as `<CODE>: account <label>: ...`. */
export function parseStartupAccountFailure(stderr = "") {
  const text = String(stderr || "");
  for (const match of text.matchAll(/\b(VGPU_CLIENT_[A-Z_]+):\s*account\s+([^\s:]+)/g)) {
    if (STARTUP_ACCOUNT_ERROR_CODES.has(match[1])) return { code: match[1], account: match[2] };
  }
  return null;
}

/** Non-secret rotation evidence a status/receipt exposes (vgpumcp server/tools.ts runJob, colab/pipeline.ts). */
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

export const OK_VGPU_JOB_OUTCOMES = new Set(["ok", "completed", "succeeded"]);
export const FAILED_VGPU_JOB_OUTCOMES = new Set(["failed", "not-run", "empty", "cancelled", "canceled", "error", "rejected"]);
export const TERMINAL_VGPU_JOB_OUTCOMES = new Set([...OK_VGPU_JOB_OUTCOMES, ...FAILED_VGPU_JOB_OUTCOMES, "indeterminate"]);
export const UNDECIDED_VGPU_STATUS_CODES = new Set(["VMCP_STATE_STALE", "VMCP_RESULT_RECEIPT_UNREADABLE"]);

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

export function isIndeterminateVgpuStatus(code = "", status = "") {
  const c = String(code || "").trim();
  const s = String(status || "").trim().toLowerCase();
  return s === "indeterminate"
    || UNDECIDED_VGPU_STATUS_CODES.has(c)
    || c === "VGPUMCP_INDETERMINATE"
    || c.endsWith("_UNKNOWN")
    || c.endsWith("_UNDECIDED");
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

  // Indeterminate takes precedence over ok/failed so an undecided job never succeeds or auto-retries.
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
