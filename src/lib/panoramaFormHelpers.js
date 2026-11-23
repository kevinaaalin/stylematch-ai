// Pure helpers for 360° panorama slot auto-fill and button disable-reason derivation.

export function toAbsoluteMediaUrl(url, origin = "") {
  if (!url) return "";
  if (!origin) return url;
  try {
    return new URL(url, origin).href;
  } catch {
    return url;
  }
}

export function getUniqueSpacePhotoUrls(spacePhotoInputs, origin = "") {
  return [
    ...new Set(
      (Array.isArray(spacePhotoInputs) ? spacePhotoInputs : [])
        .map((photo) => toAbsoluteMediaUrl(photo?.url, origin))
        .filter(Boolean),
    ),
  ];
}

export function fillEmptyPanoramaDirections({ currentSources, directions, candidateUrls }) {
  const nextSources = { ...(currentSources || {}) };
  const used = new Set(Object.values(nextSources).filter(Boolean));
  const pool = (Array.isArray(candidateUrls) ? candidateUrls : []).filter((url) => Boolean(url) && !used.has(url));
  let cursor = 0;
  let filledCount = 0;

  for (const direction of directions || []) {
    if (!nextSources[direction.id] && cursor < pool.length) {
      nextSources[direction.id] = pool[cursor];
      used.add(pool[cursor]);
      cursor += 1;
      filledCount += 1;
    }
  }

  return { nextSources, filledCount };
}

export function getDirectionCompletionDisableReasons({
  busy,
  directionSetBusy,
  hasProject,
  hasAuthAccess,
  comfyuiOnline,
  hasAnySource,
  conceptProviderVerified,
  captureConfirmed,
}) {
  return [
    (Boolean(busy) || Boolean(directionSetBusy)) && "AI 運算或載入進行中，請稍候",
    !hasProject && "請先選擇專案",
    !hasAuthAccess && "請先登入",
    !comfyuiOnline && "GPU 尚未就緒",
    !hasAnySource && !conceptProviderVerified && "請至少為前／右／後／左提供 1 張已知方向照片（零照片純概念模式尚未開放）",
    !captureConfirmed && "請勾選上方確認框",
  ].filter(Boolean);
}

export function getPanoramaGenerateDisableReasons({
  busy,
  directionSetBusy,
  hasProject,
  hasAuthAccess,
  comfyuiOnline,
  isPanoramaMode,
  filledCount,
  hasDirectionSet,
  directionReviewed,
}) {
  return [
    (Boolean(busy) || Boolean(directionSetBusy)) && "AI 運算或載入進行中，請稍候",
    !hasProject && "請先選擇專案",
    !hasAuthAccess && "請先登入",
    !comfyuiOnline && "GPU 尚未就緒",
    isPanoramaMode && filledCount < 4 && `請為前／右／後／左各選 1 張照片（目前 ${filledCount}/4）`,
    isPanoramaMode && Boolean(hasDirectionSet) && !directionReviewed && "請先完成方向圖審閱",
  ].filter(Boolean);
}
