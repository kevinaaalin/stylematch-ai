import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Columns2, Compass, ExternalLink, Loader2, X } from "lucide-react";
import AdminPanorama360Viewer from "@/components/AdminPanorama360Viewer";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Button } from "@/components/ui/button";
import { ImagePanel } from "./AuthImagePanel";
import {
  featureLabel,
  formatGpuHardware,
  formatTaipei,
  isPanorama360Item,
  refundSummary,
  senderName,
  toDisplayText,
} from "./outputFormatters";

/** Single key-value metadata row inside the collapsible technical details drawer. */
export function MetaRow({ label, value: rawValue, mono = false }) {
  const value = toDisplayText(rawValue);
  if (value === null) return null;
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-2 border-b border-stone-100 py-1 text-xs last:border-0">
      <dt className="text-stone-500">{label}</dt>
      <dd className={`break-all text-stone-800 ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

// The app has no top-level error boundary, so a render error in one expanded body must not blank the whole page.
export class BodyErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="border-t border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          此筆紀錄內容無法顯示：{String(this.state.error?.message || this.state.error)}
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Expanded admin output body with Before/After panels, 360° viewer toggle, Prev/Next nav,
 * error banner, and collapsible technical metadata drawer.
 */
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
  enqueueImageFetch = null,
  loadPriorityImage = undefined,
  onOpenImage = null,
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
                  onClick={() => onOpenImage?.(item.before_image_url)}
                  label="開新分頁看原圖（Before）"
                  className="h-7 w-7 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  icon={<ExternalLink className="h-3.5 w-3.5" />}
                />
              )}
              <IconTooltipButton
                variant="ghost"
                size="icon"
                onClick={() => onOpenImage?.(item.image_url)}
                label="開新分頁看原圖"
                className="h-7 w-7 text-amber-700 hover:bg-amber-50 hover:text-amber-800"
                icon={<ExternalLink className="h-3.5 w-3.5" />}
              />
            </div>
          </div>

          {panoramaMode === "360" ? (
            <AdminPanorama360Viewer
              path={item.image_url}
              loadImage={loadPriorityImage}
              title={`${featureLabel(item)} 360° 互動環景`}
              alt={`${featureLabel(item)} 360° 互動環景`}
              viewerConstraints={item.viewer_constraints || p.viewer_constraints || null}
              className={compactDesktop ? "h-[24vh] min-h-[180px] max-h-[240px]" : ""}
            />
          ) : (
            <div className={`grid gap-4 ${images.length > 1 ? "md:grid-cols-2" : "max-w-3xl"}`}>
              {images.map((img) => (
                <ImagePanel
                  key={img.path}
                  title={img.title}
                  path={img.path}
                  alt={`${featureLabel(item)} ${img.title}`}
                  compact={compactDesktop}
                  enqueueImageFetch={enqueueImageFetch}
                  onOpenImage={onOpenImage}
                />
              ))}
            </div>
          )}
        </div>
      ) : images.length ? (
        <div className={`grid gap-4 ${images.length > 1 ? "md:grid-cols-2" : "max-w-3xl"}`}>
          {images.map((img) => (
            <ImagePanel
              key={img.path}
              title={img.title}
              path={img.path}
              alt={`${featureLabel(item)} ${img.title}`}
              compact={compactDesktop}
              enqueueImageFetch={enqueueImageFetch}
              onOpenImage={onOpenImage}
            />
          ))}
        </div>
      ) : (
        <p className="rounded-md bg-stone-50 px-3 py-2 text-xs text-stone-500">此事件沒有可預覽的產出圖片（狀態：{item.status}）。</p>
      )}

      {item.source_media_count > 0 && !item.before_image_url && (
        <p className="text-xs text-stone-500">此任務使用 {item.source_media_count} 張參考圖；伺服器未保存原始參考圖，無法預覽。</p>
      )}
      {item.error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <span className="font-semibold">錯誤{p.error_code ? `（${p.error_code}）` : ""}：</span>
          {item.error}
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
            <div className="rounded-md bg-stone-50 px-3 py-2 text-xs text-stone-700">
              <span className="font-semibold text-stone-500">Prompt：</span>
              {item.prompt_summary}
            </div>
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
              <MetaRow
                label="點數"
                value={`扣 ${charged} 點${refunded ? `，已退 ${refundedAmt || charged} 點（實扣 ${net} 點）` : ""}`}
              />
            </div>
            <div>
              <MetaRow label="Backend" value={[p.backend, p.mode].filter(Boolean).join(" / ")} mono />
              <MetaRow label="Provider / Model" value={[p.provider_id, p.model_id].filter(Boolean).join(" / ")} mono />
              <MetaRow label="Render Job ID" value={item.render_job_id || (item.kind === "image_task" ? p.render_id : null)} mono />
              <MetaRow label="Render 狀態" value={item.render_status || renderDiag?.status || p.render_status} mono />
              <MetaRow label="Render Receipt" value={renderDiag?.receipt_code || p.render_receipt_code} mono />
              <MetaRow label="Checkpoint" value={p.checkpoint} mono />
              <MetaRow
                label="Parity 模式"
                value={p.orig_comfy_parity === true ? "origin/main (d162676)" : p.orig_comfy_parity === false ? "關閉" : null}
                mono
              />
              <MetaRow label="取樣 / 排程" value={[p.sampler_name, p.scheduler].filter(Boolean).join(" / ") || null} mono />
              <MetaRow
                label="生成參數"
                value={
                  [
                    p.steps != null ? `steps ${p.steps}` : null,
                    p.cfg != null ? `cfg ${p.cfg}` : null,
                    p.denoise != null ? `denoise ${p.denoise}` : null,
                    p.grow_mask_by != null ? `grow_mask_by ${p.grow_mask_by}` : null,
                    typeof p.inpaint_mode === "string" && p.inpaint_mode ? `inpaint_mode ${p.inpaint_mode}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || null
                }
                mono
              />
              <MetaRow label="Vertex / Source" value={[p.location, p.source_kind, p.finish_reason].filter(Boolean).join(" · ") || null} mono />
              <MetaRow
                label="Vertex Tokens"
                value={p.input_tokens != null || p.output_tokens != null ? `in ${p.input_tokens ?? "—"} / out ${p.output_tokens ?? "—"}` : null}
                mono
              />
              <MetaRow label="GPU actual_shape" value={p.actual_shape} mono />
              <MetaRow label="GPU hardware" value={formatGpuHardware(p.gpu_hardware)} />
              <MetaRow label="Shape attempts" value={p.shape_attempts?.join(" → ")} mono />
              <MetaRow label="實際帳號" value={p.account_label || p.account_id_short} mono />
              <MetaRow label="供應帳號" value={p.supplied_accounts?.join(", ")} mono />
              <MetaRow label="Job ID" value={p.job_id} mono />
              <MetaRow
                label="尺寸"
                value={
                  item.width && item.height
                    ? `${item.width} × ${item.height}`
                    : p.render_width && p.render_height
                      ? `${p.render_width} × ${p.render_height}`
                      : null
                }
              />
              <MetaRow label="SHA-256" value={item.output_sha256} mono />
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}

export { MessageBody as OutputMessageBody };
