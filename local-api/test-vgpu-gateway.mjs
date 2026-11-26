import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
  MAX_ACCOUNTS_PER_JOB_LIMIT,
  WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS,
  classifyVgpuOutcome,
  createVgpuGateway,
  createVgpuTxt2ImgProvider,
  createWarmManager,
  normalizeComputeReceipt,
  resolveMaxAccountsPerJob,
  unwrapWarmToolEnvelope,
} from "./modules/vgpu-gateway/index.mjs";
import { createRestyleRenderService as createVideoMcpAdapter } from "./modules/pipelines/restyle-render-service.mjs";

const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-vgpu-gateway-test-${process.pid}-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

const SAMPLE_PNG = spawnSync("convert", ["-size", "1024x1024", "xc:navy", "PNG:-"]).stdout;
const SAMPLE_PNG_SHA = createHash("sha256").update(SAMPLE_PNG).digest("hex");

test("A41 single shared OAuth tokenCache enforces 900s job margin and 1500s warmRenew margin", async () => {
  assert.equal(DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS, 900);
  assert.equal(WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS, 1500);

  const nowSec = 1_700_000_000;
  let oauthCalls = 0;
  const seenAuthTokens = [];
  const dataDir = join(scratchRoot, "token-cache-shared");
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });

  const envBackup = {
    creds: process.env.VGPU_TXT2IMG_CREDENTIALS_JSON,
  };
  // Remaining TTL = 1200s (> 900s job margin, <= 1500s warmRenew margin)
  process.env.VGPU_TXT2IMG_CREDENTIALS_JSON = JSON.stringify({
    kinmencabin: {
      access_token: "tok_initial_1200s",
      expires_at: nowSec + 1200,
      refresh_token: "ref_tok_1",
      client_id: "cid_1",
      client_secret: "csec_1",
    },
  });

  try {
    const gateway = createVgpuGateway({
      dataDir,
      accountPriority: ["kinmencabin"],
      pollIntervalMs: 5,
      nowSec: () => nowSec,
      serverUrl: "https://127.0.0.1:8443/mcp",
      caPem: "DUMMY-CA",
      serviceBearer: "a".repeat(64),
      fetch: async (url) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          oauthCalls += 1;
          return {
            ok: true,
            status: 200,
            async json() {
              return { access_token: "tok_refreshed_3600s", expires_in: 3600 };
            },
          };
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      },
      executor: {
        async callTool(name, _args, opts) {
          seenAuthTokens.push({ name, token: opts.credentials?.[0]?.access_token });
          if (name === "video_job_create") return { status: "ok", data: { job_id: "job_tc_1" } };
          if (name === "video_consent_request") return { status: "ok", data: { request_id: "req_tc_1", token: "ctok_1" } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") {
            return {
              status: "ok",
              data: {
                final: true,
                phase: "settled",
                outcome: "ok",
                result: { status: "ok", code: "VMCP_OK", data: { clips: [{ index: 1, status: "ok", sha256: SAMPLE_PNG_SHA }] } },
              },
            };
          }
          if (name === "video_warm_renew") {
            return {
              status: "ok",
              code: "VMCP_OK",
              renewed: [{ lease_id: "lease_tc_1", account_id: opts.credentials?.[0]?.account_id, state: "warm", idle_remaining_seconds: 14400 }],
            };
          }
          throw new Error(`Unexpected tool ${name}`);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) {
            const txt = JSON.stringify({ clips: [{ index: 1, sha256: SAMPLE_PNG_SHA, bytes: SAMPLE_PNG.length }] });
            return { contents: [{ text: txt, _meta: { bytes: Buffer.byteLength(txt), sha256: createHash("sha256").update(txt).digest("hex") } }] };
          }
          return { contents: [{ bytes: SAMPLE_PNG, _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_PNG_SHA } }] };
        },
      },
    });

    // 1. Job dispatch at 1200s remaining (> 900s) uses initial token with 0 OAuth refreshes
    await gateway.executeComputeJob({ prompt: "modern living room" });
    assert.equal(oauthCalls, 0);
    assert.equal(seenAuthTokens.find((x) => x.name === "video_job_create")?.token, "tok_initial_1200s");

    // 2. warmRenew at 1200s remaining (<= 1500s) triggers OAuth refresh and caches the 3600s token in tokenCache
    const renewRes = await gateway.warmRenew();
    assert.equal(renewRes.status, "ok");
    assert.equal(oauthCalls, 1);
    assert.equal(seenAuthTokens.find((x) => x.name === "video_warm_renew")?.token, "tok_refreshed_3600s");
    const cached = gateway.tokenCache.get("8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3");
    assert.equal(cached?.access_token, "tok_refreshed_3600s");
    assert.equal(cached?.expires_at, nowSec + 3600);

    // 3. Subsequent job reads from the SAME shared tokenCache without calling OAuth again
    process.env.VGPU_TXT2IMG_CREDENTIALS_JSON = JSON.stringify({
      kinmencabin: {
        access_token: "tok_stale_100s",
        expires_at: nowSec + 100,
        refresh_token: "ref_tok_1",
        client_id: "cid_1",
        client_secret: "csec_1",
      },
    });
    seenAuthTokens.length = 0;
    await gateway.executeComputeJob({ prompt: "japandi dining room" });
    assert.equal(oauthCalls, 1);
    assert.equal(seenAuthTokens.find((x) => x.name === "video_job_create")?.token, "tok_refreshed_3600s");
    gateway.close();
  } finally {
    if (envBackup.creds === undefined) delete process.env.VGPU_TXT2IMG_CREDENTIALS_JSON;
    else process.env.VGPU_TXT2IMG_CREDENTIALS_JSON = envBackup.creds;
  }
});

