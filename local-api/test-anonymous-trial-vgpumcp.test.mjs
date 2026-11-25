import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import {
  CONSERVATIVE_JOB_MAX_UNITS,
  TRIAL_BUDGET_TOTAL_CAP,
  compareCapabilityTokens,
  createRestyleRenderService as createVideoMcpAdapter,
  createTrialBudgetStore,
  generateCapabilityToken,
} from "./modules/pipelines/restyle-render-service.mjs";
import { createWebDavSocketClient } from "./modules/vgpu-gateway/index.mjs";

async function openDb() {
  try { const { DatabaseSync } = await import("node:sqlite"); return new DatabaseSync(":memory:"); }
  catch { const { Database } = await import("bun:sqlite"); return new Database(":memory:"); }
}

const scratchRoot = join(process.env.XDG_CACHE_HOME || join(process.env.HOME, ".cache"), "scratch", "stylematch-trial-test");
import { mkdirSync } from "node:fs";
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

function samplePngBase64() {
  const result = spawnSync("convert", ["-size", "1216x832", "xc:steelblue", "PNG:-"]);
  return `data:image/png;base64,${result.stdout.toString("base64")}`;
}

test("1. Capability token generation and timing-safe comparison", () => {
  const t1 = generateCapabilityToken();
  const t2 = generateCapabilityToken();
  assert.ok(t1.startsWith("cap_"));
  assert.equal(t1.length, 68); // "cap_" + 64 hex chars
  assert.notEqual(t1, t2);
  assert.equal(compareCapabilityTokens(t1, t1), true);
  assert.equal(compareCapabilityTokens(t1, t2), false);
  assert.equal(compareCapabilityTokens(t1, "invalid"), false);
  assert.equal(compareCapabilityTokens(t1, null), false);
});

test("2. Anonymous public trial: create returns capability token; token authorizes status, run, and image retrieval", async () => {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "anon-"));
  const exportDir = join(dataDir, "exports");
  mkdirSync(exportDir, { recursive: true });
  const calls = [];
  const stub = async (name, body) => {
    calls.push({ name, body });
    if (name === "video_job_create") return { status: "ok", data: { job_id: "anon-job-1" } };
    if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-anon", disclosure: { account_id: "acct-test", max_cost_units: 3.24 } } };
    if (name === "video_consent_grant") return { status: "ok", data: { token: "grant-token" } };
    if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
    if (name === "video_job_status") {
      const bytes = spawnSync("convert", ["-size", "1216x832", "xc:gold", "PNG:-"]).stdout;
      const path = join(exportDir, "clip_1.png");
      writeFileSync(path, bytes);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      return {
        status: "ok", code: "VMCP_OK", data: {
          final: true,
          result: {
            status: "ok", code: "VMCP_OK", data: {
              account_id: "acct-test",
              clips: [{ index: 1, status: "ok", code: "VMCP_OK", path, bytes: bytes.length, sha256 }],
              spend: { status: "ok", code: "VMCP_OK", data: { spent_units: 2.1, method: "balance_delta" } },
            }
          }
        }
      };
    }
    throw new Error(`Unexpected tool: ${name}`);
  };

  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    exportDir,
    runEnabled: true,
    callTool: stub,
    anonymousTrial: true,
  });

  // 1. Anonymous create with no auth
  const anonCtx = { user_id: "anonymous", tenant_id: "public_trial", trace_id: "tr_anon_1" };
  const created = await adapter.create({ reference_image: samplePngBase64(), prompt: "modern scandinavian living room" }, anonCtx, { authenticated: false, anonymous: true });

  assert.ok(created.render_id);
  assert.ok(created.capability_token);
  assert.equal(created.status, "awaiting_authorization");
  assert.equal(created.videomcp_job_id, "anon-job-1");

  // 2. Access WITHOUT capability token or wrong token -> rejected with VIDEO_RENDER_FORBIDDEN
  const intruderCtx = { user_id: "intruder", tenant_id: "other" };
  await assert.rejects(
    adapter.status(created.render_id, intruderCtx, { authenticated: false }, { capabilityToken: "cap_wrong" }),
    { code: "VIDEO_RENDER_FORBIDDEN" }
  );

  // 3. Access WITH capability token -> allowed to read status
  const statPre = await adapter.status(created.render_id, intruderCtx, { authenticated: false }, { capabilityToken: created.capability_token });
  assert.equal(statPre.status, "awaiting_authorization");

  // 4. Read before image with capability token -> succeeds
  const beforeImg = adapter.readImage(created.render_id, intruderCtx, "before", { authenticated: false }, { capabilityToken: created.capability_token });
  assert.equal(beforeImg.contentType, "image/png");
  assert.ok(beforeImg.bytes.length > 0);

  // 5. Authorize and run using capability token
  const runRes = await adapter.authorizeAndRun(created.render_id, intruderCtx, { authenticated: false }, { capabilityToken: created.capability_token });
  assert.equal(runRes.status, "running");
  assert.equal(runRes.budget.reserved_amount, CONSERVATIVE_JOB_MAX_UNITS);

  // 6. Poll status until completed
  const settled = await adapter.status(created.render_id, intruderCtx, { authenticated: false }, { capabilityToken: created.capability_token });
  assert.equal(settled.status, "completed");
  assert.equal(settled.final, true);
  assert.equal(settled.actual_cost_units, 2.1);

  // 7. Read after image using capability token -> succeeds
  const afterImg = adapter.readImage(created.render_id, intruderCtx, "after", { authenticated: false }, { capabilityToken: created.capability_token });
  assert.equal(afterImg.contentType, "image/png");
  assert.ok(afterImg.bytes.length > 0);
});

