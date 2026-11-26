/**
 * A43 Warm Lease Manager: Dynamic website-traffic-driven warm-VM TTL policy (1h..4h) and warm lease lifecycle.
 *
 * Wired to A41 (`account-token-pool.mjs`) and A42 (`unified-transport.mjs`), plus non-PII SQLite
 * hourly traffic counter (`site_hourly_traffic`) in Asia/Taipei (UTC+8).
 */
import {
  DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
  WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS,
} from "./account-token-pool.mjs";

export const WARM_HARD_MIN_TIMEOUT_SECONDS = 3600; // 1 hour
export const WARM_HARD_MAX_TIMEOUT_SECONDS = 14400; // 4 hours
export const WARM_RENEW_INTERVAL_FLOOR_MS = 60_000;
export const DEFAULT_WARM_RENEW_INTERVAL_MS = 1_500_000; // 25 minutes
export const DEFAULT_WARM_POLICY_CHECK_INTERVAL_MS = 300_000; // 5 minutes
export const WARM_EXPIRY_RENEW_LEAD_MS = 20 * 60_000; // 20 minutes before effective_stop_at
export const WARM_TRAFFIC_CONFIDENCE_SAMPLE_SIZE = 500;
export const WARM_TRAFFIC_WINDOW_DAYS = 14;
export const WARM_TRAFFIC_RETENTION_DAYS = 30;

// Default Taiwan (Asia/Taipei) 24-hour diurnal prior curve (00..23):
// low 0.0 at 02:00-06:00, ramping 08:00-10:00, peak 0.85-1.0 during 10:00-22:00, tapering 23:00-01:00.
export const TAIWAN_DIURNAL_PRIOR_WEIGHTS = Object.freeze([
  0.15, // 00:00
  0.05, // 01:00
  0.0,  // 02:00
  0.0,  // 03:00
  0.0,  // 04:00
  0.0,  // 05:00
  0.0,  // 06:00
  0.15, // 07:00
  0.4,  // 08:00
  0.7,  // 09:00
  0.85, // 10:00
  0.9,  // 11:00
  0.9,  // 12:00
  0.95, // 13:00
  1.0,  // 14:00
  1.0,  // 15:00
  0.95, // 16:00
  0.9,  // 17:00
  0.88, // 18:00
  0.92, // 19:00
  1.0,  // 20:00
  0.98, // 21:00
  0.88, // 22:00
  0.35, // 23:00
]);

const TAIPEI_OFFSET_MS = 8 * 3600_000;
const DISABLED_FLAG_VALUES = new Set(["0", "false", "off", "no", "disabled"]);
const ENABLED_FLAG_VALUES = new Set(["1", "true", "on", "yes", "enabled"]);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Returns `{ bucketDate: "YYYY-MM-DD", hourTaipei: 0..23 }` in fixed UTC+8 (Asia/Taipei). */
export function getTaipeiDateHour(nowMs = Date.now()) {
  const shifted = new Date(Number(nowMs) + TAIPEI_OFFSET_MS);
  return {
    bucketDate: shifted.toISOString().slice(0, 10),
    hourTaipei: shifted.getUTCHours(),
  };
}

/** Resolves and clamps `[minTimeoutSeconds, maxTimeoutSeconds]` strictly within `[3600, 14400]`. */
export function resolveWarmTimeoutBounds(env = process.env, overrides = {}) {
  const rawMin = overrides.minTimeoutSeconds ?? env?.STYLEMATCH_VGPU_WARM_MIN_TIMEOUT_SECONDS;
  const rawMax = overrides.maxTimeoutSeconds ?? env?.STYLEMATCH_VGPU_WARM_MAX_TIMEOUT_SECONDS;
  const parsedMin = rawMin !== undefined && rawMin !== null && String(rawMin).trim() !== ""
    ? Number(rawMin)
    : WARM_HARD_MIN_TIMEOUT_SECONDS;
  const parsedMax = rawMax !== undefined && rawMax !== null && String(rawMax).trim() !== ""
    ? Number(rawMax)
    : WARM_HARD_MAX_TIMEOUT_SECONDS;
  const minTimeoutSeconds = Number.isFinite(parsedMin)
    ? clamp(Math.round(parsedMin), WARM_HARD_MIN_TIMEOUT_SECONDS, WARM_HARD_MAX_TIMEOUT_SECONDS)
    : WARM_HARD_MIN_TIMEOUT_SECONDS;
  const maxTimeoutSeconds = Number.isFinite(parsedMax)
    ? clamp(Math.round(parsedMax), minTimeoutSeconds, WARM_HARD_MAX_TIMEOUT_SECONDS)
    : WARM_HARD_MAX_TIMEOUT_SECONDS;
  return { minTimeoutSeconds, maxTimeoutSeconds };
}

