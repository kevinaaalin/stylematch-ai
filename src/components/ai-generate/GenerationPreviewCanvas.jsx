import React from "react";
import { AlertCircle, Download, FileImage, History, ImagePlus, Layers3, Loader2, Orbit, Wand2 } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import PanoramaViewer from "@/components/ai/PanoramaViewer";
import StagingMaskEditor from "@/components/ai/StagingMaskEditor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EntitlementSettlementBar } from "./EntitlementSettlementBar";
import { TrialRenderHistoryList } from "./TrialRenderHistoryList";

/**
 * Right-hand preview workspace card rendering the active AI canvas, staging mask editor,
 * trial render history, 360° panorama viewer, entitlement settlement bar, and task metadata.
 */
export function GenerationPreviewCanvas({
  mode = "image",
  space = "",
  style = "",
  rightView = "canvas",
  trialHistory = [],
  trialBusy = false,
  currentTrialRender = null,
  isTextOnlyMode = false,
  trialError = "",
  trialSavedNotice = "",
  selectedProject = null,
  stagingActive = false,
  sourceImage = "",
  trialImage = "",
  maskCoverage = null,
  maskSuggestion = null,
  maskBusy = false,
  maskEditorRef = null,
  panoramaImage = "",
  busy = false,
  task = null,
  health = null,
  entitlement = null,
  downloadableImage = "",
  paymentBusy = false,
  paymentInfoOpen = false,
  isAuthenticated = false,
  panoramaStitchCost = 15,
  onSetRightView,
  onSelectPriorRender,
  onSaveRenderToProject,
  onMaskCoverageChange,
  onUploadedPanoramaChange,
  onDownloadResult,
  onTogglePaymentInfo,
  onUnlockWithMemberPoints,
  onOpenPayment,
}) {
  return (
    <Card className="overflow-hidden border-stone-200 shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-lg">
          {mode === "panorama" ? (
            <Orbit className="h-5 w-5 text-amber-600" />
          ) : (
            <ImagePlus className="h-5 w-5 text-amber-600" />
          )}
          {mode === "panorama" ? "360° 環景預覽" : "單張空間創意彩現 (L4 GPU)"}
        </CardTitle>
        {mode === "image" && trialHistory.length > 0 && (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={rightView === "canvas" ? "secondary" : "ghost"}
              className="h-7 text-xs"
              onClick={() => onSetRightView?.("canvas")}
            >
              畫布
            </Button>
            <IconTooltipButton
              type="button"
              size="icon"
              variant={rightView === "history" ? "secondary" : "ghost"}
              className="h-7 w-7"
              onClick={() => onSetRightView?.("history")}
              label={`紀錄 (${trialHistory.length})`}
              icon={<History className="h-3.5 w-3.5" />}
            />
          </div>
        )}
      </CardHeader>
      <CardContent>
        {mode === "image" ? (
          rightView === "history" ? (
            <TrialRenderHistoryList
              trialHistory={trialHistory}
              currentTrialRender={currentTrialRender}
              onBackToCanvas={() => onSetRightView?.("canvas")}
              onSelectRender={onSelectPriorRender}
            />
          ) : trialBusy || currentTrialRender?.status === "running" || currentTrialRender?.status === "queued" ? (
            <div className="flex flex-col items-center justify-center rounded-lg bg-stone-100 p-8 text-center min-h-[360px]">
              <Loader2 className="mb-3 h-10 w-10 animate-spin text-amber-600" />
              <div className="flex items-center gap-2 mb-1">
                <span className="text-base font-bold text-stone-800">
                  {currentTrialRender?.mode === "txt2img" || isTextOnlyMode
                    ? "SDXL 純文字文生圖運算中"
                    : "L4 GPU 空間創意彩現運算中"}
                </span>
                <span className="rounded bg-amber-100 text-amber-900 px-2 py-0.5 text-xs font-mono font-bold">
                  {currentTrialRender?.status || "running"}
                </span>
              </div>
              <p className="mt-2 text-xs text-stone-500 max-w-md">
                {currentTrialRender?.status === "queued"
                  ? "工作已送出排隊，即將調度 L4 GPU 運算資源..."
                  : "包含安全過濾與管線生成，正在進行即時狀態輪詢 (Status Polling)..."}
              </p>
            </div>
          ) : (currentTrialRender?.status === "failed" || trialError) && !currentTrialRender?.afterUrl ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50 p-6 text-center text-rose-700 min-h-[300px]">
              <AlertCircle className="mb-2 h-8 w-8 text-rose-500" />
              <p className="text-sm font-bold text-rose-900">彩現任務中斷或失敗</p>
              <p className="mt-2 text-xs text-rose-600 max-w-md">
                {trialError || currentTrialRender?.message || "AI 圖片生成失敗，請調整參數後重新啟動。"}
              </p>
            </div>
          ) : currentTrialRender?.status === "completed" && currentTrialRender.afterUrl ? (
            <div className="space-y-4">
              <div className={`grid gap-3 ${currentTrialRender.beforeUrl ? "sm:grid-cols-2" : ""}`}>
                {currentTrialRender.beforeUrl && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-stone-600">原圖 (Before)</p>
                    <img
                      src={currentTrialRender.beforeUrl}
                      alt="原圖"
                      className="w-full h-64 rounded-lg border object-cover"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-emerald-700">
                      {currentTrialRender.beforeUrl ? "AI 空間彩現 (After)" : "AI 純文字文生圖成果 (1024×1024)"}
                    </p>
                    <span className="rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.2 text-[10px] font-mono font-bold">
                      completed
                    </span>
                  </div>
                  <img
                    src={currentTrialRender.afterUrl}
                    alt="生成結果"
                    className={`w-full rounded-lg border border-emerald-500 shadow-sm ${
                      currentTrialRender.beforeUrl ? "h-64 object-cover" : "max-h-[420px] object-contain bg-stone-50"
                    }`}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-stone-200">
                <div className="flex items-center gap-2">
                  <IconTooltipButton
                    asChild
                    variant="default"
                    size="icon"
                    className="h-8 w-8 bg-amber-600 text-white hover:bg-amber-700"
                    label="下載彩現圖檔"
                  >
                    <a href={currentTrialRender.afterUrl} download={`stylematch_${currentTrialRender.render_id}.png`}>
                      <Download className="h-4 w-4" />
                    </a>
                  </IconTooltipButton>
                  {selectedProject && (
                    <IconTooltipButton
                      type="button"
                      size="icon"
                      variant="outline"
                      onClick={onSaveRenderToProject}
                      className="h-8 w-8"
                      label="儲存至專案"
                      icon={<Layers3 className="h-4 w-4" />}
                    />
                  )}
                </div>
                <span className="text-xs text-stone-400">已通過 SHA-256 本地完整性檢驗</span>
              </div>
              {trialSavedNotice && (
                <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                  {trialSavedNotice}
                </p>
              )}
            </div>
          ) : stagingActive && (sourceImage || trialImage) ? (
            <div className="space-y-2">
              <p className="text-xs text-stone-600">
                橘色為 AI 擺設範圍，可用筆刷調整後再生成。AI 擺設與風格示意，格局與窗外景觀可能微調
                {maskCoverage != null && `（範圍 ${Math.round(maskCoverage * 100)}%）`}
              </p>
              {maskSuggestion ? (
                <StagingMaskEditor
                  ref={maskEditorRef}
                  imageUrl={maskSuggestion.normalized_image}
                  maskUrl={maskSuggestion.mask_image}
                  floorTop={maskSuggestion.mask_top_y}
                  onCoverage={onMaskCoverageChange}
                  disabled={trialBusy}
                />
              ) : (
                <div className="flex h-64 items-center justify-center rounded-lg bg-stone-100 text-xs text-stone-500">
                  {maskBusy ? <Loader2 className="h-6 w-6 animate-spin text-amber-600" /> : "計算擺設範圍建議中…"}
                </div>
              )}
            </div>
          ) : sourceImage || trialImage ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-stone-200 bg-stone-50 p-6 text-center">
              <img
                src={sourceImage || trialImage}
                alt="準備彩現的空間原圖"
                className="max-h-72 w-auto rounded-lg object-contain shadow-xs"
              />
              <p className="mt-3 text-xs text-stone-600">
                已選定空間實景原圖，請點擊「啟動空間創意彩現 (L4 GPU)」開始生成。
              </p>
            </div>
          ) : isTextOnlyMode ? (
            <div className="flex flex-col items-center justify-center rounded-lg bg-stone-100 p-8 text-center text-stone-500 min-h-[300px]">
              <Wand2 className="mb-2 h-8 w-8 text-amber-600" />
              <p className="text-sm font-bold text-stone-700">純文字風格文生圖 (SDXL 1024×1024)</p>
              <p className="mt-1 text-xs text-stone-500 max-w-sm">
                已選擇「無圖片，純文字生成」，無須上傳照片；請於左側設定風格與提示詞後點擊「啟動純文字文生圖」。
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-lg bg-stone-100 p-8 text-center text-stone-500 min-h-[300px]">
              <Wand2 className="mb-2 h-8 w-8 text-stone-400" />
              <p className="text-sm font-bold text-stone-700">單張空間創意彩現 (L4 GPU)</p>
              <p className="mt-1 text-xs text-stone-500 max-w-sm">
                於左側上傳空間照片、點擊「載入範例客廳照片」，或將輸入類型切換為「無圖片，純文字生成」以文字直接生成概念圖。
              </p>
            </div>
          )
        ) : panoramaImage ? (
          <PanoramaViewer
            imageUrl={panoramaImage}
            title={`${space} ${style} 360° 環景`}
            viewerConstraints={task?.viewer_constraints || task?.provider_metadata?.viewer_constraints || null}
          />
        ) : (
          <div className="flex h-[clamp(320px,58vh,640px)] items-center justify-center rounded-md bg-stone-200 text-center text-stone-500">
            {busy ? (
              <div>
                <Loader2 className="mx-auto mb-3 h-10 w-10 animate-spin" />
                <p>正在建立 2:1 環景草案</p>
              </div>
            ) : (
              <div>
                <Orbit className="mx-auto mb-3 h-10 w-10" />
                <p>設定單一空間後產生環景草案</p>
              </div>
            )}
          </div>
        )}

        {mode === "panorama" && (
          <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-amber-700 hover:text-amber-800">
            <FileImage className="h-4 w-4" />
            載入既有 2:1 環景圖測試播放器
            <input type="file" accept="image/*" className="sr-only" onChange={onUploadedPanoramaChange} />
          </label>
        )}

        <EntitlementSettlementBar
          mode={mode}
          task={task}
          entitlement={entitlement}
          downloadableImage={downloadableImage}
          paymentBusy={paymentBusy}
          paymentInfoOpen={paymentInfoOpen}
          isAuthenticated={isAuthenticated}
          panoramaStitchCost={panoramaStitchCost}
          selectedProject={selectedProject}
          onDownloadResult={onDownloadResult}
          onTogglePaymentInfo={onTogglePaymentInfo}
          onUnlockWithMemberPoints={onUnlockWithMemberPoints}
          onOpenPayment={onOpenPayment}
        />

        <div className="mt-4 grid gap-2 text-sm text-stone-600 sm:grid-cols-2">
          <p>任務：{task?.ai_task_id || "尚未建立"}</p>
          <p>狀態：{task?.status || "待命"}</p>
          <p>模型：{task?.model_id || task?.checkpoint || health?.vgpumcp?.backend || health?.checkpoint || "待偵測"}</p>
          <p>
            輸出：
            {mode === "panorama" ? "1536×768 2:1 預覽" : isTextOnlyMode ? "1024×1024 純文字文生圖" : "1024×768 創意彩現"}
          </p>
          <p>Seed：{task?.seed ?? "建立任務後產生"}</p>
          <p>Workflow：{task?.workflow_version || health?.workflow_version || "待偵測"}</p>
        </div>
      </CardContent>
    </Card>
  );
}
