import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Cuboid,
  CreditCard,
  Crown,
  Download,
  Eye,
  FileImage,
  History,
  ImagePlus,
  Layers3,
  Loader2,
  Orbit,
  SlidersHorizontal,
  Upload,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import PanoramaViewer from "@/components/ai/PanoramaViewer";
import StagingMaskEditor from "@/components/ai/StagingMaskEditor";
import { styleImages } from "@/components/styletest/styleImageData";
import { localStore } from "@/lib/localStore";
import ProjectRevisionPicker from "@/components/ai/ProjectRevisionPicker";
import { imageTaskBelongsToProject } from "@/lib/imageTaskOwnership";
import RecentRevisionLauncher from "@/components/ai/RecentRevisionLauncher";
import { useRevisionHandoff } from "@/components/ai/useRevisionHandoff";
import { isBusinessPlan, PLAN_CHANGE_EVENT, readActivePlan, requireBusinessPlan } from "@/lib/planAccess";
import { Link, useSearchParams } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { STYLE_CATALOG, getStyleById, normalizeStyleId } from "@/data/styleCatalog";
import { analyzeImageStyleFallback } from "@/lib/imageStyleFallback";
import { projectSpacePhotos, sourcePhotoResults } from "@/lib/spacePhotoContract";
import { isPdfMediaUrl, normalizeImageSourceMediaUrls } from "@/lib/floorPlanMedia";
import {
  fillEmptyPanoramaDirections,
  getDirectionCompletionDisableReasons,
  getPanoramaGenerateDisableReasons,
  getUniqueSpacePhotoUrls,
} from "@/lib/panoramaFormHelpers";

import { API_ORIGIN, localDevelopmentToken, memberAuthHeaders, notifyMemberGate } from '@/lib/deploymentConfig';
import { taskImageDataUrl } from '@/lib/aiTaskImage';
import { useAuth } from "@/lib/authContext";
import { projectClaimSnapshot, unlockAiTaskWithPoints } from "@/lib/structuredSpaceApi";
const API_BASE = `${API_ORIGIN}/api/v1`;
const AI_TASK_SESSION_KEY = "stylematch_ai_current_task_v1";
// Fallbacks only; button labels read the server /api/v1/points/pricing payload via useAuth().pointsPricing.
const IMAGE_GENERATION_COST = 10;
const PANORAMA_GENERATION_COST = 15;
const DIRECTION_FILL_COST_PER_IMAGE = 10;
const stylePresets = STYLE_CATALOG.map(({ name }) => name);
const roomPresets = ["客廳", "餐廳", "客餐廳（開放式）", "主臥室", "次臥室", "書房", "廚房", "衛浴", "辦公室", "商業空間", "接待／門市", "其他"];
const inputTypeOptions = ["空間實景照片", "3D 設計圖／場景", "手繪草圖", "平面配置圖", "無圖片，純文字生成"];
const creativeModeOptions = ["維持格局與主要物件", "保留格局，重新設計家具與材質", "保留主要物件，調整風格與照明", "自由創意重新設計"];
const lightingOptions = ["自然光", "自然光＋室內燈具", "明亮均勻照明", "溫暖情境照明", "商業展示照明", "維持原圖光線"];
const materialOptions = ["不指定", "自然木質", "石材與金屬", "清水模與灰泥", "玻璃與霧面金屬", "織品與藤編", "維持原圖材質"];
const colorOptions = ["不指定", "米白與暖灰", "大地色系", "黑白灰", "自然木色", "低飽和莫蘭迪", "品牌識別色", "維持原圖色彩"];
const panoramaCaptureDirections = [
  { id: "front", label: "前方 0°", yaw: 0 },
  { id: "right", label: "右方 90°", yaw: 90 },
  { id: "back", label: "後方 180°", yaw: 180 },
  { id: "left", label: "左方 270°", yaw: 270 },
];
const roomMediaKeys = {
  客廳: ["living_room"],
  餐廳: ["dining_room"],
  "客餐廳（開放式）": ["living_room", "dining_room"],
  主臥室: ["master_bedroom"],
  次臥室: ["bedroom1", "bedroom2"],
  書房: ["study_room", "study"],
  廚房: ["kitchen"],
  衛浴: ["bathroom"],
  辦公室: ["office"],
  商業空間: ["commercial_space"],
  "接待／門市": ["reception", "commercial_space"],
  其他: [],
};
const roomStyleOffsets = { 客廳: 0, 餐廳: 1, "客餐廳（開放式）": 0, 主臥室: 2, 次臥室: 3, 書房: 4, 廚房: 5, 衛浴: 6, 辦公室: 1, 商業空間: 5, "接待／門市": 0, 其他: 7 };
const readableTraditionalChineseError = (value, fallback) => {
  const message = typeof value === "string" ? value.trim() : "";
  const hasChinese = /[\u3400-\u9fff]/u.test(message);
  const hasEncodingArtifacts = /�|ï¿½|Ã|Â|æ|ç|嚙|銝|鈭|憭|蝣|閬|隞|餈/u.test(message);
  return message && hasChinese && !hasEncodingArtifacts ? message : fallback;
};

const requestHeaders = (idempotencyKey, purpose, caseAuthorization = "*") => {
  let devToken = "";
  try {
    devToken = localDevelopmentToken();
  } catch {
    devToken = "";
  }
  return {
    "Content-Type": "application/json",
    ...(devToken ? { Authorization: `Bearer ${devToken}` } : {}),
    ...memberAuthHeaders(),
    "X-Tenant-Id": "tenant_local_tigi",
    "X-Organization-Id": "org_local_headquarter",
    "X-Purpose": purpose,
    "X-Consent-Ref": "consent_local_trial",
    "X-Trace-Id": `tr_stylematch_${Date.now()}`,
    "X-Server-Role": "headquarter",
    "X-Case-Role": "owner",
    "X-Case-Authorization": caseAuthorization,
    "Idempotency-Key": idempotencyKey,
  };
};

function UploadField({ label, hint, preview, onChange, disabled = false }) {
  return (
    <label className="block rounded-md border border-dashed border-stone-300 bg-white p-3 transition hover:border-amber-500">
      <span className="flex items-center gap-2 text-sm font-medium text-stone-800"><Upload className="h-4 w-4" />{label}</span>
      <span className="mt-1 block text-xs text-stone-500">{hint}</span>
      <input className="sr-only" type="file" accept="image/*" disabled={disabled} onChange={onChange} />
      {preview && !isPdfMediaUrl(preview) && <img src={preview} alt={`${label}預覽`} className="mt-3 h-24 w-full rounded object-cover" />}
    </label>
  );
}

