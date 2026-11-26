import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  fetchAiCapabilitiesAndHealth,
  fetchVideomcpCapabilities,
} from "../../api/aiGenerateApi.js";
import { getStyleById, normalizeStyleId } from "../../data/styleCatalog.js";
import { localStore } from "../../lib/localStore.js";
import {
  fillEmptyPanoramaDirections,
  getDirectionCompletionDisableReasons,
  getPanoramaGenerateDisableReasons,
  getUniqueSpacePhotoUrls,
  resolveEffectivePano360Mode,
} from "../../lib/panoramaFormHelpers.js";
import { PLAN_CHANGE_EVENT, isBusinessPlan, readActivePlan } from "../../lib/planAccess.js";
import { projectSpacePhotos } from "../../lib/spacePhotoContract.js";
import {
  DEFAULT_HEIGHT_NOTES,
  DEFAULT_REQUIREMENTS,
  DEFAULT_ROOM_SIZE,
  DEFAULT_VIEWPOINT,
  DIRECTION_FILL_COST_PER_IMAGE,
  IMAGE_GENERATION_COST,
  PANORAMA_GENERATION_COST,
  buildDefaultTrialPrompt,
  collectProjectMedia,
  creativeModeOptions,
  inputTypeOptions,
  lightingOptions,
  materialOptions,
  colorOptions,
  panoramaCaptureDirections,
  projectRequirements,
  proposalImagesFor,
  roomMediaKeys,
  roomPresets,
  stylePresets,
} from "../../components/ai-generate/aiGeneratePresets.js";
import { useGenerationPolling } from "./useGenerationPolling.js";
import { useSourceMediaUpload } from "./useSourceMediaUpload.js";
import { useTrialRenderWorkflow } from "./useTrialRenderWorkflow.js";

/**
 * Top-level session hook for AIGenerate: manages project/room/style form state,
 * capabilities/health, and composes media upload, polling, and trial render hooks.
 */
