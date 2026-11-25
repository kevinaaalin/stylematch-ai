import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_COMFY_LOCK_PROFILE,
  DEFAULT_OBJECT_LOCK_THRESHOLDS,
  buildFloorplanComfyLockJobSpec,
  prepareFloorplanObjectLock,
  runFloorplanObjectLockHarness,
  verifyFloorplanObjectLock,
} from "./floorplan-object-lock-harness.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
void __dirname;
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-lock-test-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

test.after(() => {
  rmSync(scratchRoot, { recursive: true, force: true });
});

function runPyHelper(code, envArgs = {}) {
  const res = spawnSync("python3", ["-c", code], {
    encoding: "utf8",
    env: { ...process.env, ...envArgs },
  });
  assert.equal(res.status, 0, `Python helper failed: ${res.stderr}`);
  return res.stdout.trim();
}

function createSyntheticCadSheet(outPath) {
  runPyHelper(
    `
import os
from PIL import Image, ImageDraw

w, h = 1600, 1200
img = Image.new("RGB", (w, h), (255, 255, 255))
d = ImageDraw.Draw(img)

# Main CAD floorplan on left (x=100..900, y=100..1080)
d.rectangle([100, 100, 900, 1080], outline=(0, 0, 0), width=10)
# Interior partition walls
d.line([100, 560, 900, 560], fill=(0, 0, 0), width=8)
d.line([500, 100, 500, 560], fill=(0, 0, 0), width=8)
d.line([480, 560, 480, 1080], fill=(0, 0, 0), width=8)

# Furniture outlines (hollow rectangles/circles so they are structural)
# Top-left room: bed + bedside tables
d.rectangle([150, 150, 380, 340], outline=(0, 0, 0), width=4)
d.rectangle([150, 360, 210, 420], outline=(0, 0, 0), width=3)
# Top-right room: desk + chair
d.rectangle([560, 150, 840, 240], outline=(0, 0, 0), width=4)
d.rectangle([660, 270, 720, 330], outline=(0, 0, 0), width=3)
# Bottom-left room: dining table + 4 chairs
d.rectangle([190, 720, 390, 860], outline=(0, 0, 0), width=4)
for cx in (210, 320):
    d.rectangle([cx, 660, cx + 50, 705], outline=(0, 0, 0), width=3)
    d.rectangle([cx, 875, cx + 50, 920], outline=(0, 0, 0), width=3)
# Bottom-right room: sofa + coffee table + TV cabinet
d.rectangle([550, 650, 830, 740], outline=(0, 0, 0), width=4)
d.rectangle([620, 800, 760, 880], outline=(0, 0, 0), width=4)
d.rectangle([540, 980, 840, 1040], outline=(0, 0, 0), width=4)

# Synthetic isolated small text glyph blobs inside rooms (high fill compact blocks)
for gx, gy in [(240, 460), (262, 460), (670, 420), (692, 420), (260, 970), (282, 970), (670, 930)]:
    d.rectangle([gx, gy, gx + 14, gy + 14], fill=(0, 0, 0))
    d.rectangle([gx + 3, gy + 3, gx + 6, gy + 6], fill=(255, 255, 255))

# Right-side title block separated by wide whitespace gutter (x=1220..1540)
d.rectangle([1220, 60, 1540, 1140], outline=(0, 0, 0), width=5)
d.line([1220, 260, 1540, 260], fill=(0, 0, 0), width=3)
d.line([1220, 560, 1540, 560], fill=(0, 0, 0), width=3)
d.rectangle([1260, 120, 1480, 160], fill=(0, 0, 0))

img.save(os.environ["OUT_PATH"], format="PNG")
`,
    { OUT_PATH: outPath },
  );
}

