import { OAuth2Client } from "google-auth-library";

export const GOOGLE_ISSUERS = ["accounts.google.com", "https://accounts.google.com"];

export class GoogleIdTokenError extends Error {
  constructor(message, code, status = 401) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// Verifies a Google Identity Services ID token server-side.
// `client` / `testCerts` are injectable so tests can supply fixed signing certificates.
export function createGoogleIdTokenVerifier({ clientId, client, testCerts } = {}) {
  if (!clientId) return null;
  let oauthClient = client;
  if (!oauthClient) {
    oauthClient = new OAuth2Client({ clientId });
    if (testCerts && typeof testCerts === "object") {
      oauthClient.getFederatedSignonCertsAsync = async () => ({
        certs: testCerts,
        format: "PEM",
      });
    }
  }
  return async function verifyGoogleIdToken(idToken) {
    if (!idToken || typeof idToken !== "string" || idToken.split(".").length !== 3) {
      throw new GoogleIdTokenError("Google 憑證格式無效。", "INVALID_GOOGLE_CREDENTIAL", 400);
    }
    let payload;
    try {
      const ticket = await oauthClient.verifyIdToken({ idToken, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      throw new GoogleIdTokenError("無法驗證 Google 登入憑證，請重新登入。", "GOOGLE_VERIFY_FAILED", 401);
    }
    if (!payload || !GOOGLE_ISSUERS.includes(payload.iss)) {
      throw new GoogleIdTokenError("Google 憑證發行者不符。", "GOOGLE_VERIFY_FAILED", 401);
    }
    if (payload.aud !== clientId) {
      throw new GoogleIdTokenError("Google 憑證對象不符。", "GOOGLE_VERIFY_FAILED", 401);
    }
    if (!payload.exp || Number(payload.exp) * 1000 <= Date.now()) {
      throw new GoogleIdTokenError("Google 憑證已過期，請重新登入。", "GOOGLE_VERIFY_FAILED", 401);
    }
    if (!payload.sub) {
      throw new GoogleIdTokenError("Google 憑證缺少帳號識別。", "GOOGLE_VERIFY_FAILED", 401);
    }
    if (payload.email_verified !== true || !payload.email) {
      throw new GoogleIdTokenError("此 Google 帳號的電子信箱尚未驗證，無法登入。", "GOOGLE_EMAIL_UNVERIFIED", 403);
    }
    return {
      sub: String(payload.sub),
      email: String(payload.email).toLowerCase(),
      email_verified: true,
      name: payload.name || String(payload.email).split("@")[0],
      picture: payload.picture || "",
    };
  };
}

// Resolves which account a verified Google identity signs into.
// Rule: identities are keyed by Google `sub`. An existing account with the same Email is
// linked automatically only when it has no other login identity; otherwise the owner must
// sign in with the existing method and bind Google from the profile page.
export function resolveGoogleSignIn(db, claims, { uid, now }) {
  const at = now();
  const identity = db.prepare("SELECT * FROM user_identities WHERE provider = 'google' AND provider_uid = ?").get(claims.sub);
  if (identity) {
    const user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(identity.user_id);
    if (user) return { user, outcome: "existing_identity" };
  }

  const sameEmail = db.prepare("SELECT * FROM users WHERE email = ?").get(claims.email);
  const insertIdentity = (userId) => db.prepare(`
    INSERT INTO user_identities (identity_id, user_id, provider, provider_uid, identity_data, created_at, updated_at)
    VALUES (?, ?, 'google', ?, ?, ?, ?)
  `).run(uid("ident"), userId, claims.sub, JSON.stringify(claims), at, at);

  if (sameEmail) {
    const otherIdentities = db.prepare("SELECT count(*) c FROM user_identities WHERE user_id = ?").get(sameEmail.user_id).c;
    if (otherIdentities > 0) {
      throw new GoogleIdTokenError(
        "此電子信箱已註冊會員。請先以原登入方式登入，再至「個人中心 > 多元身分綁定」連結 Google 帳號。",
        "GOOGLE_LINK_REQUIRES_LOGIN",
        409,
      );
    }
    insertIdentity(sameEmail.user_id);
    db.prepare("UPDATE users SET email_verified = 1, updated_at = ? WHERE user_id = ?").run(at, sameEmail.user_id);
    return { user: db.prepare("SELECT * FROM users WHERE user_id = ?").get(sameEmail.user_id), outcome: "linked_credentialless_account" };
  }

  const userId = uid("usr");
  db.prepare(`
    INSERT INTO users (user_id, email, email_verified, name, avatar_url, tier, role, token_version, created_at, updated_at)
    VALUES (?, ?, 1, ?, ?, 'free', 'user', 1, ?, ?)
  `).run(userId, claims.email, claims.name || "", claims.picture || "", at, at);
  insertIdentity(userId);
  return { user: db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId), outcome: "created" };
}

export function bindGoogleIdentity(db, userId, claims, { uid, now }) {
  const existing = db.prepare("SELECT * FROM user_identities WHERE provider = 'google' AND provider_uid = ?").get(claims.sub);
  if (existing) {
    if (existing.user_id === userId) return { status: "already_bound" };
    throw new GoogleIdTokenError("此 Google 帳號已被其他 StyleMatch 會員綁定。", "GOOGLE_ALREADY_BOUND", 409);
  }
  const ownGoogle = db.prepare("SELECT count(*) c FROM user_identities WHERE user_id = ? AND provider = 'google'").get(userId).c;
  if (ownGoogle > 0) {
    throw new GoogleIdTokenError("您的會員身分已綁定其他 Google 帳號。", "GOOGLE_ALREADY_LINKED", 409);
  }
  const at = now();
  db.prepare(`
    INSERT INTO user_identities (identity_id, user_id, provider, provider_uid, identity_data, created_at, updated_at)
    VALUES (?, ?, 'google', ?, ?, ?, ?)
  `).run(uid("ident"), userId, claims.sub, JSON.stringify(claims), at, at);
  return { status: "bound" };
}
