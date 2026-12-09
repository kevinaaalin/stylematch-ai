import { randomUUID } from 'node:crypto';
import { createBusinessSubscriptionSnapshot } from '../src/lib/businessSubscriptionPolicy.js';

export function installmentDate(start, offset) {
  const date = new Date(start);
  if (!Number.isFinite(date.getTime()) || !Number.isInteger(offset) || offset < 0) throw new Error('Invalid installment');
  // Calendar anniversaries in Taiwan; clamp Jan 31 to the last day of February.
  const local = new Date(date.getTime() + 8 * 3600000);
  const day = local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth() + offset);
  const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  local.setUTCDate(Math.min(day, last));
  return new Date(local.getTime() - 8 * 3600000).toISOString();
}

export function createSubscriptionWallet(db, { clock = () => new Date(), allowLocalTest = false } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sm_wallets (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, owner TEXT NOT NULL, balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0), UNIQUE(tenant,owner));
    CREATE TABLE IF NOT EXISTS sm_wallet_members (wallet TEXT NOT NULL, user TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY(wallet,user));
    CREATE TABLE IF NOT EXISTS sm_subscriptions (id TEXT PRIMARY KEY, wallet TEXT NOT NULL, payment_ref TEXT NOT NULL UNIQUE, snapshot TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, mode TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sm_wallet_ledger (id TEXT PRIMARY KEY, wallet TEXT NOT NULL, entry_key TEXT NOT NULL UNIQUE, points INTEGER NOT NULL, actor TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
  `);
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function authorize(walletId, ctx, ownerOnly = false) {
    const wallet = db.prepare('SELECT * FROM sm_wallets WHERE id=? AND tenant=?').get(walletId, ctx.tenant_id);
    const member = db.prepare('SELECT * FROM sm_wallet_members WHERE wallet=? AND user=?').get(walletId, ctx.user_id);
    if (!wallet || !member || (ownerOnly && wallet.owner !== ctx.user_id)) throw new Error('Wallet access denied');
    return wallet;
  }
  function grantDue(walletId) {
    const at = clock().toISOString();
    for (const sub of db.prepare('SELECT * FROM sm_subscriptions WHERE wallet=?').all(walletId)) {
      const { terms } = JSON.parse(sub.snapshot);
      for (let i = 0; i < terms.grantInstallments; i++) {
        if (installmentDate(sub.starts_at, i) > at) continue;
        const inserted = db.prepare('INSERT OR IGNORE INTO sm_wallet_ledger VALUES (?,?,?,?,?,?,?)').run(randomUUID(), walletId, `grant:${sub.id}:${i}`, terms.pointsPerInstallment, 'system', `subscription:${sub.id}:installment:${i + 1}`, at);
        if (inserted.changes) db.prepare('UPDATE sm_wallets SET balance=balance+? WHERE id=?').run(terms.pointsPerInstallment, walletId);
      }
    }
  }
  function status(walletId, ctx) {
    authorize(walletId, ctx);
    return atomic(() => {
      grantDue(walletId);
      return {
        ...db.prepare('SELECT * FROM sm_wallets WHERE id=?').get(walletId),
        mode: 'local_test',
        members: db.prepare('SELECT user,role FROM sm_wallet_members WHERE wallet=?').all(walletId),
        subscriptions: db.prepare('SELECT * FROM sm_subscriptions WHERE wallet=? ORDER BY starts_at DESC').all(walletId).map(s => ({ ...s, snapshot: JSON.parse(s.snapshot) })),
        ledger: db.prepare('SELECT * FROM sm_wallet_ledger WHERE wallet=? ORDER BY created_at DESC,rowid DESC LIMIT 100').all(walletId),
      };
    });
  }
  function list(ctx) {
    return db.prepare('SELECT w.id FROM sm_wallets w JOIN sm_wallet_members m ON m.wallet=w.id WHERE w.tenant=? AND m.user=?').all(ctx.tenant_id, ctx.user_id).map(w => status(w.id, ctx));
  }
  function activateLocal(payload, ctx) {
    if (!allowLocalTest || payload.confirm_local_test !== true) throw new Error('Local subscription acceptance is disabled');
    if (!ctx.tenant_id || !ctx.user_id || typeof payload.payment_ref !== 'string' || !payload.payment_ref.trim()) throw new Error('Missing identity or test receipt');
    const at = clock().toISOString();
    const snapshot = createBusinessSubscriptionSnapshot(randomUUID(), payload.plan_id, payload.cycle, at);
    const walletId = atomic(() => {
      const replay = db.prepare('SELECT * FROM sm_subscriptions WHERE payment_ref=?').get(payload.payment_ref);
      if (replay) {
        authorize(replay.wallet, ctx, true);
        const previous = JSON.parse(replay.snapshot).terms;
        if (previous.planId !== payload.plan_id || previous.cycle !== payload.cycle) throw new Error('Receipt conflict');
        return replay.wallet;
      }
      let wallet = db.prepare('SELECT * FROM sm_wallets WHERE tenant=? AND owner=?').get(ctx.tenant_id, ctx.user_id);
      if (!wallet) {
        wallet = { id: randomUUID() };
        db.prepare('INSERT INTO sm_wallets (id,tenant,owner) VALUES (?,?,?)').run(wallet.id, ctx.tenant_id, ctx.user_id);
        db.prepare('INSERT INTO sm_wallet_members VALUES (?,?,?)').run(wallet.id, ctx.user_id, 'owner');
      }
      if (db.prepare('SELECT id FROM sm_subscriptions WHERE wallet=? AND ends_at>?').get(wallet.id, at)) throw new Error('An active subscription already exists');
      const count = db.prepare('SELECT COUNT(*) AS n FROM sm_wallet_members WHERE wallet=?').get(wallet.id).n;
      if (count > snapshot.terms.seats) throw new Error('Remove excess members before changing plan');
      db.prepare('INSERT INTO sm_subscriptions VALUES (?,?,?,?,?,?,?)').run(snapshot.subscriptionId, wallet.id, payload.payment_ref, JSON.stringify(snapshot), at, installmentDate(at, snapshot.terms.grantInstallments), 'local_test');
      grantDue(wallet.id);
      return wallet.id;
    });
    return status(walletId, ctx);
  }
  function setMember(walletId, user, remove, ctx) {
    authorize(walletId, ctx, true);
    if (typeof user !== 'string' || !user.trim() || user.length > 200) throw new Error('Invalid member identity');
    return atomic(() => {
      const wallet = authorize(walletId, ctx, true);
      if (user === wallet.owner) throw new Error('Cannot change wallet owner');
      if (remove) db.prepare('DELETE FROM sm_wallet_members WHERE wallet=? AND user=?').run(walletId, user);
      else {
        const sub = db.prepare('SELECT * FROM sm_subscriptions WHERE wallet=? AND ends_at>? ORDER BY starts_at DESC LIMIT 1').get(walletId, clock().toISOString());
        if (!sub || JSON.parse(sub.snapshot).terms.planId !== 'business') throw new Error('An active Team subscription is required');
        if (!db.prepare('SELECT user FROM sm_wallet_members WHERE wallet=? AND user=?').get(walletId, user)) {
          const count = db.prepare('SELECT COUNT(*) AS n FROM sm_wallet_members WHERE wallet=?').get(walletId).n;
          if (count >= JSON.parse(sub.snapshot).terms.seats) throw new Error('Team seat limit reached');
          db.prepare('INSERT INTO sm_wallet_members VALUES (?,?,?)').run(walletId, user, 'member');
        }
      }
      return { ok: true };
    });
  }
  // Internal entry point only: caller must supply a verified saved output, never client-declared cost.
  function debit(walletId, { outputId, kind }, ctx, saveOutput = () => {}) {
    authorize(walletId, ctx);
    const cost = { image: 10, proposal: 30, panorama: 15 }[kind];
    if (!cost || !outputId) throw new Error('Invalid verified output');
    return atomic(() => {
      const key = `output:${ctx.tenant_id}:${outputId}`;
      const previous = db.prepare('SELECT * FROM sm_wallet_ledger WHERE entry_key=?').get(key);
      if (previous) {
        if (previous.wallet !== walletId || previous.points !== -cost || previous.actor !== ctx.user_id) throw new Error('Output billing conflict');
        return { reused: true };
      }
      grantDue(walletId);
      if (!db.prepare('UPDATE sm_wallets SET balance=balance-? WHERE id=? AND balance>=?').run(cost, walletId, cost).changes) throw new Error('Insufficient points');
      db.prepare('INSERT INTO sm_wallet_ledger VALUES (?,?,?,?,?,?,?)').run(randomUUID(), walletId, key, -cost, ctx.user_id, kind, clock().toISOString());
      saveOutput();
      return { reused: false };
    });
  }
  function runDue() {
    return atomic(() => {
      for (const wallet of db.prepare('SELECT id FROM sm_wallets').all()) grantDue(wallet.id);
    });
  }
  function creditTestPoints({ owner, points, reason, request_id }, ctx) {
    if (!allowLocalTest || !ctx.tenant_id || !Number.isSafeInteger(points) || points < 1 || points > 10000 ||
        typeof owner !== 'string' || !/^[\w@.+-]{1,128}$/.test(owner) ||
        typeof reason !== 'string' || !reason.trim() || reason.length > 200 ||
        typeof request_id !== 'string' || !/^[a-f0-9-]{36}$/i.test(request_id)) throw new Error('加點資料無效。');
    return atomic(() => {
      let w = db.prepare('SELECT * FROM sm_wallets WHERE tenant=? AND owner=?').get(ctx.tenant_id,owner);
      const key = 'admin-credit:' + ctx.tenant_id + ':' + request_id;
      const prior = db.prepare('SELECT * FROM sm_wallet_ledger WHERE entry_key=?').get(key);
      if (prior && (prior.wallet !== w?.id || prior.points !== points || prior.detail !== reason.trim())) throw new Error('加點識別碼衝突。');
      if (!w) {
        w = {id:randomUUID(), balance:0};
        db.prepare('INSERT INTO sm_wallets (id,tenant,owner) VALUES (?,?,?)').run(w.id,ctx.tenant_id,owner);
        db.prepare('INSERT INTO sm_wallet_members VALUES (?,?,?)').run(w.id,owner,'owner');
      }
      if (!prior) {
        db.prepare('INSERT INTO sm_wallet_ledger VALUES (?,?,?,?,?,?,?)').run(randomUUID(),w.id,key,points,'local-credit-admin',reason.trim(),clock().toISOString());
        db.prepare('UPDATE sm_wallets SET balance=balance+? WHERE id=?').run(points,w.id);
      }
      return {wallet:w.id,owner,balance:w.balance+(prior?0:points),points,reused:Boolean(prior)};
    });
  }
  return { list, status, activateLocal, setMember, debit, runDue, creditTestPoints };
}