function createSyntheticTestRenders({ cleanPlanPath, canvasSize, contentBox, outDir }) {
  const [w, h] = canvasSize;
  const passPath = join(outDir, "render-pass.png");
  const driftPath = join(outDir, "render-drift.png");
  const flatGrayPath = join(outDir, "render-flat-gray.png");
  const aspectDriftPath = join(outDir, "render-aspect-drift.png");

  runPyHelper(
    `
import os, json
import numpy as np
from PIL import Image, ImageDraw

w, h = int(os.environ["CW"]), int(os.environ["CH"])
cx0, cy0, cx1, cy1 = [int(v) for v in json.loads(os.environ["CBOX"])]
clean = np.asarray(Image.open(os.environ["CLEAN_PATH"]).convert("L"))
ink = clean < 180

# 1. PASS: photorealistic colored top-down render preserving exact 1:1 CAD contours
pass_img = Image.new("RGB", (w, h), (244, 241, 236))
d = ImageDraw.Draw(pass_img)
mx = (cx0 + cx1) // 2
my = (cy0 + cy1) // 2
# Room floor colors
d.rectangle([cx0 + 4, cy0 + 4, mx, my], fill=(214, 184, 142))      # warm oak bedroom
d.rectangle([mx, cy0 + 4, cx1 - 4, my], fill=(205, 198, 186))      # study stone tile
d.rectangle([cx0 + 4, my, mx, cy1 - 4], fill=(224, 195, 154))      # dining wood floor
d.rectangle([mx, my, cx1 - 4, cy1 - 4], fill=(222, 192, 148))      # living wood floor
# Paint furniture fills aligned to CAD positions + preserve dark walls/outlines from clean_plan
arr = np.asarray(pass_img).copy()
# Add colored rug/bed/sofa tone blocks within quadrants so edges pop in RGB too
arr[cy0 + 40:my - 40, cx0 + 40:mx - 40] = np.clip(arr[cy0 + 40:my - 40, cx0 + 40:mx - 40].astype(np.int16) - [18, 22, 28], 0, 255).astype(np.uint8)
arr[ink] = np.array([48, 46, 44], dtype=np.uint8)
Image.fromarray(arr, mode="RGB").save(os.environ["PASS_PATH"], format="PNG")

# 2. FAIL 1 (furniture drift / shifted boxes): keep walls but shift interior furniture 35px right & down
drift_img = Image.new("RGB", (w, h), (244, 241, 236))
dd = ImageDraw.Draw(drift_img)
dd.rectangle([cx0 + 4, cy0 + 4, cx1 - 4, cy1 - 4], fill=(212, 182, 140), outline=(45, 45, 45), width=6)
dd.line([cx0, my, cx1, my], fill=(45, 45, 45), width=6)
dd.line([mx, cy0, mx, cy1], fill=(45, 45, 45), width=6)
# Shifted furniture blocks (misaligned vs CAD!)
dd.rectangle([cx0 + 90, cy0 + 90, cx0 + 230, cy0 + 200], fill=(160, 120, 90), outline=(40, 35, 30), width=3)
dd.rectangle([mx + 80, my + 80, mx + 250, my + 160], fill=(150, 140, 130), outline=(40, 35, 30), width=3)
drift_img.save(os.environ["DRIFT_PATH"], format="PNG")

# 3. FAIL 2 (flat gray collapse)
Image.new("RGB", (w, h), (128, 128, 128)).save(os.environ["GRAY_PATH"], format="PNG")

# 4. FAIL 4 (aspect/rescaling drift: wrong landscape dimensions)
pass_img.resize((1152, 768), Image.Resampling.LANCZOS).save(os.environ["ASPECT_PATH"], format="PNG")
`,
    {
      CW: String(w),
      CH: String(h),
      CBOX: JSON.stringify(contentBox),
      CLEAN_PATH: cleanPlanPath,
      PASS_PATH: passPath,
      DRIFT_PATH: driftPath,
      GRAY_PATH: flatGrayPath,
      ASPECT_PATH: aspectDriftPath,
    },
  );

  return { passPath, driftPath, flatGrayPath, aspectDriftPath };
}