test("A4 warmRenew / warmStop parity across gateway, txt2img shim, and videomcp shim + dead lease purge", async () => {
  let mode = "ok";
  const mockTool = async (name, body) => {
    if (name === "video_warm_renew") {
      if (mode === "unsupported") throw Object.assign(new Error("Unknown tool video_warm_renew"), { code: "-32601" });
      if (mode === "not_found") return { status: "error", code: "VMCP_WARM_NOT_FOUND", message: "lease expired" };
      if (mode === "empty") return { content: [{ type: "text", text: JSON.stringify({ status: "empty", code: "VMCP_WARM_EMPTY", renewed: [] }) }] };
      return {
        structuredContent: {
          status: "ok",
          code: "VMCP_OK",
          renewed: [{
            lease_id: body.lease_id || "lease_parity_1",
            account_id: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3",
            warm_family: "sdxl-l4",
            runtime_id: "rt_p1",
            state: "warm",
            idle_remaining_seconds: 14000,
          }],
        },
      };
    }
    if (name === "video_warm_stop") {
      return {
        structuredContent: {
          status: "ok",
          code: "VMCP_OK",
          stopped: [{
            lease_id: body.lease_id || "lease_parity_1",
            account_id: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3",
            teardown_status: body.stop_after_current ? "stop_after_current_scheduled" : "stopped",
          }],
        },
      };
    }
    throw new Error(`Unexpected tool: ${name}`);
  };

  const gw = createVgpuGateway({
    accountPriority: ["kinmencabin"],
    loadAccountCredentials: async () => ({ access_token: "tok", expires_at: Math.floor(Date.now() / 1000) + 3600 }),
    executor: { callTool: mockTool },
  });
  const txtShim = createVgpuTxt2ImgProvider({
    accountPriority: ["kinmencabin"],
    loadAccountCredentials: async () => ({ access_token: "tok", expires_at: Math.floor(Date.now() / 1000) + 3600 }),
    executor: { callTool: mockTool },
  });
  const db = new DatabaseSync(":memory:");
  const adpShim = createVideoMcpAdapter(db, {
    dataDir: scratchRoot,
    davSocketPath: null,
    accountPriority: ["kinmencabin"],
    callTool: mockTool,
  });

  try {
    const [r1, r2, r3] = await Promise.all([gw.warmRenew(), txtShim.warmRenew(), adpShim.warmRenew()]);
    assert.equal(r1.status, "ok");
    assert.equal(r2.status, "ok");
    assert.equal(r3.status, "ok");
    assert.equal(r1.renewed[0].account_label, "kinmencabin");
    assert.equal(r2.renewed[0].account_label, "kinmencabin");
    assert.equal(r3.renewed[0].account_label, "kinmencabin");

    const [s1, s2, s3] = await Promise.all([
      gw.warmStop({ leaseId: "lease_parity_1", stopAfterCurrent: true }),
      txtShim.warmStop({ leaseId: "lease_parity_1", stopAfterCurrent: true }),
      adpShim.warmStop({ leaseId: "lease_parity_1", stopAfterCurrent: true }),
    ]);
    assert.equal(s1.stopped[0].teardown_status, "stop_after_current_scheduled");
    assert.equal(s2.stopped[0].teardown_status, "stop_after_current_scheduled");
    assert.equal(s3.stopped[0].teardown_status, "stop_after_current_scheduled");

    mode = "empty";
    assert.equal((await gw.warmRenew()).status, "empty");
    assert.equal((await txtShim.warmRenew()).status, "empty");
    assert.equal((await adpShim.warmRenew()).status, "empty");

    mode = "unsupported";
    assert.equal((await gw.warmRenew()).status, "unsupported");
    assert.equal((await txtShim.warmRenew()).status, "unsupported");
    assert.equal((await adpShim.warmRenew()).status, "unsupported");

    // WarmLeaseManager wired to gateway purges dead lease on VMCP_WARM_NOT_FOUND
    mode = "ok";
    const mgr = createWarmManager({ gateway: gw, enabled: true });
    await mgr.manualRenew();
    assert.equal(mgr.getActiveLeasesSummary().length, 1);
    mode = "not_found";
    await mgr.manualRenew({ leaseId: "lease_parity_1" });
    assert.equal(mgr.getActiveLeasesSummary().length, 0);
  } finally {
    gw.close();
    txtShim.close();
    adpShim.close();
    db.close();
  }
});