export function resolveWarmRenewConfig(env = process.env, { isVgpuConfigured = false } = {}) {
  const rawEnabled = String(env?.STYLEMATCH_VGPU_WARM_RENEW_ENABLED ?? "").trim().toLowerCase();
  let enabled = Boolean(isVgpuConfigured);
  if (DISABLED_FLAG_VALUES.has(rawEnabled)) {
    enabled = false;
  } else if (ENABLED_FLAG_VALUES.has(rawEnabled)) {
    enabled = Boolean(isVgpuConfigured);
  }
  const rawInterval = Number(env?.STYLEMATCH_VGPU_WARM_RENEW_INTERVAL_MS);
  const intervalMs = Number.isFinite(rawInterval) && rawInterval > 0
    ? Math.max(WARM_RENEW_INTERVAL_FLOOR_MS, Math.round(rawInterval))
    : DEFAULT_WARM_RENEW_INTERVAL_MS;
  const rawCheckInterval = Number(env?.STYLEMATCH_VGPU_WARM_POLICY_CHECK_INTERVAL_MS);
  const policyCheckIntervalMs = Number.isFinite(rawCheckInterval) && rawCheckInterval > 0
    ? Math.max(10_000, Math.round(rawCheckInterval))
    : DEFAULT_WARM_POLICY_CHECK_INTERVAL_MS;
  return { enabled, intervalMs, policyCheckIntervalMs };
}

function normalizeHourlyHitsArray(hourlyHits) {
  const out = new Array(24).fill(0);
  if (Array.isArray(hourlyHits)) {
    for (let h = 0; h < 24; h += 1) {
      const n = Number(hourlyHits[h]);
      out[h] = Number.isFinite(n) && n > 0 ? n : 0;
    }
    return out;
  }
  if (hourlyHits && typeof hourlyHits === "object") {
    for (let h = 0; h < 24; h += 1) {
      const n = Number(hourlyHits[h] ?? hourlyHits[String(h)]);
      out[h] = Number.isFinite(n) && n > 0 ? n : 0;
    }
  }
  return out;
}

/** Pure dynamic warm timeout algorithm (`1h..4h`) blending observed 24h traffic with the Taiwan diurnal prior. */
export function computeDynamicWarmTimeout({
  nowMs = Date.now(),
  hourTaipei = null,
  hourlyHits = null,
  env = process.env,
  minTimeoutSeconds,
  maxTimeoutSeconds,
  priorWeights = TAIWAN_DIURNAL_PRIOR_WEIGHTS,
} = {}) {
  const bounds = resolveWarmTimeoutBounds(env, { minTimeoutSeconds, maxTimeoutSeconds });
  const currentHour = Number.isInteger(hourTaipei) && hourTaipei >= 0 && hourTaipei <= 23
    ? hourTaipei
    : getTaipeiDateHour(nowMs).hourTaipei;

  const hits = normalizeHourlyHitsArray(hourlyHits);
  const observedTotal = hits.reduce((sum, v) => sum + v, 0);
  const maxObserved = Math.max(...hits);
  const alpha = clamp(observedTotal / WARM_TRAFFIC_CONFIDENCE_SAMPLE_SIZE, 0, 1);

  const scores = new Array(24);
  for (let h = 0; h < 24; h += 1) {
    const prior = Number.isFinite(Number(priorWeights?.[h])) ? Number(priorWeights[h]) : 0;
    const observedNorm = maxObserved > 0 ? hits[h] / maxObserved : 0;
    scores[h] = (1 - alpha) * prior + alpha * observedNorm;
  }

  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);
  const span = maxScore - minScore;
  const rawRatio = span <= 1e-9 ? 0.5 : clamp((scores[currentHour] - minScore) / span, 0, 1);

  const rawDynamic = Math.round(bounds.minTimeoutSeconds + rawRatio * (bounds.maxTimeoutSeconds - bounds.minTimeoutSeconds));
  const dynamicTimeoutSeconds = clamp(rawDynamic, WARM_HARD_MIN_TIMEOUT_SECONDS, WARM_HARD_MAX_TIMEOUT_SECONDS);
  const source = observedTotal <= 0
    ? "cold_start_prior"
    : alpha >= 1
      ? "observed_traffic"
      : "blended_prior_and_traffic";

  return {
    min_timeout_seconds: bounds.minTimeoutSeconds,
    max_timeout_seconds: bounds.maxTimeoutSeconds,
    dynamic_timeout_seconds: dynamicTimeoutSeconds,
    dynamic_timeout_hours: Math.round((dynamicTimeoutSeconds / 3600) * 100) / 100,
    current_hour_taipei: currentHour,
    traffic_ratio: Math.round(rawRatio * 1000) / 1000,
    observed_hits_14d: Math.round(observedTotal),
    alpha: Math.round(alpha * 1000) / 1000,
    source,
  };
}

