import { randomInt } from "node:crypto";

// Fixed-window in-memory rate limiter. One process serves the API, so memory is the shared state.
export function createRateLimiter({ clock = () => Date.now() } = {}) {
  const buckets = new Map();
  let lastSweep = clock();

  function sweep(now) {
    if (now - lastSweep < 60_000) return;
    lastSweep = now;
    for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  }

  return {
    // Counts one attempt. Returns { allowed, retryAfterSec }.
    hit(key, limit, windowMs) {
      const now = clock();
      sweep(now);
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      return { allowed: bucket.count <= limit, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
    },
    blocked(key, limit) {
      const bucket = buckets.get(key);
      return Boolean(bucket && bucket.resetAt > clock() && bucket.count >= limit);
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}

export const AUTH_LIMITS = {
  loginPerAccount: { limit: 10, windowMs: 15 * 60_000 },
  loginPerIp: { limit: 50, windowMs: 15 * 60_000 },
  registerPerIp: { limit: 5, windowMs: 60 * 60_000 },
  mailPerEmail: { limit: 3, windowMs: 15 * 60_000 },
  mailPerIp: { limit: 10, windowMs: 60 * 60_000 },
  codeFailuresPerEmail: { limit: 5, windowMs: 15 * 60_000 },
};

export const MIN_PASSWORD_LENGTH = 8;

export function generateVerificationCode() {
  return String(randomInt(100000, 1000000));
}

// nginx sets X-Real-IP; the API listens on loopback only, so the header cannot be supplied directly by clients.
export function clientIp(req) {
  return String(req.headers["x-real-ip"] || req.socket?.remoteAddress || "unknown");
}
