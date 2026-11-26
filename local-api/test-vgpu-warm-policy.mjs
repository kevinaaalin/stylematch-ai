import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  computeDynamicWarmTimeout,
  computeLeaseIdleSeconds,
  createSiteTrafficTracker,
  createWarmManager,
  getTaipeiDateHour,
  resolveWarmRenewConfig,
  resolveWarmTimeoutBounds,
  shouldCountSiteTraffic,
  WARM_HARD_MAX_TIMEOUT_SECONDS,
  WARM_HARD_MIN_TIMEOUT_SECONDS,
} from "./modules/vgpu-gateway/index.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-warm-policy-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

function taipeiMs(hour, dateStr = "2026-11-25") {
  return Date.parse(`${dateStr}T${String(hour).padStart(2, "0")}:15:00+08:00`);
}

test("cold-start prior curve: 03:00 -> 3600s, 14:00 & 20:00 -> 14400s, shoulder -> strictly between", () => {
  const offPeak = computeDynamicWarmTimeout({ nowMs: taipeiMs(3) });
  assert.equal(offPeak.current_hour_taipei, 3);
  assert.equal(offPeak.min_timeout_seconds, 3600);
  assert.equal(offPeak.max_timeout_seconds, 14400);
  assert.equal(offPeak.dynamic_timeout_seconds, 3600);
  assert.equal(offPeak.dynamic_timeout_hours, 1);
  assert.equal(offPeak.traffic_ratio, 0);
  assert.equal(offPeak.source, "cold_start_prior");

  for (const peakHour of [14, 20]) {
    const peak = computeDynamicWarmTimeout({ nowMs: taipeiMs(peakHour) });
    assert.equal(peak.current_hour_taipei, peakHour);
    assert.equal(peak.dynamic_timeout_seconds, 14400);
    assert.equal(peak.dynamic_timeout_hours, 4);
    assert.equal(peak.traffic_ratio, 1);
  }

  for (const shoulderHour of [8, 9, 23]) {
    const mid = computeDynamicWarmTimeout({ nowMs: taipeiMs(shoulderHour) });
    assert.ok(
      mid.dynamic_timeout_seconds > 3600 && mid.dynamic_timeout_seconds < 14400,
      `hour ${shoulderHour} -> ${mid.dynamic_timeout_seconds}s should be strictly between 3600 and 14400`,
    );
  }
});

test("observed traffic overrides prior curve once sample confidence reaches alpha=1", () => {
  const hourlyHits = new Array(24).fill(5);
  hourlyHits[23] = 600; // Late-night custom peak at 23:00 Taipei
  hourlyHits[14] = 20;

  const h23 = computeDynamicWarmTimeout({ nowMs: taipeiMs(23), hourlyHits });
  assert.equal(h23.alpha, 1);
  assert.equal(h23.source, "observed_traffic");
  assert.equal(h23.traffic_ratio, 1);
  assert.equal(h23.dynamic_timeout_seconds, 14400);

  const h03 = computeDynamicWarmTimeout({ nowMs: taipeiMs(3), hourlyHits });
  assert.equal(h03.dynamic_timeout_seconds, 3600);

  const h14 = computeDynamicWarmTimeout({ nowMs: taipeiMs(14), hourlyHits });
  assert.ok(h14.dynamic_timeout_seconds < 5000, `hour 14 should drop near min when 23:00 dominates (${h14.dynamic_timeout_seconds})`);
});

test("bounds and config clamps enforce [3600, 14400] and >= 60000ms renew floor", () => {
  assert.deepEqual(
    resolveWarmTimeoutBounds({ STYLEMATCH_VGPU_WARM_MIN_TIMEOUT_SECONDS: "120", STYLEMATCH_VGPU_WARM_MAX_TIMEOUT_SECONDS: "99999" }),
    { minTimeoutSeconds: WARM_HARD_MIN_TIMEOUT_SECONDS, maxTimeoutSeconds: WARM_HARD_MAX_TIMEOUT_SECONDS },
  );
  assert.equal(resolveWarmRenewConfig({ STYLEMATCH_VGPU_WARM_RENEW_INTERVAL_MS: "5000" }, { isVgpuConfigured: true }).intervalMs, 60_000);
  assert.equal(resolveWarmRenewConfig({ STYLEMATCH_VGPU_WARM_RENEW_ENABLED: "0" }, { isVgpuConfigured: true }).enabled, false);
  assert.equal(resolveWarmRenewConfig({}, { isVgpuConfigured: true }).enabled, true);
  assert.equal(resolveWarmRenewConfig({}, { isVgpuConfigured: false }).enabled, false);
});

