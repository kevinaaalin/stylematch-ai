import {
  API_BASE,
  buildStylematchHeaders,
  memberAuthHeaders,
  requestBlob,
  requestJson,
  requestMemberJson,
} from "./frontendApiFacade.js";
import {
  createNormalizedApiError,
  OUTCOME_CODES,
} from "../contracts/frontendOutcomeContracts.js";

const AI_ERR_OPTS = {
  module: "A4",
  outcomeCode: OUTCOME_CODES.A4_FAILED,
  enforceTraditionalChinese: true,
};

export async function fetchDirectionCompletionSchema(requestOptions = {}) {
  try {
    const data = await requestJson("/api/v1/ai/direction-completion/schema", {
      notifyGate: false,
      fallbackError: "無法取得四方向補圖設定",
      ...AI_ERR_OPTS,
      ...requestOptions,
    });
    return {
      concept_generation_enabled: data?.concept_generation_enabled === true,
      raw: data,
    };
  } catch {
    return { concept_generation_enabled: false, raw: null };
  }
}

export async function fetchAiHealth(requestOptions = {}) {
  try {
    const data = await requestJson("/api/v1/ai/health", {
      notifyGate: false,
      fallbackError: "無法取得算圖引擎狀態",
      ...AI_ERR_OPTS,
      ...requestOptions,
    });
    const engineOnline =
      data?.local_image?.status === "online" ||
      data?.comfyui === "online" ||
      (data?.adapter === "vgpumcp" && Boolean(data?.vgpumcp?.configured)) ||
      Boolean(data?.cloud_image?.configured);
    return { ...data, comfyui: engineOnline ? "online" : "offline" };
  } catch {
    return { comfyui: "offline" };
  }
}

export async function fetchVideomcpCapabilities(requestOptions = {}) {
  try {
    return await requestJson("/api/v1/stylematch/videomcp/capabilities", {
      notifyGate: false,
      fallbackError: "無法讀取試用能力設定",
      ...AI_ERR_OPTS,
      ...requestOptions,
    });
  } catch {
    return null;
  }
}

export async function fetchAiCapabilitiesAndHealth(requestOptions = {}) {
  const [schema, health, capabilities] = await Promise.all([
    fetchDirectionCompletionSchema(requestOptions),
    fetchAiHealth(requestOptions),
    fetchVideomcpCapabilities(requestOptions),
  ]);
  return { schema, health, capabilities };
}

export async function createAiImageTask(
  payload,
  {
    idempotencyKey = "",
    purpose = "stylematch_design_recommendation_draft",
    caseCode = "*",
    isTxt2Img = false,
  } = {},
  requestOptions = {},
) {
  try {
    const data = await requestJson("/api/v1/ai/image-tasks", {
      method: "POST",
      headers: buildStylematchHeaders({
        idempotencyKey: idempotencyKey || `stylematch-task-${crypto.randomUUID()}`,
        purpose,
        caseAuthorization: caseCode,
      }),
      body: payload,
      fallbackError: isTxt2Img ? "建立文生圖任務失敗，請稍後再試。" : "無法建立 AI 圖片生成任務，請稍後再試。",
      ...AI_ERR_OPTS,
      ...requestOptions,
    });
    if (!data?.task?.ai_task_id) {
      throw createNormalizedApiError({
        message: "伺服器未回傳任務編號。",
        fallback: "伺服器未回傳任務編號。",
        ...AI_ERR_OPTS,
      });
    }
    return data;
  } catch (err) {
    if (isTxt2Img && (err?.code === "UNAUTHORIZED" || err?.code === "EMAIL_NOT_VERIFIED" || err?.status === 401)) {
      throw createNormalizedApiError({
        status: err.status || 401,
        code: err.code || "UNAUTHORIZED",
        data: err.data || {},
        message: "使用純文字文生圖需先登入會員並完成 Email 驗證。",
        fallback: "使用純文字文生圖需先登入會員並完成 Email 驗證。",
        ...AI_ERR_OPTS,
      });
    }
    throw err;
  }
}

