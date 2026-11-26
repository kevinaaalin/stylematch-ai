import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSampleLivingRoomBlob, requestMaskSuggestions } from "../../api/aiGenerateApi.js";
import { analyzeImageStyleFallback } from "../../lib/imageStyleFallback.js";
import { EMPTY_PANORAMA_SOURCES } from "../../components/ai-generate/aiGeneratePresets.js";

/**
 * Manages uploaded source images, sample living room loading, 4-direction panorama uploads,
 * floorplan/panorama file readers, style fallback analysis, and Virtual Staging mask suggestions.
 */
export function useSourceMediaUpload({
  isTextOnlyMode = false,
  trialCapabilities = null,
  onSpaceChange,
  onStyleChange,
  onTrialPromptChange,
} = {}) {
  const [sourceImage, setSourceImage] = useState("");
  const [sourceRevisionId, setSourceRevisionId] = useState("");
  const [sourcePhotoKey, setSourcePhotoKey] = useState("");
  const [trialImage, setTrialImage] = useState("");
  const [stagingMode, setStagingMode] = useState(false);
  const [maskSuggestion, setMaskSuggestion] = useState(null);
  const [maskBusy, setMaskBusy] = useState(false);
  const [maskCoverage, setMaskCoverage] = useState(null);
  const [captureConfirmed, setCaptureConfirmed] = useState(false);
  const [panoramaSources, setPanoramaSources] = useState(EMPTY_PANORAMA_SOURCES);
  const [imageStyleAnalysis, setImageStyleAnalysis] = useState(null);
  const [floorPlan, setFloorPlan] = useState("");
  const [uploadedPanorama, setUploadedPanorama] = useState("");

  const maskEditorRef = useRef(null);
  const callbacksRef = useRef({
    onTrialError: null,
    onPanoramaUpload: null,
  });

  const stagingAvailable = Boolean(trialCapabilities?.staging_enabled);
  const stagingActive = !isTextOnlyMode && stagingAvailable && stagingMode;
  const maskCoverageOk = maskCoverage != null && maskCoverage >= 0.01 && maskCoverage <= 0.9;
  const activeStagingImage = sourceImage || trialImage;

  useEffect(() => {
    setMaskSuggestion(null);
    setMaskCoverage(null);
    if (!stagingActive || !activeStagingImage) return undefined;
    let cancelled = false;
    setMaskBusy(true);
    requestMaskSuggestions(activeStagingImage)
      .then((data) => {
        if (!cancelled) setMaskSuggestion(data);
      })
      .catch((err) => {
        if (!cancelled) callbacksRef.current.onTrialError?.(err.message);
      })
      .finally(() => {
        if (!cancelled) setMaskBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stagingActive, activeStagingImage]);

  const fileHandler = (setter) => (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const sourceImageHandler = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageStyleAnalysis(null);
    const reader = new FileReader();
    reader.onload = () => {
      setSourceImage(String(reader.result || ""));
      setSourceRevisionId("");
      setSourcePhotoKey("");
    };
    reader.readAsDataURL(file);
    try {
      setImageStyleAnalysis(await analyzeImageStyleFallback(file));
    } catch {
      setImageStyleAnalysis({
        confidence: 0,
        requires_confirmation: true,
        candidates: [],
        disclaimer: "無法讀取此圖片的本地特徵，請手動選擇設計風格。",
      });
    }
  };

  const panoramaSourceHandler = (directionId) => (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      callbacksRef.current.onPanoramaUpload?.();
      setPanoramaSources((current) => ({ ...current, [directionId]: String(reader.result || "") }));
    };
    reader.readAsDataURL(file);
  };

  const loadSampleLivingRoom = async () => {
    try {
      const blob = await fetchSampleLivingRoomBlob("/home-showcase/living-room-before.jpg");
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        setSourceImage(dataUrl);
        setTrialImage(dataUrl);
        setSourceRevisionId("");
        setSourcePhotoKey("");
        onSpaceChange?.("客廳");
        onStyleChange?.("現代極簡");
        onTrialPromptChange?.("北歐極簡現代客廳，保留自然開闊格局，質感家具與溫潤採光");
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      console.error("載入範例照片失敗", err);
    }
  };

  const resetMediaSelection = useCallback(({ clearExtras = false } = {}) => {
    setCaptureConfirmed(false);
    setPanoramaSources(EMPTY_PANORAMA_SOURCES);
    setSourceImage("");
    setSourceRevisionId("");
    setSourcePhotoKey("");
    if (clearExtras) {
      setImageStyleAnalysis(null);
      setUploadedPanorama("");
      setFloorPlan("");
    }
  }, []);

  return {
    sourceImage,
    setSourceImage,
    sourceRevisionId,
    setSourceRevisionId,
    sourcePhotoKey,
    setSourcePhotoKey,
    trialImage,
    setTrialImage,
    stagingMode,
    setStagingMode,
    maskSuggestion,
    maskBusy,
    maskCoverage,
    setMaskCoverage,
    maskEditorRef,
    stagingAvailable,
    stagingActive,
    maskCoverageOk,
    captureConfirmed,
    setCaptureConfirmed,
    panoramaSources,
    setPanoramaSources,
    imageStyleAnalysis,
    setImageStyleAnalysis,
    floorPlan,
    setFloorPlan,
    uploadedPanorama,
    setUploadedPanorama,
    callbacksRef,
    fileHandler,
    sourceImageHandler,
    panoramaSourceHandler,
    loadSampleLivingRoom,
    resetMediaSelection,
  };
}
