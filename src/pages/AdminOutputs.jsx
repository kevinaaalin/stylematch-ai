import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Columns2, Compass, ExternalLink, Inbox, Loader2, RefreshCw, Search, ShieldAlert, ShieldCheck, X } from "lucide-react";
import AdminPanorama360Viewer from "@/components/AdminPanorama360Viewer";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/authContext";
import { getAdminOutputs, fetchAdminOutputImage } from "@/lib/structuredSpaceApi";
import { createPageUrl } from "@/utils";

const FEATURE_LABELS = {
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

const KIND_OPTIONS = [
  { value: "", label: "全部產出" },
  { value: "image_task", label: "AI 影像任務" },
  { value: "render", label: "彩現 / 軟裝" },
  ...Object.entries(FEATURE_LABELS).filter(([key]) => key !== "style_test_reference" && key !== "proposal_draft").map(([value, label]) => ({ value, label })),
];

const STATUS_META = {
  completed: { label: "完成", dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  failed: { label: "失敗", dot: "bg-rose-500", badge: "bg-rose-50 text-rose-700 border-rose-200" },
  indeterminate: { label: "未定", dot: "bg-amber-500", badge: "bg-amber-50 text-amber-800 border-amber-200" },
  running: { label: "進行中", dot: "bg-sky-500", badge: "bg-sky-50 text-sky-700 border-sky-200" },
  other: { label: "其他", dot: "bg-stone-400", badge: "bg-stone-100 text-stone-700 border-stone-200" },
};

const STATUS_OPTIONS = [
  { value: "", label: "全部狀態" },
  { value: "completed", label: "已完成" },
  { value: "failed", label: "失敗" },
  { value: "indeterminate", label: "未定" },
  { value: "running", label: "進行中" },
];

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

function readIsDesktop() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return Boolean(window.matchMedia(DESKTOP_MEDIA_QUERY)?.matches);
}

/** Tracks whether the viewport meets the desktop (`>= 1024px`) breakpoint; safe in SSR/Node tests. */
export function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(readIsDesktop);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia(DESKTOP_MEDIA_QUERY);
    if (!media) return undefined;
    const update = () => setIsDesktop(Boolean(media.matches));
    update();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    media.addListener?.(update);
    return () => media.removeListener?.(update);
  }, []);

  return isDesktop;
}

function scrollRowIntoContainer(container, rowEl) {
  if (!container || !rowEl) return;
  const containerRect = container.getBoundingClientRect();
  const rowRect = rowEl.getBoundingClientRect();
  if (rowRect.top < containerRect.top) {
    container.scrollTop -= containerRect.top - rowRect.top;
  } else if (rowRect.bottom > containerRect.bottom) {
    container.scrollTop += rowRect.bottom - containerRect.bottom;
  }
}

export const DEFAULT_ADMIN_OUTPUTS_FILTERS = { kind: "", status: "completed", user: "", q: "", from: "", to: "" };

export function refundSummary(item) {
  const charged = Number(item?.points_charged || 0);
  const explicitAmt = item?.points_refunded_amount;
  const legacyNum = typeof item?.points_refunded === "number" ? item.points_refunded : 0;
  const refundedAmt = Number(explicitAmt ?? legacyNum) || 0;
  const refunded = item?.points_refunded === true || refundedAmt > 0;
  const net = item?.points_net != null ? Number(item.points_net) : Math.max(0, charged - refundedAmt);
  return { charged, refunded, refundedAmt, net };
}

const taipeiFormat = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

function formatTaipei(iso) {
  const ms = Date.parse(iso || "");
  return Number.isFinite(ms) ? taipeiFormat.format(new Date(ms)) : "—";
}

function relativeTime(iso) {
  const ms = Date.parse(iso || "");
  if (!Number.isFinite(ms)) return "";
  const diff = Math.max(0, Date.now() - ms) / 1000;
  if (diff < 60) return "剛剛";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分鐘前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小時前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  return "";
}

export function featureLabel(item) {
  const purpose = String(item.purpose || "");
  if (purpose.startsWith("stylemix")) return "StyleMix";
  if (item.output_type === "floorplan_topdown" || purpose === "stylematch_floorplan_topdown") return "平面圖（正俯視）";
  if (item.output_type === "floorplan_birdseye" || purpose === "stylematch_floorplan_birdseye") return "平面圖（鳥瞰）";
  if (item.output_type === "floorplan_room_view" || purpose === "stylematch_floorplan_room_view") return "平面圖（視角）";
  if (purpose.startsWith("stylematch_floorplan")) return "平面圖";
  return FEATURE_LABELS[item.feature_key] || item.feature_key || "AI 產出";
}

