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

export function normalizeViewerConstraints(viewerConstraints) {
  if (!viewerConstraints || viewerConstraints.pitch_locked !== true) {
    return { pitchLocked: false, minPitchDeg: -85, maxPitchDeg: 85, badgeLabel: "" };
  }
  const rawMin = Number(viewerConstraints.min_pitch_deg);
  const rawMax = Number(viewerConstraints.max_pitch_deg);
  const minPitchDeg = Number.isFinite(rawMin) ? Math.max(-85, Math.min(0, rawMin)) : -34;
  const maxPitchDeg = Number.isFinite(rawMax) ? Math.min(85, Math.max(0, rawMax)) : 34;
  const sym = Math.round(Math.min(Math.abs(minPitchDeg), Math.abs(maxPitchDeg)));
  const badgeLabel =
    Math.abs(minPitchDeg + maxPitchDeg) <= 1
      ? `真實視角鎖定 ±${sym}°`
      : `真實視角鎖定 ${Math.round(minPitchDeg)}°~+${Math.round(maxPitchDeg)}°`;
  return { pitchLocked: true, minPitchDeg, maxPitchDeg, badgeLabel };
}

export function hasCompleteSixDirections(panoramaSources = {}) {
  return ["front", "right", "back", "left", "ceiling", "floor"].every((id) => Boolean(panoramaSources?.[id]));
}

export function resolveEffectivePano360Mode({ panoramaSources = {}, selectedMode = "pitch_locked_4dir" } = {}) {
  if (hasCompleteSixDirections(panoramaSources)) return "full_6dir_stitch";
  return selectedMode === "ai_polar_4dir" ? "ai_polar_4dir" : "pitch_locked_4dir";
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
  effectivePano360Mode = "ai_polar_4dir",
}) {
  const needsGpu = !isPanoramaMode || effectivePano360Mode === "ai_polar_4dir";
  return [
    (Boolean(busy) || Boolean(directionSetBusy)) && "AI 運算或載入進行中，請稍候",
    !hasProject && "請先選擇專案",
    !hasAuthAccess && "請先登入",
    needsGpu && !comfyuiOnline && "GPU 尚未就緒",
    isPanoramaMode && filledCount < 4 && `請為前／右／後／左各選 1 張照片（目前 ${filledCount}/4）`,
    isPanoramaMode && Boolean(hasDirectionSet) && !directionReviewed && "請先完成方向圖審閱",
  ].filter(Boolean);
}
