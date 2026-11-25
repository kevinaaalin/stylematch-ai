import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  ORIG_COMFY_CHECKPOINT,
  ORIG_COMFY_PANORAMA_RENDER,
  SDXL_ALLOWED_INPAINT_MODES,
  buildOrigComfyPanoramaPrompts,
  buildOrigComfySdxlPrompts,
  resolveHostBinary,
  resolveSdxlCanvasDimensions,
  resolveTxt2ImgBackend,
  sanitizeSdxlRenderParams,
  selectVgpuSourceRoute,
} from "./comfy-parity.mjs";
import { buildTxt2ImgJobCreateArgs } from "./modules/vgpu-gateway/index.mjs";
import { SDXL_IMG2IMG_BACKEND, SDXL_INPAINT_BACKEND, createRestyleRenderService as createVideoMcpAdapter } from "./modules/pipelines/restyle-render-service.mjs";
import { readGreyRaw } from "./staging-mask.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-orig-parity-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

function makeSolidPng(width, height, fill = "#557799", drawRect = null, transparentOverlay = false) {
  const args = ["-size", `${width}x${height}`, transparentOverlay ? "xc:none" : `xc:${fill}`];
  if (drawRect) args.push("-fill", drawRect.color || "white", "-draw", `rectangle ${drawRect.coords}`);
  args.push("PNG:-");
  const r = spawnSync("convert", args, { maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, String(r.stderr || ""));
  return r.stdout;
}

function createSelfSignedCertFiles(dir) {
  // Generate self-signed cert via openssl for https mock server
  const keyPath = join(dir, "server.key");
  const certPath = join(dir, "server.crt");
  const gen = spawnSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", keyPath, "-out", certPath, "-days", "1",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
  ], { encoding: "utf8" });
  if (gen.status === 0) return { key: readFileSync(keyPath, "utf8"), cert: readFileSync(certPath, "utf8"), certPath };
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  void privateKey;
  throw new Error(`openssl failed: ${gen.stderr}`);
}

async function listenServer(server, hostOrPath = "127.0.0.1") {
  await new Promise((resolve) => server.listen(hostOrPath, resolve));
  return server.address();
}

async function listenTcp(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address();
}