test("A44 unwrapWarmToolEnvelope + 5-way outcome classification (ok/failed/empty/not-run/indeterminate)", () => {
  assert.deepEqual(
    unwrapWarmToolEnvelope({ structuredContent: { status: "ok", renewed: [{ lease_id: "l1" }] } }),
    { status: "ok", renewed: [{ lease_id: "l1" }] },
  );
  assert.deepEqual(
    unwrapWarmToolEnvelope({ content: [{ type: "text", text: "{\"status\":\"empty\",\"renewed\":[]}" }] }),
    { status: "empty", renewed: [] },
  );
  assert.deepEqual(
    unwrapWarmToolEnvelope({ isError: true, content: [{ type: "text", text: "plain error text" }] }),
    { status: "error", message: "plain error text" },
  );

  // 5-way classification
  assert.equal(
    classifyVgpuOutcome({ status: "ok", data: { final: true, phase: "settled", outcome: "ok", result: { status: "ok", code: "VMCP_OK" } } }).outcome_class,
    "ok",
  );
  assert.equal(
    classifyVgpuOutcome({ status: "ok", data: { final: true, phase: "settled", outcome: "failed", result: { status: "failed", code: "VMCP_EXEC_FAILED" } } }).outcome_class,
    "failed",
  );
  assert.equal(
    classifyVgpuOutcome({ status: "empty", code: "VMCP_WARM_EMPTY", renewed: [] }).outcome_class,
    "empty",
  );
  assert.equal(
    classifyVgpuOutcome({ status: "not-run", code: "VGPUMCP_NOT_CONFIGURED" }).outcome_class,
    "not-run",
  );
  assert.equal(
    classifyVgpuOutcome({ status: "ok", data: { final: true, phase: "settled", code: "VMCP_STATE_STALE" } }).outcome_class,
    "indeterminate",
  );
  assert.equal(
    classifyVgpuOutcome(Object.assign(new Error("timeout"), { code: "VIDEOMCP_TIMEOUT", details: { outcome_class: "indeterminate" } })).outcome_class,
    "indeterminate",
  );

  const receipt = normalizeComputeReceipt({
    backend: "txt2img-sdxl-colab",
    jobId: "j_canon_1",
    account: "kinmencabin",
    statusResult: {
      status: "ok",
      data: {
        final: true,
        phase: "settled",
        outcome: "ok",
        result: { status: "ok", code: "VMCP_OK", data: { warm_reused: true, warm_lease_id: "l_1", spend: { data: { spent_units: 0.75 } } } },
      },
    },
  });
  assert.equal(receipt.outcome_class, "ok");
  assert.equal(receipt.warm.warm_reused, true);
  assert.equal(receipt.spend_units, 0.75);
});

