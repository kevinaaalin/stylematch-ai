import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveHostBinary } from "../../comfy-parity.mjs";

export const PDF_SOURCE_MAX_BYTES = 30 * 1024 * 1024;
export const DEFAULT_PDFTOPPM_WIN =
  "C:\\Users\\Kevin\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\native\\poppler\\Library\\bin\\pdftoppm.exe";

function defaultFail(message, code, status = 500, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  err.details = details;
  return err;
}

export function resolvePdfToPpmBin(env = process.env) {
  return resolveHostBinary(env?.FLOORPLAN_PDFTOPPM, "pdftoppm", DEFAULT_PDFTOPPM_WIN);
}

/**
 * Renders PDF page 1 to PNG via pdftoppm.
 */
export function renderPdfFirstPageToPng(
  bytes,
  { dpi = 200, workDir = null, dataDir = ".", pdftoppmBin = resolvePdfToPpmBin(), uid = (p) => `${p}_${randomUUID()}` } = {},
) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) {
    throw Object.assign(new Error("PDF floor plan is empty."), { code: "PDF_SOURCE_EMPTY" });
  }
  if (bytes.length > PDF_SOURCE_MAX_BYTES) {
    throw Object.assign(new Error("PDF floor plan exceeds 30 MB."), { code: "PDF_SOURCE_TOO_LARGE" });
  }
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw Object.assign(new Error("Uploaded file is not a valid PDF."), { code: "PDF_SOURCE_INVALID" });
  }
  const dir = workDir || join(dataDir, "pdf-renders", uid("pdfrender"));
  mkdirSync(dir, { recursive: true });
  const sourcePath = join(dir, "source.pdf");
  writeFileSync(sourcePath, bytes);
  const renderPrefix = join(dir, "page");
  const safeDpi = Math.min(300, Math.max(72, Number(dpi) || 200));
  const rendered = spawnSync(
    pdftoppmBin,
    ["-f", "1", "-l", "1", "-singlefile", "-png", "-r", String(safeDpi), "-scale-to", "4096", sourcePath, renderPrefix],
    { encoding: "utf8", timeout: 120000, windowsHide: true },
  );
  if (rendered.error || rendered.status !== 0 || !existsSync(`${renderPrefix}.png`)) {
    throw Object.assign(
      new Error(rendered.error?.message || String(rendered.stderr || "").slice(0, 300) || "PDF floorplan rendering failed."),
      { code: "PDF_RENDER_FAILED" },
    );
  }
  return { pngPath: `${renderPrefix}.png`, sourcePath, bytes: readFileSync(`${renderPrefix}.png`), dir };
}

/**
 * Persists a task's primary input image under `cloud-image-tasks/<aiTaskId>.source.<ext>` for AdminOutputs `/before`.
 */
export function persistTaskBeforeSource(aiTaskId, bytes, mimeType = "image/png", { dataDir = "." } = {}) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) return {};
  const cloudDir = join(dataDir, "cloud-image-tasks");
  mkdirSync(cloudDir, { recursive: true });
  const lower = String(mimeType || "").toLowerCase();
  const ext = lower.includes("png") ? "png" : lower.includes("webp") ? "webp" : "jpg";
  const sourceFilename = `${aiTaskId}.source.${ext}`;
  writeFileSync(join(cloudDir, sourceFilename), bytes);
  return {
    source_filename: sourceFilename,
    source_sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

/**
 * Reads persisted task output bytes and verifies SHA-256 integrity when recorded.
 */
export async function readImageTaskOutput(
  task,
  { comfyUrl = process.env.COMFYUI_URL || "http://127.0.0.1:8188", fetchImpl = fetch } = {},
) {
  if ((task.provider_id === "google_gemini" || task.provider_id === "vgpumcp") && task.output_path) {
    if (!existsSync(task.output_path)) {
      throw defaultFail("Generated image file is missing.", "AI_IMAGE_MISSING", 404, { provider: task.provider_id });
    }
    const bytes = readFileSync(task.output_path);
    if (task.output_sha256 && createHash("sha256").update(bytes).digest("hex") !== task.output_sha256) {
      throw defaultFail("Generated image integrity check failed.", "AI_IMAGE_TAMPERED", 500, { provider: task.provider_id });
    }
    return { bytes, contentType: task.output_mime_type || "image/png" };
  }
  const query = new URLSearchParams({
    filename: task.output_filename,
    subfolder: task.output_subfolder || "",
    type: task.output_type || "output",
  });
  const response = await fetchImpl(`${comfyUrl}/view?${query}`);
  if (!response.ok) {
    throw defaultFail("Generated image could not be read.", "AI_IMAGE_READ_FAILED", 502, { provider: task.provider_id || "comfyui" });
  }
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get("content-type") || "image/png",
  };
}