/** Excludes health checks, CORS preflights, admin polling, and job/render status pollers. */
export function shouldCountSiteTraffic(method, pathname) {
  const m = String(method || "").toUpperCase();
  const p = String(pathname || "");
  if (!m || m === "OPTIONS" || m === "HEAD") return false;
  if (p === "/api/v1/ai/health" || p === "/api/v1/health" || p === "/api/health" || p === "/health") return false;
  if (p.startsWith("/api/v1/admin/")) return false;
  if (p === "/api/support/inbound" || p === "/api/v1/payments/stripe/webhook") return false;
  if (m === "GET" && (
    p === "/api/v1/support/messages"
    || /^\/api\/v1\/ai\/image-tasks\/[^/]+$/.test(p)
    || /^\/api\/v1\/stylematch\/videomcp\/renders\/[^/]+$/.test(p)
    || /^\/api\/v1\/stylematch\/style-test-deliveries\/stbg_[^/]+$/.test(p)
  )) {
    return false;
  }
  return true;
}

/** Lightweight non-PII SQLite hourly traffic tracker with buffered batch flushes. */
export function createSiteTrafficTracker({
  db,
  nowMs = () => Date.now(),
  flushIntervalMs = 5_000,
  flushBatchThreshold = 20,
  windowDays = WARM_TRAFFIC_WINDOW_DAYS,
  retentionDays = WARM_TRAFFIC_RETENTION_DAYS,
  env = process.env,
} = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_hourly_traffic (
      bucket_date TEXT NOT NULL,
      hour_taipei INTEGER NOT NULL,
      hits INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (bucket_date, hour_taipei)
    );
  `);

  const upsertStmt = db.prepare(`
    INSERT INTO site_hourly_traffic (bucket_date, hour_taipei, hits, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(bucket_date, hour_taipei) DO UPDATE SET
      hits = site_hourly_traffic.hits + excluded.hits,
      updated_at = excluded.updated_at
  `);
  const queryWindowStmt = db.prepare(`
    SELECT hour_taipei, SUM(hits) AS total_hits
    FROM site_hourly_traffic
    WHERE bucket_date >= ?
    GROUP BY hour_taipei
  `);
  const pruneStmt = db.prepare("DELETE FROM site_hourly_traffic WHERE bucket_date < ?");

  const pending = new Map();
  let pendingTotal = 0;
  let lastPruneDate = "";

  function flush() {
    if (!pending.size) return 0;
    const entries = Array.from(pending.entries());
    pending.clear();
    pendingTotal = 0;
    const at = new Date(nowMs()).toISOString();
    const { bucketDate: todayDate } = getTaipeiDateHour(nowMs());
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const [key, count] of entries) {
        const [bucketDate, hourStr] = key.split("#");
        const hour = Number(hourStr);
        if (count > 0 && bucketDate && Number.isInteger(hour) && hour >= 0 && hour <= 23) {
          upsertStmt.run(bucketDate, hour, count, at);
        }
      }
      if (lastPruneDate !== todayDate) {
        const cutoff = getTaipeiDateHour(nowMs() - retentionDays * 86_400_000).bucketDate;
        pruneStmt.run(cutoff);
        lastPruneDate = todayDate;
      }
      db.exec("COMMIT");
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch { /* ignore rollback error */ }
      throw err;
    }
    return entries.length;
  }

  let flushTimer = null;
  if (flushIntervalMs > 0) {
    flushTimer = setInterval(() => {
      try { flush(); } catch { /* non-fatal background flush */ }
    }, flushIntervalMs);
    flushTimer.unref();
  }

  function recordHit(tsMs = nowMs()) {
    const { bucketDate, hourTaipei } = getTaipeiDateHour(tsMs);
    const key = `${bucketDate}#${hourTaipei}`;
    pending.set(key, (pending.get(key) || 0) + 1);
    pendingTotal += 1;
    if (pendingTotal >= flushBatchThreshold) {
      try { flush(); } catch { /* best effort */ }
    }
  }

  function recordRequest(method, pathname, tsMs = nowMs()) {
    if (!shouldCountSiteTraffic(method, pathname)) return false;
    recordHit(tsMs);
    return true;
  }

  function getHourlyHitsWindow(tsMs = nowMs()) {
    const cutoffDate = getTaipeiDateHour(tsMs - (Math.max(1, windowDays) - 1) * 86_400_000).bucketDate;
    const hits = new Array(24).fill(0);
    for (const row of queryWindowStmt.all(cutoffDate)) {
      const h = Number(row.hour_taipei);
      if (Number.isInteger(h) && h >= 0 && h <= 23) {
        hits[h] += Number(row.total_hits) || 0;
      }
    }
    for (const [key, count] of pending.entries()) {
      const [bucketDate, hourStr] = key.split("#");
      const h = Number(hourStr);
      if (bucketDate >= cutoffDate && Number.isInteger(h) && h >= 0 && h <= 23) {
        hits[h] += count;
      }
    }
    return hits;
  }

  function evaluatePolicy(tsMs = nowMs(), overrides = {}) {
    const hourlyHits = getHourlyHitsWindow(tsMs);
    return computeDynamicWarmTimeout({
      nowMs: tsMs,
      hourlyHits,
      env,
      ...overrides,
    });
  }

  function close() {
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    try { flush(); } catch { /* ignore */ }
  }

  return {
    recordHit,
    recordRequest,
    flush,
    getHourlyHitsWindow,
    evaluatePolicy,
    close,
  };
}

