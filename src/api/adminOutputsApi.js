import {
  buildMemberHeaders,
  requestBlob,
  requestJson,
} from "./frontendApiFacade.js";
import {
  createOutcome,
  OUTCOME_CODES,
} from "../contracts/frontendOutcomeContracts.js";

const ADMIN_OUTPUT_PATH_PREFIX = "/api/v1/admin/outputs/";

/**
 * Fetch paged admin output records from `/api/v1/admin/outputs`.
 */
export async function listAdminOutputs(
  { kind = "", status = "", user = "", q = "", from = "", to = "", limit = 50, cursor = "" } = {},
  requestOptions = {},
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ kind, status, user, q, from, to, cursor })) {
    if (value) params.set(key, String(value));
  }
  if (limit) params.set("limit", String(limit));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`/api/v1/admin/outputs${qs}`, {
    headers: buildMemberHeaders({ includeContentType: false }),
    fallbackError: "載入產出紀錄失敗",
    module: "A2",
    outcomeCode: OUTCOME_CODES.A2_FAILED,
    ...requestOptions,
  });
}

/**
 * Fetch admin output inbox rows and return a canonical 5-way FrontendOutcome.
 */
export async function listAdminOutputsOutcome(filters = {}, requestOptions = {}) {
  try {
    const data = await listAdminOutputs(filters, requestOptions);
    const items = Array.isArray(data?.items) ? data.items : [];
    return createOutcome({
      outcomeClass: items.length > 0 ? "ok" : "empty",
      code: items.length > 0 ? OUTCOME_CODES.A2_OK : OUTCOME_CODES.A2_EMPTY,
      module: "A2",
      data: { items, next_cursor: data?.next_cursor || null },
    });
  } catch (err) {
    return (
      err?.outcome ||
      createOutcome({
        outcomeClass: "failed",
        code: OUTCOME_CODES.A2_FAILED,
        module: "A2",
        message: err?.message || "載入產出紀錄失敗",
      })
    );
  }
}

/**
 * Fetch an authenticated admin output image or thumbnail as a Blob.
 */
export async function fetchAdminOutputBlob(path, requestOptions = {}) {
  const normalizedPath = String(path || "");
  if (!normalizedPath.startsWith(ADMIN_OUTPUT_PATH_PREFIX)) {
    throw new Error("圖片路徑不正確");
  }
  return requestBlob(normalizedPath, {
    headers: buildMemberHeaders({ includeContentType: false }),
    fallbackError: "圖片載入失敗",
    module: "A2",
    outcomeCode: OUTCOME_CODES.A2_FAILED,
    ...requestOptions,
  });
}

/**
 * Fetch an authenticated admin output image and return a browser object URL.
 */
export async function fetchAdminOutputBlobUrl(path, requestOptions = {}) {
  const blob = await fetchAdminOutputBlob(path, requestOptions);
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("目前環境不支援建立圖片預覽網址");
  }
  return URL.createObjectURL(blob);
}
