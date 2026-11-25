import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import https from "node:https";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import {
  buildTxt2ImgJobCreateArgs,
  createNodeHttpsMcpClient,
  createVgpuTxt2ImgProvider,
  DEFAULT_CANONICAL_ACCOUNT_IDS,
  DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
  DEFAULT_TXT2IMG_ACCOUNT_PRIORITY,
  formatUserErrorMessage,
  normalizeWarmRenewResult,
  normalizeWarmStopResult,
  parseAccountPriority,
  resolveCanonicalAccountId,
  verifyPngArtifact,
  WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS,
} from "./modules/vgpu-gateway/index.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function makeSolidPng(width = 1024, height = 1024) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height, 0x7f);
  for (let y = 0; y < height; y += 1) raw[y * rowSize] = 0;
  const idat = deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function makeCredLoader(accounts) {
  return async (name) => {
    if (!accounts.includes(name)) return null;
    return [
      {
        account_id: sha256Hex(Buffer.from(name)),
        access_token: `tok_${name}`,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      },
    ];
  };
}

const SAMPLE_PNG = makeSolidPng(1024, 1024);
const SAMPLE_SHA = sha256Hex(SAMPLE_PNG);

test("account priority order and miatlab.api exclusion", () => {
  assert.deepEqual(DEFAULT_TXT2IMG_ACCOUNT_PRIORITY, [
    "kinmencabin",
    "braworm",
    "bigdatadog",
    "fraworm",
    "jewery-101",
    "buyao2014",
    "raw.sob.com.tw",
    "yeatsluo",
  ]);
  const filtered = parseAccountPriority("miatlab.api, kinmencabin, braworm, MIATLAB.API, kinmencabin");
  assert.deepEqual(filtered, ["kinmencabin", "braworm"]);
  assert.equal(filtered.includes("miatlab.api"), false);
});

test("strict clips[] schema and top-level render/timeout validation", () => {
  const args = buildTxt2ImgJobCreateArgs({
    prompt: "Nordic warm living room",
    negativePrompt: "blurry, watermark",
    seed: 42,
    steps: 30,
    cfg: 7.5,
    execTimeoutSeconds: 300,
    accountPin: "acct123",
  });
  assert.equal(args.backend, "txt2img-sdxl-colab");
  assert.equal(args.gpu_shape, "L4");
  assert.deepEqual(args.reference_images, []);
  assert.equal(args.exec_timeout_seconds, 600); // enforced >= 600
  assert.deepEqual(args.render, { steps: 30, cfg: 7.5 });
  assert.equal(args.account_pin, "acct123");
  assert.equal(args.clips.length, 1);
  assert.deepEqual(Object.keys(args.clips[0]).sort(), ["denoise", "negative_prompt", "prompt", "seed"]);
  assert.equal(args.clips[0].denoise, 1.0);

  for (const badField of ["index", "steps", "cfg"]) {
    assert.throws(
      () => buildTxt2ImgJobCreateArgs({ clips: [{ prompt: "test", [badField]: 1 }] }),
      { code: "VGPUMCP_INVALID_CLIPS" }
    );
  }
});

