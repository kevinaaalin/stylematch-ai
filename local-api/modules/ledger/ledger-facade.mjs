import { createPointsLedger } from "../../points-ledger.mjs";
import { createBillingSettlement } from "./billing-settlement.mjs";

/**
 * A2 Points Ledger Facade.
 * Wraps immutable `local-api/points-ledger.mjs` and `billing-settlement.mjs`
 * as the sole SQLite ledger mutation boundary across the modular backend.
 */
export function createLedgerService({
  db,
  env = process.env,
  now,
  uid,
  fail,
}) {
  const pointsLedger = createPointsLedger(db, { now, uid });
  const billing = createBillingSettlement({ db, pointsLedger, env, now, uid, fail });

  function getPricingResponse() {
    return {
      enforced: pointsLedger.enforced,
      signup_bonus_points: pointsLedger.signupBonusPoints,
      first_login_bonus: pointsLedger.getFirstLoginBonusConfig(),
      pricing: pointsLedger.getPricingCatalog(),
      single_proposal: {
        plan_id: "single",
        price_twd: billing.singleProposalPriceTwd,
        list_price_twd: billing.singleProposalListPriceTwd,
        promo_active: billing.singleProposalPriceTwd < billing.singleProposalListPriceTwd,
      },
    };
  }

  return {
    raw: pointsLedger,
    get enforced() { return Boolean(pointsLedger.enforced); },
    get signupBonusPoints() { return pointsLedger.signupBonusPoints; },
    isEnforced: () => Boolean(pointsLedger.enforced),
    getBalance: (userId) => pointsLedger.getBalance(userId),
    ensureWallet: (userId) => pointsLedger.ensureWallet(userId),
    isAdminUser: (user) => pointsLedger.isAdminUser(user),
    syncEnvAdminFlag: (user) => pointsLedger.syncEnvAdminFlag(user),
    enforceIp24hAccountLimit: (args) => pointsLedger.enforceIp24hAccountLimit(args),
    recordIpAuditEvent: (args) => pointsLedger.recordIpAuditEvent(args),
    maybeGrantFirstLoginBonus: (args) => pointsLedger.maybeGrantFirstLoginBonus(args),
    spendForFeature: (args) => pointsLedger.spendForFeature(args),
    refundFeature: (args) => pointsLedger.refundFeature(args),
    recordUsageCostStart: (args) => pointsLedger.recordUsageCostStart(args),
    finalizeUsageCost: (args) => pointsLedger.finalizeUsageCost(args),
    spendDirect: (args) => pointsLedger.spendDirect(args),
    getUserPointsSummary: (userId, limit) => pointsLedger.getUserPointsSummary(userId, limit),
    listAdminMembers: (args) => pointsLedger.listAdminMembers(args),
    topupByEmail: (args) => pointsLedger.topupByEmail(args),
    topupOrAdjust: (args) => pointsLedger.topupOrAdjust(args),
    updateMemberRole: (args) => pointsLedger.updateMemberRole(args),
    listAdminTransactions: (args) => pointsLedger.listAdminTransactions(args),
    listUsageCosts: (args) => pointsLedger.listUsageCosts(args),
    listGrantExpiries: (args) => pointsLedger.listGrantExpiries(args),
    registerGrantExpiry: (args) => pointsLedger.registerGrantExpiry(args),
    cancelGrantExpiry: (args) => pointsLedger.cancelGrantExpiry(args),
    listAdminIpAudit: (args) => pointsLedger.listAdminIpAudit(args),
    processDueGrantExpiries: (args) => pointsLedger.processDueGrantExpiries(args),
    getPricingResponse,
    ...billing,
  };
}
