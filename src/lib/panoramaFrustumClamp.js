import { normalizeViewerConstraints } from "./panoramaFormHelpers.js";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const DEFAULT_ASPECT = 16 / 9;
// Tiny guard prevents floating-point rounding at clamped pitch extrema from nudging |lat| past min/max bounds.
const FLOAT_BOUND_GUARD_DEG = 1e-4;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeAspect(aspect) {
  return Number.isFinite(aspect) && aspect > 0.05 ? aspect : DEFAULT_ASPECT;
}

/**
 * Compute world latitude (degrees) sampled at normalized device coordinates `(ndcX, ndcY) in [-1, 1]^2`
 * for a rectilinear perspective panorama camera matching WebGL & Pannellum projection math.
 */
export function computePixelLatDeg({ pitchDeg = 0, vfovDeg = 60, aspect = DEFAULT_ASPECT, ndcX = 0, ndcY = 0 }) {
  const safeAspect = normalizeAspect(aspect);
  const clampedVfov = clamp(Number(vfovDeg) || 60, 0.1, 179);
  const tanHalfVfov = Math.tan(clampedVfov * DEG_TO_RAD * 0.5);
  const pitchRad = clamp(Number(pitchDeg) || 0, -90, 90) * DEG_TO_RAD;
  const x = ndcX * safeAspect * tanHalfVfov;
  const y = ndcY * tanHalfVfov;
  const z = 1;
  const invLen = 1 / Math.hypot(x, y, z);
  const wy = (y * Math.cos(pitchRad) + z * Math.sin(pitchRad)) * invLen;
  return Math.asin(clamp(wy, -1, 1)) * RAD_TO_DEG;
}

/** Convert horizontal FOV (degrees) to vertical FOV (degrees) for a viewport aspect ratio. */
export function hfovToVfov(hfovDeg, aspect = DEFAULT_ASPECT) {
  const safeAspect = normalizeAspect(aspect);
  const clampedHfov = clamp(Number(hfovDeg) || 60, 0.1, 179);
  const tanHalfHfov = Math.tan(clampedHfov * DEG_TO_RAD * 0.5);
  return 2 * Math.atan(tanHalfHfov / safeAspect) * RAD_TO_DEG;
}

/** Convert vertical FOV (degrees) to horizontal FOV (degrees) for a viewport aspect ratio. */
export function vfovToHfov(vfovDeg, aspect = DEFAULT_ASPECT) {
  const safeAspect = normalizeAspect(aspect);
  const clampedVfov = clamp(Number(vfovDeg) || 60, 0.1, 179);
  const tanHalfVfov = Math.tan(clampedVfov * DEG_TO_RAD * 0.5);
  return 2 * Math.atan(safeAspect * tanHalfVfov) * RAD_TO_DEG;
}

function solveSafePitchLimitsForVfov(vfovDeg, minLatDeg, maxLatDeg) {
  const halfVfov = vfovDeg * 0.5;
  const safeMin = minLatDeg + halfVfov + FLOAT_BOUND_GUARD_DEG;
  const safeMax = maxLatDeg - halfVfov - FLOAT_BOUND_GUARD_DEG;
  if (safeMin > safeMax) {
    const mid = (minLatDeg + maxLatDeg) * 0.5;
    return { safeMinPitchDeg: mid, safeMaxPitchDeg: mid };
  }
  return { safeMinPitchDeg: safeMin, safeMaxPitchDeg: safeMax };
}

/**
 * Compute exact frustum-safe FOV and pitch bounds from viewport geometry and `viewerConstraints`.
 * Supports `fovMode: "vertical"` (AdminPanorama360Viewer) and `fovMode: "horizontal"` (Pannellum PanoramaViewer).
 */
