import { useEffect, useRef, useState } from "react";
import {
  checkoutAiTaskDownload,
  createAiImageTask,
  downloadAiTaskOutput,
  fetchDirectionReferences,
  fetchDownloadEntitlement,
  getAiImageTaskStatus,
  unlockAiTaskDownloadWithPoints,
} from "../../api/aiGenerateApi.js";
import { readableTraditionalChineseError } from "../../contracts/frontendOutcomeContracts.js";
import { imageTaskBelongsToProject } from "../../lib/imageTaskOwnership.js";
import { requireBusinessPlan } from "../../lib/planAccess.js";
import {
  AI_TASK_SESSION_KEY,
  buildPanoramaOrImageTaskPayload,
  panoramaCaptureDirections,
} from "../../components/ai-generate/aiGeneratePresets.js";

/** Restore cached AI task from sessionStorage when it belongs to the active project. */
export function readCachedAiTask(selectedProject) {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(AI_TASK_SESSION_KEY));
    return imageTaskBelongsToProject(cached, selectedProject) ? cached : null;
  } catch {
    return null;
  }
}

/** Classify an AI image task polling snapshot into terminal/pending outcome and error message. */
export function classifyImageTaskOutcome(taskData) {
  const status = taskData?.status || "queued";
  if (status === "failed") {
    return {
      terminal: true,
      status,
      errorMessage: readableTraditionalChineseError(taskData?.error, "AI 圖片生成失敗，請稍後再試。"),
    };
  }
  if (status === "completed") {
    return { terminal: true, status, errorMessage: "" };
  }
  return { terminal: false, status, errorMessage: "" };
}

/** Validate preconditions before submitting a panorama or project image generation task. */
export function validatePanoramaOrProjectGeneration({
  mode,
  completeDirections = false,
  isAuthenticated = false,
  selectedProject = null,
  sourcePhotoKey = "",
  selectedPhoto = null,
  spacePhotoInputs = [],
  sourceImage = "",
  captureConfirmed = false,
  panoramaSources = {},
  directionSet = null,
  directionReviewed = false,
}) {
  const panorama = mode === "panorama";
  try {
    if (!isAuthenticated) {
      requireBusinessPlan(panorama ? "360° 環景生成" : "空間創意彩現");
    }
    if (!selectedProject) throw new Error("請先選擇 StyleMatch 專案。");
    if (!panorama && sourcePhotoKey && !selectedPhoto) throw new Error("原始照片已變動，請重新選取。");
    if (!panorama && spacePhotoInputs.length && !sourceImage) {
      throw new Error("請先選擇一張空間原始照片，每張原圖各自生成對應參考圖。");
    }
    if (panorama && completeDirections && !captureConfirmed) {
      throw new Error("請確認共同拍攝中心；零照片時請確認接受純概念設計。");
    }
    const horizUrls = panoramaCaptureDirections.map((dir) => panoramaSources[dir.id]).filter(Boolean);
    const allSuppliedUrls = Object.values(panoramaSources).filter(Boolean);
    if (panorama && !completeDirections && (horizUrls.length !== 4 || new Set(horizUrls).size !== 4 || new Set(allSuppliedUrls).size !== allSuppliedUrls.length)) {
      throw new Error("請先補齊四方向參考圖，或提供四個已知方向（且各方向不可重複）。");
    }
    if (panorama && !completeDirections && directionSet && !directionReviewed) {
      throw new Error("請先核對四方向的門窗、家具、重疊與接縫。");
    }
  } catch (err) {
    return { ok: false, errorMessage: err.message };
  }

  const hasMissing = panoramaCaptureDirections.some((dir) => !panoramaSources[dir.id]);
  if (panorama && !completeDirections && hasMissing) {
    return {
      ok: false,
      errorMessage: "請依序上傳前、右、後、左四個方向的空間照片，再生成 360° 環景圖。",
    };
  }
  return { ok: true, errorMessage: "" };
}

/**
 * Manages AI image/panorama task submission, status polling, direction references,
 * auto-commit to project revisions, download entitlement, and payment unlock.
 */