test("3. Budget Cap: 200 units total cap, rejects when remaining < conservative max, preserves existing results", async () => {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "budget-"));
  // Use a mock budget with 12 units total cap and 5 units conservative max (can fit 2 jobs = 10 units, remaining 2 < 5 units)
  const trialBudget = createTrialBudgetStore(db, { totalCap: 12.0, conservativeJobMax: 5.0 });

  let jobCount = 0;
  const stub = async (name) => {
    if (name === "video_job_create") return { status: "ok", data: { job_id: `job-${++jobCount}` } };
    if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-b", disclosure: { account_id: "acct-b", max_cost_units: 5.0 } } };
    if (name === "video_consent_grant") return { status: "ok", data: { token: "tok-b" } };
    if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
    if (name === "video_job_status") return { status: "ok", data: { final: false } };
    throw new Error(name);
  };

  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    runEnabled: true,
    callTool: stub,
    trialBudgetStore: trialBudget,
    conservativeJobMaxUnits: 5.0,
  });

  const ctx = { user_id: "anonymous", tenant_id: "public_trial" };
  const auth = { authenticated: false, anonymous: true };
  const img = samplePngBase64();

  // First job: reserves 5 units (remaining: 7 units)
  const r1 = await adapter.create({ reference_image: img, prompt: "loft 1" }, ctx, auth);
  await adapter.authorizeAndRun(r1.render_id, ctx, auth, { capabilityToken: r1.capability_token });
  assert.equal(trialBudget.inspect().reserved_units, 5.0);
  assert.equal(trialBudget.inspect().remaining_units, 7.0);

  // Second job: reserves 5 units (remaining: 2 units)
  const r2 = await adapter.create({ reference_image: img, prompt: "loft 2" }, ctx, auth);
  await adapter.authorizeAndRun(r2.render_id, ctx, auth, { capabilityToken: r2.capability_token });
  assert.equal(trialBudget.inspect().reserved_units, 10.0);
  assert.equal(trialBudget.inspect().remaining_units, 2.0);
  assert.equal(trialBudget.inspect().can_cover_job, false);

  // Third job: remaining (2.0) < 5.0 -> create is gracefully rejected with TRIAL_BUDGET_EXHAUSTED
  await assert.rejects(
    adapter.create({ reference_image: img, prompt: "loft 3" }, ctx, auth),
    (err) => err.code === "TRIAL_BUDGET_EXHAUSTED" && err.status === 429
  );

  // Prior renders and status remain 100% accessible
  const r1Status = await adapter.status(r1.render_id, ctx, auth, { capabilityToken: r1.capability_token });
  assert.equal(r1Status.status, "running");
  const r1Before = adapter.readImage(r1.render_id, ctx, "before", auth, { capabilityToken: r1.capability_token });
  assert.ok(r1Before.bytes.length > 0);
});

