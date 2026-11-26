export const OUTCOME_CLASSES = Object.freeze([
  "ok",
  "failed",
  "empty",
  "not-run",
  "indeterminate",
]);

export const OUTCOME_CODES = Object.freeze({
  A1_OK: "boundary_and_api_ok",
  A1_FAILED: "boundary_or_api_failed",
  A1_EMPTY: "api_empty_payload",
  A1_NOT_RUN: "guard_not_run_unmigrated",
  A2_OK: "outputs_loaded",
  A2_FAILED: "outputs_load_failed",
  A2_EMPTY: "outputs_inbox_empty",
  A2_NOT_RUN: "outputs_fetch_skipped_unauth",
  A3_OK: "console_action_settled",
  A3_FAILED: "console_action_failed",
  A3_EMPTY: "console_tab_empty",
  A3_NOT_RUN: "console_tab_lazy_idle",
  A4_OK: "generation_completed",
  A4_FAILED: "generation_failed",
  A4_EMPTY: "generation_history_empty",
  A4_NOT_RUN: "generation_submit_gated",
  A4_INDETERMINATE: "generation_polling_pending",
});

const OUTCOME_CLASS_SET = new Set(OUTCOME_CLASSES);
const MOJIBAKE_PATTERN = /\uFFFD|ï¿½|Ã|Â|æ|ç|嚙|銝|鈭|憭|蝣|閬|隞|餈/u;
const CJK_PATTERN = /[\u3400-\u9fff]/u;

/**
 * Return a readable Traditional Chinese message when available, otherwise use the fallback.
 */
export function readableTraditionalChineseError(value, fallback) {
  const message = typeof value === "string" ? value.trim() : "";
  if (!message) return fallback;
  const hasChinese = CJK_PATTERN.test(message);
  const hasEncodingArtifacts = MOJIBAKE_PATTERN.test(message);
  return hasChinese && !hasEncodingArtifacts ? message : fallback;
}

/**
 * Construct a discriminated 5-way frontend outcome record (`ok | failed | empty | not-run | indeterminate`).
 */
export function createOutcome({
  outcomeClass,
  code,
  module,
  data = null,
  message = null,
  updatedAtMs = null,
} = {}) {
  if (!OUTCOME_CLASS_SET.has(outcomeClass)) {
    throw new TypeError(`Invalid outcomeClass "${String(outcomeClass)}"; expected one of ${OUTCOME_CLASSES.join(", ")}`);
  }
  if (!code || typeof code !== "string") {
    throw new TypeError("Outcome requires a non-empty string code");
  }
  if (!module || typeof module !== "string") {
    throw new TypeError("Outcome requires a module identifier (e.g. A1, A2, A3, A4)");
  }

  let normalizedMessage = typeof message === "string" ? message.trim() || null : null;
  if (outcomeClass === "failed") {
    normalizedMessage = readableTraditionalChineseError(normalizedMessage, normalizedMessage || "操作失敗，請稍後再試。");
  }

  let normalizedUpdatedAtMs = null;
  if (outcomeClass === "indeterminate") {
    normalizedUpdatedAtMs = typeof updatedAtMs === "number" && Number.isFinite(updatedAtMs) ? updatedAtMs : Date.now();
  } else if (typeof updatedAtMs === "number" && Number.isFinite(updatedAtMs)) {
    normalizedUpdatedAtMs = updatedAtMs;
  }

  return Object.freeze({
    outcome_class: outcomeClass,
    code,
    module,
    message: normalizedMessage,
    updatedAtMs: normalizedUpdatedAtMs,
    data: data ?? null,
  });
}

/**
 * Construct a canonical Error object with HTTP status, backend code, payload data, and FrontendOutcome attached.
 */
export function createNormalizedApiError({
  status = 0,
  code = "",
  data = {},
  message = "",
  fallback = "請求失敗，請稍後再試。",
  module = "A1",
  outcomeCode = OUTCOME_CODES.A1_FAILED,
  enforceTraditionalChinese = false,
} = {}) {
  const rawMessage = message || data?.message || data?.error || fallback;
  const resolvedMessage = enforceTraditionalChinese
    ? readableTraditionalChineseError(rawMessage, fallback)
    : rawMessage || fallback;
  const error = new Error(resolvedMessage);
  error.status = status;
  if (code || data?.code) error.code = code || data.code;
  error.data = data;
  error.outcome = createOutcome({
    outcomeClass: "failed",
    code: outcomeCode,
    module,
    message: resolvedMessage,
  });
  return error;
}
