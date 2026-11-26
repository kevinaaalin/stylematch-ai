import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildPano360PolePrompts } from "./modules/pipelines/pano360-cubemap-pipeline.mjs";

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

function makeRoomDirections(dir, size = [640, 480]) {
  const [w, h] = size;
  const out = runPy(
    `
import json, os, numpy as np
from PIL import Image
out_dir = os.environ["OUT_DIR"]
w, h = int(os.environ["W"]), int(os.environ["H"])
colors = {
    "front": (212, 194, 174),
    "right": (184, 206, 188),
    "back":  (176, 188, 214),
    "left":  (218, 198, 168),
}
paths = {}
for name, base in colors.items():
    arr = np.zeros((h, w, 3), dtype=np.uint8)
    arr[:h//4] = np.clip(np.array(base) * 1.12, 0, 255)
    arr[h//4:3*h//4] = np.array(base)
    arr[3*h//4:] = np.clip(np.array(base) * 0.72, 0, 255)
    # Distinct architectural vertical accent in center of each wall
    arr[h//3:2*h//3, w//2-30:w//2+30] = [68, 86, 118]
    p = os.path.join(out_dir, f"{name}.png")
    Image.fromarray(arr, mode="RGB").save(p, format="PNG")
    paths[name] = p
print(json.dumps(paths))
`,
    { OUT_DIR: dir, W: String(w), H: String(h) },
  );
  return JSON.parse(out);
}

