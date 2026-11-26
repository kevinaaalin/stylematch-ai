import {
  API_ORIGIN,
  localDevelopmentToken,
  memberAuthHeaders,
  notifyMemberGate,
} from "../lib/deploymentConfig.js";
import {
  createNormalizedApiError,
  OUTCOME_CODES,
} from "../contracts/frontendOutcomeContracts.js";

export { API_ORIGIN, memberAuthHeaders, notifyMemberGate };
export const API_BASE = `${API_ORIGIN}/api/v1`;

/**
 * Resolve a relative API endpoint or `/api/...` path against `API_ORIGIN` unless `sameOrigin` is requested.
 */
export function resolveApiUrl(endpoint, { sameOrigin = false } = {}) {
  const value = String(endpoint || "");
  if (sameOrigin || /^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/")) return `${API_ORIGIN}${value}`;
  return `${API_BASE}/${value.replace(/^\/+/, "")}`;
}

/**
 * Build member Bearer auth headers with optional JSON Content-Type and Idempotency-Key.
 */
export function buildMemberHeaders({
  includeContentType = true,
  idempotencyKey = "",
  extraHeaders = {},
} = {}) {
  return {
    ...(includeContentType ? { "Content-Type": "application/json" } : {}),
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    ...memberAuthHeaders(),
    ...extraHeaders,
  };
}

/**
 * Build StyleMatch governance + auth headers (dev token on loopback if available + member Bearer).
 */
export function buildStylematchHeaders({
  idempotencyKey = "",
  purpose = "stylematch_frontend_request",
  caseAuthorization = "*",
  consentRef = "consent_local_trial",
  caseRole = "owner",
  serverRole = "headquarter",
  includeDevToken = true,
  includeMemberAuth = true,
  includeContentType = true,
  extraHeaders = {},
} = {}) {
  let devToken = "";
  if (includeDevToken) {
    try {
      devToken = localDevelopmentToken();
    } catch {
      devToken = "";
    }
  }
  return {
    ...(includeContentType ? { "Content-Type": "application/json" } : {}),
    ...(devToken ? { Authorization: `Bearer ${devToken}` } : {}),
    ...(includeMemberAuth ? memberAuthHeaders() : {}),
    "X-Tenant-Id": "tenant_local_tigi",
    "X-Organization-Id": "org_local_headquarter",
    "X-Purpose": purpose,
    "X-Consent-Ref": consentRef,
    "X-Trace-Id": `tr_stylematch_${Date.now()}`,
    "X-Server-Role": serverRole,
    "X-Case-Role": caseRole,
    "X-Case-Authorization": caseAuthorization,
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    ...extraHeaders,
  };
}

function resolveSignal(signal, timeoutMs) {
  if (!timeoutMs && !signal) return undefined;
  const timeoutSignal =
    typeof timeoutMs === "number" && timeoutMs > 0 && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  if (signal && timeoutSignal && typeof AbortSignal.any === "function") {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  return signal || timeoutSignal;
}

/**
 * Shared JSON request transport with gate notification and normalized Error / outcome handling.
 */
export async function requestJson(
  endpoint,
  {
    method = "GET",
    headers = {},
    body,
    signal,
    timeoutMs,
    fallbackError = "請求失敗",
    module = "A1",
    outcomeCode = OUTCOME_CODES.A1_FAILED,
    notifyGate = true,
    enforceTraditionalChinese = false,
    fetchImpl,
  } = {},
) {
  const fetcher = fetchImpl || globalThis.fetch;
  if (typeof fetcher !== "function") {
    throw createNormalizedApiError({
      message: "目前環境未提供 fetch 連線介面",
      fallback: fallbackError,
      module,
      outcomeCode,
      enforceTraditionalChinese,
    });
  }

  const init = {
    method,
    headers,
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  };
  const resolvedSignal = resolveSignal(signal, timeoutMs);
  if (resolvedSignal) init.signal = resolvedSignal;

  const response = await fetcher(resolveApiUrl(endpoint), init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (notifyGate && data?.code) notifyMemberGate(data.code);
    throw createNormalizedApiError({
      status: response.status,
      code: data?.code || "",
      data,
      message: data?.message || data?.error || `${fallbackError} (${response.status})`,
      fallback: fallbackError,
      module,
      outcomeCode,
      enforceTraditionalChinese,
    });
  }
  return data;
}

/**
 * Convenience member-authenticated JSON request helper.
 */
export async function requestMemberJson(
  endpoint,
  {
    method = "GET",
    idempotencyKey = "",
    extraHeaders = {},
    ...rest
  } = {},
) {
  const includeContentType = method !== "GET" || rest.body !== undefined;
  return requestJson(endpoint, {
    method,
    headers: buildMemberHeaders({
      includeContentType,
      idempotencyKey: idempotencyKey || (method !== "GET" ? crypto.randomUUID() : ""),
      extraHeaders,
    }),
    ...rest,
  });
}

/**
 * Shared binary/blob request transport for authenticated images and paid file downloads.
 */
export async function requestBlob(
  endpoint,
  {
    headers = {},
    signal,
    timeoutMs = 30000,
    fallbackError = "檔案讀取失敗",
    module = "A1",
    outcomeCode = OUTCOME_CODES.A1_FAILED,
    notifyGate = true,
    enforceTraditionalChinese = false,
    sameOrigin = false,
    fetchImpl,
  } = {},
) {
  const fetcher = fetchImpl || globalThis.fetch;
  if (typeof fetcher !== "function") {
    throw createNormalizedApiError({
      message: "目前環境未提供 fetch 連線介面",
      fallback: fallbackError,
      module,
      outcomeCode,
      enforceTraditionalChinese,
    });
  }
  const init = { headers };
  const resolvedSignal = resolveSignal(signal, timeoutMs);
  if (resolvedSignal) init.signal = resolvedSignal;

  const response = await fetcher(resolveApiUrl(endpoint, { sameOrigin }), init);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (notifyGate && data?.code) notifyMemberGate(data.code);
    throw createNormalizedApiError({
      status: response.status,
      code: data?.code || "",
      data,
      message: data?.message || data?.error || `${fallbackError} (${response.status})`,
      fallback: fallbackError,
      module,
      outcomeCode,
      enforceTraditionalChinese,
    });
  }
  return response.blob();
}
