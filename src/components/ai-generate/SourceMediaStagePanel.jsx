import React from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPdfMediaUrl } from "@/lib/floorPlanMedia";
import { sourcePhotoResults } from "@/lib/spacePhotoContract";

/** Shared dashed file-upload box with inline image preview (skips PDF previews). */
export function UploadField({ label, hint, preview, onChange, disabled = false }) {
  return (
    <label className="block rounded-md border border-dashed border-stone-300 bg-white p-3 transition hover:border-amber-500">
      <span className="flex items-center gap-2 text-sm font-medium text-stone-800">
        <Upload className="h-4 w-4" />
        {label}
      </span>
      <span className="mt-1 block text-xs text-stone-500">{hint}</span>
      <input className="sr-only" type="file" accept="image/*" disabled={disabled} onChange={onChange} />
      {preview && !isPdfMediaUrl(preview) && (
        <img src={preview} alt={`${label}預覽`} className="mt-3 h-24 w-full rounded object-cover" />
      )}
    </label>
  );
}

/**
 * Source media picker for single-image mode (`img2img`, `txt2img`, `inpaint` Virtual Staging,
 * and `floorplan` input selection), including project space photos, sample loader, and style fallback candidates.
 */
export function SourceMediaStagePanel({
  selectedProject = null,
  space = "",
  spacePhotoInputs = [],
  selectedPhoto = null,
  sourceImage = "",
  trialImage = "",
  isTextOnlyMode = false,
  busy = false,
  trialBusy = false,
  stagingAvailable = false,
  stagingMode = false,
  imageStyleAnalysis = null,
  onSelectProjectPhoto,
  onSourceFileChange,
  onLoadSampleLivingRoom,
  onToggleTextOnlyMode,
  onClearImage,
  onToggleStagingMode,
  onSelectStyleCandidate,
}) {
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50/50 p-3">
      {spacePhotoInputs.length > 0 && (
        <div className="mb-4 space-y-3">
          <p className="text-sm font-semibold">原圖 → 參考圖（一張對一張）</p>
          {spacePhotoInputs.map((photo) => {
            const results = sourcePhotoResults(selectedProject, photo);
            return (
              <div key={photo.key} className="rounded border border-stone-300 bg-white p-3">
                <Button
                  variant="outline"
                  disabled={Boolean(busy)}
                  onClick={() => onSelectProjectPhoto?.(photo)}
                >
                  選用{space}原圖 {photo.index + 1}
                  {selectedPhoto?.key === photo.key ? "（已選）" : ""}
                </Button>
                <div className="mt-2 flex flex-wrap gap-2">
                  <img src={photo.url} alt={`${space}原圖 ${photo.index + 1}`} className="h-20 w-24 object-contain" />
                  {results.map((result) => (
                    <img
                      key={result.revision_id}
                      src={result.image_url}
                      alt={`${space}原圖 ${photo.index + 1}的參考圖`}
                      className="h-20 w-24 object-contain"
                    />
                  ))}
                </div>
                <p className="mt-1 text-sm">
                  {results.length ? `已生成 ${results.length} 個版本，核准狀態請至提案圖確認檢視` : "尚未生成對應參考圖"}
                </p>
              </div>
            );
          })}
        </div>
      )}

      <UploadField
        label="自行上傳空間圖片（或 3D 設計圖）"
        hint="JPG、PNG、WebP；建議 16:9 或 4:3，避免過度裁切"
        preview={isTextOnlyMode ? "" : sourceImage || trialImage}
        onChange={onSourceFileChange}
        disabled={isTextOnlyMode || trialBusy}
      />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" className="text-xs" onClick={onLoadSampleLivingRoom}>
            載入範例客廳照片
          </Button>
          <Button
            type="button"
            variant={isTextOnlyMode ? "default" : "outline"}
            size="sm"
            className={isTextOnlyMode ? "text-xs bg-amber-600 text-white hover:bg-amber-700" : "text-xs"}
            onClick={onToggleTextOnlyMode}
          >
            {isTextOnlyMode ? "已切換：無圖片純文字生成" : "無圖片，純文字生成"}
          </Button>
        </div>
        {!isTextOnlyMode && (sourceImage || trialImage) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs text-stone-500"
            onClick={onClearImage}
          >
            清除圖片
          </Button>
        )}
      </div>

      {isTextOnlyMode && (
        <p className="mt-2 rounded border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-amber-900">
          純文字文生圖模式（vgpumcp SDXL 1024×1024）已啟用，無須上傳照片。
        </p>
      )}

      {!isTextOnlyMode && stagingAvailable && (
        <div className="mt-3 rounded border border-amber-300 bg-white p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-stone-900">軟裝擺設模式 (Virtual Staging)</p>
              <p className="text-[11px] text-stone-500">AI 僅針對遮罩範圍重新擺設家具，保留地板天花板</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={stagingMode ? "default" : "outline"}
              className={stagingMode ? "h-7 bg-amber-600 text-white text-xs" : "h-7 text-xs"}
              onClick={onToggleStagingMode}
            >
              {stagingMode ? "已啟用" : "啟用擺設"}
            </Button>
          </div>
        </div>
      )}

      {imageStyleAnalysis && (
        <div className="mt-3 border border-amber-200 bg-amber-50 p-3 text-xs text-stone-700">
          <p className="font-semibold text-stone-900">圖片風格候選｜低信心 {imageStyleAnalysis.confidence}%</p>
          <p className="mt-1 leading-5">{imageStyleAnalysis.disclaimer}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {imageStyleAnalysis.candidates.map((candidate) => (
              <button
                type="button"
                key={candidate.id}
                onClick={() => onSelectStyleCandidate?.(candidate.name)}
                className="border border-amber-300 bg-white px-2 py-1 hover:border-amber-600"
              >
                {candidate.name} {candidate.percentage}%
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="mt-2 text-xs leading-5 text-amber-900">
        上傳圖片會作為構圖與空間關係參考；若選擇「維持格局」，系統應優先保留牆體、開口與主要物件位置。
      </p>
    </div>
  );
}
