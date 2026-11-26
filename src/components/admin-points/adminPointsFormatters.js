export const TX_TYPE_LABELS = {
  admin_topup: { label: "管理員儲值", badgeClass: "bg-emerald-100 text-emerald-800" },
  admin_adjust: { label: "點數調整", badgeClass: "bg-amber-100 text-amber-800" },
  feature_spend: { label: "功能消費", badgeClass: "bg-stone-100 text-stone-800" },
  spend: { label: "功能消費", badgeClass: "bg-stone-100 text-stone-800" },
  feature_refund: { label: "失敗退點", badgeClass: "bg-sky-100 text-sky-800" },
  signup_bonus: { label: "註冊贈點", badgeClass: "bg-purple-100 text-purple-800" },
  first_login_bonus: { label: "首登贈點", badgeClass: "bg-teal-100 text-teal-800" },
};

export const FEATURE_LABELS = {
  ai_txt2img: "純文字文生圖 / StyleMix",
  ai_img2img: "參考圖生圖 / 平面圖視覺化",
  ai_restyle: "實景照片改風格",
  ai_staging: "空屋虛擬佈置",
  ai_direction_fill: "補生成四方向參考圖",
  ai_panorama_360: "360° 環景草案拼接",
  proposal_draft: "設計提案草稿",
  style_test_free: "免費風格測驗參考圖",
  style_test_reference: "風格測驗參考圖",
};

export const BONUS_STATUS_META = {
  granted: { label: "已領首登 100 點", badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
  blocked_ip_cap: { label: "同 IP 達上限未自動贈點", badgeClass: "bg-amber-50 text-amber-800 border border-amber-300" },
  not_claimed: { label: "尚未領首登", badgeClass: "bg-stone-100 text-stone-600 border border-stone-200" },
  already_claimed: { label: "已領首登 100 點", badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
};

export const IP_EVENT_LABELS = {
  login: "帳號登入",
  login_password: "帳號密碼登入",
  login_google: "Google 登入",
  register: "會員註冊",
  verify_email: "信箱驗證",
  google_login: "Google 登入",
  google_exchange: "Google 重新導向登入",
  first_login_bonus: "首登贈點檢查",
  first_login_bonus_granted: "首登贈點成功",
  first_login_bonus_blocked: "首登贈點遭 IP 上限攔截",
  first_login_bonus_blocked_ip_cap: "首登贈點遭 IP 上限攔截",
  multi_account_ip_flagged: "同 IP 多帳號警示",
  ip_cap_blocked: "IP 上限攔截",
};

export const TIER_OPTIONS = [
  { value: "free", label: "free (一般會員)" },
  { value: "single", label: "single (單次提案)" },
  { value: "pro", label: "pro (商業 Pro)" },
  { value: "business", label: "business (商業 Team)" },
  { value: "certified_member", label: "certified_member" },
  { value: "dealer", label: "dealer" },
  { value: "headquarter", label: "headquarter (總部管理)" },
];

export const ROLE_OPTIONS = TIER_OPTIONS;

export const GRANT_EXPIRY_STATUS_LABELS = {
  scheduled: "待到期",
  expired: "已到期",
  cancelled: "已取消",
};

/** Format an integer with zh-TW grouping. */
export function fmtInt(value) {
  return Number(value ?? 0).toLocaleString("zh-TW");
}

/** Format a floating-point number with fixed decimals. */
export function fmtNum(value, decimals = 2) {
  const num = Number(value ?? 0);
  return Number.isFinite(num)
    ? num.toLocaleString("zh-TW", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : "0";
}

/** Format an ISO timestamp in zh-TW locale, returning `-` when absent. */
export function fmtDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("zh-TW");
}

/** Format an ISO date string as `YYYY/MM/DD` (or Taipei date fallback). */
export function fmtDateOnly(value, fallback = "2026/12/31") {
  if (!value || typeof value !== "string") return fallback;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}/${match[2]}/${match[3]}`;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" });
}

/** Format a grant expiry row's tier transition summary. */
export function formatGrantExpiryTierRevert(item) {
  if (!item?.revert_tier_to) return "-";
  const suffix = item.status === "expired" ? (item.reverted_tier ? "（已回復）" : "（略過）") : "";
  return `${item.granted_tier || "-"} → ${item.revert_tier_to}${suffix}`;
}
