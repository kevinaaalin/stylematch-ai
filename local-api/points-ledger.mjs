import { randomUUID } from "node:crypto";

const DEFAULT_PRICING = Object.freeze({
  ai_txt2img: {
    key: "ai_txt2img",
    cost: 10,
    label: "純文字文生圖 / StyleMix / 參考圖產生",
    unit: "點 / 次",
  },
  ai_img2img: {
    key: "ai_img2img",
    cost: 10,
    label: "參考圖生圖 / 平面圖視覺化",
    unit: "點 / 次",
  },
  ai_restyle: {
    key: "ai_restyle",
    cost: 10,
    label: "實景照片改風格 (Interior Restyle)",
    unit: "點 / 次",
  },
  ai_staging: {
    key: "ai_staging",
    cost: 10,
    label: "空屋虛擬佈置 (Virtual Staging)",
    unit: "點 / 次",
  },
  ai_direction_fill: {
    key: "ai_direction_fill",
    cost: 10,
    label: "補生成四方向參考圖（依生成方向張數計）",
    unit: "點 / 張",
    per_image: true,
  },
  ai_panorama_360: {
    key: "ai_panorama_360",
    cost: 15,
    label: "360° 環景草案拼接與高解析解鎖",
    unit: "點 / 次",
  },
  proposal_draft: {
    key: "proposal_draft",
    cost: 30,
    label: "設計提案草稿",
    unit: "點 / 次",
  },
});

const PRICING_ENV_KEYS = Object.freeze({
  ai_txt2img: "STYLEMATCH_PRICE_AI_TXT2IMG",
  ai_img2img: "STYLEMATCH_PRICE_AI_IMG2IMG",
  ai_restyle: "STYLEMATCH_PRICE_AI_RESTYLE",
  ai_staging: "STYLEMATCH_PRICE_AI_STAGING",
  ai_direction_fill: "STYLEMATCH_PRICE_AI_DIRECTION_FILL",
  ai_panorama_360: "STYLEMATCH_PRICE_AI_PANORAMA_360",
  proposal_draft: "STYLEMATCH_POINTS_COST_PROPOSAL_DRAFT",
});

const DIRECT_SPEND_FEATURES = new Set(["proposal_draft"]);

const VALID_MEMBER_TIERS = new Set([
  "free",
  "single",
  "pro",
  "business",
  "headquarter",
  "dealer",
  "certified_member",
]);

function ledgerError(message, code, status = 400, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  err.details = details;
  return err;
}

