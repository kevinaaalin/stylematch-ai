import { requestMemberJson } from "./frontendApiFacade.js";
import { OUTCOME_CODES } from "../contracts/frontendOutcomeContracts.js";

const ADMIN_POINTS_OPTS = {
  module: "A3",
  outcomeCode: OUTCOME_CODES.A3_FAILED,
};

/**
 * List members matching optional search query `q`.
 */
export async function fetchAdminMembers(q = "", requestOptions = {}) {
  const qs = q ? `?q=${encodeURIComponent(q)}` : "";
  return requestMemberJson(`/api/v1/admin/members${qs}`, {
    fallbackError: "載入會員點數資料失敗",
    ...ADMIN_POINTS_OPTS,
    ...requestOptions,
  });
}

/**
 * List point ledger transactions filtered by optional `userId` and `txType`.
 */
export async function fetchAdminPointTransactions(
  { userId = "", txType = "", limit = 120 } = {},
  requestOptions = {},
) {
  const params = new URLSearchParams();
  if (userId) params.set("user_id", userId);
  if (txType) params.set("tx_type", txType);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return requestMemberJson(`/api/v1/admin/points/transactions${qs}`, {
    fallbackError: "載入點數異動紀錄失敗",
    ...ADMIN_POINTS_OPTS,
    ...requestOptions,
  });
}

/**
 * Load initial members summary + directory + point ledger transactions in parallel.
 */
export async function fetchAdminConsoleData(
  { q = "", txType = "", txLimit = 120 } = {},
  requestOptions = {},
) {
  const [memberRes, txRes] = await Promise.all([
    fetchAdminMembers(q, requestOptions),
    fetchAdminPointTransactions({ txType, limit: txLimit }, requestOptions),
  ]);
  return {
    summary: memberRes?.summary || {},
    members: Array.isArray(memberRes?.members) ? memberRes.members : [],
    transactions: Array.isArray(txRes?.transactions) ? txRes.transactions : [],
  };
}

/**
 * Fetch Token & GPU usage cost analytics (`costs` lazy tab).
 */
export async function fetchUsageCosts({ limit = 100 } = {}, requestOptions = {}) {
  return requestMemberJson(`/api/v1/admin/usage-costs?limit=${encodeURIComponent(limit)}`, {
    fallbackError: "載入 Token 與運算成本報表失敗",
    ...ADMIN_POINTS_OPTS,
    ...requestOptions,
  });
}

/**
 * Fetch IP multi-account bonus cap & audit records (`ip-audit` lazy tab).
 */
export async function fetchIpAudit({ limit = 100 } = {}, requestOptions = {}) {
  return requestMemberJson(`/api/v1/admin/ip-audit?limit=${encodeURIComponent(limit)}`, {
    fallbackError: "載入 IP 多帳號控管與稽核資料失敗",
    ...ADMIN_POINTS_OPTS,
    ...requestOptions,
  });
}

/**
 * Fetch read-only test-period point grant expiry schedule.
 */
export async function fetchGrantExpiries(requestOptions = {}) {
  const data = await requestMemberJson("/api/v1/admin/point-grants/expiries", {
    fallbackError: "載入贈點到期設定失敗",
    ...ADMIN_POINTS_OPTS,
    ...requestOptions,
  });
  return {
    ...data,
    expiries: Array.isArray(data?.expiries) ? data.expiries : [],
  };
}

/**
 * Top up or adjust points for a specific member `userId`.
 */
export async function topupMemberById(userId, payload, requestOptions = {}) {
  return requestMemberJson(
    `/api/v1/admin/members/${encodeURIComponent(userId)}/points/topup`,
    {
      method: "POST",
      body: payload,
      fallbackError: "點數調整失敗",
      ...ADMIN_POINTS_OPTS,
      ...requestOptions,
    },
  );
}

/**
 * Top up or adjust points by member email.
 */
export async function topupMemberByEmail(payload, requestOptions = {}) {
  return requestMemberJson("/api/v1/admin/members/topup-by-email", {
    method: "POST",
    body: payload,
    fallbackError: "Email 儲值失敗",
    ...ADMIN_POINTS_OPTS,
    ...requestOptions,
  });
}

/**
 * Unified top-up dispatcher supporting either `userId` or `email`.
 */
export async function submitMemberTopup({ userId = "", email = "", amount, note = "" }, requestOptions = {}) {
  if (userId) {
    return topupMemberById(userId, { amount, note }, requestOptions);
  }
  return topupMemberByEmail({ email, amount, note }, requestOptions);
}

/**
 * Update member `role` or `plan_tier`.
 */
export async function updateMemberRole(userId, payload, requestOptions = {}) {
  return requestMemberJson(`/api/v1/admin/members/${encodeURIComponent(userId)}/role`, {
    method: "PUT",
    body: payload,
    fallbackError: "更新會員權限失敗",
    ...ADMIN_POINTS_OPTS,
    ...requestOptions,
  });
}