test("4. WebDAV transfer via local Unix domain socket HTTP client", async () => {
  const socketDir = mkdtempSync(join(scratchRoot, "dav-"));
  const socketPath = join(socketDir, "dav.sock");

  // In-memory virtual WebDAV storage for the mock server
  const vfs = new Map();
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      if (req.method === "PUT") {
        vfs.set(req.url, body);
        res.writeHead(201, { "Content-Type": "text/plain" });
        res.end("Created");
      } else if (req.method === "GET") {
        if (vfs.has(req.url)) {
          res.writeHead(200, { "Content-Type": "image/png" });
          res.end(vfs.get(req.url));
        } else {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Not Found");
        }
      } else {
        res.writeHead(200);
        res.end("OK");
      }
    });
  });

  await new Promise((resolve) => server.listen(socketPath, resolve));

  try {
    const client = createWebDavSocketClient({ davSocketPath: socketPath });
    const payload = Buffer.from("simulated_png_data_for_webdav_test");
    const uploadedPath = await client.putInput("inputs/render_test_1.png", payload);
    assert.equal(uploadedPath, "inputs/render_test_1.png");

    const fetched = await client.getOutput("inputs/render_test_1.png");
    assert.equal(fetched.toString("utf8"), "simulated_png_data_for_webdav_test");

    // Integration in adapter: verify adapter uses webdavClient
    const db = await openDb();
    const dataDir = mkdtempSync(join(scratchRoot, "dav-adapter-"));
    const createdCalls = [];
    const stub = async (name, args) => {
      createdCalls.push({ name, args });
      if (name === "video_job_create") return { status: "ok", data: { job_id: "dav-job" } };
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "r" } };
      if (name === "video_consent_grant") return { status: "ok", data: { token: "t" } };
      if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
      if (name === "video_job_status") {
        const outBytes = spawnSync("convert", ["-size", "1216x832", "xc:purple", "PNG:-"]).stdout;
        const outSha = createHash("sha256").update(outBytes).digest("hex");
        // Store output into mock WebDAV VFS
        vfs.set("/outputs/dav-job/clip_1.png", outBytes);
        return {
          status: "ok", code: "VMCP_OK", data: {
            final: true,
            result: {
              status: "ok", code: "VMCP_OK", data: {
                account_id: "acct-test",
                clips: [{ index: 1, status: "ok", code: "VMCP_OK", path: "outputs/dav-job/clip_1.png", sha256: outSha }],
                spend: { status: "ok", code: "VMCP_OK", data: { spent_units: 1.5, method: "balance_delta" } },
              }
            }
          }
        };
      }
      throw new Error(name);
    };

    const adapter = createVideoMcpAdapter(db, {
      dataDir,
      runEnabled: true,
      callTool: stub,
      webdavClient: client,
    });

    const ctx = { user_id: "anonymous", tenant_id: "public_trial" };
    const auth = { authenticated: false, anonymous: true };
    const render = await adapter.create({ reference_image: samplePngBase64(), prompt: "japanese tea room" }, ctx, auth);

    // Verify video_job_create received relative WebDAV path, not local path
    const createCall = createdCalls.find((c) => c.name === "video_job_create");
    assert.deepEqual(createCall.args.reference_images, [`inputs/${render.render_id}.png`]);

    // Authorize & run & poll status
    await adapter.authorizeAndRun(render.render_id, ctx, auth, { capabilityToken: render.capability_token });
    const settled = await adapter.status(render.render_id, ctx, auth, { capabilityToken: render.capability_token });
    assert.equal(settled.status, "completed");

    const retrievedImg = adapter.readImage(render.render_id, ctx, "after", auth, { capabilityToken: render.capability_token });
    assert.ok(retrievedImg.bytes.length > 0);
  } finally {
    server.close();
    try { unlinkSync(socketPath); } catch {}
  }
});

test("5. Idempotency & Strict UNKNOWN Handling: timeout holds budget, no auto-retry, manual settlement works", async () => {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "unknown-"));
  const trialBudget = createTrialBudgetStore(db, { totalCap: 50.0, conservativeJobMax: 5.0 });

  let runCallCount = 0;
  const timeoutError = Object.assign(new Error("Remote execution undecided"), {
    code: "VIDEOMCP_TIMEOUT",
    details: { outcome_class: "indeterminate", vmcp_code: "VMCP_REMOTE_UNDECIDED" }
  });

  const stub = async (name) => {
    if (name === "video_job_create") return { status: "ok", data: { job_id: "job-indeterminate" } };
    if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-u" } };
    if (name === "video_consent_grant") return { status: "ok", data: { token: "tok-u" } };
    if (name === "video_job_run") {
      runCallCount += 1;
      throw timeoutError; // Times out into indeterminate
    }
    throw new Error(name);
  };

  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    runEnabled: true,
    callTool: stub,
    trialBudgetStore: trialBudget,
    conservativeJobMaxUnits: 5.0,
  });

  const ctx = { user_id: "anonymous", tenant_id: "public_trial" };
  const auth = { authenticated: false, anonymous: true };
  const render = await adapter.create({ reference_image: samplePngBase64(), prompt: "modern kitchen" }, ctx, auth);

  // authorizeAndRun fails with indeterminate timeout
  await assert.rejects(
    adapter.authorizeAndRun(render.render_id, ctx, auth, { capabilityToken: render.capability_token }),
    (err) => err.details?.outcome_class === "indeterminate"
  );

  // Status is recorded as 'unknown'
  const row = db.prepare("SELECT status, reserved_units FROM stylematch_video_render_jobs WHERE render_id=?").get(render.render_id);
  assert.equal(row.status, "unknown");
  assert.equal(row.reserved_units, 5.0);

  // The 5.0 reserved budget is HELD in trial budget! NOT released!
  const budgetState = trialBudget.inspect();
  assert.equal(budgetState.reserved_units, 5.0);
  assert.equal(budgetState.spent_units, 0.0);
  assert.equal(budgetState.remaining_units, 45.0);

  // Strict NO-RETRY invariant: run was called exactly once, no auto-retry was made
  assert.equal(runCallCount, 1);

  // Manual settlement by operator (releasing after investigating)
  const settleRes = adapter.manualSettleUnknown(render.render_id, { action: "release", ctx });
  assert.equal(settleRes.status, "released_manual");

  // Budget is now freed
  const afterSettleBudget = trialBudget.inspect();
  assert.equal(afterSettleBudget.reserved_units, 0.0);
  assert.equal(afterSettleBudget.remaining_units, 50.0);
});
