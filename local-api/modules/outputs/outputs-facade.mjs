import { createHash } from "node:crypto";
import { join } from "node:path";
import { inspectGeneratedImage } from "../../ai-quality.mjs";
import {
  ADMIN_OUTPUTS_DEFAULT_LIMIT,
  ADMIN_OUTPUTS_MAX_LIMIT,
  ADMIN_THUMB_MAX_CONCURRENCY,
  ADMIN_THUMB_MAX_DIM,
  ADMIN_THUMB_QUALITY,
  STATUS_GROUPS,
  createAdminOutputs,
  decodeCursor,
  encodeCursor,
  formatGpuHardware,
  serializeImageTaskOutput,
  serializeRenderOutput,
  statusGroup,
  warmAdminOutputThumbs,
} from "./task-projection-store.mjs";

export {
  ADMIN_OUTPUTS_DEFAULT_LIMIT,
  ADMIN_OUTPUTS_MAX_LIMIT,
  ADMIN_THUMB_MAX_CONCURRENCY,
  ADMIN_THUMB_MAX_DIM,
  ADMIN_THUMB_QUALITY,
  STATUS_GROUPS,
  createAdminOutputs,
  decodeCursor,
  encodeCursor,
  formatGpuHardware,
  serializeImageTaskOutput,
  serializeRenderOutput,
  statusGroup,
  warmAdminOutputThumbs,
};

/**
 * A6 Customer Output Views Facade.
 * Projects single-table `ai_image_tasks` views (including nested `stage_renders[]`),
 * refreshes pending ComfyUI task states, and delegates admin output queries/thumbs
 * to `task-projection-store.mjs`.
 */
export function createOutputsService({
  db,
  dataDir,
  host,
  port,
  comfyUrl,
  comfyCheckpoint,
  now,
  fail,
  ledger,
  readImageTaskOutput,
}) {
  const adminOutputs = createAdminOutputs(db, {
    readImageTaskOutput,
    cloudImageDir: join(dataDir, "cloud-image-tasks"),
    dataDir,
  });

  function serializeImageTask(row) {
    const { capability_token: _cap, ...rest } = row;
    const providerMeta = row.provider_metadata ? JSON.parse(row.provider_metadata) : null;
    return {
      ...rest,
      quality_report: row.quality_report ? JSON.parse(row.quality_report) : null,
      operation: row.operation_metadata ? JSON.parse(row.operation_metadata) : null,
      provider_metadata: providerMeta,
      pano360_stitch_mode: providerMeta?.pano360_stitch_mode || null,
      viewer_constraints: providerMeta?.viewer_constraints || null,
      gpu_used: typeof providerMeta?.gpu_used === "boolean" ? providerMeta.gpu_used : null,
      image_url: row.status === "completed" ? `http://${host}:${port}/api/v1/ai/image-tasks/${row.ai_task_id}/image` : null,
      human_review_required: true,
      advisory_only: true,
      output_label: "AI 設計建議草案，非施工圖或正式決策",
    };
  }

  async function refreshImageTask(aiTaskId) {
    const row = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
    if (!row) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
    if (["completed", "failed"].includes(row.status)) return row;
    if (["vgpumcp", "google_gemini", "cpu"].includes(row.provider_id)) return row;
    try {
      const response = await fetch(`${comfyUrl}/history/${encodeURIComponent(row.prompt_id)}`);
      if (!response.ok) return row;
      const history = await response.json();
      const item = history[row.prompt_id];
      const image = item && Object.values(item.outputs || {}).flatMap((output) => output.images || [])[0];
      if (image) {
        let qualityReport = null;
        let outputSha256 = null;
        try {
          const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || "", type: image.type || "output" });
          const imageResponse = await fetch(`${comfyUrl}/view?${query}`);
          if (imageResponse.ok) {
            const bytes = Buffer.from(await imageResponse.arrayBuffer());
            outputSha256 = createHash("sha256").update(bytes).digest("hex");
            qualityReport = inspectGeneratedImage({
              bytes,
              contentType: imageResponse.headers.get("content-type") || "",
              expectedWidth: row.width,
              expectedHeight: row.height,
              outputType: row.requested_output_type,
            });
          }
        } catch { /* Completion remains valid; QA can be retried while ComfyUI restarts. */ }
        db.prepare("UPDATE ai_image_tasks SET status='completed',output_filename=?,output_subfolder=?,output_type=?,quality_report=?,output_sha256=?,updated_at=? WHERE ai_task_id=?")
          .run(image.filename, image.subfolder || "", image.type || "output", qualityReport ? JSON.stringify(qualityReport) : null, outputSha256, now(), aiTaskId);
        const comfyElapsed = Number(Math.max(0, (Date.now() - (Date.parse(row.created_at) || Date.now())) / 1000).toFixed(2));
        ledger.finalizeUsageCost({
          referenceId: aiTaskId,
          status: "completed",
          provider: "comfyui",
          modelName: row.checkpoint || comfyCheckpoint,
          gpuSeconds: comfyElapsed,
          imageCount: 1,
        });
      } else if (item?.status?.status_str === "error") {
        db.prepare("UPDATE ai_image_tasks SET status='failed',error=?,updated_at=? WHERE ai_task_id=?").run(JSON.stringify(item.status.messages || []), now(), aiTaskId);
        const refundRes = ledger.refundFeature({ userId: row.user_id || null, referenceId: aiTaskId, reason: "ComfyUI 生成失敗自動退回點數" });
        const comfyElapsed = Number(Math.max(0, (Date.now() - (Date.parse(row.created_at) || Date.now())) / 1000).toFixed(2));
        ledger.finalizeUsageCost({
          referenceId: aiTaskId,
          status: refundRes?.refunded ? "refunded" : "failed",
          pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
          provider: "comfyui",
          modelName: row.checkpoint || comfyCheckpoint,
          gpuSeconds: comfyElapsed,
        });
      } else {
        db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=?").run(now(), aiTaskId);
      }
    } catch { /* Keep the persisted task retryable while ComfyUI restarts. */ }
    return db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
  }

  return {
    adminOutputs,
    serializeImageTask,
    refreshImageTask,
  };
}
