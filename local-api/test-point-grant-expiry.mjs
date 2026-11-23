import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPointsLedger } from "./points-ledger.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-grant-expiry-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

const EXPIRES = "2026-12-31T23:59:59+08:00";
const AFTER = "2027-01-01T00:00:00.000Z";
const BEFORE = "2026-12-31T15:59:58.000Z";

function makeDb(name) {
  const db = new DatabaseSync(join(scratchRoot, `${name}.db`));
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE,
      email_verified INTEGER NOT NULL DEFAULT 1, name TEXT, avatar_url TEXT, tier TEXT NOT NULL DEFAULT 'free',
      role TEXT NOT NULL DEFAULT 'user', token_version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE user_subscriptions (
      user_id TEXT PRIMARY KEY, plan_id TEXT NOT NULL DEFAULT 'free', point_balance INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active', auto_renew INTEGER NOT NULL DEFAULT 0, billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      updated_at TEXT NOT NULL
    );
  `);
  const ledger = createPointsLedger(db, {
    env: { STYLEMATCH_SIGNUP_BONUS_POINTS: "0", STYLEMATCH_ADMIN_EMAILS: "", STYLEMATCH_POINTS_COST_PROPOSAL_DRAFT: "100" },
  });
  return { db, ledger };
}

function addUser(db, userId, tier = "free", { isAdmin = 0, role = "user", planId = "free" } = {}) {
  const ts = "2026-11-23T00:00:00.000Z";
  db.prepare("INSERT INTO users (user_id, email, name, tier, role, is_admin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(userId, `${userId}@example.com`, userId, tier, role, isAdmin, ts, ts);
  db.prepare("INSERT INTO user_subscriptions (user_id, plan_id, updated_at) VALUES (?,?,?)").run(userId, planId, ts);
}

const balanceOf = (db, userId) => ({
  wallet: Number(db.prepare("SELECT balance FROM user_point_wallets WHERE user_id = ?").get(userId).balance),
  sub: Number(db.prepare("SELECT point_balance FROM user_subscriptions WHERE user_id = ?").get(userId).point_balance),
});
const spend = (ledger, userId, times) => {
  for (let i = 0; i < times; i += 1) ledger.spendDirect({ userId, featureKey: "proposal_draft", referenceId: `ref_${userId}_${i}` });
};
const grant = (ledger, userId, amount = 1000) =>
  ledger.topupOrAdjust({ targetUserId: userId, amount, note: "管理員指示：測試會員贈送 1000 點", operatorUserId: "admin" }).transaction.tx_id;

test("grant expiry: preview, clawback math, tier rules, idempotent sweep, cancel, 409", () => {
  const { db, ledger } = makeDb("unit");

  // 1. No spend: clawback = 1000, existing earlier balance (200, granted before) is kept.
  addUser(db, "u_nospend");
  grant(ledger, "u_nospend", 200);
  const txNoSpend = grant(ledger, "u_nospend");
  const reg = ledger.registerGrantExpiry({ sourceTxId: txNoSpend, expiresAt: EXPIRES, note: "test period", createdBy: "admin" });
  assert.equal(reg.expiry.status, "scheduled");
  assert.equal(reg.preview.clawback_points, 1000);
  assert.equal(reg.preview.balance_after, 200);
  assert.deepEqual(ledger.getUserPointsSummary("u_nospend").expiring_points, [{ points: 1000, expires_at: "2026-12-31T15:59:59.000Z" }]);

  // 409 duplicate; non-topup source rejected.
  assert.throws(() => ledger.registerGrantExpiry({ sourceTxId: txNoSpend, expiresAt: EXPIRES }), (e) => e.status === 409 && e.code === "GRANT_EXPIRY_ALREADY_REGISTERED");
  assert.throws(() => ledger.registerGrantExpiry({ sourceTxId: "ptx_missing", expiresAt: EXPIRES }), (e) => e.status === 404);

  // 2. Spend 300 after the grant: clawback 700.
  addUser(db, "u_spent");
  const txSpent = grant(ledger, "u_spent");
  spend(ledger, "u_spent", 3);
  ledger.registerGrantExpiry({ sourceTxId: txSpent, expiresAt: EXPIRES });

  // 3. Balance below remainder: 1000 granted, 100 spent, admin deducts 850 -> balance 50 < remainder 900 -> clawback 50, balance 0.
  addUser(db, "u_low");
  const txLow = grant(ledger, "u_low");
  spend(ledger, "u_low", 1);
  ledger.topupOrAdjust({ targetUserId: "u_low", amount: -850, note: "manual" });
  ledger.registerGrantExpiry({ sourceTxId: txLow, expiresAt: EXPIRES });

  // 4. Pro member granted tier: reverted to free/free.
  addUser(db, "u_pro", "pro", { planId: "pro" });
  const txPro = grant(ledger, "u_pro");
  ledger.registerGrantExpiry({ sourceTxId: txPro, expiresAt: EXPIRES, revertTierTo: "free", revertPlanIdTo: "free" });

  // 5. Tier changed meanwhile (pro -> business): tier NOT reverted, points still clawed back.
  addUser(db, "u_changed", "pro", { planId: "pro" });
  const txChanged = grant(ledger, "u_changed");
  ledger.registerGrantExpiry({ sourceTxId: txChanged, expiresAt: EXPIRES, revertTierTo: "free", revertPlanIdTo: "free" });
  db.prepare("UPDATE users SET tier = 'business' WHERE user_id = 'u_changed'").run();
  db.prepare("UPDATE user_subscriptions SET plan_id = 'business' WHERE user_id = 'u_changed'").run();

  // 6. Headquarter admin: protected tier cannot be registered for revert; points-only expiry works, tier/is_admin/role untouched.
  addUser(db, "u_hq", "headquarter", { isAdmin: 1, role: "admin", planId: "business" });
  const txHq = grant(ledger, "u_hq");
  assert.throws(() => ledger.registerGrantExpiry({ sourceTxId: txHq, expiresAt: EXPIRES, revertTierTo: "free" }), (e) => e.code === "PROTECTED_TIER_NOT_REVERTIBLE");
  assert.throws(() => ledger.registerGrantExpiry({ sourceTxId: txHq, expiresAt: EXPIRES, revertTierTo: "headquarter" }), (e) => e.code === "INVALID_REVERT_TIER");
  ledger.registerGrantExpiry({ sourceTxId: txHq, expiresAt: EXPIRES });

  // 7. Cancel.
  addUser(db, "u_cancel");
  const txCancel = grant(ledger, "u_cancel");
  const cancelReg = ledger.registerGrantExpiry({ sourceTxId: txCancel, expiresAt: EXPIRES });
  assert.equal(ledger.cancelGrantExpiry({ id: cancelReg.expiry.id, operatorUserId: "admin" }).expiry.status, "cancelled");
  assert.throws(() => ledger.cancelGrantExpiry({ id: cancelReg.expiry.id }), (e) => e.status === 409);

  // Before expiry: nothing processed.
  assert.equal(ledger.processDueGrantExpiries({ at: BEFORE }).processed.length, 0);

  const lines = [];
  const first = ledger.processDueGrantExpiries({ at: AFTER, log: (line) => lines.push(line) });
  assert.equal(first.processed.length, 6);
  assert.equal(lines.length, 6);

  assert.deepEqual(balanceOf(db, "u_nospend"), { wallet: 200, sub: 200 });
  assert.deepEqual(balanceOf(db, "u_spent"), { wallet: 0, sub: 0 });
  const spentRow = db.prepare("SELECT * FROM point_grant_expiries WHERE source_tx_id = ?").get(txSpent);
  assert.equal(spentRow.clawback_points, 700);
  const clawTx = db.prepare("SELECT * FROM user_point_transactions WHERE tx_id = ?").get(spentRow.clawback_tx_id);
  assert.equal(clawTx.tx_type, "grant_expiry");
  assert.equal(clawTx.delta, -700);
  assert.equal(clawTx.balance_after, 0);
  assert.equal(clawTx.reference_id, txSpent);
  assert.equal(clawTx.note, "測試期贈點到期（2026-12-31）");

  assert.deepEqual(balanceOf(db, "u_low"), { wallet: 0, sub: 0 });
  assert.equal(db.prepare("SELECT clawback_points FROM point_grant_expiries WHERE source_tx_id = ?").get(txLow).clawback_points, 50);

  const pro = db.prepare("SELECT tier, role, is_admin FROM users WHERE user_id = 'u_pro'").get();
  assert.equal(pro.tier, "free");
  assert.equal(db.prepare("SELECT plan_id FROM user_subscriptions WHERE user_id = 'u_pro'").get().plan_id, "free");
  assert.equal(db.prepare("SELECT reverted_tier FROM point_grant_expiries WHERE source_tx_id = ?").get(txPro).reverted_tier, 1);

  assert.equal(db.prepare("SELECT tier FROM users WHERE user_id = 'u_changed'").get().tier, "business");
  assert.equal(db.prepare("SELECT plan_id FROM user_subscriptions WHERE user_id = 'u_changed'").get().plan_id, "business");
  const changedRow = db.prepare("SELECT * FROM point_grant_expiries WHERE source_tx_id = ?").get(txChanged);
  assert.equal(changedRow.reverted_tier, 0);
  assert.match(changedRow.outcome_note, /tier_action=skip_tier_changed/);
  assert.deepEqual(balanceOf(db, "u_changed"), { wallet: 0, sub: 0 });

  const hq = db.prepare("SELECT tier, role, is_admin FROM users WHERE user_id = 'u_hq'").get();
  assert.deepEqual({ ...hq }, { tier: "headquarter", role: "admin", is_admin: 1 });
  assert.deepEqual(balanceOf(db, "u_hq"), { wallet: 0, sub: 0 });

  assert.deepEqual(balanceOf(db, "u_cancel"), { wallet: 1000, sub: 1000 });
  assert.deepEqual(ledger.getUserPointsSummary("u_nospend").expiring_points, []);

  // Idempotent second sweep: no new rows, no balance change.
  const txCount = db.prepare("SELECT COUNT(*) c FROM user_point_transactions WHERE tx_type = 'grant_expiry'").get().c;
  assert.equal(ledger.processDueGrantExpiries({ at: AFTER }).processed.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM user_point_transactions WHERE tx_type = 'grant_expiry'").get().c, txCount);
  assert.deepEqual(balanceOf(db, "u_nospend"), { wallet: 200, sub: 200 });
  db.close();
});

test("grant expiry admin API: 403 non-admin, 201 register with preview, 409 duplicate, list, cancel, member expiring_points", async () => {
  const port = 14000 + Math.floor(Math.random() * 900);
  const origin = `http://127.0.0.1:${port}`;
  const dataDir = join(scratchRoot, "api");
  mkdirSync(dataDir, { recursive: true });
  const stamp = Date.now();
  const adminEmail = `grant_admin_${stamp}@example.com`;
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: { ...process.env, AI_IMAGE_PROVIDER: "comfyui", COMFYUI_URL: "http://127.0.0.1:9", GOOGLE_GENAI_API_KEY: "", GEMINI_API_KEY: "", ISAFE_API_PORT: String(port), ISAFE_DB_PATH: join(dataDir, "api.db"), ISAFE_DATA_DIR: dataDir, ISAFE_LOCAL_TOKEN: "grant-expiry-local-token", AUTH_SECRET: "grant-expiry-secret", STYLEMATCH_ALLOW_TEST_GOOGLE: "true", STYLEMATCH_ADMIN_EMAILS: adminEmail, STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0", SMTP_HOST: "", STRIPE_SECRET_KEY: "" },
    stdio: "ignore",
  });
  const call = async (path, { token, method = "POST", body } = {}) => {
    const res = await fetch(`${origin}${path}`, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const register = async (email) => {
    const reg = await call("/api/v1/auth/register", { body: { email, password: "GrantExpiry123!", name: "g" } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const ok = await call("/api/v1/auth/verify-email", { token: reg.data.token, body: { code: reg.data.dev_code, email } });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    return { token: ok.data.token || reg.data.token, userId: reg.data.user.user_id };
  };
  try {
    for (let i = 0; i < 80; i += 1) {
      try { if ((await fetch(`${origin}/api/v1/health`)).ok) break; } catch { /* boot */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    const admin = await register(adminEmail);
    const member = await register(`grant_member_${stamp}@example.com`);
    const topup = await call(`/api/v1/admin/members/${member.userId}/points/topup`, { token: admin.token, body: { amount: 1000, note: "管理員指示：測試會員贈送 1000 點" } });
    assert.equal(topup.status, 200, JSON.stringify(topup.data));
    const sourceTxId = topup.data.transaction.tx_id;

    const denied = await call("/api/v1/admin/point-grants/expiries", { token: member.token, body: { source_tx_id: sourceTxId, expires_at: EXPIRES } });
    assert.equal(denied.status, 403);
    assert.equal((await call("/api/v1/admin/point-grants/expiries", { token: member.token, method: "GET" })).status, 403);

    const created = await call("/api/v1/admin/point-grants/expiries", { token: admin.token, body: { source_tx_id: sourceTxId, expires_at: EXPIRES, note: "EOY test period" } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.preview.clawback_points, 1000);
    const dup = await call("/api/v1/admin/point-grants/expiries", { token: admin.token, body: { source_tx_id: sourceTxId, expires_at: EXPIRES } });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, "GRANT_EXPIRY_ALREADY_REGISTERED");

    const points = await call("/api/v1/user/points", { token: member.token, method: "GET" });
    assert.deepEqual(points.data.expiring_points, [{ points: 1000, expires_at: "2026-12-31T15:59:59.000Z" }]);

    const list = await call("/api/v1/admin/point-grants/expiries", { token: admin.token, method: "GET" });
    assert.equal(list.status, 200);
    assert.equal(list.data.expiries[0].source_tx_id, sourceTxId);
    assert.equal(list.data.expiries[0].preview.clawback_points, 1000);

    const cancelled = await call(`/api/v1/admin/point-grants/expiries/${created.data.expiry.id}/cancel`, { token: admin.token });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
    assert.equal(cancelled.data.expiry.status, "cancelled");
    const after = await call("/api/v1/user/points", { token: member.token, method: "GET" });
    assert.deepEqual(after.data.expiring_points, []);
    assert.equal(after.data.wallet.balance, 1000);
  } finally {
    const exited = once(child, "exit");
    child.kill();
    await exited;
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});