test("enforces >= 30s polling interval in default config and tries accounts in priority order", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_1`);
  mkdirSync(tempDir, { recursive: true });
  const observedSleeps = [];
  const calls = [];
  let pollCount = 0;

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      sleep: async (ms) => {
        observedSleeps.push(ms);
      },
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
      executor: {
        async callTool(name, args, opts) {
          calls.push({ name, args, account: opts.account });
          if (name === "video_job_create") return { status: "ok", data: { job_id: "job_1" } };
          if (name === "video_consent_request") return { status: "ok", data: { state: "granted", auto_granted: true, token: "c_tok", account_id: opts.credentials[0].account_id } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") {
            pollCount += 1;
            return pollCount < 2
              ? { status: "ok", data: { final: false } }
              : { status: "ok", data: { final: true, result: "ok" } };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) {
            return { contents: [{ text: JSON.stringify({ clips: [{ index: 1, sha256: SAMPLE_SHA, bytes: SAMPLE_PNG.length }] }) }] };
          }
          return {
            contents: [
              {
                blob: SAMPLE_PNG.toString("base64"),
                mimeType: "image/png",
                _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA },
              },
            ],
          };
        },
      },
    });

    const out = await provider.generate({ taskId: "aitask_1", prompt: "Modern timber bedroom" });
    assert.equal(out.account, "kinmencabin");
    assert.equal(out.sha256, SAMPLE_SHA);
    assert.equal(out.width, 1024);
    assert.equal(out.height, 1024);
    assert.equal(existsSync(out.outputPath), true);
    assert.equal(readFileSync(out.outputPath).equals(SAMPLE_PNG), true);
    assert.deepEqual(observedSleeps, [30_000, 30_000]);
    // WO 2026-11-24: unpinned multi-account jobs never send account_pin.
    assert.equal(Object.hasOwn(calls[0].args, "account_pin"), false);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("pre-S1 monthly cap rejection fails over to next priority account without spending", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_2`);
  mkdirSync(tempDir, { recursive: true });
  const triedAccounts = [];

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async () => {},
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
      executor: {
        async callTool(name, _args, opts) {
          if (name === "video_job_create") {
            triedAccounts.push(opts.account);
            return { status: "ok", data: { job_id: `job_${opts.account}` } };
          }
          if (name === "video_consent_request") {
            return { status: "ok", data: { state: "granted", token: "tok", account_id: opts.credentials[0].account_id } };
          }
          if (name === "video_job_run") {
            if (opts.account === "kinmencabin") {
              return { status: "not-run", code: "VMCP_ACCOUNT_MONTHLY_CAP_EXCEEDED", charged: false, message: "cap reached" };
            }
            return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          }
          if (name === "video_job_status") return { status: "ok", data: { final: true, result: "ok" } };
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) return { contents: [{ text: "{}" }] };
          return { contents: [{ blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }] };
        },
      },
    });

    const out = await provider.generate({ taskId: "aitask_failover", prompt: "Minimal kitchen" });
    assert.deepEqual(triedAccounts, ["kinmencabin", "braworm"]);
    assert.equal(out.account, "braworm");
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("strict NO-RETRY after VMCP_JOB_ACCEPTED or indeterminate outcomes", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_3`);
  mkdirSync(tempDir, { recursive: true });

  try {
    let createCalls = 0;
    const providerPostAcceptFail = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async () => {},
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
      executor: {
        async callTool(name) {
          if (name === "video_job_create") {
            createCalls += 1;
            return { status: "ok", data: { job_id: "job_post_fail" } };
          }
          if (name === "video_consent_request") return { status: "ok", data: { token: "tok" } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") return { status: "ok", data: { final: true, result: "failed" } };
          throw new Error(`Unexpected tool ${name}`);
        },
      },
    });
    await assert.rejects(() => providerPostAcceptFail.generate({ prompt: "room" }), { code: "VGPUMCP_JOB_FAILED" });
    assert.equal(createCalls, 1);

    let indetCalls = 0;
    const providerIndeterminate = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async () => {},
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
      executor: {
        async callTool(name) {
          if (name === "video_job_create") {
            indetCalls += 1;
            return { status: "ok", data: { job_id: "job_indet" } };
          }
          if (name === "video_consent_request") return { status: "ok", data: { token: "tok" } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") return { status: "ok", data: { final: true, result: "indeterminate" } };
          throw new Error(`Unexpected tool ${name}`);
        },
      },
    });
    await assert.rejects(() => providerIndeterminate.generate({ prompt: "room" }), { code: "VGPUMCP_JOB_INDETERMINATE" });
    assert.equal(indetCalls, 1);

    let runThrowCalls = 0;
    const providerRunTimeout = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async () => {},
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
      executor: {
        async callTool(name) {
          if (name === "video_job_create") {
            runThrowCalls += 1;
            return { status: "ok", data: { job_id: "job_throw" } };
          }
          if (name === "video_consent_request") return { status: "ok", data: { token: "tok" } };
          if (name === "video_job_run") throw new Error("socket hang up");
          throw new Error(`Unexpected tool ${name}`);
        },
      },
    });
    await assert.rejects(() => providerRunTimeout.generate({ prompt: "room" }), { code: "VGPUMCP_RUN_INDETERMINATE" });
    assert.equal(runThrowCalls, 1);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("VMCP_JOB_BUSY honors retry_after_s with bounded backoff on same account", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_4`);
  mkdirSync(tempDir, { recursive: true });
  const waits = [];
  let runCalls = 0;
  let createCalls = 0;

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async (ms) => waits.push(ms),
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
      executor: {
        async callTool(name) {
          if (name === "video_job_create") {
            createCalls += 1;
            return { status: "ok", data: { job_id: "job_busy" } };
          }
          if (name === "video_consent_request") return { status: "ok", data: { token: "tok" } };
          if (name === "video_job_run") {
            runCalls += 1;
            if (runCalls <= 2) return { status: "not-run", code: "VMCP_JOB_BUSY", data: { retry_after_s: 12, charged: false } };
            return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          }
          if (name === "video_job_status") return { status: "ok", data: { final: true, result: "ok" } };
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) return { contents: [{ text: "{}" }] };
          return { contents: [{ blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }] };
        },
      },
    });

    const out = await provider.generate({ taskId: "aitask_busy", prompt: "Warm study room" });
    assert.equal(createCalls, 1);
    assert.equal(runCalls, 3);
    assert.deepEqual(waits, [12_000, 12_000, 1]);
    assert.equal(out.account, "kinmencabin");
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("VMCP_PROMPT_UNSAFE surfaces immediately without failover", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_5`);
  mkdirSync(tempDir, { recursive: true });
  let createCalls = 0;

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async () => {},
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
      executor: {
        async callTool(name) {
          if (name === "video_job_create") {
            createCalls += 1;
            return { status: "error", code: "VMCP_PROMPT_UNSAFE", message: "blocked by safety filter" };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
      },
    });

    await assert.rejects(
      () => provider.generate({ prompt: "unsafe test prompt" }),
      (err) => {
        assert.equal(err.code, "VMCP_PROMPT_UNSAFE");
        assert.equal(err.status, 422);
        assert.match(formatUserErrorMessage(err), /VMCP_PROMPT_UNSAFE/);
        return true;
      }
    );
    assert.equal(createCalls, 1);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("single-concurrency runSlot serializes concurrent jobs and verifyPngArtifact rejects mismatches", async () => {
  let active = 0;
  let maxActive = 0;
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_6`);
  mkdirSync(tempDir, { recursive: true });

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 5,
      loadAccountCredentials: makeCredLoader(["kinmencabin"]),
      executor: {
        async callTool(name) {
          if (name === "video_job_create") {
            active += 1;
            maxActive = Math.max(maxActive, active);
            return { status: "ok", data: { job_id: "job_slot" } };
          }
          if (name === "video_consent_request") return { status: "ok", data: { token: "tok" } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") {
            active -= 1;
            return { status: "ok", data: { final: true, result: "ok" } };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) return { contents: [{ text: "{}" }] };
          return { contents: [{ blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }] };
        },
      },
    });

    const [a, b] = await Promise.all([
      provider.generate({ taskId: "aitask_slot_1", prompt: "one" }),
      provider.generate({ taskId: "aitask_slot_2", prompt: "two" }),
    ]);
    assert.equal(maxActive, 1);
    assert.notEqual(a.outputPath, b.outputPath);

    assert.throws(
      () =>
        verifyPngArtifact({
          resourceResponse: {
            contents: [{ blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length + 1, sha256: SAMPLE_SHA } }],
          },
        }),
      { code: "VGPUMCP_ARTIFACT_VERIFICATION_FAILED" }
    );
    assert.throws(
      () =>
        verifyPngArtifact({
          resourceResponse: {
            contents: [{ blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: "0".repeat(64) } }],
          },
        }),
      { code: "VGPUMCP_ARTIFACT_VERIFICATION_FAILED" }
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Node HTTPS MCP Streamable HTTP client sends pinned-CA auth + credential headers only in HTTP", async () => {
  const certDir = join(__dirname, "data", `test_vgpu_tls_${Date.now()}`);
  mkdirSync(certDir, { recursive: true });
  const keyPath = join(certDir, "key.pem");
  const certPath = join(certDir, "cert.pem");
  const gen = spawnSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-keyout",
    keyPath,
    "-out",
    certPath,
    "-days",
    "1",
    "-nodes",
    "-subj",
    "/CN=127.0.0.1",
    "-addext",
    "subjectAltName=IP:127.0.0.1",
  ]);
  assert.equal(gen.status, 0, gen.stderr?.toString());

  const bearer = "a".repeat(64);
  const seenHeaders = [];
  const seenToolArgs = [];
  const server = https.createServer(
    { key: readFileSync(keyPath), cert: readFileSync(certPath) },
    (req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        seenHeaders.push(req.headers);
        if (msg.method === "initialize") {
          res.writeHead(200, { "Content-Type": "application/json", "mcp-session-id": "sess_1" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {} } }));
          return;
        }
        if (msg.method === "notifications/initialized") {
          res.writeHead(202);
          res.end();
          return;
        }
        if (msg.method === "tools/call") {
          seenToolArgs.push({ name: msg.params.name, arguments: msg.params.arguments });
          const { name } = msg.params;
          let structuredContent = { status: "ok", data: {} };
          if (name === "video_job_create") structuredContent = { status: "ok", data: { job_id: "job_tls_1" } };
          if (name === "video_consent_request") structuredContent = { status: "ok", data: { state: "granted", token: "tok_tls" } };
          if (name === "video_job_run") structuredContent = { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") structuredContent = { status: "ok", data: { final: true, result: "ok" } };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent } }));
          return;
        }
        if (msg.method === "resources/read") {
          const uri = msg.params.uri;
          res.writeHead(200, { "Content-Type": "application/json" });
          if (uri.endsWith("result.json")) {
            res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { contents: [{ text: JSON.stringify({ clips: [{ index: 1, sha256: SAMPLE_SHA, bytes: SAMPLE_PNG.length }] }) }] } }));
          } else {
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  contents: [{ blob: SAMPLE_PNG.toString("base64"), mimeType: "image/png", _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }],
                },
              })
            );
          }
          return;
        }
        res.writeHead(404);
        res.end();
      });
    }
  );

  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    const provider = createVgpuTxt2ImgProvider({
      dataDir: certDir,
      serverUrl: `https://127.0.0.1:${port}/mcp`,
      caPath: certPath,
      serviceBearer: bearer,
      pollIntervalMs: 1,
      loadAccountCredentials: makeCredLoader(["kinmencabin"]),
    });

    const out = await provider.generate({ taskId: "aitask_tls", prompt: "Cozy loft interior" });
    assert.equal(out.sha256, SAMPLE_SHA);
    assert.ok(seenHeaders.every((h) => h["x-vgpu-service-authorization"] === `Bearer ${bearer}`));
    assert.ok(
      seenHeaders.some((h) => {
        if (!h["x-vmcp-colab-credentials"]) return false;
        const parsed = JSON.parse(h["x-vmcp-colab-credentials"]);
        return Array.isArray(parsed) && parsed[0].access_token === "tok_kinmencabin";
      })
    );
    assert.equal(JSON.stringify(seenToolArgs).includes("tok_kinmencabin"), false);
  } finally {
    server.close();
    rmSync(certDir, { recursive: true, force: true });
  }
});

