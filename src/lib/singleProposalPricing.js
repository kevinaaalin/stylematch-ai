// Disable only after the owner explicitly requests ending the promotion.
export const SINGLE_PROPOSAL_PROMOTION_ENABLED = true;

export function singleProposalPricing(at = new Date()) {
  const timestamp = new Date(at).getTime();
  if (!Number.isFinite(timestamp)) throw new Error('Invalid pricing date');
  const promotional = SINGLE_PROPOSAL_PROMOTION_ENABLED && timestamp >= Date.parse('2026-11-23T00:00:00+08:00');
  const amount = promotional ? 999 : 1999;
  return { regularAmount: 1999, amount, minorAmount: amount * 100, currency: 'twd', promotional };
}
