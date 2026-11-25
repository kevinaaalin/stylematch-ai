import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildFloorplanComfyLockJobSpec, prepareFloorplanObjectLock } from "./floorplan-object-lock-harness.mjs";
import { executeFloorplanComfyLockJob } from "./modules/pipelines/restyle-render-service.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-fp-comfy-lock-route-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

test.after(() => {
  rmSync(scratchRoot, { recursive: true, force: true });
});

function runPy(code, envArgs = {}) {
  const res = spawnSync("python3", ["-c", code], {
    encoding: "utf8",
    env: { ...process.env, ...envArgs },
  });
  assert.equal(res.status, 0, `python3 helper failed: ${res.stderr}`);
  return res.stdout.trim();
}

function createSyntheticCadPng(outPath) {
  runPy(
    `
import os
from PIL import Image, ImageDraw
img = Image.new("RGB", (1400, 1100), (255, 255, 255))
d = ImageDraw.Draw(img)
d.rectangle([100, 100, 860, 980], outline=(0, 0, 0), width=10)
d.line([100, 520, 860, 520], fill=(0, 0, 0), width=8)
d.line([480, 100, 480, 980], fill=(0, 0, 0), width=8)
d.rectangle([150, 160, 400, 340], outline=(0, 0, 0), width=4)
d.rectangle([540, 160, 800, 260], outline=(0, 0, 0), width=4)
d.rectangle([180, 660, 380, 820], outline=(0, 0, 0), width=4)
d.rectangle([550, 630, 800, 740], outline=(0, 0, 0), width=4)
d.rectangle([600, 800, 750, 890], outline=(0, 0, 0), width=4)
# Right title block
d.rectangle([1080, 80, 1340, 1020], outline=(0, 0, 0), width=5)
d.rectangle([1120, 140, 1300, 190], fill=(0, 0, 0))
img.save(os.environ["OUT"], format="PNG")
`,
    { OUT: outPath },
  );
}

function makeColoredRenderFromCleanPlan(cleanPlanPath, outPath) {
  runPy(
    `
import os
import numpy as np
from PIL import Image, ImageDraw
clean = np.asarray(Image.open(os.environ["CLEAN"]).convert("L"))
h, w = clean.shape
ink = clean < 180
img = Image.new("RGB", (w, h), (244, 240, 232))
d = ImageDraw.Draw(img)
d.rectangle([30, 30, w // 2, h // 2], fill=(214, 182, 138))
d.rectangle([w // 2, 30, w - 30, h // 2], fill=(202, 196, 184))
d.rectangle([30, h // 2, w // 2, h - 30], fill=(224, 194, 152))
d.rectangle([w // 2, h // 2, w - 30, h - 30], fill=(216, 186, 146))
arr = np.asarray(img).copy()
arr[ink] = np.array([45, 43, 40], dtype=np.uint8)
Image.fromarray(arr, mode="RGB").save(os.environ["OUT"], format="PNG")
`,
    { CLEAN: cleanPlanPath, OUT: outPath },
  );
}

function makeFlatGrayPng(width, height, outPath) {
  runPy(
    `
import os
from PIL import Image
Image.new("RGB", (int(os.environ["W"]), int(os.environ["H"])), (128, 128, 128)).save(os.environ["OUT"], format="PNG")
`,
    { W: String(width), H: String(height), OUT: outPath },
  );
}

async function startFakeVertex(pngBytes) {
  const requests = [];
  const server = createHttpServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    requests.push({ url: req.url, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "image/png", data: pngBytes.toString("base64") } }] } }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 200, totalTokenCount: 300 },
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, requests, origin: `http://127.0.0.1:${server.address().port}` };
}

