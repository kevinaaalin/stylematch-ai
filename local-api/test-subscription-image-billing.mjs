import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSubscriptionWallet } from './subscription-wallet.mjs';
import { billVerifiedImage } from './subscription-image-billing.mjs';

test('server verifies output and determines cost; duplicates never debit twice', async () => {
  const ctx = { tenant_id: 'tenant', organization_id: 'org', user_id: 'owner' };
  const wallet = createSubscriptionWallet(new DatabaseSync(':memory:'), { allowLocalTest: true });
  const { id } = wallet.activateLocal({ plan_id: 'pro', cycle: 'monthly', payment_ref: 'test', confirm_local_test: true }, ctx);
  const bytes = Buffer.from('isolated verified output fixture');
  const task = { ...ctx, ai_task_id: 'task', status: 'completed', output_sha256: createHash('sha256').update(bytes).digest('hex'), requested_output_type: 'image' };
  const args = { wallet, walletId: id, ctx, task, readOutput: async () => ({ bytes }) };
  assert.equal((await billVerifiedImage(args)).balance, 990);
  assert.equal((await billVerifiedImage(args)).reused, true);
  for (const patch of [{ status: 'failed' }, { tenant_id: 'foreign' }, { organization_id: 'foreign' }, { output_sha256: 'bad' }, { operation_metadata: JSON.stringify({ direction_completion: true }) }]) {
    await assert.rejects(billVerifiedImage({ ...args, task: { ...task, ...patch } }));
  }
  await assert.rejects(billVerifiedImage({ ...args, readOutput: async () => ({ bytes: Buffer.alloc(0) }) }));
  assert.equal(wallet.status(id, ctx).balance, 990);
  assert.equal((await billVerifiedImage({ ...args, task: { ...task, ai_task_id: 'panorama', requested_output_type: 'equirectangular_2_1' } })).balance, 975);
  const directionTask = { ...task, ai_task_id: 'directions', operation_metadata: JSON.stringify({ direction_completion: true }) };
  const readDirections = async () => ({ known_pixels_preserved: true, shared_scene: true, ordered_sources: ['front', 'right', 'back', 'left'].map(id => ({ id, sha256: task.output_sha256, media_url: `data:image/png;base64,${bytes.toString('base64')}` })) });
  for (const direction of ['front', 'right', 'back', 'left']) {
    const input = { ...args, task: directionTask, direction, readDirections };
    await billVerifiedImage(input);
    assert.equal((await billVerifiedImage(input)).reused, true);
  }
  assert.equal(wallet.status(id, ctx).balance, 935);
  await assert.rejects(billVerifiedImage({ ...args, task: directionTask, direction: '../../bad', readDirections }));
});
