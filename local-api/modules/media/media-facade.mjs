import {
  CANVAS_POLICY,
  PANORAMA_WORKFLOW_VERSION,
  SDXL_CANVAS_POLICY,
  SDXL_PARITY_CANVAS_POLICY,
  compositeKnownPixelsOnEquirectangular,
  ensurePanorama2to1Png,
  extractNodeImageTraits,
  imageDimensions,
  inspectImage,
  isValidSdxlCanvas,
  normalizeReferenceImage,
  normalizeStyleReferenceImage,
  normalizedCanvas,
  prepareVgpuPanoramaSources,
  resolvePanoramaCanvas,
  resolveSdxlCanvasDimensions,
  resolveTargetCanvas,
} from "./canvas-normalizer.mjs";
import {
  PDF_SOURCE_MAX_BYTES,
  createSourceMediaResolver,
  materializeImageSource,
  persistTaskBeforeSource,
  readImageTaskOutput,
  renderPdfFirstPageToPng,
  resolvePdfToPpmBin,
  resolveSourceMediaEntry,
} from "./source-media-resolver.mjs";

export {
  CANVAS_POLICY,
  PANORAMA_WORKFLOW_VERSION,
  PDF_SOURCE_MAX_BYTES,
  SDXL_CANVAS_POLICY,
  SDXL_PARITY_CANVAS_POLICY,
  compositeKnownPixelsOnEquirectangular,
  createSourceMediaResolver,
  ensurePanorama2to1Png,
  extractNodeImageTraits,
  imageDimensions,
  inspectImage,
  isValidSdxlCanvas,
  materializeImageSource,
  normalizeReferenceImage,
  normalizeStyleReferenceImage,
  normalizedCanvas,
  persistTaskBeforeSource,
  prepareVgpuPanoramaSources,
  readImageTaskOutput,
  renderPdfFirstPageToPng,
  resolvePanoramaCanvas,
  resolvePdfToPpmBin,
  resolveSdxlCanvasDimensions,
  resolveSourceMediaEntry,
  resolveTargetCanvas,
};

/**
 * A3 Design Media Facade.
 * Resolves source media (URL / dataURL / PDF -> PNG), persists `/before` snapshots,
 * and normalizes 64px SDXL & 2:1 equirectangular canvases without upward dependencies.
 */
export function createMediaService({
  db = null,
  dataDir = ".",
  rootDir = ".",
  comfyUrl = process.env.COMFYUI_URL || "http://127.0.0.1:8188",
  pythonBin = "python3",
  pdftoppmBin = resolvePdfToPpmBin(),
  uid,
  fetchImpl = fetch,
} = {}) {
  const resolver = createSourceMediaResolver({
    db,
    dataDir,
    rootDir,
    comfyUrl,
    pdftoppmBin,
    uid,
    fetchImpl,
  });

  async function resolveSourceMediaList(sourceUrls = [], { allowPdf = false, maxCount = 4 } = {}) {
    const urls = Array.isArray(sourceUrls) ? sourceUrls.filter(Boolean).slice(0, maxCount) : [];
    if (!urls.length) {
      return { outcome: "media_none_supplied", items: [] };
    }
    const items = [];
    for (const url of urls) {
      const entry = await resolver.resolveSourceMediaEntry(url, { allowPdf });
      if (entry) items.push({ ...entry, sourceKind: entry.sourceKind || "image" });
    }
    if (!items.length) {
      return { outcome: "media_invalid", items: [] };
    }
    return { outcome: "media_prepared", items };
  }

  return {
    ...resolver,
    resolveSourceMediaList,
    prepareVgpuPanoramaSources: ({ payload, aiTaskId, targetWidth, targetHeight }) =>
      prepareVgpuPanoramaSources({
        payload,
        aiTaskId,
        targetWidth,
        targetHeight,
        dataDir,
        rootDir,
        pythonBin,
        resolveSourceMediaEntry: resolver.resolveSourceMediaEntry,
      }),
    resolvePanoramaCanvas,
    resolveSdxlCanvasDimensions,
    normalizeReferenceImage,
    normalizeStyleReferenceImage,
    normalizedCanvas,
    imageDimensions,
    extractNodeImageTraits,
    ensurePanorama2to1Png: (bytes, opts = {}) => ensurePanorama2to1Png(bytes, { pythonBin, ...opts }),
    compositeKnownPixelsOnEquirectangular: (draft, generated, opts = {}) =>
      compositeKnownPixelsOnEquirectangular(draft, generated, { pythonBin, ...opts }),
  };
}