export function useGenerationPolling({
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
  sourceImage,
  sourceRevisionId,
  sourcePhotoKey,
  selectedProject,
  projectId,
  spacePhotoInputs,
  selectedPhoto,
  importedMedia,
  floorPlan,
  uploadedPanorama,
  panoramaSources,
  pano360Mode = "pitch_locked_4dir",
  captureConfirmed,
  isAuthenticated,
  img2imgCost,
  panoramaStitchCost,
  directionFillCost,
  refreshPoints,
  setHealth,
  onLoadedPanoramaSources,
  commitGeneratedRevision,
  suppressTaskPollIdRef,
}) {
  const [task, setTask] = useState(() => readCachedAiTask(selectedProject));
  const [error, setError] = useState("");
  const [entitlement, setEntitlement] = useState(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentInfoOpen, setPaymentInfoOpen] = useState(false);
  const [directionSet, setDirectionSet] = useState(null);
  const [directionSetBusy, setDirectionSetBusy] = useState(false);
  const [directionReviewed, setDirectionReviewed] = useState(false);

  const savingTask = useRef(null);
  const refreshPointsRef = useRef(refreshPoints);
  refreshPointsRef.current = refreshPoints;

  const busy = Boolean(task && ["queued", "running"].includes(task.status));
  const generatedImage = task?.status === "completed" ? `${task.image_url}?v=${task.updated_at}` : "";
  const panoramaImage = uploadedPanorama || (mode === "panorama" ? generatedImage : "");
  const downloadableImage = mode === "panorama" ? panoramaImage : generatedImage;

  useEffect(() => {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    if (task) window.sessionStorage.setItem(AI_TASK_SESSION_KEY, JSON.stringify(task));
    else window.sessionStorage.removeItem(AI_TASK_SESSION_KEY);
  }, [task]);

  useEffect(() => {
    if (!task || !["queued", "running"].includes(task.status)) return undefined;
    if (suppressTaskPollIdRef?.current && suppressTaskPollIdRef.current === task.ai_task_id) {
      return undefined;
    }
    const timer = window.setInterval(async () => {
      try {
        const data = await getAiImageTaskStatus(task.ai_task_id, {
          caseCode: selectedProject?.case_code || "*",
          purpose: "stylematch_ai_task_status",
        });
        setTask(data.task);
        const outcome = classifyImageTaskOutcome(data.task);
        if (outcome.terminal) {
          if (outcome.status === "failed") setError(outcome.errorMessage);
          if (isAuthenticated) refreshPointsRef.current?.();
        }
      } catch (pollError) {
        setError(readableTraditionalChineseError(pollError.message, "無法取得 AI 圖片生成進度，請確認服務連線後再試。"));
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [selectedProject?.case_code, task, isAuthenticated, suppressTaskPollIdRef]);

  useEffect(() => {
    if (task?.status !== "completed") {
      setEntitlement(null);
      return;
    }
    const query = new URLSearchParams(window.location.search);
    const sessionId = query.get("session_id") || "";
    setPaymentBusy(true);
    fetchDownloadEntitlement(task.ai_task_id, {
      sessionId,
      caseCode: selectedProject?.case_code || "*",
    })
      .then((data) => {
        setEntitlement(data.entitlement);
        if (sessionId) window.history.replaceState({}, "", `${window.location.pathname}#/AIGenerate`);
      })
      .catch((requestError) =>
        setError(readableTraditionalChineseError(requestError.message, "無法確認付款與下載權限，請稍後再試。")),
      )
      .finally(() => setPaymentBusy(false));
  }, [task?.ai_task_id, task?.status, selectedProject?.case_code]);

  useEffect(() => {
    if (!imageTaskBelongsToProject(task, selectedProject) || !generatedImage || !task?.ai_task_id) return;
    const alreadySaved = (selectedProject.reference_revisions || []).some((item) => item.source_task_id === task.ai_task_id);
    if (alreadySaved || savingTask.current === task.ai_task_id) return;
    if (typeof commitGeneratedRevision !== "function") return;
    savingTask.current = task.ai_task_id;
    const panorama = task.requested_output_type === "equirectangular_2_1";
    commitGeneratedRevision(
      selectedProject.project_id,
      {
        image_url: generatedImage,
        image_role: panorama ? "ai_panorama" : "ai_reference",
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
      },
      {
        type: panorama ? "space_panorama_generation" : "space_image_generation",
        cost: isAuthenticated ? 0 : panorama ? panoramaStitchCost : img2imgCost,
        paidByMemberPoints: isAuthenticated,
        serverCost: panorama
          ? task.operation?.direction_completion
            ? directionFillCost
            : panoramaStitchCost
          : img2imgCost,
        idempotencyKey: `ai-task-${task.ai_task_id}`,
      },
    )
      .catch((saveError) => setError(saveError.message))
      .finally(() => {
        savingTask.current = null;
      });
  }, [
    generatedImage,
    selectedProject,
    space,
    task,
    isAuthenticated,
    img2imgCost,
    panoramaStitchCost,
    directionFillCost,
    commitGeneratedRevision,
  ]);

  const generate = async (completeDirections = false) => {
    setError("");
    setTask(null);
    const check = validatePanoramaOrProjectGeneration({
      mode,
      completeDirections,
      isAuthenticated,
      selectedProject,
      sourcePhotoKey,
      selectedPhoto,
      spacePhotoInputs,
      sourceImage,
      captureConfirmed,
      panoramaSources,
      directionSet,
      directionReviewed,
    });
    if (!check.ok) {
      setError(check.errorMessage);
      return;
    }

    const panorama = mode === "panorama";
    const payload = buildPanoramaOrImageTaskPayload({
      mode,
      completeDirections,
      space,
      style,
      roomSize,
      heightNotes,
      viewpoint,
      inputType,
      creativeMode,
      lighting,
      material,
      colorPalette,
      requirements,
      selectedProject,
      projectId,
      sourceRevisionId,
      sourceImage,
      selectedPhoto,
      panoramaSources,
      pano360Mode,
      captureConfirmed,
      directionSet,
      directionReviewed,
      importedMedia,
      floorPlan,
    });

    try {
      const data = await createAiImageTask(payload, {
        idempotencyKey: `stylematch-${panorama ? "panorama" : "image"}-${crypto.randomUUID()}`,
        purpose: panorama ? "stylematch_single_room_panorama_draft" : "stylematch_design_recommendation_draft",
        caseCode: selectedProject?.case_code || "*",
      });
      setTask(data.task);
      if (isAuthenticated) refreshPointsRef.current?.();
      setHealth?.((value) => ({ ...value, comfyui: "online" }));
    } catch (requestError) {
      setError(
        readableTraditionalChineseError(requestError.message, "無法建立 AI 圖片生成任務，請確認服務連線後再試。"),
      );
    }
  };

  const loadDirectionReferences = async () => {
    if (!task?.ai_task_id) return;
    setDirectionSetBusy(true);
    setError("");
    try {
      const result = await fetchDirectionReferences(task.ai_task_id, {
        caseCode: selectedProject?.case_code || "*",
      });
      setDirectionSet(result);
      setDirectionReviewed(false);
      onLoadedPanoramaSources?.(Object.fromEntries(result.ordered_sources.map((view) => [view.id, view.media_url])));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setDirectionSetBusy(false);
    }
  };

  const downloadResult = async () => {
    if (!downloadableImage || !task?.ai_task_id || !entitlement?.download_unlocked) return;
    const filename = `StyleMatch-${selectedProject?.case_code || "proposal"}-${space}-${mode === "panorama" ? "360-panorama" : "design-draft"}.png`;
    try {
      const blob = await downloadAiTaskOutput(task.ai_task_id, {
        caseCode: selectedProject?.case_code || "*",
      });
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
      const res = await unlockAiTaskDownloadWithPoints(task.ai_task_id);
      if (res.entitlement) {
        setEntitlement(res.entitlement);
        setPaymentInfoOpen(false);
      }
      await refreshPointsRef.current?.();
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
      const data = await checkoutAiTaskDownload(task.ai_task_id, {
        useSandbox,
        caseCode: selectedProject?.case_code || "*",
      });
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

  return {
    task,
    setTask,
    busy,
    error,
    setError,
    entitlement,
    paymentBusy,
    paymentInfoOpen,
    setPaymentInfoOpen,
    directionSet,
    setDirectionSet,
    directionSetBusy,
    directionReviewed,
    setDirectionReviewed,
    generatedImage,
    panoramaImage,
    downloadableImage,
    generate,
    loadDirectionReferences,
    downloadResult,
    unlockWithMemberPoints,
    openPayment,
  };
}
