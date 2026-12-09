export const BUSINESS_POLICY_VERSION = '2026-11-24';
export const BUSINESS_POINTS_NOTICE = '平台加贈點數將保留更動之權利，更動時間前已訂閱者，規則不變。';

const plans = {
  pro: { monthlyTwd: 999, basePoints: 1000, bonusPoints: 0, seats: 1 },
  business: { monthlyTwd: 2999, basePoints: 3000, bonusPoints: 3000, seats: 5 },
};

export function quoteBusinessSubscription(planId, cycle = 'monthly') {
  const plan = plans[planId];
  if (!plan || !['monthly', 'annual'].includes(cycle)) throw new Error('Invalid subscription plan or billing cycle');
  const months = cycle === 'annual' ? 12 : 1;
  const basePoints = plan.basePoints * months;
  const bonusPoints = plan.bonusPoints * months;
  const annualBonusPoints = cycle === 'annual' ? (basePoints + bonusPoints) * 20 / 100 : 0;
  return {
    policyVersion: BUSINESS_POLICY_VERSION, planId, cycle, currency: 'TWD',
    amount: plan.monthlyTwd * months, basePoints, bonusPoints, annualBonusPoints,
    totalPoints: basePoints + bonusPoints + annualBonusPoints, seats: plan.seats,
    grantFrequency: 'monthly',
    grantInstallments: months,
    pointsPerInstallment: (basePoints + bonusPoints + annualBonusPoints) / months,
    notice: BUSINESS_POINTS_NOTICE,
  };
}

// Persist this snapshot with a verified subscription; never re-quote old contracts.
export function createBusinessSubscriptionSnapshot(subscriptionId, planId, cycle, at) {
  if (!subscriptionId || !Number.isFinite(Date.parse(at))) throw new Error('Invalid subscription identity or date');
  return { subscriptionId, subscribedAt: at, terms: quoteBusinessSubscription(planId, cycle) };
}