test("prepareFloorplanObjectLock isolates CAD ROI, snaps to SDXL reference_native grid, suppresses text, and preserves furniture", () => {
  const workDir = join(scratchRoot, "prep-test");
  mkdirSync(workDir, { recursive: true });
  const cadPath = join(workDir, "synthetic-cad.png");
  createSyntheticCadSheet(cadPath);

  const prepSuppressed = prepareFloorplanObjectLock({
    inputPath: cadPath,
    workDir: join(workDir, "suppressed"),
    cropMode: "auto_cad_roi",
    targetLongEdge: 1024,
    suppressText: true,
  });

  // Title block on right (x >= 1220) must be excluded
  assert.ok(prepSuppressed.crop_box[2] < 1050, `Expected right title block excluded, got crop_box=${JSON.stringify(prepSuppressed.crop_box)}`);
  assert.ok(prepSuppressed.crop_box[0] <= 100 && prepSuppressed.crop_box[1] <= 100);
  assert.ok(prepSuppressed.crop_box[3] >= 1080);

  // SDXL reference_native canvas policy: multiple of 64, 786432 <= w*h <= 1310720
  const [cw, ch] = prepSuppressed.canvas_size;
  assert.equal(cw % 64, 0);
  assert.equal(ch % 64, 0);
  assert.ok(cw * ch >= 786432 && cw * ch <= 1310720, `Canvas ${cw}x${ch} (${cw * ch}px) outside [786432, 1310720]`);

  // Zero aspect distortion inside content_box
  const [roiW, roiH] = prepSuppressed.roi_size;
  const [cx0, cy0, cx1, cy1] = prepSuppressed.content_box;
  const roiAspect = roiW / roiH;
  const contentAspect = (cx1 - cx0) / (cy1 - cy0);
  assert.ok(Math.abs(roiAspect - contentAspect) < 0.01, `Aspect mismatch roi=${roiAspect} content=${contentAspect}`);

  // Text glyphs suppressed
  assert.ok(prepSuppressed.stats.suppressed_text_components > 0, "Expected synthetic text glyphs to be suppressed");
  assert.ok(prepSuppressed.stats.retained_components > 0, "Expected walls and furniture to be retained");

  for (const key of ["clean_plan", "control_canny", "structure_mask", "manifest"]) {
    assert.ok(existsSync(prepSuppressed.artifacts[key]), `Missing artifact ${key}`);
  }

  // Compare with suppressText: false
  const prepUnsuppressed = prepareFloorplanObjectLock({
    inputPath: cadPath,
    workDir: join(workDir, "unsuppressed"),
    cropMode: "auto_cad_roi",
    targetLongEdge: 1024,
    suppressText: false,
  });
  assert.equal(prepUnsuppressed.stats.suppressed_text_components, 0);
  assert.ok(prepUnsuppressed.stats.retained_components > prepSuppressed.stats.retained_components);
});