function sanitizeLeaseSummary(lease) {
  if (!lease || typeof lease !== "object") return null;
  const leaseId = typeof lease.lease_id === "string" ? lease.lease_id.trim() : "";
  if (!leaseId) return null;
  return {
    lease_id: leaseId,
    ...(typeof lease.account_id === "string" && lease.account_id ? { account_id: lease.account_id } : {}),
    ...(typeof lease.account_label === "string" && lease.account_label ? { account_label: lease.account_label } : {}),
    ...(typeof lease.warm_family === "string" && lease.warm_family ? { warm_family: lease.warm_family } : {}),
    ...(typeof lease.runtime_id === "string" && lease.runtime_id ? { runtime_id: lease.runtime_id } : {}),
    ...(typeof lease.state === "string" && lease.state ? { state: lease.state } : {}),
    ...(typeof lease.idle_deadline === "string" && lease.idle_deadline ? { idle_deadline: lease.idle_deadline } : {}),
    ...(typeof lease.effective_stop_at === "string" && lease.effective_stop_at ? { effective_stop_at: lease.effective_stop_at } : {}),
    ...(lease.token_expires_at !== undefined && lease.token_expires_at !== null ? { token_expires_at: lease.token_expires_at } : {}),
    ...(Number.isFinite(Number(lease.idle_remaining_seconds)) ? { idle_remaining_seconds: Number(lease.idle_remaining_seconds) } : {}),
  };
}

/**
 * Estimates a warm lease's current idle duration in seconds using vgpumcp's `idle_remaining_seconds`
 * against the 14400s ceiling when available, bounded by the latest observed VGPU job activity.
 */
export function computeLeaseIdleSeconds({
  lease = null,
  nowMs = Date.now(),
  lastAiJobSettledAtMs = null,
  lastVgpuActivityAtMs = null,
  ceilingSeconds = WARM_HARD_MAX_TIMEOUT_SECONDS,
} = {}) {
  const leaseActivityMs = Number(lease?._lastActivityAtMs);
  const globalActivityCandidates = [lastVgpuActivityAtMs, lastAiJobSettledAtMs]
    .map((v) => (v == null ? NaN : Number(v)))
    .filter(Number.isFinite);
  const globalActivityMs = globalActivityCandidates.length ? Math.max(...globalActivityCandidates) : null;
  const effectiveActivityMs = Number.isFinite(leaseActivityMs)
    ? (globalActivityMs != null ? Math.max(leaseActivityMs, globalActivityMs) : leaseActivityMs)
    : globalActivityMs;
  const localIdle = effectiveActivityMs != null ? Math.max(0, (nowMs - effectiveActivityMs) / 1000) : null;
  const rawRem = lease?.idle_remaining_seconds;
  if (rawRem !== undefined && rawRem !== null && Number.isFinite(Number(rawRem))) {
    const baseVgpuIdle = Math.max(0, ceilingSeconds - Number(rawRem));
    const observedAtMs = Number(lease?._observedAtMs);
    const elapsedSinceObserved = Number.isFinite(observedAtMs) ? Math.max(0, (nowMs - observedAtMs) / 1000) : 0;
    const vgpuDerivedIdle = baseVgpuIdle + elapsedSinceObserved;
    return localIdle != null ? Math.min(vgpuDerivedIdle, localIdle) : vgpuDerivedIdle;
  }
  return localIdle ?? 0;
}

function buildTransportWarmProvider({ transport, tokenPool }) {
  if (!transport || !tokenPool) return null;
  return {
    async warmRenew({ leaseId } = {}) {
      const args = {};
      if (typeof leaseId === "string" && leaseId.trim()) args.lease_id = leaseId.trim();
      return transport.callWarmTool("video_warm_renew", args, {
        tokenPool,
        listKey: "renewed",
        fallbackCode: "VGPUMCP_WARM_RENEW_FAILED",
        refreshMarginSeconds: WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS,
      });
    },
    async warmStop({ leaseId, stopAfterCurrent } = {}) {
      const args = {};
      if (typeof leaseId === "string" && leaseId.trim()) args.lease_id = leaseId.trim();
      if (typeof stopAfterCurrent === "boolean") args.stop_after_current = stopAfterCurrent;
      return transport.callWarmTool("video_warm_stop", args, {
        tokenPool,
        listKey: "stopped",
        fallbackCode: "VGPUMCP_WARM_STOP_FAILED",
        refreshMarginSeconds: DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
      });
    },
  };
}