export async function getAiImageTaskStatus(aiTaskId, { caseCode = "*", purpose = "stylematch_ai_task_status", idempotencyKey = "" } = {}, requestOptions = {}) {
  return requestJson(`/api/v1/ai/image-tasks/${encodeURIComponent(aiTaskId)}`, {
    headers: buildStylematchHeaders({
      idempotencyKey: idempotencyKey || `stylematch-status-${aiTaskId}`,
      purpose,
      caseAuthorization: caseCode,
      includeContentType: false,
    }),
    fallbackError: "無法取得 AI 圖片生成進度，請確認服務連線後再試。",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function createAndPollImageTask(payload, { createOpts = {}, statusOpts = {} } = {}, requestOptions = {}) {
  const created = await createAiImageTask(payload, createOpts, requestOptions);
  if (["completed", "failed"].includes(created.task.status)) return { created, latest: created.task };
  const latestData = await getAiImageTaskStatus(created.task.ai_task_id, statusOpts, requestOptions);
  return { created, latest: latestData?.task || created.task };
}

export async function fetchDownloadEntitlement(aiTaskId, { sessionId = "", caseCode = "*" } = {}, requestOptions = {}) {
  const suffix = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : "";
  return requestJson(`/api/v1/ai/image-tasks/${encodeURIComponent(aiTaskId)}/download-entitlement${suffix}`, {
    headers: buildStylematchHeaders({
      idempotencyKey: `stylematch-entitlement-${aiTaskId}`,
      purpose: "stylematch_download_entitlement",
      caseAuthorization: caseCode,
      includeContentType: false,
    }),
    fallbackError: "無法確認付款與下載權限，請稍後再試。",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function fetchSampleLivingRoomBlob(path = "/home-showcase/living-room-before.jpg", requestOptions = {}) {
  const target = /^https?:\/\//i.test(path) ? path : `${path.startsWith("/") ? "" : "/"}${path}`;
  return requestBlob(target, {
    fallbackError: "載入範例照片失敗",
    notifyGate: false,
    sameOrigin: !/^https?:\/\//i.test(target),
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function requestMaskSuggestions(referenceImage, requestOptions = {}) {
  return requestJson("/api/v1/stylematch/videomcp/mask-suggestions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { reference_image: referenceImage },
    fallbackError: "擺設範圍建議失敗",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function createVideomcpRender(payload, { isAuthenticated = false } = {}, requestOptions = {}) {
  return requestJson("/api/v1/stylematch/videomcp/renders", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(isAuthenticated ? memberAuthHeaders() : {}) },
    body: payload,
    fallbackError: "建立任務失敗",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function runVideomcpRender(renderId, { capabilityToken = "", isAuthenticated = false } = {}, requestOptions = {}) {
  return requestJson(`/api/v1/stylematch/videomcp/renders/${encodeURIComponent(renderId)}/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(isAuthenticated ? memberAuthHeaders() : {}),
      ...(capabilityToken ? { "X-Render-Capability": capabilityToken } : {}),
    },
    fallbackError: "啟動運算失敗",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function getVideomcpRenderStatus(renderId, { capabilityToken = "", isAuthenticated = false } = {}, requestOptions = {}) {
  return requestJson(`/api/v1/stylematch/videomcp/renders/${encodeURIComponent(renderId)}`, {
    headers: {
      ...(isAuthenticated ? memberAuthHeaders() : {}),
      ...(capabilityToken ? { "X-Render-Capability": capabilityToken } : {}),
    },
    fallbackError: "無法取得試用彩現進度",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export function videomcpRenderMediaUrls(renderId, capabilityToken = "") {
  const qs = capabilityToken ? `?token=${encodeURIComponent(capabilityToken)}` : "";
  const id = encodeURIComponent(renderId);
  return {
    beforeUrl: `${API_BASE}/stylematch/videomcp/renders/${id}/before${qs}`,
    afterUrl: `${API_BASE}/stylematch/videomcp/renders/${id}/after${qs}`,
  };
}

export async function createAndPollTrialRender(payload, { isAuthenticated = false } = {}, requestOptions = {}) {
  const created = await createVideomcpRender(payload, { isAuthenticated }, requestOptions);
  const { render_id: renderId, capability_token: capabilityToken } = created;
  await runVideomcpRender(renderId, { capabilityToken, isAuthenticated }, requestOptions);
  const status = await getVideomcpRenderStatus(renderId, { capabilityToken, isAuthenticated }, requestOptions);
  return { render_id: renderId, capability_token: capabilityToken, status, mediaUrls: videomcpRenderMediaUrls(renderId, capabilityToken) };
}

export async function fetchDirectionReferences(aiTaskId, { caseCode = "*" } = {}, requestOptions = {}) {
  const result = await requestJson(`/api/v1/ai/image-tasks/${encodeURIComponent(aiTaskId)}/direction-references`, {
    headers: buildStylematchHeaders({
      idempotencyKey: `direction-set-${aiTaskId}`,
      purpose: "stylematch_direction_reference_read",
      caseAuthorization: caseCode,
      includeContentType: false,
    }),
    fallbackError: "四方向參考圖尚未就緒，請確認後端已更新。",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
  if (result?.ordered_sources?.length !== 4 || !result?.known_pixels_preserved || !result?.shared_scene) {
    throw createNormalizedApiError({
      data: result,
      message: "四方向共同底圖或原圖保留檢查未通過。",
      fallback: "四方向共同底圖或原圖保留檢查未通過。",
      ...AI_ERR_OPTS,
    });
  }
  return result;
}

export async function downloadAiTaskOutput(aiTaskId, { caseCode = "*" } = {}, requestOptions = {}) {
  return requestBlob(`/api/v1/ai/image-tasks/${encodeURIComponent(aiTaskId)}/download`, {
    headers: buildStylematchHeaders({
      idempotencyKey: `stylematch-download-${aiTaskId}`,
      purpose: "stylematch_paid_file_download",
      caseAuthorization: caseCode,
      includeContentType: false,
    }),
    fallbackError: "下載失敗，請確認付款與下載權限後再試一次。",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function unlockAiTaskDownloadWithPoints(aiTaskId, requestOptions = {}) {
  return requestMemberJson(`/api/v1/ai/image-tasks/${encodeURIComponent(aiTaskId)}/unlock-with-points`, {
    method: "POST",
    body: {},
    fallbackError: "點數解鎖下載失敗，請確認點數餘額。",
    ...AI_ERR_OPTS,
    ...requestOptions,
  });
}

export async function checkoutAiTaskDownload(
  aiTaskId,
  { useSandbox = false, caseCode = "*" } = {},
  requestOptions = {},
) {
  const sendCheckout = (sandboxMode) => {
    const suffix = sandboxMode ? "sandbox-checkout" : "checkout-session";
    return requestJson(`/api/v1/ai/image-tasks/${encodeURIComponent(aiTaskId)}/${suffix}`, {
      method: "POST",
      headers: buildStylematchHeaders({
        idempotencyKey: `stylematch-checkout-${aiTaskId}${sandboxMode ? "-sandbox" : ""}`,
        purpose: "stylematch_download_checkout",
        caseAuthorization: caseCode,
      }),
      body: sandboxMode ? { payment_method: "sandbox_dev" } : {},
      fallbackError: "無法建立安全付款頁面，請稍後再試。",
      ...AI_ERR_OPTS,
      ...requestOptions,
    });
  };

  try {
    return await sendCheckout(useSandbox);
  } catch (err) {
    if (!useSandbox && err?.code === "PAYMENT_PROVIDER_NOT_CONFIGURED") {
      return sendCheckout(true);
    }
    throw err;
  }
}

export async function unlockOrCheckoutTask(aiTaskId, options = {}, requestOptions = {}) {
  if (options.method === "points") {
    return unlockAiTaskDownloadWithPoints(aiTaskId, requestOptions);
  }
  return checkoutAiTaskDownload(aiTaskId, options, requestOptions);
}
