import { join } from "node:path";
import { analyzeStyleMixImage } from "../../stylemix-vision.mjs";

const STYLEMATCH_SCHEMA_PAYLOAD = {
  schema: "StyleMatchAI.LocalSQLite/0.1",
  database: "sqlite",
  tables: [
    "stylematch_projects", "stylematch_style_tests", "stylematch_knowledge_queries",
    "stylematch_risk_assessments", "stylematch_gate_events", "stylematch_pgp_packages",
    "structured_space_snapshots", "structured_space_corrections", "auto_layout_candidates",
    "governance_handoffs_v2", "governance_handoff_receipts_v2", "isafe_case_creation_proposals",
    "isafe_case_creation_executions", "stylematch_approved_assets",
  ],
  ingest: {
    local_store: "POST /api/v1/stylematch/local-store/sync",
    style_test_delivery: "POST /api/v1/stylematch/style-test-deliveries",
    style_test_marketing_leads: "GET /api/v1/stylematch/style-test-leads?marketing=opted_in",
    style_test_marketing_withdrawal: "POST /api/v1/stylematch/style-test-leads/{lead_id}/withdraw-marketing",
    style_test_privacy_delete: "POST /api/v1/stylematch/style-test-leads/{lead_id}/delete",
    knowledge_query: "POST /api/v1/stylematch/knowledge-queries",
    risk_assessment: "POST /api/v1/stylematch/risk-assessments",
    gate_event: "POST /api/v1/stylematch/gate-events",
    structured_space: "GET|POST /api/v1/stylematch/projects/{id}/structured-spaces",
    structured_space_approve: "POST /api/v1/stylematch/structured-spaces/{snapshot_id}/approve",
    structured_space_correct: "POST /api/v1/stylematch/structured-spaces/{snapshot_id}/corrections",
    floorplan_parse: "POST /api/v1/stylematch/projects/{id}/structured-spaces:parse",
    auto_layout: "GET|POST /api/v1/stylematch/projects/{id}/layouts",
    auto_layout_approve: "POST /api/v1/stylematch/layouts/{layout_id}/approve",
    governance_handoff_v2: "GET|POST /api/v1/stylematch/projects/{id}/governance-handoffs/v2",
    governance_handoff_v2_receive: "POST /api/v1/isafe/intake/handoffs/v2/{handoff_id}/receive",
    case_creation_proposal: "GET|POST /api/v1/isafe/intake/handoffs/v2/{handoff_id}/case-creation-proposals",
    case_creation_proposal_decision: "POST /api/v1/isafe/case-creation-proposals/{proposal_id}/decision",
    case_creation_execute: "POST /api/v1/isafe/case-creation-proposals/{proposal_id}/execute",
    approved_assets: "GET|POST /api/v1/stylematch/projects/{id}/approved-assets",
    approved_asset_approve: "POST /api/v1/stylematch/approved-assets/{asset_id}/approve",
  },
};

/**
 * HTTP Route Group: StyleMatch Workspace, Budget, Notifications, TWCID,
 * StyleTest Deliveries & Leads, StyleMix Vision, and Project Ingestion/PGP.
 */
