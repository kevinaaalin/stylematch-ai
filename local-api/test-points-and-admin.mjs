import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { encodePngRgb } from "./png-utils.mjs";
import { createPointsLedger } from "./points-ledger.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-points-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

function makeGradientPng(width = 1024, height = 1024, offset = 0) {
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

test("points-ledger unit: wallet creation, signup_bonus, last-admin guard, spend and idempotent refund", () => {
  const unitDbPath = join(scratchRoot, "unit-ledger.db");
  const unitDb = new DatabaseSync(unitDbPath);
  unitDb.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      email_verified INTEGER NOT NULL DEFAULT 1,
      name TEXT,
      avatar_url TEXT,
      tier TEXT NOT NULL DEFAULT 'free',
      role TEXT NOT NULL DEFAULT 'user',
      token_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE user_subscriptions (
      user_id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL DEFAULT 'free',
      point_balance INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      auto_renew INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      updated_at TEXT NOT NULL
    );
  `);
  const ts = "2026-11-23T00:00:00.000Z";
  unitDb.prepare("INSERT INTO users (user_id, email, name, tier, role, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
    .run("usr_admin1", "soleadmin@example.com", "Sole Admin", "free", "user", ts, ts);
  unitDb.prepare("INSERT INTO users (user_id, email, name, tier, role, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
    .run("usr_mem1", "member@example.com", "Member One", "free", "user", ts, ts);

  const ledger = createPointsLedger(unitDb, {
    env: {
      STYLEMATCH_SIGNUP_BONUS_POINTS: "25",
      STYLEMATCH_POINTS_ENFORCED: "true",
      STYLEMATCH_ADMIN_EMAILS: "",
    },
  });
  unitDb.prepare("UPDATE users SET is_admin = 1 WHERE user_id = ?").run("usr_admin1");

  // Sole admin cannot be demoted
  assert.throws(
    () => ledger.updateMemberRole({ targetUserId: "usr_admin1", isAdmin: false }),
    (err) => err.code === "CANNOT_DEMOTE_LAST_ADMIN" && err.status === 400
  );

  // STYLEMATCH_ADMIN_EMAILS persists is_admin = 1 in DB for existing users on startup
  unitDb.prepare("INSERT INTO users (user_id, email, name, tier, role, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
    .run("usr_env_pre", "presetadmin@example.com", "Preset Env Admin", "free", "user", ts, ts);
  createPointsLedger(unitDb, {
    env: {
      STYLEMATCH_SIGNUP_BONUS_POINTS: "25",
      STYLEMATCH_POINTS_ENFORCED: "true",
      STYLEMATCH_ADMIN_EMAILS: "presetadmin@example.com",
    },
  });
  const preAdminRow = unitDb.prepare("SELECT is_admin FROM users WHERE user_id = ?").get("usr_env_pre");
  assert.equal(preAdminRow.is_admin, 1);

  // Signup bonus granted once
  const w1 = ledger.ensureWallet("usr_mem1");
  assert.equal(w1.balance, 25);
  const w2 = ledger.ensureWallet("usr_mem1");
  assert.equal(w2.balance, 25);

  // Spend + idempotent spend + idempotent refund
  const sp1 = ledger.spendForFeature({ userId: "usr_mem1", featureKey: "ai_img2img", referenceId: "task_1" });
  assert.equal(sp1.charged, 10);
  assert.equal(sp1.balance_after, 15);
  const spDup = ledger.spendForFeature({ userId: "usr_mem1", featureKey: "ai_img2img", referenceId: "task_1" });
  assert.equal(spDup.already_charged, true);
  assert.equal(ledger.getBalance("usr_mem1"), 15);

  const ref1 = ledger.refundFeature({ userId: "usr_mem1", referenceId: "task_1", reason: "GPU failure" });
  assert.equal(ref1.refunded, true);
  assert.equal(ref1.balance_after, 25);
  const ref2 = ledger.refundFeature({ userId: "usr_mem1", referenceId: "task_1", reason: "GPU failure" });
  assert.equal(ref2.refunded, false);
  assert.equal(ref2.already_refunded, true);
  assert.equal(ledger.getBalance("usr_mem1"), 25);

  // Pricing 2026-11-24: ai_direction_fill bills 10 pts per generated direction (units), idempotent + refundable
  const dir2 = ledger.spendForFeature({ userId: "usr_mem1", featureKey: "ai_direction_fill", referenceId: "task_dir", units: 2 });
  assert.equal(dir2.charged, 20);
  assert.equal(dir2.balance_after, 5);
  const dir2Dup = ledger.spendForFeature({ userId: "usr_mem1", featureKey: "ai_direction_fill", referenceId: "task_dir", units: 2 });
  assert.equal(dir2Dup.already_charged, true);
  assert.equal(dir2Dup.charged, 20);
  assert.equal(ledger.getBalance("usr_mem1"), 5);
  assert.throws(() => ledger.spendForFeature({ userId: "usr_mem1", featureKey: "ai_direction_fill", referenceId: "task_dir4", units: 4 }), (err) => err.code === "INSUFFICIENT_POINTS" && err.details.required_points === 40);
  assert.equal(ledger.refundFeature({ userId: "usr_mem1", referenceId: "task_dir", reason: "GPU failure" }).amount, 20);
  assert.equal(ledger.getBalance("usr_mem1"), 25);

  // EOY promo unit tests: expired promo -> inactive; active promo -> granted once & never sets is_admin
  const expiredLedger = createPointsLedger(unitDb, {
    env: {
      STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "100",
      STYLEMATCH_FIRST_LOGIN_BONUS_END: "2025-01-01T00:00:00Z",
    },
  });
  const expRes = expiredLedger.maybeGrantFirstLoginBonus({
    userId: "usr_mem1",
    email: "member@example.com",
    ip: "198.51.100.1",
    loginMethod: "password",
  });
  assert.equal(expRes.awarded, 0);
  assert.equal(expRes.status, "inactive");

  const activeLedger = createPointsLedger(unitDb, {
    env: {
      STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "100",
      STYLEMATCH_FIRST_LOGIN_BONUS_IP_CAP: "1",
      STYLEMATCH_IP_DISTINCT_ACCOUNTS_24H_MAX: "2",
    },
  });
  const grant1 = activeLedger.maybeGrantFirstLoginBonus({
    userId: "usr_mem1",
    email: "member@example.com",
    ip: "198.51.100.99",
    loginMethod: "password",
  });
  assert.equal(grant1.awarded, 100);
  assert.equal(grant1.status, "granted");
  assert.equal(grant1.balance_after, 125);
  assert.equal(unitDb.prepare("SELECT is_admin FROM users WHERE user_id = ?").get("usr_mem1").is_admin, 0);

  const grantDup = activeLedger.maybeGrantFirstLoginBonus({
    userId: "usr_mem1",
    email: "member@example.com",
    ip: "198.51.100.99",
    loginMethod: "password",
  });
  assert.equal(grantDup.awarded, 0);
  assert.equal(grantDup.status, "already_claimed");
  assert.equal(activeLedger.getBalance("usr_mem1"), 125);

  // Usage cost calculation unit check
  activeLedger.recordUsageCostStart({
    userId: "usr_mem1",
    email: "member@example.com",
    featureKey: "ai_img2img",
    referenceId: "unit_cost_1",
    pointsCharged: 10,
    provider: "vgpumcp",
    modelName: "interior-restyle-colab",
  });
  const finCost = activeLedger.finalizeUsageCost({
    referenceId: "unit_cost_1",
    status: "completed",
    colabAccount: "colab_a",
    gpuSeconds: 30,
    computeUnits: 0.5,
    inputTokens: 1000,
    outputTokens: 2000,
    imageCount: 1,
  });
  // 0.5 * 0.10 + (1000/1000)*0.0005 + (2000/1000)*0.0015 = 0.05 + 0.0005 + 0.003 = 0.0535 USD
  assert.equal(finCost.estimated_cost_usd, 0.0535);
  assert.equal(finCost.estimated_cost_twd, Number((0.0535 * 32.5).toFixed(4)));
  assert.equal(finCost.total_tokens, 3000);

  unitDb.close();
});

test("points wallet, admin top-up console, feature enforcement, and failure refund E2E", async () => {
  const dataDir = join(scratchRoot, "api-data");
  const tlsDir = join(scratchRoot, "tls");
  const davRoot = join(scratchRoot, "dav-root");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(tlsDir, { recursive: true });
  mkdirSync(davRoot, { recursive: true });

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
  writeFileSync(bearerPath, `${"b".repeat(64)}\n`, "utf8");

  const txtPng = makeGradientPng(1024, 1024, 5);
  const txtSha = createHash("sha256").update(txtPng).digest("hex");
  const restyleInputPng = makeGradientPng(1216, 832, 15);
  const restyleOutPng = makeGradientPng(1216, 832, 175);
  const restyleOutSha = createHash("sha256").update(restyleOutPng).digest("hex");

  let vgpuTxtMode = "ok"; // "ok" | "fail_pres1"
  let vgpuTxtSubmitCount = 0;

  const mockHttpsMcp = createHttpsServer({
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
  }, (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const msg = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      if (msg.method === "initialize") {
        res.writeHead(200, { "Content-Type": "application/json", "mcp-session-id": "mock_pts_sess" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock-vgpu", version: "1.0" } } }));
        return;
      }
      if (msg.method === "notifications/initialized") {
        res.writeHead(202).end();
        return;
      }
      if (msg.method === "tools/call") {
        const name = msg.params?.name;
        if (name === "video_job_create") {
          vgpuTxtSubmitCount += 1;
          if (vgpuTxtMode === "fail_pres1") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "error", code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE", message: "mock cooldown refusal" } } }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { job_id: `pts_vjob_${vgpuTxtSubmitCount}` } } } }));
          return;
        }
        if (name === "video_consent_request") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { request_id: "creq_pts_1", token: "ctok_pts_1" } } } }));
          return;
        }
        if (name === "video_consent_grant") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { token: "ctok_pts_1" } } } }));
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
          const jsonBytes = Buffer.from(JSON.stringify({ clips: [{ index: 1, sha256: txtSha, bytes: txtPng.length }] }), "utf8");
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
            result: { contents: [{ blob: txtPng.toString("base64"), _meta: { bytes: txtPng.length, sha256: txtSha } }] },
          }));
          return;
        }
      }
      res.writeHead(404).end();
    });
  });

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

  const vmcpModeFile = join(scratchRoot, "vmcp-mode.txt");
  const vmcpCountFile = join(scratchRoot, "vmcp-runs.txt");
  writeFileSync(vmcpModeFile, "ok", "utf8");
  writeFileSync(vmcpCountFile, "0", "utf8");
  mkdirSync(join(davRoot, "outputs", "mock"), { recursive: true });
  writeFileSync(join(davRoot, "outputs", "mock", "clip_1.png"), restyleOutPng);

  const mockVideoScript = join(scratchRoot, "mock-videomcp.mjs");
  writeFileSync(mockVideoScript, `#!/usr/bin/env node
import { createInterface } from "node:readline";
import { readFileSync, writeFileSync } from "node:fs";
const rl = createInterface({ input: process.stdin });
const modeFile = ${JSON.stringify(vmcpModeFile)};
const countFile = ${JSON.stringify(vmcpCountFile)};
const outSha = ${JSON.stringify(restyleOutSha)};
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
    const mode = readFileSync(modeFile, "utf8").trim();
    if (name === "vgpumcp_cache_provision") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { dav_path: "" } } } }) + "\\n");
      return;
    }
    if (name === "video_job_create") {
      seq += 1;
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_OK", data: { job_id: "vmcp_pts_" + seq } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_request") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { request_id: "vcreq_pts", token: "vctok_pts" } } } }) + "\\n");
      return;
    }
    if (name === "video_consent_grant") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", data: { token: "vctok_pts" } } } }) + "\\n");
      return;
    }
    if (name === "video_job_run") {
      const c = Number(readFileSync(countFile, "utf8").trim() || "0") + 1;
      writeFileSync(countFile, String(c), "utf8");
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { structuredContent: { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } } } }) + "\\n");
      return;
    }
    if (name === "video_job_status") {
      if (mode === "job_failed") {
        process.stdout.write(JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            structuredContent: {
              status: "ok",
              code: "VMCP_OK",
              data: {
                final: true,
                result: { status: "failed", code: "VMCP_COLAB_RUNTIME_CRASH", data: { spend: { data: { spent_units: 0 } } } },
              },
            },
          },
        }) + "\\n");
        return;
      }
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
  chmodSync(mockVideoScript, 0o755);

  const httpsAddr = await listenServer(mockHttpsMcp, "127.0.0.1");
  await listenServer(mockDav, davSockPath);

  const probe = createHttpServer();
  const apiAddr = await listenServer(probe, "127.0.0.1");
  await new Promise((r) => probe.close(r));
  const origin = `http://127.0.0.1:${apiAddr.port}`;
  const dbPath = join(dataDir, "points-e2e.db");
  const googleClientId = "test-google-client.apps.googleusercontent.com";
  const googleKid = "test-google-kid-1";
  const googleKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const googleCertsFile = join(scratchRoot, "google-test-certs.json");
  writeFileSync(
    googleCertsFile,
    JSON.stringify({ [googleKid]: googleKeys.publicKey.export({ type: "spki", format: "pem" }) }),
    "utf8"
  );
  const signGoogleIdToken = (claims) => {
    const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const header = b64({ alg: "RS256", kid: googleKid, typ: "JWT" });
    const body = b64(claims);
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${body}`);
    return `${header}.${body}.${signer.sign(googleKeys.privateKey).toString("base64url")}`;
  };

  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      ISAFE_API_PORT: String(apiAddr.port),
      ISAFE_DB_PATH: dbPath,
      ISAFE_DATA_DIR: dataDir,
      ISAFE_LOCAL_TOKEN: "pts-local-token",
      AUTH_SECRET: "pts-test-secret",
      STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
      GOOGLE_CLIENT_ID: googleClientId,
      STYLEMATCH_TEST_GOOGLE_CERTS_FILE: googleCertsFile,
      STYLEMATCH_PUBLIC_ORIGIN: "https://www.stylematchai.com",
      STYLEMATCH_ADMIN_EMAILS: "envadmin@example.com",
      STYLEMATCH_SIGNUP_BONUS_POINTS: "15",
      STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0",
      STYLEMATCH_POINTS_ENFORCED: "true",
      AI_IMAGE_PROVIDER: "vgpumcp",
      VGPU_CLIENT_SERVER: `https://127.0.0.1:${httpsAddr.port}/mcp`,
      VGPU_SERVICE_ID: "stylematch-pts-test",
      VGPU_CLIENT_CA: certPath,
      VGPU_SERVICE_BEARER_FILE: bearerPath,
      VGPU_TXT2IMG_ACCOUNT_PRIORITY: "kinmencabin",
      VGPU_TXT2IMG_CREDENTIALS_JSON: JSON.stringify({
        kinmencabin: { access_token: "mock_tok", expires_at: 9999999999, account_id: "acct_1" },
      }),
      STYLEMATCH_VIDEOMCP_RUN_ENABLED: "true",
      STYLEMATCH_VGPUMCP_DAV_SOCKET: davSockPath,
      VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin",
      VIDEOMCP_COMMAND: JSON.stringify([process.execPath, mockVideoScript]),
    },
    stdio: "ignore",
  });

  try {
    await waitForServer(origin);

    // 1. Public pricing catalog
    const pricingRes = await fetch(`${origin}/api/v1/points/pricing`);
    assert.equal(pricingRes.status, 200);
    const pricingBody = await pricingRes.json();
    assert.equal(pricingBody.enforced, true);
    assert.equal(pricingBody.signup_bonus_points, 15);
    assert.equal(pricingBody.pricing.ai_txt2img.cost, 10);
    assert.equal(pricingBody.pricing.ai_img2img.cost, 10);
    assert.equal(pricingBody.pricing.ai_restyle.cost, 10);
    assert.equal(pricingBody.pricing.ai_staging.cost, 10);
    assert.equal(pricingBody.pricing.ai_direction_fill.cost, 10);
    assert.equal(pricingBody.pricing.ai_direction_fill.per_image, true);
    assert.equal(pricingBody.pricing.ai_panorama_360.cost, 15);
    assert.equal(pricingBody.pricing.proposal_draft.cost, 30);
    assert.equal(pricingBody.single_proposal.price_twd, 999);
    assert.equal(pricingBody.single_proposal.list_price_twd, 1999);
    assert.equal(pricingBody.single_proposal.promo_active, true);

    // 2. Register & verify normal member + second member + env admin
    async function registerAndVerify(email, name) {
      const regRes = await fetch(`${origin}/api/v1/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "Password123!", name }),
      });
      assert.equal(regRes.status, 201);
      const reg = await regRes.json();
      assert.equal(reg.user.points_balance, 15);
      const verRes = await fetch(`${origin}/api/v1/auth/verify-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${reg.token}` },
        body: JSON.stringify({ email, code: reg.dev_code }),
      });
      assert.equal(verRes.status, 200);
      return reg;
    }

    const member1 = await registerAndVerify("member1@example.com", "Member One");
    const member2 = await registerAndVerify("member2@example.com", "Member Two");
    const admin = await registerAndVerify("envadmin@example.com", "Env Admin");

    assert.equal(member1.user.is_admin, false);
    assert.equal(admin.user.is_admin, true);

    // Login & /api/v1/auth/me serialization
    const meRes = await fetch(`${origin}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    assert.equal(meRes.status, 200);
    const meData = await meRes.json();
    assert.equal(meData.user.is_admin, true);
    assert.equal(meData.user.points_balance, 15);

    const ptsMe = await (await fetch(`${origin}/api/v1/user/points`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    })).json();
    assert.equal(ptsMe.wallet.balance, 15);
    assert.equal(ptsMe.transactions[0].tx_type, "signup_bonus");

    // 3. Admin RBAC enforcement
    const unauthAdmin = await fetch(`${origin}/api/v1/admin/members`);
    assert.equal(unauthAdmin.status, 401);

    const nonAdminMembers = await fetch(`${origin}/api/v1/admin/members`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    });
    assert.equal(nonAdminMembers.status, 403);
    assert.equal((await nonAdminMembers.json()).code, "ADMIN_REQUIRED");

    const nonAdminTopup = await fetch(`${origin}/api/v1/admin/members/topup-by-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({ email: "member1@example.com", amount: 500 }),
    });
    assert.equal(nonAdminTopup.status, 403);

    // 4. Admin lists members, tops up by userId & email, adjusts negatively, manages roles
    const listRes = await fetch(`${origin}/api/v1/admin/members?q=member1`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.summary.total_members, 3);
    assert.equal(listBody.summary.admin_count, 1);
    assert.equal(listBody.members.length, 1);
    assert.equal("password" in listBody.members[0], false);
    assert.equal("credential" in listBody.members[0], false);

    // Top-up by userId (+100)
    const topupIdRes = await fetch(`${origin}/api/v1/admin/members/${member1.user.user_id}/points/topup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ amount: 100, note: "公會委員測試點數" }),
    });
    assert.equal(topupIdRes.status, 200);
    assert.equal((await topupIdRes.json()).wallet.balance, 115);

    // Top-up by email (case-insensitive, +25)
    const topupEmailRes = await fetch(`${origin}/api/v1/admin/members/topup-by-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ email: "MEMBER1@EXAMPLE.COM", amount: 25, note: "加碼額度" }),
    });
    assert.equal(topupEmailRes.status, 200);
    assert.equal((await topupEmailRes.json()).wallet.balance, 140);

    // Negative adjustment (-10 -> 130) & reject excessive deduction (-9999 -> 400)
    const adjRes = await fetch(`${origin}/api/v1/admin/members/${member1.user.user_id}/points/topup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ amount: -10, note: "測試調整" }),
    });
    assert.equal(adjRes.status, 200);
    assert.equal((await adjRes.json()).wallet.balance, 130);

    const overDeduct = await fetch(`${origin}/api/v1/admin/members/${member1.user.user_id}/points/topup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ amount: -9999, note: "bad" }),
    });
    assert.equal(overDeduct.status, 400);
    assert.equal((await overDeduct.json()).code, "INSUFFICIENT_POINTS_FOR_DEDUCTION");

    // Promote member2 -> admin -> verify access -> demote back
    const promoRes = await fetch(`${origin}/api/v1/admin/members/${member2.user.user_id}/role`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ is_admin: true, member_tier: "pro" }),
    });
    assert.equal(promoRes.status, 200);
    assert.equal((await promoRes.json()).user.is_admin, true);

    const m2AdminList = await fetch(`${origin}/api/v1/admin/members`, {
      headers: { Authorization: `Bearer ${member2.token}` },
    });
    assert.equal(m2AdminList.status, 200);

    const demoteM2 = await fetch(`${origin}/api/v1/admin/members/${member2.user.user_id}/role`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ is_admin: false }),
    });
    assert.equal(demoteM2.status, 200);

    // Admin transactions audit trail
    const adminTxRes = await fetch(`${origin}/api/v1/admin/points/transactions?user_id=${member1.user.user_id}`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    assert.equal(adminTxRes.status, 200);
    const adminTxBody = await adminTxRes.json();
    assert.equal(adminTxBody.transactions.length, 4);
    assert.equal(adminTxBody.transactions[0].operator_email, "envadmin@example.com");

    // 5. Insufficient points rejection (402 INSUFFICIENT_POINTS) WITHOUT calling provider!
    // member2 has 15 signup points -> cannot run zero-photo direction fill (4 directions x 10 = 40 pts)!
    const pano402Res = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member2.token}`, "Idempotency-Key": "m2-pano-402" },
      body: JSON.stringify({ prompt: "Warm living room", output_type: "equirectangular_2_1", width: 1536, height: 768, operation: { direction_completion: true }, source_content: { panorama_capture: { input_mode: "concept_direction_completion", concept_only_confirmed: true, shared_center_confirmed: true, horizontal_fov_degrees: 100, ordered_sources: [] } } }),
    });
    assert.equal(pano402Res.status, 402);
    const pano402Data = await pano402Res.json();
    assert.equal(pano402Data.code, "INSUFFICIENT_POINTS");
    assert.equal(pano402Data.details.feature_key, "ai_direction_fill");
    assert.equal(pano402Data.details.required_points, 40);
    assert.equal(pano402Data.details.balance, 15);
    assert.equal(vgpuTxtSubmitCount, 0);

    // Deduct 10 pts from member2 so balance = 5 -> cannot run videomcp restyle (10 pts)!
    await fetch(`${origin}/api/v1/admin/members/${member2.user.user_id}/points/topup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ amount: -10, note: "reduce to 5" }),
    });
    const vmCreateLow = await fetch(`${origin}/api/v1/stylematch/videomcp/renders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member2.token}` },
      body: JSON.stringify({
        reference_image: `data:image/png;base64,${restyleInputPng.toString("base64")}`,
        style_id: "modern",
        room: "客廳",
        free_text: "modern living room",
      }),
    });
    assert.equal(vmCreateLow.status, 201);
    const vmCreateLowData = await vmCreateLow.json();
    const vmRun402 = await fetch(`${origin}/api/v1/stylematch/videomcp/renders/${vmCreateLowData.render_id}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member2.token}` },
      body: JSON.stringify({}),
    });
    assert.equal(vmRun402.status, 402);
    assert.equal((await vmRun402.json()).code, "INSUFFICIENT_POINTS");
    assert.equal(Number(readFileSync(vmcpCountFile, "utf8").trim()), 0);

    // 6. Successful txt2img (10 pts) + explicit unlock-with-points (15 pts)
    // member1 currently has 130 points
    const txtRes = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}`, "Idempotency-Key": "m1-txt-1" },
      body: JSON.stringify({ prompt: "Nordic oak living room" }),
    });
    assert.equal(txtRes.status, 202);
    const txtCreated = await txtRes.json();
    assert.equal(txtCreated.points_charged, 10);
    assert.equal(txtCreated.points_balance_after, 120);
    let txtTask = txtCreated.task;
    for (let i = 0; i < 200 && ["queued", "running"].includes(txtTask.status); i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      txtTask = (await (await fetch(`${origin}/api/v1/ai/image-tasks/${txtTask.ai_task_id}`, {
        headers: { Authorization: `Bearer ${member1.token}` },
      })).json()).task;
    }
    assert.equal(txtTask.status, "completed");

    // Explicit unlock-with-points spends 15 pts -> balance 105, unlocks /download
    const unlockRes = await fetch(`${origin}/api/v1/ai/image-tasks/${txtTask.ai_task_id}/unlock-with-points`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({}),
    });
    assert.equal(unlockRes.status, 200);
    const unlockData = await unlockRes.json();
    assert.equal(unlockData.points_charged, 15);
    assert.equal(unlockData.points_balance_after, 105);
    assert.equal(unlockData.entitlement.download_unlocked, true);

    const dlRes = await fetch(`${origin}/api/v1/ai/image-tasks/${txtTask.ai_task_id}/download`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    });
    assert.equal(dlRes.status, 200);
    assert.equal((await dlRes.arrayBuffer()).byteLength > 100, true);

    // 7. 360° Panorama stitch (15 pts): auto-unlocks download, unlock-with-points does NOT double-charge!
    const panoRes = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}`, "Idempotency-Key": "m1-pano-1" },
      body: JSON.stringify({ prompt: "Warm 360 studio", output_type: "equirectangular_2_1", width: 1536, height: 768 }),
    });
    assert.equal(panoRes.status, 202);
    const panoCreated = await panoRes.json();
    assert.equal(panoCreated.feature_key, "ai_panorama_360");
    assert.equal(panoCreated.points_charged, 15);
    assert.equal(panoCreated.points_balance_after, 90);
    assert.equal(panoCreated.unlocked_by_points, true);
    let panoTask = panoCreated.task;
    for (let i = 0; i < 200 && ["queued", "running"].includes(panoTask.status); i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      panoTask = (await (await fetch(`${origin}/api/v1/ai/image-tasks/${panoTask.ai_task_id}`, {
        headers: { Authorization: `Bearer ${member1.token}` },
      })).json()).task;
    }
    assert.equal(panoTask.status, "completed");

    const panoEnt = await (await fetch(`${origin}/api/v1/ai/image-tasks/${panoTask.ai_task_id}/download-entitlement`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    })).json();
    assert.equal(panoEnt.entitlement.download_unlocked, true);
    assert.equal(panoEnt.entitlement.unlocked_by_points, true);

    const noDoubleUnlock = await (await fetch(`${origin}/api/v1/ai/image-tasks/${panoTask.ai_task_id}/unlock-with-points`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({}),
    })).json();
    assert.equal(noDoubleUnlock.already_unlocked, true);
    assert.equal(noDoubleUnlock.points_charged, 0);
    assert.equal(noDoubleUnlock.points_balance_after, 90);

    // 8. Automatic refund on vgpumcp image-task failure (pre-S1 error -> task status 'failed' + balance restored!)
    vgpuTxtMode = "fail_pres1";
    const failTxtRes = await fetch(`${origin}/api/v1/ai/image-tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}`, "Idempotency-Key": "m1-txt-fail" },
      body: JSON.stringify({ prompt: "Should fail and refund" }),
    });
    assert.equal(failTxtRes.status, 202);
    const failTxtCreated = await failTxtRes.json();
    assert.equal(failTxtCreated.points_charged, 10);
    assert.equal(failTxtCreated.points_balance_after, 80);
    let failTask = failTxtCreated.task;
    for (let i = 0; i < 60 && ["queued", "running"].includes(failTask.status); i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      failTask = (await (await fetch(`${origin}/api/v1/ai/image-tasks/${failTask.ai_task_id}`, {
        headers: { Authorization: `Bearer ${member1.token}` },
      })).json()).task;
    }
    assert.equal(failTask.status, "failed");
    const afterFailPts = await (await fetch(`${origin}/api/v1/user/points`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    })).json();
    assert.equal(afterFailPts.wallet.balance, 90);
    assert.ok(afterFailPts.transactions.some((tx) => tx.tx_type === "feature_refund" && tx.reference_id === failTask.ai_task_id && tx.delta === 10));

    // 9. videomcp restyle: 10 pts charged on /run -> success keeps -10 (balance 80); failure restores +10 idempotently!
    const vmOkCreate = await (await fetch(`${origin}/api/v1/stylematch/videomcp/renders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({
        reference_image: `data:image/png;base64,${restyleInputPng.toString("base64")}`,
        style_id: "modern",
        room: "客廳",
        free_text: "warm japandi room",
      }),
    })).json();
    const vmOkRun = await fetch(`${origin}/api/v1/stylematch/videomcp/renders/${vmOkCreate.render_id}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({}),
    });
    assert.equal(vmOkRun.status, 202);
    const vmOkRunData = await vmOkRun.json();
    assert.equal(vmOkRunData.points_charged, 10);
    assert.equal(vmOkRunData.points_balance_after, 80);

    const vmOkStatus = await (await fetch(`${origin}/api/v1/stylematch/videomcp/renders/${vmOkCreate.render_id}`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    })).json();
    assert.equal(vmOkStatus.status, "completed");

    // Failed videomcp render -> auto refund on status poll (idempotent!)
    const vmFailCreate = await (await fetch(`${origin}/api/v1/stylematch/videomcp/renders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({
        reference_image: `data:image/png;base64,${restyleInputPng.toString("base64")}`,
        style_id: "modern",
        room: "客廳",
        free_text: "fail restyle refund test",
      }),
    })).json();
    const vmFailRun = await fetch(`${origin}/api/v1/stylematch/videomcp/renders/${vmFailCreate.render_id}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({}),
    });
    assert.equal(vmFailRun.status, 202);
    assert.equal((await vmFailRun.json()).points_balance_after, 70);

    writeFileSync(vmcpModeFile, "job_failed", "utf8");
    const vmFailPoll1 = await (await fetch(`${origin}/api/v1/stylematch/videomcp/renders/${vmFailCreate.render_id}`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    })).json();
    assert.equal(vmFailPoll1.status, "failed");
    assert.equal(vmFailPoll1.points_refunded, 10);
    assert.equal(vmFailPoll1.points_balance_after, 80);

    // Repeat poll -> NO double refund!
    const vmFailPoll2 = await (await fetch(`${origin}/api/v1/stylematch/videomcp/renders/${vmFailCreate.render_id}`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    })).json();
    assert.equal(vmFailPoll2.status, "failed");
    assert.equal(vmFailPoll2.points_refunded, undefined);

    const finalPts = await (await fetch(`${origin}/api/v1/user/points`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    })).json();
    assert.equal(finalPts.wallet.balance, 80);

    // 10. POST /api/v1/user/points/spend (proposal_draft = 30 pts, idempotent, 400 invalid key, 402 insufficient)
    const badFeatureRes = await fetch(`${origin}/api/v1/user/points/spend`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({ feature_key: "ai_txt2img", reference_id: "bad_ref" }),
    });
    assert.equal(badFeatureRes.status, 400);
    assert.equal((await badFeatureRes.json()).code, "INVALID_FEATURE_KEY");

    const spendDraftRes = await fetch(`${origin}/api/v1/user/points/spend`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({ feature_key: "proposal_draft", reference_id: "proposal-proj1-refset1", note: "設計提案草稿測試" }),
    });
    assert.equal(spendDraftRes.status, 200);
    const spendDraftBody = await spendDraftRes.json();
    assert.equal(spendDraftBody.ok, true);
    assert.equal(spendDraftBody.feature_key, "proposal_draft");
    assert.equal(spendDraftBody.cost, 30);
    assert.equal(spendDraftBody.points_balance, 50);
    assert.equal(spendDraftBody.transaction.tx_type, "spend");

    // Idempotent retry on same reference_id -> does NOT double charge!
    const spendDraftRetry = await fetch(`${origin}/api/v1/user/points/spend`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member1.token}` },
      body: JSON.stringify({ feature_key: "proposal_draft", reference_id: "proposal-proj1-refset1" }),
    });
    assert.equal(spendDraftRetry.status, 200);
    const spendDraftRetryBody = await spendDraftRetry.json();
    assert.equal(spendDraftRetryBody.points_balance, 50);
    assert.equal(spendDraftRetryBody.already_charged, true);

    // member2 has 5 pts (< 30) -> 402 INSUFFICIENT_POINTS
    const spend402Res = await fetch(`${origin}/api/v1/user/points/spend`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${member2.token}` },
      body: JSON.stringify({ feature_key: "proposal_draft", reference_id: "proposal-proj2-refset1" }),
    });
    assert.equal(spend402Res.status, 402);
    const spend402Body = await spend402Res.json();
    assert.equal(spend402Body.code, "INSUFFICIENT_POINTS");
    assert.equal(spend402Body.details.required_points, 30);
    assert.equal(spend402Body.details.current_balance, 5);
    assert.equal(spend402Body.details.feature_key, "proposal_draft");

    // 11. Logged-in 0-point member running Free StyleTest AI + style-test-deliveries succeeds without 402 or 401
    vgpuTxtMode = "ok";
    const zeroMember = await registerAndVerify("zerotest@example.com", "Zero Point Member");
    await fetch(`${origin}/api/v1/admin/members/${zeroMember.user.user_id}/points/topup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ amount: -15, note: "reset to zero for styletest check" }),
    });
    const zeroBefore = await (await fetch(`${origin}/api/v1/user/points`, {
      headers: { Authorization: `Bearer ${zeroMember.token}` },
    })).json();
    assert.equal(zeroBefore.wallet.balance, 0);

    const styleTestTaskIds = [];
    for (let idx = 0; idx < 4; idx += 1) {
      const stRes = await fetch(`${origin}/api/v1/ai/image-tasks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${zeroMember.token}`,
          "Idempotency-Key": `zero-st-${idx}`,
        },
        body: JSON.stringify({
          prompt: `日式侘寂風格客廳參考圖 ${idx + 1}`,
          output_type: "style_test_reference",
          purpose: "stylematch_style_test_reference",
          source_page: "style_test",
          task_scope: "style_test",
          width: 1024,
          height: 1024,
        }),
      });
      assert.equal(stRes.status, 202);
      const stData = await stRes.json();
      assert.equal(stData.points_charged ?? 0, 0);
      styleTestTaskIds.push(stData.task.ai_task_id);
    }
    const zeroAfter = await (await fetch(`${origin}/api/v1/user/points`, {
      headers: { Authorization: `Bearer ${zeroMember.token}` },
    })).json();
    assert.equal(zeroAfter.wallet.balance, 0);

    // Logged-in member submits style-test-deliveries with member JWT -> 201 (NOT 401)
    const deliveryRes = await fetch(`${origin}/api/v1/stylematch/style-test-deliveries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${zeroMember.token}` },
      body: JSON.stringify({
        lead: {
          style_test_id: "st_member_jwt_1",
          name: "Zero Member",
          email: "zerotest@example.com",
          phone: "0912345678",
        },
        consent: {
          result_delivery_consent: true,
          marketing_consent: false,
          privacy_notice_version: "stylematch-style-test-20260818-v2",
          consent_recorded_at: new Date().toISOString(),
          retention_until: new Date(Date.now() + 90 * 86400_000).toISOString(),
        },
        result: {
          primary_style: "wabi_sabi",
          secondary_style: "nordic",
          test_score: { wabi_sabi: 18, nordic: 15 },
          ranked_style_ids: ["wabi_sabi", "nordic"],
        },
        result_display: {
          primary_style_name: "日式侘寂風",
          secondary_style_name: "北歐極簡風",
          ranked: [
            { id: "wabi_sabi", name: "日式侘寂風", score: 18 },
            { id: "nordic", name: "北歐極簡風", score: 15 },
          ],
        },
        to: "zerotest@example.com",
        subject: "您的 StyleMatch AI 風格結果：日式侘寂風",
        body: "測驗結果",
        ai_task_ids: styleTestTaskIds,
      }),
    });
    assert.equal(deliveryRes.status, 201);
    const deliveryData = await deliveryRes.json();
    assert.equal(deliveryData.success, true);

    // Verify outbox uses Chinese style names rather than raw IDs
    const outboxJson = JSON.parse(readFileSync(join(dataDir, "email-outbox", `${deliveryData.delivery_id}.json`), "utf8"));
    assert.match(outboxJson.subject, /日式侘寂風/);
    assert.match(outboxJson.body, /日式侘寂風/);
    assert.match(outboxJson.body, /北歐極簡風/);

    // Forged Bearer token on style-test-deliveries must still fail 401
    const forgedDeliveryRes = await fetch(`${origin}/api/v1/stylematch/style-test-deliveries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer forged-invalid-jwt" },
      body: JSON.stringify({}),
    });
    assert.equal(forgedDeliveryRes.status, 401);

    // Partial-success StyleTest delivery: 1 and 3 ai_task_ids -> 201; 0, 5 or duplicate IDs -> 400
    const partialDeliveryBody = (styleTestId, aiTaskIds) => JSON.stringify({
      lead: { style_test_id: styleTestId, name: "Zero Member", email: "zerotest@example.com", phone: "0912345678" },
      consent: {
        result_delivery_consent: true,
        marketing_consent: false,
        privacy_notice_version: "stylematch-style-test-20260818-v2",
        consent_recorded_at: new Date().toISOString(),
        retention_until: new Date(Date.now() + 90 * 86400_000).toISOString(),
      },
      result: { primary_style: "wabi_sabi", ranked_style_ids: ["wabi_sabi"], test_score: { wabi_sabi: 18 } },
      result_display: { primary_style_name: "日式侘寂風", ranked: [{ id: "wabi_sabi", name: "日式侘寂風", score: 18 }] },
      to: "zerotest@example.com",
      subject: "您的 StyleMatch AI 風格結果：日式侘寂風",
      body: "測驗結果",
      ai_task_ids: aiTaskIds,
    });
    const postPartialDelivery = (styleTestId, aiTaskIds) => fetch(`${origin}/api/v1/stylematch/style-test-deliveries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${zeroMember.token}` },
      body: partialDeliveryBody(styleTestId, aiTaskIds),
    });
    const oneImageRes = await postPartialDelivery("st_partial_1", styleTestTaskIds.slice(0, 1));
    assert.equal(oneImageRes.status, 201);
    const oneImageData = await oneImageRes.json();
    assert.equal(oneImageData.success, true);
    const oneOutbox = JSON.parse(readFileSync(join(dataDir, "email-outbox", `${oneImageData.delivery_id}.json`), "utf8"));
    assert.deepEqual(oneOutbox.ai_task_ids, styleTestTaskIds.slice(0, 1));
    const threeImageRes = await postPartialDelivery("st_partial_3", styleTestTaskIds.slice(0, 3));
    assert.equal(threeImageRes.status, 201);
    assert.equal((await threeImageRes.json()).success, true);
    for (const [label, ids] of [
      ["zero", []],
      ["five", [...styleTestTaskIds, "ait_extra_fifth"]],
      ["duplicate", [styleTestTaskIds[0], styleTestTaskIds[0], styleTestTaskIds[1]]],
    ]) {
      const badRes = await postPartialDelivery(`st_partial_bad_${label}`, ids);
      assert.equal(badRes.status, 400, `${label} ai_task_ids must be rejected`);
      assert.equal((await badRes.json()).code, "REFERENCE_IMAGES_REQUIRED");
    }

    // 12. Google Redirect Callback (iOS Safari UX mode) + Single-Use Code Exchange
    // 12a. Form-urlencoded CSRF mismatch -> 303 redirect with ?google_auth_error=
    const csrfMismatchRes = await fetch(`${origin}/api/v1/auth/google/callback`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: "g_csrf_token=cookie_tok_1",
        Origin: "https://accounts.google.com",
      },
      body: new URLSearchParams({ credential: "x.y.z", g_csrf_token: "different_tok_2" }).toString(),
    });
    assert.equal(csrfMismatchRes.status, 303);
    const csrfMismatchLoc = csrfMismatchRes.headers.get("location") || "";
    assert.ok(csrfMismatchLoc.startsWith("https://www.stylematchai.com/?google_auth_error="), `unexpected loc: ${csrfMismatchLoc}`);

    // 12b. Missing cookie WITHOUT accounts.google.com Origin/Referer -> 303 ?google_auth_error=
    const missingOriginRes = await fetch(`${origin}/api/v1/auth/google/callback`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://evil.example.com",
      },
      body: new URLSearchParams({ credential: "x.y.z", g_csrf_token: "tok_no_cookie" }).toString(),
    });
    assert.equal(missingOriginRes.status, 303);
    assert.ok((missingOriginRes.headers.get("location") || "").startsWith("https://www.stylematchai.com/?google_auth_error="));

    // 12c. Exchange unknown/invalid code -> 400 INVALID_OR_EXPIRED_CODE
    const badExchangeRes = await fetch(`${origin}/api/v1/auth/google/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "nonexistent-code-123" }),
    });
    assert.equal(badExchangeRes.status, 400);
    assert.equal((await badExchangeRes.json()).code, "INVALID_OR_EXPIRED_CODE");

    // 12d. Full Safari ITP flow (no cookie, Origin: https://accounts.google.com) -> 303 ?google_auth_code= -> exchange 200 -> replay 400
    const nowSec = Math.floor(Date.now() / 1000);
    const signedGoogleJwt = signGoogleIdToken({
      iss: "https://accounts.google.com",
      aud: googleClientId,
      sub: "google-ios-safari-sub-1",
      email: "ios.safari@example.com",
      email_verified: true,
      name: "iOS Safari Tester",
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });
    const okCallbackRes = await fetch(`${origin}/api/v1/auth/google/callback`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://accounts.google.com",
        "X-Forwarded-Host": "evil.example.com",
      },
      body: new URLSearchParams({ credential: signedGoogleJwt, g_csrf_token: "itp_csrf_tok" }).toString(),
    });
    assert.equal(okCallbackRes.status, 303);
    const okLoc = new URL(okCallbackRes.headers.get("location") || "");
    assert.equal(okLoc.origin, "https://www.stylematchai.com");
    const authCode = okLoc.searchParams.get("google_auth_code");
    assert.ok(authCode && authCode.length >= 32, "expected single-use google_auth_code");

    const exchangeOkRes = await fetch(`${origin}/api/v1/auth/google/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: authCode }),
    });
    assert.equal(exchangeOkRes.status, 200);
    const exchangeOkData = await exchangeOkRes.json();
    assert.equal(exchangeOkData.status, "ok");
    assert.ok(exchangeOkData.token);
    assert.equal(exchangeOkData.user.email, "ios.safari@example.com");
    assert.equal(exchangeOkData.user.is_admin, false);

    // Replay same code must fail 400 INVALID_OR_EXPIRED_CODE
    const replayRes = await fetch(`${origin}/api/v1/auth/google/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: authCode }),
    });
    assert.equal(replayRes.status, 400);
    assert.equal((await replayRes.json()).code, "INVALID_OR_EXPIRED_CODE");

    // 13. Admin usage-costs ledger & RBAC check
    const nonAdminUsage = await fetch(`${origin}/api/v1/admin/usage-costs`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    });
    assert.equal(nonAdminUsage.status, 403);
    const nonAdminIpAudit = await fetch(`${origin}/api/v1/admin/ip-audit`, {
      headers: { Authorization: `Bearer ${member1.token}` },
    });
    assert.equal(nonAdminIpAudit.status, 403);

    const adminUsageRes = await fetch(`${origin}/api/v1/admin/usage-costs`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    assert.equal(adminUsageRes.status, 200);
    const adminUsage = await adminUsageRes.json();
    assert.ok(adminUsage.summary.total_records >= 5, `expected >=5 usage cost records, got ${adminUsage.summary.total_records}`);
    assert.ok(adminUsage.summary.refunded_count >= 2, `expected >=2 refunded records, got ${adminUsage.summary.refunded_count}`);
    assert.ok(adminUsage.summary.total_net_points > 0);
    assert.ok(adminUsage.cost_rates.usd_per_compute_unit > 0);
    assert.ok(adminUsage.by_feature.some((f) => f.feature_key === "proposal_draft" && f.net_points === 30));
    assert.ok(adminUsage.by_feature.some((f) => f.feature_key === "style_test_free" && f.net_points === 0));
    assert.ok(adminUsage.by_feature.some((f) => f.feature_key === "ai_restyle"));
    assert.ok(adminUsage.records.every((r) => "estimated_cost_twd" in r && "user_name" in r));

    // 14. Background StyleTest delivery: one enqueue call -> 202 (no ai_task_ids), status endpoint, 0 points charged
    const bgBody = (styleTestId, extra = {}) => JSON.stringify({
      mode: "background",
      lead: { style_test_id: styleTestId, name: "Zero Member", email: "zerotest@example.com", phone: "0912345678" },
      consent: {
        result_delivery_consent: true,
        marketing_consent: false,
        privacy_notice_version: "stylematch-style-test-20260818-v2",
        consent_recorded_at: new Date().toISOString(),
        retention_until: new Date(Date.now() + 90 * 86400_000).toISOString(),
      },
      result: { primary_style: "wabi_sabi", ranked_style_ids: ["wabi_sabi"], test_score: { wabi_sabi: 18 } },
      result_display: { primary_style_name: "日式侘寂風", ranked: [{ id: "wabi_sabi", name: "日式侘寂風", score: 18 }] },
      to: "zerotest@example.com",
      ...extra,
    });
    const bgRes = await fetch(`${origin}/api/v1/stylematch/style-test-deliveries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${zeroMember.token}`, "CF-Connecting-IP": "198.51.100.77" },
      body: bgBody("st_bg_member_1"),
    });
    assert.equal(bgRes.status, 202);
    const bgData = await bgRes.json();
    assert.equal(bgData.mode, "background");
    assert.match(bgData.delivery_id, /^stbg_/);
    assert.ok(bgData.queue_position >= 1);
    assert.ok(bgData.eta_minutes.max >= bgData.eta_minutes.min);
    assert.equal(bgData.images_total, 4);
    const bgStatus = await (await fetch(`${origin}/api/v1/stylematch/style-test-deliveries/${bgData.delivery_id}`)).json();
    assert.ok(["queued", "generating"].includes(bgStatus.status));
    assert.equal("recipient_email" in bgStatus, false, "status endpoint must not leak PII");
    const bgAnonRes = await fetch(`${origin}/api/v1/stylematch/style-test-deliveries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.78" },
      body: bgBody("st_bg_anon_1"),
    });
    assert.equal(bgAnonRes.status, 202);
    const bgWithIds = await fetch(`${origin}/api/v1/stylematch/style-test-deliveries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.79" },
      body: bgBody("st_bg_bad_1", { ai_task_ids: styleTestTaskIds.slice(0, 1) }),
    });
    assert.equal(bgWithIds.status, 400);
    assert.equal((await bgWithIds.json()).code, "REFERENCE_IMAGES_NOT_ALLOWED");
    const bgNoConsent = await fetch(`${origin}/api/v1/stylematch/style-test-deliveries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.80" },
      body: bgBody("st_bg_bad_2", { consent: { result_delivery_consent: false } }),
    });
    assert.equal(bgNoConsent.status, 400);
    await new Promise((r) => setTimeout(r, 1500));
    const zeroAfterBg = await (await fetch(`${origin}/api/v1/user/points`, {
      headers: { Authorization: `Bearer ${zeroMember.token}` },
    })).json();
    assert.equal(zeroAfterBg.wallet.balance, 0, "background StyleTest charges 0 points");
  } finally {
    await killChild(child);
    mockHttpsMcp.close();
    mockDav.close();
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});

test("EOY first-login 100-pt bonus, IP cap, multi-account IP audit, and usage cost ledger E2E", async () => {
  const eoyScratchRoot = join(cacheHome, "scratch", `stylematch-eoy-${Date.now()}`);
  const dataDir = join(eoyScratchRoot, "data");
  mkdirSync(dataDir, { recursive: true });
  const googleClientId = "test-google-client-id-eoy.apps.googleusercontent.com";
  const googleKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const googleKid = "eoy-kid-1";
  const googleCertsFile = join(eoyScratchRoot, "google-certs.json");
  writeFileSync(
    googleCertsFile,
    JSON.stringify({ [googleKid]: googleKeys.publicKey.export({ type: "spki", format: "pem" }) }),
    "utf8"
  );
  const signGoogleIdToken = (claims) => {
    const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const header = b64({ alg: "RS256", kid: googleKid, typ: "JWT" });
    const body = b64(claims);
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${body}`);
    return `${header}.${body}.${signer.sign(googleKeys.privateKey).toString("base64url")}`;
  };

  const probe = createHttpServer();
  const apiAddr = await listenServer(probe, "127.0.0.1");
  await new Promise((r) => probe.close(r));
  const apiPort = apiAddr.port;
  const origin = `http://127.0.0.1:${apiPort}`;
  const dbPath = join(eoyScratchRoot, "eoy.db");

  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      ISAFE_API_PORT: String(apiPort),
      ISAFE_DB_PATH: dbPath,
      ISAFE_DATA_DIR: dataDir,
      ISAFE_LOCAL_TOKEN: "eoy-local-token",
      AUTH_SECRET: "eoy-test-secret",
      STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
      GOOGLE_CLIENT_ID: googleClientId,
      STYLEMATCH_TEST_GOOGLE_CERTS_FILE: googleCertsFile,
      STYLEMATCH_PUBLIC_ORIGIN: "https://www.stylematchai.com",
      STYLEMATCH_ADMIN_EMAILS: "eoyadmin@example.com",
      STYLEMATCH_SIGNUP_BONUS_POINTS: "0",
      // Deliberately omit STYLEMATCH_FIRST_LOGIN_BONUS_POINTS so default 100 is exercised!
      STYLEMATCH_FIRST_LOGIN_BONUS_IP_CAP: "2",
      STYLEMATCH_IP_MULTI_ACCOUNT_WARN_THRESHOLD: "2",
      STYLEMATCH_IP_DISTINCT_ACCOUNTS_24H_MAX: "3",
      STYLEMATCH_POINTS_ENFORCED: "true",
    },
    stdio: "ignore",
  });

  try {
    await waitForServer(origin);

    // 1. Public pricing exposes first_login_bonus config (default 100 pts)
    const pricingBody = await (await fetch(`${origin}/api/v1/points/pricing`)).json();
    assert.equal(pricingBody.first_login_bonus.points, 100);
    assert.equal(pricingBody.first_login_bonus.active, true);
    assert.equal(pricingBody.first_login_bonus.ip_cap, 2);

    const sharedIpHeader = { "CF-Connecting-IP": "::ffff:203.0.113.42", "User-Agent": "StyleMatchE2E/1.0" };

    // 2. Account 1: register + unverified login (no bonus yet) -> verify-email (grants 100 pts) -> 2nd login (already_claimed)
    const reg1 = await (await fetch(`${origin}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...sharedIpHeader },
      body: JSON.stringify({ email: "eoy1@example.com", password: "Password123!", name: "EOY One" }),
    })).json();
    assert.equal(reg1.user.points_balance, 0);
    assert.equal(reg1.user.is_admin, false);

    const unverifiedLogin = await (await fetch(`${origin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...sharedIpHeader },
      body: JSON.stringify({ email: "eoy1@example.com", password: "Password123!" }),
    })).json();
    assert.equal(unverifiedLogin.user.points_balance, 0);
    assert.equal(unverifiedLogin.first_login_bonus, undefined);

    const ver1 = await (await fetch(`${origin}/api/v1/auth/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${reg1.token}`, ...sharedIpHeader },
      body: JSON.stringify({ email: "eoy1@example.com", code: reg1.dev_code }),
    })).json();
    assert.equal(ver1.first_login_bonus.status, "granted");
    assert.equal(ver1.first_login_bonus.awarded, 100);
    assert.equal(ver1.user.points_balance, 100);
    assert.equal(ver1.user.is_admin, false);

    const loginAgain = await (await fetch(`${origin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...sharedIpHeader },
      body: JSON.stringify({ email: "eoy1@example.com", password: "Password123!" }),
    })).json();
    assert.equal(loginAgain.first_login_bonus.status, "already_claimed");
    assert.equal(loginAgain.first_login_bonus.awarded, 0);
    assert.equal(loginAgain.user.points_balance, 100);

    // Account 1 spends 30 pts on proposal_draft -> 70 pts & recorded in usage_cost_records
    const spendRes = await fetch(`${origin}/api/v1/user/points/spend`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${loginAgain.token}` },
      body: JSON.stringify({ feature_key: "proposal_draft", reference_id: "eoy-prop-1" }),
    });
    assert.equal(spendRes.status, 200);
    assert.equal((await spendRes.json()).points_balance, 70);

    // 3. Account 2: Google Redirect callback + exchange from same IP -> grants 2nd 100-pt bonus (reaches IP cap 2/2)
    const nowSec = Math.floor(Date.now() / 1000);
    const jwt2 = signGoogleIdToken({
      iss: "https://accounts.google.com",
      aud: googleClientId,
      sub: "eoy-google-sub-2",
      email: "eoy2@example.com",
      email_verified: true,
      name: "EOY Two",
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });
    const cb2 = await fetch(`${origin}/api/v1/auth/google/callback`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://accounts.google.com",
        ...sharedIpHeader,
      },
      body: new URLSearchParams({ credential: jwt2, g_csrf_token: "eoy_csrf_2" }).toString(),
    });
    assert.equal(cb2.status, 303);
    const code2 = new URL(cb2.headers.get("location")).searchParams.get("google_auth_code");
    const ex2 = await (await fetch(`${origin}/api/v1/auth/google/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code2 }),
    })).json();
    assert.equal(ex2.first_login_bonus.status, "granted");
    assert.equal(ex2.first_login_bonus.awarded, 100);
    assert.equal(ex2.user.points_balance, 100);
    assert.equal(ex2.user.is_admin, false);

    // 4. Account 3: Google login from same IP -> succeeds, is_admin=false, 0 pts due to blocked_ip_cap
    const jwt3 = signGoogleIdToken({
      iss: "https://accounts.google.com",
      aud: googleClientId,
      sub: "eoy-google-sub-3",
      email: "eoy3@example.com",
      email_verified: true,
      name: "EOY Three",
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });
    const g3Res = await fetch(`${origin}/api/v1/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...sharedIpHeader },
      body: JSON.stringify({ credential: jwt3 }),
    });
    assert.equal(g3Res.status, 200);
    const g3 = await g3Res.json();
    assert.equal(g3.first_login_bonus.status, "blocked_ip_cap");
    assert.equal(g3.first_login_bonus.awarded, 0);
    assert.equal(g3.user.points_balance, 0);
    assert.equal(g3.user.is_admin, false);

    // 5. Account 4 from same IP hits 24h distinct accounts cap (max=3) -> 429 IP_ACCOUNT_LIMIT_REACHED
    const reg4Res = await fetch(`${origin}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...sharedIpHeader },
      body: JSON.stringify({ email: "eoy4@example.com", password: "Password123!", name: "EOY Four" }),
    });
    assert.equal(reg4Res.status, 429);
    assert.equal((await reg4Res.json()).code, "IP_ACCOUNT_LIMIT_REACHED");

    // 6. Admin from separate IP inspects /admin/members, /admin/ip-audit, /admin/usage-costs
    const adminJwt = signGoogleIdToken({
      iss: "https://accounts.google.com",
      aud: googleClientId,
      sub: "eoy-admin-sub",
      email: "eoyadmin@example.com",
      email_verified: true,
      name: "EOY Admin",
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });
    const adminLogin = await (await fetch(`${origin}/api/v1/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.77" },
      body: JSON.stringify({ credential: adminJwt }),
    })).json();
    assert.equal(adminLogin.user.is_admin, true);

    const membersRes = await (await fetch(`${origin}/api/v1/admin/members`, {
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    })).json();
    const m1 = membersRes.members.find((m) => m.email === "eoy1@example.com");
    const m3 = membersRes.members.find((m) => m.email === "eoy3@example.com");
    assert.equal(m1.first_login_bonus_status, "granted");
    assert.equal(m1.last_login_ip, "203.0.113.42");
    assert.equal(m1.ip_shared_account_count, 3);
    assert.equal(m3.first_login_bonus_status, "blocked_ip_cap");
    assert.equal(m3.last_login_ip, "203.0.113.42");
    assert.equal(m3.ip_shared_account_count, 3);

    const ipAuditRes = await (await fetch(`${origin}/api/v1/admin/ip-audit?flagged_only=true`, {
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    })).json();
    assert.equal(ipAuditRes.config.bonus_points, 100);
    assert.equal(ipAuditRes.config.bonus_ip_cap, 2);
    assert.equal(ipAuditRes.config.distinct_accounts_24h_max, 3);
    assert.equal(ipAuditRes.summary.bonus_granted_count, 3); // eoy1 + eoy2 + eoyadmin on separate IP
    assert.equal(ipAuditRes.summary.bonus_blocked_count, 1);
    assert.equal(ipAuditRes.multi_account_ips.length, 1);
    assert.equal(ipAuditRes.multi_account_ips[0].ip_address, "203.0.113.42");
    assert.equal(ipAuditRes.multi_account_ips[0].account_count, 3);
    assert.equal(ipAuditRes.multi_account_ips[0].flagged, true);
    assert.equal(ipAuditRes.multi_account_ips[0].accounts.length, 3);
    assert.ok(ipAuditRes.recent_events.some((ev) => ev.status === "blocked" && ev.event_type === "register"));
    assert.ok(ipAuditRes.recent_events.some((ev) => ev.event_type === "first_login_bonus_blocked_ip_cap"));

    const costsRes = await (await fetch(`${origin}/api/v1/admin/usage-costs`, {
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    })).json();
    assert.equal(costsRes.summary.total_records, 1);
    assert.equal(costsRes.summary.total_net_points, 30);
    assert.equal(costsRes.records[0].email, "eoy1@example.com");
    assert.equal(costsRes.records[0].user_name, "EOY One");
  } finally {
    await killChild(child);
    rmSync(eoyScratchRoot, { recursive: true, force: true });
  }
});
