import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  FURNITURE_LIFT, MASK_COVERAGE_BOUNDS, canonicalizeMask, detectFloorLine, encodeGreyPng, maskCoverage, maskFromTopLine,
  maskTopForFloor, measureMaskedChangeRmse, readGreyRaw, resolveStagingRender, suggestFloorMask,
} from "./staging-mask.mjs";

const scratchRoot = join(process.env.XDG_CACHE_HOME || join(process.env.HOME, ".cache"), "scratch", "stylematch-staging-mask-test");
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

function pngInfo(path) {
  const r = spawnSync("identify", ["-format", "%w %h %[channels] %[bit-depth]", path], { encoding: "utf8" });
  const [w, h, channels, depth] = r.stdout.trim().split(/\s+/u);
  return { width: Number(w), height: Number(h), channels, depth: Number(depth) };
}

/** A synthetic room: light wall above, dark floor below a sharp boundary at `floorRow`. */
function syntheticRoom(dir, width, height, floorRow) {
  const path = join(dir, "room.png");
  spawnSync("convert", ["-size", `${width}x${height}`, "xc:#d8d2c8", "-fill", "#6b5a48", "-draw", `rectangle 0,${floorRow} ${width - 1},${height - 1}`, path]);
  return path;
}

test("detectFloorLine finds a sharp wall/floor boundary and falls back on a flat image", () => {
  const w = 160; const h = 110;
  const grey = Buffer.alloc(w * h, 200);
  grey.fill(80, 75 * w);
  const found = detectFloorLine(grey, w, h);
  assert.equal(found.method, "edge_profile");
  assert.ok(Math.abs(found.floor_y - 75 / (h - 1)) < 0.03, JSON.stringify(found));
  const flat = detectFloorLine(Buffer.alloc(w * h, 128), w, h);
  assert.equal(flat.method, "fallback_eye_level");
  assert.equal(flat.floor_y, 0.62);
  assert.throws(() => detectFloorLine(Buffer.alloc(10), w, h), { code: "VIDEO_MASK_UNREADABLE" });
});

test("mask top is lifted above the floor line and clamped to its legal band", () => {
  assert.equal(maskTopForFloor(0.7), Math.round((0.7 - FURNITURE_LIFT) * 1000) / 1000);
  assert.equal(maskTopForFloor(0.2), 0.3);
  assert.equal(maskTopForFloor(1.2), 0.8);
});

test("maskFromTopLine is binary 0/255 and its coverage matches the band", () => {
  const raw = maskFromTopLine(100, 100, 0.4);
  assert.ok(raw.every((v) => v === 0 || v === 255));
  assert.equal(maskCoverage(raw), 0.6);
  assert.equal(maskCoverage(maskFromTopLine(10, 10, 1)), 0);
});