function senderName(member) {
  if (!member) return "未知會員";
  if (member.name) return member.name;
  if (member.email) return member.email.split("@")[0];
  return member.user_id || "未知會員";
}

// Bound simultaneous admin image/thumbnail requests so 50 rows never stampede connections;
// expanded full-res panels jump to the front of the queue ahead of list thumbnails.
const MAX_IMAGE_FETCH_CONCURRENCY = 6;
let activeImageFetches = 0;
const imageFetchQueue = [];

function pumpImageFetchQueue() {
  while (activeImageFetches < MAX_IMAGE_FETCH_CONCURRENCY && imageFetchQueue.length > 0) {
    const next = imageFetchQueue.shift();
    if (next.cancelled) continue;
    activeImageFetches += 1;
    Promise.resolve()
      .then(() => next.run())
      .then(next.resolve, next.reject)
      .finally(() => {
        activeImageFetches -= 1;
        pumpImageFetchQueue();
      });
  }
}

function enqueueImageFetch(path, { priority = false } = {}) {
  let task;
  const promise = new Promise((resolve, reject) => {
    task = { cancelled: false, run: () => fetchAdminOutputImage(path), resolve, reject };
    if (priority) imageFetchQueue.unshift(task);
    else imageFetchQueue.push(task);
    pumpImageFetchQueue();
  });
  return {
    promise,
    cancel() { if (task) task.cancelled = true; },
  };
}

function loadPriorityAdminImage(path) {
  return enqueueImageFetch(path, { priority: true });
}

export function isPanorama360Item(item) {
  return Boolean(item && (item.feature_key === "ai_panorama_360" || item.output_type === "equirectangular_2_1"));
}

