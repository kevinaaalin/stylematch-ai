import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../../api/frontendApiFacade.js";
import {
  createAiImageTask,
  createVideomcpRender,
  getAiImageTaskStatus,
  getVideomcpRenderStatus,
  runVideomcpRender,
  videomcpRenderMediaUrls,
} from "../../api/aiGenerateApi.js";
import { readableTraditionalChineseError } from "../../contracts/frontendOutcomeContracts.js";
import { getStyleById } from "../../data/styleCatalog.js";
import { taskImageDataUrl } from "../../lib/aiTaskImage.js";
import {
  TRIAL_HISTORY_STORAGE_KEY,
  buildResolvedPrompt,
  buildTxt2ImgTaskPayload,
  mergeTrialHistory,
  updateTrialHistoryStatus,
} from "../../components/ai-generate/aiGeneratePresets.js";

/** Read persisted trial render history safely from localStorage. */
export function readTrialHistoryStorage(storage = typeof window !== "undefined" ? window.localStorage : null) {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(TRIAL_HISTORY_STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Persist trial render history safely to localStorage. */
export function writeTrialHistoryStorage(items, storage = typeof window !== "undefined" ? window.localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(TRIAL_HISTORY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

/** Classify terminal vs running state for videomcp trial render polling responses. */
export function classifyTrialPollTerminal(statData) {
  const status = statData?.status;
  const terminal = Boolean(
    statData?.final || status === "completed" || status === "failed" || status === "unknown" || status === "low_change",
  );
  let errorMessage = "";
  if (status === "low_change") {
    errorMessage = statData?.message || "本次生成變化過小，已自動退回點數／額度，請調整風格描述後重試";
  } else if (status === "failed") {
    errorMessage = statData?.message || "AI 彩現失敗，點數已自動退回至您的錢包。";
  }
  return { terminal, errorMessage };
}

/** Decide whether a txt2img poll error is transient (<10 HTTP failures) or fatal. */
export function shouldRetryTxt2ImgPollError(error, consecutiveErrors) {
  if (error?.status && consecutiveErrors < 10) {
    return { retry: true, message: "" };
  }
  return {
    retry: false,
    message: error?.message || "取得文生圖狀態失敗",
  };
}

/**
 * Manages single-image trial generation (`txt2img` via `/ai/image-tasks` and `img2img`/`inpaint`
 * via `/stylematch/videomcp/renders`), polling timers, trial history, and project revision saving.
 */
export function useTrialRenderWorkflow({
  isTextOnlyMode,
  stagingActive,
  maskCoverageOk,
  maskEditorRef,
  trialCapabilities,
  sourceImage,
  trialImage,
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
  setTask,
  commitGeneratedRevision,
  suppressTaskPollIdRef,
}) {
  const [trialBusy, setTrialBusy] = useState(false);
  const [trialError, setTrialError] = useState("");
  const [trialSavedNotice, setTrialSavedNotice] = useState("");
  const [currentTrialRender, setCurrentTrialRender] = useState(null);
  const [rightView, setRightView] = useState("canvas");
  const [trialHistory, setTrialHistory] = useState(() => readTrialHistoryStorage());

  const pollTimerRef = useRef(null);
  const refreshPointsRef = useRef(refreshPoints);
  refreshPointsRef.current = refreshPoints;

  const stopPollingTimer = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (suppressTaskPollIdRef) suppressTaskPollIdRef.current = null;
  };

  useEffect(() => () => stopPollingTimer(), []);

  const startTxt2ImgGeneration = async (resolvedPrompt) => {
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
      const payload = buildTxt2ImgTaskPayload({
        resolvedPrompt,
        trialNegativePrompt,
        style,
        space,
        selectedProject,
        projectId,
      });
      const createJson = await createAiImageTask(payload, {
        idempotencyKey: `stylematch-txt2img-${crypto.randomUUID()}`,
        purpose: "stylematch_design_recommendation_draft",
        caseCode: selectedProject?.case_code || "*",
        isTxt2Img: true,
      });
      const createdTask = createJson.task;
      if (suppressTaskPollIdRef) suppressTaskPollIdRef.current = createdTask.ai_task_id;
      setTask(createdTask);
      if (isAuthenticated) refreshPointsRef.current?.();

      const historyItem = {
        render_id: createdTask.ai_task_id,
        ai_task_id: createdTask.ai_task_id,
        mode: "txt2img",
        prompt: resolvedPrompt,
        created_at: new Date().toISOString(),
        status: createdTask.status || "queued",
      };
      const updatedHistory = mergeTrialHistory(trialHistory, historyItem);
      setTrialHistory(updatedHistory);
      writeTrialHistoryStorage(updatedHistory);
      setCurrentTrialRender({
        render_id: createdTask.ai_task_id,
        ai_task_id: createdTask.ai_task_id,
        mode: "txt2img",
        status: createdTask.status || "queued",
        prompt: resolvedPrompt,
      });

      const finalizeTxt2Img = async (finalTask) => {
        stopPollingTimer();
        if (finalTask.status === "completed") {
          const authImageUrl = await taskImageDataUrl(
            `${API_BASE}/ai/image-tasks/${finalTask.ai_task_id}/image`,
            selectedProject?.case_code || "*",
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
          const failMsg = readableTraditionalChineseError(
            finalTask.error,
            finalTask.error || "純文字生成失敗，請調整描述後重試。",
          );
          setTask(finalTask);
          setCurrentTrialRender((prev) => ({ ...prev, status: "failed", message: failMsg }));
          setTrialError(failMsg);
        }
        if (isAuthenticated) refreshPointsRef.current?.();
        setTrialBusy(false);
        const syncedHistory = updateTrialHistoryStatus(updatedHistory, finalTask.ai_task_id, finalTask.status);
        setTrialHistory(syncedHistory);
        writeTrialHistoryStorage(syncedHistory);
      };

      if (["completed", "failed"].includes(createdTask.status)) {
        await finalizeTxt2Img(createdTask);
        return;
      }

      const pollDeadline = Date.now() + 660_000;
      let consecutiveErrors = 0;
      pollTimerRef.current = setInterval(async () => {
        if (Date.now() >= pollDeadline) {
          stopPollingTimer();
          setTrialBusy(false);
          setTrialError("文生圖等待逾時，請稍後至紀錄查看或重試。");
          return;
        }
        try {
          const statData = await getAiImageTaskStatus(createdTask.ai_task_id, {
            idempotencyKey: `stylematch-txt2img-status-${createdTask.ai_task_id}`,
            purpose: "stylematch_ai_task_status",
            caseCode: selectedProject?.case_code || "*",
          });
          consecutiveErrors = 0;
          const latest = statData.task;
          if (!latest) return;
          setTask(latest);
          if (["completed", "failed"].includes(latest.status)) {
            await finalizeTxt2Img(latest);
          } else {
            setCurrentTrialRender((prev) => ({ ...prev, status: latest.status }));
          }
        } catch (pollErr) {
          consecutiveErrors += 1;
          const decision = shouldRetryTxt2ImgPollError(pollErr, consecutiveErrors);
          if (decision.retry) return;
          stopPollingTimer();
          setTrialBusy(false);
          setTrialError(decision.message);
        }
      }, 2500);
    } catch (txtErr) {
      stopPollingTimer();
      setTrialBusy(false);
      setTrialError(txtErr.message || "啟動純文字生成失敗");
    }
  };

  const startImageGeneration = async () => {
    stopPollingTimer();
    const resolvedPrompt = buildResolvedPrompt({
      trialPrompt,
      style,
      space,
      requirements,
      lighting,
      material,
      colorPalette,
    });

    if (isTextOnlyMode) {
      await startTxt2ImgGeneration(resolvedPrompt);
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
      const createData = await createVideomcpRender(
        {
          reference_image: activeImage,
          style_id: getStyleById(style).id,
          room: space,
          free_text: resolvedPrompt,
          negative_prompt: trialNegativePrompt?.trim() || undefined,
          ...(stagingActive ? { mode: "staging", mask_image: stagingMask } : {}),
        },
        { isAuthenticated },
      );
      const { render_id, capability_token } = createData;
      const mediaUrls = videomcpRenderMediaUrls(render_id, capability_token);

      const historyItem = {
        render_id,
        capability_token,
        prompt: resolvedPrompt,
        created_at: new Date().toISOString(),
        status: "awaiting_authorization",
      };
      const updatedHistory = mergeTrialHistory(trialHistory, historyItem);
      setTrialHistory(updatedHistory);
      writeTrialHistoryStorage(updatedHistory);
      setCurrentTrialRender({
        render_id,
        capability_token,
        status: "awaiting_authorization",
        beforeUrl: mediaUrls.beforeUrl,
      });

      try {
        await runVideomcpRender(render_id, { capabilityToken: capability_token, isAuthenticated });
      } catch (runErr) {
        if (isAuthenticated) refreshPointsRef.current?.();
        throw runErr;
      }
      if (isAuthenticated) refreshPointsRef.current?.();
      setCurrentTrialRender((prev) => ({ ...prev, status: "running" }));

      pollTimerRef.current = setInterval(async () => {
        try {
          const statData = await getVideomcpRenderStatus(render_id, {
            capabilityToken: capability_token,
            isAuthenticated,
          });
          setCurrentTrialRender((prev) => ({
            ...prev,
            ...statData,
            beforeUrl: mediaUrls.beforeUrl,
            afterUrl: statData.status === "completed" ? mediaUrls.afterUrl : null,
          }));
          const check = classifyTrialPollTerminal(statData);
          if (check.terminal) {
            stopPollingTimer();
            setTrialBusy(false);
            if (check.errorMessage) setTrialError(check.errorMessage);
            if (isAuthenticated) refreshPointsRef.current?.();
            loadTrialCapabilities?.();
            const syncedHistory = updateTrialHistoryStatus(updatedHistory, render_id, statData.status);
            setTrialHistory(syncedHistory);
            writeTrialHistoryStorage(syncedHistory);
          }
        } catch {
          // ignore transient poll errors
        }
      }, 2000);
    } catch (startErr) {
      stopPollingTimer();
      setTrialBusy(false);
      setTrialError(startErr.message || "啟動彩現運算失敗");
    }
  };

  const saveRenderToProject = async () => {
    if (!selectedProject || !currentTrialRender?.afterUrl || typeof commitGeneratedRevision !== "function") return;
    setTrialError("");
    setTrialSavedNotice("");
    try {
      await commitGeneratedRevision(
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
              ? pointsPricing?.ai_txt2img?.cost ?? 10
              : currentTrialRender.staging
                ? pointsPricing?.ai_staging?.cost ?? 10
                : pointsPricing?.ai_restyle?.cost ?? 10,
          idempotencyKey: `trial-task-${currentTrialRender.render_id}`,
        },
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
      setCurrentTrialRender({ ...item, beforeUrl: null, afterUrl: null });
      if (item.status === "completed" && taskId) {
        try {
          const authImageUrl = await taskImageDataUrl(
            `${API_BASE}/ai/image-tasks/${taskId}/image`,
            selectedProject?.case_code || "*",
          );
          setCurrentTrialRender({ ...item, beforeUrl: null, afterUrl: authImageUrl });
        } catch (err) {
          setTrialError(err.message || "載入文生圖結果失敗");
        }
      }
      return;
    }
    const mediaUrls = videomcpRenderMediaUrls(item.render_id, item.capability_token);
    setCurrentTrialRender({
      ...item,
      beforeUrl: mediaUrls.beforeUrl,
      afterUrl: item.status === "completed" ? mediaUrls.afterUrl : null,
    });
    setRightView("canvas");
  };

  return {
    trialBusy,
    trialError,
    setTrialError,
    trialSavedNotice,
    currentTrialRender,
    rightView,
    setRightView,
    trialHistory,
    startImageGeneration,
    saveRenderToProject,
    viewPriorTrialRender,
  };
}