export function useAiGenerationSession({
  isAuthenticated = false,
  pointsPricing = null,
  refreshPoints = null,
  styleImages = [],
} = {}) {
  const [searchParams] = useSearchParams();
  const [database, setDatabase] = useState(() => localStore.getAll());
  const projects = database.projects || [];
  const styleTests = database.styleTests || [];

  const [projectId, setProjectId] = useState(searchParams.get("project") || projects[0]?.project_id || "");
  const [mode, setMode] = useState("image");
  const [style, setStyle] = useState(stylePresets[0]);
  const [space, setSpace] = useState(roomPresets[0]);
  const [requirements, setRequirements] = useState(DEFAULT_REQUIREMENTS);
  const [inputType, setInputType] = useState(inputTypeOptions[0]);
  const [creativeMode, setCreativeMode] = useState(creativeModeOptions[0]);
  const [lighting, setLighting] = useState(lightingOptions[0]);
  const [material, setMaterial] = useState(materialOptions[0]);
  const [colorPalette, setColorPalette] = useState(colorOptions[0]);
  const [trialPrompt, setTrialPrompt] = useState(() => buildDefaultTrialPrompt(stylePresets[0], roomPresets[0]));
  const [trialNegativePrompt, setTrialNegativePrompt] = useState("");
  const [trialCapabilities, setTrialCapabilities] = useState(null);
  const [conceptProviderVerified, setConceptProviderVerified] = useState(false);
  const [roomSize, setRoomSize] = useState(DEFAULT_ROOM_SIZE);
  const [heightNotes, setHeightNotes] = useState(DEFAULT_HEIGHT_NOTES);
  const [viewpoint, setViewpoint] = useState(DEFAULT_VIEWPOINT);
  const [health, setHealth] = useState(null);
  const [planId, setPlanId] = useState(readActivePlan);
  const [pano360Mode, setPano360Mode] = useState("pitch_locked_4dir");

  const suppressTaskPollIdRef = useRef(null);
  const refreshPointsRef = useRef(refreshPoints);
  refreshPointsRef.current = refreshPoints;

  const isTextOnlyMode = mode === "image" && inputType === "無圖片，純文字生成";

  const media = useSourceMediaUpload({
    isTextOnlyMode,
    trialCapabilities,
    onSpaceChange: setSpace,
    onStyleChange: setStyle,
    onTrialPromptChange: setTrialPrompt,
  });

  const selectedProject = projects.find((item) => item.project_id === projectId);
  const spacePhotoInputs = useMemo(
    () => projectSpacePhotos(selectedProject, roomMediaKeys[space] || []),
    [selectedProject, space],
  );
  const selectedPhoto = spacePhotoInputs.find(
    (photo) => photo.key === media.sourcePhotoKey && photo.url === media.sourceImage,
  );

  const projectStyleTest = styleTests.find((test) => test.user_email && test.user_email === selectedProject?.user_email);
  const projectStyleKey =
    selectedProject?.primary_style || projectStyleTest?.primary_style || normalizeStyleId(style) || "modern";
  const projectProposalImages = useMemo(
    () => proposalImagesFor(selectedProject, space, projectStyleKey, styleImages),
    [selectedProject, space, projectStyleKey, styleImages],
  );
  const importedMedia = useMemo(
    () => collectProjectMedia(selectedProject, space, projectProposalImages),
    [selectedProject, space, projectProposalImages],
  );

  const filledPanoramaCount = panoramaCaptureDirections.filter((dir) => Boolean(media.panoramaSources[dir.id])).length;
  const hasAnyPanoramaSource = filledPanoramaCount > 0;
  const effectivePano360Mode = resolveEffectivePano360Mode({
    panoramaSources: media.panoramaSources,
    selectedMode: pano360Mode,
  });
  const img2imgCost = pointsPricing?.ai_img2img?.cost ?? IMAGE_GENERATION_COST;
  const panoramaStitchCost = pointsPricing?.ai_panorama_360?.cost ?? PANORAMA_GENERATION_COST;
  const directionFillPerImage = pointsPricing?.ai_direction_fill?.cost ?? DIRECTION_FILL_COST_PER_IMAGE;
  // Server bills ai_direction_fill × missing directions; 0 photos = 4 directions.
  const directionFillCount = Math.max(1, 4 - Math.min(4, filledPanoramaCount));
  const directionFillCost = directionFillPerImage * directionFillCount;

  const uniqueSpacePhotoUrls = useMemo(
    () => getUniqueSpacePhotoUrls(spacePhotoInputs, typeof window !== "undefined" ? window.location.origin : ""),
    [spacePhotoInputs],
  );

  const commitGeneratedRevision = useCallback(
    (targetProjectId, revisionData, billingOptions) =>
      localStore.commitGeneratedRevision(targetProjectId, revisionData, billingOptions),
    [],
  );

  const polling = useGenerationPolling({
    mode,
    style,
    space,
    requirements,
    inputType,
    creativeMode,
    lighting,
    material,
    colorPalette,
    roomSize,
    heightNotes,
    viewpoint,
    sourceImage: media.sourceImage,
    sourceRevisionId: media.sourceRevisionId,
    sourcePhotoKey: media.sourcePhotoKey,
    selectedProject,
    projectId,
    spacePhotoInputs,
    selectedPhoto,
    importedMedia,
    floorPlan: media.floorPlan,
    uploadedPanorama: media.uploadedPanorama,
    panoramaSources: media.panoramaSources,
    pano360Mode: effectivePano360Mode,
    captureConfirmed: media.captureConfirmed,
    isAuthenticated,
    img2imgCost,
    panoramaStitchCost,
    directionFillCost,
    refreshPoints,
    setHealth,
    onLoadedPanoramaSources: media.setPanoramaSources,
    commitGeneratedRevision,
    suppressTaskPollIdRef,
  });

  const loadTrialCapabilities = useCallback(() => {
    fetchVideomcpCapabilities()
      .then((data) => {
        if (data) setTrialCapabilities(data);
      })
      .catch(() => {});
  }, []);

  const trial = useTrialRenderWorkflow({
    isTextOnlyMode,
    stagingActive: media.stagingActive,
    maskCoverageOk: media.maskCoverageOk,
    maskEditorRef: media.maskEditorRef,
    trialCapabilities,
    sourceImage: media.sourceImage,
    trialImage: media.trialImage,
    trialPrompt,
    trialNegativePrompt,
    style,
    space,
    requirements,
    lighting,
    material,
    colorPalette,
    selectedProject,
    projectId,
    isAuthenticated,
    pointsPricing,
    refreshPoints,
    loadTrialCapabilities,
    setTask: polling.setTask,
    commitGeneratedRevision,
    suppressTaskPollIdRef,
  });

  media.callbacksRef.current.onTrialError = trial.setTrialError;
  media.callbacksRef.current.onPanoramaUpload = () => {
    polling.setDirectionSet(null);
    polling.setDirectionReviewed(false);
  };

  const hasEmptyPanoramaSlot = panoramaCaptureDirections.some((dir) => !media.panoramaSources[dir.id]);
  const hasUnusedSpacePhoto = uniqueSpacePhotoUrls.some((url) => !Object.values(media.panoramaSources).includes(url));
  const autofillDisabledReason =
    Boolean(polling.busy) || polling.directionSetBusy
      ? "AI 運算或載入進行中，請稍候"
      : polling.directionSet
        ? "已載入補生成四方向圖組，無需自動填入"
        : !uniqueSpacePhotoUrls.length
          ? `「${space}」尚無已上傳照片可供自動填入`
          : !hasEmptyPanoramaSlot
            ? "前／右／後／左四方向皆已指定照片"
            : !hasUnusedSpacePhoto
              ? "候選照片皆已填入目前方向欄位（不重複填入相同照片）"
              : "";

  const directionCompletionDisableReasons = getDirectionCompletionDisableReasons({
    busy: polling.busy,
    directionSetBusy: polling.directionSetBusy,
    hasProject: Boolean(selectedProject),
    hasAuthAccess: isAuthenticated || isBusinessPlan(planId),
    comfyuiOnline: health?.comfyui === "online",
    hasAnySource: hasAnyPanoramaSource,
    conceptProviderVerified,
    captureConfirmed: media.captureConfirmed,
  });

  const panoramaGenerateDisableReasons = getPanoramaGenerateDisableReasons({
    busy: polling.busy,
    directionSetBusy: polling.directionSetBusy,
    hasProject: Boolean(selectedProject),
    hasAuthAccess: isAuthenticated || isBusinessPlan(planId),
    comfyuiOnline: health?.comfyui === "online",
    isPanoramaMode: mode === "panorama",
    filledCount: filledPanoramaCount,
    hasDirectionSet: polling.directionSet,
    directionReviewed: polling.directionReviewed,
    effectivePano360Mode,
  });

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    refreshPointsRef.current?.();
    const handleFocus = () => refreshPointsRef.current?.();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") refreshPointsRef.current?.();
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isAuthenticated]);

  useEffect(() => localStore.subscribe(() => setDatabase(localStore.getAll())), []);

  useEffect(() => {
    const refreshPlan = () => setPlanId(readActivePlan());
    window.addEventListener(PLAN_CHANGE_EVENT, refreshPlan);
    window.addEventListener("storage", refreshPlan);
    return () => {
      window.removeEventListener(PLAN_CHANGE_EVENT, refreshPlan);
      window.removeEventListener("storage", refreshPlan);
    };
  }, []);

  useEffect(() => {
    fetchAiCapabilitiesAndHealth()
      .then(({ schema, health: nextHealth, capabilities }) => {
        setConceptProviderVerified(schema?.concept_generation_enabled === true);
        setHealth(nextHealth);
        if (capabilities) setTrialCapabilities(capabilities);
      })
      .catch(() => {
        setConceptProviderVerified(false);
        setHealth({ comfyui: "offline" });
      });
  }, []);

  useEffect(() => {
    loadTrialCapabilities();
  }, [mode, loadTrialCapabilities]);

  useEffect(() => {
    if (!selectedProject) return;
    const projectStyle =
      selectedProject.primary_style ||
      projectStyleTest?.primary_style ||
      selectedProject.preferred_style ||
      selectedProject.style;
    setStyle(getStyleById(projectStyle).name);
    setRequirements(projectRequirements(selectedProject));
    media.setFloorPlan(importedMedia.floorPlan);
  }, [selectedProject, projectStyleTest?.primary_style, importedMedia.floorPlan, media.setFloorPlan]);

  useEffect(() => {
    setTrialPrompt((prev) => {
      if (!prev || prev.includes("風格") || prev.includes("客廳")) {
        return buildDefaultTrialPrompt(style, space);
      }
      return prev;
    });
  }, [space, style]);

  const handleAutoFillDirections = () => {
    if (autofillDisabledReason) return;
    media.setPanoramaSources((old) =>
      fillEmptyPanoramaDirections({
        currentSources: old,
        directions: panoramaCaptureDirections,
        candidateUrls: uniqueSpacePhotoUrls,
      }).nextSources,
    );
    polling.setDirectionReviewed(false);
  };

  const applyRevisionHandoff = useCallback(
    (project, revision) => {
      polling.setDirectionSet(null);
      polling.setDirectionReviewed(false);
      media.resetMediaSelection({ clearExtras: true });
      media.setSourceImage(revision?.image_url || "");
      media.setSourceRevisionId(revision?.revision_id || "");
      polling.setTask(null);
      if (project) {
        setProjectId(project.project_id || project.id);
        setMode("image");
        setInputType("3D 設計圖／場景");
      }
    },
    [polling.setDirectionReviewed, polling.setDirectionSet, polling.setTask, media.resetMediaSelection, media.setSourceImage, media.setSourceRevisionId],
  );

  const handleProjectChange = (nextProjectId) => {
    setProjectId(nextProjectId);
    polling.setDirectionSet(null);
    polling.setDirectionReviewed(false);
    polling.setTask(null);
    media.resetMediaSelection({ clearExtras: true });
  };

  const handleSpaceChange = (nextSpace) => {
    setSpace(nextSpace);
    polling.setDirectionSet(null);
    polling.setDirectionReviewed(false);
    polling.setTask(null);
    media.resetMediaSelection({ clearExtras: false });
  };

  const handleModeChange = (nextMode) => {
    setMode(nextMode);
    polling.setTask(null);
    polling.setError("");
  };

  return {
    projects,
    projectId,
    selectedProject,
    mode,
    handleModeChange,
    style,
    setStyle,
    space,
    handleSpaceChange,
    handleProjectChange,
    requirements,
    setRequirements,
    inputType,
    setInputType,
    creativeMode,
    setCreativeMode,
    lighting,
    setLighting,
    material,
    setMaterial,
    colorPalette,
    setColorPalette,
    trialPrompt,
    setTrialPrompt,
    trialNegativePrompt,
    setTrialNegativePrompt,
    trialCapabilities,
    isTextOnlyMode,
    conceptProviderVerified,
    roomSize,
    setRoomSize,
    heightNotes,
    setHeightNotes,
    viewpoint,
    setViewpoint,
    health,
    planId,
    spacePhotoInputs,
    selectedPhoto,
    importedMedia,
    filledPanoramaCount,
    pano360Mode: effectivePano360Mode,
    setPano360Mode,
    img2imgCost,
    panoramaStitchCost,
    directionFillPerImage,
    directionFillCount,
    directionFillCost,
    autofillDisabledReason,
    directionCompletionDisableReasons,
    panoramaGenerateDisableReasons,
    handleAutoFillDirections,
    applyRevisionHandoff,
    ...media,
    ...polling,
    ...trial,
  };
}
