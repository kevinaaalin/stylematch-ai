import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  SDXL_CANVAS_POLICY,
  SDXL_IMG2IMG_BACKEND,
  SDXL_INPAINT_BACKEND,
  SDXL_IPADAPTER_BACKEND,
  createRestyleRenderService as createVideoMcpAdapter,
} from "./modules/pipelines/restyle-render-service.mjs";
import {
  SDXL_INPAINT_MASK_COVERAGE_BOUNDS,
  canonicalizeInpaintMask,
  readGreyRaw,
} from "./staging-mask.mjs";

async function openDb() {
  try {
    const { DatabaseSync } = await import("node:sqlite");
    return new DatabaseSync(":memory:");
  } catch {
    const { Database } = await import("bun:sqlite");
    return new Database(":memory:");
  }
}

const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", "stylematch-sdxl-colab-test");
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

const member = {
  user_id: "user-sdxl",
  tenant_id: "tenant-sdxl",
  member_tier: "certified_member",
  trace_id: "trace-sdxl",
};

function makePng({ width, height, fill = "gray", drawRect = null, transparentOverlay = false }) {
  const args = ["-size", `${width}x${height}`, transparentOverlay ? "xc:none" : `xc:${fill}`];
  if (drawRect) {
    args.push("-fill", drawRect.color || "white", "-draw", `rectangle ${drawRect.coords}`);
  }
  args.push("PNG:-");
  const r = spawnSync("convert", args, { maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, String(r.stderr || ""));
  return r.stdout;
}

function pngMeta(bytes) {
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bitDepth: bytes[24],
    colorType: bytes[25],
    interlace: bytes[28],
  };
}

