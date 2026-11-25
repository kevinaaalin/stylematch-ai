import { timingSafeEqual } from "node:crypto";
import { parseCookieHeader, resolveSafePublicOrigin } from "../auth/identity-service.mjs";

/**
 * HTTP Route Group: `/api/v1/auth/*` and `/api/v1/user/*`
 * (Email/scrypt auth, Google Sign-In/callback/exchange, profile, isolated user space,
 * multi-identity phone/LINE binding, subscription, and payment methods).
 */
export function createAuthUserRoutes({
  auth,
  ledger,
  outputs,
  handoffProject,
  db,
  now,
  env = process.env,
  send,
  readBody,
  readFormBody,
  fail,
}) {
  return async function handleAuthUserRoutes(req, res, url) {
    if (req.method === "GET" && url.pathname === "/api/v1/auth/me") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, { user: auth.sanitizeUser(user) });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/register") {
      return send(req, res, 201, await auth.registerWithEmail(await readBody(req), req));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/login") {
      return send(req, res, 200, auth.loginWithPassword(await readBody(req), req));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/verify-email") {
      return send(req, res, 200, auth.verifyEmailCode(await readBody(req), req));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/resend-code") {
      return send(req, res, 200, await auth.resendVerificationCode(await readBody(req), req));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/forgot-password") {
      return send(req, res, 200, await auth.forgotPassword(await readBody(req), req));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/reset-password") {
      return send(req, res, 200, auth.resetPassword(await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/logout") {
      const user = auth.getAuthUser(req, false);
      if (user) db.prepare("UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE user_id = ?").run(now(), user.user_id);
      return send(req, res, 200, { status: "ok" });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/google") {
      const payload = await readBody(req);
      const credential = payload.credential || payload.id_token || payload.token;
      const { user, token, first_login_bonus } = await auth.completeGoogleSignIn(credential, req);
      return send(req, res, 200, { status: "ok", token, user: auth.sanitizeUser(user), first_login_bonus });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/google/callback") {
      const publicOrigin = resolveSafePublicOrigin(req, env);
      const redirectError = (message) => {
        res.writeHead(303, { Location: `${publicOrigin}/?google_auth_error=${encodeURIComponent(message)}`, "Cache-Control": "no-store" });
        return res.end();
      };
      try {
        const params = await readFormBody(req, 65536);
        const bodyCsrf = String(params.get("g_csrf_token") || "").trim();
        const credential = String(params.get("credential") || "").trim();
        if (!bodyCsrf) return redirectError("Google 登入安全驗證失敗（缺少 CSRF Token），請重新登入。");
        const cookies = parseCookieHeader(req.headers.cookie);
        const cookieCsrf = cookies.g_csrf_token;
        if (cookieCsrf !== undefined) {
          const expectedBuf = Buffer.from(String(cookieCsrf), "utf8");
          const actualBuf = Buffer.from(bodyCsrf, "utf8");
          if (!expectedBuf.length || expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
            return redirectError("Google 登入安全驗證失敗（CSRF 驗證不符），請重新登入。");
          }
        } else {
          const reqOrigin = String(req.headers.origin || "");
          const reqReferer = String(req.headers.referer || "");
          const fromGoogle = reqOrigin === "https://accounts.google.com" || reqReferer.startsWith("https://accounts.google.com/");
          if (!fromGoogle) return redirectError("Google 登入安全驗證失敗（來源驗證未通過），請重新登入。");
        }
        if (!credential) return redirectError("未收到 Google 登入憑證，請重新嘗試。");
        const { user, token, first_login_bonus } = await auth.completeGoogleSignIn(credential, req);
        const code = auth.issueGoogleExchangeCode({ token, userId: user.user_id, firstLoginBonus: first_login_bonus });
        res.writeHead(303, { Location: `${publicOrigin}/?google_auth_code=${encodeURIComponent(code)}`, "Cache-Control": "no-store" });
        return res.end();
      } catch (error) {
        const safeMessage = error?.status && error.status < 500 && error.message ? error.message : "Google 登入失敗，請稍後再試。";
        return redirectError(safeMessage);
      }
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/google/exchange") {
      const payload = await readBody(req);
      const entry = auth.consumeGoogleExchangeCode(payload.code);
      const user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(entry.user_id);
      if (!user) fail("找不到會員帳號，請重新登入。", "INVALID_OR_EXPIRED_CODE", 400);
      return send(req, res, 200, { status: "ok", token: entry.token, user: auth.sanitizeUser(user), first_login_bonus: entry.first_login_bonus || null });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/profile") {
      const user = auth.getAuthUser(req, true);
      const identities = db.prepare("SELECT provider, provider_uid, created_at FROM user_identities WHERE user_id = ?").all(user.user_id);
      return send(req, res, 200, {
        user: auth.sanitizeUser(user),
        identities: identities.map((i) => ({
          provider: i.provider,
          provider_uid: i.provider === "password" ? i.provider_uid : (i.provider_uid.slice(0, 4) + "..." + i.provider_uid.slice(-4)),
          created_at: i.created_at,
        })),
      });
    }

    if (req.method === "PUT" && url.pathname === "/api/v1/user/profile") {
      const user = auth.getAuthUser(req, true);
      const payload = await readBody(req);
      const name = payload.name !== undefined ? String(payload.name).trim() : user.name;
      const avatarUrl = payload.avatar_url !== undefined ? String(payload.avatar_url).trim() : user.avatar_url;
      db.prepare("UPDATE users SET name = ?, avatar_url = ?, updated_at = ? WHERE user_id = ?").run(name, avatarUrl, now(), user.user_id);
      const updated = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user.user_id);
      return send(req, res, 200, { status: "ok", user: auth.sanitizeUser(updated), message: "個人資料已儲存更新" });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/change-password") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, auth.changePassword(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/google") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, await auth.bindGoogleAccount(user, await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/projects") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, handoffProject.listUserProjects(user));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/projects/sync") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, handoffProject.syncUserProjects(user, await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/generations") {
      const user = auth.getAuthUser(req, true);
      const rows = db.prepare("SELECT * FROM ai_image_tasks WHERE user_id = ? ORDER BY created_at DESC").all(user.user_id);
      return send(req, res, 200, { tasks: rows.map(outputs.serializeImageTask) });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/phone/send") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, await auth.sendPhoneOtp(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/phone/verify") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, auth.verifyPhoneOtp(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/line") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, await auth.bindLineAccount(user, await readBody(req)));
    }

    const identityDeleteMatch = url.pathname.match(/^\/api\/v1\/user\/identities\/(phone|line|google)$/);
    if (req.method === "DELETE" && identityDeleteMatch) {
      const user = auth.getAuthUser(req, true);
      const provider = identityDeleteMatch[1];
      const total = db.prepare("SELECT COUNT(*) count FROM user_identities WHERE user_id=?").get(user.user_id).count;
      if (total <= 1) fail("無法解除唯一的登入身分綁定。", "CANNOT_UNBIND_LAST_IDENTITY", 409);
      const resDel = db.prepare("DELETE FROM user_identities WHERE user_id=? AND provider=?").run(user.user_id, provider);
      return send(req, res, 200, { status: "ok", provider, removed: Number(resDel.changes) > 0, message: `已解除 ${provider} 身分綁定` });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/subscription") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, { subscription: ledger.getUserSubscription(user) });
    }

    if (req.method === "PUT" && url.pathname === "/api/v1/user/subscription") {
      const user = auth.getAuthUser(req, true);
      const { subscription, updatedUser } = ledger.updateUserSubscription(user, await readBody(req));
      return send(req, res, 200, { status: "ok", subscription, user: auth.sanitizeUser(updatedUser) });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/payment-methods") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, ledger.listUserPaymentMethods(user));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/payment-methods") {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 201, ledger.createUserPaymentMethod(user, await readBody(req)));
    }

    const paymentMethodItemMatch = url.pathname.match(/^\/api\/v1\/user\/payment-methods\/([^/]+)$/);
    if (req.method === "DELETE" && paymentMethodItemMatch) {
      const user = auth.getAuthUser(req, true);
      return send(req, res, 200, ledger.deleteUserPaymentMethod(user, decodeURIComponent(paymentMethodItemMatch[1])));
    }

    return false;
  };
}