export function createStyleMatchProjectRoutes({
  auth,
  db,
  handoffProject,
  productionAdapters,
  styleTestConfig,
  comfyPython,
  rootDir,
  send,
  readBody,
  clientIp,
  fail,
  uid,
}) {
  const {
    styleTestImageTotal,
    styleTestQueue,
    validateStyleTestLeadAndConsent,
    upsertStyleTestLead,
    deliverStyleTestResult,
    listStyleTestLeads,
    updateStyleTestLeadPrivacy,
  } = styleTestConfig;

  async function handleMemberProjectPost(req, res, url, ctx) {
    if (req.method !== "POST") return false;
    const memberPayment = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/payment-orders$/);
    const memberOrderConfirm = url.pathname.match(/^\/api\/v1\/stylematch\/payment-orders\/([^/]+)\/confirm$/);
    const memberTwcid = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/twcid\/matches$/);
    const memberTwcidConfirm = url.pathname.match(/^\/api\/v1\/stylematch\/twcid\/matches\/([^/]+)\/confirm$/);
    const memberHandoff = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/governance-handoffs\/v2$/);

    if (!(memberPayment || memberOrderConfirm || memberTwcid || (memberTwcidConfirm && req.authUser) || memberHandoff)) {
      return false;
    }

    const member = auth.requireVerifiedMember(req);
    const memberKey = `${member.user_id}:${req.headers["idempotency-key"] || uid("idem")}`;

    if (memberOrderConfirm) {
      const orderId = decodeURIComponent(memberOrderConfirm[1]);
      const orderRow = db.prepare("SELECT * FROM project_payment_orders WHERE order_id=?").get(orderId);
      if (!orderRow) fail("Payment order not found.", "PAYMENT_ORDER_NOT_FOUND", 404);
      const project = auth.assertMemberOwnsProject(orderRow.stylematch_project_id, member);
      const mctx = { ...auth.memberContext(ctx, member, [project.stylematch_project_id, project.case_code]), idempotency_key: memberKey };
      const body = await readBody(req).catch(() => ({}));
      return send(req, res, 200, productionAdapters.confirmSandboxPayment(orderId, body, mctx));
    }

    if (memberTwcidConfirm) {
      const matchId = decodeURIComponent(memberTwcidConfirm[1]);
      const matchRow = db.prepare("SELECT * FROM twcid_match_requests WHERE match_request_id=?").get(matchId);
      if (!matchRow) fail("TWCID match request not found.", "TWCID_MATCH_NOT_FOUND", 404);
      const project = auth.assertMemberOwnsProject(matchRow.stylematch_project_id, member);
      const mctx = { ...auth.memberContext(ctx, member, [project.stylematch_project_id, project.case_code]), idempotency_key: memberKey };
      const body = await readBody(req);
      return send(req, res, 200, productionAdapters.confirmMatch(matchId, body, { ...mctx, tenant_id: matchRow.tenant_id, organization_id: matchRow.organization_id }));
    }

    const rawBody = await readBody(req);
    const { project: projectSnapshot, ...body } = rawBody && typeof rawBody === "object" ? rawBody : {};
    const project = auth.ensureMemberProject(decodeURIComponent((memberPayment || memberTwcid || memberHandoff)[1]), member, projectSnapshot);
    const mctx = { ...auth.memberContext(ctx, member, [project.stylematch_project_id, project.case_code]), idempotency_key: memberKey };
    if (memberPayment) return send(req, res, 201, await productionAdapters.createPayment(project.stylematch_project_id, { ...body, customer_email: member.email }, mctx));
    if (memberTwcid) return send(req, res, 201, productionAdapters.createMatch(project.stylematch_project_id, body, mctx));
    auth.assertMemberTier(mctx, ["headquarter", "dealer"], "governance_handoff_v2_build");
    return send(req, res, 201, handoffProject.buildHandoffV2(project.stylematch_project_id, body, mctx));
  }

  async function handleWorkspaceBudgetAndTwcid(req, res, url, ctx) {
    if (url.pathname === "/api/v1/stylematch/workspace/members" || url.pathname.startsWith("/api/v1/stylematch/workspace/members/")) {
      const authUser = auth.getAuthUser(req, false);
      if (!authUser) auth.assertWriteAccess(req);
      const ownerId = handoffProject.ensureWorkspaceOwner(authUser, ctx);
      const memberItemMatch = url.pathname.match(/^\/api\/v1\/stylematch\/workspace\/members\/([^/]+)$/);
      if (req.method === "GET" && !memberItemMatch) return send(req, res, 200, handoffProject.listWorkspaceMembers(ownerId));
      if (req.method === "POST" && !memberItemMatch) return send(req, res, 201, handoffProject.addWorkspaceMember(ownerId, await readBody(req), ctx));
      if (req.method === "PUT" && memberItemMatch) return send(req, res, 200, handoffProject.updateWorkspaceMember(ownerId, decodeURIComponent(memberItemMatch[1]), await readBody(req), ctx));
      if (req.method === "DELETE" && memberItemMatch) return send(req, res, 200, handoffProject.deleteWorkspaceMember(ownerId, decodeURIComponent(memberItemMatch[1])));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/budget-estimate") {
      auth.enforceRateLimit(`budget-est:ip:${clientIp(req)}`, { limit: 60, windowMs: 10 * 60_000 });
      return send(req, res, 200, handoffProject.createBudgetEstimate(await readBody(req), req.authUser?.user_id || ctx.user_id || null));
    }

    const budgetEstimateProjectMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/budget-estimate$/);
    if (req.method === "POST" && budgetEstimateProjectMatch) {
      const projectId = decodeURIComponent(budgetEstimateProjectMatch[1]);
      if (req.authUser) auth.assertMemberOwnsProject(projectId, req.authUser);
      else auth.assertWriteAccess(req);
      return send(req, res, 201, handoffProject.createBudgetEstimate(await readBody(req), req.authUser?.user_id || ctx.user_id || null, projectId));
    }

    const budgetScenarioMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/budget-scenarios$/);
    if (budgetScenarioMatch && ["GET", "POST", "PUT"].includes(req.method)) {
      const projectId = decodeURIComponent(budgetScenarioMatch[1]);
      if (req.authUser) auth.assertMemberOwnsProject(projectId, req.authUser);
      else if (req.method !== "GET") auth.assertWriteAccess(req);
      if (req.method === "GET") return send(req, res, 200, handoffProject.listBudgetScenarios(projectId));
      return send(req, res, 201, handoffProject.createBudgetScenario(projectId, await readBody(req), req.authUser?.user_id || ctx.user_id || null));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/notifications/email") {
      auth.enforceRateLimit(`notify:ip:${clientIp(req)}`, { limit: 20, windowMs: 10 * 60_000 });
      return send(req, res, 201, await handoffProject.sendEmailNotification(await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/twcid/members") {
      return send(req, res, 200, { members: productionAdapters.listMembers() });
    }

    const twcidListMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/twcid\/matches$/);
    if (req.method === "GET" && twcidListMatch) {
      const projectId = decodeURIComponent(twcidListMatch[1]);
      if (req.authUser) auth.assertMemberOwnsProject(projectId, req.authUser);
      return send(req, res, 200, { matches: productionAdapters.listMatches(projectId, ctx) });
    }

    const projectOrdersListMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/payment-orders$/);
    if (req.method === "GET" && projectOrdersListMatch) {
      const projectId = decodeURIComponent(projectOrdersListMatch[1]);
      if (req.authUser) auth.assertMemberOwnsProject(projectId, req.authUser);
      return send(req, res, 200, { orders: productionAdapters.listPayments(projectId) });
    }

    const orderConfirmMatch = url.pathname.match(/^\/api\/v1\/stylematch\/payment-orders\/([^/]+)\/confirm$/);
    if (req.method === "POST" && orderConfirmMatch) {
      auth.assertWriteAccess(req);
      return send(req, res, 200, productionAdapters.confirmSandboxPayment(decodeURIComponent(orderConfirmMatch[1]), await readBody(req).catch(() => ({})), ctx));
    }

    return false;
  }

  async function handleStyleTestAndGovernanceObjects(req, res, url, ctx) {
    const twcidMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/twcid\/matches$/);
    if (req.method === "POST" && twcidMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "twcid_match_create");
      return send(req, res, 201, productionAdapters.createMatch(decodeURIComponent(twcidMatch[1]), await readBody(req), ctx));
    }

    const twcidConfirm = url.pathname.match(/^\/api\/v1\/stylematch\/twcid\/matches\/([^/]+)\/confirm$/);
    if (req.method === "POST" && twcidConfirm) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer"], "twcid_match_confirm");
      return send(req, res, 200, productionAdapters.confirmMatch(decodeURIComponent(twcidConfirm[1]), await readBody(req), ctx));
    }

    const projectCheckout = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/payment-orders$/);
    if (req.method === "POST" && projectCheckout) {
      auth.assertWriteAccess(req);
      return send(req, res, 201, await productionAdapters.createPayment(decodeURIComponent(projectCheckout[1]), await readBody(req), ctx));
    }

    const exchangeMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/connectors\/(revit|ifc|autocad|rhino|blender)\/packages$/);
    if (req.method === "POST" && exchangeMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "connector_package_create");
      return send(req, res, 201, productionAdapters.createConnectorPackage(decodeURIComponent(exchangeMatch[1]), exchangeMatch[2], await readBody(req), ctx));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/stylemix/analyze") {
      auth.assertWriteOrVerifiedMember(req);
      if (!req.authUser) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "stylemix_analyze");
      return send(req, res, 200, await analyzeStyleMixImage(await readBody(req), { python: comfyPython, script: join(rootDir, "stylemix-vision.py") }));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/style-test-deliveries") {
      auth.enforceRateLimit(`style-test-delivery:ip:${clientIp(req)}`, { limit: 20, windowMs: 10 * 60_000 });
      const authHeader = String(req.headers.authorization || "").trim();
      const isAnonymous = !authHeader && !req.oidcClaims;
      if (!isAnonymous && !req.authUser) auth.assertWriteAccess(req);
      const effectiveCtx = isAnonymous
        ? { user_id: "anonymous_lead", tenant_id: "public_trial", member_tier: "anonymous_trial", trace_id: `tr_lead_${Date.now()}` }
        : req.authUser ? auth.memberContext(ctx, req.authUser) : ctx;
      const deliveryPayload = await readBody(req);
      if (deliveryPayload?.mode === "background") {
        if (deliveryPayload.ai_task_ids !== undefined) fail("Background deliveries must not carry ai_task_ids.", "REFERENCE_IMAGES_NOT_ALLOWED");
        const email = validateStyleTestLeadAndConsent(deliveryPayload);
        const leadId = upsertStyleTestLead(deliveryPayload, email);
        const queued = styleTestQueue.enqueue({
          leadId,
          styleTestId: deliveryPayload.lead.style_test_id,
          email,
          clientIp: auth.resolveRealClientIp(req),
          requesterKind: req.authUser ? "member" : isAnonymous ? "anonymous" : "service",
          requesterUserId: req.authUser?.user_id || null,
          payload: {
            lead: { style_test_id: deliveryPayload.lead.style_test_id, name: String(deliveryPayload.lead.name).trim().slice(0, 60) },
            consent: { marketing_consent: deliveryPayload.consent.marketing_consent === true },
            result: deliveryPayload.result || {},
            result_display: deliveryPayload.result_display || {},
          },
        });
        return send(req, res, 202, {
          success: true,
          mode: "background",
          delivery_id: queued.delivery_id,
          lead_id: leadId,
          delivery_status: queued.status,
          duplicate: queued.duplicate,
          queue_position: queued.queue_position,
          eta_minutes: queued.eta_minutes,
          images_total: styleTestImageTotal,
          marketing_consent: deliveryPayload.consent.marketing_consent === true,
          message: `${styleTestImageTotal} 張專屬參考圖正在產生，完成後會寄到 ${email}（約 15–30 分鐘，依排隊狀況而定），您可以關閉此頁。`,
        });
      }
      return send(req, res, 201, await deliverStyleTestResult(deliveryPayload, effectiveCtx));
    }

    const styleTestDeliveryStatusMatch = url.pathname.match(/^\/api\/v1\/stylematch\/style-test-deliveries\/(stbg_[A-Za-z0-9_-]+)$/);
    if (req.method === "GET" && styleTestDeliveryStatusMatch) {
      const view = styleTestQueue.get(decodeURIComponent(styleTestDeliveryStatusMatch[1]));
      if (!view) fail("Style test delivery not found.", "STYLE_TEST_DELIVERY_NOT_FOUND", 404);
      return send(req, res, 200, view);
    }

    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/style-test-leads") {
      return send(req, res, 200, { leads: listStyleTestLeads(ctx, url.searchParams.get("marketing") === "opted_in") });
    }

    const styleTestLeadPrivacyMatch = url.pathname.match(/^\/api\/v1\/stylematch\/style-test-leads\/([^/]+)\/(withdraw-marketing|delete)$/);
    if (req.method === "POST" && styleTestLeadPrivacyMatch) {
      auth.assertWriteAccess(req);
      return send(req, res, 200, updateStyleTestLeadPrivacy(decodeURIComponent(styleTestLeadPrivacyMatch[1]), styleTestLeadPrivacyMatch[2], ctx));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/schema") {
      return send(req, res, 200, STYLEMATCH_SCHEMA_PAYLOAD);
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/local-store/sync") {
      auth.assertWriteAccess(req);
      return send(req, res, 200, handoffProject.syncStyleMatchLocalStore(await readBody(req), ctx));
    }
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/projects") {
      return send(req, res, 200, { projects: handoffProject.listStyleMatchProjects() });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/knowledge-queries") {
      auth.assertWriteAccess(req);
      return send(req, res, 201, handoffProject.recordKnowledgeQuery(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/risk-assessments") {
      auth.assertWriteAccess(req);
      return send(req, res, 201, handoffProject.createRiskAssessment(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/gate-events") {
      auth.assertWriteAccess(req);
      return send(req, res, 201, handoffProject.createGateEvent(await readBody(req), ctx));
    }
    const styleMatchPgpMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/pgp$/);
    if (req.method === "POST" && styleMatchPgpMatch) {
      auth.assertWriteAccess(req);
      return send(req, res, 201, handoffProject.buildStyleMatchPgpPackage(decodeURIComponent(styleMatchPgpMatch[1]), ctx));
    }

    return false;
  }

  return {
    handleMemberProjectPost,
    handleWorkspaceBudgetAndTwcid,
    handleStyleTestAndGovernanceObjects,
  };
}
