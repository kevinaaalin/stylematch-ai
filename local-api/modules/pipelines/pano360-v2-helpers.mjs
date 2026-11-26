import { spawn } from "node:child_process";
import { extractVideoRenderMeta } from "./img2img-pipeline.mjs";

export const PITCHED_VIEW_FOV = 92;
export const PITCHED_VIEW_SIZE = 1024;
export const PITCHED_VIEW_STEPS = 24;
export const PITCHED_VIEW_CFG = 6.5;
export const PITCHED_VIEW_DENOISE = 0.9;
export const PITCHED_RING_SEQUENCE = Object.freeze([
  { ring: "ceiling", yaw: 0, pitch: 42, stage: "pitched_ceiling_0" },
  { ring: "ceiling", yaw: 90, pitch: 42, stage: "pitched_ceiling_90" },
  { ring: "ceiling", yaw: 180, pitch: 42, stage: "pitched_ceiling_180" },
  { ring: "ceiling", yaw: 270, pitch: 42, stage: "pitched_ceiling_270" },
  { ring: "floor", yaw: 0, pitch: -42, stage: "pitched_floor_0" },
  { ring: "floor", yaw: 90, pitch: -42, stage: "pitched_floor_90" },
  { ring: "floor", yaw: 180, pitch: -42, stage: "pitched_floor_180" },
  { ring: "floor", yaw: 270, pitch: -42, stage: "pitched_floor_270" },
]);

const POLAR_TONE_KEYWORDS = new Set([
  "warm", "cool", "light", "dark", "soft", "matte", "honed", "brushed", "smooth", "textured",
  "beige", "cream", "ivory", "white", "off-white", "grey", "gray", "taupe", "sand", "honey", "golden", "natural",
]);
const ZENITH_MATERIAL_KEYWORDS = new Set([
  "plaster", "stucco", "limewash", "gypsum", "drywall", "concrete", "wood", "oak", "walnut", "timber", "acoustic", "coffered",
]);
const NADIR_MATERIAL_KEYWORDS = new Set([
  "terrazzo", "limestone", "travertine", "marble", "stone", "tile", "tiles", "hardwood", "parquet", "oak", "walnut", "wood", "plank", "planks", "concrete", "microcement", "slate", "linen", "wool", "jute", "carpet", "rug",
]);

function extractSafePolarMaterialHints(userPrompt, materialAllowlist) {
  const words = String(userPrompt || "").toLowerCase().match(/[a-z][a-z-]*/g) || [];
  const picked = [];
  const seen = new Set();
  for (const w of words) {
    if (seen.has(w)) continue;
    if (POLAR_TONE_KEYWORDS.has(w) || materialAllowlist.has(w)) {
      seen.add(w);
      picked.push(w);
      if (picked.length >= 6) break;
    }
  }
  return picked.join(" ");
}

export function buildPano360PolePrompts({ userPrompt, baseNegativePrompt }) {
  const baseNeg = String(baseNegativePrompt || "").trim();
  const zenithHints = extractSafePolarMaterialHints(userPrompt, ZENITH_MATERIAL_KEYWORDS);
  const nadirHints = extractSafePolarMaterialHints(userPrompt, NADIR_MATERIAL_KEYWORDS);
  const polarExclusions = "walls, room interior, upright perspective, side view, horizon, furniture, kitchen, island, countertop, stove, sink, cabinets, dining table, oval table, chairs, stools, sofa, bed, desk, windows, doors, skylight, trees, garden, plants, sky, outdoor view, radial seams, visible square frame, distortion";
  const zenithSuffix = zenithHints ? `, ${zenithHints} ceiling finish` : "";
  const nadirSuffix = nadirHints ? `, ${nadirHints} floor surface` : "";
  return {
    zenithPrompt: `pure orthogonal looking-straight-up zenith ceiling view, seamless flat architectural ceiling viewed from straight below, continuous uniform ceiling plane matching surrounding perimeter edge texture and color, subtle matte surface, no horizon, no walls, no room perspective${zenithSuffix}`,
    zenithNegative: `${baseNeg ? `${baseNeg}, ` : ""}${polarExclusions}, floor, chandelier, pendant lamp`,
    nadirPrompt: `pure orthogonal looking-straight-down nadir floor view, seamless architectural floor viewed from straight above, continuous uniform floor surface matching surrounding perimeter edge texture and tone, flat top-down nadir texture, no horizon, no walls, no room perspective${nadirSuffix}`,
    nadirNegative: `${baseNeg ? `${baseNeg}, ` : ""}${polarExclusions}, ceiling, chandelier, recessed lights`,
  };
}