/**
 * Orchestrates periodic dynamic-TTL checks (every 5 min), token renewal (every 25 min or <=20 min
 * before `effective_stop_at`), and automatic `warmStop` once idle duration >= `dynamic_timeout_seconds`.
 */
export function createWarmManager({
  provider = null,
  gateway = null,
  tokenPool = null,
  transport = null,
  trafficTracker = null,
  evaluatePolicy = null,
  enabled = false,
  intervalMs = DEFAULT_WARM_RENEW_INTERVAL_MS,
  policyCheckIntervalMs = DEFAULT_WARM_POLICY_CHECK_INTERVAL_MS,
  nowMs = () => Date.now(),
  log = (line) => console.log(line),
} = {}) {
  const warmProvider = provider || gateway || buildTransportWarmProvider({ transport, tokenPool });
  const safeIntervalMs = Math.max(WARM_RENEW_INTERVAL_FLOOR_MS, Number(intervalMs) || DEFAULT_WARM_RENEW_INTERVAL_MS);
  const safeCheckMs = Math.max(10_000, Number(policyCheckIntervalMs) || DEFAULT_WARM_POLICY_CHECK_INTERVAL_MS);
  const activeLeases = new Map();

  let lastRenewAttemptMs = null;
  let lastAttemptAt = null;
  let lastStatus = "never";
  let lastCode = null;
  let lastRenewedCount = 0;
  let lastStoppedCount = 0;
  let lastAiJobSettledAtMs = null;
  let lastVgpuActivityAtMs = null;
  let inFlightTick = null;
  let timer = null;

  function getCurrentPolicy(tsMs = nowMs()) {
    if (typeof evaluatePolicy === "function") return evaluatePolicy(tsMs);
    if (trafficTracker) return trafficTracker.evaluatePolicy(tsMs);
    return computeDynamicWarmTimeout({ nowMs: tsMs });
  }

  function upsertLeases(list, observedAtMs, previousMap = activeLeases) {
    for (const item of list || []) {
      const clean = sanitizeLeaseSummary(item);
      if (!clean) continue;
      const prev = previousMap.get(clean.lease_id);
      const explicitActivityMs = Number(item?._lastActivityAtMs);
      const prevActivityMs = Number(prev?._lastActivityAtMs);
      const preservedActivityMs = Number.isFinite(explicitActivityMs)
        ? explicitActivityMs
        : (Number.isFinite(prevActivityMs) ? prevActivityMs : null);
      activeLeases.set(clean.lease_id, {
        ...(clean.account_id ? {} : (prev?.account_id ? { account_id: prev.account_id } : {})),
        ...(clean.account_label ? {} : (prev?.account_label ? { account_label: prev.account_label } : {})),
        ...clean,
        _observedAtMs: observedAtMs,
        ...(preservedActivityMs != null ? { _lastActivityAtMs: preservedActivityMs } : {}),
      });
    }
  }

  function recordJobActivity(meta = {}, activityAtMs = nowMs()) {
    const ts = Number(activityAtMs);
    if (Number.isFinite(ts)) {
      lastVgpuActivityAtMs = ts;
      lastAiJobSettledAtMs = ts;
    }
    const leaseId = typeof meta?.lease_id === "string"
      ? meta.lease_id.trim()
      : (typeof meta?.warm_lease_id === "string" ? meta.warm_lease_id.trim() : "");
    if (leaseId && activeLeases.has(leaseId)) {
      const existing = activeLeases.get(leaseId);
      activeLeases.set(leaseId, {
        ...existing,
        ...(typeof meta?.account_id === "string" && meta.account_id.trim() ? { account_id: meta.account_id.trim().toLowerCase() } : {}),
        ...(typeof meta?.account_label === "string" && meta.account_label.trim() ? { account_label: meta.account_label.trim() } : {}),
        ...(Number.isFinite(ts) ? { _lastActivityAtMs: ts } : {}),
      });
    } else if (!leaseId && Number.isFinite(ts) && activeLeases.size === 1) {
      const [onlyId, onlyLease] = activeLeases.entries().next().value;
      activeLeases.set(onlyId, { ...onlyLease, _lastActivityAtMs: ts });
    }
  }

  function recordJobWarmReceipt(receipt = {}, settledAtMs = nowMs()) {
    const ts = Number(settledAtMs);
    lastAiJobSettledAtMs = ts;
    lastVgpuActivityAtMs = ts;
    const leaseId = typeof receipt?.warm_lease_id === "string" ? receipt.warm_lease_id.trim() : "";
    if (!leaseId) {
      recordJobActivity({}, ts);
      return;
    }
    if (receipt.warm_retained === false) {
      activeLeases.delete(leaseId);
      return;
    }
    if (receipt.warm_retained === true || receipt.warm_reused === true) {
      const existing = activeLeases.get(leaseId) || {};
      const accountId = typeof receipt.account_id === "string" && receipt.account_id.trim()
        ? receipt.account_id.trim().toLowerCase()
        : (typeof receipt.charged_account_id === "string" && receipt.charged_account_id.trim()
          ? receipt.charged_account_id.trim().toLowerCase()
          : existing.account_id);
      const accountLabel = typeof receipt.account_label === "string" && receipt.account_label.trim()
        ? receipt.account_label.trim()
        : (typeof receipt.account === "string" && receipt.account.trim()
          ? receipt.account.trim()
          : existing.account_label);
      upsertLeases([{
        ...existing,
        lease_id: leaseId,
        ...(accountId ? { account_id: accountId } : {}),
        ...(accountLabel ? { account_label: accountLabel } : {}),
        warm_family: receipt.warm_family ?? existing.warm_family,
        runtime_id: receipt.runtime_id ?? existing.runtime_id,
        idle_deadline: receipt.warm_idle_deadline ?? existing.idle_deadline,
        effective_stop_at: receipt.warm_effective_stop_at ?? existing.effective_stop_at,
        idle_remaining_seconds: WARM_HARD_MAX_TIMEOUT_SECONDS,
        state: "warm",
        _lastActivityAtMs: ts,
      }], ts);
    }
  }

  function recordJobSettled(settledAtMs = nowMs()) {
    recordJobActivity({}, settledAtMs);
  }

  async function stopLease(leaseId, stopAfterCurrent) {
    if (!warmProvider || typeof warmProvider.warmStop !== "function") {
      return { status: "unsupported", code: "VGPUMCP_WARM_UNSUPPORTED", stopped: [] };
    }
    const res = await warmProvider.warmStop({ leaseId, stopAfterCurrent });
    const stoppedList = Array.isArray(res?.stopped) ? res.stopped : [];
    for (const item of stoppedList) {
      if (item?.lease_id && item.teardown_status !== "stop_after_current_scheduled") {
        activeLeases.delete(item.lease_id);
      }
    }
    if (
      leaseId
      && (
        res?.status === "empty"
        || res?.code === "VMCP_WARM_NOT_FOUND"
        || stoppedList.some((s) => s?.lease_id === leaseId && s.teardown_status !== "stop_after_current_scheduled")
      )
    ) {
      activeLeases.delete(leaseId);
    }
    return res;
  }

  async function tick({ forceRenew = false } = {}) {
    if (!enabled && !forceRenew) {
      return { skipped: true, reason: "disabled" };
    }
    if (inFlightTick) return inFlightTick;
    inFlightTick = (async () => {
      const ts = nowMs();
      const policy = getCurrentPolicy(ts);
      const known = Array.from(activeLeases.values());
      const toStop = [];
      const toKeep = [];

      for (const lease of known) {
        const idleSec = computeLeaseIdleSeconds({ lease, nowMs: ts, lastAiJobSettledAtMs, lastVgpuActivityAtMs });
        if (idleSec >= policy.dynamic_timeout_seconds) {
          toStop.push({ lease, idleSec });
        } else {
          toKeep.push(lease);
        }
      }

      let stoppedCount = 0;
      for (const { lease, idleSec } of toStop) {
        const stopRes = await stopLease(lease.lease_id);
        if (stopRes?.status === "ok" || stopRes?.status === "empty") {
          stoppedCount += Array.isArray(stopRes.stopped) && stopRes.stopped.length ? stopRes.stopped.length : 1;
          log(`[vgpumcp:warm] stopped idle lease ${lease.lease_id} (idle=${Math.round(idleSec)}s >= dynamic_ttl=${policy.dynamic_timeout_seconds}s)`);
        }
      }

      const renewDue = forceRenew
        || lastRenewAttemptMs == null
        || (ts - lastRenewAttemptMs) >= safeIntervalMs
        || toKeep.some((lease) => {
          const expMs = Date.parse(lease.effective_stop_at || "");
          return Number.isFinite(expMs) && (expMs - ts) <= WARM_EXPIRY_RENEW_LEAD_MS;
        });

      if (!renewDue) {
        if (stoppedCount > 0) {
          lastAttemptAt = new Date(ts).toISOString();
          lastStatus = "stopped_by_policy";
          lastCode = "VMCP_WARM_DYNAMIC_TTL_STOP";
          lastStoppedCount = stoppedCount;
        }
        return { action: stoppedCount > 0 ? "stopped" : "noop", policy, stoppedCount, renewedCount: 0 };
      }

      if (!forceRenew && toStop.length > 0 && toKeep.length === 0) {
        lastRenewAttemptMs = ts;
        lastAttemptAt = new Date(ts).toISOString();
        lastStatus = "stopped_by_policy";
        lastCode = "VMCP_WARM_DYNAMIC_TTL_STOP";
        lastRenewedCount = 0;
        lastStoppedCount = stoppedCount;
        return { action: "stopped", policy, stoppedCount, renewedCount: 0 };
      }

      if (!warmProvider || typeof warmProvider.warmRenew !== "function") {
        return { action: "unsupported", policy, stoppedCount, renewedCount: 0 };
      }

      lastRenewAttemptMs = ts;
      lastAttemptAt = new Date(ts).toISOString();

      let renewResults = [];
      let overallStatus = "empty";
      let overallCode = null;
      if (toStop.length > 0 && toKeep.length > 0) {
        for (const lease of toKeep) {
          const r = await warmProvider.warmRenew({ leaseId: lease.lease_id });
          overallStatus = r?.status || overallStatus;
          overallCode = r?.code || overallCode;
          if (r?.code === "VMCP_WARM_NOT_FOUND") {
            activeLeases.delete(lease.lease_id);
          }
          if (Array.isArray(r?.renewed)) renewResults.push(...r.renewed);
        }
      } else {
        const r = await warmProvider.warmRenew({});
        overallStatus = r?.status || "error";
        overallCode = r?.code || null;
        if (Array.isArray(r?.renewed)) renewResults = r.renewed;
        if (overallStatus === "empty") activeLeases.clear();
      }

      if (overallStatus === "ok") {
        const previousLeases = new Map(activeLeases);
        if (toStop.length === 0) {
          activeLeases.clear();
        }
        upsertLeases(renewResults, ts, previousLeases);
        const retainedRenewed = [];
        for (const lease of renewResults) {
          const trackedLease = activeLeases.get(lease.lease_id) || lease;
          if (trackedLease?.idle_remaining_seconds != null && Number.isFinite(Number(trackedLease.idle_remaining_seconds))) {
            const vgpuIdle = computeLeaseIdleSeconds({
              lease: trackedLease,
              nowMs: ts,
              lastAiJobSettledAtMs,
              lastVgpuActivityAtMs,
            });
            if (vgpuIdle >= policy.dynamic_timeout_seconds) {
              const stopRes = await stopLease(lease.lease_id);
              if (stopRes?.status === "ok" || stopRes?.status === "empty") {
                stoppedCount += Array.isArray(stopRes.stopped) && stopRes.stopped.length ? stopRes.stopped.length : 1;
                log(`[vgpumcp:warm] stopped idle lease ${lease.lease_id} post-check (vgpu_idle=${Math.round(vgpuIdle)}s >= dynamic_ttl=${policy.dynamic_timeout_seconds}s)`);
              }
              continue;
            }
          }
          retainedRenewed.push(lease);
        }
        lastRenewedCount = retainedRenewed.length;
      } else {
        lastRenewedCount = 0;
      }

      lastStatus = overallStatus;
      lastCode = overallCode;
      lastStoppedCount = stoppedCount;
      return { action: "renewed", status: overallStatus, code: overallCode, policy, renewedCount: lastRenewedCount, stoppedCount };
    })().finally(() => {
      inFlightTick = null;
    });
    return inFlightTick;
  }

  async function manualRenew({ leaseId } = {}) {
    if (!warmProvider || typeof warmProvider.warmRenew !== "function") {
      return { status: "unsupported", code: "VGPUMCP_WARM_UNSUPPORTED", renewed: [] };
    }
    const ts = nowMs();
    const res = await warmProvider.warmRenew({ leaseId });
    lastRenewAttemptMs = ts;
    lastAttemptAt = new Date(ts).toISOString();
    lastStatus = res?.status || "error";
    lastCode = res?.code || null;
    const list = Array.isArray(res?.renewed) ? res.renewed : [];
    lastRenewedCount = list.length;
    if (res?.status === "ok") {
      const previousLeases = new Map(activeLeases);
      if (!leaseId) activeLeases.clear();
      upsertLeases(list, ts, previousLeases);
    } else if (res?.status === "empty" && !leaseId) {
      activeLeases.clear();
    } else if (leaseId && (res?.status === "empty" || res?.code === "VMCP_WARM_NOT_FOUND")) {
      activeLeases.delete(leaseId);
    }
    return {
      status: res?.status || "error",
      code: res?.code || null,
      ...(res?.message ? { message: res.message } : {}),
      renewed: list.map(sanitizeLeaseSummary).filter(Boolean),
    };
  }

  function formatStoppedItems(list) {
    return Array.isArray(list)
      ? list.map((s) => ({
        ...sanitizeLeaseSummary(s),
        ...(s?.teardown_status ? { teardown_status: s.teardown_status } : {}),
      })).filter(Boolean)
      : [];
  }

  async function manualStop({ leaseId, stopAfterCurrent } = {}) {
    const cleanLeaseId = typeof leaseId === "string" && leaseId.trim() ? leaseId.trim() : undefined;
    if (cleanLeaseId) {
      const res = await stopLease(cleanLeaseId, stopAfterCurrent);
      const stoppedList = formatStoppedItems(res?.stopped);
      lastStoppedCount = stoppedList.length;
      return {
        status: res?.status || "error",
        code: res?.code || null,
        ...(res?.message ? { message: res.message } : {}),
        stopped: stoppedList,
      };
    }

    if (!warmProvider || typeof warmProvider.warmStop !== "function") {
      return { status: "unsupported", code: "VGPUMCP_WARM_UNSUPPORTED", stopped: [] };
    }

    const trackedIds = Array.from(activeLeases.keys());
    const stoppedById = new Map();
    const unkeyedStopped = [];
    let firstFatalError = null;
    let sawNotFound = false;

    const collectStopped = (res) => {
      for (const item of formatStoppedItems(res?.stopped)) {
        if (item.lease_id) {
          stoppedById.set(item.lease_id, item);
        } else {
          unkeyedStopped.push(item);
        }
      }
    };

    for (const id of trackedIds) {
      if (!activeLeases.has(id)) continue;
      const res = await stopLease(id, stopAfterCurrent);
      if (res?.status === "unsupported") {
        return { status: "unsupported", code: res?.code || "VGPUMCP_WARM_UNSUPPORTED", ...(res?.message ? { message: res.message } : {}), stopped: [] };
      }
      collectStopped(res);
      if (res?.code === "VMCP_WARM_NOT_FOUND") {
        sawNotFound = true;
      } else if (res?.status === "error" && !firstFatalError) {
        firstFatalError = res;
      }
    }

    // Also invoke wildcard stop to tear down any untracked/cross-account leases on vgpumcp
    const wildRes = await stopLease(undefined, stopAfterCurrent);
    if (wildRes?.status === "unsupported" && trackedIds.length === 0) {
      return { status: "unsupported", code: wildRes?.code || "VGPUMCP_WARM_UNSUPPORTED", ...(wildRes?.message ? { message: wildRes.message } : {}), stopped: [] };
    }
    collectStopped(wildRes);
    if (wildRes?.status === "empty") {
      activeLeases.clear();
    } else if (wildRes?.code === "VMCP_WARM_NOT_FOUND") {
      sawNotFound = true;
    } else if (wildRes?.status === "error" && !firstFatalError) {
      firstFatalError = wildRes;
    }

    const stopped = [...stoppedById.values(), ...unkeyedStopped];
    lastStoppedCount = stopped.length;
    if (stopped.length > 0) {
      return {
        status: "ok",
        code: "VMCP_OK",
        stopped,
      };
    }
    if (firstFatalError) {
      return {
        status: "error",
        code: firstFatalError.code || null,
        ...(firstFatalError.message ? { message: firstFatalError.message } : {}),
        stopped: [],
      };
    }
    if (sawNotFound) {
      activeLeases.clear();
    }
    return {
      status: "empty",
      code: wildRes?.code && wildRes.code !== "VMCP_WARM_NOT_FOUND" ? wildRes.code : "VMCP_OK",
      stopped: [],
    };
  }

  function start() {
    if (!enabled || timer) return false;
    timer = setInterval(() => {
      tick().catch(() => {});
    }, safeCheckMs);
    timer.unref();
    return true;
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function getActiveLeasesSummary() {
    return Array.from(activeLeases.values()).map(sanitizeLeaseSummary).filter(Boolean);
  }

  function getHealthState() {
    return {
      warm_renew: {
        enabled: Boolean(enabled),
        interval_ms: safeIntervalMs,
        policy_check_interval_ms: safeCheckMs,
        last_attempt_at: lastAttemptAt,
        last_status: lastStatus,
        last_code: lastCode,
        last_renewed_count: lastRenewedCount,
        last_stopped_count: lastStoppedCount,
        last_ai_job_settled_at: lastAiJobSettledAtMs != null ? new Date(lastAiJobSettledAtMs).toISOString() : null,
        last_vgpu_activity_at: lastVgpuActivityAtMs != null ? new Date(lastVgpuActivityAtMs).toISOString() : null,
        active_leases: getActiveLeasesSummary(),
      },
      warm_policy: getCurrentPolicy(),
    };
  }

  return {
    get enabled() { return Boolean(enabled); },
    get intervalMs() { return safeIntervalMs; },
    get policyCheckIntervalMs() { return safeCheckMs; },
    recordJobActivity,
    recordJobWarmReceipt,
    recordJobSettled,
    tick,
    manualRenew,
    manualStop,
    start,
    stop,
    getCurrentPolicy,
    getActiveLeasesSummary,
    getHealthState,
  };
}