test("A41/A42 up-to-16 unpinned failover excludes miatlab.api and stops immediately on indeterminate", async () => {
  assert.equal(MAX_ACCOUNTS_PER_JOB_LIMIT, 16);
  assert.equal(resolveMaxAccountsPerJob("16"), 16);
  assert.equal(resolveMaxAccountsPerJob("99"), 16);

  const sixteenAccounts = Array.from({ length: 16 }, (_, i) => `acct${i + 1}`);
  const suppliedHistory = [];
  const dataDir = join(scratchRoot, "failover-16");
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });

  const gw = createVgpuGateway({
    dataDir,
    pollIntervalMs: 5,
    maxAccountsPerJob: 16,
    accountPriority: ["miatlab.api", ...sixteenAccounts],
    loadAccountCredentials: async (acct) => ({
      account_id: createHash("sha256").update(acct).digest("hex"),
      access_token: `tok_${acct}`,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    }),
    executor: {
      async callTool(name, _args, opts) {
        if (name === "video_job_create") {
          suppliedHistory.push(opts.accounts);
          if (opts.accounts.includes("acct1")) {
            return {
              status: "not-run",
              code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE",
              message: "acct1 cooling down",
              data: { charged: false, account_id: createHash("sha256").update("acct1").digest("hex") },
            };
          }
          return { status: "ok", data: { job_id: "job_16_ok" } };
        }
        if (name === "video_consent_request") return { status: "ok", data: { request_id: "r16", token: "ct16" } };
        if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
        if (name === "video_job_status") {
          return {
            status: "ok",
            data: {
              final: true,
              phase: "settled",
              outcome: "ok",
              result: { status: "ok", code: "VMCP_OK", data: { clips: [{ index: 1, status: "ok", sha256: SAMPLE_PNG_SHA }] } },
            },
          };
        }
        throw new Error(`Unexpected tool ${name}`);
      },
      async readResource(uri) {
        if (uri.endsWith("result.json")) {
          const txt = JSON.stringify({ clips: [{ index: 1, sha256: SAMPLE_PNG_SHA, bytes: SAMPLE_PNG.length }] });
          return { contents: [{ text: txt, _meta: { bytes: Buffer.byteLength(txt), sha256: createHash("sha256").update(txt).digest("hex") } }] };
        }
        return { contents: [{ bytes: SAMPLE_PNG, _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_PNG_SHA } }] };
      },
    },
  });

  try {
    assert.equal(gw.accountPriority.includes("miatlab.api"), false);
    assert.equal(gw.accountPriority.length, 16);

    const out = await gw.executeComputeJob({ prompt: "scandinavian oak bedroom" });
    assert.equal(out.jobId, "job_16_ok");
    assert.equal(suppliedHistory.length, 2);
    assert.equal(suppliedHistory[0].length, 16);
    assert.equal(suppliedHistory[1].length, 15);
    assert.equal(suppliedHistory[1].includes("acct1"), false);
  } finally {
    gw.close();
  }

  // Indeterminate on video_job_run MUST NOT retry/failover
  let createCalls = 0;
  const gwIndet = createVgpuGateway({
    dataDir,
    pollIntervalMs: 5,
    accountPriority: ["acct1", "acct2"],
    loadAccountCredentials: async (acct) => ({
      account_id: createHash("sha256").update(acct).digest("hex"),
      access_token: `tok_${acct}`,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    }),
    executor: {
      async callTool(name) {
        if (name === "video_job_create") {
          createCalls += 1;
          return { status: "ok", data: { job_id: "job_indet_1" } };
        }
        if (name === "video_consent_request") return { status: "ok", data: { request_id: "ri", token: "cti" } };
        if (name === "video_job_run") throw Object.assign(new Error("transport lost"), { code: "VGPUMCP_TIMEOUT_UNKNOWN" });
        throw new Error(`Unexpected tool ${name}`);
      },
    },
  });
  try {
    await assert.rejects(() => gwIndet.executeComputeJob({ prompt: "minimalist kitchen" }), (err) => {
      assert.equal(err.details?.outcome_class, "indeterminate");
      assert.equal(err.details?.pre_s1, false);
      return true;
    });
    assert.equal(createCalls, 1);
  } finally {
    gwIndet.close();
  }
});