test("buildFloorplanComfyLockJobSpec enforces hard lock guardrails and dual backend wire contracts", () => {
  const manifest = {
    canvas_size: [896, 1024],
    artifacts: {
      clean_plan: join(scratchRoot, "spec-check", "clean_plan.png"),
      control_canny: join(scratchRoot, "spec-check", "control_canny.png"),
      structure_mask: join(scratchRoot, "spec-check", "structure_mask.png"),
    },
  };

  // Default backend: interior-restyle-colab (vgpumcp HEAD 5025ce9 live contract)
  const restyleSpec = buildFloorplanComfyLockJobSpec({
    manifest,
    stylePrompt: "warm Japandi oak flooring and linen sofa",
    seed: 42,
  });
  assert.equal(restyleSpec.backend_id, "interior-restyle-colab");
  assert.equal(restyleSpec.width, 896);
  assert.equal(restyleSpec.height, 1024);
  assert.deepEqual(restyleSpec.reference_images, [manifest.artifacts.clean_plan]);
  assert.deepEqual(restyleSpec.vgpumcp_render, {
    depth_strength: 0,
    depth_end: 0,
    canny_strength: DEFAULT_COMFY_LOCK_PROFILE.canny_strength,
    canny_end: DEFAULT_COMFY_LOCK_PROFILE.canny_end,
    steps: DEFAULT_COMFY_LOCK_PROFILE.steps,
    cfg: DEFAULT_COMFY_LOCK_PROFILE.cfg,
  });
  assert.equal(restyleSpec.vgpumcp_clip.denoise, 1.0);
  assert.equal(restyleSpec.vgpumcp_clip.seed, 42);
  assert.match(restyleSpec.prompt, /90-degree vertical top-down orthographic/);
  assert.match(restyleSpec.prompt, /warm Japandi oak flooring/);
  assert.match(restyleSpec.negative_prompt, /perspective/);

  // Dedicated backend: sdxl-floorplan-lock-colab
  const dedicatedSpec = buildFloorplanComfyLockJobSpec({
    manifest,
    stylePrompt: "modern minimal",
    backendId: "sdxl-floorplan-lock-colab",
    seed: 7,
  });
  assert.equal(dedicatedSpec.backend_id, "sdxl-floorplan-lock-colab");
  assert.deepEqual(dedicatedSpec.reference_images, [manifest.artifacts.control_canny]);
  assert.equal(dedicatedSpec.init_image_path, manifest.artifacts.clean_plan);
  assert.deepEqual(dedicatedSpec.vgpumcp_render, {
    init_mode: "empty_latent",
    control_preprocess: "none",
    control_strength: 0.95,
    control_start: 0.0,
    control_end: 0.95,
    steps: 30,
    cfg: 5.5,
  });

  // Guardrail 1: reject depth_strength > 0 unless explicitly opted in
  assert.throws(
    () => buildFloorplanComfyLockJobSpec({ manifest, lockProfile: { depth_strength: 0.4 } }),
    (err) => err.code === "FLOORPLAN_LOCK_DEPTH_FORBIDDEN",
  );
  const optedIn = buildFloorplanComfyLockJobSpec({
    manifest,
    lockProfile: { depth_strength: 0.2, allow_depth_control: true },
  });
  assert.equal(optedIn.vgpumcp_render.depth_strength, 0.2);

  // Guardrail 2: reject weak canny_strength < 0.70
  assert.throws(
    () => buildFloorplanComfyLockJobSpec({ manifest, lockProfile: { canny_strength: 0.5 } }),
    (err) => err.code === "FLOORPLAN_LOCK_CANNY_TOO_WEAK",
  );

  // Guardrail 3: reject invalid SDXL canvas dimensions
  assert.throws(
    () => buildFloorplanComfyLockJobSpec({ manifest: { ...manifest, canvas_size: [512, 512] } }),
    (err) => err.code === "FLOORPLAN_LOCK_CANVAS_INVALID",
  );

  // Guardrail 4: reject unsupported backend
  assert.throws(
    () => buildFloorplanComfyLockJobSpec({ manifest, backendId: "unknown-backend" }),
    (err) => err.code === "FLOORPLAN_LOCK_BACKEND_UNSUPPORTED",
  );
});

