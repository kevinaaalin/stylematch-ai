import { timingSafeEqual } from "node:crypto";
import { authenticateOidcRequest } from "../../oidc-auth.mjs";
import { createIdentityService } from "./identity-service.mjs";

const PROJECT_NOT_FOUND_MESSAGE = "找不到此專案的雲端紀錄，請到『我的專案』按『同步至雲端』後再試。";
const MEMBER_PROJECT_SNAPSHOT_MAX_BYTES = 64 * 1024;
const MEMBER_PROJECT_SNAPSHOT_FIELDS = [
  "id", "project_id", "stylematch_project_id", "case_code", "status", "match_status", "stage_status", "current_stage",
  "service_option", "house_type", "room_layout", "square_footage", "budget_range", "trace_id", "correlation_id",
  "created_at", "updated_at",
];

const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

/**
 * A1 Authorize Request Principal Facade.
 * Coordinates OIDC, member JWT sessions, rate limiting, verified member gates,
 * and case/project/task ABAC without upward module dependencies.
 */
export function createAuthService({
  db,
  env = process.env,
  now,
  uid,
  fail,
  localToken,
  defaultTenant,
  defaultOrganization,
  mailConfig,
  sendSmtpMail,
  ledger,
  getCaseRow,
  upsertProject,
  emitEvent,
}) {
  const oidcIssuer = env.OIDC_ISSUER || "";
  const oidcAudience = env.OIDC_AUDIENCE || "";
  const allowAnonStyleTestAi = env.STYLEMATCH_ALLOW_ANON_STYLETEST_AI === "true";

  const identity = createIdentityService({
    db,
    env,
    now,
    uid,
    fail,
    mailConfig,
    sendSmtpMail,
    ledger,
  });

  function isAuthenticatedRenderUser(req) {
    if (req.oidcClaims || req.authUser) return true;
    return !oidcIssuer && req.headers.authorization === `Bearer ${localToken}` && Boolean(String(req.headers["x-user-id"] || "").trim());
  }

  function assertAdminUser(req) {
    const user = req.authUser || identity.getAuthUser(req, false);
    if (!user) fail("請先登入管理員帳號。", "UNAUTHORIZED", 401);
    if (!ledger.isAdminUser(user)) fail("此功能僅限系統管理員操作。", "ADMIN_REQUIRED", 403);
    return user;
  }

  function requestContext(req) {
    const claims = req.oidcClaims || {};
    return {
      tenant_id: claims.tenant_id || req.headers["x-tenant-id"] || defaultTenant,
      organization_id: claims.organization_id || req.headers["x-organization-id"] || defaultOrganization,
      user_id: claims.sub || req.headers["x-user-id"] || "local-admin",
      member_tier: claims.member_tier || req.headers["x-member-tier"] || "headquarter",
      certified_member_type: req.headers["x-certified-member-type"] || null,
      case_role: claims.role || req.headers["x-case-role"] || "reviewer",
      server_role: claims.server_role || req.headers["x-server-role"] || null,
      case_authorization: claims.case_authorization || req.headers["x-case-authorization"] || null,
      purpose: req.headers["x-purpose"] || "local_trial",
      consent_ref: req.headers["x-consent-ref"] || "consent_local_trial",
      trace_id: req.headers["x-trace-id"] || uid("tr"),
      idempotency_key: req.headers["idempotency-key"] || uid("idem"),
    };
  }

  async function attachRequestIdentity(req, ctx) {
    req.oidcClaims = await authenticateOidcRequest(req, { issuer: oidcIssuer, audience: oidcAudience });
    if (req.oidcClaims) Object.assign(ctx, requestContext(req));
    req.authUser = identity.getAuthUser(req, false);
    if (req.authUser) {
      ctx.user_id = req.authUser.user_id;
      ctx.user_email = req.authUser.email;
      ctx.member_tier = req.authUser.tier;
    }
  }

  function assertRequestContext(req, requireIdempotency = false) {
    if (req.oidcClaims) {
      if (requireIdempotency && !String(req.headers["idempotency-key"] || "").trim()) {
        fail("Idempotency-Key is required for writes.", "REQUEST_CONTEXT_REQUIRED", 400, { missing_headers: ["idempotency-key"] });
      }
      return;
    }
    const required = ["x-tenant-id", "x-organization-id", "x-purpose", "x-consent-ref", "x-trace-id"];
    if (requireIdempotency) required.push("idempotency-key");
    const missing = required.filter((name) => !String(req.headers[name] || "").trim());
    if (missing.length) fail("Required request context is incomplete.", "REQUEST_CONTEXT_REQUIRED", 400, { missing_headers: missing });
  }

  function assertCaseRequestContext(req) {
    if (req.oidcClaims?.server_role === "headquarter" && (req.oidcClaims.case_authorization || req.headers["x-case-authorization"])) return;
    const missing = ["x-server-role", "x-case-role", "x-case-authorization"]
      .filter((name) => !String(req.headers[name] || "").trim());
    if (missing.length) fail("Server role and case authorization are required.", "CASE_AUTHORIZATION_REQUIRED", 403, { missing_headers: missing });
    if (req.headers["x-server-role"] !== "headquarter") {
      fail("Server role is not authorized for the local case API.", "SERVER_ROLE_FORBIDDEN", 403);
    }
  }

  function authorizedCaseRefs(ctx) {
    return new Set(String(ctx.case_authorization || "").split(",").map((value) => value.trim()).filter(Boolean));
  }

  function assertCaseAuthorization(id, ctx) {
    const refs = authorizedCaseRefs(ctx);
    if (refs.has("*") && ctx.server_role === "headquarter") return;
    const row = getCaseRow(id);
    if (!row || (!refs.has(row.isafe_case_id) && !refs.has(row.source_case_code))) {
      fail("Case authorization does not include this case.", "CASE_ACCESS_FORBIDDEN", 403);
    }
  }

  function assertStyleMatchCaseAuthorization(caseCode, ctx) {
    if (!caseCode) return;
    const refs = authorizedCaseRefs(ctx);
    if ((refs.has("*") && ctx.server_role === "headquarter") || refs.has(caseCode)) return;
    fail("Case authorization does not include this StyleMatch case.", "CASE_ACCESS_FORBIDDEN", 403);
  }

  function assertAiTaskAuthorization(aiTaskId, ctx) {
    const task = db.prepare("SELECT case_code FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
    if (!task) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(task.case_code, ctx);
  }

  function assertWriteAccess(req) {
    if (req.oidcClaims) return;
    if (req.headers.authorization !== `Bearer ${localToken}`) {
      const error = new Error("Local write authorization failed.");
      error.status = 401;
      error.code = "AUTHORIZATION_REQUIRED";
      throw error;
    }
  }

  function assertWriteOrVerifiedMember(req) {
    if (req.authUser && Number(req.authUser.email_verified)) return true;
    assertWriteAccess(req);
    return false;
  }

  function requireVerifiedMember(req) {
    const user = req.authUser || identity.getAuthUser(req, false);
    if (!user) fail("請先登入會員帳號後再執行此操作。", "UNAUTHORIZED", 401);
    if (!Number(user.email_verified)) fail("請先完成 Email 驗證後再使用此功能。", "EMAIL_NOT_VERIFIED", 403);
    return user;
  }

  function memberContext(baseCtx, user, ownedRefs = []) {
    return {
      ...baseCtx,
      tenant_id: defaultTenant,
      organization_id: defaultOrganization,
      user_id: user.user_id,
      user_email: user.email,
      member_tier: user.tier || "free",
      certified_member_type: null,
      case_role: "owner",
      server_role: null,
      case_authorization: ownedRefs.filter(Boolean).join(",") || null,
    };
  }

  function findMemberOwnedProject(projectIdOrCode, user) {
    return db.prepare(`SELECT stylematch_project_id, case_code, user_id FROM stylematch_projects
      WHERE (stylematch_project_id=? OR case_code=?) AND user_id=?
      ORDER BY CASE WHEN stylematch_project_id=? THEN 0 ELSE 1 END, id DESC LIMIT 1`)
      .get(projectIdOrCode, projectIdOrCode, user.user_id, projectIdOrCode);
  }

  function failProjectNotOwnedOrMissing(projectIdOrCode) {
    const exists = projectIdOrCode
      ? db.prepare("SELECT 1 FROM stylematch_projects WHERE stylematch_project_id=? OR case_code=? LIMIT 1").get(projectIdOrCode, projectIdOrCode)
      : null;
    if (exists) fail("此專案不屬於目前登入的會員。", "PROJECT_NOT_OWNED", 403);
    fail(PROJECT_NOT_FOUND_MESSAGE, "PROJECT_NOT_FOUND", 404);
  }

  function assertMemberOwnsProject(projectIdOrCode, user) {
    const row = projectIdOrCode ? findMemberOwnedProject(projectIdOrCode, user) : null;
    if (!row) failProjectNotOwnedOrMissing(projectIdOrCode);
    return row;
  }

  function sanitizeMemberProjectSnapshot(snapshot) {
    if (snapshot === undefined || snapshot === null) return null;
    if (typeof snapshot !== "object" || Array.isArray(snapshot)) fail("專案資料格式不正確。", "PROJECT_SNAPSHOT_INVALID", 400);
    if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > MEMBER_PROJECT_SNAPSHOT_MAX_BYTES) {
      fail("專案資料過大，請到『我的專案』按『同步至雲端』後再試。", "PROJECT_SNAPSHOT_TOO_LARGE", 413);
    }
    const clean = {};
    for (const key of MEMBER_PROJECT_SNAPSHOT_FIELDS) {
      const value = snapshot[key];
      if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
      else if (typeof value === "string" && value.trim() && !/^data:/i.test(value.trim())) clean[key] = value.trim().slice(0, 200);
    }
    return clean;
  }

  function ensureMemberProject(projectRef, member, snapshot) {
    if (!projectRef) fail(PROJECT_NOT_FOUND_MESSAGE, "PROJECT_NOT_FOUND", 404);
    const owned = findMemberOwnedProject(projectRef, member);
    if (owned) return owned;
    const clean = sanitizeMemberProjectSnapshot(snapshot);
    if (!clean) return failProjectNotOwnedOrMissing(projectRef);
    if (clean.stylematch_project_id !== projectRef && clean.project_id !== projectRef) {
      fail("專案資料與請求的專案不一致。", "PROJECT_SNAPSHOT_MISMATCH", 400);
    }
    const byId = db.prepare("SELECT user_id FROM stylematch_projects WHERE stylematch_project_id=?").get(projectRef);
    if (byId?.user_id && byId.user_id !== member.user_id) fail("此專案不屬於目前登入的會員。", "PROJECT_NOT_OWNED", 403);
    const claimed = upsertProject(
      { ...clean, stylematch_project_id: projectRef, project_id: projectRef, user_email: member.email, user_id: member.user_id },
      now(),
      member.user_id,
    );
    const row = claimed ? db.prepare("SELECT stylematch_project_id, case_code, user_id FROM stylematch_projects WHERE stylematch_project_id=? AND user_id=?").get(projectRef, member.user_id) : null;
    if (!row) fail("此專案不屬於目前登入的會員。", "PROJECT_NOT_OWNED", 403);
    const claimTrace = clean.trace_id || uid("tr");
    emitEvent("stylematch.member_project_claimed", {
      tenant_id: defaultTenant,
      organization_id: defaultOrganization,
      trace_id: claimTrace,
      idempotency_key: `member_project_claim:${member.user_id}:${projectRef}`,
    }, { stylematch_project_id: projectRef, case_code: row.case_code || null, user_id: member.user_id });
    return row;
  }

  function assertMemberOwnsAiTask(aiTaskId, user) {
    const task = db.prepare("SELECT ai_task_id, user_id, stylematch_project_id, case_code, status FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
    if (!task) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
    if (task.user_id !== user.user_id) fail("此 AI 任務不屬於目前登入的會員。", "AI_TASK_NOT_OWNED", 403);
    return task;
  }

  function assertMemberTier(ctx, allowed, action) {
    if (!allowed.includes(ctx.member_tier)) {
      fail("This membership cannot perform the requested action.", "MEMBERSHIP_ACTION_FORBIDDEN", 403, { action, member_tier: ctx.member_tier });
    }
  }

  function isAnonymousStyleTestTaskRow(row) {
    if (!row || row.user_id !== "anonymous_style_test") return false;
    const op = parseJson(row.operation_metadata, {});
    return op.task_scope === "style_test" || op.source_page === "style_test";
  }

  function getAnonymousStyleTestTaskForRead(req, url) {
    if (!allowAnonStyleTestAi || req.method !== "GET" || req.authUser || req.oidcClaims) return null;
    const match = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)(?:\/(image))?$/);
    if (!match) return null;
    const id = decodeURIComponent(match[1]);
    const row = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(id);
    if (!isAnonymousStyleTestTaskRow(row)) return null;
    const suppliedToken = String(req.headers["x-ai-task-token"] || req.headers["x-capability-token"] || url.searchParams.get("token") || "").trim();
    if (suppliedToken && row.capability_token) {
      const expected = Buffer.from(row.capability_token);
      const provided = Buffer.from(suppliedToken);
      if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
        fail("AI image task token is invalid.", "AI_TASK_FORBIDDEN", 403);
      }
    }
    return { row, isImage: Boolean(match[2]) };
  }

  return {
    ...identity,
    oidcIssuer,
    localToken,
    allowAnonStyleTestAi,
    isAuthenticatedRenderUser,
    assertAdminUser,
    requestContext,
    attachRequestIdentity,
    assertRequestContext,
    assertCaseRequestContext,
    authorizedCaseRefs,
    assertCaseAuthorization,
    assertStyleMatchCaseAuthorization,
    assertAiTaskAuthorization,
    assertWriteAccess,
    assertWriteOrVerifiedMember,
    requireVerifiedMember,
    memberContext,
    findMemberOwnedProject,
    assertMemberOwnsProject,
    ensureMemberProject,
    assertMemberOwnsAiTask,
    assertMemberTier,
    getAnonymousStyleTestTaskForRead,
  };
}