/**
 * Downloads or decodes a source URL to a file path on disk (for panorama inputs).
 */
export async function materializeImageSource(sourceUrl, outputBase, { fetchImpl = fetch } = {}) {
  if (!sourceUrl || (!sourceUrl.startsWith("data:image/") && !/^https?:\/\//.test(sourceUrl))) {
    throw new Error("Unsupported panorama source URL.");
  }
  const response = await fetchImpl(sourceUrl);
  if (!response.ok) throw new Error(`Panorama source could not be read (${response.status}).`);
  const contentType = response.headers.get("content-type") || "";
  const extension = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
  const path = `${outputBase}.${extension}`;
  writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  return path;
}

/**
 * Resolves a source media reference (PDF data URL, image data URL, prior AI task, legacy render, static asset, or HTTP URL).
 */
export async function resolveSourceMediaEntry(
  sourceUrl,
  {
    allowPdf = false,
    db = null,
    dataDir = ".",
    rootDir = ".",
    comfyUrl = process.env.COMFYUI_URL || "http://127.0.0.1:8188",
    pdftoppmBin = resolvePdfToPpmBin(),
    uid = (p) => `${p}_${randomUUID()}`,
    fetchImpl = fetch,
    readTaskOutput = null,
  } = {},
) {
  const raw = String(sourceUrl || "").trim();
  if (!raw) return null;

  const pdfMatch = allowPdf ? raw.match(/^data:application\/(?:x-)?pdf(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/i) : null;
  if (pdfMatch) {
    const pdfBytes = Buffer.from(pdfMatch[1], "base64");
    const rendered = renderPdfFirstPageToPng(pdfBytes, { dpi: 200, dataDir, pdftoppmBin, uid });
    try { rmSync(rendered.dir, { recursive: true, force: true }); } catch { /* best-effort scratch cleanup */ }
    return { bytes: rendered.bytes, mimeType: "image/png", dataUrl: null, sourceRef: "inline_pdf_page1", sourceKind: "pdf" };
  }

  const dataMatch = raw.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (dataMatch) {
    const mimeType = dataMatch[1].toLowerCase() === "image/jpg" ? "image/jpeg" : dataMatch[1].toLowerCase();
    const bytes = Buffer.from(dataMatch[2], "base64");
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) {
      throw new Error("Source image data URL size out of range.");
    }
    return { bytes, mimeType, dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`, sourceRef: "inline_data_url" };
  }

  const taskImgMatch = raw.match(/\/api\/v1\/ai\/image-tasks\/([^/?#]+)\/image/);
  if (taskImgMatch && db) {
    const srcTask = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(decodeURIComponent(taskImgMatch[1]));
    if (srcTask && srcTask.status === "completed") {
      const output = readTaskOutput
        ? await readTaskOutput(srcTask)
        : await readImageTaskOutput(srcTask, { comfyUrl, fetchImpl });
      const mimeType = output.contentType || "image/png";
      return {
        bytes: output.bytes,
        mimeType,
        dataUrl: `data:${mimeType};base64,${output.bytes.toString("base64")}`,
        sourceRef: `ai_task:${srcTask.ai_task_id}`,
      };
    }
  }

  const videoImgMatch = raw.match(/\/api\/v1\/stylematch\/videomcp\/renders\/([^/?#]+)\/(before|after)/);
  if (videoImgMatch && db) {
    const renderRow = db
      .prepare("SELECT * FROM stylematch_video_render_jobs WHERE render_id=?")
      .get(decodeURIComponent(videoImgMatch[1]));
    if (renderRow) {
      const filePath = videoImgMatch[2] === "before" ? renderRow.normalized_image_path : renderRow.output_path;
      if (filePath && existsSync(filePath)) {
        const bytes = readFileSync(filePath);
        return {
          bytes,
          mimeType: "image/png",
          dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
          sourceRef: `videomcp:${renderRow.render_id}`,
        };
      }
    }
  }

  const cleanRel = raw.split("?")[0].replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "");
  if (cleanRel.startsWith("home-showcase/") || cleanRel.startsWith("style-reference-db/")) {
    for (const baseDir of [join(rootDir, "..", "public"), join(rootDir, "..", "dist")]) {
      const candidate = join(baseDir, decodeURIComponent(cleanRel));
      if (candidate.startsWith(baseDir) && existsSync(candidate)) {
        const bytes = readFileSync(candidate);
        const mimeType = candidate.endsWith(".png") ? "image/png" : candidate.endsWith(".webp") ? "image/webp" : "image/jpeg";
        return {
          bytes,
          mimeType,
          dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`,
          sourceRef: `static:${cleanRel}`,
        };
      }
    }
  }

  if (/^https?:\/\//.test(raw)) {
    const response = await fetchImpl(raw, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Source media fetch failed (${response.status}).`);
    const contentType = response.headers.get("content-type") || "image/png";
    if (allowPdf && contentType.includes("pdf")) {
      const rendered = renderPdfFirstPageToPng(Buffer.from(await response.arrayBuffer()), {
        dpi: 200,
        dataDir,
        pdftoppmBin,
        uid,
      });
      try { rmSync(rendered.dir, { recursive: true, force: true }); } catch { /* best-effort scratch cleanup */ }
      return { bytes: rendered.bytes, mimeType: "image/png", dataUrl: null, sourceRef: raw, sourceKind: "pdf" };
    }
    if (!contentType.startsWith("image/")) throw new Error(`Unsupported source media type: ${contentType}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const mimeType = contentType.split(";")[0].trim();
    return { bytes, mimeType, dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`, sourceRef: raw };
  }

  return null;
}

export function createSourceMediaResolver({
  db = null,
  dataDir = ".",
  rootDir = ".",
  comfyUrl = process.env.COMFYUI_URL || "http://127.0.0.1:8188",
  pdftoppmBin = resolvePdfToPpmBin(),
  uid = (p) => `${p}_${randomUUID()}`,
  fetchImpl = fetch,
} = {}) {
  const boundReadImageTaskOutput = (task) => readImageTaskOutput(task, { comfyUrl, fetchImpl });
  return {
    renderPdfFirstPageToPng: (bytes, opts = {}) =>
      renderPdfFirstPageToPng(bytes, { dataDir, pdftoppmBin, uid, ...opts }),
    persistTaskBeforeSource: (aiTaskId, bytes, mimeType = "image/png") =>
      persistTaskBeforeSource(aiTaskId, bytes, mimeType, { dataDir }),
    readImageTaskOutput: boundReadImageTaskOutput,
    materializeImageSource: (sourceUrl, outputBase) =>
      materializeImageSource(sourceUrl, outputBase, { fetchImpl }),
    resolveSourceMediaEntry: (sourceUrl, opts = {}) =>
      resolveSourceMediaEntry(sourceUrl, {
        db,
        dataDir,
        rootDir,
        comfyUrl,
        pdftoppmBin,
        uid,
        fetchImpl,
        readTaskOutput: boundReadImageTaskOutput,
        ...opts,
      }),
  };
}