function parseAdminEmails(raw = process.env.STYLEMATCH_ADMIN_EMAILS || "") {
  return new Set(
    String(raw)
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

function parseNonNegativeInt(raw, fallback = 0) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}

function parseNonNegativeFloat(raw, fallback = 0) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

function normalizeIp(ip) {
  const clean = String(ip || "").trim().replace(/^::ffff:/i, "").trim();
  return clean || "unknown";
}

function sanitizeUserAgent(userAgent) {
  const clean = String(userAgent || "").trim().slice(0, 256);
  return clean || null;
}

function resolvePricingCatalog(env = process.env) {
  const catalog = {};
  for (const [key, base] of Object.entries(DEFAULT_PRICING)) {
    const envVar = PRICING_ENV_KEYS[key];
    const override = envVar ? env[envVar] : undefined;
    const cost = override !== undefined && override !== ""
      ? parseNonNegativeInt(override, base.cost)
      : base.cost;
    catalog[key] = { ...base, cost };
  }
  return catalog;
}

function ensureColumn(db, table, name, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((col) => col.name === name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

/**
 * Create the SQLite-backed member point wallet, admin top-up, and feature consumption ledger.
 */
export function createPointsLedger(db, options = {}) {
  const env = options.env || process.env;
  const now = options.now || (() => new Date().toISOString());
  const uid = options.uid || ((prefix) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`);

  const adminEmails = parseAdminEmails(options.adminEmails ?? env.STYLEMATCH_ADMIN_EMAILS);
  const signupBonusPoints = parseNonNegativeInt(
    options.signupBonusPoints ?? env.STYLEMATCH_SIGNUP_BONUS_POINTS,
    0
  );
  const firstLoginBonusPoints = parseNonNegativeInt(
    options.firstLoginBonusPoints ?? env.STYLEMATCH_FIRST_LOGIN_BONUS_POINTS,
    100
  );
  const firstLoginBonusStart = String(
    options.firstLoginBonusStart ?? env.STYLEMATCH_FIRST_LOGIN_BONUS_START ?? ""
  ).trim();
  const firstLoginBonusEnd = String(
    options.firstLoginBonusEnd ?? env.STYLEMATCH_FIRST_LOGIN_BONUS_END ?? ""
  ).trim() || "2026-12-31T23:59:59+08:00";
  const firstLoginBonusIpCap = parseNonNegativeInt(
    options.firstLoginBonusIpCap ?? env.STYLEMATCH_FIRST_LOGIN_BONUS_IP_CAP,
    3
  );
  const multiAccountWarnThreshold = Math.max(
    1,
    parseNonNegativeInt(
      options.multiAccountWarnThreshold ?? env.STYLEMATCH_IP_MULTI_ACCOUNT_WARN_THRESHOLD,
      2
    )
  );
  const distinctAccounts24hMax = parseNonNegativeInt(
    options.distinctAccounts24hMax ?? env.STYLEMATCH_IP_DISTINCT_ACCOUNTS_24H_MAX,
    0
  );
  const costRates = Object.freeze({
    usd_per_compute_unit: parseNonNegativeFloat(
      options.costUsdPerComputeUnit ?? env.STYLEMATCH_COST_USD_PER_COMPUTE_UNIT,
      0.10
    ),
    usd_per_gpu_minute: parseNonNegativeFloat(
      options.costUsdPerGpuMinute ?? env.STYLEMATCH_COST_USD_PER_GPU_MINUTE,
      0.02
    ),
    usd_per_1k_input_tokens: parseNonNegativeFloat(
      options.costUsdPer1kInputTokens ?? env.STYLEMATCH_COST_USD_PER_1K_INPUT_TOKENS,
      0.0005
    ),
    usd_per_1k_output_tokens: parseNonNegativeFloat(
      options.costUsdPer1kOutputTokens ?? env.STYLEMATCH_COST_USD_PER_1K_OUTPUT_TOKENS,
      0.0015
    ),
    usd_to_twd: parseNonNegativeFloat(
      options.usdToTwd ?? env.STYLEMATCH_USD_TO_TWD,
      32.5
    ),
  });
  const enforced = options.enforced !== undefined
    ? Boolean(options.enforced)
    : String(env.STYLEMATCH_POINTS_ENFORCED ?? "true").trim().toLowerCase() !== "false";
  const pricing = resolvePricingCatalog(env);

  // Idempotent SQLite migrations
  ensureColumn(db, "users", "is_admin", "INTEGER NOT NULL DEFAULT 0");

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_point_wallets (
      user_id TEXT PRIMARY KEY,
      balance INTEGER NOT NULL DEFAULT 0,
      total_topped_up INTEGER NOT NULL DEFAULT 0,
      total_spent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_point_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tx_id TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      tx_type TEXT NOT NULL,
      feature_key TEXT,
      reference_id TEXT,
      note TEXT,
      operator_user_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_point_tx_user_created ON user_point_transactions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_point_tx_ref_type ON user_point_transactions(reference_id, tx_type);

    CREATE TABLE IF NOT EXISTS usage_cost_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tx_id INTEGER,
      user_id TEXT NOT NULL,
      email TEXT,
      feature_key TEXT NOT NULL,
      reference_id TEXT NOT NULL UNIQUE,
      points_charged INTEGER NOT NULL DEFAULT 0,
      points_refunded INTEGER NOT NULL DEFAULT 0,
      net_points INTEGER NOT NULL DEFAULT 0,
      provider TEXT,
      model_name TEXT,
      colab_account TEXT,
      gpu_seconds REAL NOT NULL DEFAULT 0,
      compute_units REAL NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      image_count INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      estimated_cost_twd REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_usage_cost_user_created ON usage_cost_records(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_usage_cost_feature_created ON usage_cost_records(feature_key, created_at DESC);

    CREATE TABLE IF NOT EXISTS auth_ip_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip_address TEXT NOT NULL,
      user_id TEXT,
      email TEXT,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ok',
      user_agent TEXT,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ip_audit_ip_created ON auth_ip_audit_logs(ip_address, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ip_audit_user_created ON auth_ip_audit_logs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ip_audit_event_created ON auth_ip_audit_logs(event_type, created_at DESC);

    CREATE TABLE IF NOT EXISTS point_grant_expiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      source_tx_id TEXT NOT NULL UNIQUE,
      granted_points INTEGER NOT NULL,
      granted_tier TEXT,
      expires_at TEXT NOT NULL,
      revert_tier_to TEXT,
      revert_plan_id_to TEXT,
      status TEXT NOT NULL DEFAULT 'scheduled',
      expired_at TEXT,
      clawback_points INTEGER NOT NULL DEFAULT 0,
      clawback_tx_id TEXT,
      reverted_tier INTEGER NOT NULL DEFAULT 0,
      outcome_note TEXT,
      note TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_point_grant_expiries_status ON point_grant_expiries(status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_point_grant_expiries_user ON point_grant_expiries(user_id, status);
  `);

  function runImmediateTx(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* ignore rollback error */ }
      throw error;
    }
  }

  function isAdminUser(userRow) {
    if (!userRow) return false;
    if (Number(userRow.is_admin) === 1) return true;
    if (userRow.tier === "headquarter") return true;
    const email = String(userRow.email || "").trim().toLowerCase();
    return Boolean(email && adminEmails.has(email));
  }

  function syncEnvAdminFlag(userOrId) {
    if (!userOrId) return null;
    const userRow = typeof userOrId === "string"
      ? db.prepare("SELECT * FROM users WHERE user_id = ?").get(userOrId)
      : userOrId;
    if (!userRow) return null;
    const email = String(userRow.email || "").trim().toLowerCase();
    if (email && adminEmails.has(email) && Number(userRow.is_admin) !== 1) {
      db.prepare("UPDATE users SET is_admin = 1, updated_at = ? WHERE user_id = ?")
        .run(now(), userRow.user_id);
      return db.prepare("SELECT * FROM users WHERE user_id = ?").get(userRow.user_id);
    }
    return userRow;
  }

  function syncEnvAdminsOnStartup() {
    if (adminEmails.size === 0) return;
    const rows = db.prepare("SELECT user_id, email, is_admin FROM users WHERE is_admin != 1").all();
    const at = now();
    for (const row of rows) {
      const email = String(row.email || "").trim().toLowerCase();
      if (email && adminEmails.has(email)) {
        db.prepare("UPDATE users SET is_admin = 1, updated_at = ? WHERE user_id = ?").run(at, row.user_id);
      }
    }
  }

  syncEnvAdminsOnStartup();

  function syncSubscriptionBalance(userId, nextBalance, at) {
    const sub = db.prepare("SELECT user_id FROM user_subscriptions WHERE user_id = ?").get(userId);
    if (sub) {
      db.prepare("UPDATE user_subscriptions SET point_balance = ?, updated_at = ? WHERE user_id = ?")
        .run(nextBalance, at, userId);
    }
  }

  function ensureWalletUnlocked(userId) {
    let wallet = db.prepare("SELECT * FROM user_point_wallets WHERE user_id = ?").get(userId);
    if (wallet) return wallet;
    const at = now();
    const initial = signupBonusPoints > 0 ? signupBonusPoints : 0;
    const insertRes = db.prepare(`
      INSERT OR IGNORE INTO user_point_wallets (user_id, balance, total_topped_up, total_spent, updated_at)
      VALUES (?, ?, ?, 0, ?)
    `).run(userId, initial, initial, at);
    if (Number(insertRes.changes) === 1 && initial > 0) {
      db.prepare(`
        INSERT INTO user_point_transactions
          (tx_id, user_id, delta, balance_after, tx_type, feature_key, reference_id, note, operator_user_id, created_at)
        VALUES (?, ?, ?, ?, 'signup_bonus', NULL, ?, ?, NULL, ?)
      `).run(uid("ptx"), userId, initial, initial, `signup:${userId}`, "新會員註冊贈送點數", at);
      syncSubscriptionBalance(userId, initial, at);
    }
    wallet = db.prepare("SELECT * FROM user_point_wallets WHERE user_id = ?").get(userId);
    return wallet;
  }

  function ensureWallet(userId) {
    if (!userId) return null;
    const existing = db.prepare("SELECT * FROM user_point_wallets WHERE user_id = ?").get(userId);
    if (existing) return existing;
    return runImmediateTx(() => ensureWalletUnlocked(userId));
  }

  function getBalance(userId) {
    const wallet = ensureWallet(userId);
    return Number(wallet?.balance ?? 0);
  }

  function getPricingCatalog() {
    return Object.fromEntries(
      Object.entries(pricing).map(([key, item]) => [key, { ...item }])
    );
  }

  function getUserTransactions(userId, limit = 50) {
    const bounded = Math.min(200, Math.max(1, Math.floor(Number(limit) || 50)));
    return db.prepare(`
      SELECT
        t.*,
        op.email AS operator_email,
        op.name AS operator_name
      FROM user_point_transactions t
      LEFT JOIN users op ON op.user_id = t.operator_user_id
      WHERE t.user_id = ?
      ORDER BY t.id DESC
      LIMIT ?
    `).all(userId, bounded);
  }

  function getUserPointsSummary(userId, limit = 50) {
    const wallet = ensureWallet(userId);
    const transactions = getUserTransactions(userId, limit);
    return {
      wallet: {
        user_id: wallet.user_id,
        balance: Number(wallet.balance || 0),
        total_topped_up: Number(wallet.total_topped_up || 0),
        total_spent: Number(wallet.total_spent || 0),
        updated_at: wallet.updated_at,
      },
      pricing: getPricingCatalog(),
      enforced,
      signup_bonus_points: signupBonusPoints,
      expiring_points: getExpiringPoints(userId),
      transactions,
    };
  }

  function topupOrAdjust({ targetUserId, amount, note = "", operatorUserId = null }) {
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount === 0) {
      throw ledgerError("點數異動值必須為非零整數。", "INVALID_POINTS_AMOUNT", 400);
    }
    const cleanNote = String(note || "").trim().slice(0, 240)
      || (amount > 0 ? "管理員手動儲值" : "管理員手動扣除調整");
    const txType = amount > 0 ? "admin_topup" : "admin_adjust";

    return runImmediateTx(() => {
      const targetUser = db.prepare("SELECT user_id, email, name, tier, is_admin FROM users WHERE user_id = ?").get(targetUserId);
      if (!targetUser) {
        throw ledgerError("找不到指定的會員帳號。", "MEMBER_NOT_FOUND", 404);
      }
      const wallet = ensureWalletUnlocked(targetUserId);
      const currentBalance = Number(wallet.balance || 0);
      const nextBalance = currentBalance + amount;
      if (nextBalance < 0) {
        throw ledgerError(
          `點數不足以扣除 ${Math.abs(amount)} 點（目前餘額 ${currentBalance} 點）。`,
          "INSUFFICIENT_POINTS_FOR_DEDUCTION",
          400,
          { balance: currentBalance, requested_delta: amount }
        );
      }
      const at = now();
      const addedTopup = amount > 0 ? amount : 0;
      db.prepare(`
        UPDATE user_point_wallets
        SET balance = ?, total_topped_up = total_topped_up + ?, updated_at = ?
        WHERE user_id = ?
      `).run(nextBalance, addedTopup, at, targetUserId);
      syncSubscriptionBalance(targetUserId, nextBalance, at);

      const txId = uid("ptx");
      db.prepare(`
        INSERT INTO user_point_transactions
          (tx_id, user_id, delta, balance_after, tx_type, feature_key, reference_id, note, operator_user_id, created_at)
        VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
      `).run(txId, targetUserId, amount, nextBalance, txType, cleanNote, operatorUserId, at);

      const updatedWallet = db.prepare("SELECT * FROM user_point_wallets WHERE user_id = ?").get(targetUserId);
      const txRow = db.prepare("SELECT * FROM user_point_transactions WHERE tx_id = ?").get(txId);
      return {
        user_id: targetUserId,
        email: targetUser.email,
        name: targetUser.name || "",
        wallet: {
          balance: Number(updatedWallet.balance),
          total_topped_up: Number(updatedWallet.total_topped_up),
          total_spent: Number(updatedWallet.total_spent),
          updated_at: updatedWallet.updated_at,
        },
        transaction: txRow,
      };
    });
  }

  function topupByEmail({ email, amount, note = "", operatorUserId = null }) {
    const normalized = String(email || "").trim().toLowerCase();
    if (!normalized) {
      throw ledgerError("請輸入會員 Email。", "EMAIL_REQUIRED", 400);
    }
    const target = db.prepare("SELECT user_id FROM users WHERE LOWER(email) = ?").get(normalized);
    if (!target) {
      throw ledgerError(`找不到信箱 ${normalized} 對應的會員帳號。`, "MEMBER_NOT_FOUND", 404);
    }
    return topupOrAdjust({ targetUserId: target.user_id, amount, note, operatorUserId });
  }

  function spendForFeature({ userId, featureKey, referenceId, note = "", units = 1 }) {
    const spec = pricing[featureKey];
    if (!spec) {
      throw ledgerError(`未知的點數計費項目: ${featureKey}`, "UNKNOWN_POINT_FEATURE", 400);
    }
    const quantity = Number.isInteger(units) && units >= 1 ? units : 1;
    const cost = spec.cost * quantity;
    const cleanNote = String(note || "").trim().slice(0, 240) || spec.label;

    return runImmediateTx(() => {
      const existing = referenceId
        ? db.prepare(`
            SELECT * FROM user_point_transactions
            WHERE reference_id = ? AND tx_type = 'feature_spend' AND user_id = ?
            ORDER BY id DESC LIMIT 1
          `).get(referenceId, userId)
        : null;
      const wallet = ensureWalletUnlocked(userId);
      if (existing) {
        return {
          already_charged: true,
          charged: Math.abs(Number(existing.delta || 0)),
          balance_after: Number(wallet.balance || 0),
          feature_key: featureKey,
          tx: existing,
        };
      }
      if (cost <= 0) {
        return {
          already_charged: false,
          charged: 0,
          balance_after: Number(wallet.balance || 0),
          feature_key: featureKey,
          tx: null,
        };
      }
      const currentBalance = Number(wallet.balance || 0);
      if (currentBalance < cost) {
        throw ledgerError(
          `點數餘額不足（本次需 ${cost} 點，目前餘額 ${currentBalance} 點），請聯繫管理員儲值點數。`,
          "INSUFFICIENT_POINTS",
          402,
          {
            required_points: cost,
            balance: currentBalance,
            feature_key: featureKey,
            feature_label: spec.label,
          }
        );
      }
      const nextBalance = currentBalance - cost;
      const at = now();
      db.prepare(`
        UPDATE user_point_wallets
        SET balance = ?, total_spent = total_spent + ?, updated_at = ?
        WHERE user_id = ?
      `).run(nextBalance, cost, at, userId);
      syncSubscriptionBalance(userId, nextBalance, at);

      const txId = uid("ptx");
      db.prepare(`
        INSERT INTO user_point_transactions
          (tx_id, user_id, delta, balance_after, tx_type, feature_key, reference_id, note, operator_user_id, created_at)
        VALUES (?, ?, ?, ?, 'feature_spend', ?, ?, ?, NULL, ?)
      `).run(txId, userId, -cost, nextBalance, featureKey, referenceId || null, cleanNote, at);

      const txRow = db.prepare("SELECT * FROM user_point_transactions WHERE tx_id = ?").get(txId);
      return {
        already_charged: false,
        charged: cost,
        balance_after: nextBalance,
        feature_key: featureKey,
        tx: txRow,
      };
    });
  }

  function spendDirect({ userId, featureKey, referenceId = "", note = "" }) {
    const normalizedKey = String(featureKey || "").trim();
    if (!DIRECT_SPEND_FEATURES.has(normalizedKey) || !pricing[normalizedKey]) {
      throw ledgerError(`不支援的直接扣點項目: ${featureKey}`, "INVALID_FEATURE_KEY", 400);
    }
    const spec = pricing[normalizedKey];
    const cost = spec.cost;
    const cleanRef = String(referenceId || "").trim() || null;
    const cleanNote = String(note || "").trim().slice(0, 240) || spec.label;

    return runImmediateTx(() => {
      const existing = cleanRef
        ? db.prepare(`
            SELECT * FROM user_point_transactions
            WHERE user_id = ? AND reference_id = ? AND tx_type = 'spend'
            ORDER BY id DESC LIMIT 1
          `).get(userId, cleanRef)
        : null;
      const wallet = ensureWalletUnlocked(userId);
      if (existing) {
        return {
          ok: true,
          already_charged: true,
          feature_key: normalizedKey,
          cost: Math.abs(Number(existing.delta || 0)),
          points_balance: Number(wallet.balance || 0),
          transaction: existing,
        };
      }
      if (!enforced || cost <= 0) {
        return {
          ok: true,
          already_charged: false,
          feature_key: normalizedKey,
          cost: 0,
          points_balance: Number(wallet.balance || 0),
          transaction: null,
        };
      }
      const currentBalance = Number(wallet.balance || 0);
      if (currentBalance < cost) {
        throw ledgerError(
          `點數餘額不足（本次需 ${cost} 點，目前餘額 ${currentBalance} 點），請聯繫管理員儲值點數。`,
          "INSUFFICIENT_POINTS",
          402,
          {
            required_points: cost,
            current_balance: currentBalance,
            balance: currentBalance,
            feature_key: normalizedKey,
            feature_label: spec.label,
          }
        );
      }
      const nextBalance = currentBalance - cost;
      const at = now();
      db.prepare(`
        UPDATE user_point_wallets
        SET balance = ?, total_spent = total_spent + ?, updated_at = ?
        WHERE user_id = ?
      `).run(nextBalance, cost, at, userId);
      syncSubscriptionBalance(userId, nextBalance, at);

      const txId = uid("ptx");
      db.prepare(`
        INSERT INTO user_point_transactions
          (tx_id, user_id, delta, balance_after, tx_type, feature_key, reference_id, note, operator_user_id, created_at)
        VALUES (?, ?, ?, ?, 'spend', ?, ?, ?, NULL, ?)
      `).run(txId, userId, -cost, nextBalance, normalizedKey, cleanRef, cleanNote, at);

      const txRow = db.prepare("SELECT * FROM user_point_transactions WHERE tx_id = ?").get(txId);
      return {
        ok: true,
        already_charged: false,
        feature_key: normalizedKey,
        cost,
        points_balance: nextBalance,
        transaction: txRow,
      };
    });
  }

  function refundFeature({ userId = null, referenceId, reason = "" }) {
    if (!referenceId) return { refunded: false, reason: "missing_reference_id" };
    return runImmediateTx(() => {
      const spendTx = userId
        ? db.prepare(`
            SELECT * FROM user_point_transactions
            WHERE reference_id = ? AND tx_type = 'feature_spend' AND user_id = ?
            ORDER BY id ASC LIMIT 1
          `).get(referenceId, userId)
        : db.prepare(`
            SELECT * FROM user_point_transactions
            WHERE reference_id = ? AND tx_type = 'feature_spend'
            ORDER BY id ASC LIMIT 1
          `).get(referenceId);
      if (!spendTx) {
        return { refunded: false, reason: "no_spend_record" };
      }

      const existingRefund = db.prepare(`
        SELECT * FROM user_point_transactions
        WHERE reference_id = ? AND tx_type = 'feature_refund'
        ORDER BY id ASC LIMIT 1
      `).get(referenceId);
      if (existingRefund) {
        return { refunded: false, already_refunded: true, tx: existingRefund };
      }

      const targetUserId = spendTx.user_id;
      const refundAmount = Math.abs(Number(spendTx.delta || 0));
      if (refundAmount <= 0) {
        return { refunded: false, reason: "zero_spend" };
      }

      const wallet = ensureWalletUnlocked(targetUserId);
      const nextBalance = Number(wallet.balance || 0) + refundAmount;
      const at = now();
      db.prepare(`
        UPDATE user_point_wallets
        SET balance = ?, total_spent = MAX(0, total_spent - ?), updated_at = ?
        WHERE user_id = ?
      `).run(nextBalance, refundAmount, at, targetUserId);
      syncSubscriptionBalance(targetUserId, nextBalance, at);

      const txId = uid("ptx");
      const cleanNote = String(reason || "").trim().slice(0, 240) || "AI 任務未完成自動退回點數";
      db.prepare(`
        INSERT INTO user_point_transactions
          (tx_id, user_id, delta, balance_after, tx_type, feature_key, reference_id, note, operator_user_id, created_at)
        VALUES (?, ?, ?, ?, 'feature_refund', ?, ?, ?, NULL, ?)
      `).run(txId, targetUserId, refundAmount, nextBalance, spendTx.feature_key, referenceId, cleanNote, at);

      const txRow = db.prepare("SELECT * FROM user_point_transactions WHERE tx_id = ?").get(txId);
      return {
        refunded: true,
        already_refunded: false,
        amount: refundAmount,
        balance_after: nextBalance,
        feature_key: spendTx.feature_key,
        tx: txRow,
      };
    });
  }

  function hasFeatureSpendForReference(referenceId, featureKey = null) {
    if (!referenceId) return false;
    const row = featureKey
      ? db.prepare(`
          SELECT 1 FROM user_point_transactions
          WHERE reference_id = ? AND tx_type = 'feature_spend' AND feature_key = ?
          LIMIT 1
        `).get(referenceId, featureKey)
      : db.prepare(`
          SELECT 1 FROM user_point_transactions
          WHERE reference_id = ? AND tx_type = 'feature_spend'
          LIMIT 1
        `).get(referenceId);
    return Boolean(row);
  }

  function isBonusWindowActive(atIso = now()) {
    if (firstLoginBonusPoints <= 0) return false;
    const atMs = Date.parse(atIso);
    const currentMs = Number.isFinite(atMs) ? atMs : Date.now();
    if (firstLoginBonusStart) {
      const startMs = Date.parse(firstLoginBonusStart);
      if (Number.isFinite(startMs) && currentMs < startMs) return false;
    }
    if (firstLoginBonusEnd) {
      const endMs = Date.parse(firstLoginBonusEnd);
      if (Number.isFinite(endMs) && currentMs > endMs) return false;
    }
    return true;
  }

  function getFirstLoginBonusConfig(atIso = now()) {
    return {
      points: firstLoginBonusPoints,
      start_at: firstLoginBonusStart || null,
      end_at: firstLoginBonusEnd,
      active: isBonusWindowActive(atIso),
      ip_cap: firstLoginBonusIpCap,
    };
  }

  function recordIpAuditEvent({ ip = "", userId = null, email = "", eventType, status = "ok", userAgent = "", note = "", at = null }) {
    const cleanIp = normalizeIp(ip);
    const cleanEmail = String(email || "").trim().toLowerCase() || null;
    const cleanUa = sanitizeUserAgent(userAgent);
    const cleanNote = String(note || "").trim().slice(0, 240) || null;
    const createdAt = at || now();
    db.prepare(`
      INSERT INTO auth_ip_audit_logs (ip_address, user_id, email, event_type, status, user_agent, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(cleanIp, userId || null, cleanEmail, String(eventType || "auth"), status || "ok", cleanUa, cleanNote, createdAt);
  }

  function enforceIp24hAccountLimit({ ip = "", userId = null, email = "", eventType = "auth", userAgent = "", at = null }) {
    if (distinctAccounts24hMax <= 0) return { allowed: true };
    const cleanIp = normalizeIp(ip);
    if (!cleanIp || cleanIp === "unknown") return { allowed: true };
    const ts = at || now();
    const baseMs = Date.parse(ts);
    const cutoffIso = new Date((Number.isFinite(baseMs) ? baseMs : Date.now()) - 24 * 3600_000).toISOString();
    const rows = db.prepare(`
      SELECT DISTINCT user_id
      FROM auth_ip_audit_logs
      WHERE ip_address = ? AND created_at >= ? AND user_id IS NOT NULL AND status = 'ok'
    `).all(cleanIp, cutoffIso);
    const knownUsers = new Set(rows.map((r) => r.user_id));
    if (userId && knownUsers.has(userId)) {
      return { allowed: true };
    }
    if (knownUsers.size >= distinctAccounts24hMax) {
      recordIpAuditEvent({
        ip: cleanIp,
        userId: userId || null,
        email,
        eventType,
        status: "blocked",
        userAgent,
        note: `24h 同 IP 帳號數已達上限 (${knownUsers.size}/${distinctAccounts24hMax})`,
        at: ts,
      });
      throw ledgerError(
        "同來源 IP 在 24 小時內登入或註冊帳號數已達上限，請稍後再試或聯繫管理員。",
        "IP_ACCOUNT_LIMIT_REACHED",
        429,
        {
          ip_address: cleanIp,
          distinct_accounts_24h: knownUsers.size,
          cap: distinctAccounts24hMax,
        }
      );
    }
    return { allowed: true };
  }

  function maybeGrantFirstLoginBonus({ userId, email = "", ip = "", userAgent = "", loginMethod = "", now: nowOverride = null }) {
    if (!userId) return { awarded: 0, status: "inactive", message: "" };
    const at = typeof nowOverride === "function" ? nowOverride() : (nowOverride || now());
    if (!isBonusWindowActive(at)) {
      return { awarded: 0, status: "inactive", message: "" };
    }

    const cleanIp = normalizeIp(ip);
    const cleanEmail = String(email || "").trim().toLowerCase() || null;
    const cleanUa = sanitizeUserAgent(userAgent);

    // Atomic promotion grant; never mutates users.is_admin, tier, or role.
    return runImmediateTx(() => {
      const existingBonus = db.prepare(`
        SELECT tx_id, delta, balance_after
        FROM user_point_transactions
        WHERE user_id = ? AND tx_type = 'first_login_bonus'
        ORDER BY id ASC LIMIT 1
      `).get(userId);
      const wallet = ensureWalletUnlocked(userId);
      if (existingBonus) {
        return {
          awarded: 0,
          status: "already_claimed",
          message: "",
          balance_after: Number(wallet.balance || 0),
        };
      }

      if (cleanIp && cleanIp !== "unknown" && firstLoginBonusIpCap > 0) {
        const capRow = db.prepare(`
          SELECT COUNT(DISTINCT user_id) AS cnt
          FROM auth_ip_audit_logs
          WHERE event_type = 'first_login_bonus_granted'
            AND ip_address = ?
            AND user_id IS NOT NULL
        `).get(cleanIp);
        const grantedCount = Number(capRow?.cnt || 0);
        if (grantedCount >= firstLoginBonusIpCap) {
          db.prepare(`
            INSERT INTO auth_ip_audit_logs (ip_address, user_id, email, event_type, status, user_agent, note, created_at)
            VALUES (?, ?, ?, 'first_login_bonus_blocked_ip_cap', 'blocked', ?, ?, ?)
          `).run(
            cleanIp,
            userId,
            cleanEmail,
            cleanUa,
            `同 IP 已達首次贈點上限 (${grantedCount}/${firstLoginBonusIpCap})，需管理員人工審核`,
            at
          );
          return {
            awarded: 0,
            status: "blocked_ip_cap",
            message: "同來源 IP 已達測試期自動贈點上限，請聯繫管理員人工加點。",
          };
        }
      }

      const currentBalance = Number(wallet.balance || 0);
      const nextBalance = currentBalance + firstLoginBonusPoints;
      db.prepare(`
        UPDATE user_point_wallets
        SET balance = ?, total_topped_up = total_topped_up + ?, updated_at = ?
        WHERE user_id = ?
      `).run(nextBalance, firstLoginBonusPoints, at, userId);
      syncSubscriptionBalance(userId, nextBalance, at);

      const txId = uid("ptx");
      db.prepare(`
        INSERT INTO user_point_transactions
          (tx_id, user_id, delta, balance_after, tx_type, feature_key, reference_id, note, operator_user_id, created_at)
        VALUES (?, ?, ?, ?, 'first_login_bonus', NULL, ?, ?, NULL, ?)
      `).run(
        txId,
        userId,
        firstLoginBonusPoints,
        nextBalance,
        `promo_eoy_first_login:${userId}`,
        `年底測試期首次登入贈送 ${firstLoginBonusPoints} 點（期限至 2026-12-31）`,
        at
      );

      db.prepare(`
        INSERT INTO auth_ip_audit_logs (ip_address, user_id, email, event_type, status, user_agent, note, created_at)
        VALUES (?, ?, ?, 'first_login_bonus_granted', 'ok', ?, ?, ?)
      `).run(
        cleanIp,
        userId,
        cleanEmail,
        cleanUa,
        loginMethod ? `method=${loginMethod}; points=${firstLoginBonusPoints}` : `points=${firstLoginBonusPoints}`,
        at
      );

      return {
        awarded: firstLoginBonusPoints,
        status: "granted",
        message: `年底測試期首次登入贈送 ${firstLoginBonusPoints} 點已入帳！`,
        balance_after: nextBalance,
      };
    });
  }

  function computeEstimatedCost({ computeUnits = 0, gpuSeconds = 0, inputTokens = 0, outputTokens = 0 }) {
    const cu = Math.max(0, Number(computeUnits) || 0);
    const gpuSec = Math.max(0, Number(gpuSeconds) || 0);
    const inTok = Math.max(0, Math.floor(Number(inputTokens) || 0));
    const outTok = Math.max(0, Math.floor(Number(outputTokens) || 0));
    const computeUsd = cu > 0
      ? cu * costRates.usd_per_compute_unit
      : (gpuSec > 0 ? (gpuSec / 60) * costRates.usd_per_gpu_minute : 0);
    const tokenUsd = (inTok / 1000) * costRates.usd_per_1k_input_tokens
      + (outTok / 1000) * costRates.usd_per_1k_output_tokens;
    const estimatedCostUsd = Number((computeUsd + tokenUsd).toFixed(6));
    const estimatedCostTwd = Number((estimatedCostUsd * costRates.usd_to_twd).toFixed(4));
    return {
      estimated_cost_usd: estimatedCostUsd,
      estimated_cost_twd: estimatedCostTwd,
    };
  }

  function recordUsageCostStart({
    txId = null,
    userId,
    email = null,
    featureKey,
    referenceId,
    pointsCharged = 0,
    provider = null,
    modelName = null,
    colabAccount = null,
    metadata = {},
  }) {
    if (!referenceId || !userId || !featureKey) return null;
    const at = now();
    const charged = Math.max(0, Math.floor(Number(pointsCharged) || 0));
    const userRow = !email ? db.prepare("SELECT email FROM users WHERE user_id = ?").get(userId) : null;
    const cleanEmail = String(email || userRow?.email || "").trim().toLowerCase() || null;
    const numericTxId = Number.isInteger(txId) ? txId : (Number.isFinite(Number(txId)) && txId !== null ? Number(txId) : null);
    const cleanMeta = JSON.stringify(metadata && typeof metadata === "object" ? metadata : {});
    db.prepare(`
      INSERT INTO usage_cost_records (
        tx_id, user_id, email, feature_key, reference_id,
        points_charged, points_refunded, net_points,
        provider, model_name, colab_account,
        gpu_seconds, compute_units, input_tokens, output_tokens, total_tokens, image_count,
        estimated_cost_usd, estimated_cost_twd, status, metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 'pending', ?, ?, ?)
      ON CONFLICT(reference_id) DO UPDATE SET
        tx_id = COALESCE(excluded.tx_id, usage_cost_records.tx_id),
        provider = COALESCE(excluded.provider, usage_cost_records.provider),
        model_name = COALESCE(excluded.model_name, usage_cost_records.model_name),
        colab_account = COALESCE(excluded.colab_account, usage_cost_records.colab_account),
        updated_at = excluded.updated_at
    `).run(
      numericTxId,
      String(userId),
      cleanEmail,
      String(featureKey),
      String(referenceId),
      charged,
      charged,
      provider || null,
      modelName || null,
      colabAccount || null,
      cleanMeta,
      at,
      at
    );
    return db.prepare("SELECT * FROM usage_cost_records WHERE reference_id = ?").get(String(referenceId));
  }

  function finalizeUsageCost({
    referenceId,
    status = "completed",
    pointsRefunded = 0,
    provider = null,
    modelName = null,
    colabAccount = null,
    gpuSeconds = 0,
    computeUnits = 0,
    inputTokens = 0,
    outputTokens = 0,
    totalTokens = null,
    imageCount = 0,
    metadata = null,
  }) {
    if (!referenceId) return null;
    const existing = db.prepare("SELECT * FROM usage_cost_records WHERE reference_id = ?").get(String(referenceId));
    if (!existing) return null;
    if (existing.status === "completed" || existing.status === "refunded") {
      return existing;
    }
    if (existing.status === "failed" && status === "failed") {
      return existing;
    }
    const at = now();
    const charged = Number(existing.points_charged || 0);
    const refunded = Math.max(Number(existing.points_refunded || 0), Math.max(0, Math.floor(Number(pointsRefunded) || 0)));
    const netPoints = Math.max(0, charged - refunded);
    const nextProvider = provider || existing.provider || null;
    const nextModel = modelName || existing.model_name || null;
    const nextColab = colabAccount || existing.colab_account || null;
    const gpuSec = Math.max(0, Number(gpuSeconds) || 0);
    const cu = Math.max(0, Number(computeUnits) || 0);
    const inTok = Math.max(0, Math.floor(Number(inputTokens) || 0));
    const outTok = Math.max(0, Math.floor(Number(outputTokens) || 0));
    const totTok = totalTokens !== null && totalTokens !== undefined
      ? Math.max(0, Math.floor(Number(totalTokens) || 0))
      : (inTok + outTok);
    const imgs = Math.max(0, Math.floor(Number(imageCount) || 0));
    const { estimated_cost_usd, estimated_cost_twd } = computeEstimatedCost({
      computeUnits: cu,
      gpuSeconds: gpuSec,
      inputTokens: inTok,
      outputTokens: outTok,
    });
    let mergedMeta = existing.metadata_json || "{}";
    if (metadata && typeof metadata === "object") {
      try {
        const prev = JSON.parse(existing.metadata_json || "{}");
        mergedMeta = JSON.stringify({ ...prev, ...metadata });
      } catch {
        mergedMeta = JSON.stringify(metadata);
      }
    }
    db.prepare(`
      UPDATE usage_cost_records
      SET
        points_refunded = ?,
        net_points = ?,
        provider = ?,
        model_name = ?,
        colab_account = ?,
        gpu_seconds = ?,
        compute_units = ?,
        input_tokens = ?,
        output_tokens = ?,
        total_tokens = ?,
        image_count = ?,
        estimated_cost_usd = ?,
        estimated_cost_twd = ?,
        status = ?,
        metadata_json = ?,
        updated_at = ?
      WHERE reference_id = ?
    `).run(
      refunded,
      netPoints,
      nextProvider,
      nextModel,
      nextColab,
      gpuSec,
      cu,
      inTok,
      outTok,
      totTok,
      imgs,
      estimated_cost_usd,
      estimated_cost_twd,
      status || "completed",
      mergedMeta,
      at,
      String(referenceId)
    );
    return db.prepare("SELECT * FROM usage_cost_records WHERE reference_id = ?").get(String(referenceId));
  }

  function listUsageCosts({ limit = 100, userId = "", featureKey = "" } = {}) {
    const bounded = Math.min(500, Math.max(1, Math.floor(Number(limit) || 100)));
    const conditions = [];
    const params = [];
    if (userId) {
      conditions.push("r.user_id = ?");
      params.push(String(userId).trim());
    }
    if (featureKey) {
      conditions.push("r.feature_key = ?");
      params.push(String(featureKey).trim());
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const agg = db.prepare(`
      SELECT
        COUNT(*) AS total_records,
        SUM(CASE WHEN r.status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
        SUM(CASE WHEN r.status = 'refunded' THEN 1 ELSE 0 END) AS refunded_count,
        COALESCE(SUM(r.points_charged), 0) AS total_points_charged,
        COALESCE(SUM(r.points_refunded), 0) AS total_points_refunded,
        COALESCE(SUM(r.net_points), 0) AS total_net_points,
        COALESCE(SUM(r.input_tokens), 0) AS total_input_tokens,
        COALESCE(SUM(r.output_tokens), 0) AS total_output_tokens,
        COALESCE(SUM(r.total_tokens), 0) AS total_tokens,
        COALESCE(SUM(r.gpu_seconds), 0) AS total_gpu_seconds,
        COALESCE(SUM(r.compute_units), 0) AS total_compute_units,
        COALESCE(SUM(r.estimated_cost_usd), 0) AS total_estimated_cost_usd,
        COALESCE(SUM(r.estimated_cost_twd), 0) AS total_estimated_cost_twd
      FROM usage_cost_records r
      ${whereClause}
    `).get(...params) || {};

    const totalNetPoints = Number(agg.total_net_points || 0);
    const totalEstimatedTwd = Number(Number(agg.total_estimated_cost_twd || 0).toFixed(4));
    const totalEstimatedUsd = Number(Number(agg.total_estimated_cost_usd || 0).toFixed(6));

    const summary = {
      total_records: Number(agg.total_records || 0),
      completed_count: Number(agg.completed_count || 0),
      refunded_count: Number(agg.refunded_count || 0),
      total_points_charged: Number(agg.total_points_charged || 0),
      total_points_refunded: Number(agg.total_points_refunded || 0),
      total_net_points: totalNetPoints,
      total_input_tokens: Number(agg.total_input_tokens || 0),
      total_output_tokens: Number(agg.total_output_tokens || 0),
      total_tokens: Number(agg.total_tokens || 0),
      total_gpu_seconds: Number(Number(agg.total_gpu_seconds || 0).toFixed(2)),
      total_compute_units: Number(Number(agg.total_compute_units || 0).toFixed(4)),
      total_estimated_cost_usd: totalEstimatedUsd,
      total_estimated_cost_twd: totalEstimatedTwd,
      avg_cost_twd_per_point: totalNetPoints > 0 ? Number((totalEstimatedTwd / totalNetPoints).toFixed(4)) : 0,
    };

    const byFeatureRows = db.prepare(`
      SELECT
        r.feature_key,
        COUNT(*) AS count,
        SUM(CASE WHEN r.status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
        SUM(CASE WHEN r.status = 'refunded' THEN 1 ELSE 0 END) AS refunded_count,
        COALESCE(SUM(r.net_points), 0) AS net_points,
        COALESCE(SUM(r.total_tokens), 0) AS total_tokens,
        COALESCE(SUM(r.gpu_seconds), 0) AS gpu_seconds,
        COALESCE(SUM(r.compute_units), 0) AS compute_units,
        COALESCE(SUM(r.estimated_cost_usd), 0) AS estimated_cost_usd,
        COALESCE(SUM(r.estimated_cost_twd), 0) AS estimated_cost_twd
      FROM usage_cost_records r
      ${whereClause}
      GROUP BY r.feature_key
      ORDER BY net_points DESC, count DESC
    `).all(...params);

    const by_feature = byFeatureRows.map((row) => ({
      feature_key: row.feature_key,
      count: Number(row.count || 0),
      completed_count: Number(row.completed_count || 0),
      refunded_count: Number(row.refunded_count || 0),
      net_points: Number(row.net_points || 0),
      total_tokens: Number(row.total_tokens || 0),
      gpu_seconds: Number(Number(row.gpu_seconds || 0).toFixed(2)),
      compute_units: Number(Number(row.compute_units || 0).toFixed(4)),
      estimated_cost_usd: Number(Number(row.estimated_cost_usd || 0).toFixed(6)),
      estimated_cost_twd: Number(Number(row.estimated_cost_twd || 0).toFixed(4)),
    }));

    const records = db.prepare(`
      SELECT
        r.*,
        u.name AS user_name,
        COALESCE(NULLIF(r.email, ''), u.email) AS user_email
      FROM usage_cost_records r
      LEFT JOIN users u ON u.user_id = r.user_id
      ${whereClause}
      ORDER BY r.id DESC
      LIMIT ?
    `).all(...params, bounded).map((row) => ({
      ...row,
      email: row.user_email || row.email || "",
      user_name: row.user_name || "",
    }));

    return {
      summary,
      cost_rates: { ...costRates },
      by_feature,
      records,
    };
  }

  function listAdminIpAudit({ limit = 100, flaggedOnly = false, ip = "" } = {}) {
    const bounded = Math.min(500, Math.max(1, Math.floor(Number(limit) || 100)));
    const ipFilter = String(ip || "").trim().replace(/^::ffff:/i, "");
    const onlyFlagged = flaggedOnly === true || String(flaggedOnly || "").toLowerCase() === "true" || String(flaggedOnly || "") === "1";

    const bonusGrantedSet = new Set(
      db.prepare("SELECT DISTINCT user_id FROM user_point_transactions WHERE tx_type = 'first_login_bonus'")
        .all()
        .map((r) => r.user_id)
    );
    const bonusBlockedSet = new Set(
      db.prepare("SELECT DISTINCT user_id FROM auth_ip_audit_logs WHERE event_type = 'first_login_bonus_blocked_ip_cap' AND user_id IS NOT NULL")
        .all()
        .map((r) => r.user_id)
    );

    const ipRows = db.prepare(`
      SELECT
        l.ip_address,
        COUNT(DISTINCT CASE WHEN l.user_id IS NOT NULL THEN l.user_id END) AS account_count,
        SUM(CASE WHEN l.event_type = 'first_login_bonus_granted' THEN 1 ELSE 0 END) AS bonus_granted_count,
        SUM(CASE WHEN l.event_type = 'first_login_bonus_blocked_ip_cap' THEN 1 ELSE 0 END) AS bonus_blocked_count,
        MAX(l.created_at) AS last_event_at
      FROM auth_ip_audit_logs l
      WHERE l.ip_address != '' AND l.ip_address != 'unknown'
      GROUP BY l.ip_address
      HAVING account_count >= ?
      ORDER BY account_count DESC, last_event_at DESC
    `).all(multiAccountWarnThreshold);

    const flaggedIpSet = new Set(ipRows.map((r) => r.ip_address));

    const multiAccountIpsAll = ipRows
      .filter((r) => !ipFilter || r.ip_address === ipFilter)
      .map((ipRow) => {
        const acctRows = db.prepare(`
          SELECT
            u.user_id,
            u.email,
            u.name,
            u.tier,
            u.is_admin,
            COALESCE(w.balance, 0) AS points_balance,
            MAX(l.created_at) AS last_seen_at
          FROM auth_ip_audit_logs l
          JOIN users u ON u.user_id = l.user_id
          LEFT JOIN user_point_wallets w ON w.user_id = u.user_id
          WHERE l.ip_address = ? AND l.user_id IS NOT NULL
          GROUP BY u.user_id
          ORDER BY last_seen_at DESC
        `).all(ipRow.ip_address);

        const accounts = acctRows.map((a) => ({
          user_id: a.user_id,
          email: a.email,
          name: a.name || "",
          is_admin: isAdminUser(a),
          points_balance: Number(a.points_balance || 0),
          bonus_status: bonusGrantedSet.has(a.user_id)
            ? "granted"
            : bonusBlockedSet.has(a.user_id)
              ? "blocked_ip_cap"
              : "not_claimed",
          last_seen_at: a.last_seen_at,
        }));

        return {
          ip_address: ipRow.ip_address,
          account_count: Number(ipRow.account_count || 0),
          bonus_granted_count: Number(ipRow.bonus_granted_count || 0),
          bonus_blocked_count: Number(ipRow.bonus_blocked_count || 0),
          last_event_at: ipRow.last_event_at,
          flagged: true,
          accounts,
        };
      });

    const summaryAgg = db.prepare(`
      SELECT
        COUNT(*) AS total_events,
        COUNT(DISTINCT CASE WHEN ip_address != '' AND ip_address != 'unknown' THEN ip_address END) AS unique_ips,
        SUM(CASE WHEN event_type = 'first_login_bonus_granted' THEN 1 ELSE 0 END) AS bonus_granted_count,
        SUM(CASE WHEN event_type = 'first_login_bonus_blocked_ip_cap' THEN 1 ELSE 0 END) AS bonus_blocked_count
      FROM auth_ip_audit_logs
    `).get() || {};

    const conditions = [];
    const params = [];
    if (ipFilter) {
      conditions.push("l.ip_address = ?");
      params.push(ipFilter);
    }
    if (onlyFlagged) {
      const flaggedList = [...flaggedIpSet];
      if (flaggedList.length > 0) {
        conditions.push(`(l.status = 'blocked' OR l.ip_address IN (${flaggedList.map(() => "?").join(",")}))`);
        params.push(...flaggedList);
      } else {
        conditions.push("l.status = 'blocked'");
      }
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const recent_events = db.prepare(`
      SELECT
        l.*,
        u.name AS user_name
      FROM auth_ip_audit_logs l
      LEFT JOIN users u ON u.user_id = l.user_id
      ${whereClause}
      ORDER BY l.id DESC
      LIMIT ?
    `).all(...params, bounded);

    return {
      config: {
        bonus_points: firstLoginBonusPoints,
        bonus_start: firstLoginBonusStart || null,
        bonus_end: firstLoginBonusEnd,
        bonus_active: isBonusWindowActive(),
        bonus_ip_cap: firstLoginBonusIpCap,
        multi_account_warn_threshold: multiAccountWarnThreshold,
        distinct_accounts_24h_max: distinctAccounts24hMax,
      },
      summary: {
        total_events: Number(summaryAgg.total_events || 0),
        unique_ips: Number(summaryAgg.unique_ips || 0),
        multi_account_ips_count: flaggedIpSet.size,
        bonus_granted_count: Number(summaryAgg.bonus_granted_count || 0),
        bonus_blocked_count: Number(summaryAgg.bonus_blocked_count || 0),
      },
      multi_account_ips: multiAccountIpsAll,
      recent_events,
    };
  }

  function listAdminMembers({ q = "" } = {}) {
    const query = String(q || "").trim().toLowerCase();
    const allRows = db.prepare(`
      SELECT
        u.user_id,
        u.email,
        u.email_verified,
        u.name,
        u.avatar_url,
        u.tier,
        u.role,
        u.is_admin,
        u.created_at,
        u.updated_at,
        COALESCE(w.balance, 0) AS balance,
        COALESCE(w.total_topped_up, 0) AS total_topped_up,
        COALESCE(w.total_spent, 0) AS total_spent,
        w.updated_at AS wallet_updated_at
      FROM users u
      LEFT JOIN user_point_wallets w ON w.user_id = u.user_id
      ORDER BY u.id DESC
    `).all();

    const bonusGrantedSet = new Set(
      db.prepare("SELECT DISTINCT user_id FROM user_point_transactions WHERE tx_type = 'first_login_bonus'")
        .all()
        .map((r) => r.user_id)
    );
    const bonusBlockedSet = new Set(
      db.prepare("SELECT DISTINCT user_id FROM auth_ip_audit_logs WHERE event_type = 'first_login_bonus_blocked_ip_cap' AND user_id IS NOT NULL")
        .all()
        .map((r) => r.user_id)
    );
    const latestIpByUser = new Map();
    const latestIpRows = db.prepare(`
      SELECT l.user_id, l.ip_address
      FROM auth_ip_audit_logs l
      INNER JOIN (
        SELECT user_id, MAX(id) AS max_id
        FROM auth_ip_audit_logs
        WHERE user_id IS NOT NULL AND ip_address != ''
        GROUP BY user_id
      ) latest ON latest.max_id = l.id
    `).all();
    for (const r of latestIpRows) {
      latestIpByUser.set(r.user_id, r.ip_address);
    }
    const ipAccountCountMap = new Map();
    const ipCountRows = db.prepare(`
      SELECT ip_address, COUNT(DISTINCT user_id) AS cnt
      FROM auth_ip_audit_logs
      WHERE user_id IS NOT NULL AND ip_address != '' AND ip_address != 'unknown'
      GROUP BY ip_address
    `).all();
    for (const r of ipCountRows) {
      ipAccountCountMap.set(r.ip_address, Number(r.cnt || 0));
    }

    const mappedAll = allRows.map((row) => {
      const lastIp = latestIpByUser.get(row.user_id) || null;
      const sharedCount = lastIp && lastIp !== "unknown" ? (ipAccountCountMap.get(lastIp) || 0) : 0;
      return {
        user_id: row.user_id,
        email: row.email,
        email_verified: Boolean(row.email_verified),
        name: row.name || "",
        avatar_url: row.avatar_url || "",
        tier: row.tier || "free",
        role: row.role || "user",
        is_admin: isAdminUser(row),
        points_balance: Number(row.balance || 0),
        total_topped_up: Number(row.total_topped_up || 0),
        total_spent: Number(row.total_spent || 0),
        first_login_bonus_status: bonusGrantedSet.has(row.user_id)
          ? "granted"
          : bonusBlockedSet.has(row.user_id)
            ? "blocked_ip_cap"
            : "not_claimed",
        last_login_ip: lastIp,
        ip_shared_account_count: sharedCount,
        wallet_updated_at: row.wallet_updated_at || null,
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    });

    const summary = mappedAll.reduce(
      (acc, m) => {
        acc.total_members += 1;
        if (m.is_admin) acc.admin_count += 1;
        acc.total_balance += m.points_balance;
        acc.total_topped_up += m.total_topped_up;
        acc.total_spent += m.total_spent;
        return acc;
      },
      { total_members: 0, admin_count: 0, total_balance: 0, total_topped_up: 0, total_spent: 0 }
    );

    const members = query
      ? mappedAll.filter(
          (m) =>
            m.email.toLowerCase().includes(query) ||
            m.name.toLowerCase().includes(query) ||
            m.user_id.toLowerCase().includes(query)
        )
      : mappedAll;

    return { summary, members };
  }

  function listAdminTransactions({ userId = "", txType = "", limit = 100 } = {}) {
    const bounded = Math.min(500, Math.max(1, Math.floor(Number(limit) || 100)));
    const conditions = [];
    const params = [];
    if (userId) {
      conditions.push("t.user_id = ?");
      params.push(String(userId).trim());
    }
    if (txType) {
      conditions.push("t.tx_type = ?");
      params.push(String(txType).trim());
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const rows = db.prepare(`
      SELECT
        t.*,
        u.email AS user_email,
        u.name AS user_name,
        op.email AS operator_email,
        op.name AS operator_name
      FROM user_point_transactions t
      LEFT JOIN users u ON u.user_id = t.user_id
      LEFT JOIN users op ON op.user_id = t.operator_user_id
      ${whereClause}
      ORDER BY t.id DESC
      LIMIT ?
    `).all(...params, bounded);
    return { transactions: rows };
  }

  function updateMemberRole({ targetUserId, isAdmin, memberTier }) {
    return runImmediateTx(() => {
      const target = db.prepare("SELECT * FROM users WHERE user_id = ?").get(targetUserId);
      if (!target) {
        throw ledgerError("找不到指定的會員帳號。", "MEMBER_NOT_FOUND", 404);
      }
      const nextTier = memberTier !== undefined
        ? String(memberTier).trim()
        : target.tier;
      if (memberTier !== undefined && !VALID_MEMBER_TIERS.has(nextTier)) {
        throw ledgerError(`無效的會員方案層級: ${nextTier}`, "INVALID_MEMBER_TIER", 400);
      }

      const targetEmail = String(target.email || "").trim().toLowerCase();
      const persistedIsAdminFlag = adminEmails.has(targetEmail)
        ? 1
        : (isAdmin !== undefined ? (isAdmin ? 1 : 0) : Number(target.is_admin || 0));
      const targetWillBeAdmin = persistedIsAdminFlag === 1 || nextTier === "headquarter" || adminEmails.has(targetEmail);

      if (!targetWillBeAdmin && isAdminUser(target)) {
        const otherUsers = db.prepare("SELECT user_id, email, tier, is_admin FROM users WHERE user_id != ?").all(targetUserId);
        const remainingAdminCount = otherUsers.filter((row) => isAdminUser(row)).length;
        if (remainingAdminCount === 0) {
          throw ledgerError("無法移除最後一位系統管理員權限。", "CANNOT_DEMOTE_LAST_ADMIN", 400);
        }
      }

      const at = now();
      const nextRole = targetWillBeAdmin ? "admin" : (target.role === "admin" ? "user" : target.role);
      db.prepare("UPDATE users SET is_admin = ?, tier = ?, role = ?, updated_at = ? WHERE user_id = ?")
        .run(persistedIsAdminFlag, nextTier, nextRole, at, targetUserId);
      const updated = db.prepare("SELECT * FROM users WHERE user_id = ?").get(targetUserId);
      return updated;
    });
  }

  // ---------------------------------------------------------------------------
  // Point grant expiry (test-period grants). Rule: expiring points are spent first.
  // ---------------------------------------------------------------------------
  const PROTECTED_TIERS = new Set(["headquarter", "dealer", "certified_member"]);
  // Note date is the Taipei calendar date of expires_at (2026-12-31T23:59:59+08:00 -> 2026-12-31).
  function grantExpiryNote(expiresAt) {
    const ms = Date.parse(expiresAt);
    const day = Number.isFinite(ms) ? new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10) : "";
    return `測試期贈點到期（${day}）`;
  }

  function normalizeExpiryIso(value) {
    const raw = String(value || "").trim();
    const ms = raw ? Date.parse(raw) : NaN;
    if (!Number.isFinite(ms)) throw ledgerError("到期時間格式不正確，請使用 ISO 8601。", "INVALID_EXPIRES_AT", 400);
    return new Date(ms).toISOString();
  }

  function netSpentSinceTx(userId, sourceTxRowId) {
    const row = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN tx_type IN ('feature_spend', 'spend') THEN -delta ELSE 0 END), 0) AS spent,
        COALESCE(SUM(CASE WHEN tx_type = 'feature_refund' THEN delta ELSE 0 END), 0) AS refunded
      FROM user_point_transactions
      WHERE user_id = ? AND id > ?
    `).get(userId, sourceTxRowId);
    return Math.max(0, Number(row.spent || 0) - Number(row.refunded || 0));
  }

  function computeGrantExpiryPreview(expiry) {
    const sourceTx = db.prepare("SELECT id FROM user_point_transactions WHERE tx_id = ?").get(expiry.source_tx_id);
    const wallet = db.prepare("SELECT balance FROM user_point_wallets WHERE user_id = ?").get(expiry.user_id);
    const user = db.prepare("SELECT tier FROM users WHERE user_id = ?").get(expiry.user_id);
    const currentBalance = Math.max(0, Number(wallet?.balance || 0));
    const spentSinceGrant = sourceTx ? netSpentSinceTx(expiry.user_id, sourceTx.id) : 0;
    const remaining = Math.max(0, Number(expiry.granted_points) - spentSinceGrant);
    const clawbackPoints = Math.max(0, Math.min(remaining, currentBalance));
    const currentTier = user?.tier || null;
    let tierAction = "none";
    if (expiry.revert_tier_to) {
      if (!user) tierAction = "skip_user_missing";
      else if (PROTECTED_TIERS.has(currentTier)) tierAction = "skip_protected_tier";
      else if (currentTier !== expiry.granted_tier) tierAction = "skip_tier_changed";
      else tierAction = "revert";
    }
    return {
      granted_points: Number(expiry.granted_points),
      spent_since_grant: spentSinceGrant,
      remaining_grant_points: remaining,
      current_balance: currentBalance,
      clawback_points: clawbackPoints,
      balance_after: currentBalance - clawbackPoints,
      current_tier: currentTier,
      granted_tier: expiry.granted_tier || null,
      revert_tier_to: expiry.revert_tier_to || null,
      revert_plan_id_to: expiry.revert_plan_id_to || null,
      tier_action: tierAction,
    };
  }

  function serializeGrantExpiry(row) {
    if (!row) return null;
    return { ...row, reverted_tier: Number(row.reverted_tier) === 1 };
  }

  function registerGrantExpiry({ sourceTxId, expiresAt, revertTierTo = null, revertPlanIdTo = null, note = "", createdBy = null }) {
    const txId = String(sourceTxId || "").trim();
    if (!txId) throw ledgerError("請提供贈點交易編號 source_tx_id。", "SOURCE_TX_REQUIRED", 400);
    const expiresIso = normalizeExpiryIso(expiresAt);
    const tierTo = revertTierTo ? String(revertTierTo).trim() : null;
    const planTo = revertPlanIdTo ? String(revertPlanIdTo).trim().slice(0, 40) : null;
    if (tierTo && (!VALID_MEMBER_TIERS.has(tierTo) || PROTECTED_TIERS.has(tierTo))) {
      throw ledgerError("revert_tier_to 必須為一般會員等級。", "INVALID_REVERT_TIER", 400);
    }
    if (planTo && !tierTo) throw ledgerError("revert_plan_id_to 需搭配 revert_tier_to。", "INVALID_REVERT_PLAN", 400);
    return runImmediateTx(() => {
      const tx = db.prepare("SELECT * FROM user_point_transactions WHERE tx_id = ?").get(txId);
      if (!tx) throw ledgerError("找不到指定的贈點交易。", "SOURCE_TX_NOT_FOUND", 404);
      if (tx.tx_type !== "admin_topup" || Number(tx.delta) <= 0) {
        throw ledgerError("只能為管理員儲值（正數）交易設定到期。", "SOURCE_TX_NOT_ADMIN_TOPUP", 400);
      }
      const user = db.prepare("SELECT user_id, tier FROM users WHERE user_id = ?").get(tx.user_id);
      if (!user) throw ledgerError("贈點交易所屬會員不存在。", "MEMBER_NOT_FOUND", 404);
      const existing = db.prepare("SELECT id FROM point_grant_expiries WHERE source_tx_id = ?").get(txId);
      if (existing) throw ledgerError("此贈點交易已設定到期。", "GRANT_EXPIRY_ALREADY_REGISTERED", 409, { id: existing.id });
      if (tierTo && PROTECTED_TIERS.has(user.tier)) {
        throw ledgerError("總部／經銷／認證會員等級不可設定到期回復。", "PROTECTED_TIER_NOT_REVERTIBLE", 400);
      }
      const at = now();
      const res = db.prepare(`
        INSERT INTO point_grant_expiries
          (user_id, source_tx_id, granted_points, granted_tier, expires_at, revert_tier_to, revert_plan_id_to,
           status, note, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)
      `).run(tx.user_id, txId, Number(tx.delta), tierTo ? user.tier : null, expiresIso, tierTo, planTo,
        String(note || "").trim().slice(0, 240) || null, createdBy, at, at);
      const row = db.prepare("SELECT * FROM point_grant_expiries WHERE id = ?").get(Number(res.lastInsertRowid));
      return { expiry: serializeGrantExpiry(row), preview: computeGrantExpiryPreview(row) };
    });
  }

  function listGrantExpiries({ status = "", userId = "" } = {}) {
    const conditions = [];
    const params = [];
    if (status) { conditions.push("e.status = ?"); params.push(String(status)); }
    if (userId) { conditions.push("e.user_id = ?"); params.push(String(userId)); }
    const rows = db.prepare(`
      SELECT e.*, u.email, u.name, u.tier AS current_tier
      FROM point_grant_expiries e
      LEFT JOIN users u ON u.user_id = e.user_id
      ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
      ORDER BY e.id DESC
      LIMIT 500
    `).all(...params);
    return {
      expiries: rows.map((row) => ({
        ...serializeGrantExpiry(row),
        preview: row.status === "scheduled" ? computeGrantExpiryPreview(row) : null,
      })),
    };
  }

  function cancelGrantExpiry({ id, operatorUserId = null }) {
    return runImmediateTx(() => {
      const row = db.prepare("SELECT * FROM point_grant_expiries WHERE id = ?").get(Number(id));
      if (!row) throw ledgerError("找不到此到期設定。", "GRANT_EXPIRY_NOT_FOUND", 404);
      if (row.status !== "scheduled") {
        throw ledgerError("此到期設定已處理，無法取消。", "GRANT_EXPIRY_NOT_SCHEDULED", 409, { status: row.status });
      }
      const at = now();
      db.prepare("UPDATE point_grant_expiries SET status = 'cancelled', outcome_note = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'")
        .run(`cancelled by ${operatorUserId || "admin"}`, at, row.id);
      return { expiry: serializeGrantExpiry(db.prepare("SELECT * FROM point_grant_expiries WHERE id = ?").get(row.id)) };
    });
  }

  function expireOneGrant(id, at) {
    return runImmediateTx(() => {
      const row = db.prepare("SELECT * FROM point_grant_expiries WHERE id = ? AND status = 'scheduled'").get(id);
      if (!row) return null;
      const preview = computeGrantExpiryPreview(row);
      let clawbackTxId = null;
      if (preview.clawback_points > 0) {
        ensureWalletUnlocked(row.user_id);
        const nextBalance = preview.current_balance - preview.clawback_points;
        db.prepare("UPDATE user_point_wallets SET balance = ?, updated_at = ? WHERE user_id = ?")
          .run(nextBalance, at, row.user_id);
        syncSubscriptionBalance(row.user_id, nextBalance, at);
        clawbackTxId = uid("ptx");
        db.prepare(`
          INSERT INTO user_point_transactions
            (tx_id, user_id, delta, balance_after, tx_type, feature_key, reference_id, note, operator_user_id, created_at)
          VALUES (?, ?, ?, ?, 'grant_expiry', NULL, ?, ?, NULL, ?)
        `).run(clawbackTxId, row.user_id, -preview.clawback_points, nextBalance, row.source_tx_id, grantExpiryNote(row.expires_at), at);
      }
      let revertedTier = 0;
      if (preview.tier_action === "revert") {
        // Only tier and plan change; is_admin and role are never touched.
        db.prepare("UPDATE users SET tier = ?, updated_at = ? WHERE user_id = ? AND tier = ?")
          .run(row.revert_tier_to, at, row.user_id, row.granted_tier);
        if (row.revert_plan_id_to) {
          db.prepare("UPDATE user_subscriptions SET plan_id = ?, updated_at = ? WHERE user_id = ?")
            .run(row.revert_plan_id_to, at, row.user_id);
        }
        revertedTier = 1;
      }
      const outcome = `spent_since_grant=${preview.spent_since_grant}; balance_before=${preview.current_balance}; clawback=${preview.clawback_points}; tier_action=${preview.tier_action}`;
      db.prepare(`
        UPDATE point_grant_expiries
        SET status = 'expired', expired_at = ?, clawback_points = ?, clawback_tx_id = ?, reverted_tier = ?, outcome_note = ?, updated_at = ?
        WHERE id = ? AND status = 'scheduled'
      `).run(at, preview.clawback_points, clawbackTxId, revertedTier, outcome, at, row.id);
      return { ...serializeGrantExpiry(db.prepare("SELECT * FROM point_grant_expiries WHERE id = ?").get(row.id)), preview };
    });
  }

  function processDueGrantExpiries({ at = null, log = null } = {}) {
    const atIso = at || now();
    const due = db.prepare("SELECT id, expires_at FROM point_grant_expiries WHERE status = 'scheduled' ORDER BY id")
      .all()
      .filter((row) => Date.parse(row.expires_at) <= Date.parse(atIso));
    const processed = [];
    for (const { id } of due) {
      const result = expireOneGrant(id, atIso);
      if (!result) continue;
      processed.push(result);
      if (typeof log === "function") {
        log(`[PointGrantExpiry] id=${result.id} user=${result.user_id} source_tx=${result.source_tx_id} clawback=${result.clawback_points} tier_action=${result.preview.tier_action}`);
      }
    }
    return { processed };
  }

  function getExpiringPoints(userId) {
    return db.prepare("SELECT * FROM point_grant_expiries WHERE user_id = ? AND status = 'scheduled' ORDER BY expires_at")
      .all(userId)
      .map((row) => ({ points: computeGrantExpiryPreview(row).clawback_points, expires_at: row.expires_at }))
      .filter((item) => item.points > 0);
  }

  return {
    enforced,
    signupBonusPoints,
    firstLoginBonusPoints,
    pricing: getPricingCatalog(),
    getFirstLoginBonusConfig,
    maybeGrantFirstLoginBonus,
    recordIpAuditEvent,
    enforceIp24hAccountLimit,
    recordUsageCostStart,
    finalizeUsageCost,
    listUsageCosts,
    listAdminIpAudit,
    isAdminUser,
    syncEnvAdminFlag,
    ensureWallet,
    getBalance,
    getPricingCatalog,
    getUserPointsSummary,
    topupOrAdjust,
    topupByEmail,
    spendForFeature,
    spendDirect,
    refundFeature,
    hasFeatureSpendForReference,
    listAdminMembers,
    listAdminTransactions,
    updateMemberRole,
    registerGrantExpiry,
    listGrantExpiries,
    cancelGrantExpiry,
    processDueGrantExpiries,
    getExpiringPoints,
  };
}

export default createPointsLedger;
