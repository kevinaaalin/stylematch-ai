import { createHmac, timingSafeEqual } from "node:crypto";

export function parsePositiveTwd(raw, fallback) {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * A2 Leaf Billing & Settlement Service.
 * Handles Stripe Checkout entitlements, point unlock/spend settlement, video render usage settlement,
 * user subscriptions, PCI-safe payment methods, and point grant expiry sweeps.
 */
export function createBillingSettlement({
  db,
  pointsLedger,
  env = process.env,
  now,
  uid,
  fail,
}) {
  const stripeSecretKey = env.STRIPE_SECRET_KEY || "";
  const stripeWebhookSecret = env.STRIPE_WEBHOOK_SECRET || "";
  const stripePanoramaPriceId = env.STRIPE_PANORAMA_PRICE_ID || "";
  const stylematchAppUrl = env.STYLEMATCH_APP_URL || "http://127.0.0.1:4175";
  const singleProposalListPriceTwd = parsePositiveTwd(env.STYLEMATCH_SINGLE_PROPOSAL_LIST_PRICE_TWD, 1999);
  const singleProposalPriceTwd = parsePositiveTwd(env.STYLEMATCH_SINGLE_PROPOSAL_PRICE_TWD, 999);

  function getDownloadEntitlement(aiTaskId) {
    const task = db.prepare("SELECT ai_task_id,status FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
    if (!task) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
    const entitlement = db.prepare("SELECT * FROM ai_download_entitlements WHERE ai_task_id=?").get(aiTaskId);
    return {
      ai_task_id: aiTaskId,
      generation_status: task.status,
      payment_status: entitlement?.payment_status || "unpaid",
      download_unlocked: entitlement?.payment_status === "paid",
      unlocked_by_points: Boolean(entitlement?.payment_status === "paid" && String(entitlement?.checkout_session_id || "").startsWith("points_")),
      checkout_session_id: entitlement?.checkout_session_id || null,
      paid_at: entitlement?.paid_at || null,
    };
  }

  function fulfillCheckoutSession(session) {
    const aiTaskId = session?.metadata?.ai_task_id || session?.client_reference_id;
    if (!aiTaskId || session.payment_status === "unpaid") return null;
    const at = now();
    db.prepare(`
      INSERT INTO ai_download_entitlements
        (ai_task_id,checkout_session_id,payment_status,amount_total,currency,paid_at,updated_at)
      VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(ai_task_id) DO UPDATE SET
        checkout_session_id=excluded.checkout_session_id,
        payment_status=excluded.payment_status,
        amount_total=excluded.amount_total,
        currency=excluded.currency,
        paid_at=COALESCE(ai_download_entitlements.paid_at,excluded.paid_at),
        updated_at=excluded.updated_at
    `).run(aiTaskId, session.id, "paid", session.amount_total || null, session.currency || null, at, at);
    return getDownloadEntitlement(aiTaskId);
  }

  async function retrieveStripeSession(sessionId) {
    if (!stripeSecretKey) fail("Stripe is not configured.", "PAYMENT_PROVIDER_NOT_CONFIGURED", 503);
    const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${stripeSecretKey}` },
    });
    const session = await response.json();
    if (!response.ok) fail("Stripe Checkout session could not be verified.", "PAYMENT_SESSION_VERIFY_FAILED", 502, { stripe: session.error?.message });
    return session;
  }

  async function createDownloadCheckout(aiTaskId) {
    const task = db.prepare("SELECT ai_task_id,status,case_code FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
    if (!task) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
    if (task.status !== "completed") fail("The generated file must be completed before checkout.", "AI_TASK_NOT_COMPLETED", 409);
    if (!stripeSecretKey || !stripePanoramaPriceId) {
      fail("Stripe Checkout is not configured. Set STRIPE_SECRET_KEY and STRIPE_PANORAMA_PRICE_ID.", "PAYMENT_PROVIDER_NOT_CONFIGURED", 503);
    }
    const current = getDownloadEntitlement(aiTaskId);
    if (current.download_unlocked) return { entitlement: current, checkout_url: null };

    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("line_items[0][price]", stripePanoramaPriceId);
    params.set("line_items[0][quantity]", "1");
    params.set("client_reference_id", aiTaskId);
    params.set("metadata[ai_task_id]", aiTaskId);
    params.set("success_url", `${stylematchAppUrl}/?payment=success&session_id={CHECKOUT_SESSION_ID}#/AIGenerate`);
    params.set("cancel_url", `${stylematchAppUrl}/?payment=cancelled#/AIGenerate`);
    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeSecretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
    });
    const session = await response.json();
    if (!response.ok) fail("Stripe Checkout session could not be created.", "PAYMENT_SESSION_CREATE_FAILED", 502, { stripe: session.error?.message });
    db.prepare(`
      INSERT INTO ai_download_entitlements
        (ai_task_id,checkout_session_id,payment_status,amount_total,currency,updated_at)
      VALUES (?,?,?,?,?,?)
      ON CONFLICT(ai_task_id) DO UPDATE SET
        checkout_session_id=excluded.checkout_session_id,
        payment_status='unpaid',
        updated_at=excluded.updated_at
    `).run(aiTaskId, session.id, "unpaid", session.amount_total || null, session.currency || null, now());
    return { entitlement: getDownloadEntitlement(aiTaskId), checkout_url: session.url };
  }

  function verifyStripeSignature(rawBody, signatureHeader) {
    if (!stripeWebhookSecret) return false;
    const values = Object.fromEntries(String(signatureHeader || "").split(",").map((part) => part.split("=")));
    if (!values.t || !values.v1 || Math.abs(Date.now() / 1000 - Number(values.t)) > 300) return false;
    const expected = createHmac("sha256", stripeWebhookSecret).update(`${values.t}.${rawBody}`).digest("hex");
    const actualBuffer = Buffer.from(values.v1, "hex");
    const expectedBuffer = Buffer.from(expected, "hex");
    return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
  }

  function unlockTaskWithPoints(task, user) {
    const currentEntitlement = getDownloadEntitlement(task.ai_task_id);
    if (currentEntitlement.download_unlocked) {
      return {
        status: "ok",
        entitlement: currentEntitlement,
        already_unlocked: true,
        unlocked_by_points: Boolean(currentEntitlement.unlocked_by_points),
        points_charged: 0,
        points_balance_after: pointsLedger.getBalance(user.user_id),
      };
    }
    if (task.status !== "completed") fail("AI 圖片尚未生成完成，無法解鎖下載。", "AI_TASK_NOT_COMPLETED", 409);
    const spend = pointsLedger.spendForFeature({
      userId: user.user_id,
      featureKey: "ai_panorama_360",
      referenceId: `unlock:${task.ai_task_id}`,
      note: `會員點數解鎖高解析檔案 (${task.ai_task_id})`,
    });
    const fulfilled = fulfillCheckoutSession({
      id: `points_${task.ai_task_id}`,
      client_reference_id: task.ai_task_id,
      payment_status: "paid",
      amount_total: spend.charged,
      currency: "points",
      metadata: { ai_task_id: task.ai_task_id, unlocked_by_points: true, tx_id: spend.tx?.tx_id || null },
    });
    return {
      status: "ok",
      entitlement: fulfilled,
      unlocked_by_points: true,
      points_charged: spend.charged,
      points_balance_after: spend.balance_after,
    };
  }

  function spendDirectWithUsageCost(member, body) {
    const result = pointsLedger.spendDirect({
      userId: member.user_id,
      featureKey: body.feature_key,
      referenceId: body.reference_id,
      note: body.note,
    });
    if (!result.already_charged) {
      const costRef = result.transaction?.reference_id || body.reference_id || result.transaction?.tx_id || uid("u_spend");
      pointsLedger.recordUsageCostStart({
        txId: result.transaction?.id ?? null,
        userId: member.user_id,
        email: member.email,
        featureKey: result.feature_key,
        referenceId: costRef,
        pointsCharged: result.cost,
        provider: "local_proposal",
        modelName: result.feature_key,
      });
      pointsLedger.finalizeUsageCost({
        referenceId: costRef,
        status: "completed",
        provider: "local_proposal",
        modelName: result.feature_key,
      });
    }
    return result;
  }

  function settleVideoRenderUsage({ renderId, statusPayload, renderJobRow, modelName }) {
    const isFailureOutcome = ["failed", "failed_verification", "low_change"].includes(statusPayload?.status);
    if (statusPayload?.status !== "completed" && !isFailureOutcome) return;

    let refundRes = null;
    if (isFailureOutcome && renderJobRow?.user_id && renderJobRow.user_id !== "anonymous") {
      refundRes = pointsLedger.refundFeature({
        userId: renderJobRow.user_id,
        referenceId: renderId,
        reason: statusPayload.message || `AI 彩現未完成 (${statusPayload.status}) 自動退回點數`,
      });
      if (refundRes?.refunded) {
        statusPayload.points_refunded = refundRes.amount;
        statusPayload.points_balance_after = refundRes.balance_after;
      }
    }
    let parsedBackend = {};
    try { parsedBackend = renderJobRow?.backend_result ? JSON.parse(renderJobRow.backend_result) : {}; } catch { parsedBackend = {}; }
    const receiptData = statusPayload.backend?.data?.result?.data || parsedBackend?.data?.result?.data || {};
    const rawGpuSec = receiptData.gpu_seconds ?? receiptData.telemetry?.gpu_seconds;
    const createdMs = Date.parse(renderJobRow?.created_at || "");
    const settledMs = Date.parse(renderJobRow?.settled_at || "") || Date.now();
    const fallbackGpuSec = Number.isFinite(createdMs) ? Number(Math.max(0, (settledMs - createdMs) / 1000).toFixed(2)) : 0;
    const gpuSeconds = Number.isFinite(Number(rawGpuSec)) && Number(rawGpuSec) > 0 ? Number(rawGpuSec) : fallbackGpuSec;
    const computeUnits = Number(
      statusPayload.actual_cost_units
      ?? renderJobRow?.actual_cost_units
      ?? receiptData?.spend?.data?.spent_units
      ?? 0,
    ) || 0;
    pointsLedger.finalizeUsageCost({
      referenceId: renderId,
      status: statusPayload.status === "completed" ? "completed" : (refundRes?.refunded ? "refunded" : "failed"),
      pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
      provider: "vgpumcp",
      modelName,
      colabAccount: statusPayload.account_label || renderJobRow?.client_account || statusPayload.account || renderJobRow?.account_id || null,
      gpuSeconds,
      computeUnits,
      imageCount: statusPayload.status === "completed" ? 1 : 0,
    });
  }

  function getUserSubscription(user) {
    const wallet = pointsLedger.ensureWallet(user.user_id);
    let sub = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
    if (!sub) {
      const at = now();
      const planId = ["free", "single", "pro", "business"].includes(user.tier) ? user.tier : "free";
      db.prepare("INSERT INTO user_subscriptions (user_id,plan_id,point_balance,status,auto_renew,billing_cycle,updated_at) VALUES (?,?,?,'active',0,'monthly',?)")
        .run(user.user_id, planId, Number(wallet?.balance ?? 0), at);
      sub = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
    } else {
      sub = { ...sub, point_balance: Number(wallet?.balance ?? sub.point_balance ?? 0) };
    }
    return { ...sub, auto_renew: Boolean(sub.auto_renew) };
  }

  function updateUserSubscription(user, payload) {
    const planId = ["free", "single", "pro", "business"].includes(payload.plan_id) ? payload.plan_id : "free";
    const existing = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
    const wallet = pointsLedger.ensureWallet(user.user_id);
    const nextPoints = Number(wallet?.balance ?? existing?.point_balance ?? 0);
    const autoRenew = payload.auto_renew !== undefined ? (payload.auto_renew ? 1 : 0) : (existing?.auto_renew ?? 0);
    const billingCycle = ["monthly", "yearly", "one_time"].includes(payload.billing_cycle) ? payload.billing_cycle : (existing?.billing_cycle || "monthly");
    const at = now();
    db.prepare(`
      INSERT INTO user_subscriptions (user_id,plan_id,point_balance,status,auto_renew,billing_cycle,updated_at)
      VALUES (?,?,?,'active',?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET plan_id=excluded.plan_id,point_balance=excluded.point_balance,auto_renew=excluded.auto_renew,billing_cycle=excluded.billing_cycle,updated_at=excluded.updated_at
    `).run(user.user_id, planId, nextPoints, autoRenew, billingCycle, at);
    db.prepare("UPDATE users SET tier=?,updated_at=? WHERE user_id=?").run(planId, at, user.user_id);
    const updated = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
    const updatedUser = db.prepare("SELECT * FROM users WHERE user_id=?").get(user.user_id);
    return { subscription: { ...updated, auto_renew: Boolean(updated.auto_renew) }, updatedUser };
  }

  function listUserPaymentMethods(user) {
    const methods = db.prepare("SELECT * FROM user_payment_methods WHERE user_id=? ORDER BY is_default DESC, created_at DESC").all(user.user_id)
      .map((m) => ({ ...m, is_default: Boolean(m.is_default) }));
    return { payment_methods: methods, stripe_configured: Boolean(stripeSecretKey) };
  }

  function createUserPaymentMethod(user, payload) {
    const methodType = ["card_summary", "bank_transfer", "company_invoice"].includes(payload.method_type) ? payload.method_type : "bank_transfer";
    const label = String(payload.label || "").trim().slice(0, 80);
    if (!label) fail("請輸入付款方式名稱或備註。", "PAYMENT_METHOD_LABEL_REQUIRED", 400);
    const last4 = payload.last4 ? String(payload.last4).replace(/\D/g, "").slice(-4) : null;
    const bankCode = payload.bank_code ? String(payload.bank_code).trim().slice(0, 12) : null;
    const accountSuffix = payload.account_suffix ? String(payload.account_suffix).replace(/\D/g, "").slice(-5) : null;
    const invoiceTitle = payload.invoice_title ? String(payload.invoice_title).trim().slice(0, 80) : null;
    const taxId = payload.tax_id ? String(payload.tax_id).replace(/\D/g, "").slice(0, 10) : null;
    const billingEmail = payload.billing_email ? String(payload.billing_email).trim().slice(0, 120) : user.email;
    const isDefault = payload.is_default === true ? 1 : 0;
    const methodId = uid("pm");
    const at = now();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (isDefault) db.prepare("UPDATE user_payment_methods SET is_default=0 WHERE user_id=?").run(user.user_id);
      db.prepare(`INSERT INTO user_payment_methods (method_id,user_id,method_type,label,brand,last4,exp_month,exp_year,bank_code,account_suffix,invoice_title,tax_id,billing_email,is_default,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(methodId, user.user_id, methodType, label, payload.brand || null, last4, payload.exp_month ? Number(payload.exp_month) : null, payload.exp_year ? Number(payload.exp_year) : null, bankCode, accountSuffix, invoiceTitle, taxId, billingEmail, isDefault, at, at);
      db.exec("COMMIT");
    } catch (err) { db.exec("ROLLBACK"); throw err; }
    const saved = db.prepare("SELECT * FROM user_payment_methods WHERE method_id=?").get(methodId);
    return { status: "ok", payment_method: { ...saved, is_default: Boolean(saved.is_default) } };
  }

  function deleteUserPaymentMethod(user, methodId) {
    const del = db.prepare("DELETE FROM user_payment_methods WHERE method_id=? AND user_id=?").run(methodId, user.user_id);
    if (!del.changes) fail("找不到此付款方式。", "PAYMENT_METHOD_NOT_FOUND", 404);
    return { status: "ok", deleted: true, method_id: methodId };
  }

  function startPointGrantExpirySweeper() {
    const intervalMs = Math.max(1_000, Number(env.STYLEMATCH_POINT_GRANT_EXPIRY_SWEEP_MS) || 10 * 60_000);
    const sweep = () => {
      try {
        pointsLedger.processDueGrantExpiries({ log: (line) => console.log(line) });
      } catch (error) {
        console.error("[PointGrantExpiry] sweep failed:", error.message);
      }
    };
    sweep();
    const timer = setInterval(sweep, intervalMs);
    timer.unref();
    return timer;
  }

  return {
    stripeSecretKey,
    singleProposalListPriceTwd,
    singleProposalPriceTwd,
    getDownloadEntitlement,
    fulfillCheckoutSession,
    retrieveStripeSession,
    createDownloadCheckout,
    verifyStripeSignature,
    unlockTaskWithPoints,
    spendDirectWithUsageCost,
    settleVideoRenderUsage,
    getUserSubscription,
    updateUserSubscription,
    listUserPaymentMethods,
    createUserPaymentMethod,
    deleteUserPaymentMethod,
    startPointGrantExpirySweeper,
  };
}