test("suggestFloorMask: same canvas as the reference, 8-bit greyscale PNG, coverage inside 1-90 %", () => {
  const dir = mkdtempSync(join(scratchRoot, "suggest-"));
  try {
    const ref = syntheticRoom(dir, 1216, 832, 560);
    const s = suggestFloorMask({ referencePath: ref });
    assert.deepEqual(s.canvas, { width: 1216, height: 832 });
    assert.equal(s.method, "edge_profile");
    assert.ok(Math.abs(s.floor_y - 560 / 831) < 0.03, `floor_y ${s.floor_y}`);
    assert.ok(s.coverage >= MASK_COVERAGE_BOUNDS.min && s.coverage <= MASK_COVERAGE_BOUNDS.max, `coverage ${s.coverage}`);
    // Floor at 67 % of the height (like the 5871d1d3 sample): floor + low wall band lands in 30-40 %, not the 50 % "large" mask.
    assert.ok(s.coverage >= 0.3 && s.coverage <= 0.4, `low-band coverage ${s.coverage}`);
    const maskPath = join(dir, "mask.png");
    writeFileSync(maskPath, s.mask_png);
    const info = pngInfo(maskPath);
    assert.deepEqual([info.width, info.height, info.depth], [1216, 832, 8]);
    assert.match(info.channels, /^gray/u);
    const raw = readGreyRaw(maskPath);
    assert.ok(raw.every((v) => v === 0 || v === 255), "suggested mask is binary");
    assert.equal(Math.round(maskCoverage(raw) * 10000) / 10000, s.coverage);
    assert.match(s.mask_sha256, /^[a-f0-9]{64}$/u);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("canonicalizeMask: RGBA browser mask becomes greyscale; feathered values survive; size and coverage enforced", () => {
  const dir = mkdtempSync(join(scratchRoot, "canon-"));
  try {
    const rgba = join(dir, "edited.png");
    // Transparent top (keep), white bottom with a soft gradient seam (feathered).
    spawnSync("convert", ["-size", "640x384", "xc:none", "-fill", "white", "-draw", "rectangle 0,220 639,383", "-blur", "0x6", rgba]);
    const out = join(dir, "mask.png");
    const c = canonicalizeMask({ sourcePath: rgba, outputPath: out, expectedWidth: 640, expectedHeight: 384 });
    assert.ok(c.coverage > 0.3 && c.coverage < 0.5, `coverage ${c.coverage}`);
    const info = pngInfo(out);
    assert.match(info.channels, /^gray/u);
    assert.equal(info.depth, 8);
    const raw = readGreyRaw(out);
    assert.ok(raw.some((v) => v > 0 && v < 255), "feathered grey values are kept, not binarized");
    assert.throws(() => canonicalizeMask({ sourcePath: rgba, outputPath: out, expectedWidth: 641, expectedHeight: 384 }), { code: "VIDEO_MASK_CANVAS_MISMATCH" });
    const empty = join(dir, "empty.png");
    spawnSync("convert", ["-size", "640x384", "xc:black", empty]);
    assert.throws(() => canonicalizeMask({ sourcePath: empty, outputPath: out, expectedWidth: 640, expectedHeight: 384 }), { code: "VIDEO_MASK_COVERAGE_OUT_OF_RANGE" });
    const full = join(dir, "full.png");
    spawnSync("convert", ["-size", "640x384", "xc:white", full]);
    assert.throws(() => canonicalizeMask({ sourcePath: full, outputPath: out, expectedWidth: 640, expectedHeight: 384 }), { code: "VIDEO_MASK_COVERAGE_OUT_OF_RANGE" });
    writeFileSync(join(dir, "junk.png"), "not an image");
    assert.throws(() => canonicalizeMask({ sourcePath: join(dir, "junk.png"), outputPath: out, expectedWidth: 640, expectedHeight: 384 }), { code: "VIDEO_MASK_UNREADABLE" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("canonicalizeMask: an interlaced source is re-encoded non-interlaced, colour type 0, 8-bit (vgpumcp 3b115a8 contract)", () => {
  const dir = mkdtempSync(join(scratchRoot, "interlace-"));
  try {
    const src = join(dir, "interlaced.png");
    spawnSync("convert", ["-size", "640x384", "xc:black", "-fill", "white", "-draw", "rectangle 0,200 639,383", "-interlace", "PNG", src]);
    const srcBytes = readFileSync(src);
    assert.equal(srcBytes[srcBytes.indexOf("IHDR") + 16], 1, "fixture is Adam7-interlaced");
    const out = join(dir, "mask.png");
    canonicalizeMask({ sourcePath: src, outputPath: out, expectedWidth: 640, expectedHeight: 384 });
    const bytes = readFileSync(out);
    const ihdr = bytes.indexOf("IHDR");
    // IHDR data after the 4-byte type: width(4) height(4) bit_depth colour_type compression filter interlace.
    assert.deepEqual([bytes[ihdr + 12], bytes[ihdr + 13], bytes[ihdr + 16]], [8, 0, 0]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("encodeGreyPng round-trips raw samples", () => {
  const dir = mkdtempSync(join(scratchRoot, "enc-"));
  try {
    const raw = maskFromTopLine(64, 32, 0.5);
    const p = join(dir, "m.png");
    writeFileSync(p, encodeGreyPng(raw, 64, 32));
    assert.ok(readGreyRaw(p).equals(raw));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("measureMaskedChangeRmse counts only the mask area", () => {
  const dir = mkdtempSync(join(scratchRoot, "rmse-"));
  try {
    const a = join(dir, "a.png"); const b = join(dir, "b.png"); const m = join(dir, "m.png");
    spawnSync("convert", ["-size", "200x100", "xc:gray", a]);
    // Output differs only in the top half; the mask covers only the bottom half.
    spawnSync("convert", ["-size", "200x100", "xc:gray", "-fill", "white", "-draw", "rectangle 0,0 199,49", b]);
    writeFileSync(m, encodeGreyPng(maskFromTopLine(200, 100, 0.5), 200, 100));
    assert.equal(measureMaskedChangeRmse({ inputPath: a, outputPath: b, maskPath: m }), 0);
    const inverse = join(dir, "inv.png");
    spawnSync("convert", [m, "-negate", inverse]);
    assert.ok(measureMaskedChangeRmse({ inputPath: a, outputPath: b, maskPath: inverse }) > 0.4);
    assert.equal(measureMaskedChangeRmse({ inputPath: a, outputPath: join(dir, "none.png"), maskPath: m }), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("resolveStagingRender reads grow/feather/denoise from the descriptor and refuses a descriptor without them", () => {
  const descriptor = {
    render_params: { grow_mask_px: { type: "integer", min: 0, max: 64, default: 8 }, feather_px: { type: "integer", min: 0, max: 32, default: 40 } },
    clip_params: { denoise: { type: "number", min: 0.6, max: 1, default: 1 } },
  };
  const r = resolveStagingRender(descriptor);
  assert.deepEqual(r.render, { grow_mask_px: 8, feather_px: 32 }, "default clamped into the descriptor's bounds");
  assert.equal(r.denoise, 1);
  assert.deepEqual(r.denoise_bounds, { min: 0.6, max: 1 });
  assert.equal(r.exec_timeout_seconds, 600, "validated staging timeout");
  assert.equal(resolveStagingRender({ ...descriptor, exec_timeout_bounds: [300, 3600], exec_timeout_recommended_min_seconds: 900 }).exec_timeout_seconds, 900, "never below the recommended minimum");
  assert.equal(resolveStagingRender({ ...descriptor, exec_timeout_bounds: [300, 500] }).exec_timeout_seconds, 500, "clamped into the bounds");
  // The validated staging denoise is 1.0 even if a descriptor default drifts lower.
  assert.equal(resolveStagingRender({ ...descriptor, clip_params: { denoise: { type: "number", min: 0.6, max: 1, default: 0.8 } } }).denoise, 1);
  assert.throws(() => resolveStagingRender({ render_params: { steps: {} } }), { code: "VIDEO_STAGING_DESCRIPTOR_INVALID" });
});