export function computeFrustumCameraBounds({
  aspect = DEFAULT_ASPECT,
  minFov = 35,
  maxFov = 110,
  defaultFov = 75,
  viewerConstraints = null,
  fovMode = "vertical",
} = {}) {
  const safeAspect = normalizeAspect(aspect);
  const { pitchLocked, minPitchDeg, maxPitchDeg, badgeLabel } = normalizeViewerConstraints(viewerConstraints);

  if (!pitchLocked) {
    const clampedDefault = clamp(defaultFov, minFov, maxFov);
    return {
      pitchLocked: false,
      minLatDeg: minPitchDeg,
      maxLatDeg: maxPitchDeg,
      minFov,
      maxFov,
      defaultFov: clampedDefault,
      safeMinPitchDeg: minPitchDeg,
      safeMaxPitchDeg: maxPitchDeg,
      badgeLabel,
    };
  }

  const latSpan = Math.max(2, maxPitchDeg - minPitchDeg);
  const maxSafeVfov = Math.max(1, latSpan - 2 * FLOAT_BOUND_GUARD_DEG);
  const maxSafeRawFov = fovMode === "horizontal" ? vfovToHfov(maxSafeVfov, safeAspect) : maxSafeVfov;
  const effectiveMaxFov = Math.min(maxFov, maxSafeRawFov);
  const effectiveMinFov = Math.min(minFov, effectiveMaxFov);
  const safeDefaultTarget = Math.min(defaultFov, effectiveMaxFov * 0.85);
  const effectiveDefaultFov = clamp(safeDefaultTarget, effectiveMinFov, effectiveMaxFov);

  const defaultVfov = fovMode === "horizontal" ? hfovToVfov(effectiveDefaultFov, safeAspect) : effectiveDefaultFov;
  const { safeMinPitchDeg, safeMaxPitchDeg } = solveSafePitchLimitsForVfov(defaultVfov, minPitchDeg, maxPitchDeg);

  return {
    pitchLocked: true,
    minLatDeg: minPitchDeg,
    maxLatDeg: maxPitchDeg,
    minFov: effectiveMinFov,
    maxFov: effectiveMaxFov,
    defaultFov: effectiveDefaultFov,
    safeMinPitchDeg,
    safeMaxPitchDeg,
    badgeLabel,
  };
}

/**
 * Dynamically clamp `{ pitchDeg, fovDeg }` for a given viewport aspect and `viewerConstraints`
 * so 100% of rendered pixels remain strictly inside `[minPitchDeg, maxPitchDeg]` when pitch-locked.
 */
export function clampFrustumCameraState({
  pitchDeg = 0,
  fovDeg = 75,
  aspect = DEFAULT_ASPECT,
  minFov = 35,
  maxFov = 110,
  defaultFov = 75,
  viewerConstraints = null,
  fovMode = "vertical",
} = {}) {
  const safeAspect = normalizeAspect(aspect);
  const bounds = computeFrustumCameraBounds({
    aspect: safeAspect,
    minFov,
    maxFov,
    defaultFov,
    viewerConstraints,
    fovMode,
  });

  const clampedFov = clamp(Number.isFinite(fovDeg) ? fovDeg : bounds.defaultFov, bounds.minFov, bounds.maxFov);
  if (!bounds.pitchLocked) {
    return {
      ...bounds,
      fovDeg: clampedFov,
      pitchDeg: clamp(Number.isFinite(pitchDeg) ? pitchDeg : 0, bounds.minLatDeg, bounds.maxLatDeg),
    };
  }

  const activeVfov = fovMode === "horizontal" ? hfovToVfov(clampedFov, safeAspect) : clampedFov;
  const { safeMinPitchDeg, safeMaxPitchDeg } = solveSafePitchLimitsForVfov(activeVfov, bounds.minLatDeg, bounds.maxLatDeg);
  return {
    ...bounds,
    fovDeg: clampedFov,
    safeMinPitchDeg,
    safeMaxPitchDeg,
    pitchDeg: clamp(Number.isFinite(pitchDeg) ? pitchDeg : 0, safeMinPitchDeg, safeMaxPitchDeg),
  };
}
