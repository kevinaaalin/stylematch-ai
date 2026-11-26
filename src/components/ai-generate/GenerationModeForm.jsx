import React from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, Coins, Loader2, Orbit, Wand2 } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  PanoramaDirectionsForm,
  PanoramaGeometryFields,
  PanoramaProjectMediaSummary,
} from "./PanoramaDirectionsForm";
import { PromptAndStyleFields } from "./PromptAndStyleFields";
import { SourceMediaStagePanel } from "./SourceMediaStagePanel";
import { getProviderLabel, roomPresets } from "./aiGeneratePresets";

function StatusPill({ online, health }) {
  const providerLabel = getProviderLabel(health);
  return (
    <div className={`flex items-center gap-2 text-sm ${online ? "text-emerald-700" : "text-rose-700"}`}>
      {online ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
      {providerLabel}：{online ? "已就緒" : "未連線，請檢查後端算圖服務或 ComfyUI 8188"}
    </div>
  );
}

/**
 * Left-column generation configuration form supporting all 5 AI modes
 * (`txt2img`, `img2img`, `inpaint`, `floorplan`, `panorama`).
 */
export function GenerationModeForm({
  projects = [],
  projectId = "",
  selectedProject = null,
  mode = "image",
  space = "",
  style = "",
  inputType = "",
  creativeMode = "",
  lighting = "",
  material = "",
  colorPalette = "",
  requirements = "",
  trialPrompt = "",
  trialNegativePrompt = "",
  busy = false,
  trialBusy = false,
  directionSetBusy = false,
  isTextOnlyMode = false,
  stagingAvailable = false,
  stagingActive = false,
  stagingMode = false,
  maskCoverageOk = false,
  sourceImage = "",
  trialImage = "",
  spacePhotoInputs = [],
  selectedPhoto = null,
  imageStyleAnalysis = null,
  panoramaSources = {},
  pano360Mode = "pitch_locked_4dir",
  filledPanoramaCount = 0,
  autofillDisabledReason = "",
  directionSet = null,
  captureConfirmed = false,
  conceptProviderVerified = false,
  directionCompletionDisableReasons = [],
  panoramaGenerateDisableReasons = [],
  directionFillCount = 4,
  directionFillPerImage = 10,
  directionFillCost = 40,
  task = null,
  directionReviewed = false,
  roomSize,
  heightNotes = "",
  viewpoint = "",
  floorPlan = "",
  importedMedia,
  isAuthenticated = false,
  pointsBalance = 0,
  pointsPricing = null,
  panoramaStitchCost = 15,
  trialCapabilities = null,
  trialError = "",
  error = "",
  health = null,
  onProjectChange,
  onSpaceChange,
  onInputTypeChange,
  onCreativeModeChange,
  onStyleChange,
  onLightingChange,
  onMaterialChange,
  onColorPaletteChange,
  onRequirementsChange,
  onTrialPromptChange,
  onTrialNegativePromptChange,
  onSelectProjectPhoto,
  onSourceFileChange,
  onLoadSampleLivingRoom,
  onToggleTextOnlyMode,
  onClearImage,
  onToggleStagingMode,
  onSelectStyleCandidate,
  onAutoFillDirections,
  onPanoramaFileChange,
  onClearPanoramaSource,
  onPano360ModeChange,
  onSelectDirectionSpacePhoto,
  onCaptureConfirmedChange,
  onGenerateDirections,
  onLoadDirectionReferences,
  onDirectionReviewedChange,
  onRoomSizeChange,
  onHeightNotesChange,
  onViewpointChange,
  onFloorPlanFileChange,
  onStartImageGeneration,
  onGeneratePanorama,
  onOpenAuthModal,
}) {
  return (
    <Card className="border-stone-200 shadow-sm">
      <CardHeader>
        <CardTitle className="text-lg">提案輸入</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div>
          <label className="mb-2 block text-sm font-medium">StyleMatch 專案</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={projectId}
            disabled={Boolean(busy) || directionSetBusy}
            onChange={(event) => onProjectChange?.(event.target.value)}
          >
            <option value="">未連結專案</option>
            {projects.map((project) => (
              <option key={project.project_id} value={project.project_id}>
                {project.case_code || project.project_id}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-2 block text-sm font-medium">單一空間</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={space}
            disabled={Boolean(busy) || directionSetBusy}
            onChange={(event) => onSpaceChange?.(event.target.value)}
          >
            {roomPresets.map((room) => (
              <option key={room}>{room}</option>
            ))}
          </select>
        </div>

        {mode === "panorama" ? (
          <PanoramaDirectionsForm
            panoramaSources={panoramaSources}
            pano360Mode={pano360Mode}
            filledPanoramaCount={filledPanoramaCount}
            autofillDisabledReason={autofillDisabledReason}
            busy={busy}
            directionSetBusy={directionSetBusy}
            directionSet={directionSet}
            spacePhotoInputs={spacePhotoInputs}
            captureConfirmed={captureConfirmed}
            conceptProviderVerified={conceptProviderVerified}
            directionCompletionDisableReasons={directionCompletionDisableReasons}
            directionFillCount={directionFillCount}
            directionFillPerImage={directionFillPerImage}
            directionFillCost={directionFillCost}
            task={task}
            directionReviewed={directionReviewed}
            onAutoFillDirections={onAutoFillDirections}
            onPanoramaFileChange={onPanoramaFileChange}
            onClearPanoramaSource={onClearPanoramaSource}
            onPano360ModeChange={onPano360ModeChange}
            onSelectDirectionSpacePhoto={onSelectDirectionSpacePhoto}
            onCaptureConfirmedChange={onCaptureConfirmedChange}
            onGenerateDirections={onGenerateDirections}
            onLoadDirectionReferences={onLoadDirectionReferences}
            onDirectionReviewedChange={onDirectionReviewedChange}
          />
        ) : (
          <SourceMediaStagePanel
            selectedProject={selectedProject}
            space={space}
            spacePhotoInputs={spacePhotoInputs}
            selectedPhoto={selectedPhoto}
            sourceImage={sourceImage}
            trialImage={trialImage}
            isTextOnlyMode={isTextOnlyMode}
            busy={busy}
            trialBusy={trialBusy}
            stagingAvailable={stagingAvailable}
            stagingMode={stagingMode}
            imageStyleAnalysis={imageStyleAnalysis}
            onSelectProjectPhoto={onSelectProjectPhoto}
            onSourceFileChange={onSourceFileChange}
            onLoadSampleLivingRoom={onLoadSampleLivingRoom}
            onToggleTextOnlyMode={onToggleTextOnlyMode}
            onClearImage={onClearImage}
            onToggleStagingMode={onToggleStagingMode}
            onSelectStyleCandidate={onSelectStyleCandidate}
          />
        )}

        <PromptAndStyleFields
          mode={mode}
          space={space}
          style={style}
          inputType={inputType}
          creativeMode={creativeMode}
          lighting={lighting}
          material={material}
          colorPalette={colorPalette}
          requirements={requirements}
          trialPrompt={trialPrompt}
          trialNegativePrompt={trialNegativePrompt}
          trialBusy={trialBusy}
          isTextOnlyMode={isTextOnlyMode}
          onInputTypeChange={onInputTypeChange}
          onCreativeModeChange={onCreativeModeChange}
          onStyleChange={onStyleChange}
          onLightingChange={onLightingChange}
          onMaterialChange={onMaterialChange}
          onColorPaletteChange={onColorPaletteChange}
          onRequirementsChange={onRequirementsChange}
          onTrialPromptChange={onTrialPromptChange}
          onTrialNegativePromptChange={onTrialNegativePromptChange}
        />

        <PanoramaGeometryFields
          mode={mode}
          roomSize={roomSize}
          heightNotes={heightNotes}
          viewpoint={viewpoint}
          onRoomSizeChange={onRoomSizeChange}
          onHeightNotesChange={onHeightNotesChange}
          onViewpointChange={onViewpointChange}
        />

        <PanoramaProjectMediaSummary
          mode={mode}
          selectedProject={selectedProject}
          space={space}
          floorPlan={floorPlan}
          importedMedia={importedMedia}
          filledPanoramaCount={filledPanoramaCount}
          onFloorPlanFileChange={onFloorPlanFileChange}
        />

        {mode === "image" ? (
          <div className="space-y-2">
            {isAuthenticated && (
              <div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-amber-900">
                  <Coins className="h-3.5 w-3.5 text-amber-600" />
                  可用點數：{pointsBalance} 點
                </span>
                <span className="font-semibold text-stone-700">
                  本次消耗：
                  {isTextOnlyMode
                    ? pointsPricing?.ai_txt2img?.cost ?? 10
                    : stagingActive
                      ? pointsPricing?.ai_staging?.cost ?? 10
                      : pointsPricing?.ai_restyle?.cost ?? 10}{" "}
                  點
                </span>
              </div>
            )}
            <IconTooltipButton
              type="button"
              variant="default"
              size="icon"
              className="w-full bg-amber-600 text-white hover:bg-amber-700 font-semibold"
              disabled={
                trialBusy ||
                (!isTextOnlyMode && !sourceImage && !trialImage) ||
                (!isTextOnlyMode && stagingActive && !maskCoverageOk) ||
                (!isAuthenticated &&
                  !isTextOnlyMode &&
                  trialCapabilities?.trial_budget &&
                  !trialCapabilities.trial_budget.can_cover_job)
              }
              onClick={onStartImageGeneration}
              label={
                trialBusy
                  ? isTextOnlyMode
                    ? "SDXL 純文字文生圖運算中..."
                    : "L4 GPU 空間重構中..."
                  : isTextOnlyMode
                    ? `啟動純文字文生圖 (${isAuthenticated ? `${pointsPricing?.ai_txt2img?.cost ?? 10} 點` : "SDXL 1024×1024"})`
                    : `啟動空間創意彩現 (${isAuthenticated ? `${stagingActive ? pointsPricing?.ai_staging?.cost ?? 10 : pointsPricing?.ai_restyle?.cost ?? 10} 點` : "L4 GPU"})`
              }
              icon={trialBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            />
            {!isTextOnlyMode && !isAuthenticated && trialCapabilities?.quota && (
              <p className="text-center text-xs text-stone-500">
                台北時間今日剩餘 {trialCapabilities.quota.remaining ?? trialCapabilities.daily_limit ?? 10} 次 ·
                公開試用總額度剩餘{" "}
                {trialCapabilities.trial_budget?.remaining_units ?? trialCapabilities.trial_budget?.total_cap ?? 200}{" "}
                units
              </p>
            )}
            {isTextOnlyMode && !isAuthenticated && (
              <p className="text-center text-xs text-stone-500">
                純文字文生圖模式（
                <button
                  type="button"
                  onClick={() => onOpenAuthModal?.("login")}
                  className="underline text-amber-700 font-medium"
                >
                  請先登入並驗證 Email
                </button>
                ，每次 {pointsPricing?.ai_txt2img?.cost ?? 10} 點）
              </p>
            )}
            {trialError && (
              <div className="rounded-md bg-rose-50 p-2.5 text-xs text-rose-700 space-y-1">
                <p>{trialError}</p>
                {trialError.includes("點數") && (
                  <Link to="/Profile?tab=points" className="inline-block underline font-semibold text-amber-800">
                    查看點數錢包或請管理員儲值 →
                  </Link>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {isAuthenticated && (
              <div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs mb-2">
                <span className="flex items-center gap-1.5 font-medium text-amber-900">
                  <Coins className="h-3.5 w-3.5 text-amber-600" />
                  可用點數：{pointsBalance} 點
                </span>
                <span className="font-semibold text-stone-700">360° 環景拼接消耗：{panoramaStitchCost} 點</span>
              </div>
            )}
            <IconTooltipButton
              variant="default"
              size="icon"
              className="w-full bg-amber-500 text-white hover:bg-amber-600"
              disabled={panoramaGenerateDisableReasons.length > 0}
              onClick={onGeneratePanorama}
              label={busy ? "AI 運算生成中" : `產生 2:1 環景草案（${panoramaStitchCost} 點）`}
              icon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Orbit className="h-4 w-4" />}
            />
            {panoramaGenerateDisableReasons.length > 0 && (
              <p className="mt-1.5 text-xs text-amber-800">無法點擊：{panoramaGenerateDisableReasons.join("；")}</p>
            )}
            <StatusPill online={health?.comfyui === "online"} health={health} />
            {error && (
              <div className="rounded-md bg-rose-50 p-3 text-sm text-rose-700 space-y-1">
                <p>{error}</p>
                {error.includes("點數") && (
                  <Link to="/Profile?tab=points" className="inline-block underline text-xs font-semibold text-amber-800">
                    前往我的點數錢包 →
                  </Link>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
