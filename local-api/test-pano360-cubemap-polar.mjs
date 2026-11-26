import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildPano360PitchedPrompts, buildPano360PolePrompts } from "./modules/pipelines/pano360-cubemap-pipeline.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-pano360-cubemap-test-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

test.after(() => {
  rmSync(scratchRoot, { recursive: true, force: true });
});

function runPy(code, envArgs = {}) {
  const res = spawnSync("python3", ["-c", code], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: scratchRoot, ...envArgs },
  });
  assert.equal(res.status, 0, `python3 failed: ${res.stderr}`);
  return res.stdout.trim();
}

function runPanoScript(scriptName, args) {
  const res = spawnSync("python3", [join(__dirname, "scripts", scriptName), ...args], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: scratchRoot },
  });
  assert.equal(res.status, 0, `${scriptName} ${args[0]} failed: ${res.stderr}`);
  const lines = res.stdout.trim().split("\n").filter(Boolean);
  return lines.length ? JSON.parse(lines[lines.length - 1]) : {};
}

function makeRoomDirections(dir, size = [640, 480], { highContrastMismatch = false } = {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const [w, h] = size;
  const out = runPy(
    `
import json, os, numpy as np
from PIL import Image
out_dir = os.environ["OUT_DIR"]
w, h = int(os.environ["W"]), int(os.environ["H"])
mismatch = os.environ.get("MISMATCH") == "1"
colors = {
    "front": (235, 35, 35) if mismatch else (212, 194, 174),
    "right": (30, 215, 65) if mismatch else (184, 206, 188),
    "back":  (40, 75, 235) if mismatch else (176, 188, 214),
    "left":  (230, 200, 30) if mismatch else (218, 198, 168),
}
paths = {}
for name, base in colors.items():
    arr = np.zeros((h, w, 3), dtype=np.uint8)
    arr[:h//4] = np.clip(np.array(base) * 1.12, 0, 255)
    arr[h//4:3*h//4] = np.array(base)
    arr[3*h//4:] = np.clip(np.array(base) * 0.72, 0, 255)
    arr[h//3:2*h//3, w//2-30:w//2+30] = [68, 86, 118]
    p = os.path.join(out_dir, f"{name}.png")
    Image.fromarray(arr, mode="RGB").save(p, format="PNG")
    paths[name] = p
print(json.dumps(paths))
`,
    { OUT_DIR: dir, W: String(w), H: String(h), MISMATCH: highContrastMismatch ? "1" : "0" },
  );
  return JSON.parse(out);
}

test("V2 progressive pitched round-trip: adaptive 4dir -> 8x (±42°) pitched ring -> close-polar-caps", () => {
  const workDir = join(scratchRoot, "v2-geom-roundtrip");
  mkdirSync(workDir, { recursive: true, mode: 0o700 });
  const inputs = makeRoomDirections(workDir, [800, 600]);

  const draftErp = join(workDir, "erp-draft.png");
  const seamMask = join(workDir, "erp-mask.png");
  const validMask = join(workDir, "erp-valid-mask.png");
  const manifestPath = join(workDir, "manifest.json");
  const fourDirRes = runPanoScript("four_direction_to_erp.py", [
    "--front", inputs.front,
    "--right", inputs.right,
    "--back", inputs.back,
    "--left", inputs.left,
    "--output", draftErp,
    "--mask-output", seamMask,
    "--valid-mask-output", validMask,
    "--manifest-output", manifestPath,
    "--width", "1536",
    "--height", "768",
    "--hfov", "100",
  ]);
  assert.equal(fourDirRes.output.width, 1536);
  assert.equal(fourDirRes.output.height, 768);
  assert.equal(fourDirRes.horizontal_stitch.horizontal_gap_ratio, 0);
  assert.equal(fourDirRes.horizontal_stitch.skip_stage1_recommended, true);
  assert.ok(fourDirRes.horizontal_stitch.corners.every((c) => c.aligned && !c.masked && c.overlap_cols >= 8));

  const workErp = join(workDir, "work-erp.png");
  const workKnown = join(workDir, "work-known.png");
  copyFileSync(draftErp, workErp);
  copyFileSync(validMask, workKnown);

  const ring = [
    ["ceiling", 42, 0], ["ceiling", 42, 90], ["ceiling", 42, 180], ["ceiling", 42, 270],
    ["floor", -42, 0], ["floor", -42, 90], ["floor", -42, 180], ["floor", -42, 270],
  ];
  for (let i = 0; i < ring.length; i += 1) {
    const [kind, pitch, yaw] = ring[i];
    const vIn = join(workDir, `${kind}-${yaw}-in.png`);
    const vMask = join(workDir, `${kind}-${yaw}-mask.png`);
    const vAfter = join(workDir, `${kind}-${yaw}-after.png`);
    const prep = runPanoScript("pano360_polar_cubemap.py", [
      "prepare-pitched-view",
      "--erp", workErp,
      "--known-mask", workKnown,
      "--yaw", String(yaw),
      "--pitch", String(pitch),
      "--fov", "92",
      "--size", "512",
      "--output", vIn,
      "--mask-output", vMask,
    ]);
    assert.ok(prep.mask_coverage_ratio > 0.02 && prep.mask_coverage_ratio < 0.60, `unexpected coverage for ${kind} ${yaw}: ${prep.mask_coverage_ratio}`);
    runPy(
      `
import os, numpy as np
from PIL import Image
arr = np.asarray(Image.open(os.environ["VIN"]).convert("RGB"), dtype=np.float32)
m = np.asarray(Image.open(os.environ["VMASK"]).convert("L")) >= 128
# Inject strong synthetic RGB shift inside mask to verify unclamped alignment
shift = np.array([28.0, -22.0, 18.0], dtype=np.float32) if os.environ["KIND"] == "ceiling" else np.array([-26.0, 20.0, -24.0], dtype=np.float32)
out = arr.copy()
out[m] = np.clip(arr[m] + shift[None, :], 0, 255)
Image.fromarray(out.astype(np.uint8), mode="RGB").save(os.environ["VOUT"], format="PNG")
`,
      { VIN: vIn, VMASK: vMask, VOUT: vAfter, KIND: kind },
    );
    runPanoScript("pano360_polar_cubemap.py", [
      "merge-pitched-view",
      "--erp", workErp,
      "--known-mask", workKnown,
      "--view-after", vAfter,
      "--view-mask", vMask,
      "--yaw", String(yaw),
      "--pitch", String(pitch),
      "--fov", "92",
      "--strict-photo-mask", validMask,
      "--output-erp", workErp,
      "--output-known-mask", workKnown,
    ]);
  }

  const finalErp = join(workDir, "final-erp.png");
  const metricsPath = join(workDir, "compose-metrics.json");
  const metrics = runPanoScript("pano360_polar_cubemap.py", [
    "close-polar-caps",
    "--erp", workErp,
    "--known-mask", workKnown,
    "--valid-mask", validMask,
    "--seam-mask", seamMask,
    "--draft-erp", draftErp,
    "--output", finalErp,
    "--metrics-output", metricsPath,
  ]);
  assert.equal(metrics.width, 1536);
  assert.equal(metrics.height, 768);
  assert.ok(metrics.y0_std < 2.0, `y0_std=${metrics.y0_std}`);
  assert.ok(metrics.y_last_std < 2.0, `y_last_std=${metrics.y_last_std}`);
  assert.ok(metrics.wrap_seam_mae < 3.0, `wrap_seam_mae=${metrics.wrap_seam_mae}`);
  assert.ok(metrics.known_preserved_mae < 0.5, `known_preserved_mae=${metrics.known_preserved_mae}`);
});

test("buildPano360PitchedPrompts & buildPano360PolePrompts isolate horizontal furniture/window nouns", () => {
  const userPrompt = "FRESH-20261126-PANO360 — Modern Milanese Travertine Kitchen & Dining Atrium 360° panoramic interior, warm honed beige travertine island, fluted walnut cabinets, arched brass pendant over oval marble dining table, skylight oak beams, bronze-framed garden windows, seamless warm terrazzo floor, seamless continuous ceiling";
  const poleBuilt = buildPano360PolePrompts({ userPrompt, baseNegativePrompt: "low quality, watermark" });
  const ceilBuilt = buildPano360PitchedPrompts({ userPrompt, baseNegativePrompt: "low quality, watermark", ring: "ceiling" });
  const floorBuilt = buildPano360PitchedPrompts({ userPrompt, baseNegativePrompt: "low quality, watermark", ring: "floor" });

  for (const forbidden of ["island", "cabinets", "dining", "table", "pendant", "skylight", "garden", "windows", "kitchen", "atrium", "milanese", "living room"]) {
    assert.equal(poleBuilt.zenithPrompt.toLowerCase().includes(forbidden), false);
    assert.equal(poleBuilt.nadirPrompt.toLowerCase().includes(forbidden), false);
    assert.equal(ceilBuilt.prompt.toLowerCase().includes(forbidden), false, `ceiling pitched leaked ${forbidden}`);
    assert.equal(floorBuilt.prompt.toLowerCase().includes(forbidden), false, `floor pitched leaked ${forbidden}`);
  }
  assert.ok(ceilBuilt.prompt.startsWith("human-eye upward architectural interior photography"));
  assert.ok(floorBuilt.prompt.startsWith("human-eye downward architectural interior photography"));
  assert.ok(ceilBuilt.negativePrompt.includes("dark grey box"));
  assert.ok(floorBuilt.negativePrompt.includes("flat featureless solid beige fill"));
});

async function startMockVideoMcpEnv(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const davRoot = join(dir, "dav");
  mkdirSync(join(davRoot, "outputs", "mock"), { recursive: true });
  const davSockPath = join(dir, "dav.sock");
  const mockDav = createHttpServer((req, res) => {
    const cleanPath = decodeURIComponent((req.url || "/").split("?")[0]).replace(/^\/+/, "");
    const target = join(davRoot, cleanPath);
    if (req.method === "MKCOL") { mkdirSync(target, { recursive: true }); res.writeHead(201).end(); return; }
    if (req.method === "PUT") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const buf = Buffer.concat(chunks);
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
  await new Promise((r) => mockDav.listen(davSockPath, r));

  const callsFile = join(dir, "vmcp-calls.jsonl");
  writeFileSync(callsFile, "", "utf8");

  const mockScript = join(dir, "mock-vmcp.mjs");
  writeFileSync(
    mockScript,
    `#!/usr/bin/env node
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const rl = createInterface({ input: process.stdin });
const davRoot = ${JSON.stringify(davRoot)};
const callsFile = ${JSON.stringify(callsFile)};
let seq = 0;
const jobs = new Map();

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock-vmcp-pano", version: "1.0" } } }) + "\\n");
    return;
  }
  if (msg.method === "notifications/initialized") return;
  if (msg.method === "tools/call") {
    const { name, arguments: body } = msg.params;
    if (name === "vgpumcp_cache_provision") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { dav_path: "" } } } }) + "\\n");
      return;
    }
    if (name === "video_job_create") {
      appendFileSync(callsFile, JSON.stringify(body) + "\\n");
      seq += 1;
      const jobId = "vmcp_pano_" + seq;
      const refRel = String(body.reference_images?.[0] || "").replace(/^\\/+/, "");
      const maskRel = String(body.mask_image || "").replace(/^\\/+/, "");
      jobs.set(jobId, { refPath: join(davRoot, refRel), maskPath: maskRel ? join(davRoot, maskRel) : null, prompt: body.clips?.[0]?.prompt || body.prompt || "" });
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_OK", data: { job_id: jobId } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_request") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { request_id: "req_" + seq, disclosure: { account_id: "acct_pano_1" } } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_grant") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { token: "tok_" + seq } } } }) + "\\n");
      return;
    }
    if (name === "video_job_run") {
      const job = jobs.get(body.job_id);
      const outDir = join(davRoot, "outputs", body.job_id);
      mkdirSync(outDir, { recursive: true });
      const outPath = join(outDir, "clip_1.png");
      spawnSync("python3", ["-c", \`
import sys, numpy as np
from PIL import Image
im = np.asarray(Image.open(sys.argv[1]).convert("RGB"), dtype=np.float32)
h, w = im.shape[:2]
mask = np.asarray(Image.open(sys.argv[2]).convert("L")) >= 128 if len(sys.argv) > 2 and sys.argv[2] else np.ones((h, w), dtype=bool)
prompt = sys.argv[3].lower() if len(sys.argv) > 3 else ""
xs = np.linspace(-1.0, 1.0, w, dtype=np.float32)
ys = np.linspace(-1.0, 1.0, h, dtype=np.float32)
gx, gy = np.meshgrid(xs, ys)
if "upper walls and ceiling" in prompt:
    paint = np.stack([228 - 12*(gx*gx+gy*gy) + 12*np.sin(gx*4), 220 - 12*(gx*gx+gy*gy), 208 - 10*(gx*gx+gy*gy)], axis=-1)
elif "lower walls and floor" in prompt:
    paint = np.stack([166 + 10*(gx*gx+gy*gy) + 14*np.sin(gy*10), 138 + 8*(gx*gx+gy*gy), 110 + 6*(gx*gx+gy*gy)], axis=-1)
else:
    paint = np.stack([195 + 22*np.sin(gx*3.14159), 188 + 16*np.cos(gx*3.14159), 178 + 14*np.sin(gy*3.14159)], axis=-1)
out = im.copy()
out[mask] = paint[mask]
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB").save(sys.argv[4], format="PNG")
\`, job.refPath, job.maskPath || "", job.prompt, outPath]);
      const bytes = readFileSync(outPath);
      job.outSha = createHash("sha256").update(bytes).digest("hex");
      job.outRel = "outputs/" + body.job_id + "/clip_1.png";
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } } } }) + "\\n");
      return;
    }
    if (name === "video_job_status") {
      const job = jobs.get(body.job_id);
      process.stdout.write(JSON.stringify({
        jsonrpc: "2.0", id: msg.id,
        result: {
          structuredContent: {
            status: "ok", code: "VMCP_OK",
            data: {
              final: true,
              actual_shape: "L4",
              gpu_hardware: { devices: [{ name: "NVIDIA L4", vram_total_mib: 23034 }] },
              result: {
                status: "ok", code: "VMCP_OK",
                data: {
                  account_id: "acct_pano_1",
                  clips: [{ index: 1, status: "ok", sha256: job.outSha, path: job.outRel }],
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
`,
    "utf8",
  );
  chmodSync(mockScript, 0o755);

  return {
    davSockPath,
    callsFile,
    mockScript,
    readCalls: () => readFileSync(callsFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)),
    close: () => new Promise((resolve) => mockDav.close(resolve)),
  };
}

function startApi(name, extraEnv) {
  const probe = createHttpServer();
  return new Promise((resolveReady) => {
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(async () => {
        const dataDir = join(scratchRoot, name);
        mkdirSync(dataDir, { recursive: true });
        const adminEmail = `pano_admin_${name}@example.com`;
        const child = spawn(process.execPath, ["server.mjs"], {
          cwd: __dirname,
          env: {
            ...process.env,
            TMPDIR: scratchRoot,
            AI_IMAGE_PROVIDER: "vgpumcp",
            STYLEMATCH_ORIG_COMFY_PARITY: "true",
            COMFYUI_URL: "http://127.0.0.1:9",
            GOOGLE_GENAI_API_KEY: "",
            VGPU_CLIENT_SERVER: "",
            VGPU_TXT2IMG_CREDENTIALS_JSON: "",
            STYLEMATCH_VIDEOMCP_RUN_ENABLED: "true",
            PANO360_POLE_STAGGER_MS: "0",
            ISAFE_API_PORT: String(port),
            ISAFE_DB_PATH: join(dataDir, "api.db"),
            ISAFE_DATA_DIR: dataDir,
            ISAFE_LOCAL_TOKEN: `pano-tok-${name}`,
            AUTH_SECRET: `pano-secret-${name}`,
            STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
            STYLEMATCH_ADMIN_EMAILS: adminEmail,
            STYLEMATCH_POINTS_ENFORCED: "true",
            STYLEMATCH_SIGNUP_BONUS_POINTS: "100",
            STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0",
            SMTP_HOST: "",
            STRIPE_SECRET_KEY: "",
            ...extraEnv,
          },
          stdio: ["ignore", "pipe", "pipe"],
        });
        let srvStderr = "";
        child.stderr.on("data", (chunk) => { srvStderr += chunk.toString("utf8"); });
        child.on("exit", (code) => {
          if (code !== null && code !== 0) {
            console.error(`[startApi:${name}] exited code=${code}: ${srvStderr.slice(-1500)}`);
          }
        });
        const origin = `http://127.0.0.1:${port}`;
        const call = async (path, { token, method = "GET", body, idem } = {}) => {
          const res = await fetch(`${origin}${path}`, {
            method,
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              ...(idem ? { "Idempotency-Key": idem } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
          });
          const type = res.headers.get("content-type") || "";
          return { status: res.status, data: type.startsWith("application/json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
        };
        for (let i = 0; i < 100; i += 1) {
          try { if ((await fetch(`${origin}/api/v1/health`)).ok) break; } catch { /* boot */ }
          await new Promise((r) => setTimeout(r, 100));
        }
        const register = async (email) => {
          const reg = await call("/api/v1/auth/register", { method: "POST", body: { email, password: "PanoTest123!", name: email.split("@")[0] } });
          assert.equal(reg.status, 201, JSON.stringify(reg.data));
          const ok = await call("/api/v1/auth/verify-email", { method: "POST", token: reg.data.token, body: { code: reg.data.dev_code, email } });
          assert.equal(ok.status, 200, JSON.stringify(ok.data));
          return { token: ok.data.token || reg.data.token, userId: ok.data.user.user_id };
        };
        resolveReady({ child, call, register, adminEmail });
      });
    });
  });
}

async function waitTask(call, token, taskId) {
  for (let i = 0; i < 600; i += 1) {
    const res = await call(`/api/v1/ai/image-tasks/${taskId}`, { token });
    const task = res.data?.task;
    if (task && !["queued", "running"].includes(task.status)) return task;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${taskId}`);
}

test("Route orchestration V2: adaptive Stage1 skip (8 views), narrow-FOV Stage1 fallback (9 views), AdminOutputs dedup, rollback", async () => {
  const dir = join(scratchRoot, "route-test");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const inputsAligned = makeRoomDirections(join(dir, "aligned"), [640, 480]);
  const dirUrlsAligned = ["front", "right", "back", "left"].map(
    (d) => `data:image/png;base64,${readFileSync(inputsAligned[d]).toString("base64")}`,
  );
  const makePanoBody = (urls, hfov = 100) => ({
    prompt: "Warm Scandinavian living room, oak floor, recessed lighting",
    output_type: "equirectangular_2_1",
    width: 1536,
    height: 768,
    seed: 4242,
    source_media_urls: urls,
    source_content: {
      panorama_capture: {
        input_mode: "four_direction_photos",
        shared_center_confirmed: true,
        horizontal_fov_degrees: hfov,
        ordered_sources: [
          { id: "front", media_url: urls[0] },
          { id: "right", media_url: urls[1] },
          { id: "back", media_url: urls[2] },
          { id: "left", media_url: urls[3] },
        ],
      },
    },
  });

  // --- Mode 1: PANO360_CUBEMAP_POLES enabled (human_eye_pitched_v2) ---
  const vmcpOn = await startMockVideoMcpEnv(join(dir, "vmcp-on"));
  const apiOn = await startApi("on", {
    VIDEOMCP_COMMAND: JSON.stringify([process.execPath, vmcpOn.mockScript]),
    STYLEMATCH_VGPUMCP_DAV_SOCKET: vmcpOn.davSockPath,
    VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin",
  });
  try {
    const health = await apiOn.call("/api/v1/ai/health");
    assert.equal(health.status, 200);
    assert.deepEqual(health.data.pano360_cubemap_poles?.enabled, true);
    assert.equal(health.data.pano360_cubemap_poles?.mode, "human_eye_pitched_v2");

    const admin = await apiOn.register(apiOn.adminEmail);
    const member = await apiOn.register(`pano_m_${Date.now()}@example.com`);

    // 1a. Aligned 4-dir (hfov=100) -> Stage 1 skipped -> 8 pitched calls
    const createdAligned = await apiOn.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "pano-v2-aligned-1",
      body: makePanoBody(dirUrlsAligned, 100),
    });
    assert.equal(createdAligned.status, 202, JSON.stringify(createdAligned.data));
    const taskAligned = await waitTask(apiOn.call, member.token, createdAligned.data.task.ai_task_id);
    assert.equal(taskAligned.status, "completed", JSON.stringify(taskAligned));
    assert.equal(taskAligned.provider_metadata?.pano360_mode, "human_eye_pitched_v2");
    assert.equal(taskAligned.provider_metadata?.stage1_skipped, true);
    assert.equal(taskAligned.provider_metadata?.horizontal_gap_ratio, 0);
    assert.ok(taskAligned.provider_metadata?.y0_std < 2.0, `y0_std=${taskAligned.provider_metadata?.y0_std}`);
    assert.ok(taskAligned.provider_metadata?.y_last_std < 2.0, `y_last_std=${taskAligned.provider_metadata?.y_last_std}`);

    const callsAfterAligned = vmcpOn.readCalls();
    assert.equal(callsAfterAligned.length, 8, `expected 8 pitched calls when Stage 1 skipped, got ${callsAfterAligned.length}`);
    assert.ok(callsAfterAligned.every((c) => c.backend === "sdxl-inpaint-colab" && !Object.hasOwn(c.render || {}, "width") && !Object.hasOwn(c.render || {}, "height") && c.render?.inpaint_mode === "latent_noise_mask" && c.clips?.[0]?.denoise === 0.9));
    assert.ok(callsAfterAligned.every((c) => !String(c.clips?.[0]?.prompt || "").toLowerCase().includes("living room")), "pitched prompts must not leak room-type nouns");

    // 1b. Narrow FOV (hfov=80) -> horizontal gap exists -> Stage 1 runs + 8 pitched = 9 calls
    const createdGap = await apiOn.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "pano-v2-gap-1",
      body: makePanoBody(dirUrlsAligned, 80),
    });
    assert.equal(createdGap.status, 202, JSON.stringify(createdGap.data));
    const taskGap = await waitTask(apiOn.call, member.token, createdGap.data.task.ai_task_id);
    assert.equal(taskGap.status, "completed", JSON.stringify(taskGap));
    assert.equal(taskGap.provider_metadata?.stage1_skipped, false);
    assert.ok(taskGap.provider_metadata?.horizontal_gap_ratio > 0);
    const callsTotal = vmcpOn.readCalls();
    assert.equal(callsTotal.length, 17, `expected 8 + 9 = 17 calls total, got ${callsTotal.length}`);
    assert.equal(callsTotal[8].clips?.[0]?.denoise, 1.0, "Stage 1 horizontal_roll uses denoise 1.0");

    // AdminOutputs must collapse all stage renders into 1 row per ai_image_tasks task
    const adminOut = await apiOn.call("/api/v1/admin/outputs?limit=20", { token: admin.token });
    assert.equal(adminOut.status, 200);
    assert.equal(adminOut.data.items.filter((it) => it.id === taskAligned.ai_task_id).length, 1);
    assert.equal(adminOut.data.items.filter((it) => it.id === taskGap.ai_task_id).length, 1);
  } finally {
    apiOn.child.kill("SIGTERM");
    await vmcpOn.close();
  }

  // --- Mode 2: PANO360_CUBEMAP_POLES=0 instant rollback ---
  const vmcpOff = await startMockVideoMcpEnv(join(dir, "vmcp-off"));
  const apiOff = await startApi("off", {
    VIDEOMCP_COMMAND: JSON.stringify([process.execPath, vmcpOff.mockScript]),
    STYLEMATCH_VGPUMCP_DAV_SOCKET: vmcpOff.davSockPath,
    VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin",
    PANO360_CUBEMAP_POLES: "0",
  });
  try {
    const health = await apiOff.call("/api/v1/ai/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.pano360_cubemap_poles?.enabled, false);
    assert.equal(health.data.pano360_cubemap_poles?.mode, "legacy_erp_v1");

    const member = await apiOff.register(`pano_m_off_${Date.now()}@example.com`);
    const created = await apiOff.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "pano-cubemap-off-1",
      body: makePanoBody(dirUrlsAligned, 100),
    });
    assert.equal(created.status, 202, JSON.stringify(created.data));
    const task = await waitTask(apiOff.call, member.token, created.data.task.ai_task_id);
    assert.equal(task.status, "completed", JSON.stringify(task));
    assert.equal(task.provider_metadata?.pano360_mode, "legacy_erp_v1");
    assert.equal(vmcpOff.readCalls().length, 1, "rollback mode must run single-pass ERP");
  } finally {
    apiOff.child.kill("SIGTERM");
    await vmcpOff.close();
  }
});