test("verifyFloorplanObjectLock passes 1:1 colored render and rejects drift, flat gray, uncolored lineart, and aspect mismatch", () => {
  const workDir = join(scratchRoot, "verify-test");
  mkdirSync(workDir, { recursive: true });
  const cadPath = join(workDir, "cad.png");
  createSyntheticCadSheet(cadPath);

  const manifest = prepareFloorplanObjectLock({
    inputPath: cadPath,
    workDir: join(workDir, "prep"),
  });

  const renders = createSyntheticTestRenders({
    cleanPlanPath: manifest.artifacts.clean_plan,
    canvasSize: manifest.canvas_size,
    contentBox: manifest.content_box,
    outDir: workDir,
  });

  // PASS case: exact 1:1 colored render
  const passReport = verifyFloorplanObjectLock({
    manifestPath: manifest.artifacts.manifest,
    renderedPath: renders.passPath,
    outDir: join(workDir, "v-pass"),
  });
  assert.equal(passReport.passed, true, `Expected pass, got reasons=${JSON.stringify(passReport.failure_reasons)}`);
  assert.equal(passReport.canvas_lock_passed, true);
  assert.equal(passReport.aspect_drift, 0);
  assert.ok(passReport.edge_recall_tol2 >= DEFAULT_OBJECT_LOCK_THRESHOLDS.min_edge_recall_tol2);
  assert.ok(passReport.edge_recall_tol3 >= DEFAULT_OBJECT_LOCK_THRESHOLDS.min_edge_recall_tol3);
  assert.equal(passReport.is_flat_gray, false);
  assert.equal(passReport.is_uncolored_lineart, false);
  assert.ok(existsSync(passReport.artifacts.overlay_diff));
  assert.ok(existsSync(passReport.artifacts.registered_roi));

  // FAIL case 1: furniture drift / shifted boxes
  const driftReport = verifyFloorplanObjectLock({
    manifestPath: manifest.artifacts.manifest,
    renderedPath: renders.driftPath,
    outDir: join(workDir, "v-drift"),
  });
  assert.equal(driftReport.passed, false);
  assert.ok(driftReport.failure_reasons.includes("edge_recall_tol3_below_threshold"));
  assert.ok(driftReport.quadrant_recalls.drifted_cells.length > 0);

  // FAIL case 2: flat gray collapse
  const grayReport = verifyFloorplanObjectLock({
    manifestPath: manifest.artifacts.manifest,
    renderedPath: renders.flatGrayPath,
    outDir: join(workDir, "v-gray"),
  });
  assert.equal(grayReport.passed, false);
  assert.equal(grayReport.is_flat_gray, true);
  assert.ok(grayReport.failure_reasons.includes("flat_gray_collapse"));

  // FAIL case 3: uncolored B&W passthrough
  const lineartReport = verifyFloorplanObjectLock({
    manifestPath: manifest.artifacts.manifest,
    renderedPath: manifest.artifacts.clean_plan,
    outDir: join(workDir, "v-lineart"),
  });
  assert.equal(lineartReport.passed, false);
  assert.equal(lineartReport.is_uncolored_lineart, true);
  assert.ok(lineartReport.failure_reasons.includes("uncolored_lineart_passthrough"));

  // FAIL case 4: aspect/rescaling drift
  const aspectReport = verifyFloorplanObjectLock({
    manifestPath: manifest.artifacts.manifest,
    renderedPath: renders.aspectDriftPath,
    outDir: join(workDir, "v-aspect"),
  });
  assert.equal(aspectReport.passed, false);
  assert.equal(aspectReport.exact_canvas_match, false);
  assert.equal(aspectReport.canvas_lock_passed, false);
  assert.ok(aspectReport.aspect_drift > 0.2);
  assert.ok(aspectReport.failure_reasons.includes("canvas_size_mismatch"));
  assert.ok(aspectReport.failure_reasons.includes("aspect_drift_exceeded"));
});

test("runFloorplanObjectLockHarness escalates canny_strength on edge-recall failure and passes on retry", async () => {
  const workDir = join(scratchRoot, "harness-retry");
  mkdirSync(workDir, { recursive: true });
  const cadPath = join(workDir, "cad.png");
  createSyntheticCadSheet(cadPath);

  let renders = null;
  const seenSpecs = [];
  const result = await runFloorplanObjectLockHarness({
    inputPath: cadPath,
    workDir,
    stylePrompt: "Taiwan warm oak modern floorplan",
    lockProfile: { canny_strength: 0.85, canny_end: 0.90, steps: 28 },
    seed: 100,
    maxAttempts: 2,
    runner: async (jobSpec, { attempt, manifest }) => {
      seenSpecs.push(jobSpec);
      if (!renders) {
        renders = createSyntheticTestRenders({
          cleanPlanPath: manifest.artifacts.clean_plan,
          canvasSize: manifest.canvas_size,
          contentBox: manifest.content_box,
          outDir: workDir,
        });
      }
      return attempt === 1 ? renders.driftPath : renders.passPath;
    },
  });

  assert.equal(result.passed, true);
  assert.equal(result.final_attempt, 2);
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0].verification.passed, false);
  assert.equal(result.attempts[1].verification.passed, true);
  assert.equal(seenSpecs[0].lock_profile.canny_strength, 0.85);
  assert.equal(seenSpecs[1].lock_profile.canny_strength, 0.90);
  assert.equal(seenSpecs[1].lock_profile.canny_end, 0.95);
  assert.equal(seenSpecs[1].lock_profile.steps, 32);
  assert.equal(seenSpecs[0].seed, 100);
  assert.equal(seenSpecs[1].seed, 101);
});
