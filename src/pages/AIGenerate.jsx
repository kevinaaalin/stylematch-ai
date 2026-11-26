import React from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Coins, Crown, Cuboid, Eye, ImagePlus, Orbit, Wand2 } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import { GenerationModeForm } from "@/components/ai-generate/GenerationModeForm";
import { GenerationPreviewCanvas } from "@/components/ai-generate/GenerationPreviewCanvas";
import ProjectRevisionPicker from "@/components/ai/ProjectRevisionPicker";
import RecentRevisionLauncher from "@/components/ai/RecentRevisionLauncher";
import { useRevisionHandoff } from "@/components/ai/useRevisionHandoff";
import { styleImages } from "@/components/styletest/styleImageData";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAiGenerationSession } from "@/hooks/ai-generate/useAiGenerationSession";
import { useAuth } from "@/lib/authContext";
import { isBusinessPlan } from "@/lib/planAccess";
import { createPageUrl } from "@/utils";

/**
 * Thin page shell for the 5-mode StyleMatch AI Studio (`txt2img`, `img2img`, `inpaint`, `floorplan`, `panorama`).
 * Delegates all session state, API transport, and polling to `useAiGenerationSession`.
 */
export default function AIGenerate() {
  const { isAuthenticated, pointsBalance, pointsPricing, refreshPoints, openAuthModal } = useAuth();
  const session = useAiGenerationSession({
    isAuthenticated,
    pointsPricing,
    refreshPoints,
    styleImages,
  });
  const handoffError = useRevisionHandoff(session.projects, session.applyRevisionHandoff);

  return (
    <div className="min-h-screen bg-stone-50 py-7">
      <div className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6 lg:px-8">
        <header className="border-b border-stone-200 pb-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900">
              <Wand2 className="h-4 w-4" />
              StyleMatch AI 設計提案工作室
            </span>
            <span className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs text-stone-600">
              StyleMatch AI v8.2.0 · TIGI R9.1 Candidate
            </span>
          </div>
          <h1 className="text-3xl font-bold text-stone-950">AI 空間設計與 360° 環景</h1>
          <p className="mt-2 max-w-3xl text-stone-600">
            沿用 StyleMatch 專案資料，產生單張空間創意彩現或單一空間 360°×180° 環景提案。
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-3 border border-stone-200 bg-white p-4 text-sm">
          <span
            className={`rounded-md px-3 py-1.5 font-medium ${
              isAuthenticated || isBusinessPlan(session.planId)
                ? "bg-emerald-100 text-emerald-800"
                : "bg-stone-200 text-stone-700"
            }`}
          >
            {isAuthenticated
              ? `已登入點數：${pointsBalance} 點`
              : isBusinessPlan(session.planId)
                ? "商業方案已啟用"
                : "需登入或升級商業方案"}
          </span>
          <span className="text-stone-600">
            <Coins className="mr-1 inline h-4 w-4" />
            文生圖 {pointsPricing?.ai_txt2img?.cost ?? 10} 點／空間彩現 {session.img2imgCost} 點／補生成方向圖{" "}
            {session.directionFillPerImage} 點／張／360° 環景拼接 {session.panoramaStitchCost} 點
          </span>
          {!isAuthenticated && !isBusinessPlan(session.planId) && (
            <IconTooltipButton asChild size="icon" variant="outline" label="查看點數與方案">
              <Link to={createPageUrl("PricingPlans")}>
                <Crown className="h-4 w-4" />
              </Link>
            </IconTooltipButton>
          )}
        </div>

        {session.projectId && !session.selectedProject && <p role="alert">找不到指定專案，請重新選擇專案。</p>}
        <RecentRevisionLauncher projects={session.projects} target="AIGenerate" disabled={Boolean(session.busy)} />
        {handoffError && <p role="alert">{handoffError}</p>}
        {session.mode === "image" && (
          <ProjectRevisionPicker
            target="ReferenceCanvas"
            project={session.selectedProject}
            value={session.sourceRevisionId}
            disabled={Boolean(session.busy)}
            onSelect={(revision) => {
              session.setSourcePhotoKey("");
              session.setSourceRevisionId(revision.revision_id);
              session.setSourceImage(revision.image_url);
              session.setInputType("3D 設計圖／場景");
              session.setImageStyleAnalysis(null);
            }}
          />
        )}

        <Tabs value={session.mode} onValueChange={session.handleModeChange}>
          <TabsList className="grid h-auto w-full max-w-md grid-cols-2">
            <TabsTrigger value="image" className="gap-2 py-2">
              <ImagePlus className="h-4 w-4" />
              單張空間創意彩現
            </TabsTrigger>
            <TabsTrigger value="panorama" className="gap-2 py-2">
              <Orbit className="h-4 w-4" />
              單一空間 360°
            </TabsTrigger>
          </TabsList>

          <div className="mt-5 grid gap-5 lg:grid-cols-[390px_minmax(0,1fr)]">
            <GenerationModeForm
              projects={session.projects}
              projectId={session.projectId}
              selectedProject={session.selectedProject}
              mode={session.mode}
              space={session.space}
              style={session.style}
              inputType={session.inputType}
              creativeMode={session.creativeMode}
              lighting={session.lighting}
              material={session.material}
              colorPalette={session.colorPalette}
              requirements={session.requirements}
              trialPrompt={session.trialPrompt}
              trialNegativePrompt={session.trialNegativePrompt}
              busy={session.busy}
              trialBusy={session.trialBusy}
              directionSetBusy={session.directionSetBusy}
              isTextOnlyMode={session.isTextOnlyMode}
              stagingAvailable={session.stagingAvailable}
              stagingActive={session.stagingActive}
              stagingMode={session.stagingMode}
              maskCoverageOk={session.maskCoverageOk}
              sourceImage={session.sourceImage}
              trialImage={session.trialImage}
              spacePhotoInputs={session.spacePhotoInputs}
              selectedPhoto={session.selectedPhoto}
              imageStyleAnalysis={session.imageStyleAnalysis}
              panoramaSources={session.panoramaSources}
              pano360Mode={session.pano360Mode}
              filledPanoramaCount={session.filledPanoramaCount}
              autofillDisabledReason={session.autofillDisabledReason}
              directionSet={session.directionSet}
              captureConfirmed={session.captureConfirmed}
              conceptProviderVerified={session.conceptProviderVerified}
              directionCompletionDisableReasons={session.directionCompletionDisableReasons}
              panoramaGenerateDisableReasons={session.panoramaGenerateDisableReasons}
              directionFillCount={session.directionFillCount}
              directionFillPerImage={session.directionFillPerImage}
              directionFillCost={session.directionFillCost}
              task={session.task}
              directionReviewed={session.directionReviewed}
              roomSize={session.roomSize}
              heightNotes={session.heightNotes}
              viewpoint={session.viewpoint}
              floorPlan={session.floorPlan}
              importedMedia={session.importedMedia}
              isAuthenticated={isAuthenticated}
              pointsBalance={pointsBalance}
              pointsPricing={pointsPricing}
              panoramaStitchCost={session.panoramaStitchCost}
              trialCapabilities={session.trialCapabilities}
              trialError={session.trialError}
              error={session.error}
              health={session.health}
              onProjectChange={session.handleProjectChange}
              onSpaceChange={session.handleSpaceChange}
              onInputTypeChange={(next) => {
                session.setInputType(next);
                if (next === "無圖片，純文字生成") session.setStagingMode(false);
              }}
              onCreativeModeChange={session.setCreativeMode}
              onStyleChange={session.setStyle}
              onLightingChange={session.setLighting}
              onMaterialChange={session.setMaterial}
              onColorPaletteChange={session.setColorPalette}
              onRequirementsChange={session.setRequirements}
              onTrialPromptChange={session.setTrialPrompt}
              onTrialNegativePromptChange={session.setTrialNegativePrompt}
              onSelectProjectPhoto={(photo) => {
                session.setSourcePhotoKey(photo.key);
                session.setSourceImage(photo.url);
                session.setSourceRevisionId("");
                session.setInputType("空間實景照片");
              }}
              onSourceFileChange={session.sourceImageHandler}
              onLoadSampleLivingRoom={() => {
                if (session.isTextOnlyMode) session.setInputType("空間實景照片");
                session.loadSampleLivingRoom();
              }}
              onToggleTextOnlyMode={() => {
                if (session.isTextOnlyMode) {
                  session.setInputType("空間實景照片");
                } else {
                  session.setInputType("無圖片，純文字生成");
                  session.setStagingMode(false);
                }
              }}
              onClearImage={() => {
                session.setSourceImage("");
                session.setTrialImage("");
                session.setSourceRevisionId("");
                session.setSourcePhotoKey("");
              }}
              onToggleStagingMode={() => session.setStagingMode((value) => !value)}
              onSelectStyleCandidate={session.setStyle}
              onAutoFillDirections={session.handleAutoFillDirections}
              onPanoramaFileChange={session.panoramaSourceHandler}
              onClearPanoramaSource={(dirId) =>
                session.setPanoramaSources((old) => ({ ...old, [dirId]: "" }))
              }
              onPano360ModeChange={session.setPano360Mode}
              onSelectDirectionSpacePhoto={(dirId, key) => {
                const photo = session.spacePhotoInputs.find((item) => item.key === key);
                if (photo) {
                  session.setPanoramaSources((old) => ({
                    ...old,
                    [dirId]: new URL(photo.url, window.location.origin).href,
                  }));
                  session.setDirectionReviewed(false);
                }
              }}
              onCaptureConfirmedChange={session.setCaptureConfirmed}
              onGenerateDirections={() => session.generate(true)}
              onLoadDirectionReferences={session.loadDirectionReferences}
              onDirectionReviewedChange={session.setDirectionReviewed}
              onRoomSizeChange={session.setRoomSize}
              onHeightNotesChange={session.setHeightNotes}
              onViewpointChange={session.setViewpoint}
              onFloorPlanFileChange={session.fileHandler(session.setFloorPlan)}
              onStartImageGeneration={session.startImageGeneration}
              onGeneratePanorama={() => session.generate(false)}
              onOpenAuthModal={openAuthModal}
            />

            <div className="space-y-5">
              <GenerationPreviewCanvas
                mode={session.mode}
                space={session.space}
                style={session.style}
                rightView={session.rightView}
                trialHistory={session.trialHistory}
                trialBusy={session.trialBusy}
                currentTrialRender={session.currentTrialRender}
                isTextOnlyMode={session.isTextOnlyMode}
                trialError={session.trialError}
                trialSavedNotice={session.trialSavedNotice}
                selectedProject={session.selectedProject}
                stagingActive={session.stagingActive}
                sourceImage={session.sourceImage}
                trialImage={session.trialImage}
                maskCoverage={session.maskCoverage}
                maskSuggestion={session.maskSuggestion}
                maskBusy={session.maskBusy}
                maskEditorRef={session.maskEditorRef}
                panoramaImage={session.panoramaImage}
                busy={session.busy}
                task={session.task}
                health={session.health}
                entitlement={session.entitlement}
                downloadableImage={session.downloadableImage}
                paymentBusy={session.paymentBusy}
                paymentInfoOpen={session.paymentInfoOpen}
                isAuthenticated={isAuthenticated}
                panoramaStitchCost={session.panoramaStitchCost}
                onSetRightView={session.setRightView}
                onSelectPriorRender={session.viewPriorTrialRender}
                onSaveRenderToProject={session.saveRenderToProject}
                onMaskCoverageChange={session.setMaskCoverage}
                onUploadedPanoramaChange={session.fileHandler(session.setUploadedPanorama)}
                onDownloadResult={session.downloadResult}
                onTogglePaymentInfo={() => session.setPaymentInfoOpen((value) => !value)}
                onUnlockWithMemberPoints={session.unlockWithMemberPoints}
                onOpenPayment={session.openPayment}
              />

              <div className="grid gap-3 md:grid-cols-3">
                <div className="border-l-2 border-amber-500 bg-white p-4">
                  <Cuboid className="mb-2 h-5 w-5 text-amber-700" />
                  <p className="font-medium text-stone-900">空間母模</p>
                  <p className="mt-1 text-xs leading-5 text-stone-600">
                    尺寸與高度已納入任務；精準牆體與家具定位仍需 Blender 建模服務。
                  </p>
                </div>
                <div className="border-l-2 border-teal-600 bg-white p-4">
                  <Eye className="mb-2 h-5 w-5 text-teal-700" />
                  <p className="font-medium text-stone-900">一致性約束</p>
                  <p className="mt-1 text-xs leading-5 text-stone-600">
                    同一空間共用設定；接縫、極點與跨視角一致性需專用 ComfyUI workflow。
                  </p>
                </div>
                <div className="border-l-2 border-stone-500 bg-white p-4">
                  <AlertCircle className="mb-2 h-5 w-5 text-stone-700" />
                  <p className="font-medium text-stone-900">治理邊界</p>
                  <p className="mt-1 text-xs leading-5 text-stone-600">
                    成果僅供 StyleMatch 前期討論，不是施工圖、合約或 iSAFE 正式紀錄。
                  </p>
                </div>
              </div>
            </div>
          </div>
        </Tabs>
      </div>
    </div>
  );
}