test("server.mjs health, unconfigured gate, source rejection, and local disk /image serving", async () => {
  const port = 14291;
  const origin = `http://127.0.0.1:${port}`;
  const dataDir = join(__dirname, "data", `test_vgpu_srv_${Date.now()}`);
  mkdirSync(dataDir, { recursive: true });
  const dbPath = join(dataDir, "test.db");

  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      COMFYUI_URL: "http://127.0.0.1:9",
      AI_IMAGE_PROVIDER: "vgpumcp",
      GOOGLE_GENAI_API_KEY: "",
      GEMINI_API_KEY: "",
      VGPU_SERVICE_BEARER: "",
      VGPU_SERVICE_BEARER_FILE: join(dataDir, "missing-bearer"),
      VGPU_CLIENT_CA: join(dataDir, "missing-ca"),
      VGPU_CLIENT_ACCOUNTS_ROOT: join(dataDir, "missing-accounts"),
      ISAFE_API_PORT: String(port),
      ISAFE_DB_PATH: dbPath,
      ISAFE_DATA_DIR: dataDir,
      ISAFE_LOCAL_TOKEN: "shared-token",
      AUTH_SECRET: "vgpu-srv-test-secret",
      STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
      SMTP_HOST: "",
      STRIPE_SECRET_KEY: "",
    },
    stdio: "ignore",
  });

  try {
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await fetch(`${origin}/api/v1/health`)).ok) break;
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    const health = await (await fetch(`${origin}/api/v1/ai/health`)).json();
    assert.equal(health.default_provider, "vgpumcp");
    assert.equal(health.vgpumcp.backend, "txt2img-sdxl-colab");
    assert.equal(health.vgpumcp.configured, false);
    assert.deepEqual(health.vgpumcp.account_priority, DEFAULT_TXT2IMG_ACCOUNT_PRIORITY);

    const reg = await (
      await fetch(`${origin}/api/v1/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: `vgpu_${Date.now()}@example.com`, password: "Password123!", name: "tester" }),
      })
    ).json();
    const verRes = await fetch(`${origin}/api/v1/auth/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${reg.token}` },
      body: JSON.stringify({ code: reg.dev_code, email: reg.user.email }),
    });
    assert.equal(verRes.status, 200);

    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${reg.token}`,
      "X-Tenant-Id": "tenant_local_tigi",
      "X-Organization-Id": "org_local_headquarter",
      "X-Purpose": "stylematch_design_recommendation_draft",
      "X-Consent-Ref": "consent_local_trial",
      "X-Server-Role": "headquarter",
      "X-Case-Role": "designer",
      "X-Case-Authorization": "*",
      "X-Trace-Id": "tr_vgpu_test",
    };

    const uncfg = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ prompt: "Warm living room" }),
    });
    assert.equal(uncfg.status, 503);
    assert.equal((await uncfg.json()).code, "VGPUMCP_NOT_CONFIGURED");

    const srcReject = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ prompt: "Warm living room", provider: "txt2img-sdxl-colab", source_media_urls: ["data:image/png;base64,AA=="] }),
    });
    assert.equal(srcReject.status, 422);
    assert.equal((await srcReject.json()).code, "VGPUMCP_SOURCE_IMAGES_UNSUPPORTED");

    // Seed a completed vgpumcp task + PNG in ISAFE_DATA_DIR/vgpumcp-txt2img and verify /image serves from local disk
    const outDir = join(dataDir, "vgpumcp-txt2img");
    mkdirSync(outDir, { recursive: true });
    const pngFile = join(outDir, "aitask_local_disk.png");
    writeFileSync(pngFile, SAMPLE_PNG);
    const db = new DatabaseSync(dbPath);
    const at = new Date().toISOString();
    db.prepare(
      `INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,provider_id,model_id,output_path,output_mime_type,output_sha256,user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      "aitask_local_disk",
      "job_local",
      "tenant_local_tigi",
      "org_local_headquarter",
      "p",
      "c",
      "tr",
      "idem_local_disk",
      "prompt",
      "",
      "vgpumcp-txt2img-sdxl-colab-v1",
      "txt2img-sdxl-colab",
      1,
      1024,
      1024,
      "completed",
      at,
      at,
      "vgpumcp",
      "txt2img-sdxl-colab",
      pngFile,
      "image/png",
      SAMPLE_SHA,
      reg.user.user_id
    );
    db.close();

    const imgRes = await fetch(`${origin}/api/v1/ai/image-tasks/aitask_local_disk/image`, { headers: authHeaders });
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get("content-type"), "image/png");
    const gotBytes = Buffer.from(await imgRes.arrayBuffer());
    assert.equal(gotBytes.equals(SAMPLE_PNG), true);

    // Tampered file on disk must fail integrity check
    writeFileSync(pngFile, Buffer.from("corrupted"));
    const tampered = await fetch(`${origin}/api/v1/ai/image-tasks/aitask_local_disk/image`, { headers: authHeaders });
    assert.equal(tampered.status, 500);
    assert.equal((await tampered.json()).code, "AI_IMAGE_TAMPERED");
  } finally {
    const exited = once(child, "exit");
    child.kill();
    await exited;
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("VMCP_ACCOUNT_COOLDOWN_ACTIVE triggers pre-S1 failover to next priority account without post-S1 retry", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_cooldown_active`);
  mkdirSync(tempDir, { recursive: true });
  const triedAccounts = [];
  let postAcceptRunCalls = 0;

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async () => {},
      loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm", "bigdatadog"]),
      executor: {
        async callTool(name, _args, opts) {
          if (name === "video_job_create") {
            triedAccounts.push(opts.account);
            return { status: "ok", data: { job_id: `job_${opts.account}` } };
          }
          if (name === "video_consent_request") {
            return { status: "ok", data: { state: "granted", token: "tok", account_id: opts.credentials[0].account_id } };
          }
          if (name === "video_job_run") {
            if (opts.account === "kinmencabin") {
              return { status: "not-run", code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE", charged: false, message: "cooldown active" };
            }
            postAcceptRunCalls += 1;
            return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          }
          if (name === "video_job_status") return { status: "ok", data: { final: true, result: "ok" } };
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) return { contents: [{ text: "{}" }] };
          return { contents: [{ blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }] };
        },
      },
    });

    const out = await provider.generate({ taskId: "aitask_cooldown_active", prompt: "Warm minimalist dining room" });
    assert.deepEqual(triedAccounts, ["kinmencabin", "braworm"]);
    assert.equal(out.account, "braworm");
    assert.equal(postAcceptRunCalls, 1);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("discovers gcloud/application_default_credentials.json, resolves canonical 64-hex account_id, and caches OAuth tokens", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_adc_cache`);
  const accountsRoot = join(tempDir, "accounts");
  const kinmenGcloudDir = join(accountsRoot, "kinmencabin", "gcloud");
  const brawormGcloudDir = join(accountsRoot, "braworm", "gcloud");
  mkdirSync(kinmenGcloudDir, { recursive: true });
  mkdirSync(brawormGcloudDir, { recursive: true });

  // Standard Google ADC JSON (no access_token, no expires_at, no account_id)
  writeFileSync(
    join(kinmenGcloudDir, "application_default_credentials.json"),
    JSON.stringify({
      client_id: "test-client-id.apps.googleusercontent.com",
      client_secret: "test-client-secret",
      refresh_token: "1//test-refresh-kinmen",
      type: "authorized_user",
    })
  );
  writeFileSync(
    join(brawormGcloudDir, "application_default_credentials.json"),
    JSON.stringify({
      client_id: "test-client-id.apps.googleusercontent.com",
      client_secret: "test-client-secret",
      refresh_token: "1//test-refresh-braworm",
      type: "authorized_user",
    })
  );

  let fakeNowSec = 1_700_000_000;
  let oauthFetchCalls = 0;
  const seenCredentials = [];
  const seenAccountPins = [];
  let failExpiredOnceForKinmen = false;

  const mockFetch = async (url, init) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal(init.method, "POST");
    oauthFetchCalls += 1;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          access_token: `oauth_tok_${oauthFetchCalls}`,
          expires_in: 3600,
          token_type: "Bearer",
        };
      },
    };
  };

  try {
    // 1. Canonical resolution order checks
    assert.equal(
      resolveCanonicalAccountId("kinmencabin"),
      "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3"
    );
    assert.equal(
      resolveCanonicalAccountId("buyao2014"),
      "050039ee22d22544a3e69caca702e4f03523f909dbf98917ccc23fe57c31e83c"
    );
    assert.equal(Object.keys(DEFAULT_CANONICAL_ACCOUNT_IDS).length, 8);
    const customHex = "f".repeat(64);
    const overrideHex = "e".repeat(64);
    assert.equal(resolveCanonicalAccountId("kinmencabin", customHex, JSON.stringify({ kinmencabin: overrideHex })), customHex);
    assert.equal(resolveCanonicalAccountId("kinmencabin", null, JSON.stringify({ kinmencabin: overrideHex })), overrideHex);

    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      accountsRoot,
      caPem: "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n",
      serviceBearer: "b".repeat(64),
      pollIntervalMs: 1,
      sleep: async () => {},
      fetch: mockFetch,
      nowSec: () => fakeNowSec,
      // One account per group keeps this test on its single-account OAuth cache semantics.
      maxAccountsPerJob: 1,
      executor: {
        async callTool(name, args, opts) {
          if (name === "video_job_create") {
            seenAccountPins.push(args.account_pin);
            seenCredentials.push(opts.credentials);
            if (failExpiredOnceForKinmen && opts.account === "kinmencabin") {
              failExpiredOnceForKinmen = false;
              return { status: "not-run", code: "VMCP_CREDENTIALS_EXPIRED", charged: false, message: "expired" };
            }
            return { status: "ok", data: { job_id: `job_${opts.account}` } };
          }
          if (name === "video_consent_request") {
            return { status: "ok", data: { state: "granted", token: "c_tok", account_id: opts.credentials[0].account_id } };
          }
          if (name === "video_job_run") {
            return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          }
          if (name === "video_job_status") {
            return { status: "ok", data: { final: true, result: "ok" } };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) return { contents: [{ text: "{}" }] };
          return { contents: [{ blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }] };
        },
      },
    });

    // Note: provider.isConfigured() uses hasDiskCredentials() even without executor when checking real HTTP readiness:
    const httpProbeProvider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      accountsRoot,
      caPem: "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n",
      serviceBearer: "b".repeat(64),
    });
    assert.equal(httpProbeProvider.isConfigured(), true);
    assert.equal(httpProbeProvider.health().configured, true);

    // 2. First generate() fetches OAuth token once and sends canonical 64-hex account_id
    const out1 = await provider.generate({ taskId: "aitask_adc_1", prompt: "Warm teak hallway" });
    assert.equal(oauthFetchCalls, 1);
    assert.equal(out1.account, "kinmencabin");
    assert.equal(out1.accountId, DEFAULT_CANONICAL_ACCOUNT_IDS.kinmencabin);
    assert.equal(seenAccountPins[0], undefined, "unpinned: no account_pin");
    assert.equal(seenCredentials[0][0].account_id, DEFAULT_CANONICAL_ACCOUNT_IDS.kinmencabin);
    assert.equal(seenCredentials[0][0].access_token, "oauth_tok_1");

    // 3. Second generate() within TTL reuses cached access_token with zero OAuth fetches
    fakeNowSec += 600;
    const out2 = await provider.generate({ taskId: "aitask_adc_2", prompt: "Sunlit kitchen" });
    assert.equal(oauthFetchCalls, 1);
    assert.equal(out2.accountId, DEFAULT_CANONICAL_ACCOUNT_IDS.kinmencabin);
    assert.equal(seenCredentials[1][0].access_token, "oauth_tok_1");

    // 4. VMCP_CREDENTIALS_EXPIRED invalidates kinmencabin cache -> fails over to braworm (fetches braworm),
    //    and next call for kinmencabin re-fetches instead of using stale cached token
    failExpiredOnceForKinmen = true;
    const out3 = await provider.generate({ taskId: "aitask_adc_3", prompt: "Zen tea room" });
    assert.equal(out3.account, "braworm");
    assert.equal(out3.accountId, DEFAULT_CANONICAL_ACCOUNT_IDS.braworm);
    assert.equal(oauthFetchCalls, 2);

    const out4 = await provider.generate({ taskId: "aitask_adc_4", prompt: "Nordic loft" });
    assert.equal(out4.account, "kinmencabin");
    assert.equal(oauthFetchCalls, 3);
    assert.equal(seenCredentials[seenCredentials.length - 1][0].access_token, "oauth_tok_3");
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("video_job_status exits on poll #1 on settled/indeterminate/terminal outcomes without 900s timeout or retry", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_${Date.now()}_settled_indet`);
  mkdirSync(tempDir, { recursive: true });

  try {
    for (const tc of [
      {
        label: "phase=settled final=true outcome=indeterminate VMCP_REMOTE_UNDECIDED",
        statusRes: {
          status: "ok",
          code: "VMCP_OK",
          data: { phase: "settled", final: true, outcome: "indeterminate", code: "VMCP_REMOTE_UNDECIDED", message: "colab dropped" },
        },
        expectedCode: "VMCP_REMOTE_UNDECIDED",
        expectedOutcome: "indeterminate",
        expectedOutcomeClass: "indeterminate",
        expectedPhase: "settled",
      },
      {
        label: "phase=settled without final flag VMCP_SESSION_CREATE_UNDECIDED",
        statusRes: {
          status: "ok",
          code: "VMCP_OK",
          data: { phase: "settled", outcome: "indeterminate", code: "VMCP_SESSION_CREATE_UNDECIDED", message: "session create undecided" },
        },
        expectedCode: "VMCP_SESSION_CREATE_UNDECIDED",
        expectedOutcome: "indeterminate",
        expectedOutcomeClass: "indeterminate",
        expectedPhase: "settled",
      },
      {
        label: "phase=settled outcome=cancelled VMCP_CANCELLED",
        statusRes: {
          status: "ok",
          code: "VMCP_OK",
          data: { phase: "settled", final: true, outcome: "cancelled", code: "VMCP_CANCELLED", message: "job cancelled" },
        },
        expectedCode: "VMCP_CANCELLED",
        expectedOutcome: "cancelled",
        expectedOutcomeClass: "cancelled",
        expectedPhase: "settled",
      },
    ]) {
      let createCalls = 0;
      let statusPollCount = 0;
      const provider = createVgpuTxt2ImgProvider({
        dataDir: tempDir,
        pollIntervalMs: 1,
        sleep: async () => {},
        loadAccountCredentials: makeCredLoader(["kinmencabin", "braworm"]),
        executor: {
          async callTool(name) {
            if (name === "video_job_create") {
              createCalls += 1;
              return { status: "ok", data: { job_id: `job_${tc.expectedCode}` } };
            }
            if (name === "video_consent_request") return { status: "ok", data: { token: "tok" } };
            if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
            if (name === "video_job_status") {
              statusPollCount += 1;
              return tc.statusRes;
            }
            throw new Error(`Unexpected tool ${name}`);
          },
        },
      });

      const t0 = Date.now();
      await assert.rejects(
        () => provider.generate({ prompt: "minimalist room", execTimeoutSeconds: 900 }),
        (err) => {
          assert.equal(err.code, tc.expectedCode, `${tc.label}: code`);
          assert.notEqual(err.code, "VGPUMCP_POLL_TIMEOUT_UNKNOWN", `${tc.label}: must not time out`);
          assert.equal(err.details?.job_id, `job_${tc.expectedCode}`, `${tc.label}: job_id`);
          assert.equal(err.details?.outcome, tc.expectedOutcome, `${tc.label}: outcome`);
          assert.equal(err.details?.outcome_class, tc.expectedOutcomeClass, `${tc.label}: outcome_class`);
          assert.equal(err.details?.phase, tc.expectedPhase, `${tc.label}: phase`);
          return true;
        },
      );
      const elapsedMs = Date.now() - t0;
      assert.equal(statusPollCount, 1, `${tc.label}: must exit on poll #1`);
      assert.equal(createCalls, 1, `${tc.label}: must not retry/failover post-acceptance`);
      assert.ok(elapsedMs < 1000, `${tc.label}: elapsed ${elapsedMs}ms must be < 1000ms`);
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("warmRenew & warmStop: 8-account header, sanitized output, graceful empty/unsupported handling", async () => {
  const tempDir = join(__dirname, "data", `test-warm-helpers-${Date.now()}`);
  mkdirSync(tempDir, { recursive: true });
  const allAccounts = [...DEFAULT_TXT2IMG_ACCOUNT_PRIORITY];
  const calls = [];
  let mode = "ok";

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      loadAccountCredentials: makeCredLoader(allAccounts),
      executor: {
        async callTool(name, args, opts) {
          calls.push({ name, args, opts });
          if (mode === "unsupported_rpc") {
            const err = new Error("Tool video_warm_renew not found");
            err.code = "-32601";
            throw err;
          }
          if (mode === "unsupported_result") {
            return { status: "error", code: "VMCP_TOOL_NOT_FOUND", message: "unknown tool" };
          }
          if (mode === "empty") {
            return name === "video_warm_renew"
              ? { status: "empty", code: "VMCP_WARM_EMPTY", renewed: [] }
              : { status: "empty", code: "VMCP_WARM_EMPTY", stopped: [] };
          }
          if (name === "video_warm_renew") {
            return {
              status: "ok",
              code: "VMCP_OK",
              renewed: [
                {
                  lease_id: "lease_warm_1",
                  account_id: sha256Hex(Buffer.from("kinmencabin")),
                  warm_family: "sdxl-l4",
                  runtime_id: "rt_nonsecret_1",
                  state: "warm",
                  idle_deadline: "2026-11-26T04:00:00Z",
                  effective_stop_at: "2026-11-26T03:55:00Z",
                  token_expires_at: 1795665600,
                  idle_remaining_seconds: 14100,
                  access_token: "MUST_NOT_LEAK",
                  refresh_token: "MUST_NOT_LEAK",
                },
              ],
            };
          }
          if (name === "video_warm_stop") {
            return {
              status: "ok",
              code: "VMCP_OK",
              stopped: [
                {
                  lease_id: args.lease_id || "lease_warm_1",
                  account_id: sha256Hex(Buffer.from("kinmencabin")),
                  warm_family: "sdxl-l4",
                  runtime_id: "rt_nonsecret_1",
                  teardown_status: args.stop_after_current ? "stop_after_current_scheduled" : "ok",
                  access_token: "MUST_NOT_LEAK",
                },
              ],
            };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
      },
    });

    const renewOk = await provider.warmRenew();
    assert.equal(renewOk.status, "ok");
    assert.equal(renewOk.renewed.length, 1);
    assert.equal(renewOk.renewed[0].lease_id, "lease_warm_1");
    assert.equal(renewOk.renewed[0].account_label, "kinmencabin");
    assert.equal(renewOk.renewed[0].runtime_id, "rt_nonsecret_1");
    assert.equal(renewOk.renewed[0].idle_remaining_seconds, 14100);
    assert.equal("access_token" in renewOk.renewed[0], false);
    assert.equal("refresh_token" in renewOk.renewed[0], false);
    assert.equal(calls[0].name, "video_warm_renew");
    assert.deepEqual(calls[0].args, {});
    assert.equal(calls[0].opts.credentials.length, 8);

    const stopOk = await provider.warmStop({ leaseId: "lease_warm_1", stopAfterCurrent: true });
    assert.equal(stopOk.status, "ok");
    assert.equal(stopOk.stopped[0].teardown_status, "stop_after_current_scheduled");
    assert.equal("access_token" in stopOk.stopped[0], false);
    assert.deepEqual(calls[1].args, { lease_id: "lease_warm_1", stop_after_current: true });

    mode = "empty";
    const renewEmpty = await provider.warmRenew({ leaseId: "lease_missing" });
    assert.equal(renewEmpty.status, "empty");
    assert.deepEqual(renewEmpty.renewed, []);

    mode = "unsupported_rpc";
    const renewUnsupRpc = await provider.warmRenew();
    assert.equal(renewUnsupRpc.status, "unsupported");
    assert.deepEqual(renewUnsupRpc.renewed, []);

    mode = "unsupported_result";
    const stopUnsupRes = await provider.warmStop();
    assert.equal(stopUnsupRes.status, "unsupported");
    assert.deepEqual(stopUnsupRes.stopped, []);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("txt2img generate() propagates all non-secret warm receipt fields from result.json and video_job_status", async () => {
  const tempDir = join(__dirname, "data", `test-warm-receipt-${Date.now()}`);
  mkdirSync(tempDir, { recursive: true });
  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      pollIntervalMs: 1,
      sleep: async () => {},
      loadAccountCredentials: makeCredLoader(["kinmencabin"]),
      executor: {
        async callTool(name) {
          if (name === "video_job_create") return { status: "ok", data: { job_id: "job_warm_txt" } };
          if (name === "video_consent_request") return { status: "ok", data: { token: "tok", account_id: sha256Hex(Buffer.from("kinmencabin")) } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") {
            return {
              status: "ok",
              code: "VMCP_OK",
              data: {
                final: true,
                phase: "settled",
                outcome: "ok",
                result: {
                  status: "ok",
                  code: "VMCP_OK",
                  data: {
                    warm_reused: true,
                    warm_retained: true,
                    warm_lease_id: "lease_txt_1",
                    warm_family: "sdxl-l4",
                    runtime_id: "rt_txt_1",
                    prep_skipped: true,
                    prep_seconds: 0.4,
                    warm_queue_wait_ms: 12,
                    warm_idle_deadline: "2026-11-26T04:00:00Z",
                    warm_effective_stop_at: "2026-11-26T03:55:00Z",
                    teardown_deferred: true,
                  },
                },
              },
            };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) {
            const payload = Buffer.from(JSON.stringify({
              clips: [{ index: 1, sha256: SAMPLE_SHA, bytes: SAMPLE_PNG.length }],
              warm_reused: true,
              warm_retained: true,
              warm_lease_id: "lease_txt_1",
              warm_family: "sdxl-l4",
              runtime_id: "rt_txt_1",
              prep_skipped: true,
            }));
            return { contents: [{ uri, text: payload.toString("utf8"), _meta: { bytes: payload.length, sha256: sha256Hex(payload) } }] };
          }
          return { contents: [{ uri, blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }] };
        },
      },
    });

    const out = await provider.generate({ prompt: "warm reuse test", execTimeoutSeconds: 900 });
    assert.equal(out.warm_reused, true);
    assert.equal(out.warm_retained, true);
    assert.equal(out.warm_lease_id, "lease_txt_1");
    assert.equal(out.warm_family, "sdxl-l4");
    assert.equal(out.runtime_id, "rt_txt_1");
    assert.equal(out.prep_skipped, true);
    assert.equal(out.prep_seconds, 0.4);
    assert.equal(out.warm_queue_wait_ms, 12);
    assert.equal(out.warm_idle_deadline, "2026-11-26T04:00:00Z");
    assert.equal(out.warm_effective_stop_at, "2026-11-26T03:55:00Z");
    assert.equal(out.teardown_deferred, true);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("OAuth token cache proactively refreshes at >= 900s for jobs and < 1500s for warmRenew", async () => {
  assert.ok(DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS >= 900);
  assert.ok(WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS >= 1500);

  const tempDir = join(__dirname, "data", `test-token-margin-${Date.now()}`);
  const accountsRoot = join(tempDir, "accounts");
  const gcloudDir = join(accountsRoot, "fraworm", "gcloud");
  mkdirSync(gcloudDir, { recursive: true });
  writeFileSync(
    join(gcloudDir, "application_default_credentials.json"),
    JSON.stringify({ client_id: "cid", client_secret: "csec", refresh_token: "rtok" }),
  );

  let fakeNowSec = 1_700_000_000;
  let oauthCalls = 0;
  const sentTokens = [];
  const tokenCache = new Map();
  const frawormId = DEFAULT_CANONICAL_ACCOUNT_IDS.fraworm;
  // Seed cache with a token expiring in 500s (< 900s margin, would trigger vgpumcp token_near_expiry=600s!)
  tokenCache.set(frawormId, { account_id: frawormId, access_token: "stale_500s_tok", expires_at: fakeNowSec + 500 });

  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir,
      accountsRoot,
      accountPriority: ["fraworm"],
      bearerPath: join(tempDir, "bearer"),
      caPath: join(tempDir, "ca.pem"),
      serviceBearer: "svc_bearer",
      caPem: "dummy_ca",
      tokenCache,
      nowSec: () => fakeNowSec,
      pollIntervalMs: 1,
      sleep: async () => {},
      fetch: async (url) => {
        assert.equal(url, "https://oauth2.googleapis.com/token");
        oauthCalls += 1;
        return new Response(JSON.stringify({ access_token: `fresh_tok_${oauthCalls}`, expires_in: 3600 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
      executor: {
        async callTool(name, _args, opts) {
          sentTokens.push({ name, token: opts.credentials[0].access_token, expires_at: opts.credentials[0].expires_at });
          if (name === "video_job_create") return { status: "ok", data: { job_id: "job_margin_1" } };
          if (name === "video_consent_request") return { status: "ok", data: { token: "consent_tok", account_id: frawormId } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") {
            return { status: "ok", code: "VMCP_OK", data: { final: true, phase: "settled", outcome: "ok", result: { status: "ok", code: "VMCP_OK", data: { warm_retained: true } } } };
          }
          if (name === "video_warm_renew") {
            return {
              status: "ok",
              code: "VMCP_OK",
              data: {
                renewed: [{
                  lease_id: "wl_margin_1",
                  account_id: frawormId,
                  token_expires_at: opts.credentials[0].expires_at,
                  idle_remaining_seconds: 14000,
                }],
              },
            };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) {
            const payload = Buffer.from(JSON.stringify({ clips: [{ index: 1, sha256: SAMPLE_SHA, bytes: SAMPLE_PNG.length }] }));
            return { contents: [{ uri, text: payload.toString("utf8"), _meta: { bytes: payload.length, sha256: sha256Hex(payload) } }] };
          }
          return { contents: [{ uri, blob: SAMPLE_PNG.toString("base64"), _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_SHA } }] };
        },
      },
    });

    // 1. 500s token MUST be proactively refreshed before video_job_create (never sent!)
    await provider.generate({ prompt: "margin test", execTimeoutSeconds: 900 });
    assert.equal(oauthCalls, 1);
    assert.equal(sentTokens[0].token, "fresh_tok_1");
    assert.equal(sentTokens[0].expires_at, fakeNowSec + 3600);

    // 2. Advance 2400s -> 1200s remaining (> 900s, < 1500s): warmRenew MUST refresh so token_expires_at advances!
    fakeNowSec += 2400;
    const renewRes = await provider.warmRenew();
    assert.equal(renewRes.status, "ok");
    assert.equal(oauthCalls, 2);
    const renewCall = sentTokens.find((c) => c.name === "video_warm_renew");
    assert.equal(renewCall.token, "fresh_tok_2");
    assert.equal(renewCall.expires_at, fakeNowSec + 3600);
    assert.equal(renewRes.renewed[0].token_expires_at, fakeNowSec + 3600);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("MCP response envelope parsing: structuredContent and content[0].text with data.renewed/data.stopped", () => {
  const scEnvelope = {
    structuredContent: {
      status: "ok",
      code: "VMCP_OK",
      data: {
        renewed: [{ lease_id: "wl-sc-1", account_id: "aaaa", warm_family: "sdxl-base", runtime_id: "rt-1", idle_remaining_seconds: 14100 }],
      },
    },
  };
  const parsedSc = normalizeWarmRenewResult(scEnvelope);
  assert.equal(parsedSc.status, "ok");
  assert.equal(parsedSc.renewed.length, 1);
  assert.equal(parsedSc.renewed[0].lease_id, "wl-sc-1");

  const textEnvelope = {
    content: [
      {
        type: "text",
        text: JSON.stringify({
          status: "ok",
          code: "VMCP_OK",
          data: {
            stopped: [{ lease_id: "wl-txt-1", account_id: "bbbb", warm_family: "interior-restyle", runtime_id: "rt-2", teardown_status: "ok" }],
          },
        }),
      },
    ],
  };
  const parsedText = normalizeWarmStopResult(textEnvelope);
  assert.equal(parsedText.status, "ok");
  assert.equal(parsedText.stopped.length, 1);
  assert.equal(parsedText.stopped[0].lease_id, "wl-txt-1");
  assert.equal(parsedText.stopped[0].teardown_status, "ok");
});
