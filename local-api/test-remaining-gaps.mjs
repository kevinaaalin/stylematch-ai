import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  decodePng,
  encodePngRgb,
  ensurePanorama2to1Png,
  extractNodeImageTraits,
} from "./png-utils.mjs";
import { estimateRenovationBudget } from "./budget-estimator.mjs";
import { analyzeStyleMixImage } from "./stylemix-vision.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-gaps-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

function makeGradientRgbPng(width = 1024, height = 1024, offset = 0) {
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3;
      rgb[idx] = Math.min(255, Math.floor(((x + offset) % width) * 255 / width));
      rgb[idx + 1] = Math.min(255, Math.floor((y * 255) / height));
      rgb[idx + 2] = Math.min(255, 60 + ((x + y + offset) % 140));
    }
  }
  return encodePngRgb(width, height, rgb);
}

async function listenServer(server, hostOrPath = "127.0.0.1") {
  await new Promise((resolve) => {
    if (typeof hostOrPath === "string" && hostOrPath.startsWith("/")) {
      server.listen(hostOrPath, resolve);
    } else {
      server.listen(0, hostOrPath, resolve);
    }
  });
  return server.address();
}

async function waitForServer(origin) {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${origin}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Test API server failed to boot on ${origin}`);
}

async function killChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      resolve();
    }, 3000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test("png-utils encodes, decodes, cross-fades 2:1 panorama seam, and extracts 15-dim traits", async () => {
  const srcPng = makeGradientRgbPng(1024, 1024, 20);
  const erpPng = await ensurePanorama2to1Png(srcPng, { targetWidth: 2048, targetHeight: 1024 });
  const decoded = decodePng(erpPng);
  assert.equal(decoded.width, 2048);
  assert.equal(decoded.height, 1024);

  // Check periodic seam continuity between leftmost x=0 and rightmost x=width-1
  let maxSeamDiff = 0;
  for (let y = 0; y < decoded.height; y += 16) {
    const leftIdx = (y * decoded.width + 0) * 4;
    const rightIdx = (y * decoded.width + (decoded.width - 1)) * 4;
    for (let c = 0; c < 3; c += 1) {
      const diff = Math.abs(decoded.rgba[leftIdx + c] - decoded.rgba[rightIdx + c]);
      if (diff > maxSeamDiff) maxSeamDiff = diff;
    }
  }
  assert.ok(maxSeamDiff <= 2, `Expected periodic 2:1 panorama horizontal seam diff <= 2, got ${maxSeamDiff}`);

  const traits = extractNodeImageTraits(srcPng);
  assert.equal(traits.width, 1024);
  assert.equal(traits.height, 1024);
  assert.equal(Object.keys(traits.dimensions).length, 15);
  assert.ok(traits.dimensions.color?.value);
});

test("budget-estimator computes dynamic breakdowns varying by age, grade, and spaces", () => {
  const modern = estimateRenovationBudget({
    house_type: "大樓",
    house_age: "新成屋 (<5年)",
    square_footage: 30,
    material_grade: "基本款",
    spaces: ["客廳", "主臥"],
  });
  const oldHigh = estimateRenovationBudget({
    house_type: "老屋",
    house_age: "30年以上",
    square_footage: 30,
    material_grade: "頂級設計",
    spaces: ["客廳", "廚房", "衛浴", "主臥"],
  });
  assert.ok(oldHigh.estimated_total_twd > modern.estimated_total_twd);
  assert.ok(oldHigh.base_engineering_share > modern.base_engineering_share);
  const sumPct = oldHigh.spaces.reduce((acc, item) => acc + item.value, 0);
  assert.ok(Math.abs(sumPct - 100) <= 0.6, `Expected sum near 100, got ${sumPct}`);
});

test("parse_floorplan_geometry.py executes without scipy using pure-NumPy fallback", () => {
  const fpPath = join(scratchRoot, "floorplan-test.png");
  const fpOutPath = join(scratchRoot, "floorplan-out.json");
  const w = 320;
  const h = 240;
  const rgb = Buffer.alloc(w * h * 3, 250);
  // Draw dark outer rectangular wall frame
  for (let x = 20; x < 300; x += 1) {
    for (let t = 0; t < 6; t += 1) {
      const topIdx = ((20 + t) * w + x) * 3;
      const botIdx = ((214 + t) * w + x) * 3;
      rgb[topIdx] = rgb[topIdx + 1] = rgb[topIdx + 2] = 20;
      rgb[botIdx] = rgb[botIdx + 1] = rgb[botIdx + 2] = 20;
    }
  }
  for (let y = 20; y < 220; y += 1) {
    for (let t = 0; t < 6; t += 1) {
      const lIdx = (y * w + (20 + t)) * 3;
      const rIdx = (y * w + (294 + t)) * 3;
      rgb[lIdx] = rgb[lIdx + 1] = rgb[lIdx + 2] = 20;
      rgb[rIdx] = rgb[rIdx + 1] = rgb[rIdx + 2] = 20;
    }
  }
  writeFileSync(fpPath, encodePngRgb(w, h, rgb));

  const res = spawnSync("python3", [join(__dirname, "scripts", "parse_floorplan_geometry.py"), "--input", fpPath, "--output", fpOutPath], { encoding: "utf8" });
  assert.equal(res.status, 0, `parse_floorplan_geometry.py failed: ${res.stderr}`);
  const parsed = JSON.parse(readFileSync(fpOutPath, "utf8"));
  assert.equal(parsed.parser.source_width_px, 320);
  assert.ok(Array.isArray(parsed.walls) && parsed.walls.length >= 2);
});

test("stylemix-vision analyzes base64 image without CLIP weights via local PIL/Node analyzer", async () => {
  const imgBuf = makeGradientRgbPng(160, 120, 40);
  const analysis = await analyzeStyleMixImage({
    image: `data:image/png;base64,${imgBuf.toString("base64")}`,
  }, {
    python: "python3",
    script: join(__dirname, "stylemix-vision.py"),
  });
  assert.ok(["local-pil-trait-analyzer-v1", "local-node-trait-analyzer-v1", "open-clip-ViT-B-32"].includes(analysis.method));
  assert.equal(Object.keys(analysis.dimensions).length, 15);
  assert.ok(analysis.dimensions.color?.value);
});

test("end-to-end server routes: vgpumcp panorama, img2img + fallback, member features, billing, TWCID, email, and connectors", async (t) => {
  const tlsDir = join(scratchRoot, "tls");
  const dataDir = join(scratchRoot, "api-data");
  const davRoot = join(scratchRoot, "dav-storage");
  mkdirSync(tlsDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(davRoot, { recursive: true });

  // 1. Self-signed TLS cert for mock vgpumcp HTTPS server
  const keyPath = join(tlsDir, "key.pem");
  const certPath = join(tlsDir, "cert.pem");
  const sslRes = spawnSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", keyPath, "-out", certPath,
    "-days", "1", "-subj", "/CN=127.0.0.1",
    "-addext", "subjectAltName=IP:127.0.0.1",
  ], { encoding: "utf8" });
  assert.equal(sslRes.status, 0, `openssl failed: ${sslRes.stderr}`);

  const bearerPath = join(tlsDir, "vgpu-bearer");
  writeFileSync(bearerPath, `${"a".repeat(64)}\n`, "utf8");

  const txtOutputPng = makeGradientRgbPng(1024, 1024, 0);
  const txtOutputSha = createHash("sha256").update(txtOutputPng).digest("hex");
  const restyleInputPng = makeGradientRgbPng(1216, 832, 10);
  const restyleOutputPng = makeGradientRgbPng(1216, 832, 180);
  const restyleOutputSha = createHash("sha256").update(restyleOutputPng).digest("hex");

  let mockTxtCalls = 0;
  const mockHttpsMcp = createHttpsServer({
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
  }, (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const msg = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      if (msg.method === "initialize") {
        res.writeHead(200, { "Content-Type": "application/json", "mcp-session-id": "mock_sess_1" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock-vgpu", version: "1.0" } } }));
        return;
      }
      if (msg.method === "notifications/initialized") {
        res.writeHead(202);
        res.end();
        return;
      }
      if (msg.method === "tools/call") {
        const name = msg.params?.name;
        if (name === "video_job_create") {
          mockTxtCalls += 1;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { job_id: `vjob_${mockTxtCalls}` } } } }));
          return;
        }
        if (name === "video_consent_request") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { request_id: "creq_1", token: "ctok_1" } } } }));
          return;
        }
        if (name === "video_consent_grant") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { token: "ctok_1" } } } }));
          return;
        }
        if (name === "video_job_run") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } } } }));
          return;
        }
        if (name === "video_job_status") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { final: true, result: "ok" } } } }));
          return;
        }
      }
      if (msg.method === "resources/read") {
        const uri = msg.params?.uri || "";
        if (uri.endsWith("result.json")) {
          const jsonBytes = Buffer.from(JSON.stringify({ clips: [{ index: 1, sha256: txtOutputSha, bytes: txtOutputPng.length }] }), "utf8");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: { contents: [{ text: jsonBytes.toString("utf8"), _meta: { bytes: jsonBytes.length, sha256: createHash("sha256").update(jsonBytes).digest("hex") } }] },
          }));
          return;
        }
        if (uri.endsWith("output/clip_1.png")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: { contents: [{ blob: txtOutputPng.toString("base64"), _meta: { bytes: txtOutputPng.length, sha256: txtOutputSha } }] },
          }));
          return;
        }
      }
      res.writeHead(404).end();
    });
  });

  // 2. Mock WebDAV Unix Domain Socket for videomcp-adapter
  const davSockPath = join(scratchRoot, "dav.sock");
  const mockDav = createHttpServer((req, res) => {
    const cleanPath = decodeURIComponent((req.url || "/").split("?")[0]).replace(/^\/+/, "");
    const target = join(davRoot, cleanPath);
    if (req.method === "MKCOL") {
      mkdirSync(target, { recursive: true });
      res.writeHead(201).end();
      return;
    }
    if (req.method === "PUT") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, Buffer.concat(chunks));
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

  // 3. Mock stdio script for videomcp-adapter (`VIDEOMCP_COMMAND`)
  const restyleFlagFile = join(scratchRoot, "restyle-mode.txt");
  writeFileSync(restyleFlagFile, "ok", "utf8");
  mkdirSync(join(davRoot, "outputs", "mock"), { recursive: true });
  const mockRestyleOutPath = join(davRoot, "outputs", "mock", "clip_1.png");
  writeFileSync(mockRestyleOutPath, restyleOutputPng);

  const mockVideoMcpScript = join(scratchRoot, "mock-videomcp-stdio.mjs");
  writeFileSync(mockVideoMcpScript, `#!/usr/bin/env node
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";
const rl = createInterface({ input: process.stdin });
const flagFile = ${JSON.stringify(restyleFlagFile)};
const outSha = ${JSON.stringify(restyleOutputSha)};
let seq = 0;
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock-vmcp", version: "1.0" } } }) + "\\n");
    return;
  }
  if (msg.method === "notifications/initialized") return;
  if (msg.method === "tools/call") {
    const name = msg.params?.name;
    const mode = readFileSync(flagFile, "utf8").trim();
    if (name === "vgpumcp_cache_provision") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { dav_path: "" } } } }) + "\\n");
      return;
    }
    if (name === "video_job_create") {
      if (mode === "fail_pres1") {
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "error", code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE", message: "mock pre-s1 refusal", data: { retryable: false } } } }) + "\\n");
        return;
      }
      seq += 1;
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_OK", data: { job_id: "vmcp_restyle_" + seq } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_request") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { request_id: "vcreq_1", token: "vctok_1" } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_grant") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { token: "vctok_1" } } } }) + "\\n");
      return;
    }
    if (name === "video_job_run") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } } } }) + "\\n");
      return;
    }
    if (name === "video_job_status") {
      process.stdout.write(JSON.stringify({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          structuredContent: {
            status: "ok",
            code: "VMCP_OK",
            data: {
              final: true,
              result: {
                status: "ok",
                code: "VMCP_OK",
                data: {
                  clips: [{ index: 1, status: "ok", sha256: outSha, path: "outputs/mock/clip_1.png" }],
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

  const httpsAddr = await listenServer(mockHttpsMcp, "127.0.0.1");
  await listenServer(mockDav, davSockPath);

  const probeServer = createHttpServer();
  const apiAddr = await listenServer(probeServer, "127.0.0.1");
  await new Promise((r) => probeServer.close(r));
  const origin = `http://127.0.0.1:${apiAddr.port}`;

  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      ISAFE_API_PORT: String(apiAddr.port),
      ISAFE_DB_PATH: join(dataDir, "gaps.db"),
      ISAFE_DATA_DIR: dataDir,
      ISAFE_LOCAL_TOKEN: "gaps-local-token",
      AI_IMAGE_PROVIDER: "vgpumcp",
      VGPU_CLIENT_SERVER: `https://127.0.0.1:${httpsAddr.port}/mcp`,
      VGPU_SERVICE_ID: "stylematch-test",
      VGPU_CLIENT_CA: certPath,
      VGPU_SERVICE_BEARER_FILE: bearerPath,
      VGPU_TXT2IMG_ACCOUNT_PRIORITY: "kinmencabin",
      VGPU_TXT2IMG_CREDENTIALS_JSON: JSON.stringify({
        kinmencabin: {
          access_token: "mock_tok",
          expires_at: 9999999999,
          account_id: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3",
        },
      }),
      STYLEMATCH_VIDEOMCP_RUN_ENABLED: "true",
      STYLEMATCH_POINTS_ENFORCED: "false",
      STYLEMATCH_VGPUMCP_DAV_SOCKET: davSockPath,
      VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin",
      VIDEOMCP_COMMAND: JSON.stringify([process.execPath, mockVideoMcpScript]),
    },
    stdio: "ignore",
  });

  try {
    await waitForServer(origin);

    // Health & capability endpoints
    const health = await (await fetch(`${origin}/api/v1/ai/health`)).json();
    assert.equal(health.adapter, "vgpumcp");
    assert.equal(health.panorama_provider, "vgpumcp");
    assert.equal(health.img2img_provider, "vgpumcp_restyle");
    assert.equal(health.vgpumcp.configured, true);

    const schema = await (await fetch(`${origin}/api/v1/ai/direction-completion/schema`)).json();
    assert.equal(schema.concept_generation_enabled, true);

    const visionHealth = await (await fetch(`${origin}/api/v1/ai/style-vision/health`)).json();
    assert.equal(visionHealth.status, "ready");
    assert.equal(visionHealth.adapter, "local_pil_trait_analyzer_v1");

    // Register + verify member
    const regRes = await fetch(`${origin}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "member@example.com", password: "Password123!", name: "Gap Tester" }),
    });
    assert.equal(regRes.status, 201);
    const reg = await regRes.json();
    const { DatabaseSync } = await import("node:sqlite");
    const directDb = new DatabaseSync(join(dataDir, "gaps.db"));
    directDb.prepare("UPDATE users SET email_verified=1 WHERE user_id=?").run(reg.user.user_id);
    directDb.close();

    const memberHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${reg.token}`,
      "X-Tenant-Id": "tenant_local_tigi",
      "X-Organization-Id": "org_local_headquarter",
      "X-User-Id": reg.user.user_id,
      "X-Member-Tier": "certified_member",
      "X-Server-Role": "headquarter",
      "X-Case-Role": "designer",
      "X-Case-Authorization": "*",
      "X-Purpose": "gaps_e2e_test",
      "X-Consent-Ref": "consent_gaps_e2e",
      "X-Trace-Id": "tr_gaps_e2e",
    };

    // Sync a project for this verified user
    const syncRes = await fetch(`${origin}/api/v1/user/projects/sync`, {
      method: "POST",
      headers: memberHeaders,
      body: JSON.stringify({ projects: [{ project_id: "P-GAPS-1", case_code: "CASE-GAPS-1", house_type: "大樓" }], styleTests: [] }),
    });
    assert.equal(syncRes.status, 200);

    // 1. Panorama equirectangular_2_1 generation via mock vgpumcp + sandbox unlock
    const panoRes = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: { ...memberHeaders, "Idempotency-Key": "idem-pano-1" },
      body: JSON.stringify({
        stylematch_project_id: "P-GAPS-1",
        prompt: "Seamless 360 degree Nordic living room",
        output_type: "equirectangular_2_1",
        width: 1536,
        height: 768,
      }),
    });
    assert.equal(panoRes.status, 202);
    const panoCreated = await panoRes.json();
    let panoTask = panoCreated.task;
    for (let i = 0; i < 250 && ["queued", "running"].includes(panoTask.status); i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      panoTask = (await (await fetch(`${origin}/api/v1/ai/image-tasks/${panoTask.ai_task_id}`, { headers: memberHeaders })).json()).task;
    }
    assert.equal(panoTask.status, "completed", `Panorama task failed: ${panoTask.error}`);
    assert.equal(panoTask.provider_id, "vgpumcp");
    assert.equal(panoTask.width, 1536);
    assert.equal(panoTask.height, 768);
    assert.equal(panoTask.quality_report?.technical_status, "passed");

    const sbRes = await fetch(`${origin}/api/v1/ai/image-tasks/${panoTask.ai_task_id}/sandbox-checkout`, {
      method: "POST",
      headers: memberHeaders,
      body: JSON.stringify({ payment_method: "sandbox_dev" }),
    });
    assert.equal(sbRes.status, 200);
    assert.equal((await sbRes.json()).entitlement.download_unlocked, true);
    const imgDownload = await fetch(`${origin}/api/v1/ai/image-tasks/${panoTask.ai_task_id}/image?download=1`, { headers: memberHeaders });
    assert.equal(imgDownload.status, 200);
    const downloadedBuf = Buffer.from(await imgDownload.arrayBuffer());
    const downloadedDecoded = decodePng(downloadedBuf);
    assert.equal(downloadedDecoded.width, 1536);
    assert.equal(downloadedDecoded.height, 768);

    // 2. source_media_urls img2img via mock videomcp (restyle)
    const img2imgRes = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: { ...memberHeaders, "Idempotency-Key": "idem-img2img-1" },
      body: JSON.stringify({
        stylematch_project_id: "P-GAPS-1",
        prompt: "Japandi living room warm oak wood",
        output_type: "perspective_draft",
        source_media_urls: [`data:image/png;base64,${restyleInputPng.toString("base64")}`],
      }),
    });
    assert.equal(img2imgRes.status, 202);
    let imgTask = (await img2imgRes.json()).task;
    for (let i = 0; i < 120 && ["queued", "running"].includes(imgTask.status); i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      imgTask = (await (await fetch(`${origin}/api/v1/ai/image-tasks/${imgTask.ai_task_id}`, { headers: memberHeaders })).json()).task;
    }
    assert.equal(imgTask.status, "completed", `img2img task failed: ${imgTask.error}`);
    assert.equal(imgTask.provider_id, "vgpumcp");

    // 3. img2img fallback to reference-conditioned txt2img-sdxl-colab when videomcp refuses pre-S1
    writeFileSync(restyleFlagFile, "fail_pres1", "utf8");
    const fbRes = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: { ...memberHeaders, "Idempotency-Key": "idem-img2img-fallback" },
      body: JSON.stringify({
        stylematch_project_id: "P-GAPS-1",
        prompt: "Modern minimalist kitchen",
        output_type: "perspective_draft",
        source_media_urls: [`data:image/png;base64,${restyleInputPng.toString("base64")}`],
      }),
    });
    assert.equal(fbRes.status, 202);
    let fbTask = (await fbRes.json()).task;
    for (let i = 0; i < 250 && ["queued", "running"].includes(fbTask.status); i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      fbTask = (await (await fetch(`${origin}/api/v1/ai/image-tasks/${fbTask.ai_task_id}`, { headers: memberHeaders })).json()).task;
    }
    assert.equal(fbTask.status, "completed", `img2img fallback failed: ${fbTask.error}`);
    assert.equal(fbTask.model_id, "txt2img-sdxl-colab");

    // 4. Phone OTP send + verify, LINE bind, identity unbind
    const otpSend = await fetch(`${origin}/api/v1/user/bind/phone/send`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ phone: "0912345678" }),
    });
    assert.equal(otpSend.status, 200);
    const otpData = await otpSend.json();
    assert.ok(otpData.dev_code);

    const otpVerify = await fetch(`${origin}/api/v1/user/bind/phone/verify`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ phone: "0912345678", code: otpData.dev_code }),
    });
    assert.equal(otpVerify.status, 200);
    assert.equal((await otpVerify.json()).phone, "+886912345678");

    const lineBind = await fetch(`${origin}/api/v1/user/bind/line`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ line_user_id: "U1234567890", display_name: "Line Tester" }),
    });
    assert.equal(lineBind.status, 200);

    const unbindLine = await fetch(`${origin}/api/v1/user/identities/line`, { method: "DELETE", headers: memberHeaders });
    assert.equal(unbindLine.status, 200);

    // 5. Subscription, payment methods, and workspace members CRUD
    const subPut = await fetch(`${origin}/api/v1/user/subscription`, {
      method: "PUT", headers: memberHeaders, body: JSON.stringify({ plan_id: "business", point_balance: 500 }),
    });
    assert.equal(subPut.status, 200);
    assert.equal((await subPut.json()).subscription.plan_id, "business");

    const pmPost = await fetch(`${origin}/api/v1/user/payment-methods`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ method_type: "bank_transfer", label: "公司匯款", bank_code: "822", account_suffix: "12345" }),
    });
    assert.equal(pmPost.status, 201);
    const pmCreated = await pmPost.json();
    assert.equal((await (await fetch(`${origin}/api/v1/user/payment-methods`, { headers: memberHeaders })).json()).payment_methods.length, 1);
    const pmDel = await fetch(`${origin}/api/v1/user/payment-methods/${pmCreated.payment_method.method_id}`, { method: "DELETE", headers: memberHeaders });
    assert.equal(pmDel.status, 200);

    const memPost = await fetch(`${origin}/api/v1/stylematch/workspace/members`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ name: "Designer A", email: "des@example.com", role: "Designer" }),
    });
    assert.equal(memPost.status, 201);
    const memId = (await memPost.json()).member.member_id;
    const memPut = await fetch(`${origin}/api/v1/stylematch/workspace/members/${memId}`, {
      method: "PUT", headers: memberHeaders, body: JSON.stringify({ role: "Admin" }),
    });
    assert.equal(memPut.status, 200);
    assert.equal((await memPut.json()).member.role, "Admin");
    const memDel = await fetch(`${origin}/api/v1/stylematch/workspace/members/${memId}`, { method: "DELETE", headers: memberHeaders });
    assert.equal(memDel.status, 200);

    // 6. Payment order sandbox confirm + TWCID directory & confirm + budget estimate + transactional email
    const orderCreate = await fetch(`${origin}/api/v1/stylematch/projects/P-GAPS-1/payment-orders`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ plan_id: "single", amount: 299900, currency: "twd" }),
    });
    assert.equal(orderCreate.status, 201);
    const orderObj = await orderCreate.json();
    const orderConfirm = await fetch(`${origin}/api/v1/stylematch/payment-orders/${orderObj.order_id}/confirm`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ payment_method: "sandbox_dev" }),
    });
    assert.equal(orderConfirm.status, 200);
    const orderConfirmJson = await orderConfirm.json();
    assert.equal(orderConfirmJson.order?.status, "paid");
    assert.equal(orderConfirmJson.sandbox_mode, true);

    const membersDir = await (await fetch(`${origin}/api/v1/stylematch/twcid/members`)).json();
    assert.ok(membersDir.members.length >= 1);
    const matchCreate = await fetch(`${origin}/api/v1/stylematch/projects/P-GAPS-1/twcid/matches`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ summary: { case_code: "CASE-GAPS-1" } }),
    });
    assert.equal(matchCreate.status, 201);
    const matchObj = await matchCreate.json();
    const matchConfirm = await fetch(`${origin}/api/v1/stylematch/twcid/matches/${matchObj.match_request_id}/confirm`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ member_id: membersDir.members[0].member_id }),
    });
    assert.equal(matchConfirm.status, 200);
    assert.equal((await matchConfirm.json()).status, "confirmed");

    const budgetRes = await fetch(`${origin}/api/v1/stylematch/budget-estimate`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ house_type: "透天", house_age: "30年以上", square_footage: 40, material_grade: "高級設計款" }),
    });
    assert.ok(budgetRes.status === 200);
    assert.ok((await budgetRes.json()).estimated_total_twd > 0);

    const emailRes = await fetch(`${origin}/api/v1/stylematch/notifications/email`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: "homeowner@example.com", subject: "提案通知", body: "您的需求已收件" }),
    });
    assert.equal(emailRes.status, 201);
    assert.equal((await emailRes.json()).success, true);

    // 7. External connector trigger_ai_render
    const sesRes = await fetch(`${origin}/api/v1/stylematch/projects/P-GAPS-1/connectors/sketchup/session`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ external_project_ref: "skp-gap" }),
    });
    assert.equal(sesRes.status, 201);
    const connId = (await sesRes.json()).connection_id;
    const scnRes = await fetch(`${origin}/api/v1/stylematch/connectors/${connId}/scenes`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ external_scene_ref: "S1", viewport_ref: "local://s1.png", camera: { position: [4, 3, 2.8], target: [0, 0, 1.2], fov: 60, eye_height: 1.6 }, material_refs: [] }),
    });
    assert.equal(scnRes.status, 201);
    const scnId = (await scnRes.json()).scene_id;
    const rndRes = await fetch(`${origin}/api/v1/stylematch/connectors/${connId}/render`, {
      method: "POST", headers: memberHeaders, body: JSON.stringify({ scene_id: scnId, trigger_ai_render: true, style: "北歐風" }),
    });
    assert.equal(rndRes.status, 202);
    const rndObj = await rndRes.json();
    assert.ok(rndObj.ai_task?.ai_task_id);
  } finally {
    await killChild(child);
    mockHttpsMcp.close();
    mockDav.close();
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});
