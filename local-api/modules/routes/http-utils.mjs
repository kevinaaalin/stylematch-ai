import { clientIp } from "../../auth-security.mjs";

export function createHttpHelpers({ allowedOrigins, fail }) {
  function corsHeaders(req) {
    const origin = req.headers.origin;
    return {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "http://127.0.0.1:4173",
      Vary: "Origin",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match, X-Tenant-Id, X-Organization-Id, X-User-Id, X-Member-Tier, X-Certified-Member-Type, X-Case-Role, X-Server-Role, X-Case-Authorization, X-Purpose, X-Consent-Ref, X-Trace-Id, Idempotency-Key, X-Support-Token, X-Ai-Task-Token, X-Render-Capability, X-Capability-Token",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    };
  }

  function send(req, res, status, value) {
    res.writeHead(status, corsHeaders(req));
    res.end(JSON.stringify(value, null, 2));
  }

  async function readBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (!chunks.length) return {};
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      fail("Request body must be valid JSON.", "INVALID_JSON");
    }
  }

  async function readRawBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
  }

  async function readFormBody(req, maxBytes = 65536) {
    const chunks = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        fail("表單資料大小超過上限。", "PAYLOAD_TOO_LARGE", 413);
      }
      chunks.push(chunk);
    }
    return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  }

  function isPublicTrialRoute(req, url) {
    return url.pathname.startsWith("/api/v1/stylematch/videomcp/")
      || url.pathname === "/api/v1/stylematch/style-test-deliveries"
      || (req.method === "GET" && /^\/api\/v1\/stylematch\/style-test-deliveries\/stbg_[A-Za-z0-9_-]+$/.test(url.pathname))
      || url.pathname === "/api/v1/stylematch/budget-estimate"
      || url.pathname === "/api/v1/stylematch/notifications/email"
      || url.pathname === "/api/v1/stylematch/twcid/members"
      || url.pathname === "/api/v1/points/pricing"
      || url.pathname.startsWith("/api/v1/stylematch/workspace/")
      || (Boolean(req.authUser) && /^\/api\/v1\/stylematch\/(?:projects\/[^/]+\/(?:payment-orders|twcid\/matches|budget-estimate|budget-scenarios|structured-spaces(?::parse)?|layouts(?::generate)?|approved-assets|local-artifacts\/[^/]+|connectors\/[^/]+\/(?:session|packages)|proposal-snapshots|budget-map)|stylemix\/analyze|payment-orders\/[^/]+\/confirm|twcid\/matches\/[^/]+\/confirm|structured-spaces\/[^/]+\/(?:approve|corrections)|layouts\/[^/]+\/approve|approved-assets\/[^/]+\/approve|local-artifacts\/[^/]+\/approve|proposal-snapshots\/[^/]+\/approve|connectors\/[^/]+\/(?:scenes|render)|viewsets\/validate)/.test(url.pathname));
  }

  function isAuthOrUserRoute(url) {
    return url.pathname.startsWith("/api/v1/auth/")
      || url.pathname.startsWith("/api/v1/user/")
      || url.pathname.startsWith("/api/v1/admin/");
  }

  function assertCaseGuard(req, url, ctx, auth) {
    const isCaseRequest = url.pathname === "/api/v1/isafe/cases"
      || url.pathname === "/api/cases"
      || url.pathname === "/api/v1/outbox-events"
      || url.pathname.startsWith("/api/v1/isafe/cases/")
      || url.pathname.startsWith("/api/cases/")
      || url.pathname.startsWith("/api/v1/project/")
      || (url.pathname.startsWith("/api/v1/ai/image-tasks") && !url.pathname.endsWith("/image"))
      || ["/api/v1/handovers", "/api/handoffs/isafe", "/api/v1/isafe/case-create", "/api/v1/isafe/direct-intakes"].includes(url.pathname);
    if (isCaseRequest) auth.assertCaseRequestContext(req);
    const scopedCaseRequest = url.pathname.match(/^\/(?:api\/v1\/isafe\/cases|api\/cases)\/([^/]+)/);
    if (scopedCaseRequest) auth.assertCaseAuthorization(decodeURIComponent(scopedCaseRequest[1]), ctx);
  }

  return {
    clientIp,
    corsHeaders,
    send,
    readBody,
    readRawBody,
    readFormBody,
    isPublicTrialRoute,
    isAuthOrUserRoute,
    assertCaseGuard,
  };
}
