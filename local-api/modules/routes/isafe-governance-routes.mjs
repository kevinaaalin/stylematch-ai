/**
 * HTTP Route Group: Platform Health/Governance Metadata, Field Evidence,
 * Handoff V2 Intake & Case Proposals, Authorization/Jobs, R5.2 Cases,
 * Legacy Parity, and R9 Governance Endpoints.
 */
export function createIsafeGovernanceRoutes({
  auth,
  isafeCases,
  r9Governance,
  handoffProject,
  productionAdapters,
  platformConfig,
  schemaVersions,
  now,
  send,
  readBody,
  fail,
}) {
  const { fieldEvidence, legacyParity } = isafeCases;

  function handlePreAuthPlatformRoutes(req, res, url) {
    if (req.method === "GET" && ["/api/v1/health", "/api/health"].includes(url.pathname)) {
      return send(req, res, 200, {
        status: "ok",
        service: "isafe-local-api",
        governance_version: platformConfig.governanceVersion,
        implementation_baseline: platformConfig.implementationBaseline,
        governance_release_id: platformConfig.governanceRelease.release_id,
        governance_status: platformConfig.governanceRelease.status,
        active_baseline: platformConfig.governanceRelease.active_baseline,
        rag_active_version: platformConfig.governanceRelease.rag_active_version,
        archived_predecessors: platformConfig.governanceRelease.archived_predecessors,
        state_authority: platformConfig.governanceRelease.state_authority,
        patent_version: platformConfig.governanceRelease.patent_version,
        final_official_allowed: platformConfig.governanceRelease.final_official_allowed,
        schema_version: platformConfig.schemaVersion,
        spatial_schema_version: schemaVersions.spatialSchemaVersion,
        parity_contract_version: legacyParity.contract.contract_version,
        database: platformConfig.databaseType,
        auth_mode: auth.oidcIssuer ? "oidc_configured" : "local-development-token",
        production_adapters: productionAdapters.capabilities(),
        time: now(),
      });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/platform/capabilities") return send(req, res, 200, productionAdapters.capabilities());
    if (req.method === "GET" && url.pathname === "/api/v1/governance/release") return send(req, res, 200, platformConfig.governanceRelease);
    if (req.method === "GET" && url.pathname === "/api/v1/isafe/state-machine") return send(req, res, 200, platformConfig.stateMachine);
    if (req.method === "GET" && url.pathname === "/api/v1/isafe/legacy-parity-contract") return send(req, res, 200, legacyParity.contract);
    return false;
  }

  async function handleGovernanceAndCaseRoutes(req, res, url, ctx) {
    if (req.method === "POST" && url.pathname === "/api/v1/authorization/decisions") {
      auth.assertWriteAccess(req);
      return send(req, res, 200, productionAdapters.authorize(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/jobs") {
      auth.assertWriteAccess(req);
      return send(req, res, 201, productionAdapters.enqueue(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/jobs:lease") {
      auth.assertWriteAccess(req);
      return send(req, res, 200, { job: productionAdapters.leaseJob(await readBody(req), ctx) });
    }
    const finishJobMatch = url.pathname.match(/^\/api\/v1\/jobs\/([^/]+):finish$/);
    if (req.method === "POST" && finishJobMatch) {
      auth.assertWriteAccess(req);
      return send(req, res, 200, productionAdapters.finishJob(decodeURIComponent(finishJobMatch[1]), await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/isafe/field-evidence/schema") {
      return send(req, res, 200, { schema_version: fieldEvidence.schemaVersion, authority_boundary: { evidence_input_only: true, state_transition_applied: false, gate_decision_applied: false, payment_execution_applied: false } });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/isafe/external-evidence-providers") {
      return send(req, res, 200, { providers: fieldEvidence.listProviders(ctx) });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/isafe/external-evidence-providers") {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter"], "external_evidence_provider_manage");
      return send(req, res, 201, { provider: fieldEvidence.registerProvider(await readBody(req), ctx) });
    }

    const evidenceRequirementsMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/evidence-requirements$/);
    if (req.method === "GET" && evidenceRequirementsMatch) {
      const projectId = decodeURIComponent(evidenceRequirementsMatch[1]);
      auth.assertStyleMatchCaseAuthorization(projectId, ctx);
      return send(req, res, 200, { requirements: fieldEvidence.listRequirements(projectId, url.searchParams.get("step_id"), ctx) });
    }
    if (req.method === "POST" && evidenceRequirementsMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer"], "evidence_requirement_manage");
      const projectId = decodeURIComponent(evidenceRequirementsMatch[1]);
      auth.assertStyleMatchCaseAuthorization(projectId, ctx);
      return send(req, res, 201, { requirement: fieldEvidence.upsertRequirement(projectId, await readBody(req), ctx) });
    }

    const evidencePackagesMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/evidence-packages(?:\/(manual))?$/);
    if (req.method === "GET" && evidencePackagesMatch) {
      const projectId = decodeURIComponent(evidencePackagesMatch[1]);
      auth.assertStyleMatchCaseAuthorization(projectId, ctx);
      return send(req, res, 200, { packages: fieldEvidence.listPackages(projectId, ctx) });
    }
    if (req.method === "POST" && evidencePackagesMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member", "general_member"], "evidence_package_submit");
      const projectId = decodeURIComponent(evidencePackagesMatch[1]);
      auth.assertStyleMatchCaseAuthorization(projectId, ctx);
      const payload = await readBody(req);
      if (payload.isafe_case_id) auth.assertCaseAuthorization(payload.isafe_case_id, ctx);
      const result = fieldEvidence.submitPackage(projectId, payload, ctx, evidencePackagesMatch[2] === "manual" ? "manual" : "external");
      return send(req, res, result.created ? 201 : 200, result);
    }

    const fieldMediaMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/field-media$/);
    if (req.method === "GET" && fieldMediaMatch) { const projectId = decodeURIComponent(fieldMediaMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 200, { media: fieldEvidence.listMedia(projectId, ctx) }); }
    if (req.method === "POST" && fieldMediaMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member", "general_member"], "field_media_capture"); const projectId = decodeURIComponent(fieldMediaMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { media: fieldEvidence.batchCapture(projectId, await readBody(req), ctx) }); }

    const fieldMediaCorrectionMatch = url.pathname.match(/^\/api\/v1\/isafe\/field-media\/([^/]+)\/corrections$/);
    if (req.method === "GET" && fieldMediaCorrectionMatch) return send(req, res, 200, { revisions: fieldEvidence.listMediaRevisions(decodeURIComponent(fieldMediaCorrectionMatch[1]), ctx) });
    if (req.method === "POST" && fieldMediaCorrectionMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer"], "field_media_correct"); return send(req, res, 201, { media: fieldEvidence.correctMedia(decodeURIComponent(fieldMediaCorrectionMatch[1]), await readBody(req), ctx) }); }

    const fieldMediaMapMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/field-media:map$/);
    if (req.method === "POST" && fieldMediaMapMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer"], "field_media_map"); const projectId = decodeURIComponent(fieldMediaMapMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { mappings: fieldEvidence.mapMedia(projectId, await readBody(req), ctx) }); }

    const ncrMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/ncr-candidates$/);
    if (req.method === "GET" && ncrMatch) { const projectId = decodeURIComponent(ncrMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 200, { ncr: fieldEvidence.listNcr(projectId, ctx) }); }
    if (req.method === "POST" && ncrMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "ncr_candidate_create"); const projectId = decodeURIComponent(ncrMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { ncr: fieldEvidence.detectCandidateDefects(projectId, await readBody(req), ctx) }); }

    const ncrReviewMatch = url.pathname.match(/^\/api\/v1\/isafe\/ncr-candidates\/([^/]+)\/review$/);
    if (req.method === "POST" && ncrReviewMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer"], "ncr_review"); return send(req, res, 200, { ncr: fieldEvidence.reviewNcr(decodeURIComponent(ncrReviewMatch[1]), await readBody(req), ctx) }); }

    const capaMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/capa$/);
    if (req.method === "GET" && capaMatch) { const projectId = decodeURIComponent(capaMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 200, { capa: fieldEvidence.listCapa(projectId, ctx) }); }
    if (req.method === "POST" && capaMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer"], "capa_create"); const projectId = decodeURIComponent(capaMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { capa: fieldEvidence.createCapa(projectId, await readBody(req), ctx) }); }

    const capaCloseMatch = url.pathname.match(/^\/api\/v1\/isafe\/capa\/([^/]+)\/close$/);
    if (req.method === "POST" && capaCloseMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "capa_authorized_close"); return send(req, res, 200, { capa: fieldEvidence.closeCapa(decodeURIComponent(capaCloseMatch[1]), await readBody(req), ctx) }); }

    const capaHistoryMatch = url.pathname.match(/^\/api\/v1\/isafe\/capa\/([^/]+)\/history$/);
    if (req.method === "GET" && capaHistoryMatch) return send(req, res, 200, { history: fieldEvidence.listCapaHistory(decodeURIComponent(capaHistoryMatch[1]), ctx) });

    const capaUpdateMatch = url.pathname.match(/^\/api\/v1\/isafe\/capa\/([^/]+)$/);
    if (req.method === "POST" && capaUpdateMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer"], "capa_update"); return send(req, res, 200, { capa: fieldEvidence.updateCapa(decodeURIComponent(capaUpdateMatch[1]), await readBody(req), ctx) }); }

    const constructionLogsMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/construction-logs$/);
    if (req.method === "GET" && constructionLogsMatch) { const projectId = decodeURIComponent(constructionLogsMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 200, { logs: fieldEvidence.listConstructionLogs(projectId, ctx) }); }
    if (req.method === "POST" && constructionLogsMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "construction_log_generate"); const projectId = decodeURIComponent(constructionLogsMatch[1]); auth.assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { log: fieldEvidence.generateConstructionLog(projectId, await readBody(req), ctx) }); }

    const evidencePackageReviewMatch = url.pathname.match(/^\/api\/v1\/isafe\/evidence-packages\/([^/]+)\/review$/);
    if (req.method === "POST" && evidencePackageReviewMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer"], "evidence_package_review");
      return send(req, res, 200, { package: fieldEvidence.reviewPackage(decodeURIComponent(evidencePackageReviewMatch[1]), await readBody(req), ctx) });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/isafe/governance/trigger-rules") return send(req, res, 200, { rules: r9Governance.listTriggerRules(ctx) });
    if (req.method === "POST" && url.pathname === "/api/v1/isafe/governance/trigger-rules") {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter"], "r9_trigger_rule_manage");
      return send(req, res, 201, r9Governance.upsertTriggerRule(await readBody(req), ctx));
    }

    const handoffV2Match = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/governance-handoffs\/v2$/);
    if (req.method === "GET" && handoffV2Match) return send(req, res, 200, { schema_version: schemaVersions.handoffV2SchemaVersion, handoffs: handoffProject.listHandoffsV2(decodeURIComponent(handoffV2Match[1]), ctx) });
    if (req.method === "POST" && handoffV2Match) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer"], "governance_handoff_v2_build");
      return send(req, res, 201, handoffProject.buildHandoffV2(decodeURIComponent(handoffV2Match[1]), await readBody(req), ctx));
    }

    const handoffV2ReceiveMatch = url.pathname.match(/^\/api\/v1\/isafe\/intake\/handoffs\/v2\/([^/]+)\/receive$/);
    if (req.method === "POST" && handoffV2ReceiveMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter"], "governance_handoff_v2_receive");
      return send(req, res, 200, handoffProject.receiveHandoffV2(decodeURIComponent(handoffV2ReceiveMatch[1]), await readBody(req), ctx));
    }

    const caseProposalMatch = url.pathname.match(/^\/api\/v1\/isafe\/intake\/handoffs\/v2\/([^/]+)\/case-creation-proposals$/);
    if (req.method === "GET" && caseProposalMatch) return send(req, res, 200, { schema_version: schemaVersions.caseProposalSchemaVersion, proposals: handoffProject.listCaseCreationProposals(decodeURIComponent(caseProposalMatch[1]), ctx) });
    if (req.method === "POST" && caseProposalMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer"], "case_creation_proposal_create");
      return send(req, res, 201, handoffProject.createCaseCreationProposal(decodeURIComponent(caseProposalMatch[1]), await readBody(req), ctx));
    }

    const caseProposalDecisionMatch = url.pathname.match(/^\/api\/v1\/isafe\/case-creation-proposals\/([^/]+)\/decision$/);
    if (req.method === "POST" && caseProposalDecisionMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter"], "case_creation_proposal_decide");
      return send(req, res, 200, handoffProject.decideCaseCreationProposal(decodeURIComponent(caseProposalDecisionMatch[1]), await readBody(req), ctx));
    }

    const caseProposalExecuteMatch = url.pathname.match(/^\/api\/v1\/isafe\/case-creation-proposals\/([^/]+)\/execute$/);
    if (req.method === "POST" && caseProposalExecuteMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter"], "case_creation_execute");
      return send(req, res, 201, handoffProject.executeCaseCreationProposal(decodeURIComponent(caseProposalExecuteMatch[1]), await readBody(req), ctx));
    }

    if (req.method === "GET" && ["/api/v1/isafe/cases", "/api/cases"].includes(url.pathname)) {
      return send(req, res, 200, { schema_version: platformConfig.schemaVersion, authorization: { server_role: ctx.server_role, case_role: ctx.case_role }, cases: isafeCases.listCases(ctx, auth.authorizedCaseRefs) });
    }

    const parityResponse = await legacyParity.handle(req, url, ctx, auth.assertWriteAccess);
    if (parityResponse) return send(req, res, parityResponse.status, parityResponse.body);

    if (req.method === "POST" && ["/api/v1/handovers", "/api/handoffs/isafe", "/api/v1/isafe/case-create"].includes(url.pathname)) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer"], "case_create");
      const payload = await readBody(req);
      const requestedCase = payload.project?.case_code || payload.data?.case_code || payload.case_code;
      const refs = auth.authorizedCaseRefs(ctx);
      if (!requestedCase || (!refs.has(requestedCase) && !(refs.has("*") && ctx.server_role === "headquarter"))) fail("Case authorization does not include the handover case.", "CASE_ACCESS_FORBIDDEN", 403);
      const result = isafeCases.createHandover(payload, ctx);
      return send(req, res, result.created ? 201 : 200, result);
    }

    if (req.method === "POST" && url.pathname === "/api/v1/isafe/direct-intakes") {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer", "general_member"], "direct_intake");
      const result = isafeCases.createDirectIntake(await readBody(req), ctx);
      return send(req, res, result.created ? 201 : 200, result);
    }

    if (req.method === "GET" && url.pathname === "/api/v1/outbox-events") {
      return send(req, res, 200, { events: isafeCases.listOutboxEvents(ctx) });
    }

    const r9SnapshotMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/r9$/);
    if (req.method === "GET" && r9SnapshotMatch) return send(req, res, 200, r9Governance.listR9GovernanceObjects(decodeURIComponent(r9SnapshotMatch[1]), ctx));

    const r9RiskMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/risk-states$/);
    if (req.method === "POST" && r9RiskMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "r9_risk_state_record"); return send(req, res, 201, r9Governance.createGovernanceRiskState(decodeURIComponent(r9RiskMatch[1]), await readBody(req), ctx)); }

    const r9TriggerMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/trigger-evaluations$/);
    if (req.method === "POST" && r9TriggerMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "r9_trigger_evaluate"); return send(req, res, 201, r9Governance.createTriggerEvaluation(decodeURIComponent(r9TriggerMatch[1]), await readBody(req), ctx)); }

    const r9ExternalMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/external-evaluations$/);
    if (req.method === "POST" && r9ExternalMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "r9_external_evaluation_record"); return send(req, res, 201, r9Governance.createExternalGovernanceEvaluation(decodeURIComponent(r9ExternalMatch[1]), await readBody(req), ctx)); }

    const r9AuditMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/audit-outputs$/);
    if (req.method === "POST" && r9AuditMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "r9_audit_output_create"); return send(req, res, 201, r9Governance.createGovernanceAuditOutput(decodeURIComponent(r9AuditMatch[1]), await readBody(req), ctx)); }

    const r9DecisionMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/decisions$/);
    if (req.method === "POST" && r9DecisionMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "r9_governance_decision_record"); return send(req, res, 201, r9Governance.createGovernanceDecision(decodeURIComponent(r9DecisionMatch[1]), await readBody(req), ctx)); }

    const r9NotificationActionMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/notifications\/([^/]+)\/(acknowledge|escalate)$/);
    if (req.method === "POST" && r9NotificationActionMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "r9_notification_manage"); return send(req, res, 200, r9Governance.updateGovernanceNotification(decodeURIComponent(r9NotificationActionMatch[1]), decodeURIComponent(r9NotificationActionMatch[2]), r9NotificationActionMatch[3], ctx)); }

    const caseMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)$/);
    if (req.method === "GET" && caseMatch) { const id = decodeURIComponent(caseMatch[1]); isafeCases.assertCaseScope(id, ctx); auth.assertCaseAuthorization(id, ctx); return send(req, res, 200, { case: isafeCases.getCase(id) }); }

    const pgpMatch = url.pathname.match(/^\/(?:api\/v1\/isafe\/cases|api\/cases)\/([^/]+)\/pgp$/);
    if (req.method === "GET" && pgpMatch) { const id = decodeURIComponent(pgpMatch[1]); isafeCases.assertCaseScope(id, ctx); auth.assertCaseAuthorization(id, ctx); return send(req, res, 200, isafeCases.buildPassport(isafeCases.getCase(id))); }

    const evidenceMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/evidence$/);
    if (req.method === "POST" && evidenceMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member", "general_member"], "evidence_register"); const id = decodeURIComponent(evidenceMatch[1]); isafeCases.assertCaseScope(id, ctx); auth.assertCaseAuthorization(id, ctx); return send(req, res, 201, { case: isafeCases.registerEvidence(id, await readBody(req), ctx) }); }

    const governanceStartMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/start$/);
    if (req.method === "POST" && governanceStartMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer"], "governance_start"); const id = decodeURIComponent(governanceStartMatch[1]); isafeCases.assertCaseScope(id, ctx); return send(req, res, 200, { case: isafeCases.startGovernance(id, await readBody(req), ctx) }); }

    const gateMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/gates\/evaluate$/);
    if (req.method === "POST" && gateMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter", "dealer"], "gate_evaluate"); const id = decodeURIComponent(gateMatch[1]); isafeCases.assertCaseScope(id, ctx); return send(req, res, 200, { case: isafeCases.evaluateGate(id, await readBody(req), ctx) }); }

    const paymentEligibilityMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/payment-eligibility\/evaluate$/);
    if (req.method === "POST" && paymentEligibilityMatch) { auth.assertWriteAccess(req); auth.assertMemberTier(ctx, ["headquarter"], "payment_eligibility_evaluate"); const id = decodeURIComponent(paymentEligibilityMatch[1]); isafeCases.assertCaseScope(id, ctx); return send(req, res, 200, { case: isafeCases.evaluatePaymentEligibility(id, await readBody(req), ctx) }); }

    return false;
  }

  return {
    handlePreAuthPlatformRoutes,
    handleGovernanceAndCaseRoutes,
  };
}