async function startMockVideoMcpEnv(dir, { initialMode = "pass" } = {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const davRoot = join(dir, "dav");
  mkdirSync(join(davRoot, "outputs", "mock"), { recursive: true });
  const davSockPath = join(dir, "dav.sock");
  const davUploads = {};
  const mockDav = createHttpServer((req, res) => {
    const cleanPath = decodeURIComponent((req.url || "/").split("?")[0]).replace(/^\/+/, "");
    const target = join(davRoot, cleanPath);
    if (req.method === "MKCOL") { mkdirSync(target, { recursive: true }); res.writeHead(201).end(); return; }
    if (req.method === "PUT") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const buf = Buffer.concat(chunks);
        davUploads[cleanPath] = buf;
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

  const modeFile = join(dir, "mode.txt");
  writeFileSync(modeFile, initialMode, "utf8");
  const callsFile = join(dir, "vmcp-calls.jsonl");
  writeFileSync(callsFile, "", "utf8");

  const mockScript = join(dir, "mock-vmcp.mjs");
  writeFileSync(
    mockScript,
    `#!/usr/bin/env node
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const rl = createInterface({ input: process.stdin });
const davRoot = ${JSON.stringify(davRoot)};
const modeFile = ${JSON.stringify(modeFile)};
const callsFile = ${JSON.stringify(callsFile)};
let seq = 0;
let jobs = new Map();

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock-vmcp-fp", version: "1.0" } } }) + "\\n");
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
      appendFileSync(callsFile, JSON.stringify(body) + "\\n");
      seq += 1;
      const jobId = "vmcp_fp_" + seq;
      const refRel = String(body.reference_images?.[0] || "").replace(/^\\/+/, "");
      jobs.set(jobId, { refPath: join(davRoot, refRel), mode });
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_OK", data: { job_id: jobId } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_request") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { request_id: "req_" + seq, disclosure: { account_id: "acct_hash_1" } } } } }) + "\\n");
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
      if (job.mode === "flat_gray") {
        spawnSync("python3", ["-c", "import sys; from PIL import Image; im=Image.open(sys.argv[1]); Image.new('RGB', im.size, (128,128,128)).save(sys.argv[2], format='PNG')", job.refPath, outPath]);
      } else if (job.mode === "uncolored_lineart") {
        copyFileSync(job.refPath, outPath);
      } else {
        spawnSync("python3", ["-c", \`
import sys, numpy as np
from PIL import Image, ImageDraw
clean = np.asarray(Image.open(sys.argv[1]).convert("L"))
h, w = clean.shape
ink = clean < 180
img = Image.new("RGB", (w, h), (244, 240, 232))
d = ImageDraw.Draw(img)
d.rectangle([24, 24, w // 2, h // 2], fill=(214, 182, 138))
d.rectangle([w // 2, 24, w - 24, h // 2], fill=(202, 196, 184))
d.rectangle([24, h // 2, w // 2, h - 24], fill=(224, 194, 152))
d.rectangle([w // 2, h // 2, w - 24, h - 24], fill=(216, 186, 146))
arr = np.asarray(img).copy()
arr[ink] = np.array([45, 43, 40], dtype=np.uint8)
Image.fromarray(arr, mode="RGB").save(sys.argv[2], format="PNG")
\`, job.refPath, outPath]);
      }
      const bytes = readFileSync(outPath);
      job.outSha = createHash("sha256").update(bytes).digest("hex");
      job.outRel = "outputs/" + body.job_id + "/clip_1.png";
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } } } }) + "\\n");
      return;
    }
    if (name === "video_job_status") {
      const job = jobs.get(body.job_id);
      if (job.mode === "settled_indeterminate") {
        process.stdout.write(JSON.stringify({
          jsonrpc: "2.0", id: msg.id,
          result: {
            structuredContent: {
              status: "ok", code: "VMCP_OK",
              data: {
                phase: "settled",
                final: true,
                outcome: "indeterminate",
                code: "VMCP_REMOTE_UNDECIDED",
                message: "colab runtime disconnected before receipt",
                actual_shape: "L4",
              },
            },
          },
        }) + "\\n");
        return;
      }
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
                  account_id: "acct_hash_1",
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
    davUploads,
    modeFile,
    callsFile,
    mockScript,
    setMode: (mode) => writeFileSync(modeFile, mode, "utf8"),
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
        const adminEmail = `fp_lock_admin_${name}@example.com`;
        const child = spawn(process.execPath, ["server.mjs"], {
          cwd: __dirname,
          env: {
            ...process.env,
            VERTEX_PROJECT_ID: "", VERTEX_PROJECT: "", VERTEX_ACCESS_TOKEN: "", VERTEX_SA_JSON: "", GOOGLE_APPLICATION_CREDENTIALS: "", VERTEX_USE_ADC: "", VERTEX_API_BASE_URL: "",
            FLOORPLAN_IMAGE_PROVIDER: "", FLOORPLAN_TOPDOWN_ENGINE: "", FLOORPLAN_GEMINI_API_KEY: "", GEMINI_API_KEY: "",
            AI_IMAGE_PROVIDER: "vgpumcp", COMFYUI_URL: "http://127.0.0.1:9", GOOGLE_GENAI_API_KEY: "",
            VGPU_CLIENT_SERVER: "", VGPU_TXT2IMG_CREDENTIALS_JSON: "", STYLEMATCH_VIDEOMCP_RUN_ENABLED: "false",
            VGPU_FLOORPLAN_LOCK_POLL_INTERVAL_MS: "10",
            ISAFE_API_PORT: String(port), ISAFE_DB_PATH: join(dataDir, "api.db"), ISAFE_DATA_DIR: dataDir, ISAFE_LOCAL_TOKEN: `fp-lock-${name}`,
            AUTH_SECRET: `fp-lock-secret-${name}`, STYLEMATCH_ALLOW_TEST_GOOGLE: "true", STYLEMATCH_ADMIN_EMAILS: adminEmail, STYLEMATCH_POINTS_ENFORCED: "true",
            STYLEMATCH_SIGNUP_BONUS_POINTS: "50", STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0", SMTP_HOST: "", STRIPE_SECRET_KEY: "",
            ...extraEnv,
          },
          stdio: "ignore",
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
          const reg = await call("/api/v1/auth/register", { method: "POST", body: { email, password: "FloorPlan123!", name: email.split("@")[0] } });
          assert.equal(reg.status, 201, JSON.stringify(reg.data));
          const ok = await call("/api/v1/auth/verify-email", { method: "POST", token: reg.data.token, body: { code: reg.data.dev_code, email } });
          assert.equal(ok.status, 200, JSON.stringify(ok.data));
          return { token: ok.data.token || reg.data.token, userId: reg.data.user.user_id };
        };
        resolveReady({ child, call, register, dataDir, adminEmail });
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
  throw new Error(`Timed out waiting for task ${taskId}`);
}

async function killChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const t = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} resolve(); }, 3000);
    child.once("exit", () => { clearTimeout(t); resolve(); });
  });
}

test("executeFloorplanComfyLockJob submits interior-restyle-colab contract, supports pre-S1 failover, and retrieves PNG", async () => {
  const dir = join(scratchRoot, "unit-exec");
  mkdirSync(dir, { recursive: true });
  const cadPath = join(dir, "cad.png");
  createSyntheticCadPng(cadPath);
  const manifest = prepareFloorplanObjectLock({ inputPath: cadPath, workDir: join(dir, "prep") });
  const jobSpec = buildFloorplanComfyLockJobSpec({ manifest, stylePrompt: "warm oak", seed: 77 });

  const outPngPath = join(dir, "mock-out.png");
  makeColoredRenderFromCleanPlan(manifest.artifacts.clean_plan, outPngPath);
  const outBytes = readFileSync(outPngPath);
  const outSha = createHash("sha256").update(outBytes).digest("hex");

  const toolCalls = [];
  const uploaded = {};
  const mockWebdav = {
    prefix: "",
    getDavPrefix() { return this.prefix; },
    setDavPrefix(p) { this.prefix = p; },
    async putInput(p, buf) { uploaded[p] = buf; return p; },
    async getOutput() { return outBytes; },
  };

  let createAttempts = 0;
  const result = await executeFloorplanComfyLockJob({
    jobSpec,
    taskId: "task_exec_1",
    workDir: join(dir, "run"),
    config: {
      runEnabled: true,
      accountPriority: ["acctA", "acctB"],
      maxAccountsPerJob: 1,
    },
    webdavClient: mockWebdav,
    pollIntervalMs: 5,
    runCommand: async (name, args, meta) => {
      toolCalls.push({ name, args, account: meta.account });
      if (name === "vgpumcp_cache_provision") return { status: "ok", data: { dav_path: "/dav/ws1/" } };
      if (name === "video_job_create") {
        createAttempts += 1;
        if (createAttempts === 1) {
          return { status: "error", code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE", message: "cooldown" };
        }
        return { status: "ok", code: "VMCP_OK", data: { job_id: "job_ok_2" } };
      }
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "req_2", disclosure: { account_id: "acctB_id" } } };
      if (name === "video_consent_grant") return { status: "ok", data: { token: "tok_2" } };
      if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
      if (name === "video_job_status") {
        return {
          status: "ok",
          code: "VMCP_OK",
          data: {
            final: true,
            result: {
              status: "ok",
              code: "VMCP_OK",
              data: {
                account_id: "acctB_id",
                clips: [{ index: 1, status: "ok", sha256: outSha, path: "outputs/job_ok_2/clip_1.png" }],
                spend: { status: "ok", code: "VMCP_OK", data: { spent_units: 1.25 } },
              },
            },
          },
        };
      }
      throw new Error(`Unexpected tool ${name}`);
    },
  });

  assert.equal(createAttempts, 2);
  assert.equal(result.jobId, "job_ok_2");
  assert.equal(result.sha256, outSha);
  assert.equal(existsSync(result.renderedPath), true);
  assert.ok(uploaded["/dav/ws1/inputs/task_exec_1.png"]);
  const createCall = toolCalls.filter((c) => c.name === "video_job_create")[1];
  assert.equal(createCall.args.backend, "interior-restyle-colab");
  assert.deepEqual(createCall.args.render, {
    depth_strength: 0,
    depth_end: 0,
    canny_strength: 0.95,
    canny_end: 0.95,
    steps: 30,
    cfg: 5.5,
  });
  assert.equal(createCall.args.clips[0].denoise, 1.0);
});

test("executeFloorplanComfyLockJob exits on poll #1 when vgpumcp settles indeterminate or non-ok (no 900s hang)", async () => {
  const dir = join(scratchRoot, "unit-settled-indet");
  mkdirSync(dir, { recursive: true });
  const cadPath = join(dir, "cad.png");
  createSyntheticCadPng(cadPath);
  const manifest = prepareFloorplanObjectLock({ inputPath: cadPath, workDir: join(dir, "prep") });
  const jobSpec = buildFloorplanComfyLockJobSpec({ manifest, stylePrompt: "warm oak", seed: 77 });

  for (const scenario of [
    {
      name: "settled indeterminate VMCP_REMOTE_UNDECIDED",
      statusPayload: {
        status: "ok",
        code: "VMCP_OK",
        data: {
          phase: "settled",
          final: true,
          outcome: "indeterminate",
          code: "VMCP_REMOTE_UNDECIDED",
          message: "colab remote execution undecided",
        },
      },
      expectedCode: "VMCP_REMOTE_UNDECIDED",
      expectedOutcomeClass: "indeterminate",
      expectedOutcome: "indeterminate",
      expectedPhase: "settled",
    },
    {
      name: "settled without final flag VMCP_SESSION_CREATE_UNDECIDED",
      statusPayload: {
        status: "ok",
        code: "VMCP_OK",
        data: {
          phase: "settled",
          outcome: "indeterminate",
          code: "VMCP_SESSION_CREATE_UNDECIDED",
          message: "session create undecided",
        },
      },
      expectedCode: "VMCP_SESSION_CREATE_UNDECIDED",
      expectedOutcomeClass: "indeterminate",
      expectedOutcome: "indeterminate",
      expectedPhase: "settled",
    },
    {
      name: "settled cancelled terminal outcome",
      statusPayload: {
        status: "ok",
        code: "VMCP_OK",
        data: {
          phase: "settled",
          final: true,
          outcome: "cancelled",
          code: "VMCP_CANCELLED",
          message: "job cancelled",
        },
      },
      expectedCode: "VMCP_CANCELLED",
      expectedOutcomeClass: "cancelled",
      expectedOutcome: "cancelled",
      expectedPhase: "settled",
    },
  ]) {
    let pollCount = 0;
    const t0 = Date.now();
    await assert.rejects(
      () => executeFloorplanComfyLockJob({
        jobSpec,
        taskId: `task_indet_${scenario.expectedCode}`,
        workDir: join(dir, `run-${scenario.expectedCode}`),
        config: {
          runEnabled: true,
          accountPriority: ["acctA", "acctB"],
          maxAccountsPerJob: 1,
        },
        execTimeoutSeconds: 900,
        pollIntervalMs: 500,
        runCommand: async (name) => {
          if (name === "video_job_create") return { status: "ok", code: "VMCP_OK", data: { job_id: "vmcp_indet_1" } };
          if (name === "video_consent_request") return { status: "ok", data: { request_id: "req_i1", disclosure: { account_id: "acctA_id" } } };
          if (name === "video_consent_grant") return { status: "ok", data: { token: "tok_i1" } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") {
            pollCount += 1;
            return scenario.statusPayload;
          }
          throw new Error(`Unexpected tool ${name}`);
        },
      }),
      (err) => {
        assert.equal(err.code, scenario.expectedCode, `${scenario.name}: code`);
        assert.notEqual(err.code, "VIDEOMCP_TIMEOUT", `${scenario.name}: must not be timeout`);
        assert.equal(err.details?.job_id, "vmcp_indet_1", `${scenario.name}: job_id`);
        assert.equal(err.details?.outcome_class, scenario.expectedOutcomeClass, `${scenario.name}: outcome_class`);
        assert.equal(err.details?.outcome, scenario.expectedOutcome, `${scenario.name}: outcome`);
        assert.equal(err.details?.phase, scenario.expectedPhase, `${scenario.name}: phase`);
        return true;
      },
    );
    const elapsedMs = Date.now() - t0;
    assert.equal(pollCount, 1, `${scenario.name}: must exit on poll #1`);
    assert.ok(elapsedMs < 1000, `${scenario.name}: elapsed ${elapsedMs}ms must be < 1000ms even with execTimeoutSeconds=900`);
  }
});

test("executeFloorplanComfyLockJob rotates full WebDAV workspace on 507, cleans up inputs+outputs in finally, and classifies persistent 507 as not-run", async () => {
  const dir = join(scratchRoot, "unit-webdav-507");
  mkdirSync(dir, { recursive: true });
  const cadPath = join(dir, "cad.png");
  createSyntheticCadPng(cadPath);
  const manifest = prepareFloorplanObjectLock({ inputPath: cadPath, workDir: join(dir, "prep") });
  const jobSpec = buildFloorplanComfyLockJobSpec({ manifest, stylePrompt: "warm oak", seed: 77 });
  const outPngPath = join(dir, "mock-out.png");
  makeColoredRenderFromCleanPlan(manifest.artifacts.clean_plan, outPngPath);
  const outBytes = readFileSync(outPngPath);
  const outSha = createHash("sha256").update(outBytes).digest("hex");

  const socketPath = join(dir, "dav.sock");
  const vfs = new Map();
  const davReqs = [];
  let fullMode = "rotate_ws1";
  let deleteStatus = 204;

  const davServer = createHttpServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      davReqs.push({ method: req.method, url: req.url });
      if (req.method === "PUT") {
        if (fullMode === "always" || (fullMode === "rotate_ws1" && req.url.startsWith("/dav/ws1/"))) {
          res.writeHead(507, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code: "VMCP_WORKSPACE_FULL", message: "a workspace is limited to 256 entries" }));
          return;
        }
        vfs.set(req.url, body);
        res.writeHead(201);
        res.end();
        return;
      }
      if (req.method === "GET") {
        const data = vfs.get(req.url);
        if (!data) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(data);
        return;
      }
      if (req.method === "DELETE") {
        if (/^\/dav\/[^/]+\/?$/.test(req.url)) { res.writeHead(403); res.end(); return; }
        if (deleteStatus === 405) { res.writeHead(405); res.end(); return; }
        const prefix = req.url.endsWith("/") ? req.url : `${req.url}/`;
        for (const key of [...vfs.keys()]) {
          if (key === req.url || key.startsWith(prefix)) vfs.delete(key);
        }
        res.writeHead(deleteStatus);
        res.end();
        return;
      }
      res.writeHead(405);
      res.end();
    });
  });
  await new Promise((resolve) => davServer.listen(socketPath, resolve));

  try {
    let provSeq = 1;
    let activeWs = `ws${provSeq}`;
    const toolCalls = [];
    const runCommand = async (name, args) => {
      toolCalls.push({ name, args });
      if (name === "vgpumcp_cache_provision") {
        if (args?.subject_id) {
          provSeq += 1;
          activeWs = `ws${provSeq}`;
        }
        return { status: "ok", data: { token: activeWs, dav_path: `/dav/${activeWs}/` } };
      }
      if (name === "vgpumcp_cache_close") return { status: "ok", data: { closed: true } };
      if (name === "video_job_create") return { status: "ok", code: "VMCP_OK", data: { job_id: "job_fp_dav_1" } };
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "req_fp_1", disclosure: { account_id: "acctA_id" } } };
      if (name === "video_consent_grant") return { status: "ok", data: { token: "tok_fp_1" } };
      if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
      if (name === "video_job_status") {
        vfs.set(`/dav/${activeWs}/outputs/job_fp_dav_1/clip_1.png`, outBytes);
        vfs.set(`/dav/${activeWs}/outputs/job_fp_dav_1/result.json`, Buffer.from("{}"));
        return {
          status: "ok",
          code: "VMCP_OK",
          data: {
            phase: "settled",
            final: true,
            outcome: "ok",
            result: {
              status: "ok",
              code: "VMCP_OK",
              data: {
                account_id: "acctA_id",
                clips: [{ index: 1, status: "ok", sha256: outSha, path: "outputs/job_fp_dav_1/clip_1.png" }],
                spend: { status: "ok", code: "VMCP_OK", data: { spent_units: 1.0 } },
              },
            },
          },
        };
      }
      throw new Error(`Unexpected tool ${name}`);
    };

    // 1. 507 on ws1 -> closes ws1 with { token }, provisions ws2 with { subject_id }, retries PUT, completes, and DELETEs inputs+outputs dir
    const res = await executeFloorplanComfyLockJob({
      jobSpec,
      taskId: "task_dav_rot_1",
      workDir: join(dir, "run1"),
      config: { runEnabled: true, davSocketPath: socketPath, accountPriority: ["acctA"], maxAccountsPerJob: 1 },
      pollIntervalMs: 5,
      runCommand,
    });
    assert.equal(res.sha256, outSha);
    assert.equal(toolCalls.some((c) => c.name === "vgpumcp_cache_close" && c.args.token === "ws1"), true);
    const provisions = toolCalls.filter((c) => c.name === "vgpumcp_cache_provision");
    assert.ok(provisions[1]?.args?.subject_id, "re-provision must pass fresh subject_id");
    const deletes = davReqs.filter((r) => r.method === "DELETE").map((r) => r.url);
    assert.equal(deletes.includes("/dav/ws2/inputs/task_dav_rot_1.png"), true);
    assert.equal(deletes.includes("/dav/ws2/outputs/job_fp_dav_1"), true);
    assert.equal(deletes.some((u) => /^\/dav\/[^/]+\/?$/.test(u)), false);
    assert.equal(vfs.size, 0);

    // 2. DELETE returning 405 does not break job completion
    deleteStatus = 405;
    fullMode = "none";
    const res405 = await executeFloorplanComfyLockJob({
      jobSpec,
      taskId: "task_dav_405",
      workDir: join(dir, "run2"),
      config: { runEnabled: true, davSocketPath: socketPath, accountPriority: ["acctA"], maxAccountsPerJob: 1 },
      pollIntervalMs: 5,
      runCommand,
    });
    assert.equal(res405.sha256, outSha);

    // 3. Persistent 507 -> throws WEBDAV_REQUEST_FAILED with outcome_class: "not-run" and vgpumcp_code: "VMCP_WORKSPACE_FULL"
    fullMode = "always";
    await assert.rejects(
      () => executeFloorplanComfyLockJob({
        jobSpec,
        taskId: "task_dav_fail",
        workDir: join(dir, "run3"),
        config: { runEnabled: true, davSocketPath: socketPath, accountPriority: ["acctA"], maxAccountsPerJob: 1 },
        pollIntervalMs: 5,
        runCommand,
      }),
      (err) => {
        assert.equal(err.code, "WEBDAV_REQUEST_FAILED");
        assert.equal(err.details?.outcome_class, "not-run");
        assert.equal(err.details?.vgpumcp_code, "VMCP_WORKSPACE_FULL");
        return true;
      },
    );
  } finally {
    davServer.close();
    try { unlinkSync(socketPath); } catch {}
  }
});

