import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { RETENTION, selectExpiredLeadIds, purgeVerificationTokens, runRetentionPurge, scheduleRetentionPurge } from "./retention-purge.mjs";
import { renderCodeEmail, mailConfigFromEnv } from "./email-templates.mjs";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-11-01T00:00:00Z");
const ago = (days) => new Date(NOW - days * DAY).toISOString();
const ahead = (days) => new Date(NOW + days * DAY).toISOString();

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE style_test_leads (lead_id TEXT PRIMARY KEY, marketing_consent INTEGER, retention_until TEXT, created_at TEXT);
           CREATE TABLE user_verification_tokens (token_id TEXT PRIMARY KEY, used_at TEXT, expires_at TEXT, created_at TEXT);`);
  return db;
}

test("leads: retention_until passed, or server-side cap exceeded, are selected", () => {
  const db = makeDb();
  const add = db.prepare("INSERT INTO style_test_leads VALUES (?,?,?,?)");
  add.run("expired-by-date", 0, ago(1), ago(10));
  add.run("fresh-result", 0, ahead(80), ago(10));
  add.run("old-result-forged-retention", 0, ahead(999), ago(91));
  add.run("marketing-within-24m", 1, ahead(999), ago(400));
  add.run("marketing-over-24m", 1, ahead(999), ago(731));
  const ids = selectExpiredLeadIds(db, NOW).sort();
  assert.deepEqual(ids, ["expired-by-date", "marketing-over-24m", "old-result-forged-retention"]);
});

test("verification tokens older than 30 days are deleted, used or not", () => {
  const db = makeDb();
  const add = db.prepare("INSERT INTO user_verification_tokens VALUES (?,?,?,?)");
  add.run("old-used", ago(31), ago(31), ago(31));
  add.run("old-unused", null, ago(40), ago(40));
  add.run("recent-used", ago(2), ago(2), ago(2));
  add.run("recent-live", null, ahead(0.01), ago(0.001));
  assert.equal(purgeVerificationTokens(db, NOW), 2);
  const left = db.prepare("SELECT token_id FROM user_verification_tokens ORDER BY token_id").all().map((r) => r.token_id);
  assert.deepEqual(left, ["recent-live", "recent-used"]);
  assert.equal(RETENTION.verificationTokenDays, 30);
});

test("purge pass calls deleteLead per expired lead and logs counts only", () => {
  const db = makeDb();
  db.prepare("INSERT INTO style_test_leads VALUES (?,?,?,?)").run("lead-x", 0, ago(1), ago(5));
  db.prepare("INSERT INTO user_verification_tokens VALUES (?,?,?,?)").run("t1", null, ago(35), ago(35));
  const deleted = [];
  const logs = [];
  const result = runRetentionPurge(db, (id) => { deleted.push(id); db.prepare("DELETE FROM style_test_leads WHERE lead_id=?").run(id); }, { nowMs: NOW, log: (m) => logs.push(m) });
  assert.deepEqual(result, { leadsDeleted: 1, tokensDeleted: 1 });
  assert.deepEqual(deleted, ["lead-x"]);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /leads_deleted=1 verification_tokens_deleted=1/);
  assert.ok(!logs[0].includes("lead-x"));
});

test("scheduler runs immediately and returns an unref'd interval timer", () => {
  const db = makeDb();
  const logs = [];
  const timer = scheduleRetentionPurge(db, () => {}, { intervalMs: 60_000, log: (m) => logs.push(m) });
  try {
    assert.equal(logs.length, 1);
    assert.equal(timer.hasRef(), false);
  } finally { clearInterval(timer); }
});

test("MAIL_PRIVACY_URL renders the privacy link in the mail footer", () => {
  const url = "https://beta.stylematchai.com/privacy.html";
  const mail = renderCodeEmail({ kind: "register", code: "123456" }, mailConfigFromEnv({ MAIL_PRIVACY_URL: url }));
  assert.ok(mail.html.includes(`href="${url}"`));
  assert.ok(mail.html.includes("隱私權政策"));
  assert.ok(mail.text.includes(`隱私權政策：${url}`));
  const none = renderCodeEmail({ kind: "register", code: "123456" }, mailConfigFromEnv({}));
  assert.ok(!none.html.includes("privacy.html"));
});
