import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { AUTH_LIMITS, MIN_PASSWORD_LENGTH, clientIp, createRateLimiter, generateVerificationCode } from "../../auth-security.mjs";
import { renderCodeEmail } from "../../email-templates.mjs";
import { GoogleIdTokenError, bindGoogleIdentity, createGoogleIdTokenVerifier, resolveGoogleSignIn } from "../../google-id-token.mjs";

const ALLOWED_PUBLIC_ORIGINS_HOSTS = new Set([
  "www.stylematchai.com",
  "beta.stylematchai.com",
  "localhost",
  "127.0.0.1",
]);

const GOOGLE_EXCHANGE_TTL_MS = 120_000;
const GOOGLE_EXCHANGE_MAX_SIZE = 1000;

function base64UrlEncode(data) {
  const str = typeof data === "string" ? data : JSON.stringify(data);
  return Buffer.from(str, "utf8").toString("base64url");
}

function base64UrlDecode(str) {
  return Buffer.from(str, "base64url").toString("utf8");
}

export function normalizeIpAddress(value) {
  const clean = String(value || "").trim().replace(/^::ffff:/i, "").trim();
  return clean || "";
}

export function resolveRealClientIp(req) {
  const headers = req?.headers || {};
  const xffFirst = String(headers["x-forwarded-for"] || "").split(",")[0];
  const candidates = [
    headers["cf-connecting-ip"],
    headers["cf-real-ip"],
    headers["x-real-ip"],
    xffFirst,
    req?.socket?.remoteAddress,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeIpAddress(candidate);
    if (normalized) return normalized;
  }
  return "unknown";
}

export function parseCookieHeader(header = "") {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(val);
    } catch {
      cookies[name] = val;
    }
  }
  return cookies;
}