test("site_hourly_traffic tracker counts real site traffic, ignores health/pollers, and persists to SQLite", () => {
  assert.equal(shouldCountSiteTraffic("GET", "/api/v1/ai/health"), false);
  assert.equal(shouldCountSiteTraffic("GET", "/api/v1/health"), false);
  assert.equal(shouldCountSiteTraffic("GET", "/api/v1/ai/image-tasks/aitask_123"), false);
  assert.equal(shouldCountSiteTraffic("GET", "/api/v1/stylematch/videomcp/renders/render_123"), false);
  assert.equal(shouldCountSiteTraffic("GET", "/api/v1/support/messages"), false);
  assert.equal(shouldCountSiteTraffic("GET", "/api/v1/admin/outputs"), false);
  assert.equal(shouldCountSiteTraffic("OPTIONS", "/api/v1/ai/image-tasks"), false);
  assert.equal(shouldCountSiteTraffic("POST", "/api/v1/ai/image-tasks"), true);
  assert.equal(shouldCountSiteTraffic("GET", "/api/v1/stylematch/projects"), true);

  const db = new DatabaseSync(":memory:");
  let fakeNow = taipeiMs(21);
  const tracker = createSiteTrafficTracker({ db, nowMs: () => fakeNow, flushIntervalMs: 0, flushBatchThreshold: 100 });
  try {
    assert.equal(tracker.recordRequest("GET", "/api/v1/ai/health", fakeNow), false);
    assert.equal(tracker.recordRequest("GET", "/api/v1/ai/image-tasks/t1", fakeNow), false);
    for (let i = 0; i < 12; i += 1) {
      assert.equal(tracker.recordRequest("POST", "/api/v1/ai/image-tasks", fakeNow), true);
    }
    tracker.flush();
    const { bucketDate, hourTaipei } = getTaipeiDateHour(fakeNow);
    const row = db.prepare("SELECT hits FROM site_hourly_traffic WHERE bucket_date=? AND hour_taipei=?").get(bucketDate, hourTaipei);
    assert.equal(row.hits, 12);
    const policy = tracker.evaluatePolicy(fakeNow);
    assert.equal(policy.observed_hits_14d, 12);
    assert.equal(policy.current_hour_taipei, 21);
  } finally {
    tracker.close();
    db.close();
  }
});

test("createWarmManager enforcement: renews when idle < dynamic_ttl and calls warmStop when idle >= dynamic_ttl", async () => {
  let fakeNow = taipeiMs(3); // off-peak -> dynamic_timeout_seconds = 3600s
  let idleRemainingSeconds = 14000; // vgpuIdle = 400s < 3600s
  const calls = [];

  const manager = createWarmManager({
    enabled: true,
    intervalMs: 1_500_000,
    policyCheckIntervalMs: 300_000,
    nowMs: () => fakeNow,
    log: () => {},
    evaluatePolicy: (ts) => computeDynamicWarmTimeout({ nowMs: ts }),
    provider: {
      async warmRenew({ leaseId } = {}) {
        calls.push({ op: "renew", leaseId: leaseId || null });
        return {
          status: "ok",
          code: "VMCP_OK",
          renewed: [{
            lease_id: "lease_dyn_1",
            account_id: "acct_1",
            warm_family: "sdxl-l4",
            runtime_id: "rt_dyn_1",
            state: "warm",
            idle_deadline: new Date(fakeNow + idleRemainingSeconds * 1000).toISOString(),
            effective_stop_at: new Date(fakeNow + 14400_000).toISOString(),
            token_expires_at: Math.floor(fakeNow / 1000) + 3600,
            idle_remaining_seconds: idleRemainingSeconds,
          }],
        };
      },
      async warmStop({ leaseId, stopAfterCurrent } = {}) {
        calls.push({ op: "stop", leaseId: leaseId || null, stopAfterCurrent: stopAfterCurrent ?? null });
        return {
          status: "ok",
          code: "VMCP_OK",
          stopped: [{ lease_id: leaseId || "lease_dyn_1", teardown_status: "ok" }],
        };
      },
    },
  });

  // 1. Initial tick: vgpuIdle = 400s < 3600s -> renews, never stops
  const first = await manager.tick();
  assert.equal(first.action, "renewed");
  assert.equal(first.renewedCount, 1);
  assert.equal(first.stoppedCount, 0);
  assert.equal(manager.getActiveLeasesSummary().length, 1);
  assert.deepEqual(calls.map((c) => c.op), ["renew"]);

  // 2. Advance 55 minutes (3300s): total idle = 3700s >= 3600s (03:00 Taipei off-peak TTL) -> MUST stop instead of renew!
  fakeNow += 55 * 60_000;
  assert.ok(computeLeaseIdleSeconds({ lease: { idle_remaining_seconds: 14000, _observedAtMs: fakeNow - 55 * 60_000 }, nowMs: fakeNow }) >= 3600);
  const second = await manager.tick();
  assert.equal(second.action, "stopped");
  assert.equal(second.stoppedCount, 1);
  assert.equal(second.renewedCount, 0);
  assert.equal(manager.getActiveLeasesSummary().length, 0);
  assert.deepEqual(calls, [
    { op: "renew", leaseId: null },
    { op: "stop", leaseId: "lease_dyn_1", stopAfterCurrent: null },
  ]);

  // 3. Peak hour check (14:00 -> 14400s): 4000s idle < 14400s -> keeps renewing!
  calls.length = 0;
  fakeNow = taipeiMs(14);
  idleRemainingSeconds = 10400; // vgpuIdle = 4000s < 14400s
  const third = await manager.tick({ forceRenew: true });
  assert.equal(third.action, "renewed");
  assert.equal(third.policy.dynamic_timeout_seconds, 14400);
  assert.equal(third.stoppedCount, 0);
  assert.deepEqual(calls, [{ op: "renew", leaseId: null }]);
});

