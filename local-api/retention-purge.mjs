// Periodic retention purge. Makes the published privacy-policy periods hold
// regardless of server uptime. Pure DB logic, testable with an in-memory db.
export const RETENTION = {
  leadResultOnlyDays: 90,
  leadMarketingDays: 730,
  verificationTokenDays: 30,
  intervalMs: 6 * 60 * 60 * 1000,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

/**
 * Lead ids past retention: either the stored retention_until has passed, or the
 * server-side cap from created_at (90 days results only, 730 days with marketing
 * consent) has passed. The cap stops a client-supplied retention_until from
 * extending storage beyond the policy.
 */
export function selectExpiredLeadIds(db, nowMs = Date.now(), r = RETENTION) {
  const now = iso(nowMs);
  const resultCutoff = iso(nowMs - r.leadResultOnlyDays * DAY_MS);
  const marketingCutoff = iso(nowMs - r.leadMarketingDays * DAY_MS);
  return db.prepare(`SELECT lead_id FROM style_test_leads
    WHERE retention_until <= ?
       OR (marketing_consent = 1 AND created_at <= ?)
       OR (COALESCE(marketing_consent, 0) = 0 AND created_at <= ?)`)
    .all(now, marketingCutoff, resultCutoff)
    .map((row) => row.lead_id);
}

/** Deletes verification tokens created more than 30 days ago (used or expired). */
export function purgeVerificationTokens(db, nowMs = Date.now(), r = RETENTION) {
  return Number(db.prepare("DELETE FROM user_verification_tokens WHERE created_at <= ?")
    .run(iso(nowMs - r.verificationTokenDays * DAY_MS)).changes);
}

/**
 * One purge pass. deleteLead(leadId) performs the full lead deletion (rows and
 * outbox file). Returns counts only; logs counts only.
 */
export function runRetentionPurge(db, deleteLead, { nowMs = Date.now(), log = console.log } = {}) {
  const leadIds = selectExpiredLeadIds(db, nowMs);
  let leadsDeleted = 0;
  for (const leadId of leadIds) {
    try { deleteLead(leadId); leadsDeleted += 1; } catch (error) { log(`[Retention] lead purge failed: ${error.code || "ERROR"}`); }
  }
  const tokensDeleted = purgeVerificationTokens(db, nowMs);
  log(`[Retention] purge done leads_deleted=${leadsDeleted} verification_tokens_deleted=${tokensDeleted}`);
  return { leadsDeleted, tokensDeleted };
}

/** Runs once now, then every intervalMs on an unref'd timer. Returns the timer. */
export function scheduleRetentionPurge(db, deleteLead, { intervalMs = RETENTION.intervalMs, log = console.log } = {}) {
  const run = () => {
    try { runRetentionPurge(db, deleteLead, { log }); } catch (error) { log(`[Retention] purge pass failed: ${error.message}`); }
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return timer;
}