export function resolveSafePublicOrigin(req, env = process.env) {
  const explicit = String(env.STYLEMATCH_PUBLIC_ORIGIN || "").trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (["http:", "https:"].includes(parsed.protocol) && ALLOWED_PUBLIC_ORIGINS_HOSTS.has(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid override and fall back
    }
  }
  const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const rawProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  if (rawHost) {
    const proto = rawProto === "http" || rawProto === "https"
      ? rawProto
      : (rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1") ? "http" : "https");
    try {
      const candidate = new URL(`${proto}://${rawHost}`);
      if (ALLOWED_PUBLIC_ORIGINS_HOSTS.has(candidate.hostname)) {
        return candidate.origin;
      }
    } catch {
      // ignore malformed host header
    }
  }
  return "https://www.stylematchai.com";
}

/**
 * A1 Leaf Identity Service: scrypt password hashing, HMAC-SHA256 JWT sessions,
 * rate limiting, verification tokens, Google Sign-In, phone OTP, and LINE binding.
 */
export function createIdentityService({
  db,
  env = process.env,
  now,
  uid,
  fail,
  mailConfig,
  sendSmtpMail,
  ledger,
}) {
  const authSecret = env.AUTH_SECRET || randomBytes(48).toString("base64url");
  if (!env.AUTH_SECRET) {
    console.warn("[Auth] AUTH_SECRET is not set; using an ephemeral secret. Sessions end when the process restarts.");
  }
  const allowTestAuth = env.STYLEMATCH_ALLOW_TEST_GOOGLE === "true";
  const googleClientId = env.GOOGLE_CLIENT_ID || "";
  const testGoogleCerts = (allowTestAuth && env.STYLEMATCH_TEST_GOOGLE_CERTS_FILE && existsSync(env.STYLEMATCH_TEST_GOOGLE_CERTS_FILE))
    ? JSON.parse(readFileSync(env.STYLEMATCH_TEST_GOOGLE_CERTS_FILE, "utf8"))
    : null;
  const verifyGoogleIdToken = createGoogleIdTokenVerifier({
    clientId: googleClientId,
    ...(testGoogleCerts ? { testCerts: testGoogleCerts } : {}),
  });
  const smtpHost = env.SMTP_HOST || "";
  const smtpFrom = env.SMTP_FROM || "";

  const authLimiter = createRateLimiter();
  const dummyPasswordHash = `scrypt$${randomBytes(16).toString("hex")}$${"0".repeat(128)}`;
  const googleAuthExchangeCodes = new Map();

  function enforceRateLimit(key, { limit, windowMs }) {
    const result = authLimiter.hit(key, limit, windowMs);
    if (!result.allowed) {
      fail(`嘗試次數過多，請於 ${Math.ceil(result.retryAfterSec / 60)} 分鐘後再試。`, "RATE_LIMITED", 429, { retry_after_sec: result.retryAfterSec });
    }
  }

  function assertPasswordPolicy(password, label = "密碼") {
    if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
      fail(`${label}長度至少需 ${MIN_PASSWORD_LENGTH} 個字元。`, "INVALID_PASSWORD", 400);
    }
    if (password.length > 128) fail(`${label}長度不可超過 128 個字元。`, "INVALID_PASSWORD", 400);
  }

  function hashPassword(password) {
    assertPasswordPolicy(password);
    const salt = randomBytes(16).toString("hex");
    const derivedKey = scryptSync(password, salt, 64);
    return `scrypt$${salt}$${derivedKey.toString("hex")}`;
  }

  function verifyPassword(password, storedHash) {
    if (!storedHash || typeof storedHash !== "string" || !storedHash.startsWith("scrypt$")) return false;
    const parts = storedHash.split("$");
    if (parts.length !== 3) return false;
    const salt = parts[1];
    const originalKeyHex = parts[2];
    try {
      const derivedKey = scryptSync(password, salt, 64);
      const derivedKeyHex = derivedKey.toString("hex");
      if (originalKeyHex.length !== derivedKeyHex.length) return false;
      return timingSafeEqual(Buffer.from(originalKeyHex, "utf8"), Buffer.from(derivedKeyHex, "utf8"));
    } catch {
      return false;
    }
  }

  function sanitizeUser(user) {
    if (!user) return null;
    const wallet = ledger.ensureWallet(user.user_id);
    return {
      user_id: user.user_id,
      email: user.email,
      email_verified: Boolean(user.email_verified),
      name: user.name || "",
      avatar_url: user.avatar_url || "",
      tier: user.tier || "free",
      role: user.role || "user",
      is_admin: ledger.isAdminUser(user),
      points_balance: Number(wallet?.balance ?? 0),
      created_at: user.created_at,
      updated_at: user.updated_at,
    };
  }

  function signUserToken(user) {
    const header = { alg: "HS256", typ: "JWT" };
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = {
      sub: user.user_id,
      email: user.email,
      name: user.name || "",
      role: user.role || "user",
      tier: user.tier || "free",
      ver: user.token_version || 1,
      iat: nowSec,
      exp: nowSec + (30 * 86400),
    };
    const encHeader = base64UrlEncode(header);
    const encPayload = base64UrlEncode(payload);
    const signature = createHmac("sha256", authSecret)
      .update(`${encHeader}.${encPayload}`)
      .digest("base64url");
    return `${encHeader}.${encPayload}.${signature}`;
  }

  function verifyUserToken(token) {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [encHeader, encPayload, signature] = parts;
    const expectedSig = createHmac("sha256", authSecret)
      .update(`${encHeader}.${encPayload}`)
      .digest("base64url");
    if (signature.length !== expectedSig.length) return null;
    if (!timingSafeEqual(Buffer.from(signature, "utf8"), Buffer.from(expectedSig, "utf8"))) return null;

    try {
      const payload = JSON.parse(base64UrlDecode(encPayload));
      const nowSec = Math.floor(Date.now() / 1000);
      if (payload.exp && payload.exp < nowSec) return null;
      const user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(payload.sub);
      if (!user) return null;
      if (Number(user.token_version) !== Number(payload.ver)) return null;
      return user;
    } catch {
      return null;
    }
  }

  function getAuthUser(req, required = false) {
    const authHeader = String(req.headers.authorization || "").trim();
    let token = "";
    if (authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    }
    const user = verifyUserToken(token);
    if (required && !user) {
      fail("請先登入會員帳號後再執行此操作。", "UNAUTHORIZED", 401);
    }
    return user;
  }

  function issueVerificationToken(userId, email, tokenType = "email_verify") {
    const code = generateVerificationCode();
    const tokenId = uid("vtok");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    db.prepare("UPDATE user_verification_tokens SET used_at = ? WHERE email = ? AND token_type = ? AND used_at IS NULL").run(now(), email.toLowerCase(), tokenType);
    db.prepare(`
      INSERT INTO user_verification_tokens (token_id, user_id, email, token_type, code, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(tokenId, userId, email.toLowerCase(), tokenType, code, expiresAt, now());
    return { code, tokenId, expiresAt };
  }

  async function sendVerificationCodeEmail(email, code, kind = "register") {
    const { subject, text, html } = renderCodeEmail({ kind, code, minutes: 15 }, mailConfig);
    if (smtpHost && smtpFrom) {
      try {
        const info = await sendSmtpMail({ to: email, subject, text, html, attachments: [] });
        console.log(`[Mail] ${kind} code mail accepted message_id=${info.messageId} queue="${info.queueId}"`);
        return { sent: true, provider: "smtp" };
      } catch (err) {
        console.error(`[Mail] ${kind} code mail failed:`, err.message);
        return allowTestAuth ? { sent: false, dev_code: code } : { sent: false };
      }
    }
    if (allowTestAuth) return { sent: false, dev_mode: true, dev_code: code };
    console.error("[Verification Email] SMTP is not configured; verification code was not delivered.");
    return { sent: false };
  }

  async function verifyGoogleCredential(credential) {
    if (!verifyGoogleIdToken) fail("Google 登入即將開放。", "GOOGLE_SIGNIN_UNAVAILABLE", 503);
    try {
      return await verifyGoogleIdToken(credential);
    } catch (error) {
      if (error instanceof GoogleIdTokenError) fail(error.message, error.code, error.status);
      throw error;
    }
  }

  function pruneGoogleExchangeCodes(nowMs = Date.now()) {
    for (const [key, entry] of googleAuthExchangeCodes.entries()) {
      if (!entry || entry.expires_at <= nowMs) {
        googleAuthExchangeCodes.delete(key);
      }
    }
    while (googleAuthExchangeCodes.size >= GOOGLE_EXCHANGE_MAX_SIZE) {
      const oldestKey = googleAuthExchangeCodes.keys().next().value;
      if (!oldestKey) break;
      googleAuthExchangeCodes.delete(oldestKey);
    }
  }

  function issueGoogleExchangeCode({ token, userId, firstLoginBonus = null }) {
    const nowMs = Date.now();
    pruneGoogleExchangeCodes(nowMs);
    const code = randomBytes(24).toString("hex");
    googleAuthExchangeCodes.set(code, {
      token,
      user_id: userId,
      first_login_bonus: firstLoginBonus || null,
      expires_at: nowMs + GOOGLE_EXCHANGE_TTL_MS,
    });
    return code;
  }

  function consumeGoogleExchangeCode(code) {
    const clean = String(code || "").trim();
    if (!clean) fail("Google 登入交換碼無效或已過期，請重新登入。", "INVALID_OR_EXPIRED_CODE", 400);
    const entry = googleAuthExchangeCodes.get(clean);
    if (entry) googleAuthExchangeCodes.delete(clean);
    if (!entry || entry.expires_at <= Date.now()) {
      fail("Google 登入交換碼無效或已過期，請重新登入。", "INVALID_OR_EXPIRED_CODE", 400);
    }
    return entry;
  }

  async function completeGoogleSignIn(credential, req = null) {
    const claims = await verifyGoogleCredential(credential);
    let user;
    db.exec("BEGIN IMMEDIATE");
    try {
      ({ user } = resolveGoogleSignIn(db, claims, { uid, now }));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      if (error instanceof GoogleIdTokenError) fail(error.message, error.code, error.status);
      throw error;
    }
    user = ledger.syncEnvAdminFlag(user) || user;
    const ip = resolveRealClientIp(req);
    const userAgent = String(req?.headers?.["user-agent"] || "");
    ledger.enforceIp24hAccountLimit({ ip, userId: user.user_id, email: user.email, eventType: "login_google", userAgent });
    ledger.recordIpAuditEvent({ ip, userId: user.user_id, email: user.email, eventType: "login_google", status: "ok", userAgent });
    const firstLoginBonus = ledger.maybeGrantFirstLoginBonus({
      userId: user.user_id,
      email: user.email,
      ip,
      userAgent,
      loginMethod: "google",
    });
    const token = signUserToken(user);
    return { user, token, first_login_bonus: firstLoginBonus };
  }

  async function registerWithEmail(payload, req) {
    const email = String(payload.email || "").trim().toLowerCase();
    const password = String(payload.password || "");
    const name = String(payload.name || "").trim().slice(0, 60) || email.split("@")[0];
    const realIp = resolveRealClientIp(req);
    const userAgent = String(req.headers["user-agent"] || "");
    enforceRateLimit(`register:ip:${clientIp(req)}`, AUTH_LIMITS.registerPerIp);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) fail("請輸入有效的電子信箱格式。", "INVALID_EMAIL", 400);
    assertPasswordPolicy(password);

    const existingIdentity = db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ?").get(email);
    if (existingIdentity) fail("此信箱已註冊，請直接登入或使用忘記密碼。", "EMAIL_ALREADY_REGISTERED", 409);

    let user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    ledger.enforceIp24hAccountLimit({ ip: realIp, userId: user?.user_id || null, email, eventType: "register", userAgent });
    const at = now();
    if (!user) {
      const userId = uid("usr");
      db.prepare(`
        INSERT INTO users (user_id, email, email_verified, name, tier, role, token_version, created_at, updated_at)
        VALUES (?, ?, 0, ?, 'free', 'user', 1, ?, ?)
      `).run(userId, email, name, at, at);
      user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId);
    }
    user = ledger.syncEnvAdminFlag(user) || user;

    const hashedPassword = hashPassword(password);
    db.prepare(`
      INSERT INTO user_identities (identity_id, user_id, provider, provider_uid, credential, identity_data, created_at, updated_at)
      VALUES (?, ?, 'password', ?, ?, '{}', ?, ?)
    `).run(uid("ident"), user.user_id, email, hashedPassword, at, at);

    ledger.recordIpAuditEvent({ ip: realIp, userId: user.user_id, email, eventType: "register", status: "ok", userAgent });
    const { code } = issueVerificationToken(user.user_id, email, "email_verify");
    const sendResult = await sendVerificationCodeEmail(email, code, "register");
    return {
      status: "ok",
      token: signUserToken(user),
      user: sanitizeUser(user),
      email_sent: sendResult.sent,
      verification_pending: true,
      dev_code: sendResult.dev_code || undefined,
    };
  }

  function loginWithPassword(payload, req) {
    const email = String(payload.email || "").trim().toLowerCase();
    const password = String(payload.password || "");
    const realIp = resolveRealClientIp(req);
    const userAgent = String(req.headers["user-agent"] || "");
    if (!email || !password) fail("請輸入信箱與密碼。", "CREDENTIALS_REQUIRED", 400);
    enforceRateLimit(`login:ip:${clientIp(req)}`, AUTH_LIMITS.loginPerIp);
    const accountKey = `login:acct:${email}`;
    if (authLimiter.blocked(accountKey, AUTH_LIMITS.loginPerAccount.limit)) enforceRateLimit(accountKey, AUTH_LIMITS.loginPerAccount);

    const identity = db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ?").get(email);
    const passwordOk = verifyPassword(password, identity ? identity.credential : dummyPasswordHash);
    if (!identity || !passwordOk) {
      enforceRateLimit(accountKey, AUTH_LIMITS.loginPerAccount);
      fail("信箱或密碼錯誤。", "INVALID_CREDENTIALS", 401);
    }
    authLimiter.reset(accountKey);

    let user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(identity.user_id);
    if (!user) fail("使用者主檔不存在。", "USER_NOT_FOUND", 404);
    user = ledger.syncEnvAdminFlag(user) || user;

    ledger.enforceIp24hAccountLimit({ ip: realIp, userId: user.user_id, email: user.email, eventType: "login_password", userAgent });
    ledger.recordIpAuditEvent({ ip: realIp, userId: user.user_id, email: user.email, eventType: "login_password", status: "ok", userAgent });

    const firstLoginBonus = Number(user.email_verified) === 1
      ? ledger.maybeGrantFirstLoginBonus({ userId: user.user_id, email: user.email, ip: realIp, userAgent, loginMethod: "password" })
      : null;

    return {
      status: "ok",
      token: signUserToken(user),
      user: sanitizeUser(user),
      ...(firstLoginBonus !== null ? { first_login_bonus: firstLoginBonus } : {}),
    };
  }

  function verifyEmailCode(payload, req) {
    const authUser = getAuthUser(req, false);
    const email = String(payload.email || authUser?.email || "").trim().toLowerCase();
    const code = String(payload.code || "").trim();
    const realIp = resolveRealClientIp(req);
    const userAgent = String(req.headers["user-agent"] || "");
    if (!email || !code) fail("請提供電子信箱與驗證碼。", "MISSING_VERIFICATION_FIELDS", 400);
    const verifyKey = `code:email_verify:${email}`;
    if (authLimiter.blocked(verifyKey, AUTH_LIMITS.codeFailuresPerEmail.limit)) enforceRateLimit(verifyKey, AUTH_LIMITS.codeFailuresPerEmail);

    const at = now();
    const tokenRow = db.prepare(`
      SELECT * FROM user_verification_tokens
      WHERE email = ? AND code = ? AND token_type = 'email_verify' AND used_at IS NULL AND expires_at > ?
      ORDER BY id DESC LIMIT 1
    `).get(email, code, at);
    if (!tokenRow) {
      enforceRateLimit(verifyKey, AUTH_LIMITS.codeFailuresPerEmail);
      fail("驗證碼無效或已過期，請重新索取。", "INVALID_OR_EXPIRED_CODE", 400);
    }
    authLimiter.reset(verifyKey);

    db.prepare("UPDATE user_verification_tokens SET used_at = ? WHERE id = ?").run(at, tokenRow.id);
    db.prepare("UPDATE users SET email_verified = 1, updated_at = ? WHERE email = ?").run(at, email);

    let user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    user = ledger.syncEnvAdminFlag(user) || user;
    ledger.enforceIp24hAccountLimit({ ip: realIp, userId: user.user_id, email: user.email, eventType: "verify_email", userAgent });
    ledger.recordIpAuditEvent({ ip: realIp, userId: user.user_id, email: user.email, eventType: "verify_email", status: "ok", userAgent });
    const firstLoginBonus = ledger.maybeGrantFirstLoginBonus({ userId: user.user_id, email: user.email, ip: realIp, userAgent, loginMethod: "verify_email" });
    return {
      status: "ok",
      message: "電子信箱驗證成功！",
      token: signUserToken(user),
      user: sanitizeUser(user),
      first_login_bonus: firstLoginBonus,
    };
  }

  async function resendVerificationCode(payload, req) {
    const authUser = getAuthUser(req, false);
    const email = String(payload.email || authUser?.email || "").trim().toLowerCase();
    if (!email) fail("請提供電子信箱。", "MISSING_EMAIL", 400);
    enforceRateLimit(`mail:ip:${clientIp(req)}`, AUTH_LIMITS.mailPerIp);
    enforceRateLimit(`mail:email:${email}`, AUTH_LIMITS.mailPerEmail);
    const user = db.prepare("SELECT * FROM users WHERE email = ? AND email_verified = 0").get(email);
    let sendResult = { sent: false };
    if (user) {
      const { code } = issueVerificationToken(user.user_id, email, "email_verify");
      sendResult = await sendVerificationCodeEmail(email, code, "verify");
      if (!sendResult.sent && !sendResult.dev_code) fail("驗證信寄送失敗，請稍後再試。", "VERIFICATION_EMAIL_FAILED", 503);
    }
    return {
      status: "ok",
      message: "若此信箱尚未完成驗證，驗證碼已重新寄出，請查收信箱。",
      dev_code: sendResult.dev_code || undefined,
    };
  }

  async function forgotPassword(payload, req) {
    const email = String(payload.email || "").trim().toLowerCase();
    if (!email) fail("請提供電子信箱。", "MISSING_EMAIL", 400);
    enforceRateLimit(`mail:ip:${clientIp(req)}`, AUTH_LIMITS.mailPerIp);
    enforceRateLimit(`mail:email:${email}`, AUTH_LIMITS.mailPerEmail);
    const identity = db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ?").get(email);
    let sendResult = { sent: false };
    if (identity) {
      const { code } = issueVerificationToken(identity.user_id, email, "password_reset");
      sendResult = await sendVerificationCodeEmail(email, code, "reset");
      if (!sendResult.sent) console.error("[Password Reset] Reset code was not delivered.");
    }
    return {
      status: "ok",
      message: "若此信箱已註冊，重設密碼驗證碼已寄出，請於 15 分鐘內完成重設。",
      dev_code: sendResult.dev_code || undefined,
    };
  }

  function resetPassword(payload) {
    const email = String(payload.email || "").trim().toLowerCase();
    const code = String(payload.code || "").trim();
    const newPassword = String(payload.new_password || "");
    if (!email || !code) fail("請提供電子信箱與驗證碼。", "MISSING_VERIFICATION_FIELDS", 400);
    assertPasswordPolicy(newPassword, "新密碼");
    const resetKey = `code:password_reset:${email}`;
    if (authLimiter.blocked(resetKey, AUTH_LIMITS.codeFailuresPerEmail.limit)) enforceRateLimit(resetKey, AUTH_LIMITS.codeFailuresPerEmail);

    const at = now();
    const tokenRow = db.prepare(`
      SELECT * FROM user_verification_tokens
      WHERE email = ? AND code = ? AND token_type = 'password_reset' AND used_at IS NULL AND expires_at > ?
      ORDER BY id DESC LIMIT 1
    `).get(email, code, at);
    const identity = tokenRow && db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ? AND user_id = ?").get(email, tokenRow.user_id);
    if (!tokenRow || !identity) {
      enforceRateLimit(resetKey, AUTH_LIMITS.codeFailuresPerEmail);
      fail("驗證碼無效或已過期，請重新索取。", "INVALID_OR_EXPIRED_CODE", 400);
    }
    authLimiter.reset(resetKey);

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE user_verification_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL").run(at, tokenRow.id);
      db.prepare("UPDATE user_identities SET credential = ?, updated_at = ? WHERE id = ?").run(hashPassword(newPassword), at, identity.id);
      db.prepare("UPDATE users SET token_version = token_version + 1, email_verified = 1, updated_at = ? WHERE user_id = ?").run(at, identity.user_id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    authLimiter.reset(`login:acct:${email}`);
    return { status: "ok", message: "密碼已重設，請以新密碼登入。先前的登入狀態已全部失效。" };
  }

  function changePassword(user, payload) {
    const oldPassword = String(payload.old_password || "");
    const newPassword = String(payload.new_password || "");
    assertPasswordPolicy(newPassword, "新密碼");
    enforceRateLimit(`chpw:user:${user.user_id}`, AUTH_LIMITS.loginPerAccount);

    const identity = db.prepare("SELECT * FROM user_identities WHERE user_id = ? AND provider = 'password'").get(user.user_id);
    const at = now();
    if (identity) {
      if (!verifyPassword(oldPassword, identity.credential)) {
        fail("目前密碼輸入錯誤。", "INVALID_CURRENT_PASSWORD", 400);
      }
      db.prepare("UPDATE user_identities SET credential = ?, updated_at = ? WHERE id = ?").run(hashPassword(newPassword), at, identity.id);
    } else {
      db.prepare(`
        INSERT INTO user_identities (identity_id, user_id, provider, provider_uid, credential, identity_data, created_at, updated_at)
        VALUES (?, ?, 'password', ?, ?, '{}', ?, ?)
      `).run(uid("ident"), user.user_id, user.email, hashPassword(newPassword), at, at);
    }
    const nextVersion = (user.token_version || 1) + 1;
    db.prepare("UPDATE users SET token_version = ?, updated_at = ? WHERE user_id = ?").run(nextVersion, at, user.user_id);
    const updated = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user.user_id);
    return { status: "ok", token: signUserToken(updated), message: "密碼變更成功！已更新安全連線。" };
  }

  async function bindGoogleAccount(user, payload) {
    const credential = payload.credential || payload.id_token || payload.token;
    const claims = await verifyGoogleCredential(credential);
    let result;
    try {
      result = bindGoogleIdentity(db, user.user_id, claims, { uid, now });
    } catch (error) {
      if (error instanceof GoogleIdTokenError) fail(error.message, error.code, error.status);
      throw error;
    }
    if (result.status === "already_bound") {
      return { status: "ok", message: "此 Google 帳號已綁定於您的會員身分。" };
    }
    return { status: "ok", message: "Google 帳號綁定成功！" };
  }

  async function sendPhoneOtp(user, payload) {
    const phone = String(payload.phone || "").trim().replace(/[\s\-()]/g, "");
    if (!/^(?:\+?886|0)?9\d{8}$|^\+?[1-9]\d{7,14}$/.test(phone)) {
      fail("請輸入有效的手機號碼格式（例如 0912345678 或 +886912345678）。", "INVALID_PHONE", 400);
    }
    enforceRateLimit(`phone:otp:user:${user.user_id}`, AUTH_LIMITS.mailPerEmail);
    const normalizedPhone = phone.startsWith("09") && phone.length === 10 ? `+886${phone.slice(1)}` : (phone.startsWith("+") ? phone : `+${phone}`);
    const existingPhoneOwner = db.prepare("SELECT user_id FROM user_identities WHERE provider='phone' AND provider_uid=?").get(normalizedPhone);
    if (existingPhoneOwner && existingPhoneOwner.user_id !== user.user_id) {
      fail("此手機號碼已綁定於其他會員帳號。", "PHONE_ALREADY_BOUND", 409);
    }
    const { code, expiresAt } = issueVerificationToken(user.user_id, `phone:${normalizedPhone}`, "phone_verify");
    let smsDelivered = false;
    const smsWebhook = env.SMS_WEBHOOK_URL || "";
    if (smsWebhook) {
      try {
        const smsRes = await fetch(smsWebhook, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(env.SMS_WEBHOOK_BEARER ? { Authorization: `Bearer ${env.SMS_WEBHOOK_BEARER}` } : {}) },
          body: JSON.stringify({ to: normalizedPhone, message: `StyleMatch AI 手機驗證碼：${code}（15 分鐘內有效）` }),
          signal: AbortSignal.timeout(10000),
        });
        smsDelivered = smsRes.ok;
      } catch { smsDelivered = false; }
    }
    if (!smsDelivered && smtpHost && smtpFrom && user.email) {
      try {
        await sendSmtpMail({
          to: user.email,
          subject: "StyleMatch AI 手機驗證碼備援通知",
          text: `您正在綁定手機號碼 ${normalizedPhone}，驗證碼為：${code}（15 分鐘內有效）。`,
          html: `<p>您正在綁定手機號碼 <strong>${normalizedPhone}</strong>，驗證碼為：<strong>${code}</strong>（15 分鐘內有效）。</p>`,
          attachments: [],
        });
      } catch { /* fallback to sandbox preview */ }
    }
    return {
      status: "ok",
      phone: normalizedPhone,
      expires_at: expiresAt,
      sms_delivered: smsDelivered,
      sandbox_mode: !smsDelivered,
      dev_code: !smsDelivered ? code : undefined,
      message: smsDelivered ? `簡訊驗證碼已寄送至 ${normalizedPhone}。` : "尚未串接電信商簡訊閘道；已產生測試驗證碼（15 分鐘內有效）。",
    };
  }

  function verifyPhoneOtp(user, payload) {
    const rawPhone = String(payload.phone || "").trim().replace(/[\s\-()]/g, "");
    const code = String(payload.code || "").trim();
    const normalizedPhone = rawPhone.startsWith("09") && rawPhone.length === 10 ? `+886${rawPhone.slice(1)}` : (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`);
    if (!normalizedPhone || !code) fail("請提供手機號碼與驗證碼。", "MISSING_VERIFICATION_FIELDS", 400);
    const at = now();
    const tokenRow = db.prepare(`
      SELECT * FROM user_verification_tokens
      WHERE user_id=? AND email=? AND code=? AND token_type='phone_verify' AND used_at IS NULL AND expires_at>?
      ORDER BY id DESC LIMIT 1
    `).get(user.user_id, `phone:${normalizedPhone}`, code, at);
    if (!tokenRow) fail("簡訊驗證碼無效或已過期，請重新發送。", "INVALID_OR_EXPIRED_CODE", 400);
    const existing = db.prepare("SELECT * FROM user_identities WHERE provider='phone' AND provider_uid=?").get(normalizedPhone);
    if (existing && existing.user_id !== user.user_id) fail("此手機號碼已綁定於其他帳號。", "PHONE_ALREADY_BOUND", 409);

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE user_verification_tokens SET used_at=? WHERE id=?").run(at, tokenRow.id);
      db.prepare("DELETE FROM user_identities WHERE user_id=? AND provider='phone'").run(user.user_id);
      db.prepare("INSERT INTO user_identities (identity_id,user_id,provider,provider_uid,credential,identity_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(uid("ident"), user.user_id, "phone", normalizedPhone, null, JSON.stringify({ verified_at: at }), at, at);
      db.exec("COMMIT");
    } catch (err) { db.exec("ROLLBACK"); throw err; }
    return { status: "ok", provider: "phone", phone: normalizedPhone, message: "手機簡訊 OTP 綁定成功！" };
  }

  async function bindLineAccount(user, payload) {
    let lineUserId = String(payload.line_user_id || payload.line_id || "").trim();
    const displayName = String(payload.display_name || payload.name || "").trim().slice(0, 60);
    if (!lineUserId && payload.id_token && env.LINE_CHANNEL_ID) {
      try {
        const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ id_token: String(payload.id_token), client_id: env.LINE_CHANNEL_ID }),
        });
        const verified = await verifyRes.json();
        if (verifyRes.ok && verified.sub) lineUserId = verified.sub;
      } catch { /* fall through to validation */ }
    }
    if (!lineUserId || lineUserId.length < 3 || lineUserId.length > 80) {
      fail("請輸入有效的 LINE User ID 或官方帳號綁定識別碼（至少 3 字元）。", "INVALID_LINE_ID", 400);
    }
    const existing = db.prepare("SELECT * FROM user_identities WHERE provider='line' AND provider_uid=?").get(lineUserId);
    if (existing && existing.user_id !== user.user_id) fail("此 LINE 帳號已綁定於其他會員。", "LINE_ALREADY_BOUND", 409);
    const at = now();
    db.prepare("DELETE FROM user_identities WHERE user_id=? AND provider='line'").run(user.user_id);
    db.prepare("INSERT INTO user_identities (identity_id,user_id,provider,provider_uid,credential,identity_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(uid("ident"), user.user_id, "line", lineUserId, null, JSON.stringify({ display_name: displayName || lineUserId, bound_at: at }), at, at);
    return { status: "ok", provider: "line", line_user_id: lineUserId, message: "LINE 官方帳號連動綁定成功！" };
  }

  function hashTokenForRateLimit(token) {
    return createHash("sha256").update(token).digest("hex");
  }

  return {
    authLimiter,
    enforceRateLimit,
    hashTokenForRateLimit,
    resolveRealClientIp,
    sanitizeUser,
    signUserToken,
    verifyUserToken,
    getAuthUser,
    issueGoogleExchangeCode,
    consumeGoogleExchangeCode,
    completeGoogleSignIn,
    registerWithEmail,
    loginWithPassword,
    verifyEmailCode,
    resendVerificationCode,
    forgotPassword,
    resetPassword,
    changePassword,
    bindGoogleAccount,
    sendPhoneOtp,
    verifyPhoneOtp,
    bindLineAccount,
  };
}
