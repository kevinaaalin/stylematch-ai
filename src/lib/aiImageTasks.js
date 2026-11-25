import { API_ORIGIN, localDevelopmentToken, memberAuthHeaders, notifyMemberGate } from './deploymentConfig.js';
import { taskImageDataUrl } from './aiTaskImage.js';
import { normalizeImageSourceMediaUrls } from './floorPlanMedia.js';
const API_BASE = `${API_ORIGIN}/api/v1`;

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export const aiTaskHeaders = ({ idempotencyKey, purpose, caseCode = "*" }) => {
  let token = "";
  try {
    token = localDevelopmentToken();
  } catch {
    token = "";
  }
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...memberAuthHeaders(),
    "X-Tenant-Id": "tenant_local_tigi",
    "X-Organization-Id": "org_local_headquarter",
    "X-User-Id": "stylematch-local-user",
    "X-Member-Tier": "certified_member",
    "X-Certified-Member-Type": "designer",
    "X-Case-Role": "designer",
    "X-Server-Role": "headquarter",
    "X-Case-Authorization": caseCode || "*",
    "X-Purpose": purpose,
    "X-Consent-Ref": "consent_stylematch_local",
    "X-Trace-Id": `stylematch-${crypto.randomUUID()}`,
    "Idempotency-Key": idempotencyKey,
  };
};

async function readResponse(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || `AI task request failed (${response.status}).`);
    error.code = payload.code || "AI_TASK_REQUEST_FAILED";
    error.status = response.status;
    notifyMemberGate(error.code);
    throw error;
  }
  return payload;
}

export async function createAndWaitForImageTask({
  project,
  prompt,
  negativePrompt,
  outputType,
  purpose,
  sourceMediaUrls = [],
  width = 1024,
  height = 768,
  operation = {},
  provider = import.meta.env.VITE_AI_IMAGE_PROVIDER || undefined,
  quality = "standard",
  timeoutMs = 360000,
  compactPreview = false,
  idempotencyKey: suppliedKey,
  seed,
  sourcePage,
  taskScope,
  // Opt-in for FloorPlanVisualizer only: the server converts PDF page 1 to PNG for the Vertex floor-plan route.
  allowPdfSource = false,
}) {
  const filteredSourceMediaUrls = allowPdfSource
    ? [...new Set((Array.isArray(sourceMediaUrls) ? sourceMediaUrls : []).filter(Boolean))]
    : normalizeImageSourceMediaUrls(sourceMediaUrls);
  const idempotencyKey = suppliedKey || `${outputType}-${project?.project_id || "local"}-${crypto.randomUUID()}`;
  const headers = aiTaskHeaders({ idempotencyKey, purpose, caseCode: project?.case_code || "*" });
  const created = await readResponse(await fetch(`${API_BASE}/ai/image-tasks`, {
    method: "POST",
    headers: { ...headers, ...memberAuthHeaders() },
    body: JSON.stringify({
      prompt,
      ...(seed !== undefined ? { seed } : {}),
      ...(sourcePage ? { source_page: sourcePage } : {}),
      ...(taskScope ? { task_scope: taskScope } : {}),
      negative_prompt: negativePrompt,
      stylematch_project_id: project?.stylematch_project_id || project?.project_id || null,
      case_code: project?.case_code || null,
      width,
      height,
      output_type: outputType,
      proposal_scope: "stylematch_pre_match_concept",
      source_media_urls: filteredSourceMediaUrls,
      source_media_count: filteredSourceMediaUrls.length,
      operation,
      provider,
      quality,
    }),
  }));

  const taskTokenHeaders = created.capability_token ? { "X-Ai-Task-Token": created.capability_token } : {};
  let task = created.task;
  const deadline = Date.now() + timeoutMs;
  while (task && ["queued", "running"].includes(task.status) && Date.now() < deadline) {
    await sleep(1200);
    task = (await readResponse(await fetch(`${API_BASE}/ai/image-tasks/${task.ai_task_id}`, {
      headers: {
        ...aiTaskHeaders({
          idempotencyKey: `status-${task.ai_task_id}`,
          purpose: `${purpose}_status`,
          caseCode: project?.case_code || "*",
        }),
        ...taskTokenHeaders,
      },
    }))).task;
  }
  if (!task || task.status !== "completed" || !task.image_url) {
    throw new Error(task?.error || (Date.now() >= deadline ? "AI task timed out." : "AI task did not complete."));
  }
  return {
    url: await taskImageDataUrl(task.image_url, project?.case_code || '*', compactPreview, taskTokenHeaders),
    source_url: task.image_url,
    task,
    generation_source:
      task.provider_id === "google_gemini"
        ? "google_gemini_image"
        : task.provider_id === "vgpumcp"
          ? "vgpumcp_txt2img_sdxl"
          : "local_api_comfyui",
    authoritative: true,
  };
}