// Admin images need the bearer header, so they stream as blobs into object URLs (never public URLs).
// `lazy`: wait until the element scrolls into view before fetching.
function AuthImage({ path, alt, className, lazy = true }) {
  const holderRef = useRef(null);
  const [visible, setVisible] = useState(!lazy);
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (visible || !holderRef.current) return undefined;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return undefined; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(holderRef.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !path) return undefined;
    let revoked = false;
    let objectUrl = "";
    setSrc("");
    setError("");
    const job = enqueueImageFetch(path, { priority: !lazy });
    job.promise
      .then((url) => { if (revoked) URL.revokeObjectURL(url); else { objectUrl = url; setSrc(url); } })
      .catch((err) => { if (!revoked) setError(err.message || "圖片載入失敗"); });
    return () => { revoked = true; job.cancel(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [visible, path, lazy]);

  return (
    <div ref={holderRef} className={`flex items-center justify-center overflow-hidden bg-stone-100 ${className || ""}`}>
      {src ? <img src={src} alt={alt} loading={lazy ? "lazy" : "eager"} decoding="async" className="h-full w-full object-contain" /> : error ? <span className="px-1 text-center text-[10px] text-rose-600">{error}</span> : visible ? <Loader2 className="h-4 w-4 animate-spin text-stone-400" /> : null}
    </div>
  );
}

async function openImageInNewTab(path) {
  const tab = window.open("", "_blank");
  try {
    const url = await fetchAdminOutputImage(path);
    if (tab) tab.location.href = url; else window.location.href = url;
  } catch (err) {
    if (tab) tab.close();
    window.alert(err.message || "圖片開啟失敗");
  }
}

// vgpumcp gpu_hardware is { devices: [{ name, vram_total_mib, driver_version }] } (vgpumcp colab/exec.ts parseGpuIdentity).
export function formatGpuHardware(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  const devices = Array.isArray(value?.devices) ? value.devices : Array.isArray(value) ? value : null;
  if (devices) {
    return devices.map((d) => (typeof d === "string" ? d : [d?.name, d?.vram_total_mib ? `${d.vram_total_mib} MiB` : null, d?.driver_version ? `driver ${d.driver_version}` : null].filter(Boolean).join(" · "))).filter(Boolean).join("; ") || null;
  }
  return toDisplayText(value);
}

// Metadata comes from several backends; anything non-primitive is stringified so it can never be a React child object.
export function toDisplayText(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(toDisplayText).filter(Boolean).join(", ") || null;
  try { return JSON.stringify(value); } catch { return String(value); }
}

function MetaRow({ label, value: rawValue, mono = false }) {
  const value = toDisplayText(rawValue);
  if (value === null) return null;
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-2 border-b border-stone-100 py-1 text-xs last:border-0">
      <dt className="text-stone-500">{label}</dt>
      <dd className={`break-all text-stone-800 ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

function ImagePanel({ title, path, alt, compact = false }) {
  return (
    <figure className="space-y-1.5">
      <figcaption className="flex items-center justify-between text-xs font-semibold text-stone-600">
        <span>{title}</span>
        <IconTooltipButton
          variant="ghost"
          size="icon"
          onClick={() => openImageInNewTab(path)}
          label="開新分頁看原圖"
          className="h-7 w-7 text-amber-700 hover:bg-amber-50 hover:text-amber-800"
          icon={<ExternalLink className="h-3.5 w-3.5" />}
        />
      </figcaption>
      <AuthImage
        path={path}
        alt={alt}
        lazy={false}
        className={`w-full rounded-md border border-stone-200 ${compact ? "h-[24vh] min-h-[170px] max-h-[240px]" : "aspect-[4/3]"}`}
      />
    </figure>
  );
}

export function MessageBody({
  item,
  defaultShowDetails = false,
  compactDesktop = false,
  index = null,
  totalCount = null,
  onPrev = null,
  onNext = null,
  onClose = null,
  hasMore = false,
  loadingMore = false,
  onLoadMore = null,
}) {
  const p = item.provider || {};
  const isPanorama = isPanorama360Item(item);
  const { charged, refunded, refundedAmt, net } = refundSummary(item);
  const renderDiag = item.render_diagnostics && typeof item.render_diagnostics === "object" ? item.render_diagnostics : null;
  const [showDetails, setShowDetails] = useState(defaultShowDetails);
  const [panoramaMode, setPanoramaMode] = useState(() => (isPanorama && item.image_url ? "360" : "flat"));

  useEffect(() => {
    setPanoramaMode(isPanorama && item.image_url ? "360" : "flat");
  }, [item.id, item.kind, isPanorama, item.image_url]);

  const images = [];
  if (item.before_image_url) images.push({ title: "原始照片（Before）", path: item.before_image_url });
  if (item.image_url) images.push({ title: item.before_image_url ? "產出（After）" : "產出圖片", path: item.image_url });

  const showNav = index !== null && totalCount !== null && totalCount > 0;
  const hasPrev = showNav && index > 0 && typeof onPrev === "function";
  const hasNext = showNav && index < totalCount - 1 && typeof onNext === "function";
  const showHeaderBar = showNav || typeof onClose === "function";

  return (
    <div
      data-testid="admin-output-message-body"
      className={compactDesktop ? "space-y-2.5 bg-white px-4 py-3 sm:px-5" : "space-y-4 border-t border-stone-200 bg-white px-4 py-4 sm:px-6"}
    >
      {showHeaderBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-stone-200 bg-stone-50 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
            <span className="font-semibold text-stone-900">{featureLabel(item)}</span>
            <span className="text-stone-400">·</span>
            <span>{senderName(item.member)}</span>
            {item.case_code && <span className="font-mono text-stone-500">· {item.case_code}</span>}
            {item.created_at && (
              <>
                <span className="text-stone-400">·</span>
                <span className="text-stone-500">{formatTaipei(item.created_at)}</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {showNav && (
              <>
                <span className="mr-1 font-mono text-xs text-stone-500" data-testid="admin-output-position">
                  第 {index + 1} / {totalCount} 則
                </span>
                <IconTooltipButton
                  variant="outline"
                  size="icon"
                  className="h-7 w-7"
                  onClick={onPrev}
                  disabled={!hasPrev}
                  label="上一則"
                  shortcut="←"
                  icon={<ChevronLeft className="h-4 w-4" />}
                />
                <IconTooltipButton
                  variant="outline"
                  size="icon"
                  className="h-7 w-7"
                  onClick={onNext}
                  disabled={!hasNext}
                  label="下一則"
                  shortcut="→"
                  icon={<ChevronRight className="h-4 w-4" />}
                />
                {!hasNext && hasMore && typeof onLoadMore === "function" && (
                  <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={onLoadMore} disabled={loadingMore}>
                    {loadingMore && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}載入更多
                  </Button>
                )}
              </>
            )}
            {typeof onClose === "function" && (
              <IconTooltipButton
                variant="outline"
                size="icon"
                className="h-7 w-7 text-stone-700 hover:bg-stone-100"
                onClick={onClose}
                label="收合預覽"
                shortcut="Esc"
                data-testid="admin-outputs-close-preview"
                icon={<X className="h-4 w-4" />}
              />
            )}
          </div>
        </div>
      )}

      {isPanorama && item.image_url ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100 p-0.5" role="group" aria-label="環景檢視模式">
              <IconTooltipButton
                variant="ghost"
                size="icon"
                aria-pressed={panoramaMode === "360"}
                onClick={() => setPanoramaMode("360")}
                label="360° 環景檢視"
                className={`h-7 w-7 rounded-md transition ${
                  panoramaMode === "360" ? "bg-white text-stone-900 shadow-sm hover:bg-white" : "text-stone-600 hover:bg-white/60 hover:text-stone-900"
                }`}
                icon={<Compass className="h-4 w-4" />}
              />
              <IconTooltipButton
                variant="ghost"
                size="icon"
                aria-pressed={panoramaMode === "flat"}
                onClick={() => setPanoramaMode("flat")}
                label="平面檢視"
                className={`h-7 w-7 rounded-md transition ${
                  panoramaMode === "flat" ? "bg-white text-stone-900 shadow-sm hover:bg-white" : "text-stone-600 hover:bg-white/60 hover:text-stone-900"
                }`}
                icon={<Columns2 className="h-4 w-4" />}
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {item.before_image_url && (
                <IconTooltipButton
                  variant="ghost"
                  size="icon"
                  onClick={() => openImageInNewTab(item.before_image_url)}
                  label="開新分頁看原圖（Before）"
                  className="h-7 w-7 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  icon={<ExternalLink className="h-3.5 w-3.5" />}
                />
              )}
              <IconTooltipButton
                variant="ghost"
                size="icon"
                onClick={() => openImageInNewTab(item.image_url)}
                label="開新分頁看原圖"
                className="h-7 w-7 text-amber-700 hover:bg-amber-50 hover:text-amber-800"
                icon={<ExternalLink className="h-3.5 w-3.5" />}
              />
            </div>
          </div>

          {panoramaMode === "360" ? (
            <AdminPanorama360Viewer
              path={item.image_url}
              loadImage={loadPriorityAdminImage}
              title={`${featureLabel(item)} 360° 互動環景`}
              alt={`${featureLabel(item)} 360° 互動環景`}
              className={compactDesktop ? "h-[24vh] min-h-[180px] max-h-[240px]" : ""}
            />
          ) : (
            <div className={`grid gap-4 ${images.length > 1 ? "md:grid-cols-2" : "max-w-3xl"}`}>
              {images.map((img) => <ImagePanel key={img.path} title={img.title} path={img.path} alt={`${featureLabel(item)} ${img.title}`} compact={compactDesktop} />)}
            </div>
          )}
        </div>
      ) : images.length ? (
        <div className={`grid gap-4 ${images.length > 1 ? "md:grid-cols-2" : "max-w-3xl"}`}>
          {images.map((img) => <ImagePanel key={img.path} title={img.title} path={img.path} alt={`${featureLabel(item)} ${img.title}`} compact={compactDesktop} />)}
        </div>
      ) : (
        <p className="rounded-md bg-stone-50 px-3 py-2 text-xs text-stone-500">此事件沒有可預覽的產出圖片（狀態：{item.status}）。</p>
      )}

      {item.source_media_count > 0 && !item.before_image_url && (
        <p className="text-xs text-stone-500">此任務使用 {item.source_media_count} 張參考圖；伺服器未保存原始參考圖，無法預覽。</p>
      )}
      {item.error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <span className="font-semibold">錯誤{p.error_code ? `（${p.error_code}）` : ""}：</span>{item.error}
        </div>
      )}

      <div>
        <IconTooltipButton
          variant="outline"
          size="icon"
          onClick={() => setShowDetails((v) => !v)}
          aria-expanded={showDetails}
          label={showDetails ? "收折詳細資訊" : "展開詳細資訊"}
          data-testid="admin-outputs-toggle-details"
          className="h-7 w-7 border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
          icon={<ChevronDown className={`h-4 w-4 transition-transform duration-150 ${showDetails ? "rotate-180" : ""}`} />}
        />
      </div>

      {showDetails && (
        <div
          data-testid="admin-output-details-drawer"
          className={`space-y-4 ${compactDesktop ? "max-h-[24vh] overflow-y-auto rounded-md border border-stone-200 bg-stone-50/60 p-3" : ""}`}
        >
          {item.prompt_summary && (
            <div className="rounded-md bg-stone-50 px-3 py-2 text-xs text-stone-700"><span className="font-semibold text-stone-500">Prompt：</span>{item.prompt_summary}</div>
          )}
          <dl className="grid gap-x-8 md:grid-cols-2">
            <div>
              <MetaRow label={item.kind === "render" ? "Render ID" : "Task ID"} value={item.id} mono />
              <MetaRow label="功能 (feature_key)" value={item.feature_key} mono />
              <MetaRow label="用途 (purpose)" value={item.purpose} mono />
              <MetaRow label="狀態" value={item.status} />
              <MetaRow label="會員" value={[item.member?.name, item.member?.email].filter(Boolean).join(" · ") || item.member?.user_id} />
              <MetaRow label="案件 / 專案" value={[item.case_code, item.project_id].filter(Boolean).join(" · ")} mono />
              <MetaRow label="建立時間" value={formatTaipei(item.created_at)} />
              <MetaRow label="完成時間" value={item.completed_at ? formatTaipei(item.completed_at) : null} />
              <MetaRow label="耗時" value={item.duration_seconds != null ? `${item.duration_seconds} 秒` : null} />
              <MetaRow label="點數" value={`扣 ${charged} 點${refunded ? `，已退 ${refundedAmt || charged} 點（實扣 ${net} 點）` : ""}`} />
            </div>
            <div>
              <MetaRow label="Backend" value={[p.backend, p.mode].filter(Boolean).join(" / ")} mono />
              <MetaRow label="Provider / Model" value={[p.provider_id, p.model_id].filter(Boolean).join(" / ")} mono />
              <MetaRow label="Render Job ID" value={item.render_job_id || (item.kind === "image_task" ? p.render_id : null)} mono />
              <MetaRow label="Render 狀態" value={item.render_status || renderDiag?.status || p.render_status} mono />
              <MetaRow label="Render Receipt" value={renderDiag?.receipt_code || p.render_receipt_code} mono />
              <MetaRow label="Checkpoint" value={p.checkpoint} mono />
              <MetaRow label="Parity 模式" value={p.orig_comfy_parity === true ? "origin/main (d162676)" : p.orig_comfy_parity === false ? "關閉" : null} mono />
              <MetaRow label="取樣 / 排程" value={[p.sampler_name, p.scheduler].filter(Boolean).join(" / ") || null} mono />
              <MetaRow label="生成參數" value={[p.steps != null ? `steps ${p.steps}` : null, p.cfg != null ? `cfg ${p.cfg}` : null, p.denoise != null ? `denoise ${p.denoise}` : null, p.grow_mask_by != null ? `grow_mask_by ${p.grow_mask_by}` : null, typeof p.inpaint_mode === "string" && p.inpaint_mode ? `inpaint_mode ${p.inpaint_mode}` : null].filter(Boolean).join(" · ") || null} mono />
              <MetaRow label="Vertex / Source" value={[p.location, p.source_kind, p.finish_reason].filter(Boolean).join(" · ") || null} mono />
              <MetaRow label="Vertex Tokens" value={p.input_tokens != null || p.output_tokens != null ? `in ${p.input_tokens ?? "—"} / out ${p.output_tokens ?? "—"}` : null} mono />
              <MetaRow label="GPU actual_shape" value={p.actual_shape} mono />
              <MetaRow label="GPU hardware" value={formatGpuHardware(p.gpu_hardware)} />
              <MetaRow label="Shape attempts" value={p.shape_attempts?.join(" → ")} mono />
              <MetaRow label="實際帳號" value={p.account_label || p.account_id_short} mono />
              <MetaRow label="供應帳號" value={p.supplied_accounts?.join(", ")} mono />
              <MetaRow label="Job ID" value={p.job_id} mono />
              <MetaRow label="尺寸" value={item.width && item.height ? `${item.width} × ${item.height}` : p.render_width && p.render_height ? `${p.render_width} × ${p.render_height}` : null} />
              <MetaRow label="SHA-256" value={item.output_sha256} mono />
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}

// The app has no top-level error boundary, so a render error in one expanded body must not blank the whole page.
class BodyErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (this.state.error) {
      return <div className="border-t border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">此筆紀錄內容無法顯示：{String(this.state.error?.message || this.state.error)}</div>;
    }
    return this.props.children;
  }
}

export function InboxRow({
  item,
  expanded,
  showInlineBody = true,
  read,
  onToggle,
  rowRef = null,
  index = null,
  totalCount = null,
  onPrev = null,
  onNext = null,
  hasMore = false,
  loadingMore = false,
  onLoadMore = null,
}) {
  const meta = STATUS_META[item.status_group] || STATUS_META.other;
  const snippet = toDisplayText(item.error || item.prompt_summary || item.style) || "";
  const rel = relativeTime(item.created_at);
  const { charged, refunded } = refundSummary(item);
  const showRefundedBadge = item.status_group !== "completed" && refunded;
  const rowHighlightClass = expanded
    ? showInlineBody
      ? "bg-amber-50/40"
      : "border-l-2 border-l-amber-500 bg-amber-50/70"
    : "";
  return (
    <li ref={rowRef} className={`border-b border-stone-200 last:border-0 ${rowHighlightClass}`}>
      <button type="button" onClick={onToggle} aria-expanded={expanded} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-stone-50 sm:px-4 ${read ? "" : "font-semibold"}`}>
        {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />}
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dot}`} title={`${meta.label}（${item.status}）`} />
        <span className="w-28 shrink-0 truncate text-sm text-stone-900 sm:w-40" title={item.member?.email || ""}>{senderName(item.member)}</span>
        <span className="min-w-0 flex-1 truncate text-sm">
          <span className="text-stone-900">{featureLabel(item)}</span>
          {item.case_code && <span className="ml-1.5 font-mono text-xs text-stone-500">{item.case_code}</span>}
          {snippet && <span className={`ml-2 hidden font-normal sm:inline ${item.error ? "text-rose-600" : "text-stone-500"}`}>— {snippet}</span>}
        </span>
        <Badge variant="outline" className={`hidden shrink-0 md:inline-flex ${meta.badge}`}>{meta.label}</Badge>
        <span className="hidden w-24 shrink-0 items-center justify-end gap-1 text-right text-xs font-normal md:flex">
          {showRefundedBadge ? (
            <>
              <span className="text-stone-400 line-through">{charged} 點</span>
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 px-1.5 py-0 text-[10px] font-medium text-emerald-700">已退點</Badge>
            </>
          ) : (
            <span className="text-amber-800">{charged ? `${charged} 點` : "0 點"}</span>
          )}
        </span>
        {(item.thumb_url || item.image_url) ? <AuthImage path={item.thumb_url || item.image_url} alt="" className="hidden h-10 w-14 shrink-0 rounded border border-stone-200 sm:flex" /> : <span className="hidden h-10 w-14 shrink-0 sm:block" />}
        <span className="w-24 shrink-0 text-right text-xs font-normal text-stone-500 sm:w-32" title={formatTaipei(item.created_at)}>
          {rel || formatTaipei(item.created_at)}
          {rel && <span className="hidden text-[10px] text-stone-400 sm:block">{formatTaipei(item.created_at)}</span>}
        </span>
      </button>
      {expanded && showInlineBody && (
        <BodyErrorBoundary>
          <MessageBody
            item={item}
            index={index}
            totalCount={totalCount}
            onPrev={onPrev}
            onNext={onNext}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={onLoadMore}
          />
        </BodyErrorBoundary>
      )}
    </li>
  );
}

/** Renders either the desktop pinned-top preview + scrollable list split or the mobile inline accordion list. */
export function AdminOutputsBrowser({
  items = [],
  loading = false,
  expandedKey = "",
  isDesktop = false,
  readKeys = null,
  onToggle = () => {},
  onClose = () => {},
  onSelectIndex = () => {},
  hasMore = false,
  onLoadMore = null,
  setRowRef = null,
  listContainerRef = null,
}) {
  const expandedIndex = expandedKey ? items.findIndex((item) => `${item.kind}:${item.id}` === expandedKey) : -1;
  const expandedItem = expandedIndex >= 0 ? items[expandedIndex] : null;
  const showDesktopPreview = Boolean(isDesktop && expandedItem);

  return (
    <>
      {showDesktopPreview && (
        <section
          aria-label="桌面版產出預覽"
          data-testid="admin-outputs-desktop-preview"
          className="border-b border-stone-200 bg-white shadow-xs lg:sticky lg:top-16 lg:z-20 lg:max-h-[44vh] lg:overflow-y-auto"
        >
          <BodyErrorBoundary key={`${expandedItem.kind}:${expandedItem.id}`}>
            <MessageBody
              item={expandedItem}
              compactDesktop
              index={expandedIndex}
              totalCount={items.length}
              onPrev={() => onSelectIndex(expandedIndex - 1)}
              onNext={() => onSelectIndex(expandedIndex + 1)}
              onClose={onClose}
              hasMore={hasMore}
              loadingMore={loading}
              onLoadMore={onLoadMore}
            />
          </BodyErrorBoundary>
        </section>
      )}

      {items.length === 0 && !loading ? (
        <p className="px-4 py-12 text-center text-sm text-stone-500">沒有符合條件的產出紀錄。</p>
      ) : (
        <div
          ref={listContainerRef}
          data-testid={showDesktopPreview ? "admin-outputs-desktop-list" : "admin-outputs-list"}
          className={showDesktopPreview ? "lg:max-h-[32vh] lg:min-h-[220px] lg:overflow-y-auto" : ""}
        >
          <ul>
            {items.map((item, index) => {
              const key = `${item.kind}:${item.id}`;
              return (
                <InboxRow
                  key={key}
                  item={item}
                  expanded={expandedKey === key}
                  showInlineBody={!isDesktop}
                  read={readKeys?.has?.(key) ?? false}
                  onToggle={() => onToggle(key)}
                  rowRef={setRowRef ? setRowRef(key) : null}
                  index={index}
                  totalCount={items.length}
                  onPrev={() => onSelectIndex(index - 1)}
                  onNext={() => onSelectIndex(index + 1)}
                  hasMore={hasMore}
                  loadingMore={loading}
                  onLoadMore={onLoadMore}
                />
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

const FILTER_SELECT_CLASS = "h-9 rounded-md border border-stone-300 bg-white px-2 text-sm text-stone-800";

/** Filter bar for AdminOutputs; exported for unit tests. */
export function AdminOutputsFilterBar({
  filters = DEFAULT_ADMIN_OUTPUTS_FILTERS,
  onFiltersChange = () => {},
  onApplyFilters = () => {},
  onSubmit = () => {},
  onRefresh = () => {},
  loading = false,
  itemCount = 0,
  hasMore = false,
}) {
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-3 py-3 sm:px-4"
      onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
    >
      <div className="relative min-w-[12rem] flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
        <Input value={filters.q} onChange={(e) => onFiltersChange({ q: e.target.value })} placeholder="搜尋會員、Prompt、案件編號、ID" className="h-9 pl-8" />
      </div>
      <Input value={filters.user} onChange={(e) => onFiltersChange({ user: e.target.value })} placeholder="會員 Email / 名稱" className="h-9 w-44" />
      <select aria-label="產出類型" className={FILTER_SELECT_CLASS} value={filters.kind} onChange={(e) => onApplyFilters({ kind: e.target.value })}>
        {KIND_OPTIONS.map((o) => <option key={o.value || "all"} value={o.value}>{o.label}</option>)}
      </select>
      <select aria-label="狀態" className={FILTER_SELECT_CLASS} value={filters.status} onChange={(e) => onApplyFilters({ status: e.target.value })}>
        {STATUS_OPTIONS.map((o) => <option key={o.value || "all"} value={o.value}>{o.label}</option>)}
      </select>
      <label className="flex items-center gap-1 text-xs text-stone-500">自<input type="date" className={FILTER_SELECT_CLASS} value={filters.from} onChange={(e) => onApplyFilters({ from: e.target.value })} /></label>
      <label className="flex items-center gap-1 text-xs text-stone-500">至<input type="date" className={FILTER_SELECT_CLASS} value={filters.to} onChange={(e) => onApplyFilters({ to: e.target.value })} /></label>
      <IconTooltipButton
        type="submit"
        variant="default"
        size="icon"
        className="h-9 w-9 bg-stone-900 text-white hover:bg-stone-800"
        label="搜尋"
        data-testid="admin-outputs-search-btn"
        icon={<Search className="h-4 w-4" />}
      />
      <IconTooltipButton
        variant="outline"
        size="icon"
        className="h-9 w-9"
        onClick={onRefresh}
        disabled={loading}
        label="重新整理"
        data-testid="admin-outputs-refresh-btn"
        icon={loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
      />
      <span className="ml-auto text-xs text-stone-500">已載入 {itemCount} 筆{hasMore ? "（還有更多）" : ""}</span>
    </form>
  );
}

const PAGE_SIZE = 50;

export default function AdminOutputs() {
  const { user, isAuthenticated, isAdmin, loading: authLoading, openAuthModal } = useAuth();
  const isDesktop = useIsDesktop();
  const [filters, setFilters] = useState(DEFAULT_ADMIN_OUTPUTS_FILTERS);
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedKey, setExpandedKey] = useState("");
  const [readKeys, setReadKeys] = useState(() => new Set());
  const rowRefs = useRef(new Map());
  const listContainerRef = useRef(null);
  const pendingScrollKeyRef = useRef("");

  const setRowRef = useCallback((key) => (el) => {
    if (el) rowRefs.current.set(key, el);
    else rowRefs.current.delete(key);
  }, []);

  const load = useCallback(async ({ append = false, cursor = null, activeFilters } = {}) => {
    setLoading(true);
    setError("");
    try {
      const data = await getAdminOutputs({ ...activeFilters, limit: PAGE_SIZE, cursor });
      const rows = Array.isArray(data.items) ? data.items : [];
      setItems((prev) => (append ? [...prev, ...rows] : rows));
      setNextCursor(data.next_cursor || null);
      if (!append) setExpandedKey("");
    } catch (err) {
      setError(err.message || "載入產出紀錄失敗");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && isAdmin) load({ activeFilters: filters });
    // Initial load only; filters apply on submit / select change.
  }, [isAuthenticated, isAdmin, load]);

  const applyFilters = (patch) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    load({ activeFilters: next });
  };

  const toggle = (key) => {
    const nextKey = expandedKey === key ? "" : key;
    if (nextKey && isDesktop) pendingScrollKeyRef.current = nextKey;
    setExpandedKey(nextKey);
    setReadKeys((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
  };

  const closePreview = useCallback(() => {
    pendingScrollKeyRef.current = "";
    setExpandedKey("");
  }, []);

  const openByIndex = useCallback((targetIndex) => {
    if (targetIndex < 0 || targetIndex >= items.length) return;
    const target = items[targetIndex];
    const targetKey = `${target.kind}:${target.id}`;
    pendingScrollKeyRef.current = targetKey;
    setExpandedKey(targetKey);
    setReadKeys((prev) => (prev.has(targetKey) ? prev : new Set(prev).add(targetKey)));
  }, [items]);

  useEffect(() => {
    if (!expandedKey || pendingScrollKeyRef.current !== expandedKey) return;
    pendingScrollKeyRef.current = "";
    const rowEl = rowRefs.current.get(expandedKey);
    if (!rowEl) return;
    if (isDesktop && listContainerRef.current) {
      scrollRowIntoContainer(listContainerRef.current, rowEl);
    } else {
      rowEl.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
  }, [expandedKey, isDesktop]);

  useEffect(() => {
    if (!expandedKey) return undefined;
    const handleKeyDown = (event) => {
      if ((event.defaultPrevented && !event.__iconTooltipDismissed) || event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || event.target?.isContentEditable) return;
      if (event.key === "Escape") {
        if (typeof document !== "undefined" && document.fullscreenElement) return;
        event.preventDefault();
        closePreview();
        return;
      }
      const currentIndex = items.findIndex((item) => `${item.kind}:${item.id}` === expandedKey);
      if (currentIndex < 0) return;
      if (event.key === "ArrowLeft" && currentIndex > 0) {
        event.preventDefault();
        openByIndex(currentIndex - 1);
      } else if (event.key === "ArrowRight" && currentIndex < items.length - 1) {
        event.preventDefault();
        openByIndex(currentIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [expandedKey, items, openByIndex, closePreview]);

  if (authLoading) {
    return <div className="flex min-h-[60vh] items-center justify-center text-stone-500"><Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-600" />載入管理員驗證狀態中...</div>;
  }
  if (!isAuthenticated || !isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Card className="border-stone-200 shadow-sm">
          <CardContent className="space-y-4 p-8">
            <ShieldAlert className="mx-auto h-12 w-12 text-amber-600" />
            <h1 className="text-xl font-bold text-stone-900">{isAuthenticated ? "無管理員權限 (403 ADMIN_REQUIRED)" : "客戶產出預覽區"}</h1>
            <p className="text-sm text-stone-600">
              {isAuthenticated ? <>目前登入帳號 <span className="font-mono font-semibold">{user?.email}</span> 並非系統管理員，無法檢視客戶產出。</> : "請先登入具備管理員權限的 StyleMatch 會員帳號。"}
            </p>
            {isAuthenticated ? (
              <Button asChild variant="outline"><Link to={createPageUrl("Home")}>返回首頁</Link></Button>
            ) : (
              <Button onClick={() => openAuthModal("login")} className="bg-stone-900 text-white hover:bg-stone-800">立即登入管理員帳號</Button>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 py-6">
      <div className="mx-auto max-w-7xl space-y-4 px-3 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 px-2.5 py-1 text-xs font-semibold text-amber-300"><ShieldCheck className="h-3.5 w-3.5" /> 管理員專區</div>
            <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold text-stone-900"><Inbox className="h-6 w-6 text-amber-600" />客戶產出預覽區</h1>
            <p className="mt-1 text-sm text-stone-600">預設顯示已完成的客戶 AI 產出（同一任務已整併去重），切換上方狀態篩選即可檢視失敗或未定紀錄。</p>
          </div>
          <Button asChild variant="outline" className="bg-white"><Link to={createPageUrl("AdminPoints")}>返回點數後台</Link></Button>
        </header>

        <div className="rounded-lg border border-stone-200 bg-white shadow-sm">
          <AdminOutputsFilterBar
            filters={filters}
            onFiltersChange={(patch) => setFilters((f) => ({ ...f, ...patch }))}
            onApplyFilters={applyFilters}
            onSubmit={() => load({ activeFilters: filters })}
            onRefresh={() => load({ activeFilters: filters })}
            loading={loading}
            itemCount={items.length}
            hasMore={Boolean(nextCursor)}
          />

          {error && <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

          <AdminOutputsBrowser
            items={items}
            loading={loading}
            expandedKey={expandedKey}
            isDesktop={isDesktop}
            readKeys={readKeys}
            onToggle={toggle}
            onClose={closePreview}
            onSelectIndex={openByIndex}
            hasMore={Boolean(nextCursor)}
            onLoadMore={() => load({ append: true, cursor: nextCursor, activeFilters: filters })}
            setRowRef={setRowRef}
            listContainerRef={listContainerRef}
          />

          {(nextCursor || loading) && (
            <div className="flex justify-center border-t border-stone-200 px-4 py-3">
              <Button type="button" variant="outline" size="sm" disabled={loading || !nextCursor} onClick={() => load({ append: true, cursor: nextCursor, activeFilters: filters })}>
                {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}載入更多
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
