import { createHash, randomUUID } from 'node:crypto';
import { runDesignProposalWorkflow } from '../src/lib/designProposalWorkflow.js';

export function createSubscriptionProposalService(db, wallet) {
  db.exec('CREATE TABLE IF NOT EXISTS sm_wallet_proposals (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, wallet TEXT NOT NULL, actor TEXT NOT NULL, request_key TEXT NOT NULL, input_hash TEXT NOT NULL, workflow TEXT NOT NULL, UNIQUE(tenant,request_key))');
  return function generate(walletId, payload, ctx) {
    wallet.status(walletId, ctx);
    const { project, idempotency_key: key } = payload;
    if (!project?.project_id || typeof key !== 'string' || !key || key.length > 200) throw new Error('Invalid proposal request');
    const hash = createHash('sha256').update(JSON.stringify(project)).digest('hex');
    const previous = db.prepare('SELECT * FROM sm_wallet_proposals WHERE tenant=? AND request_key=?').get(ctx.tenant_id, key);
    if (previous) {
      if (previous.wallet !== walletId || previous.actor !== ctx.user_id || previous.input_hash !== hash) throw new Error('Proposal request conflict');
      return { workflow: JSON.parse(previous.workflow), balance: wallet.status(walletId, ctx).balance, points: 30, reused: true };
    }
    const id = randomUUID();
    const workflow = runDesignProposalWorkflow(project, { versionId: id, at: new Date().toISOString() });
    if (workflow.status !== 'draft') throw new Error(`Incomplete proposal: ${workflow.missing_inputs.join(', ')}`);
    wallet.debit(walletId, { outputId: `proposal:${id}`, kind: 'proposal' }, ctx, () => {
      db.prepare('INSERT INTO sm_wallet_proposals VALUES (?,?,?,?,?,?,?)').run(id, ctx.tenant_id, walletId, ctx.user_id, key, hash, JSON.stringify(workflow));
    });
    return { workflow, balance: wallet.status(walletId, ctx).balance, points: 30, reused: false };
  };
}
