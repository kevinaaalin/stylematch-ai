export const PLAN_STORAGE_KEY = "stylematch_active_plan_v1";
export const PLAN_CHANGE_EVENT = "stylematch:plan-changed";

// Pricing ruling 2026-11-24 (display only). Server /api/v1/points/pricing `single_proposal` is authoritative
// for the single proposal amount; these are fallbacks for first paint.
export const SINGLE_PROPOSAL_PRICE_TWD = 999;
export const SINGLE_PROPOSAL_LIST_PRICE_TWD = 1999;

export function formatTwd(amount) {
  return `NT$ ${Number(amount || 0).toLocaleString("en-US")}`;
}

export function singleProposalPriceLabel(pricing) {
  const price = Number(pricing?.price_twd) || SINGLE_PROPOSAL_PRICE_TWD;
  return `${formatTwd(price)}／次`;
}

export function singleProposalListPriceLabel(pricing) {
  const price = Number(pricing?.price_twd) || SINGLE_PROPOSAL_PRICE_TWD;
  const list = Number(pricing?.list_price_twd) || SINGLE_PROPOSAL_LIST_PRICE_TWD;
  return list > price ? formatTwd(list) : "";
}

export const PLANS = [
  { id: "free", name: "免費體驗", price: "免費", audience: "屋主", isBusiness: false },
  { id: "single", name: "單次提案", price: `${formatTwd(SINGLE_PROPOSAL_PRICE_TWD)}／次`, audience: "屋主", isBusiness: false },
  { id: "pro", name: "商業方案 Pro", price: "NT$ 999 / 月", audience: "個人設計師與工作室", isBusiness: true },
  { id: "business", name: "商業方案 Team", price: "NT$ 2,999 / 月", audience: "設計公司與團隊", isBusiness: true },
];

export function readActivePlan() {
  if (typeof window === "undefined") return "free";
  try {
    return window.localStorage.getItem(PLAN_STORAGE_KEY) || "free";
  } catch {
    return "free";
  }
}

export function setActivePlan(planId) {
  const resolved = PLANS.some((plan) => plan.id === planId) ? planId : "free";
  try {
    window.localStorage.setItem(PLAN_STORAGE_KEY, resolved);
  } catch {
    // The current page can still react even when persistent storage is unavailable.
  }
  window.dispatchEvent(new CustomEvent(PLAN_CHANGE_EVENT, { detail: { planId: resolved } }));
  return resolved;
}

export function isBusinessPlan(planId = readActivePlan()) {
  return PLANS.some((plan) => plan.id === planId && plan.isBusiness);
}

export function requireBusinessPlan(featureName = "扣點功能") {
  if (!isBusinessPlan()) {
    throw new Error(`${featureName}僅提供商業方案使用，請先升級至商業方案 Pro 或 Team。`);
  }
}