test("Option A geometric round-trip: 4dir -> roll -> unroll+poles -> compose produces seamless poles & wrap", () => {
  const workDir = join(scratchRoot, "geom-roundtrip");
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
  assert.ok(fourDirRes.valid_mask && existsSync(validMask));

  // Stage 1a: prepare-horizontal-roll
  const rolledErp = join(workDir, "erp-rolled.png");
  const rolledMask = join(workDir, "erp-rolled-mask.png");
  const rollManifest = join(workDir, "roll-manifest.json");
  const rollRes = runPanoScript("pano360_polar_cubemap.py", [
    "prepare-horizontal-roll",
    "--erp", draftErp,
    "--seam-mask", seamMask,
    "--valid-mask", validMask,
    "--output", rolledErp,
    "--mask-output", rolledMask,
    "--manifest-output", rollManifest,
  ]);
  assert.equal(rollRes.width, 1536);
  assert.equal(rollRes.height, 768);
  assert.equal(rollRes.roll_shift_px, 768);
  // Horizontal-band-only mask must be strictly smaller than legacy 62.9% full-pole mask
  assert.ok(rollRes.mask_coverage_ratio >= 0.01 && rollRes.mask_coverage_ratio < 0.25, `unexpected stage1 mask coverage: ${rollRes.mask_coverage_ratio}`);
  // Stage 1 rolled mask must keep x=0|W-1 (Front 0° center) unmasked when Front is valid to prevent non-circular edge cuts
  runPy(
    `
import os, numpy as np
from PIL import Image
rm = np.asarray(Image.open(os.environ["RMASK"]).convert("L")) >= 128
assert not rm[:, :16].any() and not rm[:, -16:].any(), "Stage 1 rolled mask must not cross Front (x=0|W-1) edge"
assert not rm[:, 768].any(), "Stage 1 rolled mask must not slice valid Back (x=W//2) center"
`,
    { RMASK: rolledMask },
  );

  // Stage 1b: simulate SDXL Stage 1 horizontal inpaint + unroll-and-extract-poles
  const stage1After = join(workDir, "erp-stage1-after.png");
  runPy(
    `
import os, numpy as np
from PIL import Image
rgb = np.asarray(Image.open(os.environ["ROLLED"]).convert("RGB"), dtype=np.float32)
mask = np.asarray(Image.open(os.environ["RMASK"]).convert("L")) >= 128
# Smooth horizontal tint variation in masked collar/seams to verify feathering & known preservation
xs = np.linspace(0, 2*np.pi, rgb.shape[1], dtype=np.float32)[None, :]
ys = np.linspace(0, np.pi, rgb.shape[0], dtype=np.float32)[:, None]
synth = np.stack([
    190 + 15*np.sin(xs) + 10*np.cos(ys),
    185 + 12*np.cos(xs) + 10*np.cos(ys),
    178 + 10*np.sin(xs+ys),
], axis=-1)
out = rgb.copy()
out[mask] = synth[mask]
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB").save(os.environ["OUT"], format="PNG")
`,
    { ROLLED: rolledErp, RMASK: rolledMask, OUT: stage1After },
  );

  const unrolledErp = join(workDir, "erp-unrolled.png");
  const knownMask = join(workDir, "erp-known-mask.png");
  const zenithFace = join(workDir, "zenith-face.png");
  const zenithMask = join(workDir, "zenith-mask.png");
  const nadirFace = join(workDir, "nadir-face.png");
  const nadirMask = join(workDir, "nadir-mask.png");
  const polesManifest = join(workDir, "poles-manifest.json");
  const unrollRes = runPanoScript("pano360_polar_cubemap.py", [
    "unroll-and-extract-poles",
    "--inpainted-erp", stage1After,
    "--draft-erp", draftErp,
    "--seam-mask", seamMask,
    "--valid-mask", validMask,
    "--rolled-mask", rolledMask,
    "--unrolled-output", unrolledErp,
    "--known-mask-output", knownMask,
    "--zenith-face", zenithFace,
    "--zenith-mask", zenithMask,
    "--nadir-face", nadirFace,
    "--nadir-mask", nadirMask,
    "--manifest-output", polesManifest,
    "--face-size", "1024",
    "--face-fov", "124",
  ]);
  assert.equal(unrollRes.face_size, 1024);
  assert.equal(unrollRes.face_fov_degrees, 124);
  assert.ok(unrollRes.zenith_mask_coverage_ratio >= 0.05 && unrollRes.zenith_mask_coverage_ratio <= 0.70, `unexpected zenith coverage: ${unrollRes.zenith_mask_coverage_ratio}`);
  assert.ok(unrollRes.nadir_mask_coverage_ratio >= 0.05 && unrollRes.nadir_mask_coverage_ratio <= 0.70, `unexpected nadir coverage: ${unrollRes.nadir_mask_coverage_ratio}`);

  // Stage 2: simulate realistic architectural ceiling (with recessed light ring) & hardwood floor in 1024x1024 rectilinear faces
  const zenithAfter = join(workDir, "zenith-after.png");
  const nadirAfter = join(workDir, "nadir-after.png");
  runPy(
    `
import os, numpy as np
from PIL import Image
for src_k, mask_k, dst_k, mode in [("ZF", "ZM", "ZA", "zenith"), ("NF", "NM", "NA", "nadir")]:
    arr = np.asarray(Image.open(os.environ[src_k]).convert("RGB"), dtype=np.float32)
    m = np.asarray(Image.open(os.environ[mask_k]).convert("L")) >= 128
    # Verify radial inward fill has zero harsh barcode streaks (center 64x64 patch is smooth per channel)
    c_patch = arr[480:544, 480:544]
    c_std = float(c_patch.std(axis=(0, 1)).max())
    assert c_std < 2.0, f"{mode} center patch per-channel std too high: {c_std}"
    xs = np.linspace(-1.0, 1.0, 1024, dtype=np.float32)
    gx, gy = np.meshgrid(xs, xs)
    r2 = gx*gx + gy*gy
    if mode == "zenith":
        # Continuous plaster ceiling with subtle centered warm gradient + gentle texture (+ VAE exposure bias test)
        paint = np.stack([232 - 14*r2 + 2*np.sin(gx*6), 226 - 14*r2 + 2*np.cos(gy*6), 218 - 12*r2], axis=-1)
    else:
        # Continuous oak floor planks running along one axis
        plank = 4.0 * np.sin(gy * 36.0)
        paint = np.stack([168 + 8*r2 + plank, 138 + 6*r2 + plank*0.8, 108 + 5*r2 + plank*0.6], axis=-1)
    arr[m] = paint[m]
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB").save(os.environ[dst_k], format="PNG")
`,
    { ZF: zenithFace, ZM: zenithMask, ZA: zenithAfter, NF: nadirFace, NM: nadirMask, NA: nadirAfter },
  );

  // Stage 3: compose-poles
  const finalErp = join(workDir, "final-erp.png");
  const metricsPath = join(workDir, "compose-metrics.json");
  const metrics = runPanoScript("pano360_polar_cubemap.py", [
    "compose-poles",
    "--unrolled-erp", unrolledErp,
    "--zenith-after", zenithAfter,
    "--nadir-after", nadirAfter,
    "--known-mask", knownMask,
    "--valid-mask", validMask,
    "--seam-mask", seamMask,
    "--draft-erp", draftErp,
    "--output", finalErp,
    "--metrics-output", metricsPath,
    "--face-fov", "124",
  ]);

  assert.equal(metrics.width, 1536);
  assert.equal(metrics.height, 768);
  assert.ok(metrics.y0_std < 2.0, `y=0 RGB std must be < 2.0, got ${metrics.y0_std}`);
  assert.ok(metrics.y_last_std < 2.0, `y=767 RGB std must be < 2.0, got ${metrics.y_last_std}`);
  assert.ok(metrics.wrap_seam_mae < 3.0, `wrap seam MAE must be < 3.0, got ${metrics.wrap_seam_mae}`);
  assert.ok(metrics.known_preserved_mae < 0.5, `known band must be preserved, got MAE=${metrics.known_preserved_mae}`);
  // Verify Front (0°) center (x=767|768) has zero Stage-1 unroll vertical cut
  runPy(
    `
import os, numpy as np
from PIL import Image
arr = np.asarray(Image.open(os.environ["FINAL"]).convert("RGB"), dtype=np.float32)
front_center_mae = float(np.abs(arr[:, 767, :] - arr[:, 768, :]).mean())
assert front_center_mae < 2.0, f"Front 0° center (x=767|768) seam MAE too high: {front_center_mae}"
`,
    { FINAL: finalErp },
  );
  console.log("Option A geometric round-trip metrics:", JSON.stringify(metrics));
});

