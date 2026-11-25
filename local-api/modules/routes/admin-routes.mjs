/**
 * HTTP Route Group: Stripe webhook, Support chat, Points pricing/spend,
 * and Admin Console endpoints (`/api/v1/admin/*`, outputs, warm-renew/warm-stop).
 */
export function createAdminRoutes({
  auth,
  ledger,
  outputs,
  supportService,
  warmManager,
  productionAdapters,
  send,
  readBody,
  readRawBody,
  corsHeaders,
  clientIp,
}) {
  async function handlePreAuthSupportAndWebhook(req, res, url) {
    if (req.method === "POST" && url.pathname === "/api/v1/payments/stripe/webhook") {
      const rawBody = await readRawBody(req);
      if (!ledger.verifyStripeSignature(rawBody, req.headers["stripe-signature"])) {
        return send(req, res, 400, { status: "invalid_signature" });
      }
      const event = JSON.parse(rawBody);
      if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
        ledger.fulfillCheckoutSession(event.data.object);
        productionAdapters.fulfillProjectPayment(event.data.object);
      }
      return send(req, res, 200, { received: true });
    }

    if (req.method === "POST" && url.pathname === "/api/support/inbound") {
      const rawBody = await readRawBody(req);
      const result = supportService.inbound(rawBody, req.headers, clientIp(req));
      return send(req, res, result.status, { code: result.code });
    }

    if (url.pathname.startsWith("/api/v1/support/")) {
      const ip = clientIp(req);
      auth.enforceRateLimit(`support:ip:${ip}`, { limit: 240, windowMs: 10 * 60_000 });
      const token = String(req.headers["x-support-token"] || "");
      if (req.method === "GET" && url.pathname === "/api/v1/support/status") return send(req, res, 200, supportService.status());
      if (req.method === "POST" && url.pathname === "/api/v1/support/start") {
        auth.enforceRateLimit(`support:start:${ip}`, { limit: 5, windowMs: 60 * 60_000 });
        const body = await readBody(req);
        return send(req, res, 201, supportService.start({ name: body.name, honeypot: body.website }));
      }
      if (req.method === "POST" && url.pathname === "/api/v1/support/messages") {
        auth.enforceRateLimit(`support:send:${ip}`, { limit: 20, windowMs: 10 * 60_000 });
        if (token) auth.enforceRateLimit(`support:send:token:${auth.hashTokenForRateLimit(token)}`, { limit: 10, windowMs: 10 * 60_000 });
        const body = await readBody(req);
        return send(req, res, 201, await supportService.send(token, { text: body.text, honeypot: body.website }));
      }
      if (req.method === "GET" && url.pathname === "/api/v1/support/messages") return send(req, res, 200, supportService.poll(token, { afterSeq: url.searchParams.get("after") }));
      if (req.method === "POST" && url.pathname === "/api/v1/support/end") return send(req, res, 200, supportService.end(token));
    }

    return false;
  }

  async function handlePointsAndAdmin(req, res, url) {
    if (req.method === "GET" && url.pathname === "/api/v1/points/pricing") {
      return send(req, res, 200, ledger.getPricingResponse());
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/points") {
      const user = auth.getAuthUser(req, true);
      const limit = Number(url.searchParams.get("limit")) || 50;
      return send(req, res, 200, ledger.getUserPointsSummary(user.user_id, limit));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/points/spend") {
      const member = auth.requireVerifiedMember(req);
      const body = await readBody(req);
      return send(req, res, 200, ledger.spendDirectWithUsageCost(member, body));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/members") {
      auth.assertAdminUser(req);
      const q = url.searchParams.get("q") || "";
      return send(req, res, 200, ledger.listAdminMembers({ q }));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/admin/members/topup-by-email") {
      const admin = auth.assertAdminUser(req);
      const body = await readBody(req);
      const result = ledger.topupByEmail({ email: body.email, amount: Number(body.amount), note: body.note, operatorUserId: admin.user_id });
      return send(req, res, 200, { status: "ok", ...result });
    }

    const adminMemberTopupMatch = url.pathname.match(/^\/api\/v1\/admin\/members\/([^/]+)\/points\/topup$/);
    if (req.method === "POST" && adminMemberTopupMatch) {
      const admin = auth.assertAdminUser(req);
      const targetUserId = decodeURIComponent(adminMemberTopupMatch[1]);
      const body = await readBody(req);
      const result = ledger.topupOrAdjust({ targetUserId, amount: Number(body.amount), note: body.note, operatorUserId: admin.user_id });
      return send(req, res, 200, { status: "ok", ...result });
    }

    const adminMemberRoleMatch = url.pathname.match(/^\/api\/v1\/admin\/members\/([^/]+)\/role$/);
    if (req.method === "PUT" && adminMemberRoleMatch) {
      auth.assertAdminUser(req);
      const targetUserId = decodeURIComponent(adminMemberRoleMatch[1]);
      const body = await readBody(req);
      const updated = ledger.updateMemberRole({ targetUserId, isAdmin: body.is_admin, memberTier: body.member_tier });
      return send(req, res, 200, { status: "ok", user: auth.sanitizeUser(updated) });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/points/transactions") {
      auth.assertAdminUser(req);
      return send(req, res, 200, ledger.listAdminTransactions({
        userId: url.searchParams.get("user_id") || "",
        txType: url.searchParams.get("tx_type") || "",
        limit: Number(url.searchParams.get("limit")) || 100,
      }));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/usage-costs") {
      auth.assertAdminUser(req);
      return send(req, res, 200, ledger.listUsageCosts({
        limit: Number(url.searchParams.get("limit")) || 100,
        userId: url.searchParams.get("user_id") || "",
        featureKey: url.searchParams.get("feature_key") || "",
      }));
    }

    if (url.pathname === "/api/v1/admin/point-grants/expiries" && ["GET", "POST"].includes(req.method)) {
      const admin = auth.assertAdminUser(req);
      if (req.method === "GET") {
        return send(req, res, 200, ledger.listGrantExpiries({
          status: url.searchParams.get("status") || "",
          userId: url.searchParams.get("user_id") || "",
        }));
      }
      const body = await readBody(req);
      const result = ledger.registerGrantExpiry({
        sourceTxId: body.source_tx_id,
        expiresAt: body.expires_at,
        revertTierTo: body.revert_tier_to || null,
        revertPlanIdTo: body.revert_plan_id_to || null,
        note: body.note,
        createdBy: admin.user_id,
      });
      return send(req, res, 201, { status: "scheduled", ...result });
    }

    const adminGrantExpiryCancelMatch = url.pathname.match(/^\/api\/v1\/admin\/point-grants\/expiries\/(\d+)\/cancel$/);
    if (req.method === "POST" && adminGrantExpiryCancelMatch) {
      const admin = auth.assertAdminUser(req);
      return send(req, res, 200, { status: "cancelled", ...ledger.cancelGrantExpiry({ id: Number(adminGrantExpiryCancelMatch[1]), operatorUserId: admin.user_id }) });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/ip-audit") {
      auth.assertAdminUser(req);
      return send(req, res, 200, ledger.listAdminIpAudit({
        limit: Number(url.searchParams.get("limit")) || 100,
        flaggedOnly: url.searchParams.get("flagged_only") || "",
        ip: url.searchParams.get("ip") || "",
      }));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/outputs") {
      auth.assertAdminUser(req);
      return send(req, res, 200, outputs.adminOutputs.list(Object.fromEntries(url.searchParams)));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/admin/vgpu/warm-renew") {
      auth.assertAdminUser(req);
      const body = await readBody(req);
      const result = await warmManager.manualRenew({ leaseId: typeof body?.lease_id === "string" ? body.lease_id : undefined });
      return send(req, res, result.status === "error" ? 502 : 200, result);
    }

    if (req.method === "POST" && url.pathname === "/api/v1/admin/vgpu/warm-stop") {
      auth.assertAdminUser(req);
      const body = await readBody(req);
      const result = await warmManager.manualStop({
        leaseId: typeof body?.lease_id === "string" ? body.lease_id : undefined,
        stopAfterCurrent: typeof body?.stop_after_current === "boolean" ? body.stop_after_current : undefined,
      });
      return send(req, res, result.status === "error" ? 502 : 200, result);
    }

    const adminOutputImageMatch = url.pathname.match(/^\/api\/v1\/admin\/outputs\/(image_task|render)\/([^/]+)\/(image|before|thumb)$/);
    if (req.method === "GET" && adminOutputImageMatch) {
      auth.assertAdminUser(req);
      const kind = adminOutputImageMatch[1];
      const id = decodeURIComponent(adminOutputImageMatch[2]);
      const variant = adminOutputImageMatch[3];
      if (variant === "thumb") {
        const thumb = await outputs.adminOutputs.readThumb(kind, id);
        const headers = {
          "Content-Type": thumb.contentType || "image/webp",
          "Cache-Control": "private, max-age=86400, immutable",
          ETag: thumb.etag,
          "X-StyleMatch-Thumb": thumb.thumbStatus,
          "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"],
          "Access-Control-Expose-Headers": "ETag, X-StyleMatch-Thumb",
        };
        const ifNoneMatch = String(req.headers["if-none-match"] || "").trim();
        const etagBare = String(thumb.etag || "").replace(/^W\//, "");
        const matched = ifNoneMatch === "*"
          || ifNoneMatch.split(",").some((part) => {
            const candidate = part.trim();
            return candidate === thumb.etag || candidate.replace(/^W\//, "") === etagBare;
          });
        if (matched && thumb.etag) {
          res.writeHead(304, headers);
          return res.end();
        }
        res.writeHead(200, { ...headers, "Content-Length": thumb.bytes.length });
        return res.end(thumb.bytes);
      }
      const output = await outputs.adminOutputs.readImage(kind, id, variant);
      res.writeHead(200, {
        "Content-Type": output.contentType || "image/png",
        "Content-Length": output.bytes.length,
        "Cache-Control": "private, no-store",
        "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"],
      });
      return res.end(output.bytes);
    }

    return false;
  }

  return { handlePreAuthSupportAndWebhook, handlePointsAndAdmin };
}
