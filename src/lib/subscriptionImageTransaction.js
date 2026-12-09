import { imageResultTransaction } from './imageResultTransaction.js';

export function prepareSubscriptionImage(database, projectId, data, payment, ids, walletId) {
  const existing = database.point_ledger.find(item => item.idempotency_key === payment.idempotencyKey);
  if (existing && existing.subscription_wallet_id !== walletId) throw new Error('此成果已使用其他帳本計費，不可再次扣款。');
  const shadow = structuredClone(database);
  shadow.point_balance = Number.MAX_SAFE_INTEGER;
  if (existing) shadow.point_ledger.find(item => item.idempotency_key === payment.idempotencyKey).points = -payment.cost;
  const result = imageResultTransaction(shadow, projectId, data, payment, ids);
  result.database.point_balance = database.point_balance;
  result.transaction.points = 0;
  result.transaction.external_points = -payment.cost;
  result.transaction.subscription_wallet_id = walletId;
  result.transaction.billing = 'subscription_wallet_local_acceptance';
  return result;
}