test("buildPano360PolePrompts isolates horizontal room/furniture/window/garden nouns from zenith & nadir prompts", () => {
  const userPrompt = "FRESH-20261126-PANO360 — Modern Milanese Travertine Kitchen & Dining Atrium 360° panoramic interior, warm honed beige travertine island, fluted walnut cabinets, arched brass pendant over oval marble dining table, skylight oak beams, bronze-framed garden windows, seamless warm terrazzo floor, seamless continuous ceiling";
  const built = buildPano360PolePrompts({ userPrompt, baseNegativePrompt: "low quality, watermark" });
  for (const forbidden of ["island", "cabinets", "dining", "table", "pendant", "skylight", "garden", "windows", "kitchen", "atrium", "milanese"]) {
    assert.equal(built.zenithPrompt.toLowerCase().includes(forbidden), false, `zenithPrompt leaked "${forbidden}": ${built.zenithPrompt}`);
    assert.equal(built.nadirPrompt.toLowerCase().includes(forbidden), false, `nadirPrompt leaked "${forbidden}": ${built.nadirPrompt}`);
  }
  assert.ok(built.zenithPrompt.startsWith("pure orthogonal looking-straight-up zenith ceiling view, seamless flat architectural ceiling viewed from straight below"));
  assert.ok(built.nadirPrompt.startsWith("pure orthogonal looking-straight-down nadir floor view, seamless architectural floor viewed from straight above"));
  for (const negTerm of ["island", "cabinets", "windows", "trees", "garden", "horizon", "upright perspective", "walls"]) {
    assert.ok(built.zenithNegative.includes(negTerm), `zenithNegative missing "${negTerm}"`);
    assert.ok(built.nadirNegative.includes(negTerm), `nadirNegative missing "${negTerm}"`);
  }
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
    if (msg.method === "tools/call" && name === "video_consent_grant") {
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
if "ceiling viewed from straight below" in prompt:
    paint = np.stack([234 - 10*(gx*gx+gy*gy), 228 - 10*(gx*gx+gy*gy), 220 - 8*(gx*gx+gy*gy)], axis=-1)
elif "floor viewed from straight above" in prompt:
    paint = np.stack([166 + 8*(gx*gx+gy*gy), 138 + 6*(gx*gx+gy*gy), 110 + 5*(gx*gx+gy*gy)], axis=-1)
else:
    paint = np.stack([195 + 18*np.sin(gx*3.14159), 188 + 14*np.cos(gx*3.14159), 178 + 12*np.sin(gy*3.14159)], axis=-1)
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
            STYLEMATCH_SIGNUP_BONUS_POINTS: "50",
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
  for (let i = 0; i < 150; i += 1) {
    const res = await call(`/api/v1/ai/image-tasks/${taskId}`, { token });
    const task = res.data?.task;
    if (task && !["queued", "running"].includes(task.status)) return task;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${taskId}`);
}

test("Route orchestration: 3-stage cubemap poles pipeline + AdminOutputs dedup + PANO360_CUBEMAP_POLES=0 rollback", async () => {
  const dir = join(scratchRoot, "route-test");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const inputs = makeRoomDirections(dir, [640, 480]);
  const dirUrls = ["front", "right", "back", "left"].map(
    (d) => `data:image/png;base64,${readFileSync(inputs[d]).toString("base64")}`,
  );
  const panoBody = {
    prompt: "Warm Scandinavian living room, oak floor, recessed lighting",
    output_type: "equirectangular_2_1",
    width: 1536,
    height: 768,
    seed: 4242,
    source_media_urls: dirUrls,
    source_content: {
      panorama_capture: {
        input_mode: "four_direction_photos",
        shared_center_confirmed: true,
        horizontal_fov_degrees: 100,
        ordered_sources: [
          { id: "front", media_url: dirUrls[0] },
          { id: "right", media_url: dirUrls[1] },
          { id: "back", media_url: dirUrls[2] },
          { id: "left", media_url: dirUrls[3] },
        ],
      },
    },
  };

  // --- Mode 1: PANO360_CUBEMAP_POLES enabled (default) ---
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
    assert.equal(health.data.pano360_cubemap_poles?.mode, "cubemap_poles_v1");

    const admin = await apiOn.register(apiOn.adminEmail);
    const member = await apiOn.register(`pano_m_${Date.now()}@example.com`);
    const created = await apiOn.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "pano-cubemap-on-1",
      body: panoBody,
    });
    assert.equal(created.status, 202, JSON.stringify(created.data));
    const task = await waitTask(apiOn.call, member.token, created.data.task.ai_task_id);
    assert.equal(task.status, "completed", JSON.stringify(task));
    assert.equal(task.width, 1536);
    assert.equal(task.height, 768);
    assert.equal(task.provider_metadata?.pano360_mode, "cubemap_poles_v1");
    assert.ok(task.provider_metadata?.render_id, "primary render_id must be persisted");
    assert.ok(task.provider_metadata?.job_id, "primary job_id must be persisted");
    assert.ok(task.provider_metadata?.y0_std < 2.0, `y0_std=${task.provider_metadata?.y0_std}`);
    assert.ok(task.provider_metadata?.y_last_std < 2.0, `y_last_std=${task.provider_metadata?.y_last_std}`);
    assert.ok(task.provider_metadata?.wrap_seam_mae < 3.0, `wrap_seam_mae=${task.provider_metadata?.wrap_seam_mae}`);

    const calls = vmcpOn.readCalls();
    assert.equal(calls.length, 3, `expected 3 sdxl-inpaint-colab calls (stage1 + zenith + nadir), got ${calls.length}`);
    assert.equal(calls[0].backend, "sdxl-inpaint-colab");
    assert.equal(calls[0].render?.steps, 28);
    assert.equal(calls[0].render?.cfg, 6.5);
    assert.equal(calls[0].clips?.[0]?.denoise, 1.0);

    const poleCalls = calls.slice(1);
    assert.ok(poleCalls.every((c) => c.backend === "sdxl-inpaint-colab" && !Object.hasOwn(c.render || {}, "width") && !Object.hasOwn(c.render || {}, "height") && c.render?.steps === 26 && c.render?.cfg === 6.5 && c.clips?.[0]?.denoise === 1.0));
    assert.ok(poleCalls.some((c) => String(c.clips?.[0]?.prompt || "").includes("seamless flat architectural ceiling viewed from straight below")));
    assert.ok(poleCalls.some((c) => String(c.clips?.[0]?.prompt || "").includes("seamless architectural floor viewed from straight above")));
    assert.ok(poleCalls.every((c) => !String(c.clips?.[0]?.prompt || "").toLowerCase().includes("living room")), "pole prompts must not leak room-type nouns");

    // AdminOutputs must collapse the 3 underlying render jobs into 1 ai_image_tasks row
    const adminOut = await apiOn.call("/api/v1/admin/outputs?limit=20", { token: admin.token });
    assert.equal(adminOut.status, 200);
    assert.equal(adminOut.data.items.length, 1, `AdminOutputs should collapse all 3 renders into 1 row, got ${adminOut.data.items.length}`);
    assert.equal(adminOut.data.items[0].id, task.ai_task_id);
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
      body: panoBody,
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