test("server.mjs floorplan_topdown routes to comfy_harness, enforces lock + 10pts + auto-refund, while preserving birdseye and explicit vertex override", async () => {
  const vmcpDir = join(scratchRoot, "mock-vmcp");
  const mockVmcp = await startMockVideoMcpEnv(vmcpDir, { initialMode: "pass" });
  const vertexOutPath = join(scratchRoot, "vertex-out.png");
  makeFlatGrayPng(64, 64, vertexOutPath);
  const fakeVertex = await startFakeVertex(readFileSync(vertexOutPath));

  const cadPath = join(scratchRoot, "cad-input.png");
  createSyntheticCadPng(cadPath);
  const cadDataUrl = `data:image/png;base64,${readFileSync(cadPath).toString("base64")}`;

  const api = await startApi("lock-auto", {
    STYLEMATCH_VIDEOMCP_RUN_ENABLED: "true",
    STYLEMATCH_VGPUMCP_DAV_SOCKET: mockVmcp.davSockPath,
    VIDEOMCP_COMMAND: JSON.stringify([process.execPath, mockVmcp.mockScript]),
    VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin",
    FLOORPLAN_IMAGE_PROVIDER: "vertex",
    VERTEX_PROJECT_ID: "test-proj",
    VERTEX_ACCESS_TOKEN: "test-tok",
    VERTEX_API_BASE_URL: fakeVertex.origin,
  });

  const apiVertexOverride = await startApi("lock-vertex-override", {
    STYLEMATCH_VIDEOMCP_RUN_ENABLED: "true",
    STYLEMATCH_VGPUMCP_DAV_SOCKET: mockVmcp.davSockPath,
    VIDEOMCP_COMMAND: JSON.stringify([process.execPath, mockVmcp.mockScript]),
    VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin",
    FLOORPLAN_TOPDOWN_ENGINE: "vertex",
    FLOORPLAN_IMAGE_PROVIDER: "vertex",
    VERTEX_PROJECT_ID: "test-proj",
    VERTEX_ACCESS_TOKEN: "test-tok",
    VERTEX_API_BASE_URL: fakeVertex.origin,
  });

  try {
    // 1. Health endpoint reports floorplan_topdown_lock.enabled === true
    const health = await api.call("/api/v1/ai/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.floorplan_topdown_lock?.enabled, true);
    assert.equal(health.data.floorplan_topdown_lock?.engine, "comfy_harness");
    assert.equal(health.data.floorplan_topdown_lock?.backend, "interior-restyle-colab");

    const getBalance = async (tok) => (await api.call("/api/v1/auth/me", { token: tok })).data?.user?.points_balance;
    const user = await api.register(`fp_lock_${Date.now()}@example.com`);
    const bal0 = await getBalance(user.token);
    assert.equal(bal0, 50);

    // 2. floorplan_topdown -> comfy_harness, enforces lock params, deducts 10 pts, persists object_lock + overlay_diff
    const createTopdown = await api.call("/api/v1/ai/image-tasks", {
      token: user.token,
      idem: "fp-lock-pass-1",
      method: "POST",
      body: {
        prompt: "Japandi warm oak flooring and minimalist furniture",
        output_type: "floorplan_topdown",
        source_media_urls: [cadDataUrl],
        operation: { style: "日式侘寂風" },
      },
    });
    assert.equal(createTopdown.status, 202, JSON.stringify(createTopdown.data));
    assert.equal(createTopdown.data.points_charged, 10);
    assert.equal(createTopdown.data.points_balance_after, 40);

    const taskPass = await waitTask(api.call, user.token, createTopdown.data.task.ai_task_id);
    assert.equal(taskPass.status, "completed", JSON.stringify(taskPass));
    assert.equal(taskPass.workflow_version, "comfy-floorplan-object-lock-v1");
    assert.equal(taskPass.provider_id, "vgpumcp");
    assert.equal(taskPass.model_id, "interior-restyle-colab");

    const objLock = taskPass.provider_metadata?.object_lock;
    assert.ok(objLock, "object_lock metadata must be stored");
    assert.equal(objLock.engine, "comfy_harness");
    assert.equal(objLock.backend_id, "interior-restyle-colab");
    assert.equal(objLock.workflow_version, "comfy-floorplan-object-lock-v1");
    assert.equal(objLock.passed, true);
    assert.equal(objLock.canvas_lock_passed, true);
    assert.equal(objLock.aspect_drift, 0);
    assert.ok(objLock.edge_recall_tol3 >= 0.70);
    assert.ok(objLock.overlay_diff_path && existsSync(objLock.overlay_diff_path), "overlay_diff artifact must persist");
    assert.equal(existsSync(join(api.dataDir, "tmp-floorplan-lock", taskPass.ai_task_id)), false, "tmp-floorplan-lock must be cleaned up");

    const vmcpCalls = mockVmcp.readCalls();
    assert.equal(vmcpCalls.length, 1);
    assert.equal(vmcpCalls[0].backend, "interior-restyle-colab");
    assert.equal(vmcpCalls[0].render.depth_strength, 0);
    assert.equal(vmcpCalls[0].render.depth_end, 0);
    assert.equal(vmcpCalls[0].render.canny_strength, 0.95);
    assert.equal(vmcpCalls[0].render.canny_end, 0.95);
    assert.equal(vmcpCalls[0].clips[0].denoise, 1.0);

    // Image retrieval works
    const imgRes = await api.call(`/api/v1/ai/image-tasks/${taskPass.ai_task_id}/image`, { token: user.token });
    assert.equal(imgRes.status, 200);
    assert.ok(Buffer.isBuffer(imgRes.data) && imgRes.data.length > 100);

    // 3. Hard failure (flat gray) -> task fails and auto-refunds 10 pts
    mockVmcp.setMode("flat_gray");
    const createGray = await api.call("/api/v1/ai/image-tasks", {
      token: user.token,
      idem: "fp-lock-gray-1",
      method: "POST",
      body: {
        prompt: "Modern white living room",
        output_type: "floorplan_topdown",
        source_media_urls: [cadDataUrl],
      },
    });
    assert.equal(createGray.status, 202);
    const taskGray = await waitTask(api.call, user.token, createGray.data.task.ai_task_id);
    assert.equal(taskGray.status, "failed");
    assert.equal(taskGray.provider_metadata?.error_code, "FLOORPLAN_LOCK_HARD_GATE_FAILED");
    assert.equal(existsSync(join(api.dataDir, "tmp-floorplan-lock", taskGray.ai_task_id)), false);
    const balAfterGray = await getBalance(user.token);
    assert.equal(balAfterGray, 40, "10 pts must auto-refund on flat-gray hard failure");

    // 4. Hard failure (uncolored lineart) -> task fails and auto-refunds 10 pts
    mockVmcp.setMode("uncolored_lineart");
    const createLineart = await api.call("/api/v1/ai/image-tasks", {
      token: user.token,
      idem: "fp-lock-lineart-1",
      method: "POST",
      body: {
        prompt: "Nordic oak floor",
        output_type: "floorplan_topdown",
        source_media_urls: [cadDataUrl],
      },
    });
    assert.equal(createLineart.status, 202);
    const taskLineart = await waitTask(api.call, user.token, createLineart.data.task.ai_task_id);
    assert.equal(taskLineart.status, "failed");
    assert.equal(taskLineart.provider_metadata?.error_code, "FLOORPLAN_LOCK_HARD_GATE_FAILED");
    const balAfterLineart = await getBalance(user.token);
    assert.equal(balAfterLineart, 40, "10 pts must auto-refund on uncolored-lineart hard failure");

    // 4b. Settled indeterminate (VMCP_REMOTE_UNDECIDED) -> exits immediately, stores error_code + job_id, auto-refunds 10 pts
    mockVmcp.setMode("settled_indeterminate");
    const tIndet0 = Date.now();
    const createIndet = await api.call("/api/v1/ai/image-tasks", {
      token: user.token,
      idem: "fp-lock-settled-indet-1",
      method: "POST",
      body: {
        prompt: "Minimalist oak floor",
        output_type: "floorplan_topdown",
        source_media_urls: [cadDataUrl],
      },
    });
    assert.equal(createIndet.status, 202);
    const taskIndet = await waitTask(api.call, user.token, createIndet.data.task.ai_task_id);
    const indetElapsedMs = Date.now() - tIndet0;
    assert.equal(taskIndet.status, "failed");
    assert.equal(taskIndet.provider_metadata?.error_code, "VMCP_REMOTE_UNDECIDED");
    assert.equal(taskIndet.provider_metadata?.outcome_class, "indeterminate");
    assert.equal(taskIndet.provider_metadata?.phase, "settled");
    assert.ok(taskIndet.provider_metadata?.job_id, "job_id must be recorded on settled indeterminate");
    assert.ok(indetElapsedMs < 10_000, `settled indeterminate must finish promptly, took ${indetElapsedMs}ms`);
    const balAfterIndet = await getBalance(user.token);
    assert.equal(balAfterIndet, 40, "10 pts must auto-refund on settled indeterminate failure");

    // 5. floorplan_birdseye still routes to Vertex AI (not intercepted by comfy_harness)
    mockVmcp.setMode("pass");
    const vertexCountBefore = fakeVertex.requests.length;
    const createBirds = await api.call("/api/v1/ai/image-tasks", {
      token: user.token,
      idem: "fp-birdseye-1",
      method: "POST",
      body: {
        prompt: "3D dollhouse cutaway",
        output_type: "floorplan_birdseye",
        source_media_urls: [cadDataUrl],
      },
    });
    assert.equal(createBirds.status, 202);
    const taskBirds = await waitTask(api.call, user.token, createBirds.data.task.ai_task_id);
    assert.equal(taskBirds.status, "completed");
    assert.equal(taskBirds.provider_id, "google_gemini");
    assert.equal(taskBirds.workflow_version, "vertex-gemini-floorplan-3d-v1");
    assert.equal(fakeVertex.requests.length, vertexCountBefore + 1);

    // 6. FLOORPLAN_TOPDOWN_ENGINE=vertex override routes floorplan_topdown to Vertex AI
    const healthOverride = await apiVertexOverride.call("/api/v1/ai/health");
    assert.equal(healthOverride.data.floorplan_topdown_lock?.enabled, false);
    assert.equal(healthOverride.data.floorplan_topdown_lock?.engine, "vertex");

    const user2 = await apiVertexOverride.register(`fp_vtx_${Date.now()}@example.com`);
    const createVtxTop = await apiVertexOverride.call("/api/v1/ai/image-tasks", {
      token: user2.token,
      idem: "fp-topdown-vertex-override",
      method: "POST",
      body: {
        prompt: "Top-down colored plan",
        output_type: "floorplan_topdown",
        source_media_urls: [cadDataUrl],
      },
    });
    assert.equal(createVtxTop.status, 202);
    const taskVtxTop = await waitTask(apiVertexOverride.call, user2.token, createVtxTop.data.task.ai_task_id);
    assert.equal(taskVtxTop.status, "completed");
    assert.equal(taskVtxTop.provider_id, "google_gemini");
    assert.equal(taskVtxTop.workflow_version, "vertex-gemini-floorplan-topdown-v1");
  } finally {
    await killChild(api.child);
    await killChild(apiVertexOverride.child);
    await mockVmcp.close();
    fakeVertex.server.close();
  }
});