test("server.mjs exposes warm_renew + warm_policy in /api/v1/ai/health and admin-only warm-renew/warm-stop endpoints", async () => {
  const port = 14000 + Math.floor(Math.random() * 900);
  const origin = `http://127.0.0.1:${port}`;
  const dataDir = join(scratchRoot, "server");
  mkdirSync(dataDir, { recursive: true });
  const dbPath = join(dataDir, "server.db");
  const stamp = Date.now();
  const adminEmail = `warm_admin_${stamp}@example.com`;
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      AI_IMAGE_PROVIDER: "comfyui",
      COMFYUI_URL: "http://127.0.0.1:9",
      GOOGLE_GENAI_API_KEY: "",
      GEMINI_API_KEY: "",
      ISAFE_API_PORT: String(port),
      ISAFE_DB_PATH: dbPath,
      ISAFE_DATA_DIR: dataDir,
      ISAFE_LOCAL_TOKEN: "warm-test-local-token",
      AUTH_SECRET: "warm-test-secret",
      STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
      STYLEMATCH_ADMIN_EMAILS: adminEmail,
      STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0",
      STYLEMATCH_VGPU_WARM_RENEW_ENABLED: "0",
      SMTP_HOST: "",
      STRIPE_SECRET_KEY: "",
    },
    stdio: "ignore",
  });

  const call = async (path, { token, method = "GET", body } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  };
  const register = async (email, name) => {
    const reg = await call("/api/v1/auth/register", { method: "POST", body: { email, password: "WarmAdmin123!", name } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const ok = await call("/api/v1/auth/verify-email", { method: "POST", token: reg.data.token, body: { code: reg.data.dev_code, email } });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    return { token: ok.data.token || reg.data.token };
  };

  try {
    for (let i = 0; i < 80; i += 1) {
      try { if ((await fetch(`${origin}/api/v1/health`)).ok) break; } catch { /* boot */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    const admin = await register(adminEmail, "Warm Admin");
    const member = await register(`warm_member_${stamp}@example.com`, "Member");

    const health = await call("/api/v1/ai/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.vgpumcp.warm_renew.enabled, false);
    assert.equal(health.data.vgpumcp.warm_renew.interval_ms, 1500000);
    assert.equal(health.data.vgpumcp.warm_policy.min_timeout_seconds, 3600);
    assert.equal(health.data.vgpumcp.warm_policy.max_timeout_seconds, 14400);
    assert.ok(
      health.data.vgpumcp.warm_policy.dynamic_timeout_seconds >= 3600
      && health.data.vgpumcp.warm_policy.dynamic_timeout_seconds <= 14400,
    );

    assert.equal((await call("/api/v1/admin/vgpu/warm-renew", { method: "POST", body: {} })).status, 401);
    assert.equal((await call("/api/v1/admin/vgpu/warm-stop", { method: "POST", body: {} })).status, 401);
    assert.equal((await call("/api/v1/admin/vgpu/warm-renew", { method: "POST", token: member.token, body: {} })).status, 403);
    assert.equal((await call("/api/v1/admin/vgpu/warm-stop", { method: "POST", token: member.token, body: {} })).status, 403);

    const adminRenew = await call("/api/v1/admin/vgpu/warm-renew", { method: "POST", token: admin.token, body: {} });
    assert.equal(adminRenew.status, 200);
    assert.equal(adminRenew.data.status, "unsupported");
    assert.deepEqual(adminRenew.data.renewed, []);

    const adminStop = await call("/api/v1/admin/vgpu/warm-stop", { method: "POST", token: admin.token, body: { stop_after_current: true } });
    assert.equal(adminStop.status, 200);
    assert.equal(adminStop.data.status, "unsupported");
    assert.deepEqual(adminStop.data.stopped, []);
  } finally {
    child.kill();
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});

test("createWarmManager: freshly completed/retained job resets vgpu_idle so low server idle_remaining_seconds never auto-stops prematurely", async () => {
  let fakeNow = taipeiMs(23); // peak/shoulder -> dynamic_timeout_seconds around 7000s (specifically >= 4463s)
  const stopCalls = [];
  const logs = [];
  const jeweryId = "a1ff530baf44b87bd632c5aea57a1663e784389e36de6d0b991cd3e4f75e3a82";

  const manager = createWarmManager({
    enabled: true,
    intervalMs: 1_500_000,
    policyCheckIntervalMs: 300_000,
    nowMs: () => fakeNow,
    log: (line) => logs.push(line),
    evaluatePolicy: () => ({ dynamic_timeout_seconds: 4463, min_timeout_seconds: 3600, max_timeout_seconds: 14400 }),
    provider: {
      async warmRenew() {
        return {
          status: "ok",
          code: "VMCP_OK",
          renewed: [{
            lease_id: "wl-4a9b0235-130",
            account_id: jeweryId,
            warm_family: "txt2img-sdxl-colab",
            runtime_id: "rt_txt_1",
            state: "warm",
            // Simulates server returning 2999s (14400 - 2999 = 11401s >= 4463s) right after a job ran 6 min ago
            idle_remaining_seconds: 2999,
          }],
        };
      },
      async warmStop({ leaseId } = {}) {
        stopCalls.push(leaseId || null);
        return { status: "ok", code: "VMCP_OK", stopped: [{ lease_id: leaseId || "wl-4a9b0235-130", teardown_status: "ok" }] };
      },
    },
  });

  // 1. Job starts & completes at T=0 retaining wl-4a9b0235-130
  manager.recordJobActivity({}, fakeNow - 60_000);
  manager.recordJobWarmReceipt({
    warm_lease_id: "wl-4a9b0235-130",
    warm_retained: true,
    account_id: jeweryId,
    account_label: "jewery-101",
    warm_family: "txt2img-sdxl-colab",
  }, fakeNow);
  assert.equal(manager.getActiveLeasesSummary()[0].account_id, jeweryId);
  assert.equal(manager.getActiveLeasesSummary()[0].account_label, "jewery-101");
  assert.ok(manager.getHealthState().warm_renew.last_vgpu_activity_at);

  // 2. Advance only 6 minutes (360s << 4463s): MUST renew and NEVER auto-stop despite idle_remaining_seconds=2999!
  fakeNow += 6 * 60_000;
  const tick6m = await manager.tick({ forceRenew: true });
  assert.equal(tick6m.action, "renewed");
  assert.equal(tick6m.renewedCount, 1);
  assert.equal(tick6m.stoppedCount, 0);
  assert.deepEqual(stopCalls, []);
  assert.equal(manager.getActiveLeasesSummary().length, 1);
  assert.equal(logs.some((l) => l.includes("vgpu_idle=11401s")), false);

  // 3. Advance another 70 minutes with NO activity (total local idle = 76 min = 4560s >= 4463s): MUST stop now
  fakeNow += 70 * 60_000;
  const tick76m = await manager.tick();
  assert.equal(tick76m.action, "stopped");
  assert.equal(tick76m.stoppedCount, 1);
  assert.deepEqual(stopCalls, ["wl-4a9b0235-130"]);
  assert.equal(manager.getActiveLeasesSummary().length, 0);
});

test("createWarmManager.manualStop: tears down all multi-account active leases + wildcard and evicts VMCP_WARM_NOT_FOUND ghost leases", async () => {
  const fakeNow = taipeiMs(14);
  const stopCalls = [];
  const serverLeases = new Map([
    ["wl-370bc61e-c53", { lease_id: "wl-370bc61e-c53", account_id: "acct_yeats", account_label: "yeatsluo" }],
    ["wl-f65dfeee-983", { lease_id: "wl-f65dfeee-983", account_id: "acct_kinmen", account_label: "kinmencabin" }],
    ["wl-untracked-999", { lease_id: "wl-untracked-999", account_id: "acct_extra", account_label: "braworm" }],
  ]);

  const manager = createWarmManager({
    enabled: true,
    nowMs: () => fakeNow,
    log: () => {},
    provider: {
      async warmStop({ leaseId, stopAfterCurrent } = {}) {
        stopCalls.push({ leaseId: leaseId || null, stopAfterCurrent: stopAfterCurrent ?? null });
        if (leaseId) {
          const hit = serverLeases.get(leaseId);
          if (!hit) {
            return { status: "error", code: "VMCP_WARM_NOT_FOUND", message: "warm lease not found", stopped: [] };
          }
          serverLeases.delete(leaseId);
          return { status: "ok", code: "VMCP_OK", stopped: [{ ...hit, teardown_status: "ok" }] };
        }
        // Simulate server wildcard stop only tearing down 1 lease per wildcard call
        const first = serverLeases.entries().next();
        if (first.done) {
          return { status: "empty", code: "VMCP_OK", stopped: [] };
        }
        const [onlyId, onlyItem] = first.value;
        serverLeases.delete(onlyId);
        return { status: "ok", code: "VMCP_OK", stopped: [{ ...onlyItem, teardown_status: "ok" }] };
      },
    },
  });

  manager.recordJobWarmReceipt({ warm_lease_id: "wl-370bc61e-c53", warm_retained: true, account_id: "acct_yeats", account_label: "yeatsluo" }, fakeNow);
  manager.recordJobWarmReceipt({ warm_lease_id: "wl-f65dfeee-983", warm_retained: true, account_id: "acct_kinmen", account_label: "kinmencabin" }, fakeNow);
  manager.recordJobWarmReceipt({ warm_lease_id: "wl-ghost-404", warm_retained: true, account_id: "acct_ghost", account_label: "fraworm" }, fakeNow);
  assert.equal(manager.getActiveLeasesSummary().length, 3);

  // 1. Explicit stop of ghost lease evicts it from activeLeases on VMCP_WARM_NOT_FOUND
  const ghostStop = await manager.manualStop({ leaseId: "wl-ghost-404" });
  assert.equal(ghostStop.status, "error");
  assert.equal(ghostStop.code, "VMCP_WARM_NOT_FOUND");
  assert.deepEqual(manager.getActiveLeasesSummary().map((l) => l.lease_id), ["wl-370bc61e-c53", "wl-f65dfeee-983"]);

  // 2. Wildcard manualStop({}) stops ALL tracked cross-account leases + any untracked server lease in one call
  stopCalls.length = 0;
  const allStop = await manager.manualStop({});
  assert.equal(allStop.status, "ok");
  assert.equal(allStop.code, "VMCP_OK");
  assert.deepEqual(allStop.stopped.map((s) => s.lease_id), ["wl-370bc61e-c53", "wl-f65dfeee-983", "wl-untracked-999"]);
  assert.deepEqual(stopCalls, [
    { leaseId: "wl-370bc61e-c53", stopAfterCurrent: null },
    { leaseId: "wl-f65dfeee-983", stopAfterCurrent: null },
    { leaseId: null, stopAfterCurrent: null },
  ]);
  assert.equal(manager.getActiveLeasesSummary().length, 0);
  assert.equal(serverLeases.size, 0);

  // 3. Subsequent manualStop({}) returns clean empty
  const emptyStop = await manager.manualStop({});
  assert.equal(emptyStop.status, "empty");
  assert.deepEqual(emptyStop.stopped, []);
});
