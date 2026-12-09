import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imageResultTransaction } from '../src/lib/imageResultTransaction.js';
import { singleProposalPricing } from '../src/lib/singleProposalPricing.js';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const policy = JSON.parse(read('docs/contracts/pricing-20261123.json'));
assert.equal(policy.single_proposal_twd, 1999);
assert.equal(policy.single_proposal_payment_minor_units, policy.single_proposal_twd * 100);
assert.equal(policy.twd_per_point, 1);
assert.equal(policy.image_points_per_saved_output * 4, 40);
assert.equal(policy.proposal_draft_points_excluding_images + 40, 70);
for (const file of ['src/pages/PricingPlans.jsx', 'src/pages/Home.jsx', 'src/pages/MyProjects.jsx', 'src/pages/ReferenceCanvas.jsx', 'src/lib/planAccess.js', 'src/lib/localStore.js', 'src/components/requirements/ServiceOptions.jsx', 'src/components/requirements/ServiceIntroduction.jsx']) {
  const singlePlanContent = read(file).split('\n').filter(line => !line.includes('id: "business"') && !line.includes('["商業方案 Team"')).join('\n');
  assert.doesNotMatch(singlePlanContent, /2,999|\b2999(?:00)?\b/, file);
}
assert.match(read('src/pages/PricingPlans.jsx'), /amount: singleProposalPricing\(\).minorAmount/);
assert.equal(singleProposalPricing('2026-11-23T00:00:00+08:00').minorAmount, 99900);
assert.equal(singleProposalPricing('2026-12-31T23:59:59+08:00').amount, 999);
assert.equal(singleProposalPricing('2027-01-01T00:00:00+08:00').amount, 999);
assert.equal(singleProposalPricing('2028-01-01T00:00:00+08:00').amount, 999);
assert.equal(singleProposalPricing('2026-11-22T23:59:59+08:00').amount, 1999);
assert.match(read('local-api/production-adapters.mjs'), /amount = single \? quote.minorAmount/);
assert.match(read('src/pages/ReferenceCanvas.jsx'), /REVISION_COST = 10/);
assert.match(read('src/pages/StyleMix.jsx'), /cost: 10/);
assert.match(read('src/pages/AIGenerate.jsx'), /四張不同的照片/);
assert.doesNotMatch(read('src/pages/AIGenerate.jsx'), /補生成四方向參考圖/);
const initial = { projects: [{ project_id: 'pricing-fixture', reference_revisions: [] }], point_balance: 100, point_ledger: [] };
let current = initial;
for (const direction of ['front', 'right', 'back', 'left']) {
  const data = { image_url: `/fixture/${direction}.png`, source_task_id: 'fixture-task', task_status: 'completed', direction };
  const payment = { type: 'direction_image_generation', cost: policy.image_points_per_saved_output, idempotencyKey: `direction-fixture-${direction}` };
  const ids = { revisionId: direction, transactionId: `transaction-${direction}`, at: '2026-11-23T00:00:00Z' };
  const result = imageResultTransaction(current, 'pricing-fixture', data, payment, ids);
  current = result.database;
  const retry = imageResultTransaction(current, 'pricing-fixture', data, payment, ids);
  assert.equal(retry.reused, true);
  assert.equal(retry.balance, result.balance);
  assert.throws(() => imageResultTransaction(current, 'pricing-fixture', { ...data, task_status: 'failed' }, { ...payment, idempotencyKey: `failed-${direction}` }, ids));
}
assert.equal(current.point_balance, 60);
assert.equal(current.point_ledger.length, 4);
assert.equal(initial.point_balance, 100);
assert.equal(initial.point_ledger.length, 0);
assert.throws(() => imageResultTransaction({ ...initial, point_balance: 9 }, 'pricing-fixture', { image_url: '/fixture.png', source_task_id: 'task', task_status: 'completed' }, { type: 'image', cost: 10, idempotencyKey: 'insufficient' }, { revisionId: 'r', transactionId: 't', at: '2026-11-23' }));
console.log('Pricing policy passed: 1999 TWD, four images 40 points, retry deduplication, failed results rejected, insufficient balance rejected, original data preserved.');
