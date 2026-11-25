import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { extractWarmReceiptFields, parseAccountGroupKey } from "../vgpu-gateway/index.mjs";
import {
  LOW_CHANGE_MESSAGE,
  SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD,
  SDXL_INPAINT_LOW_CHANGE_THRESHOLD,
  TERMINAL_STATUSES,
  measureChangeRmse,
  measureMaskedChangeRmse,
  sha256Hex,
} from "./restyle-prompt-builder.mjs";

export function ensureRenderJobTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stylematch_video_render_jobs (
      render_id TEXT PRIMARY KEY,
      videomcp_job_id TEXT UNIQUE,
      user_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      project_id TEXT,
      status TEXT NOT NULL,
      normalized_image_path TEXT NOT NULL,
      prompt TEXT NOT NULL,
      negative_prompt TEXT NOT NULL,
      removed_terms TEXT NOT NULL DEFAULT '[]',
      quota_day TEXT,
      backend_result TEXT,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stylematch_video_audit_log (
      audit_id TEXT PRIMARY KEY,
      render_id TEXT,
      action TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  const renderColumns = new Set(db.prepare("PRAGMA table_info(stylematch_video_render_jobs)").all().map((column) => column.name));
  for (const [name, definition] of [
    ["request_id", "TEXT"], ["account_id", "TEXT"], ["receipt_code", "TEXT"], ["output_path", "TEXT"],
    ["output_sha256", "TEXT"], ["settled_at", "TEXT"], ["capability_token", "TEXT"], ["reserved_units", "REAL DEFAULT 0"],
    ["actual_cost_units", "REAL DEFAULT 0"], ["webdav_input_path", "TEXT"], ["render_mode", "TEXT"],
    ["mask_path", "TEXT"], ["mask_sha256", "TEXT"], ["client_account", "TEXT"], ["create_spec", "TEXT"],
  ]) {
    if (!renderColumns.has(name)) db.exec(`ALTER TABLE stylematch_video_render_jobs ADD COLUMN ${name} ${definition}`);
  }
}

export function jobInputDavPaths(row, webdavClient) {
  const paths = [];
  if (row?.webdav_input_path) paths.push(row.webdav_input_path);
  const rowPrefix = row?.webdav_input_path?.match(/^(\/dav\/[^/]+\/)/)?.[1] || "";
  const pfx = rowPrefix || webdavClient?.getDavPrefix() || "";
  try {
    const spec = row?.create_spec ? JSON.parse(row.create_spec) : null;
    const extraCount = Array.isArray(spec?.extraReferencePaths) ? spec.extraReferencePaths.length : 0;
    for (let i = 0; i < extraCount; i += 1) {
      const rel = `inputs/${row.render_id}_ref_${i + 1}.png`;
      paths.push(pfx ? `${pfx}${rel}` : rel);
    }
    if (spec?.hasMask) {
      const maskRel = `inputs/${row.render_id}_mask.png`;
      paths.push(pfx ? `${pfx}${maskRel}` : maskRel);
    }
  } catch {
    // Ignore malformed create_spec.
  }
  return paths;
}

export function serializeRenderRow(row, extra, { effectiveGroupKey, labelForAccountId }) {
  let backendParsed = extra?.backend || null;
  if (!backendParsed && row.backend_result) {
    try { backendParsed = JSON.parse(row.backend_result); } catch { backendParsed = null; }
  }
  const warm = extractWarmReceiptFields(
    backendParsed?.data?.result?.data,
    backendParsed?.data?.result,
    backendParsed?.data,
    backendParsed,
  );
  return {
    render_id: row.render_id, videomcp_job_id: row.videomcp_job_id, status: row.status, final: TERMINAL_STATUSES.has(row.status),
    ...(row.status === "low_change" ? { message: LOW_CHANGE_MESSAGE } : {}),
    receipt_code: row.receipt_code ?? null, request_id: row.request_id ?? null, account: row.account_id ?? null,
    supplied_accounts: parseAccountGroupKey(effectiveGroupKey(row.client_account)),
    account_label: labelForAccountId(row.account_id, parseAccountGroupKey(effectiveGroupKey(row.client_account))),
    output_sha256: row.output_sha256 ?? null, settled_at: row.settled_at ?? null, reserved_units: row.reserved_units ?? 0,
    actual_cost_units: row.actual_cost_units ?? null,
    ...warm,
    ...extra,
  };
}

export async function retrieveRenderSingleClip({
  clip,
  destination,
  davInputPath = null,
  clientAccount = null,
  jobId = null,
  wsOutputs = null,
  webdavClient = null,
  exportDir,
  accountList = [],
  callToolForAccount,
}) {
  if (typeof clip?.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(clip.sha256)) {
    return { ok: false, reason: "receipt carries no sha256 for the clip", details: { clip: clip?.index ?? null } };
  }
  let bytes;
  let davOutputPath = null;
  if (webdavClient) {
    try {
      const rowPrefix = davInputPath?.match(/^(\/dav\/[^/]+\/)/)?.[1];
      if (rowPrefix) webdavClient.setDavPrefix(rowPrefix);
      else if (!webdavClient.getDavPrefix()) {
        try {
          const ws = await callToolForAccount(clientAccount || accountList[0], "vgpumcp_cache_provision", {});
          if (ws?.data?.dav_path) webdavClient.setDavPrefix(ws.data.dav_path);
        } catch {}
      }
      let targetPath = clip.path;
      if (typeof targetPath !== "string" || targetPath.startsWith("/") || !targetPath.startsWith("outputs/")) {
        const fileName = wsOutputs?.files?.find((f) => f.startsWith(`clip_${clip.index}`)) || `clip_${clip.index || 1}.png`;
        const dir = wsOutputs?.directory || `outputs/${jobId}`;
        targetPath = `${dir}/${fileName}`.replace(/^\//, "");
      }
      const activePrefix = rowPrefix || webdavClient.getDavPrefix() || "";
      davOutputPath = activePrefix ? `${activePrefix}${targetPath}` : targetPath;
      bytes = await webdavClient.getOutput(targetPath);
    } catch (err) {
      return { ok: false, reason: "webdav output retrieval failed", davOutputPath, details: { clip: clip.index ?? null, path: clip.path, error: err.message } };
    }
    writeFileSync(destination, bytes);
  } else {
    const source = typeof clip.path === "string" ? resolve(clip.path) : null;
    const inside = source && isAbsolute(clip.path) && !relative(exportDir, source).startsWith("..") && relative(exportDir, source) !== "";
    if (!inside) {
      return { ok: false, reason: "clip path is missing or outside the videomcp export directory", details: { clip: clip.index ?? null, path: clip.path ?? null } };
    }
    if (!existsSync(source)) {
      return { ok: false, reason: "exported file is missing", details: { clip: clip.index ?? null, path: source } };
    }
    copyFileSync(source, destination);
    bytes = readFileSync(destination);
  }
  const actual = sha256Hex(bytes);
  if (actual !== clip.sha256) {
    return { ok: false, reason: "sha256 mismatch", davOutputPath, details: { clip: clip.index ?? null, expected: clip.sha256, actual } };
  }
  return { ok: true, path: destination, bytes, sha256: actual, davOutputPath };
}

export async function retrieveRenderOutput({
  renderId,
  receipt,
  row,
  backendResult = null,
  dataDir,
  retrieveSingleClipFn,
}) {
  const clips = Array.isArray(receipt?.data?.clips) ? receipt.data.clips.filter((clip) => clip?.status === "ok") : [];
  const fail = (reason, details = {}, retrievedPaths = []) => ({
    status: "failed_verification",
    output: null,
    verification: { ok: false, reason, ...details },
    retrievedPaths,
  });
  if (!clips.length) return fail("receipt lists no ok clip path");
  const directory = join(dataDir, "videomcp-renders", renderId);
  const copies = [];
  const retrievedPaths = [];
  const wsOutputs = backendResult?.data?.workspace_outputs;
  for (const clip of clips) {
    const destination = join(directory, `output_clip_${Number(clip.index) || copies.length + 1}.png`);
    const fetched = await retrieveSingleClipFn({
      clip,
      destination,
      davInputPath: row.webdav_input_path,
      clientAccount: row.client_account,
      jobId: row.videomcp_job_id,
      wsOutputs,
    });
    if (fetched.davOutputPath) retrievedPaths.push(fetched.davOutputPath);
    if (!fetched.ok) return fail(fetched.reason, fetched.details, retrievedPaths);
    copies.push({ path: fetched.path, sha256: fetched.sha256 });
  }
  return { status: "completed", output: copies[0], copies, verification: { ok: true, clips: copies.length }, retrievedPaths };
}

export function assessRenderChange({
  renderId,
  row,
  copies = [],
  dataDir,
  options = {},
  lowChangeThreshold,
  stagingLowChangeThreshold,
}) {
  const directory = join(dataDir, "videomcp-renders", renderId);
  const masked = (row.render_mode === "staging" || row.render_mode === "sdxl_inpaint") && Boolean(row.mask_path);
  const inpaintThreshold = Number.isFinite(options.inpaintLowChangeThreshold) ? options.inpaintLowChangeThreshold : SDXL_INPAINT_LOW_CHANGE_THRESHOLD;
  const sdxlImg2ImgThreshold = Number.isFinite(options.sdxlImg2ImgLowChangeThreshold) ? options.sdxlImg2ImgLowChangeThreshold : SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD;
  const threshold = row.render_mode === "staging"
    ? stagingLowChangeThreshold
    : row.render_mode === "sdxl_inpaint"
      ? inpaintThreshold
      : (row.render_mode === "sdxl_img2img" || row.render_mode === "sdxl_ipadapter")
        ? sdxlImg2ImgThreshold
        : lowChangeThreshold;
  const clips = copies.map((copy, index) => ({
    index: index + 1,
    rmse: masked
      ? measureMaskedChangeRmse({ inputPath: row.normalized_image_path, outputPath: copy.path, maskPath: row.mask_path, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand })
      : measureChangeRmse({
          inputPath: row.normalized_image_path, outputPath: copy.path, probePath: join(directory, `rmse_probe_${index + 1}.png`),
          compareCommand: options.compareCommand, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand,
        }),
  }));
  const measured = clips.map((clip) => clip.rmse).filter((value) => value != null);
  const maxRmse = measured.length ? Math.max(...measured) : null;
  return { scope: masked ? "mask" : "image", threshold, clips, max_rmse: maxRmse, low_change: maxRmse != null && maxRmse < threshold };
}