test("canonicalizeInpaintMask converts translucent red brush canvas (rgba 0.58) to 8-bit greyscale matching target size", () => {
  const dir = mkdtempSync(join(scratchRoot, "mask-"));
  try {
    // Reproduces FloorPlanVisualizer's 960x720 transparent canvas with rgba(220,38,38,0.58) brush rectangle (~25% area).
    const overlayPng = makePng({
      width: 960,
      height: 720,
      transparentOverlay: true,
      drawRect: { color: "rgba(220,38,38,0.58)", coords: "240,180 719,539" },
    });
    const src = join(dir, "overlay.png");
    const out = join(dir, "canonical.png");
    writeFileSync(src, overlayPng);

    const res = canonicalizeInpaintMask({
      sourcePath: src,
      outputPath: out,
      expectedWidth: 1024,
      expectedHeight: 768,
      allowResize: true,
      coverageBounds: SDXL_INPAINT_MASK_COVERAGE_BOUNDS,
    });
    assert.equal(res.width, 1024);
    assert.equal(res.height, 768);
    assert.ok(res.coverage > 0.2 && res.coverage < 0.3, `expected ~0.25 coverage, got ${res.coverage}`);
    const outBytes = readFileSync(out);
    const meta = pngMeta(outBytes);
    assert.equal(meta.width, 1024);
    assert.equal(meta.height, 768);
    assert.equal(meta.bitDepth, 8);
    assert.equal(meta.colorType, 0);
    assert.equal(meta.interlace, 0);
    const raw = readGreyRaw(out);
    assert.equal(raw[0], 0, "outer pixel must stay 0 (preserve)");
    assert.equal(raw[384 * 1024 + 512], 255, "painted center pixel must be 255 (repaint)");

    // Negative: all-transparent canvas rejects with VIDEO_MASK_COVERAGE_OUT_OF_RANGE
    const emptySrc = join(dir, "empty.png");
    writeFileSync(emptySrc, makePng({ width: 960, height: 720, transparentOverlay: true }));
    assert.throws(
      () => canonicalizeInpaintMask({ sourcePath: emptySrc, outputPath: out, expectedWidth: 1024, expectedHeight: 768 }),
      { code: "VIDEO_MASK_COVERAGE_OUT_OF_RANGE" },
    );

    // Negative: allowResize=false rejects dimension mismatch
    assert.throws(
      () => canonicalizeInpaintMask({ sourcePath: src, outputPath: out, expectedWidth: 2048, expectedHeight: 1024, allowResize: false }),
      { code: "VIDEO_MASK_CANVAS_MISMATCH" },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sdxl-inpaint-colab handles 2048x1024 2:1 ERP + verbatim prompt + WebDAV upload + failover", async () => {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "inpaint-"));
  const erpRef = makePng({ width: 2048, height: 1024, fill: "#667788" });
  const erpMask = makePng({ width: 2048, height: 1024, fill: "black", drawRect: { color: "white", coords: "0,0 1535,1023" } }); // 75% white
  const erpOut = makePng({ width: 2048, height: 1024, fill: "#224466", drawRect: { color: "#eeddcc", coords: "0,0 1535,1023" } });
  const outSha = createHash("sha256").update(erpOut).digest("hex");

  const uploads = [];
  const toolCalls = [];
  const webdavClient = {
    davSocketPath: "/fake/dav.sock",
    prefix: "/dav/ws-1/",
    getDavPrefix() { return this.prefix; },
    setDavPrefix(p) { this.prefix = p; },
    async putInput(relPath, bytes) { uploads.push({ relPath, bytes: bytes.length }); return relPath; },
    async getOutput() { return erpOut; },
  };

  let createAttempts = 0;
  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    runEnabled: true,
    davSocketPath: "/fake/dav.sock",
    webdavClient,
    accounts: ["acct-a", "acct-b"],
    callTool: async (name, body, opts) => {
      toolCalls.push({ name, body, account: opts.account });
      if (name === "vgpumcp_cache_provision") return { status: "ok", data: { dav_path: "/dav/ws-1/" } };
      if (name === "video_job_create") {
        createAttempts += 1;
        if (createAttempts === 1) {
          return { status: "not-run", code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE", message: "cooldown" };
        }
        return { status: "ok", data: { job_id: "job-erp-1" } };
      }
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-1", disclosure: { images_leaving_host: 2 } } };
      if (name === "video_consent_grant") return { status: "ok", data: { token: "tok-1" } };
      if (name === "video_job_run") return { status: "ok", data: { final: false } };
      if (name === "video_job_status") {
        return {
          status: "ok",
          data: {
            final: true,
            result: {
              status: "ok",
              code: "VMCP_OK",
              data: { clips: [{ index: 1, status: "ok", path: "outputs/job-erp-1/clip_1.png", sha256: outSha }] },
            },
          },
        };
      }
      throw new Error(`Unexpected tool ${name}`);
    },
  });

  const created = await adapter.create({
    mode: "sdxl_inpaint",
    raw_prompt: true,
    target_width: 2048,
    target_height: 1024,
    allow_mask_resize: false,
    reference_image: `data:image/png;base64,${erpRef.toString("base64")}`,
    mask_image: `data:image/png;base64,${erpMask.toString("base64")}`,
    free_text: "modern living room with large sunlit windows and 採光 360 panorama",
    negative_prompt: "blurry, seam",
    denoise: 0.72,
    grow_mask_by: 12,
  }, member, { authenticated: true, bypassTrialBudget: true, allowServerRenderOverrides: true });

  assert.equal(created.backend, SDXL_INPAINT_BACKEND);
  assert.equal(created.normalization.canvas.width, 2048);
  assert.equal(created.normalization.canvas.height, 1024);
  assert.equal(created.removed_terms.length, 0, "sdxl-inpaint must NOT strip window/daylight keywords");
  assert.ok(created.mask.coverage > 0.74 && created.mask.coverage < 0.76);

  const createCall = toolCalls.filter((c) => c.name === "video_job_create").at(-1);
  assert.equal(createCall.body.backend, "sdxl-inpaint-colab");
  assert.equal(createCall.body.reference_images.length, 1);
  assert.ok(createCall.body.mask_image.endsWith("_mask.png"));
  assert.match(createCall.body.clips[0].prompt, /sunlit windows.*採光/);
  assert.equal(createCall.body.clips[0].denoise, 0.72);
  assert.equal(createCall.body.render.grow_mask_by, 12);
  assert.equal(uploads.filter((u) => u.relPath.endsWith(".png")).length, 4, "acct-a uploaded 2 files, failover acct-b uploaded 2 files");

  await adapter.authorizeAndRun(created.render_id, member, { authenticated: true, bypassTrialBudget: true }, { bypassDailyQuota: true, bypassTrialBudget: true });
  const stat = await adapter.status(created.render_id, member, { authenticated: true });
  assert.equal(stat.status, "completed");
  assert.equal(stat.output_sha256, outSha);
  const outImg = adapter.readImage(created.render_id, member, "after", { authenticated: true });
  assert.equal(outImg.bytes.length, erpOut.length);
  rmSync(dataDir, { recursive: true, force: true });
});

test("sdxl-img2img-colab preserves daylight keywords, skips mask_image, and honors custom denoise 0.55", async () => {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "img2img-"));
  const srcPng = makePng({ width: 1280, height: 768, fill: "#888888" });
  const calls = [];
  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    runEnabled: false,
    callTool: async (name, body) => { calls.push({ name, body }); return { status: "ok", data: { job_id: "job-img2img-1" } }; },
  });

  const created = await adapter.create({
    mode: "sdxl_img2img",
    raw_prompt: true,
    reference_image: `data:image/png;base64,${srcPng.toString("base64")}`,
    free_text: "Nordic living room with natural daylight and 窗景",
    denoise: 0.55,
    steps: 28,
    cfg: 6,
  }, member, { authenticated: true, bypassTrialBudget: true, allowServerRenderOverrides: true });

  assert.equal(created.backend, SDXL_IMG2IMG_BACKEND);
  assert.equal(created.removed_terms.length, 0);
  assert.deepEqual(created.normalization.canvas, { width: 1280, height: 768, pixels: 1280 * 768 });
  assert.ok(SDXL_CANVAS_POLICY.maxPixels === 2097152);
  assert.equal(calls[0].body.backend, "sdxl-img2img-colab");
  assert.equal(calls[0].body.mask_image, undefined);
  assert.equal(calls[0].body.clips[0].denoise, 0.55);
  assert.match(calls[0].body.clips[0].prompt, /natural daylight.*窗景/);
  assert.deepEqual(calls[0].body.render, { steps: 28, cfg: 6 });
  rmSync(dataDir, { recursive: true, force: true });
});