test("A42/A43 warmRenew & warmStop preserve full multi-account delegated namespace, >=1500s refresh margin, and service auth", async () => {
  const accounts = ["kinmencabin", "braworm", "bigdatadog", "fraworm", "jewery-101", "buyao2014", "raw.sob.com.tw", "yeatsluo"];
  const bearer = "b".repeat(64);
  const jeweryId = createHash("sha256").update("jewery-101").digest("hex");
  const seenMargins = [];
  const callHistory = [];
  const dataDir = join(scratchRoot, "warm-namespace");
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });

  const namespaceForCreds = (creds = []) => `delegated:${[...new Set(creds.map((c) => c.account_id))].sort().join(",")}`;

  let activeNamespace = null;
  const gw = createVgpuGateway({
    dataDir,
    pollIntervalMs: 5,
    accountPriority: accounts,
    serviceBearer: bearer,
    caPem: "DUMMY-CA",
    serverUrl: "https://127.0.0.1:8443/mcp",
    loadAccountCredentials: async (acct, { refreshMarginSeconds }) => {
      seenMargins.push({ acct, refreshMarginSeconds });
      return {
        account_id: createHash("sha256").update(acct).digest("hex"),
        access_token: `tok_${acct}_m${refreshMarginSeconds}`,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      };
    },
    executor: {
      async callTool(name, args, opts) {
        callHistory.push({
          name,
          args,
          accountIds: (opts.credentials || []).map((c) => c.account_id),
          serviceAuth: opts.headers?.["x-vgpu-service-authorization"] || null,
        });
        const callerNs = namespaceForCreds(opts.credentials);
        if (name === "video_job_create") {
          activeNamespace = callerNs;
          return { status: "ok", data: { job_id: "job_ns_1" } };
        }
        if (name === "video_consent_request") return { status: "ok", data: { request_id: "r_ns_1", token: "ct_ns_1", account_id: jeweryId } };
        if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
        if (name === "video_job_status") {
          return {
            status: "ok",
            data: {
              final: true,
              phase: "settled",
              outcome: "ok",
              result: {
                status: "ok",
                code: "VMCP_OK",
                data: {
                  account_id: jeweryId,
                  warm_retained: true,
                  warm_lease_id: "wl-1df51425-b66",
                  clips: [{ index: 1, status: "ok", sha256: SAMPLE_PNG_SHA }],
                },
              },
            },
          };
        }
        if (name === "video_warm_renew") {
          if (callerNs !== activeNamespace) {
            return { status: "empty", code: "VMCP_WARM_NOT_FOUND", renewed: [] };
          }
          return {
            status: "ok",
            code: "VMCP_OK",
            renewed: [{
              lease_id: args.lease_id || "wl-1df51425-b66",
              account_id: jeweryId,
              warm_family: "interior-restyle",
              runtime_id: "rt_jewery_1",
              state: "warm",
              idle_remaining_seconds: 14200,
            }],
          };
        }
        if (name === "video_warm_stop") {
          if (callerNs !== activeNamespace) {
            return { status: "empty", code: "VMCP_WARM_NOT_FOUND", stopped: [] };
          }
          return {
            status: "ok",
            code: "VMCP_OK",
            stopped: [{ lease_id: args.lease_id || "wl-1df51425-b66", account_id: jeweryId, teardown_status: "ok" }],
          };
        }
        throw new Error(`Unexpected tool ${name}`);
      },
      async readResource(uri) {
        if (uri.endsWith("result.json")) {
          const txt = JSON.stringify({ clips: [{ index: 1, sha256: SAMPLE_PNG_SHA, bytes: SAMPLE_PNG.length }] });
          return { contents: [{ text: txt, _meta: { bytes: Buffer.byteLength(txt), sha256: createHash("sha256").update(txt).digest("hex") } }] };
        }
        return { contents: [{ bytes: SAMPLE_PNG, _meta: { bytes: SAMPLE_PNG.length, sha256: SAMPLE_PNG_SHA } }] };
      },
    },
  });

  try {
    const out = await gw.executeComputeJob({ prompt: "warm nordic loft" });
    assert.equal(out.account, "jewery-101");
    assert.equal(out.warm_lease_id, "wl-1df51425-b66");

    seenMargins.length = 0;
    const renewAll = await gw.warmRenew();
    assert.equal(renewAll.status, "ok");
    assert.equal(renewAll.renewed.length, 1);
    assert.equal(renewAll.renewed[0].lease_id, "wl-1df51425-b66");
    assert.equal(renewAll.renewed[0].account_label, "jewery-101");
    assert.equal(seenMargins.length, 8);
    assert.ok(seenMargins.every((m) => m.refreshMarginSeconds === WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS));

    const renewById = await gw.warmRenew({ leaseId: "wl-1df51425-b66" });
    assert.equal(renewById.status, "ok");
    assert.equal(renewById.renewed[0].lease_id, "wl-1df51425-b66");

    seenMargins.length = 0;
    const stopRes = await gw.warmStop();
    assert.equal(stopRes.status, "ok");
    assert.equal(stopRes.stopped[0].lease_id, "wl-1df51425-b66");
    assert.equal(stopRes.stopped[0].account_label, "jewery-101");
    assert.equal(seenMargins.length, 8);
    assert.ok(seenMargins.every((m) => m.refreshMarginSeconds === DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS));

    const createCall = callHistory.find((c) => c.name === "video_job_create");
    const renewCall = callHistory.find((c) => c.name === "video_warm_renew");
    const stopCall = callHistory.find((c) => c.name === "video_warm_stop");
    assert.deepEqual(renewCall.accountIds, createCall.accountIds);
    assert.deepEqual(stopCall.accountIds, createCall.accountIds);
    assert.equal(createCall.serviceAuth, `Bearer ${bearer}`);
    assert.equal(renewCall.serviceAuth, `Bearer ${bearer}`);
    assert.equal(stopCall.serviceAuth, `Bearer ${bearer}`);
  } finally {
    gw.close();
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});
