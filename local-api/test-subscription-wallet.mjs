import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSubscriptionWallet, installmentDate } from './subscription-wallet.mjs';

const ctx = { tenant_id: 'tenant-a', user_id: 'owner' };
function fixture() {
  const db = new DatabaseSync(':memory:');
  let at = '2026-11-24T00:00:00+08:00';
  const api = createSubscriptionWallet(db, { allowLocalTest: true, clock: () => new Date(at) });
  return { db, api, advance: value => { at = value; } };
}
const request = { plan_id: 'business', cycle: 'annual', payment_ref: 'receipt', confirm_local_test: true };
test('annual installment grants are monthly, idempotent and capped at 12', () => {
  const { api, advance } = fixture();
  const w = api.activateLocal(request, ctx);
  assert.equal(w.balance, 7200);
  assert.equal(api.activateLocal(request, ctx).balance, 7200);
  assert.throws(() => api.activateLocal({ ...request, payment_ref: 'duplicate-plan' }, ctx));
  advance('2026-12-24T00:00:00+08:00');
  api.runDue();
  api.runDue();
  assert.equal(api.status(w.id, ctx).balance, 14400);
  assert.equal(api.status(w.id, ctx).balance, 14400);
  advance('2028-01-01T00:00:00+08:00');
  assert.equal(api.status(w.id, ctx).balance, 86400);
  assert.equal(api.status(w.id, ctx).ledger.length, 12);
});
test('Taiwan anniversaries clamp month ends without drifting', () => {
  assert.equal(installmentDate('2027-01-31T09:00:00+08:00', 1), '2027-02-28T01:00:00.000Z');
  assert.equal(installmentDate('2027-01-31T09:00:00+08:00', 2), '2027-03-31T01:00:00.000Z');
});
test('members share one wallet, cannot administer, and tenant isolation holds', () => {
  const { api } = fixture();
  const w = api.activateLocal(request, ctx);
  api.setMember(w.id, 'designer', false, ctx);
  const member = { ...ctx, user_id: 'designer' };
  api.debit(w.id, { outputId: 'saved-image', kind: 'image' }, member);
  assert.equal(api.status(w.id, ctx).balance, 7190);
  assert.equal(api.debit(w.id, { outputId: 'saved-image', kind: 'image' }, member).reused, true);
  assert.throws(() => api.setMember(w.id, 'other', false, member));
  assert.throws(() => api.status(w.id, { ...ctx, tenant_id: 'tenant-b' }));
  assert.throws(() => api.activateLocal(request, { ...ctx, tenant_id: 'tenant-b' }));
  for (const user of ['a', 'b', 'c']) api.setMember(w.id, user, false, ctx);
  assert.throws(() => api.setMember(w.id, 'sixth', false, ctx));
  api.setMember(w.id, 'designer', true, ctx);
  assert.throws(() => api.debit(w.id, { outputId: 'new-image', kind: 'image' }, member));
});
test('monthly Pro grants only paid period and rejects overspending', () => {
  const { api, advance } = fixture();
  const w = api.activateLocal({ ...request, plan_id: 'pro', cycle: 'monthly' }, ctx);
  assert.equal(w.balance, 1000);
  assert.throws(() => api.setMember(w.id, 'someone', false, ctx));
  for (let i = 0; i < 100; i++) api.debit(w.id, { outputId: `image-${i}`, kind: 'image' }, ctx);
  assert.throws(() => api.debit(w.id, { outputId: 'overdraw', kind: 'image' }, ctx));
  advance('2027-01-01T00:00:00+08:00');
  assert.equal(api.status(w.id, ctx).balance, 0);
});
test('acceptance activation fails closed by default', () => {
  const db = new DatabaseSync(':memory:');
  assert.throws(() => createSubscriptionWallet(db).activateLocal(request, ctx));
});

test('persisted snapshot governs future installments, not current price table', () => {
  const { api, db, advance } = fixture();
  const w = api.activateLocal(request, ctx);
  const before = db.prepare('SELECT snapshot FROM sm_subscriptions').get().snapshot;
  advance('2026-12-24T00:00:00+08:00');
  const restarted = createSubscriptionWallet(db, { clock: () => new Date('2026-12-24T00:00:00+08:00') });
  restarted.runDue();
  assert.equal(restarted.status(w.id, ctx).balance, 14400);
  assert.equal(db.prepare('SELECT snapshot FROM sm_subscriptions').get().snapshot, before);
});