async function waitForServer(origin) {
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`${origin}/api/v1/health`);
      if (res.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server did not boot on ${origin}`);
}

async function killChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const t = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} resolve(); }, 3000);
    child.once("exit", () => { clearTimeout(t); resolve(); });
  });
}

test("Linux COMFYUI_PYTHON auto-detection and parity helper contracts", () => {
  assert.equal(resolveHostBinary(undefined, "python3", "C:\\win\\python.exe", "linux"), "python3");
  assert.equal(resolveHostBinary("C:\\Users\\Kevin\\python.exe", "python3", "C:\\win\\python.exe", "linux"), "python3");
  assert.equal(resolveHostBinary("/opt/venv/bin/python", "python3", "C:\\win\\python.exe", "linux"), "/opt/venv/bin/python");
  assert.equal(resolveHostBinary(undefined, "python3", "C:\\win\\python.exe", "win32"), "C:\\win\\python.exe");

  assert.equal(resolveTxt2ImgBackend({}), "txt2img-sdxl-colab");
  assert.equal(resolveTxt2ImgBackend({ STYLEMATCH_ORIG_COMFY_PARITY: "true" }), "sdxl-txt2img-colab");
  assert.equal(resolveTxt2ImgBackend({ STYLEMATCH_ORIG_COMFY_PARITY: "true", VGPUMCP_TXT2IMG_BACKEND: "custom-txt2img" }), "custom-txt2img");

  assert.deepEqual(resolveSdxlCanvasDimensions({ requestedWidth: 1344, requestedHeight: 768 }), { width: 1344, height: 768 });
  assert.deepEqual(resolveSdxlCanvasDimensions({ requestedWidth: 1000, requestedHeight: 700 }), { width: 1024, height: 704 });

  // sanitizeSdxlRenderParams forwards sampler/scheduler/steps/cfg/grow_mask_by/paired width+height,
  // strips render.denoise (vgpumcp accepts denoise only on clips[]),
  // and omits width & height whenever either is unset or 0 so single-side is never sent.
  const full = sanitizeSdxlRenderParams({
    render: {
      sampler_name: "dpmpp_2m",
      scheduler: "karras",
      steps: 28,
      cfg: 6.5,
      denoise: 0.72,
      grow_mask_by: 12,
      width: 1536,
      height: 768,
    },
  }, { isInpaint: true });
  assert.deepEqual(full, {
    grow_mask_by: 12,
    steps: 28,
    cfg: 6.5,
    sampler_name: "dpmpp_2m",
    scheduler: "karras",
    width: 1536,
    height: 768,
  });
  assert.equal(full.denoise, undefined);
  assert.equal("denoise" in full, false);
  assert.equal("inpaint_mode" in full, false);

  assert.equal(ORIG_COMFY_PANORAMA_RENDER.denoise, 1.0);
  assert.deepEqual([...SDXL_ALLOWED_INPAINT_MODES], ["vae_encode_for_inpaint", "latent_noise_mask"]);
  assert.equal(
    sanitizeSdxlRenderParams({ render: { inpaint_mode: "latent_noise_mask" } }, { isInpaint: true }).inpaint_mode,
    "latent_noise_mask",
  );
  assert.equal(
    sanitizeSdxlRenderParams({ render: { inpaint_mode: "vae_encode_for_inpaint" } }, { isInpaint: true }).inpaint_mode,
    "vae_encode_for_inpaint",
  );
  assert.throws(
    () => sanitizeSdxlRenderParams({ render: { inpaint_mode: "magic_mask" } }, { isInpaint: true }),
    { code: "VIDEO_RENDER_PARAM_OUT_OF_RANGE" },
  );

  const singleSide = sanitizeSdxlRenderParams({ render: { width: 1280, height: 0, steps: 24, cfg: 7, sampler_name: "euler", scheduler: "normal" } });
  assert.deepEqual(singleSide, { steps: 24, cfg: 7, sampler_name: "euler", scheduler: "normal" });
  assert.equal("width" in singleSide, false);
  assert.equal("height" in singleSide, false);

  assert.throws(
    () => sanitizeSdxlRenderParams({ render: { sampler_name: "ddim" } }),
    { code: "VIDEO_RENDER_PARAM_OUT_OF_RANGE" },
  );
  assert.throws(
    () => sanitizeSdxlRenderParams({ render: { scheduler: "ddim_uniform" } }),
    { code: "VIDEO_RENDER_PARAM_OUT_OF_RANGE" },
  );

  // buildTxt2ImgJobCreateArgs rejects single-side width/height, forwards parity render fields without render.denoise,
  // and puts denoise exclusively on clips[].denoise.
  assert.throws(() => buildTxt2ImgJobCreateArgs({ prompt: "test", width: 1344 }), { code: "VMCP_CANVAS_UNSUPPORTED" });
  assert.throws(() => buildTxt2ImgJobCreateArgs({ prompt: "test", denoise: 0.05 }), { code: "VGPUMCP_INVALID_RENDER_PARAMS" });
  const txtArgs = buildTxt2ImgJobCreateArgs({
    prompt: "Nordic bedroom",
    negativePrompt: "blurry",
    backend: "sdxl-txt2img-colab",
    width: 1344,
    height: 768,
    steps: 24,
    cfg: 7,
    sampler_name: "euler",
    scheduler: "normal",
    denoise: 0.85,
  });
  assert.equal(txtArgs.backend, "sdxl-txt2img-colab");
  assert.deepEqual(txtArgs.render, {
    width: 1344,
    height: 768,
    steps: 24,
    cfg: 7,
    sampler_name: "euler",
    scheduler: "normal",
  });
  assert.equal(txtArgs.render.denoise, undefined);
  assert.equal("denoise" in txtArgs.render, false);
  assert.equal(txtArgs.clips[0].denoise, 0.85);

  // selectVgpuSourceRoute under origComfyParity routes AIGenerate / multi-source FloorPlanVisualizer to sdxl-img2img-colab
  const routePreserve = selectVgpuSourceRoute({
    origComfyParity: true,
    sourceCount: 2,
    payload: { output_type: "perspective_draft" },
    operation: { creative_mode: "維持格局與主要物件", space: "客廳" },
  });
  assert.equal(routePreserve.backend, SDXL_IMG2IMG_BACKEND);
  assert.equal(routePreserve.defaultDenoise, 0.72);

  const routeRedesign = selectVgpuSourceRoute({
    origComfyParity: true,
    sourceCount: 1,
    payload: { output_type: "perspective_draft" },
    operation: { creative_mode: "保留格局，重新設計家具與材質", space: "客廳" },
  });
  assert.equal(routeRedesign.backend, SDXL_IMG2IMG_BACKEND);
  assert.equal(routeRedesign.defaultDenoise, 0.85);

  const routeFree = selectVgpuSourceRoute({
    origComfyParity: true,
    sourceCount: 1,
    payload: { output_type: "perspective_draft" },
    operation: { creative_mode: "自由創意重新設計", space: "客廳" },
  });
  assert.equal(routeFree.backend, SDXL_IMG2IMG_BACKEND);
  assert.equal(routeFree.defaultDenoise, 0.92);

  const panoPrompts = buildOrigComfyPanoramaPrompts({ prompt: "Warm living room", negativePrompt: "low quality" });
  assert.match(panoPrompts.prompt, /Preserve all unmasked geometry\. Fill only masked unknown regions and polar gaps/);
  assert.match(panoPrompts.negativePrompt, /changed room layout, changed doors, changed windows, duplicated objects, visible seams, broken panorama boundary/);

  const sdxlPrompts = buildOrigComfySdxlPrompts({
    prompt: "Warm sunlit living room",
    negativePrompt: "low quality",
    creativeMode: "維持格局與主要物件",
    space: "客廳",
    applyPhotoPolicy: true,
  });
  assert.match(sdxlPrompts.prompt, /^Preserve the existing layout and main objects; refine finishes and lighting\. Warm sunlit living room$/);
  assert.equal(sdxlPrompts.negativePrompt, "low quality");
  assert.equal(sdxlPrompts.denoise, 0.72);
});

test("videomcp-adapter forwards parity render fields cleanly and omits single-side width/height", async () => {
  const db = new DatabaseSync(":memory:");
  const dataDir = join(scratchRoot, "adapter-render");
  mkdirSync(dataDir, { recursive: true });
  const srcPng = makeSolidPng(1280, 768, "#778899");
  const calls = [];
  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    runEnabled: false,
    callTool: async (name, body) => { calls.push({ name, body }); return { status: "ok", data: { job_id: "job-parity-1" } }; },
  });
  await adapter.create({
    mode: "sdxl_img2img",
    raw_prompt: true,
    target_width: 1280,
    target_height: 768,
    reference_image: `data:image/png;base64,${srcPng.toString("base64")}`,
    free_text: "Japandi living room with sunlit windows and 窗景",
    negative_prompt: "blurry",
    denoise: 0.85,
    render: {
      width: 1280,
      height: 768,
      steps: 24,
      cfg: 7,
      sampler_name: "euler",
      scheduler: "normal",
      denoise: 0.85,
    },
  }, { user_id: "u-parity", tenant_id: "t-parity", member_tier: "certified_member", trace_id: "tr" }, { authenticated: true, bypassTrialBudget: true, allowServerRenderOverrides: true });

  assert.equal(calls[0].body.backend, SDXL_IMG2IMG_BACKEND);
  assert.deepEqual(calls[0].body.render, {
    width: 1280,
    height: 768,
    steps: 24,
    cfg: 7,
    sampler_name: "euler",
    scheduler: "normal",
  });
  assert.equal(calls[0].body.render.denoise, undefined);
  assert.equal("denoise" in calls[0].body.render, false);
  assert.equal(calls[0].body.clips[0].denoise, 0.85);
  assert.match(calls[0].body.clips[0].prompt, /sunlit windows.*窗景/);
  db.close();
});

test("End-to-end STYLEMATCH_ORIG_COMFY_PARITY=true routes all 4 parity paths, rejects fallbacks, serves /before and AdminOutputs metadata", async () => {
  const dir = join(scratchRoot, "e2e");
  const dataDir = join(dir, "data");
  const davRoot = join(dir, "dav");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(davRoot, { recursive: true });

  const { key, cert, certPath } = createSelfSignedCertFiles(dir);
  const bearerPath = join(dir, "bearer");
  const bearerHex = "a".repeat(64);
  writeFileSync(bearerPath, bearerHex, { mode: 0o600 });

  const txtCalls = [];
  const txtOutputs = {
    concept: makeSolidPng(1536, 768, "#446688", { color: "#eeddbb", coords: "120,120 420,420" }),
    pure: makeSolidPng(1344, 768, "#665544", { color: "#ffffff", coords: "200,200 600,500" }),
  };
  let txtKindNext = "pure";

  const mockHttpsMcp = createHttpsServer({ key, cert }, (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (msg.method === "initialize") {
        res.writeHead(200, { "Content-Type": "application/json", "mcp-session-id": "s1" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock-vgpu", version: "1" } } }));
        return;
      }
      if (msg.method === "notifications/initialized") { res.writeHead(202).end(); return; }
      if (msg.method === "tools/call") {
        const { name, arguments: args } = msg.params || {};
        if (name === "video_job_create") {
          txtCalls.push({ args });
          if (args?.render && Object.hasOwn(args.render, "denoise")) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "error", code: "VMCP_RENDER_PARAM_OUT_OF_RANGE", message: "unknown render parameter(s): denoise" } } }));
            return;
          }
          txtKindNext = args?.render?.width === 1536 && args?.render?.height === 768 ? "concept" : "pure";
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { job_id: `txt_job_${txtCalls.length}` } } } }));
          return;
        }
        if (name === "video_consent_request") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { token: "ctok", account_id: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3" } } } }));
          return;
        }
        if (name === "video_job_run") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } } } }));
          return;
        }
        if (name === "video_job_status") {
          const outPng = txtOutputs[txtKindNext];
          const sha = createHash("sha256").update(outPng).digest("hex");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              structuredContent: {
                status: "ok",
                data: {
                  final: true,
                  actual_shape: "L4",
                  gpu_hardware: { devices: [{ name: "NVIDIA L4", vram_total_mib: 23034, driver_version: "550.54.15" }] },
                  result: { status: "ok", code: "VMCP_OK", data: { clips: [{ index: 1, status: "ok", sha256: sha, bytes: outPng.length }] } },
                },
              },
            },
          }));
          return;
        }
      }
      if (msg.method === "resources/read") {
        const uri = msg.params?.uri || "";
        const outPng = txtOutputs[txtKindNext];
        const sha = createHash("sha256").update(outPng).digest("hex");
        if (uri.endsWith("result.json")) {
          const j = Buffer.from(JSON.stringify({ clips: [{ index: 1, sha256: sha, bytes: outPng.length }] }), "utf8");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { contents: [{ text: j.toString("utf8"), _meta: { bytes: j.length, sha256: createHash("sha256").update(j).digest("hex") } }] } }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { contents: [{ blob: outPng.toString("base64"), _meta: { bytes: outPng.length, sha256: sha } }] } }));
        return;
      }
      res.writeHead(404).end();
    });
  });

  const davSockPath = join(dir, "dav.sock");
  const davInputs = {};
  const mockDav = createHttpServer((req, res) => {
    const cleanPath = decodeURIComponent((req.url || "/").split("?")[0]).replace(/^\/+/, "");
    const target = join(davRoot, cleanPath);
    if (req.method === "MKCOL") { mkdirSync(target, { recursive: true }); res.writeHead(201).end(); return; }
    if (req.method === "PUT") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const buf = Buffer.concat(chunks);
        davInputs[cleanPath] = buf;
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, buf);
        res.writeHead(201).end();
      });
      return;
    }
    if (req.method === "GET") {
      if (!existsSync(target)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(readFileSync(target));
      return;
    }
    res.writeHead(200).end();
  });

  const panoOutPng = makeSolidPng(1536, 768, "#225588", { color: "#ffddaa", coords: "100,100 1400,680" });
  const img2imgOutPng = makeSolidPng(1280, 768, "#336655", { color: "#eeddcc", coords: "120,120 900,600" });
  const inpaintOutPng = makeSolidPng(1024, 768, "#774433", { color: "#1199dd", coords: "256,192 767,575" });

  mkdirSync(join(davRoot, "outputs", "mock"), { recursive: true });
  writeFileSync(join(davRoot, "outputs", "mock", "pano.png"), panoOutPng);
  writeFileSync(join(davRoot, "outputs", "mock", "img2img.png"), img2imgOutPng);
  writeFileSync(join(davRoot, "outputs", "mock", "inpaint.png"), inpaintOutPng);

  const modeFile = join(dir, "vmcp-mode.txt");
  writeFileSync(modeFile, "ok", "utf8");
  const recordedVideoCallsFile = join(dir, "vmcp-calls.jsonl");
  writeFileSync(recordedVideoCallsFile, "", "utf8");

  const mockVideoMcpScript = join(dir, "mock-vmcp.mjs");
  const shas = {
    pano: createHash("sha256").update(panoOutPng).digest("hex"),
    img2img: createHash("sha256").update(img2imgOutPng).digest("hex"),
    inpaint: createHash("sha256").update(inpaintOutPng).digest("hex"),
  };
  writeFileSync(mockVideoMcpScript, `#!/usr/bin/env node
import { createInterface } from "node:readline";
import { appendFileSync, readFileSync } from "node:fs";
const rl = createInterface({ input: process.stdin });
const modeFile = ${JSON.stringify(modeFile)};
const logFile = ${JSON.stringify(recordedVideoCallsFile)};
const shas = ${JSON.stringify(shas)};
let seq = 0;
let lastJob = null;
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock-vmcp", version: "1.0" } } }) + "\\n");
    return;
  }
  if (msg.method === "notifications/initialized") return;
  if (msg.method === "tools/call") {
    const { name, arguments: body } = msg.params;
    const mode = readFileSync(modeFile, "utf8").trim();
    if (name === "vgpumcp_cache_provision") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { dav_path: "" } } } }) + "\\n");
      return;
    }
    if (name === "video_job_create") {
      appendFileSync(logFile, JSON.stringify(body) + "\\n");
      if (body?.render && Object.hasOwn(body.render, "denoise")) {
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "error", code: "VMCP_RENDER_PARAM_OUT_OF_RANGE", message: "unknown render parameter(s): denoise" } } }) + "\\n");
        return;
      }
      if (mode === "fail_pres1") {
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "error", code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE", message: "mock pre-s1 refusal", data: { retryable: false } } } }) + "\\n");
        return;
      }
      seq += 1;
      const key = body.backend === "sdxl-inpaint-colab" ? (body.render?.steps === 28 ? "pano" : "inpaint") : "img2img";
      lastJob = { jobId: "vmcp_" + seq, key };
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_OK", data: { job_id: lastJob.jobId } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_request") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { request_id: "r1", token: "t1" } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_grant") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { token: "t1" } } } }) + "\\n");
      return;
    }
    if (name === "video_job_run") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } } } }) + "\\n");
      return;
    }
    if (name === "video_job_status") {
      const k = lastJob?.key || "img2img";
      process.stdout.write(JSON.stringify({
        jsonrpc: "2.0", id: msg.id,
        result: {
          structuredContent: {
            status: "ok", code: "VMCP_OK",
            data: {
              final: true,
              actual_shape: "L4",
              gpu_hardware: { devices: [{ name: "NVIDIA L4", vram_total_mib: 23034, driver_version: "550.54.15" }] },
              result: {
                status: "ok", code: "VMCP_OK",
                data: {
                  clips: [{ index: 1, status: "ok", sha256: shas[k], path: "outputs/mock/" + k + ".png" }],
                  spend: { status: "ok", code: "VMCP_OK", data: { spent_units: 1.0, method: "mock" } },
                },
              },
            },
          },
        },
      }) + "\\n");
      return;
    }
  }
});
`, "utf8");
  chmodSync(mockVideoMcpScript, 0o755);

  const httpsAddr = await listenTcp(mockHttpsMcp);
  await listenServer(mockDav, davSockPath);
  const probe = createHttpServer();
  const apiPort = (await listenTcp(probe)).port;
  await new Promise((r) => probe.close(r));
  const origin = `http://127.0.0.1:${apiPort}`;
  const adminEmail = `parity_admin_${Date.now()}@example.com`;

  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      ISAFE_API_PORT: String(apiPort),
      ISAFE_DB_PATH: join(dataDir, "parity.db"),
      ISAFE_DATA_DIR: dataDir,
      ISAFE_LOCAL_TOKEN: "parity-local-token",
      AUTH_SECRET: "parity-auth-secret",
      STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
      STYLEMATCH_ADMIN_EMAILS: adminEmail,
      STYLEMATCH_POINTS_ENFORCED: "true",
      STYLEMATCH_SIGNUP_BONUS_POINTS: "100",
      STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0",
      STYLEMATCH_ORIG_COMFY_PARITY: "true",
      // Option A cubemap_poles_v1 defaults to enabled (covered in test-pano360-cubemap-polar.mjs);
      // pin PANO360_CUBEMAP_POLES="0" here to test single-pass legacy parity raw ERP preservation.
      PANO360_CUBEMAP_POLES: "0",
      FLOORPLAN_IMAGE_PROVIDER: "",
      FLOORPLAN_GEMINI_API_KEY: "",
      GEMINI_API_KEY: "",
      VERTEX_PROJECT_ID: "",
      VERTEX_ACCESS_TOKEN: "",
      AI_IMAGE_PROVIDER: "vgpumcp",
      VGPU_CLIENT_SERVER: `https://127.0.0.1:${httpsAddr.port}/mcp`,
      VGPU_SERVICE_ID: "stylematch-test",
      VGPU_CLIENT_CA: certPath,
      VGPU_SERVICE_BEARER_FILE: bearerPath,
      VGPU_TXT2IMG_POLL_INTERVAL_MS: "1",
      VGPU_TXT2IMG_ACCOUNT_PRIORITY: "kinmencabin",
      VGPU_TXT2IMG_CREDENTIALS_JSON: JSON.stringify({
        kinmencabin: { access_token: "mock_tok", expires_at: 9999999999, account_id: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3" },
      }),
      STYLEMATCH_VIDEOMCP_RUN_ENABLED: "true",
      STYLEMATCH_VGPUMCP_DAV_SOCKET: davSockPath,
      VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin",
      VIDEOMCP_COMMAND: JSON.stringify([process.execPath, mockVideoMcpScript]),
    },
    stdio: "ignore",
  });

  const call = async (path, { token, method = "GET", body, idem } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idem ? { "Idempotency-Key": idem } : {}),
        "X-Tenant-Id": "tenant_local_tigi",
        "X-Organization-Id": "org_local_headquarter",
        "X-Purpose": "stylematch_design_recommendation_draft",
        "X-Consent-Ref": "consent_local_trial",
        "X-Server-Role": "headquarter",
        "X-Case-Role": "designer",
        "X-Case-Authorization": "*",
        "X-Trace-Id": "tr_parity_e2e",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get("content-type") || "";
    return { status: res.status, data: type.startsWith("application/json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };

  const register = async (email) => {
    const reg = await call("/api/v1/auth/register", { method: "POST", body: { email, password: "ParityUser123!", name: email.split("@")[0] } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const ver = await call("/api/v1/auth/verify-email", { method: "POST", token: reg.data.token, body: { code: reg.data.dev_code, email } });
    assert.equal(ver.status, 200);
    return { token: ver.data.token || reg.data.token, userId: reg.data.user.user_id };
  };

  const waitTask = async (token, taskId) => {
    for (let i = 0; i < 400; i += 1) {
      const res = await call(`/api/v1/ai/image-tasks/${taskId}`, { token });
      const task = res.data?.task;
      if (task && !["queued", "running"].includes(task.status)) return task;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Timed out waiting for task ${taskId}`);
  };

  try {
    await waitForServer(origin);

    // Health endpoint check
    const health = (await call("/api/v1/ai/health")).data;
    assert.equal(health.orig_comfy_parity, true);
    assert.deepEqual(health.comfy_parity_backends, {
      inpaint: "sdxl-inpaint-colab",
      img2img: "sdxl-img2img-colab",
      txt2img: "sdxl-txt2img-colab",
    });
    assert.equal(health.vgpumcp.backend, "sdxl-txt2img-colab");
    assert.equal(health.vgpumcp.orig_comfy_parity, true);

    const admin = await register(adminEmail);
    const member = await register(`parity_m_${Date.now()}@example.com`);

    // 1. Case 3(a): 360° equirectangular_2_1 with 4 direction photos -> sdxl-inpaint-colab (no hard overwrite!)
    const dirPhotos = ["#aa3333", "#33aa33", "#3333aa", "#aa9933"].map((c) => `data:image/png;base64,${makeSolidPng(640, 480, c).toString("base64")}`);
    const panoRes = await call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "parity-pano-1",
      body: {
        prompt: "Japandi living room",
        output_type: "equirectangular_2_1",
        width: 1536,
        height: 768,
        source_media_urls: dirPhotos,
        source_content: {
          panorama_capture: {
            input_mode: "four_direction_photos",
            shared_center_confirmed: true,
            horizontal_fov_degrees: 100,
            ordered_sources: [
              { id: "front", media_url: dirPhotos[0] },
              { id: "right", media_url: dirPhotos[1] },
              { id: "back", media_url: dirPhotos[2] },
              { id: "left", media_url: dirPhotos[3] },
            ],
          },
        },
      },
    });
    assert.equal(panoRes.status, 202, JSON.stringify(panoRes.data));
    const panoTask = await waitTask(member.token, panoRes.data.task.ai_task_id);
    assert.equal(panoTask.status, "completed", JSON.stringify(panoTask));
    assert.equal(panoTask.model_id, "sdxl-inpaint-colab");
    assert.equal(panoTask.checkpoint, ORIG_COMFY_CHECKPOINT);
    // Exact raw output PNG preserved (no compositeKnownPixelsOnEquirectangular hard overwrite!)
    const panoAfterBytes = readFileSync(panoTask.output_path);
    assert.equal(panoAfterBytes.equals(panoOutPng), true, "parity panorama output must not be overwritten by compositeKnownPixelsOnEquirectangular");

    // 2. Case 3(a) concept_only -> sdxl-txt2img-colab at 1536x768 (28/6.5/dpmpp_2m/karras/1.0)
    const conceptRes = await call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "parity-pano-concept",
      body: {
        prompt: "Minimalist studio",
        output_type: "equirectangular_2_1",
        width: 1536,
        height: 768,
        source_content: {
          panorama_capture: {
            input_mode: "concept_direction_completion",
            concept_only_confirmed: true,
            shared_center_confirmed: true,
            horizontal_fov_degrees: 100,
            ordered_sources: [],
          },
        },
      },
    });
    assert.equal(conceptRes.status, 202, JSON.stringify(conceptRes.data));
    const conceptTask = await waitTask(member.token, conceptRes.data.task.ai_task_id);
    assert.equal(conceptTask.status, "completed");
    assert.equal(conceptTask.model_id, "sdxl-txt2img-colab");

    // 3. Case 3(b): Masked redraw with translucent red brush overlay -> 8-bit greyscale mask + sdxl-inpaint-colab (24/7/euler/normal)
    const baseRoomPng = makeSolidPng(1024, 768, "#887766");
    const redBrushMaskPng = makeSolidPng(960, 720, "#000000", { color: "rgba(220,38,38,0.58)", coords: "240,180 719,539" }, true);
    const maskRes = await call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "parity-masked-1",
      body: {
        prompt: "Open kitchen island with natural light and 窗景",
        output_type: "floorplan_region_redraw",
        source_media_urls: [
          `data:image/png;base64,${baseRoomPng.toString("base64")}`,
          `data:image/png;base64,${redBrushMaskPng.toString("base64")}`,
        ],
        operation: { instruction: "open kitchen" },
      },
    });
    assert.equal(maskRes.status, 202, JSON.stringify(maskRes.data));
    const maskTask = await waitTask(member.token, maskRes.data.task.ai_task_id);
    assert.equal(maskTask.status, "completed");
    assert.equal(maskTask.model_id, "sdxl-inpaint-colab");
    // Verify uploaded mask in WebDAV is 8-bit greyscale PNG (white=255 inpaint, black=0 preserve)
    const uploadedMaskEntry = Object.entries(davInputs).find(([k]) => k.includes(`${maskTask.provider_metadata.render_id}_mask.png`));
    assert.ok(uploadedMaskEntry, "canonicalized mask was uploaded to WebDAV");
    const uploadedMaskBuf = uploadedMaskEntry[1];
    assert.equal(uploadedMaskBuf[24], 8, "8-bit PNG");
    assert.equal(uploadedMaskBuf[25], 0, "greyscale colour type 0");
    assert.equal(uploadedMaskBuf.readUInt32BE(16), 1024);
    assert.equal(uploadedMaskBuf.readUInt32BE(20), 768);
    const uploadedMaskRaw = readGreyRaw(join(davRoot, uploadedMaskEntry[0]));
    assert.equal(uploadedMaskRaw[0], 0);
    assert.equal(uploadedMaskRaw[384 * 1024 + 512], 255);

    // 4. Case 3(c): FloorPlanVisualizer fallback (when FLOORPLAN_IMAGE_PROVIDER unset) + photoDesignPolicy -> sdxl-img2img-colab
    const fpFallbackRes = await call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "parity-fp-fallback",
      body: {
        prompt: "Nordic bedroom with natural light and 窗景",
        output_type: "floorplan_birdseye",
        width: 1280,
        height: 768,
        source_media_urls: [
          `data:image/png;base64,${makeSolidPng(1280, 768, "#bbbbbb").toString("base64")}`,
          `data:image/png;base64,${makeSolidPng(1280, 768, "#cccccc").toString("base64")}`,
        ],
        operation: { creative_mode: "保留格局，重新設計家具與材質", space: "臥室" },
      },
    });
    assert.equal(fpFallbackRes.status, 202, JSON.stringify(fpFallbackRes.data));
    const fpTask = await waitTask(member.token, fpFallbackRes.data.task.ai_task_id);
    assert.equal(fpTask.status, "completed");
    assert.equal(fpTask.model_id, "sdxl-img2img-colab");

    // 5. Case 3(d): Pure txt2img -> sdxl-txt2img-colab (1344x768, 24/7/euler/normal/1.0, verbatim negative)
    const pureRes = await call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "parity-txt-1",
      body: {
        prompt: "Industrial loft living room with sunlit window",
        negative_prompt: "blurry, watermark",
        width: 1344,
        height: 768,
        output_type: "perspective_draft",
      },
    });
    assert.equal(pureRes.status, 202, JSON.stringify(pureRes.data));
    const pureTask = await waitTask(member.token, pureRes.data.task.ai_task_id);
    assert.equal(pureTask.status, "completed");
    assert.equal(pureTask.model_id, "sdxl-txt2img-colab");
    assert.equal(pureTask.width, 1344);
    assert.equal(pureTask.height, 768);

    // Verify exact calls sent to mock videomcp stdio & mock txt2img HTTPS MCP
    const vmcpCalls = readFileSync(recordedVideoCallsFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(vmcpCalls.length, 3);
    // Call 0: Panorama sdxl-inpaint-colab (denoise 1.0 for empty polar/seam gray fill, default vae_encode_for_inpaint)
    assert.equal(vmcpCalls[0].backend, "sdxl-inpaint-colab");
    assert.deepEqual(vmcpCalls[0].render, { steps: 28, cfg: 6.5, sampler_name: "dpmpp_2m", scheduler: "karras", grow_mask_by: 12 });
    assert.equal(vmcpCalls[0].render.denoise, undefined);
    assert.equal("denoise" in vmcpCalls[0].render, false);
    assert.ok(!("inpaint_mode" in vmcpCalls[0].render) || vmcpCalls[0].render.inpaint_mode === "vae_encode_for_inpaint");
    assert.equal(vmcpCalls[0].clips[0].denoise, 1.0);
    assert.match(vmcpCalls[0].clips[0].prompt, /Preserve all unmasked geometry\. Fill only masked unknown regions and polar gaps/);
    assert.match(vmcpCalls[0].clips[0].negative_prompt, /changed room layout, changed doors, changed windows/);
    // Call 1: Masked redraw sdxl-inpaint-colab (latent_noise_mask + denoise 0.72, no lighting stripping)
    assert.equal(vmcpCalls[1].backend, "sdxl-inpaint-colab");
    assert.deepEqual(vmcpCalls[1].render, { grow_mask_by: 12, inpaint_mode: "latent_noise_mask", steps: 24, cfg: 7, sampler_name: "euler", scheduler: "normal" });
    assert.equal(vmcpCalls[1].render.denoise, undefined);
    assert.equal("denoise" in vmcpCalls[1].render, false);
    assert.equal(vmcpCalls[1].clips[0].denoise, 0.72);
    assert.match(vmcpCalls[1].clips[0].prompt, /natural light and 窗景/);
    // Call 2: img2img sdxl-img2img-colab (photoDesignPolicy denoise=0.85, no lighting stripping)
    assert.equal(vmcpCalls[2].backend, "sdxl-img2img-colab");
    assert.deepEqual(vmcpCalls[2].render, { width: 1280, height: 768, steps: 24, cfg: 7, sampler_name: "euler", scheduler: "normal" });
    assert.equal(vmcpCalls[2].render.denoise, undefined);
    assert.equal("denoise" in vmcpCalls[2].render, false);
    assert.equal(vmcpCalls[2].clips[0].denoise, 0.85);
    assert.match(vmcpCalls[2].clips[0].prompt, /a bed with bedding.*natural light and 窗景/);

    // txt2img calls: call 0 = concept pano (1536x768), call 1 = pure txt2img (1344x768)
    assert.equal(txtCalls.length, 2);
    assert.equal(txtCalls[0].args.backend, "sdxl-txt2img-colab");
    assert.deepEqual(txtCalls[0].args.render, { width: 1536, height: 768, steps: 28, cfg: 6.5, sampler_name: "dpmpp_2m", scheduler: "karras" });
    assert.equal(txtCalls[0].args.render.denoise, undefined);
    assert.equal("denoise" in txtCalls[0].args.render, false);
    assert.equal(txtCalls[0].args.clips[0].denoise, 1.0);
    assert.equal(txtCalls[1].args.backend, "sdxl-txt2img-colab");
    assert.deepEqual(txtCalls[1].args.render, { width: 1344, height: 768, steps: 24, cfg: 7, sampler_name: "euler", scheduler: "normal" });
    assert.equal(txtCalls[1].args.render.denoise, undefined);
    assert.equal("denoise" in txtCalls[1].args.render, false);
    assert.equal(txtCalls[1].args.clips[0].denoise, 1.0);
    assert.equal(txtCalls[1].args.clips[0].negative_prompt, "blurry, watermark");

    // 6. Strict NO txt2img fallback on pre-S1 error + auto point refund
    const meBeforeFail = (await call("/api/v1/auth/me", { token: member.token })).data.user.points_balance;
    writeFileSync(modeFile, "fail_pres1", "utf8");
    const txtCallCountBefore = txtCalls.length;
    const failImgRes = await call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "parity-fail-nofb",
      body: {
        prompt: "Must not fallback to txt2img",
        output_type: "perspective_draft",
        source_media_urls: [`data:image/png;base64,${baseRoomPng.toString("base64")}`],
      },
    });
    assert.equal(failImgRes.status, 202);
    const failedImgTask = await waitTask(member.token, failImgRes.data.task.ai_task_id);
    assert.equal(failedImgTask.status, "failed");
    assert.equal(txtCalls.length, txtCallCountBefore, "NO silent fallback to txt2img");
    const meAfterFail = (await call("/api/v1/auth/me", { token: member.token })).data.user.points_balance;
    assert.equal(meAfterFail, meBeforeFail, "points auto-refunded when parity route fails");

    // 7. AdminOutputs /before + parity metadata + zero secrets
    const outputsRes = await call("/api/v1/admin/outputs?kind=image_task&limit=20", { token: admin.token });
    assert.equal(outputsRes.status, 200);
    const byId = Object.fromEntries(outputsRes.data.items.map((it) => [it.id, it]));

    for (const id of [panoTask.ai_task_id, maskTask.ai_task_id, fpTask.ai_task_id]) {
      assert.ok(byId[id].before_image_url, `Task ${id} must expose /before URL`);
      const beforeRes = await call(byId[id].before_image_url, { token: admin.token });
      assert.equal(beforeRes.status, 200, `Failed fetching /before for ${id}`);
      assert.equal(byId[id].provider.orig_comfy_parity, true);
      assert.equal(byId[id].provider.checkpoint, ORIG_COMFY_CHECKPOINT);
      assert.match(byId[id].provider.gpu_hardware || "", /NVIDIA L4/);
    }
    assert.equal(byId[pureTask.ai_task_id].before_image_url, null);
    assert.equal(byId[pureTask.ai_task_id].provider.backend, "sdxl-txt2img-colab");
    assert.equal(byId[pureTask.ai_task_id].provider.steps, 24);
    assert.equal(byId[pureTask.ai_task_id].provider.sampler_name, "euler");
    assert.equal(byId[panoTask.ai_task_id].provider.sampler_name, "dpmpp_2m");
    assert.equal(byId[panoTask.ai_task_id].provider.scheduler, "karras");
    assert.equal(byId[panoTask.ai_task_id].provider.grow_mask_by, 12);
    assert.equal(byId[panoTask.ai_task_id].provider.denoise, 1.0);
    assert.equal(byId[panoTask.ai_task_id].provider.inpaint_mode, "vae_encode_for_inpaint");
    assert.equal(byId[maskTask.ai_task_id].provider.inpaint_mode, "latent_noise_mask");
    assert.equal(byId[maskTask.ai_task_id].provider.denoise, 0.72);
    assert.equal(byId[fpTask.ai_task_id].provider.inpaint_mode, null);

    // Non-admin denied + no secret/path leakage
    assert.equal((await call(byId[panoTask.ai_task_id].before_image_url, { token: member.token })).status, 403);
    assert.doesNotMatch(JSON.stringify(outputsRes.data), /cloud-image-tasks|source_filename|mock_tok/);
  } finally {
    await killChild(child);
    mockHttpsMcp.close();
    mockDav.close();
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});