test("sdxl-ipadapter-colab sends 2..4 reference images via WebDAV with ipadapter_weight and validates count", async () => {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "ipadapter-"));
  const basePng = makePng({ width: 1024, height: 1024, fill: "#777777" });
  const stylePngB = makePng({ width: 768, height: 1024, fill: "#aa6633" });
  const stylePngC = makePng({ width: 640, height: 900, fill: "#335577" });
  const uploads = [];
  const calls = [];
  const webdavClient = {
    davSocketPath: "/fake/dav.sock",
    prefix: "/dav/ws-ipa/",
    getDavPrefix() { return this.prefix; },
    setDavPrefix(p) { this.prefix = p; },
    async putInput(relPath, bytes) { uploads.push({ relPath, bytes: bytes.length }); return relPath; },
    async getOutput() { return basePng; },
  };
  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    runEnabled: false,
    davSocketPath: "/fake/dav.sock",
    webdavClient,
    callTool: async (name, body) => {
      calls.push({ name, body });
      if (name === "vgpumcp_cache_provision") return { status: "ok", data: { dav_path: "/dav/ws-ipa/" } };
      return { status: "ok", data: { job_id: "job-ipa-1" } };
    },
  });

  const created = await adapter.create({
    mode: "sdxl_ipadapter",
    raw_prompt: true,
    reference_image: `data:image/png;base64,${basePng.toString("base64")}`,
    extra_reference_images: [
      `data:image/png;base64,${stylePngB.toString("base64")}`,
      `data:image/png;base64,${stylePngC.toString("base64")}`,
    ],
    free_text: "Design a living room blending warm timber and coastal linen",
    denoise: 0.75,
    ipadapter_weight: 0.65,
    ipadapter_end_at: 0.9,
  }, member, { authenticated: true, bypassTrialBudget: true, allowServerRenderOverrides: true });

  assert.equal(created.backend, SDXL_IPADAPTER_BACKEND);
  assert.equal(uploads.length, 3);
  const createCall = calls.find((c) => c.name === "video_job_create");
  assert.equal(createCall.body.backend, "sdxl-ipadapter-colab");
  assert.equal(createCall.body.reference_images.length, 3);
  assert.equal(createCall.body.clips[0].denoise, 0.75);
  assert.deepEqual(createCall.body.render, { ipadapter_weight: 0.65, ipadapter_end_at: 0.9 });

  // Negative: fewer than 2 reference images fails loudly
  await assert.rejects(
    adapter.create({
      mode: "sdxl_ipadapter",
      raw_prompt: true,
      reference_image: `data:image/png;base64,${basePng.toString("base64")}`,
      extra_reference_images: [],
      free_text: "test",
    }, member, { authenticated: true, bypassTrialBudget: true }),
    { code: "VIDEO_IMAGE_COUNT_INVALID" },
  );
  rmSync(dataDir, { recursive: true, force: true });
});