function StatusPill({ online, health }) {
  const providerLabel = health?.adapter === "vgpumcp" && health?.vgpumcp?.configured
    ? "vGPUMCP L4 GPU"
    : health?.cloud_image?.configured
      ? "Google Gemini AI"
      : "ComfyUI / AI 算圖引擎";
  return (
    <div className={`flex items-center gap-2 text-sm ${online ? "text-emerald-700" : "text-rose-700"}`}>
      {online ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
      {providerLabel}：{online ? "已就緒" : "未連線，請檢查後端算圖服務或 ComfyUI 8188"}
    </div>
  );
}

function proposalImagesFor(project, room, styleKey) {
  if (!project) return [];
  const roomKeys = roomMediaKeys[room] || [];
  const proposalSpaces = project.design_proposal?.spaces
    || project.proposal_media?.design_proposal
    || project.proposal_images_by_room
    || {};
  const directRoomImages = roomKeys
    .flatMap((key) => proposalSpaces[key]?.images || proposalSpaces[key] || [])
    .filter(Boolean);
  if (directRoomImages.length) return [...new Set(directRoomImages)].slice(0, 6);

  const generated = project.proposal_images || project.generated_images || project.design_images || [];
  if (generated.length) {
    const start = roomStyleOffsets[room] % generated.length;
    const count = room === "客餐廳（開放式）" ? 4 : 3;
    return Array.from({ length: Math.min(count, generated.length) }, (_, index) => generated[(start + index) % generated.length]).filter(Boolean);
  }

  const candidates = styleImages.filter((image) => image.style.includes(styleKey));
  const library = candidates.length ? candidates : styleImages;
  const start = roomStyleOffsets[room] % library.length;
  const count = room === "客餐廳（開放式）" ? 4 : 3;
  return Array.from({ length: Math.min(count, library.length) }, (_, index) => library[(start + index) % library.length]?.src).filter(Boolean);
}

function collectProjectMedia(project, room, proposalImages) {
  if (!project) return { floorPlan: "", excludedPdfFloorPlan: false, roomImages: [], referenceImages: [], all: [] };
  const media = project.proposal_media || {};
  const spacePhotos = media.space_photos || project.space_photos || {};
  const roomImages = (roomMediaKeys[room] || [])
    .flatMap((key) => spacePhotos[key] || [])
    .filter(Boolean);
  const rawFloorPlan = spacePhotos.floor_plan?.[0] || project.floor_plan_url || "";
  const excludedPdfFloorPlan = isPdfMediaUrl(rawFloorPlan);
  const floorPlan = excludedPdfFloorPlan ? "" : rawFloorPlan;
  const referenceImages = [...new Set(proposalImages.filter(Boolean))];
  return {
    floorPlan,
    excludedPdfFloorPlan,
    roomImages,
    referenceImages,
    all: normalizeImageSourceMediaUrls([floorPlan, ...roomImages, ...referenceImages]),
  };
}

function projectRequirements(project) {
  if (!project) return "自然採光、動線清楚、材質一致，保留實際住宅尺度。";
  return [
    project.atmosphere_description,
    project.special_requirements,
    project.room_layout && `格局：${project.room_layout}`,
    project.material_grade && `材質等級：${project.material_grade}`,
    project.budget_range && `預算範圍：${project.budget_range}`,
  ].filter(Boolean).join("；") || "自然採光、動線清楚、材質一致，保留實際住宅尺度。";
}

export default function AIGenerate() {
  const { isAuthenticated, pointsBalance, pointsPricing, refreshPoints, openAuthModal } = useAuth();
  const [searchParams] = useSearchParams();
  const [database, setDatabase] = useState(() => localStore.getAll());
  const projects = database.projects || [];
  const styleTests = database.styleTests || [];
  const [projectId, setProjectId] = useState(searchParams.get("project") || projects[0]?.project_id || "");
  const [mode, setMode] = useState("image");
  const [style, setStyle] = useState(stylePresets[0]);
  const [space, setSpace] = useState(roomPresets[0]);
  const [requirements, setRequirements] = useState("自然採光、動線清楚、材質一致，保留實際住宅尺度。");
  const [inputType, setInputType] = useState(inputTypeOptions[0]);
  const [creativeMode, setCreativeMode] = useState(creativeModeOptions[0]);
  const [lighting, setLighting] = useState(lightingOptions[0]);
  const [material, setMaterial] = useState(materialOptions[0]);
  const [colorPalette, setColorPalette] = useState(colorOptions[0]);
  const [sourceImage, setSourceImage] = useState("");
  const [sourceRevisionId, setSourceRevisionId] = useState("");
  const [sourcePhotoKey, setSourcePhotoKey] = useState("");
  const [trialImage, setTrialImage] = useState("");
  const [trialPrompt, setTrialPrompt] = useState("北歐風格客廳，自然採光、動線清楚、開闊格局與溫潤質感");
  const [trialNegativePrompt, setTrialNegativePrompt] = useState("");
  const [trialBusy, setTrialBusy] = useState(false);
  const [trialError, setTrialError] = useState("");
  const [trialSavedNotice, setTrialSavedNotice] = useState("");
  const [currentTrialRender, setCurrentTrialRender] = useState(null);
  const [trialCapabilities, setTrialCapabilities] = useState(null);
  const [stagingMode, setStagingMode] = useState(false);
  const [maskSuggestion, setMaskSuggestion] = useState(null);
  const [maskBusy, setMaskBusy] = useState(false);
  const [maskCoverage, setMaskCoverage] = useState(null);
  const [rightView, setRightView] = useState("canvas");
  const maskEditorRef = useRef(null);
  const pollTimerRef = useRef(null);
  const isTextOnlyMode = mode === "image" && inputType === "無圖片，純文字生成";
  const stagingAvailable = Boolean(trialCapabilities?.staging_enabled);
  const stagingActive = !isTextOnlyMode && stagingAvailable && stagingMode;
  const maskCoverageOk = maskCoverage != null && maskCoverage >= 0.01 && maskCoverage <= 0.9;
  const [trialHistory, setTrialHistory] = useState(() => {
    try {
      return JSON.parse(window.localStorage.getItem("stylematch_trial_renders") || "[]");
    } catch {
      return [];
    }
  });
  const [captureConfirmed, setCaptureConfirmed] = useState(false);
  const [conceptProviderVerified, setConceptProviderVerified] = useState(false);
  const [directionSet, setDirectionSet] = useState(null);
  const [directionSetBusy, setDirectionSetBusy] = useState(false);
  const [directionReviewed, setDirectionReviewed] = useState(false);
  const savingTask = useRef(null);
  const refreshPointsRef = useRef(refreshPoints);
  refreshPointsRef.current = refreshPoints;
  const [panoramaSources, setPanoramaSources] = useState({ front: "", right: "", back: "", left: "" });
  const [imageStyleAnalysis, setImageStyleAnalysis] = useState(null);
  const [roomSize, setRoomSize] = useState({ length: "5.2", width: "4.0", clearHeight: "2.8" });
  const [heightNotes, setHeightNotes] = useState("FH 280 cm；如有樑位請依平面圖 BH／UBH 標示。");
  const [viewpoint, setViewpoint] = useState("空間中央，視線高度 150 cm");
  const [task, setTask] = useState(() => {
    try {
      const cached = JSON.parse(window.sessionStorage.getItem(AI_TASK_SESSION_KEY));
      return imageTaskBelongsToProject(cached, projects.find((item) => item.project_id === projectId)) ? cached : null;
    } catch {
      return null;
    }
  });
  const busy = Boolean(task && ["queued", "running"].includes(task.status));
  const [health, setHealth] = useState(null);
  const [error, setError] = useState("");
  const [entitlement, setEntitlement] = useState(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentInfoOpen, setPaymentInfoOpen] = useState(false);
  const [floorPlan, setFloorPlan] = useState("");
  const [uploadedPanorama, setUploadedPanorama] = useState("");
  const [planId, setPlanId] = useState(readActivePlan);
  const selectedProject = projects.find((item) => item.project_id === projectId);
  const spacePhotoInputs = projectSpacePhotos(selectedProject, roomMediaKeys[space] || []);
  const selectedPhoto = spacePhotoInputs.find((photo) => photo.key === sourcePhotoKey && photo.url === sourceImage);
  const handoffError = useRevisionHandoff(projects, (project, revision) => {
    setDirectionSet(null);
    setDirectionReviewed(false);
    setCaptureConfirmed(false);
    setPanoramaSources({ front: "", right: "", back: "", left: "" });
    setUploadedPanorama("");
    setFloorPlan("");
    setSourceImage(revision?.image_url || "");
    setSourceRevisionId(revision?.revision_id || "");
    setSourcePhotoKey("");
    setTask(null);
    setImageStyleAnalysis(null);
    if (project) { setProjectId(project.project_id || project.id); setMode("image"); setInputType("3D 設計圖／場景"); }
  });
  const projectStyleTest = styleTests.find((test) => test.user_email && test.user_email === selectedProject?.user_email);
  const projectStyleKey = selectedProject?.primary_style
    || projectStyleTest?.primary_style
    || normalizeStyleId(style)
    || "modern";
  const projectProposalImages = useMemo(
    () => proposalImagesFor(selectedProject, space, projectStyleKey),
    [selectedProject, space, projectStyleKey]
  );
  const importedMedia = useMemo(
    () => collectProjectMedia(selectedProject, space, projectProposalImages),
    [selectedProject, space, projectProposalImages]
  );

  const filledPanoramaCount = Object.values(panoramaSources).filter(Boolean).length;
  const hasAnyPanoramaSource = filledPanoramaCount > 0;
  const img2imgCost = pointsPricing?.ai_img2img?.cost ?? IMAGE_GENERATION_COST;
  const panoramaStitchCost = pointsPricing?.ai_panorama_360?.cost ?? PANORAMA_GENERATION_COST;
  const directionFillPerImage = pointsPricing?.ai_direction_fill?.cost ?? DIRECTION_FILL_COST_PER_IMAGE;
  // Server bills ai_direction_fill × number of AI-generated (missing) directions; 0 photos = 4 directions.
  const directionFillCount = Math.max(1, 4 - Math.min(4, filledPanoramaCount));
  const directionFillCost = directionFillPerImage * directionFillCount;
  const uniqueSpacePhotoUrls = useMemo(
    () => getUniqueSpacePhotoUrls(spacePhotoInputs, typeof window !== "undefined" ? window.location.origin : ""),
    [spacePhotoInputs]
  );
  const hasEmptyPanoramaSlot = panoramaCaptureDirections.some((dir) => !panoramaSources[dir.id]);
  const hasUnusedSpacePhoto = uniqueSpacePhotoUrls.some((url) => !Object.values(panoramaSources).includes(url));
  const autofillDisabledReason =
    Boolean(busy) || directionSetBusy
      ? "AI 運算或載入進行中，請稍候"
      : directionSet
        ? "已載入補生成四方向圖組，無需自動填入"
        : !uniqueSpacePhotoUrls.length
          ? `「${space}」尚無已上傳照片可供自動填入`
          : !hasEmptyPanoramaSlot
            ? "前／右／後／左四方向皆已指定照片"
            : !hasUnusedSpacePhoto
              ? "候選照片皆已填入目前方向欄位（不重複填入相同照片）"
              : "";

  const directionCompletionDisableReasons = getDirectionCompletionDisableReasons({
    busy,
    directionSetBusy,
    hasProject: Boolean(selectedProject),
    hasAuthAccess: isAuthenticated || isBusinessPlan(planId),
    comfyuiOnline: health?.comfyui === "online",
    hasAnySource: hasAnyPanoramaSource,
    conceptProviderVerified,
    captureConfirmed,
  });

  const panoramaGenerateDisableReasons = getPanoramaGenerateDisableReasons({
    busy,
    directionSetBusy,
    hasProject: Boolean(selectedProject),
    hasAuthAccess: isAuthenticated || isBusinessPlan(planId),
    comfyuiOnline: health?.comfyui === "online",
    isPanoramaMode: mode === "panorama",
    filledCount: filledPanoramaCount,
    hasDirectionSet: directionSet,
    directionReviewed,
  });

  const handleAutoFillDirections = () => {
    if (autofillDisabledReason) return;
    setPanoramaSources((old) => fillEmptyPanoramaDirections({
      currentSources: old,
      directions: panoramaCaptureDirections,
      candidateUrls: uniqueSpacePhotoUrls,
    }).nextSources);
    setDirectionReviewed(false);
  };

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    refreshPointsRef.current();
    const handleFocus = () => refreshPointsRef.current();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") refreshPointsRef.current();
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const refresh = () => setDatabase(localStore.getAll());
    return localStore.subscribe(refresh);
  }, []);

  useEffect(() => {
    const refreshPlan = () => setPlanId(readActivePlan());
    window.addEventListener(PLAN_CHANGE_EVENT, refreshPlan);
    window.addEventListener("storage", refreshPlan);
    return () => { window.removeEventListener(PLAN_CHANGE_EVENT, refreshPlan); window.removeEventListener("storage", refreshPlan); };
  }, []);


  useEffect(() => {
    fetch(`${API_BASE}/ai/direction-completion/schema`).then((response) => response.ok ? response.json() : null).then((data) => setConceptProviderVerified(data?.concept_generation_enabled === true)).catch(() => setConceptProviderVerified(false));
    fetch(`${API_BASE}/ai/health`)
      .then((response) => response.json())
      .then((data) => {
        const engineOnline = data.local_image?.status === "online"
          || data.comfyui === "online"
          || (data.adapter === "vgpumcp" && Boolean(data.vgpumcp?.configured))
          || Boolean(data.cloud_image?.configured);
        setHealth({ ...data, comfyui: engineOnline ? "online" : "offline" });
      })
      .catch(() => setHealth({ comfyui: "offline" }));
  }, []);

  useEffect(() => {
    if (task) window.sessionStorage.setItem(AI_TASK_SESSION_KEY, JSON.stringify(task));
    else window.sessionStorage.removeItem(AI_TASK_SESSION_KEY);
  }, [task]);

  useEffect(() => {
    if (!selectedProject) return;
    const projectStyle = selectedProject.primary_style
      || projectStyleTest?.primary_style
      || selectedProject.preferred_style
      || selectedProject.style;
    const matchedStyle = getStyleById(projectStyle).name;
    setStyle(matchedStyle);
    setRequirements(projectRequirements(selectedProject));
    setFloorPlan(importedMedia.floorPlan);
  }, [selectedProject, projectStyleTest?.primary_style, importedMedia.floorPlan]);

  useEffect(() => {
    if (!task || !["queued", "running"].includes(task.status)) return undefined;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`${API_BASE}/ai/image-tasks/${task.ai_task_id}`, {
          headers: requestHeaders(`stylematch-status-${task.ai_task_id}`, "stylematch_ai_task_status", selectedProject?.case_code || "*"),
        });
        const data = await response.json();
        setTask(data.task);
        if (data.task?.status === "failed") {
          setError(readableTraditionalChineseError(data.task.error, "AI 圖片生成失敗，請稍後再試。"));
          if (isAuthenticated) refreshPoints();
        } else if (data.task?.status === "completed") {
          if (isAuthenticated) refreshPoints();
        }
      } catch (pollError) {
        setError(readableTraditionalChineseError(pollError.message, "無法取得 AI 圖片生成進度，請確認服務連線後再試。"));
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [selectedProject?.case_code, task]);

  useEffect(() => {
    if (task?.status !== "completed") {
      setEntitlement(null);
      return;
    }
    const query = new URLSearchParams(window.location.search);
    const sessionId = query.get("session_id");
    const suffix = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : "";
    setPaymentBusy(true);
    fetch(`${API_BASE}/ai/image-tasks/${task.ai_task_id}/download-entitlement${suffix}`, {
      headers: requestHeaders(`stylematch-entitlement-${task.ai_task_id}`, "stylematch_download_entitlement", selectedProject?.case_code || "*"),
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(readableTraditionalChineseError(data.message, "無法確認付款與下載權限，請稍後再試。"));
        setEntitlement(data.entitlement);
        if (sessionId) window.history.replaceState({}, "", `${window.location.pathname}#/AIGenerate`);
      })
      .catch((requestError) => setError(readableTraditionalChineseError(requestError.message, "無法確認付款與下載權限，請稍後再試。")))
      .finally(() => setPaymentBusy(false));
  }, [task?.ai_task_id, task?.status]);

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
    reader.onload = () => { setSourceImage(String(reader.result || "")); setSourceRevisionId(""); setSourcePhotoKey(""); };
    reader.readAsDataURL(file);
    try {
      setImageStyleAnalysis(await analyzeImageStyleFallback(file));
    } catch {
      setImageStyleAnalysis({ confidence: 0, requires_confirmation: true, candidates: [], disclaimer: "無法讀取此圖片的本地特徵，請手動選擇設計風格。" });
    }
  };

  const panoramaSourceHandler = (directionId) => (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDirectionSet(null);
      setDirectionReviewed(false);
      setPanoramaSources((current) => ({ ...current, [directionId]: String(reader.result || "") }));
    };
    reader.readAsDataURL(file);
  };

  const loadTrialCapabilities = () => {
    fetch(`${API_BASE}/stylematch/videomcp/capabilities`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setTrialCapabilities(data);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadTrialCapabilities();
  }, [mode]);

  useEffect(() => {
    setTrialPrompt((prev) => {
      if (!prev || prev.includes("風格") || prev.includes("客廳")) {
        return `${style}風格${space}，自然採光、動線清楚、開闊格局與溫潤質感`;
      }
      return prev;
    });
  }, [space, style]);

  const loadSampleLivingRoom = async () => {
    try {
      const response = await fetch("/home-showcase/living-room-before.jpg");
      const blob = await response.blob();
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        setSourceImage(dataUrl);
        setTrialImage(dataUrl);
        setSourceRevisionId("");
        setSourcePhotoKey("");
        setSpace("客廳");
        setStyle("現代極簡");
        setTrialPrompt("北歐極簡現代客廳，保留自然開闊格局，質感家具與溫潤採光");
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      console.error("載入範例照片失敗", err);
    }
  };

  const activeStagingImage = sourceImage || trialImage;
  useEffect(() => {
    setMaskSuggestion(null);
    setMaskCoverage(null);
    if (!stagingActive || !activeStagingImage) return undefined;
    let cancelled = false;
    setMaskBusy(true);
    fetch(`${API_BASE}/stylematch/videomcp/mask-suggestions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference_image: activeStagingImage }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || `擺設範圍建議失敗 (${res.status})`);
        if (!cancelled) setMaskSuggestion(data);
      })
      .catch((err) => {
        if (!cancelled) setTrialError(err.message);
      })
      .finally(() => {
        if (!cancelled) setMaskBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stagingActive, activeStagingImage]);

  const buildResolvedPrompt = () => {
    const parts = [];
    const promptText = trialPrompt?.trim();
    if (promptText) {
      parts.push(promptText);
    } else {
      parts.push(`${style}風格${space}`);
    }

    const defaultReq = "自然採光、動線清楚、材質一致，保留實際住宅尺度。";
    const reqText = requirements?.trim();
    if (reqText && reqText !== defaultReq && !parts.some((p) => p.includes(reqText))) {
      parts.push(`需求：${reqText}`);
    }

    if (lighting && lighting !== "不指定" && lighting !== "維持原圖光線" && !parts.some((p) => p.includes(lighting))) {
      parts.push(`照明：${lighting}`);
    }
    if (material && material !== "不指定" && material !== "維持原圖材質" && !parts.some((p) => p.includes(material))) {
      parts.push(`材質：${material}`);
    }
    if (colorPalette && colorPalette !== "不指定" && colorPalette !== "維持原圖色彩" && !parts.some((p) => p.includes(colorPalette))) {
      parts.push(`色系：${colorPalette}`);
    }

    return parts.join("；");
  };

  const startImageGeneration = async () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const resolvedPrompt = buildResolvedPrompt();
    if (isTextOnlyMode) {
      setTrialBusy(true);
      setTrialError("");
      setRightView("canvas");
      setCurrentTrialRender({
        render_id: null,
        ai_task_id: null,
        mode: "txt2img",
        status: "queued",
        prompt: resolvedPrompt,
      });
      try {
        const selectedStyleProfile = getStyleById(style);
        const createRes = await fetch(`${API_BASE}/ai/image-tasks`, {
          method: "POST",
          headers: requestHeaders(
            `stylematch-txt2img-${crypto.randomUUID()}`,
            "stylematch_design_recommendation_draft",
            selectedProject?.case_code || "*"
          ),
          body: JSON.stringify({
            prompt: resolvedPrompt,
            negative_prompt: trialNegativePrompt?.trim() || selectedStyleProfile.negative_prompt,
            style_id: selectedStyleProfile.id,
            style_catalog_version: "stylematch.style-catalog.v1",
            stylematch_project_id: selectedProject?.stylematch_project_id || projectId || null,
            case_code: selectedProject?.case_code || null,
            project: projectClaimSnapshot(selectedProject),
            width: 1024,
            height: 1024,
            output_type: "perspective_draft",
            proposal_scope: "stylematch_pre_match_concept",
            source_media_urls: [],
            source_media_count: 0,
            operation: {
              input_type: "無圖片，純文字生成",
              space,
              style,
            },
          }),
        });
        const createJson = await createRes.json().catch(() => ({}));
        if (!createRes.ok) {
          notifyMemberGate(createJson.code);
          if (createJson.code === "UNAUTHORIZED" || createJson.code === "EMAIL_NOT_VERIFIED" || createRes.status === 401) {
            throw new Error("使用純文字文生圖需先登入會員並完成 Email 驗證。");
          }
          throw new Error(readableTraditionalChineseError(createJson.message, createJson.message || `建立文生圖任務失敗 (${createRes.status})`));
        }
        const createdTask = createJson.task;
        if (!createdTask?.ai_task_id) {
          throw new Error("伺服器未回傳任務編號。");
        }
        setTask(createdTask);
        if (isAuthenticated) refreshPoints();
        const historyItem = {
          render_id: createdTask.ai_task_id,
          ai_task_id: createdTask.ai_task_id,
          mode: "txt2img",
          prompt: resolvedPrompt,
          created_at: new Date().toISOString(),
          status: createdTask.status || "queued",
        };
        const updatedHistory = [historyItem, ...trialHistory.filter((i) => i.render_id !== createdTask.ai_task_id)].slice(0, 20);
        setTrialHistory(updatedHistory);
        try {
          window.localStorage.setItem("stylematch_trial_renders", JSON.stringify(updatedHistory));
        } catch {
          // ignore
        }
        setCurrentTrialRender({
          render_id: createdTask.ai_task_id,
          ai_task_id: createdTask.ai_task_id,
          mode: "txt2img",
          status: createdTask.status || "queued",
          prompt: resolvedPrompt,
        });

        const finalizeTxt2Img = async (finalTask) => {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          if (finalTask.status === "completed") {
            const authImageUrl = await taskImageDataUrl(
              `${API_BASE}/ai/image-tasks/${finalTask.ai_task_id}/image`,
              selectedProject?.case_code || "*"
            );
            setTask(finalTask);
            setCurrentTrialRender({
              render_id: finalTask.ai_task_id,
              ai_task_id: finalTask.ai_task_id,
              mode: "txt2img",
              status: "completed",
              prompt: resolvedPrompt,
              beforeUrl: null,
              afterUrl: authImageUrl,
              task: finalTask,
            });
          } else {
            const failMsg = readableTraditionalChineseError(finalTask.error, finalTask.error || "純文字生成失敗，請調整描述後重試。");
            setTask(finalTask);
            setCurrentTrialRender((prev) => ({ ...prev, status: "failed", message: failMsg }));
            setTrialError(failMsg);
          }
          if (isAuthenticated) refreshPoints();
          setTrialBusy(false);
          const syncedHistory = updatedHistory.map((h) =>
            h.render_id === finalTask.ai_task_id ? { ...h, status: finalTask.status } : h
          );
          setTrialHistory(syncedHistory);
          try {
            window.localStorage.setItem("stylematch_trial_renders", JSON.stringify(syncedHistory));
          } catch {
            // ignore
          }
        };

        if (["completed", "failed"].includes(createdTask.status)) {
          await finalizeTxt2Img(createdTask);
          return;
        }

        const pollDeadline = Date.now() + 660_000;
        let consecutiveErrors = 0;
        pollTimerRef.current = setInterval(async () => {
          if (Date.now() >= pollDeadline) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setTrialBusy(false);
            setTrialError("文生圖等待逾時，請稍後至紀錄查看或重試。");
            return;
          }
          try {
            const statRes = await fetch(`${API_BASE}/ai/image-tasks/${createdTask.ai_task_id}`, {
              headers: requestHeaders(
                `stylematch-txt2img-status-${createdTask.ai_task_id}`,
                "stylematch_ai_task_status",
                selectedProject?.case_code || "*"
              ),
            });
            if (!statRes.ok) {
              consecutiveErrors += 1;
              if (consecutiveErrors >= 10) {
                throw new Error(`無法取得文生圖進度 (${statRes.status})`);
              }
              return;
            }
            consecutiveErrors = 0;
            const statData = await statRes.json();
            const latest = statData.task;
            if (!latest) return;
            setTask(latest);
            if (["completed", "failed"].includes(latest.status)) {
              await finalizeTxt2Img(latest);
            } else {
              setCurrentTrialRender((prev) => ({
                ...prev,
                status: latest.status,
              }));
            }
          } catch (pollErr) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setTrialBusy(false);
            setTrialError(pollErr.message || "取得文生圖狀態失敗");
          }
        }, 2500);
      } catch (txtErr) {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setTrialBusy(false);
        setTrialError(txtErr.message || "啟動純文字生成失敗");
      }
      return;
    }

    const activeImage = sourceImage || trialImage;
    if (!activeImage) {
      setTrialError("請先上傳空間照片、點選「載入範例客廳照片」，或於輸入類型切換為「無圖片，純文字生成」。");
      return;
    }
    const stagingMask = stagingActive ? maskEditorRef.current?.toDataUrl() : null;
    if (stagingActive && (!stagingMask || !maskCoverageOk)) {
      setTrialError("請先確認擺設範圍（需介於照片的 1% 至 90%）。");
      return;
    }
    const budget = trialCapabilities?.trial_budget;
    if (budget && !budget.can_cover_job) {
      setTrialError(`全站公開試用總額度（${budget.total_cap ?? 200} units）已用盡，無法啟動新彩現。`);
      return;
    }
    setTrialBusy(true);
    setTrialError("");
    setRightView("canvas");
    try {
      const authHeaders = isAuthenticated ? memberAuthHeaders() : {};
      const createRes = await fetch(`${API_BASE}/stylematch/videomcp/renders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          reference_image: activeImage,
          style_id: getStyleById(style).id,
          room: space,
          free_text: resolvedPrompt,
          negative_prompt: trialNegativePrompt?.trim() || undefined,
          ...(stagingActive ? { mode: "staging", mask_image: stagingMask } : {}),
        }),
      });
      if (!createRes.ok) {
        const errJson = await createRes.json().catch(() => ({}));
        notifyMemberGate(errJson.code);
        throw new Error(errJson.message || `建立任務失敗 (${createRes.status})`);
      }
      const createData = await createRes.json();
      const { render_id, capability_token } = createData;

      const historyItem = {
        render_id,
        capability_token,
        prompt: resolvedPrompt,
        created_at: new Date().toISOString(),
        status: "awaiting_authorization",
      };
      const updatedHistory = [historyItem, ...trialHistory.filter((i) => i.render_id !== render_id)].slice(0, 20);
      setTrialHistory(updatedHistory);
      try {
        window.localStorage.setItem("stylematch_trial_renders", JSON.stringify(updatedHistory));
      } catch {
        // ignore
      }

      setCurrentTrialRender({
        render_id,
        capability_token,
        status: "awaiting_authorization",
        beforeUrl: `${API_BASE}/stylematch/videomcp/renders/${render_id}/before?token=${capability_token}`,
      });

      const runRes = await fetch(`${API_BASE}/stylematch/videomcp/renders/${render_id}/run`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
          ...(capability_token ? { "X-Render-Capability": capability_token } : {}),
        },
      });
      if (!runRes.ok) {
        const errJson = await runRes.json().catch(() => ({}));
        if (isAuthenticated) refreshPoints();
        throw new Error(errJson.message || `啟動運算失敗 (${runRes.status})`);
      }
      if (isAuthenticated) refreshPoints();
      setCurrentTrialRender((prev) => ({ ...prev, status: "running" }));

      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      pollTimerRef.current = setInterval(async () => {
        try {
          const statRes = await fetch(`${API_BASE}/stylematch/videomcp/renders/${render_id}`, {
            headers: {
              ...authHeaders,
              ...(capability_token ? { "X-Render-Capability": capability_token } : {}),
            },
          });
          if (statRes.ok) {
            const statData = await statRes.json();
            setCurrentTrialRender((prev) => ({
              ...prev,
              ...statData,
              beforeUrl: `${API_BASE}/stylematch/videomcp/renders/${render_id}/before?token=${capability_token}`,
              afterUrl:
                statData.status === "completed"
                  ? `${API_BASE}/stylematch/videomcp/renders/${render_id}/after?token=${capability_token}`
                  : null,
            }));
            if (
              statData.final ||
              statData.status === "completed" ||
              statData.status === "failed" ||
              statData.status === "unknown" ||
              statData.status === "low_change"
            ) {
              if (pollTimerRef.current) {
                clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
              }
              setTrialBusy(false);
              if (statData.status === "low_change") {
                setTrialError(statData.message || "本次生成變化過小，已自動退回點數／額度，請調整風格描述後重試");
              } else if (statData.status === "failed") {
                setTrialError(statData.message || "AI 彩現失敗，點數已自動退回至您的錢包。");
              }
              if (isAuthenticated) refreshPoints();
              loadTrialCapabilities();
              const syncedHistory = updatedHistory.map((h) =>
                h.render_id === render_id ? { ...h, status: statData.status } : h
              );
              setTrialHistory(syncedHistory);
              try {
                window.localStorage.setItem("stylematch_trial_renders", JSON.stringify(syncedHistory));
              } catch {
                // ignore
              }
            }
          }
        } catch {
          // ignore transient poll errors
        }
      }, 2000);
    } catch (startErr) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      setTrialBusy(false);
      setTrialError(startErr.message || "啟動彩現運算失敗");
    }
  };

  const saveRenderToProject = async () => {
    if (!selectedProject || !currentTrialRender?.afterUrl) return;
    setTrialError("");
    setTrialSavedNotice("");
    try {
      await localStore.commitGeneratedRevision(
        selectedProject.project_id,
        {
          image_url: currentTrialRender.afterUrl,
          image_role: "ai_reference",
          prompt: currentTrialRender.prompt || trialPrompt,
          source_task_id: currentTrialRender.render_id,
          task_status: "completed",
          space,
        },
        {
          type: "space_image_generation",
          cost: 0,
          paidByMemberPoints: isAuthenticated,
          serverCost:
            currentTrialRender.mode === "txt2img"
              ? (pointsPricing?.ai_txt2img?.cost ?? 10)
              : currentTrialRender.staging
                ? (pointsPricing?.ai_staging?.cost ?? 10)
                : (pointsPricing?.ai_restyle?.cost ?? 10),
          idempotencyKey: `trial-task-${currentTrialRender.render_id}`,
        }
      );
      setTrialSavedNotice("已成功將 AI 彩現成果儲存至專案提案圖！");
    } catch (err) {
      console.error("儲存至專案失敗", err);
      setTrialError(err.message || "儲存至專案失敗，請稍後再試");
    }
  };

  const viewPriorTrialRender = async (item) => {
    if (item.mode === "txt2img") {
      const taskId = item.ai_task_id || item.render_id;
      setTrialError("");
      setRightView("canvas");
      setCurrentTrialRender({
        ...item,
        beforeUrl: null,
        afterUrl: null,
      });
      if (item.status === "completed" && taskId) {
        try {
          const authImageUrl = await taskImageDataUrl(
            `${API_BASE}/ai/image-tasks/${taskId}/image`,
            selectedProject?.case_code || "*"
          );
          setCurrentTrialRender({
            ...item,
            beforeUrl: null,
            afterUrl: authImageUrl,
          });
        } catch (err) {
          setTrialError(err.message || "載入文生圖結果失敗");
        }
      }
      return;
    }
    setCurrentTrialRender({
      ...item,
      beforeUrl: `${API_BASE}/stylematch/videomcp/renders/${item.render_id}/before?token=${item.capability_token}`,
      afterUrl:
        item.status === "completed"
          ? `${API_BASE}/stylematch/videomcp/renders/${item.render_id}/after?token=${item.capability_token}`
          : null,
    });
    setRightView("canvas");
  };

  const generate = async (completeDirections = false) => {
    setError("");
    setTask(null);
    const panorama = mode === "panorama";
    try {
      if (!isAuthenticated) {
        requireBusinessPlan(panorama ? "360° 環景生成" : "空間創意彩現");
      }
      if (!selectedProject) throw new Error("請先選擇 StyleMatch 專案。");
      if (!panorama && sourcePhotoKey && !selectedPhoto) throw new Error("原始照片已變動，請重新選取。");
      if (!panorama && spacePhotoInputs.length && !sourceImage) throw new Error("請先選擇一張空間原始照片，每張原圖各自生成對應參考圖。");
      if (panorama && completeDirections && !captureConfirmed) throw new Error("請確認共同拍攝中心；零照片時請確認接受純概念設計。");
      if (panorama && !completeDirections && new Set(Object.values(panoramaSources).filter(Boolean)).size !== 4) throw new Error("請先補齊四方向參考圖，或提供四個已知方向。");
      if (panorama && !completeDirections && directionSet && !directionReviewed) throw new Error("請先核對四方向的門窗、家具、重疊與接縫。");
    } catch (accessError) {
      setError(accessError.message);
      return;
    }
    const panoramaSourceEntries = panoramaCaptureDirections.map((direction) => ({
      ...direction,
      media_url: panoramaSources[direction.id],
    }));
    if (panorama && !completeDirections && panoramaSourceEntries.some((entry) => !entry.media_url)) {
      setError("請依序上傳前、右、後、左四個方向的空間照片，再生成 360° 環景圖。");
      return;
    }
    const openPlanNote = space === "客餐廳（開放式）"
      ? "The living and dining zones are one continuous open-plan room. Preserve a single shared ceiling, floor, wall openings, circulation axis and coherent furniture scale across both zones."
      : "";
    const geometry = `${roomSize.length}m x ${roomSize.width}m, clear height ${roomSize.clearHeight}m. ${heightNotes}`;
    const controlledDesign = `Input type: ${inputType}. Creative mode: ${creativeMode}. Lighting: ${lighting}. Material: ${material}. Color palette: ${colorPalette}.`;
    const selectedStyleProfile = getStyleById(style);
    const styleDirection = `${selectedStyleProfile.prompt}. Preferred palette: ${selectedStyleProfile.palette.join(", ")}. Preferred materials: ${selectedStyleProfile.materials.join(", ")}.`;
    const prompt = panorama
      ? `Create one seamless 360-degree equirectangular panorama of one ${space}, ${style} interior from four ordered source photos: front 0 degrees, right 90 degrees, back 180 degrees, and left 270 degrees. Calibrate the shared camera center and horizon before perspective-to-ERP projection; stitch geometry first, then fill only missing ceiling or floor regions and inpaint seams. ${styleDirection} ${openPlanNote} ${controlledDesign} Room geometry: ${geometry}. Camera: ${viewpoint}. ${requirements}. Preserve wall openings, furniture identity, scale, material and lighting consistency around the entire room. Photorealistic architectural visualization, exact 2:1 projection, no people, no text, no duplicated furniture, seamless left and right edges.`
      : `Professional interior design visualization of a ${space}, ${style} style. ${styleDirection} ${openPlanNote} ${controlledDesign} ${requirements}. Room geometry: ${geometry}. Photorealistic, practical layout, coherent lighting, wide angle, no people.`;

    try {
      const response = await fetch(`${API_BASE}/ai/image-tasks`, {
        method: "POST",
        headers: requestHeaders(
          `stylematch-${panorama ? "panorama" : "image"}-${crypto.randomUUID()}`,
          panorama ? "stylematch_single_room_panorama_draft" : "stylematch_design_recommendation_draft",
          selectedProject?.case_code || "*"
        ),
        body: JSON.stringify({
          prompt: completeDirections ? (panoramaSourceEntries.some((entry) => entry.media_url)
            ? `${prompt} Some directions are unknown. Infer missing views only inside the masked region of the same room. One fixed camera center, shared wall layout, consistent materials and lighting. Unknown regions are an AI design hypothesis, not a measured reconstruction.`
            : `Create one seamless full-sphere 360-degree equirectangular 2:1 concept panorama of a single ${space}. No site photos exist; all geometry is hypothetical. ${styleDirection} ${openPlanNote} ${controlledDesign} Requested room dimensions: ${geometry}. ${requirements}. One shared camera center and level horizon, continuous floor and ceiling, coherent furniture and lighting, seamless wrap boundary, not an ordinary perspective photograph.`) : prompt,
          negative_prompt: selectedStyleProfile.negative_prompt,
          style_id: selectedStyleProfile.id,
          style_catalog_version: "stylematch.style-catalog.v1",
          stylematch_project_id: selectedProject?.stylematch_project_id || projectId || null,
          case_code: selectedProject?.case_code || null,
          project: projectClaimSnapshot(selectedProject),
          width: panorama ? 1536 : 1024,
          height: panorama ? 768 : 768,
          output_type: panorama ? "equirectangular_2_1" : "perspective_draft",
          proposal_scope: "stylematch_pre_match_concept",
          operation: { parent_asset_id: panorama ? null : (sourceRevisionId || null), source_image_url: panorama ? null : (sourceImage || null), space,
            ...(!panorama ? { creative_mode: creativeMode } : {}),
            ...(selectedPhoto && !panorama ? { source_photo_room: selectedPhoto.room, source_photo_number: selectedPhoto.index + 1 } : {}),
            ...(panorama ? { direction_completion: completeDirections, derived_direction_task_id: !completeDirections ? directionSet?.task_id || null : null, direction_review_confirmed: !completeDirections && directionReviewed } : {}) },
          room: space,
          room_geometry: { ...roomSize, height_notes: heightNotes },
          viewpoint,
          source_media_urls: normalizeImageSourceMediaUrls(panorama ? panoramaSourceEntries.map((entry) => entry.media_url) : selectedPhoto ? [selectedPhoto.url] : [
            sourceImage,
            ...importedMedia.referenceImages,
            floorPlan,
            ...importedMedia.all,
          ]),
          source_media_count: normalizeImageSourceMediaUrls(panorama ? panoramaSourceEntries.map((entry) => entry.media_url) : selectedPhoto ? [selectedPhoto.url] : [
            sourceImage,
            ...importedMedia.referenceImages,
            floorPlan,
            ...importedMedia.all,
          ]).length,
          source_content: {
            atmosphere_description: selectedProject?.atmosphere_description || null,
            special_requirements: selectedProject?.special_requirements || null,
            room_layout: selectedProject?.room_layout || null,
            material_grade: selectedProject?.material_grade || null,
            primary_style: selectedProject?.primary_style || null,
            input_type: inputType,
            creative_mode: creativeMode,
            lighting,
            material,
            color_palette: colorPalette,
            panorama_capture: panorama ? {
              input_mode: completeDirections ? (panoramaSourceEntries.some((entry) => entry.media_url) ? "partial_direction_completion" : "concept_direction_completion") : "four_direction_photos",
              concept_only_confirmed: completeDirections && !panoramaSourceEntries.some((entry) => entry.media_url) && captureConfirmed,
              ordered_sources: completeDirections ? panoramaSourceEntries.filter((entry) => entry.media_url) : panoramaSourceEntries,
              shared_center_confirmed: captureConfirmed,
              horizontal_fov_degrees: 100,
              processing_order: [
                "camera_calibration",
                "perspective_to_equirectangular_projection",
                "four_direction_stitching",
                "missing_area_fill",
                "seam_inpainting",
              ],
              output_projection: "equirectangular_2_1",
            } : null,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        notifyMemberGate(data.code);
        throw new Error(readableTraditionalChineseError(data.message, "無法建立 AI 圖片生成任務，請稍後再試。"));
      }
      setTask(data.task);
      if (isAuthenticated) refreshPoints();
      setHealth((value) => ({ ...value, comfyui: "online" }));
    } catch (requestError) {
      setError(readableTraditionalChineseError(requestError.message, "無法建立 AI 圖片生成任務，請確認服務連線後再試。"));
    }
  };

  const loadDirectionReferences = async () => {
    setDirectionSetBusy(true);
    setError("");
    try {
      const response = await fetch(`${API_BASE}/ai/image-tasks/${task.ai_task_id}/direction-references`, {
        headers: requestHeaders(`direction-set-${task.ai_task_id}`, "stylematch_direction_reference_read", selectedProject?.case_code || "*"),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "四方向參考圖尚未就緒，請確認後端已更新。");
      if (result.ordered_sources?.length !== 4 || !result.known_pixels_preserved || !result.shared_scene) throw new Error("四方向共同底圖或原圖保留檢查未通過。");
      setDirectionSet(result);
      setDirectionReviewed(false);
      setPanoramaSources(Object.fromEntries(result.ordered_sources.map((view) => [view.id, view.media_url])));
    } catch (loadError) { setError(loadError.message); }
    finally { setDirectionSetBusy(false); }
  };
  const generatedImage = task?.status === "completed" ? `${task.image_url}?v=${task.updated_at}` : "";
  const panoramaImage = uploadedPanorama || (mode === "panorama" ? generatedImage : "");
  const downloadableImage = mode === "panorama" ? panoramaImage : generatedImage;

  useEffect(() => {
    if (!imageTaskBelongsToProject(task, selectedProject) || !generatedImage || !task?.ai_task_id) return;
    const alreadySaved = (selectedProject.reference_revisions || []).some((item) => item.source_task_id === task.ai_task_id);
    if (alreadySaved || savingTask.current === task.ai_task_id) return;
    savingTask.current = task.ai_task_id;
    const panorama = task.requested_output_type === "equirectangular_2_1";
    localStore.commitGeneratedRevision(selectedProject.project_id, {
      image_url: generatedImage,
      image_role: task.requested_output_type === "equirectangular_2_1" ? "ai_panorama" : "ai_reference",
      prompt: task.prompt || "",
      source_task_id: task.ai_task_id,
      task_status: task.status,
      workflow_version: task.workflow_version,
      checkpoint: task.checkpoint,
      parent_asset_id: task.operation?.parent_asset_id || null,
      source_image_url: task.operation?.source_image_url || null,
      source_photo_room: task.operation?.source_photo_room || null,
      source_photo_number: task.operation?.source_photo_number || null,
      space: task.operation?.space || space,
    }, {
      type: panorama ? "space_panorama_generation" : "space_image_generation",
      cost: isAuthenticated ? 0 : (panorama ? panoramaStitchCost : img2imgCost),
      paidByMemberPoints: isAuthenticated,
      serverCost: panorama ? (task.operation?.direction_completion ? directionFillCost : panoramaStitchCost) : img2imgCost,
      idempotencyKey: `ai-task-${task.ai_task_id}`,
    }).catch((saveError) => setError(saveError.message)).finally(() => { savingTask.current = null; });
  }, [generatedImage, selectedProject, space, task]);

  const downloadResult = async () => {
    if (!downloadableImage || !task?.ai_task_id || !entitlement?.download_unlocked) return;
    const filename = `StyleMatch-${selectedProject?.case_code || "proposal"}-${space}-${mode === "panorama" ? "360-panorama" : "design-draft"}.png`;
    try {
      const response = await fetch(`${API_BASE}/ai/image-tasks/${task.ai_task_id}/download`, {
        headers: requestHeaders(`stylematch-download-${task.ai_task_id}`, "stylematch_paid_file_download", selectedProject?.case_code || "*"),
      });
      if (!response.ok) throw new Error("下載失敗");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } catch {
      setError("下載失敗，請確認付款與下載權限後再試一次。");
    }
  };

  const unlockWithMemberPoints = async () => {
    if (!task?.ai_task_id || task?.status !== "completed") return;
    setError("");
    setPaymentBusy(true);
    try {
      const res = await unlockAiTaskWithPoints(task.ai_task_id);
      if (res.entitlement) {
        setEntitlement(res.entitlement);
        setPaymentInfoOpen(false);
      }
      await refreshPoints();
    } catch (err) {
      setError(readableTraditionalChineseError(err.message, "點數解鎖下載失敗，請確認點數餘額。"));
    } finally {
      setPaymentBusy(false);
    }
  };

  const openPayment = async (useSandbox = false) => {
    if (task?.status !== "completed") return;
    setError("");
    setPaymentBusy(true);
    try {
      const endpoint = useSandbox
        ? `${API_BASE}/ai/image-tasks/${task.ai_task_id}/sandbox-checkout`
        : `${API_BASE}/ai/image-tasks/${task.ai_task_id}/checkout-session`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: requestHeaders(`stylematch-checkout-${task.ai_task_id}${useSandbox ? "-sandbox" : ""}`, "stylematch_download_checkout", selectedProject?.case_code || "*"),
        body: JSON.stringify(useSandbox ? { payment_method: "sandbox_dev" } : {}),
      });
      const data = await response.json();
      if (!response.ok) {
        if (!useSandbox && data.code === "PAYMENT_PROVIDER_NOT_CONFIGURED") {
          const fallbackRes = await fetch(`${API_BASE}/ai/image-tasks/${task.ai_task_id}/sandbox-checkout`, {
            method: "POST",
            headers: requestHeaders(`stylematch-checkout-${task.ai_task_id}-sandbox`, "stylematch_download_checkout", selectedProject?.case_code || "*"),
            body: JSON.stringify({ payment_method: "sandbox_dev" }),
          });
          const fallbackData = await fallbackRes.json();
          if (fallbackRes.ok && fallbackData.entitlement?.download_unlocked) {
            setEntitlement(fallbackData.entitlement);
            setPaymentInfoOpen(false);
            return;
          }
        }
        throw new Error(readableTraditionalChineseError(data.message, "無法建立安全付款頁面，請稍後再試。"));
      }
      if (data.entitlement?.download_unlocked) {
        setEntitlement(data.entitlement);
        setPaymentInfoOpen(false);
        return;
      }
      if (!data.checkout_url) throw new Error("付款服務未回傳結帳頁面網址。");
      window.location.assign(data.checkout_url);
    } catch (requestError) {
      setError(readableTraditionalChineseError(requestError.message, "無法開啟安全付款頁面，請稍後再試。"));
    } finally {
      setPaymentBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 py-7">
      <div className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6 lg:px-8">
        <header className="border-b border-stone-200 pb-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900"><Wand2 className="h-4 w-4" />StyleMatch AI 設計提案工作室</span>
            <span className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs text-stone-600">StyleMatch AI v8.2.0 · TIGI R9.1 Candidate</span>
          </div>
          <h1 className="text-3xl font-bold text-stone-950">AI 空間設計與 360° 環景</h1>
          <p className="mt-2 max-w-3xl text-stone-600">沿用 StyleMatch 專案資料，產生單張空間創意彩現或單一空間 360°×180° 環景提案。</p>
        </header>

        <div className="flex flex-wrap items-center gap-3 border border-stone-200 bg-white p-4 text-sm">
          <span className={`rounded-md px-3 py-1.5 font-medium ${(isAuthenticated || isBusinessPlan(planId)) ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-700"}`}>
            {isAuthenticated ? `已登入點數：${pointsBalance} 點` : isBusinessPlan(planId) ? "商業方案已啟用" : "需登入或升級商業方案"}
          </span>
          <span className="text-stone-600"><Coins className="mr-1 inline h-4 w-4" />文生圖 {pointsPricing?.ai_txt2img?.cost ?? 10} 點／空間彩現 {img2imgCost} 點／補生成方向圖 {directionFillPerImage} 點／張／360° 環景拼接 {panoramaStitchCost} 點</span>
          {!isAuthenticated && !isBusinessPlan(planId) && <IconTooltipButton asChild size="icon" variant="outline" label="查看點數與方案"><Link to={createPageUrl("PricingPlans")}><Crown className="h-4 w-4" /></Link></IconTooltipButton>}
        </div>

        {projectId && !selectedProject && <p role="alert">找不到指定專案，請重新選擇專案。</p>}
        <RecentRevisionLauncher projects={projects} target="AIGenerate" disabled={Boolean(busy)} />
        {handoffError && <p role="alert">{handoffError}</p>}
        {mode === "image" && <ProjectRevisionPicker target="ReferenceCanvas" project={selectedProject} value={sourceRevisionId} disabled={Boolean(busy)} onSelect={(revision) => { setSourcePhotoKey(""); setSourceRevisionId(revision.revision_id); setSourceImage(revision.image_url); setInputType("3D 設計圖／場景"); setImageStyleAnalysis(null); }} />}
        <Tabs value={mode} onValueChange={(value) => { setMode(value); setTask(null); setError(""); }}>
          <TabsList className="grid h-auto w-full max-w-md grid-cols-2">
            <TabsTrigger value="image" className="gap-2 py-2"><ImagePlus className="h-4 w-4" />單張空間創意彩現</TabsTrigger>
            <TabsTrigger value="panorama" className="gap-2 py-2"><Orbit className="h-4 w-4" />單一空間 360°</TabsTrigger>
          </TabsList>

          <div className="mt-5 grid gap-5 lg:grid-cols-[390px_minmax(0,1fr)]">
            <Card className="border-stone-200 shadow-sm">
              <CardHeader><CardTitle className="text-lg">提案輸入</CardTitle></CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <label className="mb-2 block text-sm font-medium">StyleMatch 專案</label>
                  <select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={projectId} disabled={Boolean(busy) || directionSetBusy} onChange={(event) => { setProjectId(event.target.value); setDirectionSet(null); setDirectionReviewed(false); setCaptureConfirmed(false); setSourceImage(""); setSourceRevisionId(""); setTask(null); setImageStyleAnalysis(null); setPanoramaSources({ front: "", right: "", back: "", left: "" }); setUploadedPanorama(""); setFloorPlan(""); }}>
                    <option value="">未連結專案</option>
                    {projects.map((project) => <option key={project.project_id} value={project.project_id}>{project.case_code || project.project_id}</option>)}
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium">單一空間</label>
                  <select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={space} disabled={Boolean(busy) || directionSetBusy} onChange={(event) => { setSpace(event.target.value); setSourcePhotoKey(""); setSourceImage(""); setSourceRevisionId(""); setDirectionSet(null); setDirectionReviewed(false); setCaptureConfirmed(false); setPanoramaSources({ front: "", right: "", back: "", left: "" }); setTask(null); }}>
                    {roomPresets.map((room) => <option key={room}>{room}</option>)}
                  </select>
                </div>

                {mode === "panorama" ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50/50 p-3">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-stone-900">四方向參考圖與缺失方向補生成</p>
                        <p className="mt-1 text-xs leading-5 text-stone-600">站在同一位置、同一相機高度，依前、右、後、左順序拍攝，相鄰畫面需保留重疊區域。</p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-amber-800">{filledPanoramaCount}/4</span>
                    </div>
                    <div className="mb-3 space-y-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full bg-white"
                        disabled={Boolean(autofillDisabledReason)}
                        onClick={handleAutoFillDirections}
                      >
                        用此空間照片自動填入四方向
                      </Button>
                      {autofillDisabledReason && (
                        <p className="text-xs text-stone-600">{autofillDisabledReason}</p>
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {panoramaCaptureDirections.map((direction) => (
                        <div key={direction.id}>
                        <UploadField
                          key={direction.id}
                          label={direction.label}
                          hint="JPG、PNG、WebP"
                          preview={panoramaSources[direction.id]}
                          disabled={Boolean(busy) || directionSetBusy}
                          onChange={panoramaSourceHandler(direction.id)}
                        />
                        {!directionSet && <select aria-label={`${direction.label}選用專案照片`} disabled={Boolean(busy)} className="mt-1 w-full border bg-white p-2 text-sm" value="" onChange={(event) => {
                          const photo = spacePhotoInputs.find((item) => item.key === event.target.value);
                          if (photo) { setPanoramaSources((old) => ({ ...old, [direction.id]: new URL(photo.url, window.location.origin).href })); setDirectionReviewed(false); }
                        }}><option value="">選用此空間已上傳照片</option>{spacePhotoInputs.map((photo) => <option key={photo.key} value={photo.key}>原圖 {photo.index + 1}</option>)}</select>}
                        {directionSet && <p className="mt-1 text-xs">{directionSet.inferred_directions.includes(direction.id) ? "AI 推估方向，非現場照片" : "原始方向投影＋缺口修補"}</p>}
                        </div>
                      ))}
                    </div>
                    <label className="mt-3 flex gap-2 text-sm"><input type="checkbox" checked={captureConfirmed} onChange={(event) => setCaptureConfirmed(event.target.checked)} />{Object.values(panoramaSources).some(Boolean) ? "已確認方向配置、同一空間與共同拍攝中心。未確認真實方位時，以前／右／後／左為準。" : "零照片：我接受依空間尺寸與設計需求產生四方向純概念圖，全部內容皆為 AI 推估，不代表現場重建。"}</label>
                    {!Object.values(panoramaSources).some(Boolean) && !conceptProviderVerified && <p className="mt-2 text-sm text-amber-900">零照片模式暫未開放：目前模型尚未通過真正 360° ERP 品質驗收。請先提供已知方向照片。</p>}
                    <Button type="button" variant="outline" className="mt-3 w-full" disabled={directionCompletionDisableReasons.length > 0} onClick={() => generate(true)}>補生成四方向參考圖（AI 生成 {directionFillCount} 個方向 × {directionFillPerImage} 點 = {directionFillCost} 點）</Button>
                    {directionCompletionDisableReasons.length > 0 && (
                      <p className="mt-1.5 text-xs text-amber-800">無法點擊：{directionCompletionDisableReasons.join("；")}</p>
                    )}
                    {task?.status === "completed" && task.operation?.direction_completion && <Button type="button" variant="outline" className="mt-2 w-full" disabled={directionSetBusy} onClick={loadDirectionReferences}>{directionSetBusy ? "檢查並取出四方向中…" : "檢查並載入四方向參考圖"}</Button>}
                    {directionSet && <div className="mt-3 text-sm"><p>{directionSet.concept_only ? "四圖為同一底圖的純概念設計，沒有現場照片佐證。" : "四圖來自同一底圖；原圖未遮罩區域已保留。"}自動檢查不代表門窗與家具正確。</p><label className="mt-2 flex gap-2"><input type="checkbox" checked={directionReviewed} onChange={(event) => setDirectionReviewed(event.target.checked)} />已逐方向檢查門窗、家具、光線、重疊與左右接縫，接受 AI 推估內容後交給 360° 接合。</label></div>}
                    <p className="mt-3 text-xs leading-5 text-amber-900">系統會先校正與投影，再接合四方向照片並修補缺口與接縫；不是把四張照片當成切換選項。手機錄影與掃描資料之後也會轉成相同方向影格後進入此流程。</p>
                  </div>
                ) : (
                  <div className="rounded-md border border-amber-200 bg-amber-50/50 p-3">
                    {spacePhotoInputs.length > 0 && <div className="mb-4 space-y-3">
                      <p className="text-sm font-semibold">原圖 → 參考圖（一張對一張）</p>
                      {spacePhotoInputs.map((photo) => {
                        const results = sourcePhotoResults(selectedProject, photo);
                        return <div key={photo.key} className="rounded border border-stone-300 bg-white p-3">
                          <Button variant="outline" disabled={Boolean(busy)} onClick={() => { setSourcePhotoKey(photo.key); setSourceImage(photo.url); setSourceRevisionId(""); setInputType("空間實景照片"); }}>選用{space}原圖 {photo.index + 1}{selectedPhoto?.key === photo.key ? "（已選）" : ""}</Button>
                          <div className="mt-2 flex flex-wrap gap-2"><img src={photo.url} alt={`${space}原圖 ${photo.index + 1}`} className="h-20 w-24 object-contain" />{results.map((result) => <img key={result.revision_id} src={result.image_url} alt={`${space}原圖 ${photo.index + 1}的參考圖`} className="h-20 w-24 object-contain" />)}</div>
                          <p className="mt-1 text-sm">{results.length ? `已生成 ${results.length} 個版本，核准狀態請至提案圖確認檢視` : "尚未生成對應參考圖"}</p>
                        </div>;
                      })}
                    </div>}
                    <UploadField label="自行上傳空間圖片（或 3D 設計圖）" hint="JPG、PNG、WebP；建議 16:9 或 4:3，避免過度裁切" preview={isTextOnlyMode ? "" : (sourceImage || trialImage)} onChange={sourceImageHandler} disabled={isTextOnlyMode || trialBusy} />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" variant="outline" size="sm" className="text-xs" onClick={() => { if (isTextOnlyMode) setInputType("空間實景照片"); loadSampleLivingRoom(); }}>載入範例客廳照片</Button>
                        <Button
                          type="button"
                          variant={isTextOnlyMode ? "default" : "outline"}
                          size="sm"
                          className={isTextOnlyMode ? "text-xs bg-amber-600 text-white hover:bg-amber-700" : "text-xs"}
                          onClick={() => {
                            if (isTextOnlyMode) {
                              setInputType("空間實景照片");
                            } else {
                              setInputType("無圖片，純文字生成");
                              setStagingMode(false);
                            }
                          }}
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
                          onClick={() => {
                            setSourceImage("");
                            setTrialImage("");
                            setSourceRevisionId("");
                            setSourcePhotoKey("");
                          }}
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
                            onClick={() => setStagingMode((v) => !v)}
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
                        <div className="mt-2 flex flex-wrap gap-2">{imageStyleAnalysis.candidates.map((candidate) => <button type="button" key={candidate.id} onClick={() => setStyle(candidate.name)} className="border border-amber-300 bg-white px-2 py-1 hover:border-amber-600">{candidate.name} {candidate.percentage}%</button>)}</div>
                      </div>
                    )}
                    <p className="mt-2 text-xs leading-5 text-amber-900">上傳圖片會作為構圖與空間關係參考；若選擇「維持格局」，系統應優先保留牆體、開口與主要物件位置。</p>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  <div><label className="mb-2 block text-sm font-medium">輸入類型</label><select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={inputType} onChange={(event) => { const next = event.target.value; setInputType(next); if (next === "無圖片，純文字生成") setStagingMode(false); }}>{inputTypeOptions.map((item) => <option key={item}>{item}</option>)}</select></div>
                  <div><label className="mb-2 block text-sm font-medium">創意模式</label><select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={creativeMode} onChange={(event) => setCreativeMode(event.target.value)}>{creativeModeOptions.map((item) => <option key={item}>{item}</option>)}</select></div>
                  <div><label className="mb-2 block text-sm font-medium">風格分類</label><select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={style} onChange={(event) => setStyle(event.target.value)}>{stylePresets.map((item) => <option key={item}>{item}</option>)}</select></div>
                  <div><label className="mb-2 block text-sm font-medium">照明選項</label><select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={lighting} onChange={(event) => setLighting(event.target.value)}>{lightingOptions.map((item) => <option key={item}>{item}</option>)}</select></div>
                  <div><label className="mb-2 block text-sm font-medium">材質（選填）</label><select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={material} onChange={(event) => setMaterial(event.target.value)}>{materialOptions.map((item) => <option key={item}>{item}</option>)}</select></div>
                  <div><label className="mb-2 block text-sm font-medium">顏色（選填）</label><select className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={colorPalette} onChange={(event) => setColorPalette(event.target.value)}>{colorOptions.map((item) => <option key={item}>{item}</option>)}</select></div>
                </div>

                <TabsContent value="panorama" className="m-0 space-y-4">
                  <div className="grid grid-cols-3 gap-2">
                    <div><label className="mb-1 block text-xs text-stone-600">長度 m</label><Input value={roomSize.length} onChange={(event) => setRoomSize((value) => ({ ...value, length: event.target.value }))} /></div>
                    <div><label className="mb-1 block text-xs text-stone-600">寬度 m</label><Input value={roomSize.width} onChange={(event) => setRoomSize((value) => ({ ...value, width: event.target.value }))} /></div>
                    <div><label className="mb-1 block text-xs text-stone-600">淨高 m</label><Input value={roomSize.clearHeight} onChange={(event) => setRoomSize((value) => ({ ...value, clearHeight: event.target.value }))} /></div>
                  </div>
                  <div><label className="mb-2 block text-sm font-medium">高度與樑位</label><Textarea rows={2} value={heightNotes} onChange={(event) => setHeightNotes(event.target.value)} /></div>
                  <div><label className="mb-2 block text-sm font-medium">觀看點</label><Input value={viewpoint} onChange={(event) => setViewpoint(event.target.value)} /></div>
                </TabsContent>

                {mode === "image" && (
                  <p className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="floorplan-guardrail">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>上傳的是 2D 平面圖？請改用<Link to={createPageUrl("FloorPlanVisualizer")} className="mx-0.5 font-semibold underline">〈平面圖轉 3D 彩現〉</Link></span>
                  </p>
                )}
                {mode === "image" && (
                  <div className="space-y-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-stone-700">材質與光影膠囊 (點選免打字)</label>
                        <button
                          type="button"
                          onClick={() => setTrialPrompt(`${style}風格${space}，自然採光、動線清楚、開闊格局與溫潤質感`)}
                          className="text-[11px] text-amber-700 hover:underline"
                        >
                          重設建議
                        </button>
                      </div>
                      <div className="mb-1.5 grid grid-cols-3 gap-1">
                        {[
                          { short: "✨ 溫潤木質", full: "溫潤木質自然採光" },
                          { short: "🏛️ 現代奢石", full: "現代奢石金屬收邊" },
                          { short: "🌿 簡約通透", full: "簡約開放通透動線" },
                          { short: "🎨 工業鐵件", full: "個性工業復古鐵件" },
                          { short: "🪵 日式侘寂", full: "日式侘寂靜謐留白" },
                          { short: "🛋️ 輕奢軟裝", full: "輕奢軟裝精緻收納" },
                        ].map((chip) => (
                          <button
                            key={chip.short}
                            type="button"
                            onClick={() => setTrialPrompt(`${style}風格${space}，${chip.full}，俐落家具配置`)}
                            className="rounded-full bg-stone-100 hover:bg-amber-100 hover:text-amber-900 border border-stone-200 px-1.5 py-1 text-[11px] font-medium text-stone-700 transition whitespace-nowrap text-center"
                          >
                            {chip.short}
                          </button>
                        ))}
                      </div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">AI 風格提示詞 (Prompt)</label>
                      <Input
                        id="input-trial-prompt"
                        className="h-8 w-full text-xs font-mono"
                        value={trialPrompt}
                        disabled={trialBusy}
                        onChange={(e) => setTrialPrompt(e.target.value)}
                        placeholder="點選上方膠囊或自訂描述..."
                      />
                    </div>
                  </div>
                )}

                <div><label className="mb-2 block text-sm font-medium">設計需求（補充說明）</label><Textarea rows={4} maxLength={2000} placeholder="描述下拉選單無法涵蓋的細節，例如必須保留的物件、收納、動線或品牌需求。" value={requirements} onChange={(event) => setRequirements(event.target.value)} /><p className="mt-1 text-right text-xs text-stone-500">{requirements.length}/2000</p></div>

                {mode === "image" && (
                  <details
                    id="advanced-gpu-accordion"
                    className="rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 text-xs transition"
                  >
                    <summary className="cursor-pointer font-semibold text-stone-700 select-none flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" />
                        進階運算參數 (負向提示詞、尺寸規格與取樣細節)
                      </span>
                      <span className="text-[10px] text-stone-500 font-normal">點擊展開</span>
                    </summary>
                    <div className="mt-2 space-y-2 pt-2 border-t border-stone-200">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                          負向提示詞 (negative_prompt)
                        </label>
                        <Input
                          id="input-negative-prompt"
                          className="h-8 w-full text-xs font-mono"
                          value={trialNegativePrompt}
                          disabled={trialBusy}
                          onChange={(e) => setTrialNegativePrompt(e.target.value)}
                          placeholder="例如：雜亂、昏暗、變形、畸形家具、低解析度、過曝..."
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-0.5 block text-[10px] text-stone-600">輸出規格 (解析度)</label>
                          <div className="rounded border border-stone-200 bg-white px-2 py-1 text-[11px] font-mono text-stone-700">
                            {isTextOnlyMode ? "1024 × 1024 (vgpumcp SDXL)" : "1024 × 768 (標準 L4 格式)"}
                          </div>
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] text-stone-600">GPU 取樣器規格</label>
                          <div className="rounded border border-stone-200 bg-white px-2 py-1 text-[11px] font-mono text-stone-700">
                            DPM++ 2M Karras (30 steps)
                          </div>
                        </div>
                      </div>
                    </div>
                  </details>
                )}

                <TabsContent value="panorama" className="m-0 grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  <UploadField label="平面配置圖" hint="尺寸、BH／UBH／FH 標示" preview={floorPlan} onChange={fileHandler(setFloorPlan)} />
                  <div className="rounded-md border border-stone-200 bg-white p-3">
                    <span className="flex items-center gap-2 text-sm font-medium text-stone-800"><FileImage className="h-4 w-4" />提案參考圖</span>
                    <span className="mt-1 block text-xs text-stone-500">依專案風格與「{space}」自動選取，不需手動輸入</span>
                    {importedMedia.referenceImages.length ? (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {importedMedia.referenceImages.map((imageUrl, index) => (
                          <img key={imageUrl} src={imageUrl} alt={`${space}設計提案風格參考 ${index + 1}`} className="h-24 w-full rounded object-cover" />
                        ))}
                      </div>
                    ) : (
                      <div className="mt-3 grid h-40 place-items-center rounded bg-stone-100 text-xs text-stone-500">專案尚無此空間的提案圖</div>
                    )}
                  </div>
                </TabsContent>
                {mode === "panorama" && selectedProject && (
                  <div className={`rounded-md border p-3 text-sm ${importedMedia.all.length ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
                    <p className="font-medium">
                      {importedMedia.all.length
                        ? `已從專案帶入 ${importedMedia.all.length} 張參考圖片（隨任務送出）；四方向照片請在上方欄位指定（目前 ${filledPanoramaCount}/4）`
                        : "此舊專案沒有可還原的來源圖片"}
                    </p>
                    <p className="mt-1 text-xs leading-5">
                      {importedMedia.all.length ? "上述參考圖不會自動填入前／右／後／左方向格子，可使用「用此空間照片自動填入四方向」或逐格挑選。" : "舊資料只保存照片數量；可在上方重新選圖，之後建立的新專案會保存可用的提案圖片。"}
                      {importedMedia.excludedPdfFloorPlan ? " 原專案平面圖為 PDF 格式，已自動略過不傳送至 GPU 圖像算圖任務。" : ""}
                    </p>
                  </div>
                )}

                {mode === "image" ? (
                  <div className="space-y-2">
                    {isAuthenticated && (
                      <div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-amber-900">
                          <Coins className="h-3.5 w-3.5 text-amber-600" />
                          可用點數：{pointsBalance} 點
                        </span>
                        <span className="font-semibold text-stone-700">
                          本次消耗：{isTextOnlyMode ? (pointsPricing?.ai_txt2img?.cost ?? 10) : stagingActive ? (pointsPricing?.ai_staging?.cost ?? 10) : (pointsPricing?.ai_restyle?.cost ?? 10)} 點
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
                        (!isAuthenticated && !isTextOnlyMode && trialCapabilities?.trial_budget && !trialCapabilities.trial_budget.can_cover_job)
                      }
                      onClick={startImageGeneration}
                      label={
                        trialBusy
                          ? (isTextOnlyMode ? "SDXL 純文字文生圖運算中..." : "L4 GPU 空間重構中...")
                          : (isTextOnlyMode
                            ? `啟動純文字文生圖 (${isAuthenticated ? `${pointsPricing?.ai_txt2img?.cost ?? 10} 點` : "SDXL 1024×1024"})`
                            : `啟動空間創意彩現 (${isAuthenticated ? `${stagingActive ? (pointsPricing?.ai_staging?.cost ?? 10) : (pointsPricing?.ai_restyle?.cost ?? 10)} 點` : "L4 GPU"})`)
                      }
                      icon={trialBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                    />
                    {!isTextOnlyMode && !isAuthenticated && trialCapabilities?.quota && (
                      <p className="text-center text-xs text-stone-500">
                        台北時間今日剩餘 {trialCapabilities.quota.remaining ?? trialCapabilities.daily_limit ?? 10} 次 · 公開試用總額度剩餘 {trialCapabilities.trial_budget?.remaining_units ?? trialCapabilities.trial_budget?.total_cap ?? 200} units
                      </p>
                    )}
                    {isTextOnlyMode && !isAuthenticated && (
                      <p className="text-center text-xs text-stone-500">
                        純文字文生圖模式（<button type="button" onClick={() => openAuthModal("login")} className="underline text-amber-700 font-medium">請先登入並驗證 Email</button>，每次 {pointsPricing?.ai_txt2img?.cost ?? 10} 點）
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
                        <span className="font-semibold text-stone-700">
                          360° 環景拼接消耗：{panoramaStitchCost} 點
                        </span>
                      </div>
                    )}
                    <IconTooltipButton
                      variant="default"
                      size="icon"
                      className="w-full bg-amber-500 text-white hover:bg-amber-600"
                      disabled={panoramaGenerateDisableReasons.length > 0}
                      onClick={() => generate(false)}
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

            <div className="space-y-5">
              <Card className="overflow-hidden border-stone-200 shadow-sm">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    {mode === "panorama" ? <Orbit className="h-5 w-5 text-amber-600" /> : <ImagePlus className="h-5 w-5 text-amber-600" />}
                    {mode === "panorama" ? "360° 環景預覽" : "單張空間創意彩現 (L4 GPU)"}
                  </CardTitle>
                  {mode === "image" && trialHistory.length > 0 && (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={rightView === "canvas" ? "secondary" : "ghost"}
                        className="h-7 text-xs"
                        onClick={() => setRightView("canvas")}
                      >
                        畫布
                      </Button>
                      <IconTooltipButton
                        type="button"
                        size="icon"
                        variant={rightView === "history" ? "secondary" : "ghost"}
                        className="h-7 w-7"
                        onClick={() => setRightView("history")}
                        label={`紀錄 (${trialHistory.length})`}
                        icon={<History className="h-3.5 w-3.5" />}
                      />
                    </div>
                  )}
                </CardHeader>
                <CardContent>
                  {mode === "image" ? (
                    rightView === "history" ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-semibold text-stone-800">彩現紀錄 ({trialHistory.length})</p>
                          <Button variant="ghost" size="sm" onClick={() => setRightView("canvas")}>返回畫布</Button>
                        </div>
                        {trialHistory.length > 0 ? (
                          <div className="grid gap-2">
                            {trialHistory.slice(0, 10).map((item) => (
                              <button
                                key={item.render_id}
                                type="button"
                                onClick={() => viewPriorTrialRender(item)}
                                className={`flex items-center justify-between rounded-lg border p-3 text-left text-xs transition ${
                                  currentTrialRender?.render_id === item.render_id
                                    ? "border-amber-500 bg-amber-50/50"
                                    : "border-stone-200 bg-stone-50 hover:bg-stone-100"
                                }`}
                              >
                                <div className="min-w-0 pr-2">
                                  <p className="font-mono text-[10px] text-stone-500 truncate">{item.render_id}</p>
                                  <p className="font-medium text-stone-800 truncate">{item.prompt}</p>
                                </div>
                                <span className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                                  item.status === "completed" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                                }`}>
                                  {item.status || "待命"}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="py-12 text-center text-xs text-stone-400">尚無彩現紀錄</div>
                        )}
                      </div>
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
                              <span className="rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.2 text-[10px] font-mono font-bold">completed</span>
                            </div>
                            <img
                              src={currentTrialRender.afterUrl}
                              alt="生成結果"
                              className={`w-full rounded-lg border border-emerald-500 shadow-sm ${currentTrialRender.beforeUrl ? "h-64 object-cover" : "max-h-[420px] object-contain bg-stone-50"}`}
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
                              <a
                                href={currentTrialRender.afterUrl}
                                download={`stylematch_${currentTrialRender.render_id}.png`}
                              >
                                <Download className="h-4 w-4" />
                              </a>
                            </IconTooltipButton>
                            {selectedProject && (
                              <IconTooltipButton
                                type="button"
                                size="icon"
                                variant="outline"
                                onClick={saveRenderToProject}
                                className="h-8 w-8"
                                label="儲存至專案"
                                icon={<Layers3 className="h-4 w-4" />}
                              />
                            )}
                          </div>
                          <span className="text-xs text-stone-400">已通過 SHA-256 本地完整性檢驗</span>
                        </div>
                        {trialSavedNotice && (
                          <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">{trialSavedNotice}</p>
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
                            onCoverage={setMaskCoverage}
                            disabled={trialBusy}
                          />
                        ) : (
                          <div className="flex h-64 items-center justify-center rounded-lg bg-stone-100 text-xs text-stone-500">
                            {maskBusy ? <Loader2 className="h-6 w-6 animate-spin text-amber-600" /> : "計算擺設範圍建議中…"}
                          </div>
                        )}
                      </div>
                    ) : (sourceImage || trialImage) ? (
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
                  ) : (
                    /* mode === "panorama" */
                    panoramaImage ? <PanoramaViewer imageUrl={panoramaImage} title={`${space} ${style} 360° 環景`} /> : (
                      <div className="flex h-[clamp(320px,58vh,640px)] items-center justify-center rounded-md bg-stone-200 text-center text-stone-500">
                        {busy ? <div><Loader2 className="mx-auto mb-3 h-10 w-10 animate-spin" /><p>正在建立 2:1 環景草案</p></div> : <div><Orbit className="mx-auto mb-3 h-10 w-10" /><p>設定單一空間後產生環景草案</p></div>}
                      </div>
                    )
                  )}

                  {mode === "panorama" && (
                    <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-amber-700 hover:text-amber-800">
                      <FileImage className="h-4 w-4" />載入既有 2:1 環景圖測試播放器
                      <input type="file" accept="image/*" className="sr-only" onChange={fileHandler(setUploadedPanorama)} />
                    </label>
                  )}

                  {mode === "panorama" && (
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      <IconTooltipButton
                        type="button"
                        variant="outline"
                        size="icon"
                        className="w-full"
                        disabled={!downloadableImage || !entitlement?.download_unlocked}
                        onClick={downloadResult}
                        label={entitlement?.download_unlocked ? "下載檔案" : "付費後解鎖下載"}
                        icon={<Download className="h-4 w-4" />}
                      />
                      <IconTooltipButton
                        type="button"
                        variant="default"
                        size="icon"
                        disabled={task?.status !== "completed" || paymentBusy || entitlement?.download_unlocked}
                        className="w-full bg-stone-900 text-white hover:bg-stone-800"
                        onClick={() => setPaymentInfoOpen((value) => !value)}
                        label={entitlement?.download_unlocked ? "付款完成" : paymentBusy ? "確認付款狀態" : "付費下載說明"}
                        icon={paymentBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : entitlement?.download_unlocked ? <CheckCircle2 className="h-4 w-4" /> : <CreditCard className="h-4 w-4" />}
                      />
                    </div>
                  )}
                  {paymentInfoOpen && !entitlement?.download_unlocked && (
                    <div className="mt-3 border-l-4 border-amber-500 bg-amber-50 p-4 text-sm text-stone-700">
                      <p className="font-semibold text-stone-900">正式檔案下載解鎖</p>
                      <p className="mt-1 leading-6">畫面預覽免費；若未於建立時自動扣點解鎖，可直接使用會員點數解鎖下載（或透過 Stripe／測試模式確認）。</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {isAuthenticated && (
                          <IconTooltipButton
                            type="button"
                            variant="default"
                            size="icon"
                            className="h-8 w-8 bg-amber-600 text-white hover:bg-amber-700"
                            disabled={paymentBusy}
                            onClick={unlockWithMemberPoints}
                            label={`使用會員點數解鎖（${panoramaStitchCost} 點）`}
                            icon={paymentBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Coins className="h-4 w-4" />}
                          />
                        )}
                        <IconTooltipButton
                          type="button"
                          size="icon"
                          variant={isAuthenticated ? "outline" : "default"}
                          className={isAuthenticated ? "h-8 w-8" : "h-8 w-8 bg-amber-600 text-white hover:bg-amber-700"}
                          disabled={paymentBusy}
                          onClick={() => openPayment(false)}
                          label="前往安全付款"
                          icon={paymentBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
                        />
                        <IconTooltipButton
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled={paymentBusy}
                          onClick={() => openPayment(true)}
                          label="沙盒／匯款測試解鎖"
                          icon={paymentBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        />
                      </div>
                    </div>
                  )}
                  {task?.status === "completed" && !entitlement?.download_unlocked && (
                    <p className="mt-2 text-xs text-stone-500">預覽不受影響；下載檔案必須經付款服務確認後解鎖。</p>
                  )}
                  {task?.quality_report && (
                    <div className={`mt-3 border-l-4 p-4 text-sm ${task.quality_report.technical_status === "passed" ? "border-emerald-500 bg-emerald-50" : "border-rose-500 bg-rose-50"}`}>
                      <p className="font-semibold text-stone-900">圖片技術檢核：{task.quality_report.technical_status === "passed" ? "通過" : "未通過"}</p>
                      <p className="mt-1 leading-6 text-stone-600">尺寸／格式檢查完成；風格、格局、家具變形、動線與材質照明仍須人工逐項確認。</p>
                    </div>
                  )}
                  {task?.status === "completed" && selectedProject && (
                    <IconTooltipButton
                      asChild
                      type="button"
                      variant="default"
                      size="icon"
                      className="mt-3 w-full bg-amber-500 text-white hover:bg-amber-600"
                      label="進入提案圖確認"
                    >
                      <Link to={`${createPageUrl("ReferenceCanvas")}?project=${selectedProject.project_id}`}><Layers3 className="h-4 w-4" /></Link>
                    </IconTooltipButton>
                  )}

                  <div className="mt-4 grid gap-2 text-sm text-stone-600 sm:grid-cols-2">
                    <p>任務：{task?.ai_task_id || "尚未建立"}</p>
                    <p>狀態：{task?.status || "待命"}</p>
                    <p>模型：{task?.model_id || task?.checkpoint || health?.vgpumcp?.backend || health?.checkpoint || "待偵測"}</p>
                    <p>輸出：{mode === "panorama" ? "1536×768 2:1 預覽" : isTextOnlyMode ? "1024×1024 純文字文生圖" : "1024×768 創意彩現"}</p>
                    <p>Seed：{task?.seed ?? "建立任務後產生"}</p>
                    <p>Workflow：{task?.workflow_version || health?.workflow_version || "待偵測"}</p>
                  </div>
                </CardContent>
              </Card>

              <div className="grid gap-3 md:grid-cols-3">
                <div className="border-l-2 border-amber-500 bg-white p-4"><Cuboid className="mb-2 h-5 w-5 text-amber-700" /><p className="font-medium text-stone-900">空間母模</p><p className="mt-1 text-xs leading-5 text-stone-600">尺寸與高度已納入任務；精準牆體與家具定位仍需 Blender 建模服務。</p></div>
                <div className="border-l-2 border-teal-600 bg-white p-4"><Eye className="mb-2 h-5 w-5 text-teal-700" /><p className="font-medium text-stone-900">一致性約束</p><p className="mt-1 text-xs leading-5 text-stone-600">同一空間共用設定；接縫、極點與跨視角一致性需專用 ComfyUI workflow。</p></div>
                <div className="border-l-2 border-stone-500 bg-white p-4"><AlertCircle className="mb-2 h-5 w-5 text-stone-700" /><p className="font-medium text-stone-900">治理邊界</p><p className="mt-1 text-xs leading-5 text-stone-600">成果僅供 StyleMatch 前期討論，不是施工圖、合約或 iSAFE 正式紀錄。</p></div>
              </div>
            </div>
          </div>
        </Tabs>
      </div>
    </div>
  );
}