export function buildPano360PitchedPrompts({ userPrompt, baseNegativePrompt, ring }) {
  const baseNeg = String(baseNegativePrompt || "").trim();
  if (ring === "ceiling") {
    const hints = extractSafePolarMaterialHints(userPrompt, ZENITH_MATERIAL_KEYWORDS);
    const suffix = hints ? `, ${hints} ceiling finish` : "";
    return {
      prompt: `human-eye upward architectural interior photography looking at upper walls and ceiling, seamlessly continuing the exact existing ceiling paint color, crown molding, beams, plaster texture, and lighting from the lower half of the photo into the upper ceiling area${suffix}`,
      negativePrompt: `${baseNeg ? `${baseNeg}, ` : ""}dark grey box, square frame, recessed box ceiling, extra walls, extra room, windows, trees, garden, skylight, furniture, island, cabinets, dining table, sofa, bed, desk, floor, harsh border, flat solid color fill, visible seam, distortion`,
    };
  }
  const hints = extractSafePolarMaterialHints(userPrompt, NADIR_MATERIAL_KEYWORDS);
  const suffix = hints ? `, ${hints} floor surface` : "";
  return {
    prompt: `human-eye downward architectural interior photography looking at lower walls and floor, seamlessly continuing the exact existing flooring material, hardwood parquet, tile, carpet, rug texture, natural reflections, and shadows from the upper half of the photo into the foreground floor${suffix}`,
    negativePrompt: `${baseNeg ? `${baseNeg}, ` : ""}flat featureless solid beige fill, flat pink paint fill, blank matte block, extra furniture, extra table, kitchen island, cabinets, sofa, bed, desk, windows, sky, ceiling, harsh border, visible seam, distortion`,
  };
}

export function runPano360Python({ scriptPath, args, rootDir, pythonBin = "python3" }) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin, [scriptPath, ...args], {
      cwd: rootDir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(Object.assign(new Error("pano360_polar_cubemap timed out"), { code: "PANO360_GEOMETRY_FAILED" }));
    }, 120000);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(`pano360_polar_cubemap failed: ${err?.message || "unknown error"}`), { code: "PANO360_GEOMETRY_FAILED" }));
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      if (status !== 0) {
        reject(Object.assign(new Error(`pano360_polar_cubemap failed: ${stderr || `exit ${status}`}`), { code: "PANO360_GEOMETRY_FAILED" }));
        return;
      }
      const lines = stdout.trim().split("\n").filter(Boolean);
      try {
        resolve(lines.length ? JSON.parse(lines[lines.length - 1]) : {});
      } catch (parseErr) {
        reject(Object.assign(new Error(`pano360_polar_cubemap invalid output: ${parseErr.message}`), { code: "PANO360_GEOMETRY_FAILED" }));
      }
    });
  });
}

export function buildStageWarmEntry(stageName, stageRendered, extra = {}) {
  if (!stageRendered) return { stage: stageName, render_id: null, job_id: null, ...extra };
  const warm = extractVideoRenderMeta(stageRendered.renderStat, stageRendered.createdRender).warm || {};
  return {
    stage: stageName,
    render_id: stageRendered.createdRender?.render_id || null,
    job_id: stageRendered.createdRender?.videomcp_job_id || null,
    ...warm,
    ...extra,
  };
}
