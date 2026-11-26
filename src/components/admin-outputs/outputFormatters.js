export const DEFAULT_ADMIN_OUTPUTS_FILTERS = {
  kind: "",
  status: "completed",
  user: "",
  q: "",
  from: "",
  to: "",
};

export const FEATURE_LABELS = {
  ai_txt2img: "文生圖",
  ai_img2img: "參考圖生圖",
  ai_restyle: "空間彩現",
  ai_staging: "軟裝佈置",
  ai_panorama_360: "360° 環景",
  ai_direction_fill: "四方向補圖",
  style_test_free: "風格測驗",
  style_test_reference: "風格測驗",
  proposal_draft: "設計提案",
};

export const KIND_OPTIONS = [
  { value: "", label: "全部產出" },
  { value: "image_task", label: "AI 影像任務" },
  { value: "render", label: "彩現 / 軟裝" },
  ...Object.entries(FEATURE_LABELS)
    .filter(([key]) => key !== "style_test_reference" && key !== "proposal_draft")
    .map(([value, label]) => ({ value, label })),
];

export const STATUS_META = {
  completed: { label: "完成", dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  failed: { label: "失敗", dot: "bg-rose-500", badge: "bg-rose-50 text-rose-700 border-rose-200" },
  indeterminate: { label: "未定", dot: "bg-amber-500", badge: "bg-amber-50 text-amber-800 border-amber-200" },
  running: { label: "進行中", dot: "bg-sky-500", badge: "bg-sky-50 text-sky-700 border-sky-200" },
  other: { label: "其他", dot: "bg-stone-400", badge: "bg-stone-100 text-stone-700 border-stone-200" },
};

export const STATUS_OPTIONS = [
  { value: "", label: "全部狀態" },
  { value: "completed", label: "已完成" },
  { value: "failed", label: "失敗" },
  { value: "indeterminate", label: "未定" },
  { value: "running", label: "進行中" },
];

const taipeiFormat = new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Taipei",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Summarize charged, refunded, and net points for an admin output item. */
export function refundSummary(item) {
  const charged = Number(item?.points_charged || 0);
  const explicitAmt = item?.points_refunded_amount;
  const legacyNum = typeof item?.points_refunded === "number" ? item.points_refunded : 0;
  const refundedAmt = Number(explicitAmt ?? legacyNum) || 0;
  const refunded = item?.points_refunded === true || refundedAmt > 0;
  const net = item?.points_net != null ? Number(item.points_net) : Math.max(0, charged - refundedAmt);
  return { charged, refunded, refundedAmt, net };
}

/** Format an ISO timestamp in Asia/Taipei timezone. */
export function formatTaipei(iso) {
  const ms = Date.parse(iso || "");
  return Number.isFinite(ms) ? taipeiFormat.format(new Date(ms)) : "—";
}

/** Return a Traditional Chinese relative time label for timestamps within 7 days. */
export function relativeTime(iso) {
  const ms = Date.parse(iso || "");
  if (!Number.isFinite(ms)) return "";
  const diff = Math.max(0, Date.now() - ms) / 1000;
  if (diff < 60) return "剛剛";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分鐘前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小時前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  return "";
}

/** Resolve the display label for an output item's feature or purpose. */
export function featureLabel(item) {
  const purpose = String(item?.purpose || "");
  if (purpose.startsWith("stylemix")) return "StyleMix";
  if (item?.output_type === "floorplan_topdown" || purpose === "stylematch_floorplan_topdown") return "平面圖（正俯視）";
  if (item?.output_type === "floorplan_birdseye" || purpose === "stylematch_floorplan_birdseye") return "平面圖（鳥瞰）";
  if (item?.output_type === "floorplan_room_view" || purpose === "stylematch_floorplan_room_view") return "平面圖（視角）";
  if (purpose.startsWith("stylematch_floorplan")) return "平面圖";
  return FEATURE_LABELS[item?.feature_key] || item?.feature_key || "AI 產出";
}

/** Format the member display name with email/user_id fallbacks. */
export function senderName(member) {
  if (!member) return "未知會員";
  if (member.name) return member.name;
  if (member.email) return member.email.split("@")[0];
  return member.user_id || "未知會員";
}

/** Determine whether an output item represents a 360° equirectangular panorama. */
export function isPanorama360Item(item) {
  return Boolean(item && (item.feature_key === "ai_panorama_360" || item.output_type === "equirectangular_2_1"));
}

// Metadata comes from several backends; anything non-primitive is stringified so it can never be a React child object.
export function toDisplayText(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(toDisplayText).filter(Boolean).join(", ") || null;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// vgpumcp gpu_hardware is { devices: [{ name, vram_total_mib, driver_version }] } (vgpumcp colab/exec.ts parseGpuIdentity).
export function formatGpuHardware(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  const devices = Array.isArray(value?.devices) ? value.devices : Array.isArray(value) ? value : null;
  if (devices) {
    return (
      devices
        .map((d) =>
          typeof d === "string"
            ? d
            : [
                d?.name,
                d?.vram_total_mib ? `${d.vram_total_mib} MiB` : null,
                d?.driver_version ? `driver ${d.driver_version}` : null,
              ]
                .filter(Boolean)
                .join(" · "),
        )
        .filter(Boolean)
        .join("; ") || null
    );
  }
  return toDisplayText(value);
}
