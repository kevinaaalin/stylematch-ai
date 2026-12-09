import assert from 'node:assert/strict';
import { quoteBusinessSubscription, createBusinessSubscriptionSnapshot } from '../src/lib/businessSubscriptionPolicy.js';
assert.equal(quoteBusinessSubscription('pro').totalPoints, 1000);
assert.equal(quoteBusinessSubscription('business').totalPoints, 6000);
assert.equal(quoteBusinessSubscription('pro', 'annual').amount, 11988);
assert.equal(quoteBusinessSubscription('pro', 'annual').totalPoints, 14400);
assert.equal(quoteBusinessSubscription('business', 'annual').amount, 35988);
assert.equal(quoteBusinessSubscription('business', 'annual').totalPoints, 86400);
for (const [planId, monthly, annualMonthly] of [['pro', 1000, 1200], ['business', 6000, 7200]]) {
  const regular = quoteBusinessSubscription(planId);
  const annual = quoteBusinessSubscription(planId, 'annual');
  assert.equal(regular.pointsPerInstallment, monthly);
  assert.equal(regular.grantInstallments, 1);
  assert.equal(annual.grantFrequency, 'monthly');
  assert.equal(annual.grantInstallments, 12);
  assert.equal(annual.pointsPerInstallment, annualMonthly);
  assert.equal(annual.pointsPerInstallment * annual.grantInstallments, annual.totalPoints);
}
assert.throws(() => quoteBusinessSubscription('free'));
assert.throws(() => quoteBusinessSubscription('pro', 'unknown'));
const saved = createBusinessSubscriptionSnapshot('test', 'business', 'annual', '2026-11-24T00:00:00+08:00');
const quote = quoteBusinessSubscription('business', 'annual');
quote.totalPoints = 0;
assert.equal(saved.terms.totalPoints, 86400);
assert.equal(JSON.parse(JSON.stringify(saved)).terms.policyVersion, '2026-11-24');
console.log('PASS monthly/annual prices, bonus points, independent serializable terms snapshot. No live payment or credit issuance performed.');
