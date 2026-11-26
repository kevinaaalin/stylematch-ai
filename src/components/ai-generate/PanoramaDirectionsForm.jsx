import React from "react";
import { FileImage } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hasCompleteSixDirections } from "@/lib/panoramaFormHelpers";
import { UploadField } from "./SourceMediaStagePanel";
import { panoramaCaptureDirections, panoramaPolarDirections } from "./aiGeneratePresets";

/**
 * 6-direction (4 horizontal + optional ceiling/floor) panorama capture slots,
 * hybrid mode selector, autofill, direction-completion trigger, and human review checklist.
 */
export function PanoramaDirectionsForm({
  panoramaSources = {},
  pano360Mode = "pitch_locked_4dir",
  filledPanoramaCount = 0,
  autofillDisabledReason = "",
  busy = false,
  directionSetBusy = false,
  directionSet = null,
  spacePhotoInputs = [],
  captureConfirmed = false,
  conceptProviderVerified = false,
  directionCompletionDisableReasons = [],
  directionFillCount = 4,
  directionFillPerImage = 10,
  directionFillCost = 40,
  task = null,
  directionReviewed = false,
  onAutoFillDirections,
  onPanoramaFileChange,
  onClearPanoramaSource,
  onPano360ModeChange,
  onSelectDirectionSpacePhoto,
  onCaptureConfirmedChange,
  onGenerateDirections,
  onLoadDirectionReferences,
  onDirectionReviewedChange,
}) {
  const hasAnySource = panoramaCaptureDirections.some((dir) => Boolean(panoramaSources[dir.id]));
  const hasAllSix = hasCompleteSixDirections(panoramaSources);
  const polarFilledCount = panoramaPolarDirections.filter((dir) => Boolean(panoramaSources[dir.id])).length;

  return (
    <div className="rounded-md border border-amber-200 bg-amber-50/50 p-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-stone-900">方向參考圖與 360° 混合縫合模式</p>
          <p className="mt-1 text-xs leading-5 text-stone-600">
            站在同一位置、同一相機高度，依前、右、後、左順序拍攝；可加傳天花板與地板進行 6 面全向真縫合。
          </p>
        </div>
        <span className="shrink-0 text-xs font-semibold text-amber-800">
          {filledPanoramaCount}/4{polarFilledCount > 0 ? ` + ${polarFilledCount}/2` : ""}
        </span>
      </div>

      <div className="mb-3 space-y-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full bg-white"
          disabled={Boolean(autofillDisabledReason)}
          onClick={onAutoFillDirections}
        >
          用此空間照片自動填入四方向
        </Button>
        {autofillDisabledReason && <p className="text-xs text-stone-600">{autofillDisabledReason}</p>}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {panoramaCaptureDirections.map((direction) => (
          <div key={direction.id}>
            <UploadField
              label={direction.label}
              hint="JPG、PNG、WebP"
              preview={panoramaSources[direction.id]}
              disabled={Boolean(busy) || directionSetBusy}
              onChange={onPanoramaFileChange?.(direction.id)}
            />
            {!directionSet && (
              <select
                aria-label={`${direction.label}選用專案照片`}
                disabled={Boolean(busy)}
                className="mt-1 w-full border bg-white p-2 text-sm"
                value=""
                onChange={(event) => onSelectDirectionSpacePhoto?.(direction.id, event.target.value)}
              >
                <option value="">選用此空間已上傳照片</option>
                {spacePhotoInputs.map((photo) => (
                  <option key={photo.key} value={photo.key}>
                    原圖 {photo.index + 1}
                  </option>
                ))}
              </select>
            )}
            {directionSet && (
              <p className="mt-1 text-xs">
                {directionSet.inferred_directions.includes(direction.id)
                  ? "AI 推估方向，非現場照片"
                  : "原始方向投影＋缺口修補"}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="mt-3 rounded-md border border-stone-200 bg-white/80 p-2.5">
        <p className="mb-2 text-xs font-semibold text-stone-800">上下極點實景照片（選填推薦，補齊即自動啟用 6 面全向真縫合）</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {panoramaPolarDirections.map((direction) => (
            <div key={direction.id}>
              <UploadField
                label={direction.label}
                hint="JPG、PNG、WebP（正上／正下各 1 張）"
                preview={panoramaSources[direction.id]}
                disabled={Boolean(busy) || directionSetBusy}
                onChange={onPanoramaFileChange?.(direction.id)}
              />
              {panoramaSources[direction.id] && (
                <button
                  type="button"
                  disabled={Boolean(busy) || directionSetBusy}
                  onClick={() => onClearPanoramaSource?.(direction.id)}
                  className="mt-1 text-xs text-stone-500 underline hover:text-stone-800"
                >
                  清除{direction.id === "ceiling" ? "天花板" : "地板"}照片
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-3 rounded-md border border-stone-200 bg-white p-2.5 text-xs">
        {hasAllSix ? (
          <div data-testid="pano360-hybrid-6dir-badge" className="rounded bg-emerald-50 px-2.5 py-2 font-medium text-emerald-800">
            6 面全向純真縫合（免 GPU・秒出・無補丁）
          </div>
        ) : (
          <div data-testid="pano360-hybrid-4dir-toggle" className="space-y-1.5">
            <p className="font-medium text-stone-700">僅 4 張水平照片時之合成模式：</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={Boolean(busy) || directionSetBusy}
                aria-pressed={pano360Mode !== "ai_polar_4dir"}
                onClick={() => onPano360ModeChange?.("pitch_locked_4dir")}
                className={`rounded border px-2.5 py-1.5 text-left font-medium transition ${
                  pano360Mode !== "ai_polar_4dir"
                    ? "border-amber-600 bg-amber-50 text-amber-900"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                真實視角鎖定（免 GPU・秒出・零補丁）
              </button>
              <button
                type="button"
                disabled={Boolean(busy) || directionSetBusy}
                aria-pressed={pano360Mode === "ai_polar_4dir"}
                onClick={() => onPano360ModeChange?.("ai_polar_4dir")}
                className={`rounded border px-2.5 py-1.5 text-left font-medium transition ${
                  pano360Mode === "ai_polar_4dir"
                    ? "border-amber-600 bg-amber-50 text-amber-900"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                AI 補齊天花板與地板（需 GPU 推論）
              </button>
            </div>
          </div>
        )}
      </div>

      <label className="mt-3 flex gap-2 text-sm">
        <input
          type="checkbox"
          checked={captureConfirmed}
          onChange={(event) => onCaptureConfirmedChange?.(event.target.checked)}
        />
        {hasAnySource
          ? "已確認方向配置、同一空間與共同拍攝中心。未確認真實方位時，以前／右／後／左為準。"
          : "零照片：我接受依空間尺寸與設計需求產生四方向純概念圖，全部內容皆為 AI 推估，不代表現場重建。"}
      </label>

      {!hasAnySource && !conceptProviderVerified && (
        <p className="mt-2 text-sm text-amber-900">
          零照片模式暫未開放：目前模型尚未通過真正 360° ERP 品質驗收。請先提供已知方向照片。
        </p>
      )}

      <Button
        type="button"
        variant="outline"
        className="mt-3 w-full"
        disabled={directionCompletionDisableReasons.length > 0}
        onClick={onGenerateDirections}
      >
        補生成四方向參考圖（AI 生成 {directionFillCount} 個方向 × {directionFillPerImage} 點 = {directionFillCost} 點）
      </Button>
      {directionCompletionDisableReasons.length > 0 && (
        <p className="mt-1.5 text-xs text-amber-800">無法點擊：{directionCompletionDisableReasons.join("；")}</p>
      )}

      {task?.status === "completed" && task.operation?.direction_completion && (
        <Button
          type="button"
          variant="outline"
          className="mt-2 w-full"
          disabled={directionSetBusy}
          onClick={onLoadDirectionReferences}
        >
          {directionSetBusy ? "檢查並取出四方向中…" : "檢查並載入四方向參考圖"}
        </Button>
      )}

      {directionSet && (
        <div className="mt-3 text-sm">
          <p>
            {directionSet.concept_only
              ? "四圖為同一底圖的純概念設計，沒有現場照片佐證。"
              : "四圖來自同一底圖；原圖未遮罩區域已保留。"}
            自動檢查不代表門窗與家具正確。
          </p>
          <label className="mt-2 flex gap-2">
            <input
              type="checkbox"
              checked={directionReviewed}
              onChange={(event) => onDirectionReviewedChange?.(event.target.checked)}
            />
            已逐方向檢查門窗、家具、光線、重疊與左右接縫，接受 AI 推估內容後交給 360° 接合。
          </label>
        </div>
      )}

      <p className="mt-3 text-xs leading-5 text-amber-900">
        系統會先校正與投影，再接合四方向照片並修補缺口與接縫；不是把四張照片當成切換選項。手機錄影與掃描資料之後也會轉成相同方向影格後進入此流程。
      </p>
    </div>
  );
}

/** Room geometry fields (`length`, `width`, `clearHeight`, `heightNotes`, `viewpoint`) for panorama mode. */
export function PanoramaGeometryFields({
  mode = "image",
  roomSize = { length: "5.2", width: "4.0", clearHeight: "2.8" },
  heightNotes = "",
  viewpoint = "",
  onRoomSizeChange,
  onHeightNotesChange,
  onViewpointChange,
}) {
  if (mode !== "panorama") return null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="mb-1 block text-xs text-stone-600">長度 m</label>
          <Input
            value={roomSize.length}
            onChange={(event) => onRoomSizeChange?.((value) => ({ ...value, length: event.target.value }))}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-stone-600">寬度 m</label>
          <Input
            value={roomSize.width}
            onChange={(event) => onRoomSizeChange?.((value) => ({ ...value, width: event.target.value }))}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-stone-600">淨高 m</label>
          <Input
            value={roomSize.clearHeight}
            onChange={(event) => onRoomSizeChange?.((value) => ({ ...value, clearHeight: event.target.value }))}
          />
        </div>
      </div>
      <div>
        <label className="mb-2 block text-sm font-medium">高度與樑位</label>
        <Textarea rows={2} value={heightNotes} onChange={(event) => onHeightNotesChange?.(event.target.value)} />
      </div>
      <div>
        <label className="mb-2 block text-sm font-medium">觀看點</label>
        <Input value={viewpoint} onChange={(event) => onViewpointChange?.(event.target.value)} />
      </div>
    </div>
  );
}

/** Floorplan image upload + project reference gallery + imported media status summary for panorama mode. */
export function PanoramaProjectMediaSummary({
  mode = "image",
  selectedProject = null,
  space = "",
  floorPlan = "",
  importedMedia = { referenceImages: [], all: [], excludedPdfFloorPlan: false },
  filledPanoramaCount = 0,
  onFloorPlanFileChange,
}) {
  if (mode !== "panorama") return null;
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <UploadField label="平面配置圖" hint="尺寸、BH／UBH／FH 標示" preview={floorPlan} onChange={onFloorPlanFileChange} />
        <div className="rounded-md border border-stone-200 bg-white p-3">
          <span className="flex items-center gap-2 text-sm font-medium text-stone-800">
            <FileImage className="h-4 w-4" />
            提案參考圖
          </span>
          <span className="mt-1 block text-xs text-stone-500">依專案風格與「{space}」自動選取，不需手動輸入</span>
          {importedMedia.referenceImages.length ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
              {importedMedia.referenceImages.map((imageUrl, index) => (
                <img
                  key={imageUrl}
                  src={imageUrl}
                  alt={`${space}設計提案風格參考 ${index + 1}`}
                  className="h-24 w-full rounded object-cover"
                />
              ))}
            </div>
          ) : (
            <div className="mt-3 grid h-40 place-items-center rounded bg-stone-100 text-xs text-stone-500">
              專案尚無此空間的提案圖
            </div>
          )}
        </div>
      </div>
      {selectedProject && (
        <div
          className={`rounded-md border p-3 text-sm ${
            importedMedia.all.length
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <p className="font-medium">
            {importedMedia.all.length
              ? `已從專案帶入 ${importedMedia.all.length} 張參考圖片（隨任務送出）；四方向照片請在上方欄位指定（目前 ${filledPanoramaCount}/4）`
              : "此舊專案沒有可還原的來源圖片"}
          </p>
          <p className="mt-1 text-xs leading-5">
            {importedMedia.all.length
              ? "上述參考圖不會自動填入前／右／後／左方向格子，可使用「用此空間照片自動填入四方向」或逐格挑選。"
              : "舊資料只保存照片數量；可在上方重新選圖，之後建立的新專案會保存可用的提案圖片。"}
            {importedMedia.excludedPdfFloorPlan ? " 原專案平面圖為 PDF 格式，已自動略過不傳送至 GPU 圖像算圖任務。" : ""}
          </p>
        </div>
      )}
    </>
  );
}
