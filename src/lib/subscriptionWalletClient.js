import { localAccountId, subscriptionWalletRequest } from './structuredSpaceApi.js';

export async function accountWallet() {
  const { wallets } = await subscriptionWalletRequest();
  const wallet = wallets.find(item => item.owner === localAccountId) || (wallets.length === 1 ? wallets[0] : null);
  if (!wallet?.id || !Number.isSafeInteger(wallet.balance)) throw new Error('無法確認帳號錢包，未使用瀏覽器舊點數。');
  return wallet;
}
export async function subscriptionBalance() {
  return (await accountWallet()).balance;
}
export async function chargeSubscriptionImage(id, data) {
  const receipt = await subscriptionWalletRequest(`/${encodeURIComponent(id)}/image-charges`, { task_id: data.source_task_id, direction: data.direction });
  window.dispatchEvent(new Event('stylematch:wallet-changed'));
  return receipt;
}

export async function generateSubscriptionProposal(id, project, key) {
  return subscriptionWalletRequest(`/${encodeURIComponent(id)}/proposals`, { project, idempotency_key: key });
}
