import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { estimateRenovationBudget } from "../../budget-estimator.mjs";

const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

/**
 * Governance Service: Handoff V2 & Case Creation Proposals, StyleMatch Project Sync,
 * Workspace Members, Budget Scenarios, Transactional Email Notifications,
 * Knowledge Queries, Risk Assessments, Gate Events, and Local PGP Packages.
 */
export function createHandoffProjectService({
  db,
  dataDir,
  smtpHost,
  smtpFrom,
  schemaVersion,
  schemaVersions,
  now,
  uid,
  sha256,
  fail,
  assertStyleMatchCaseAuthorization,
  getCase,
  nextCaseId,
  emitEvent,
  sendSmtpMail,
  productionAdapters,
}) {
  const {
    handoffV2SchemaVersion,
    handoffReceiptSchemaVersion,
    caseProposalSchemaVersion,
    caseExecutionSchemaVersion,
  } = schemaVersions;

  function serializeCaseCreationExecution(row) {
    return row ? { ...parseJson(row.execution_payload), execution_checksum: row.execution_checksum, trace_id: row.trace_id, executed_by: row.executed_by, executed_at: row.executed_at, state_transition_applied: false } : null;
  }

  function serializeCaseCreationProposal(row) {
    if (!row) return null;
    const payload = parseJson(row.proposal_payload);
    const executionRow = db.prepare("SELECT * FROM isafe_case_creation_executions WHERE proposal_id=?").get(row.proposal_id);
    return {
      ...payload,
      status: row.status,
      version: row.version,
      review: row.reviewed_by ? { reviewed_by: row.reviewed_by, rationale: row.review_rationale, reviewed_at: row.reviewed_at } : null,
      execution: executionRow ? serializeCaseCreationExecution(executionRow) : null,
      trace_id: row.trace_id,
      created_by: row.created_by,
      created_at: row.created_at,
      state_transition_applied: false,
      case_created: Boolean(executionRow),
    };
  }

  function serializeHandoffV2(row) {
    if (!row) return null;
    const receiptRow = db.prepare("SELECT * FROM governance_handoff_receipts_v2 WHERE handoff_v2_id=?").get(row.handoff_v2_id);
    const receipt = receiptRow ? { ...parseJson(receiptRow.receipt_payload), receipt_checksum: receiptRow.receipt_checksum, trace_id: receiptRow.trace_id, received_by: receiptRow.received_by, received_at: receiptRow.received_at } : null;
    const proposalRow = db.prepare("SELECT * FROM isafe_case_creation_proposals WHERE handoff_v2_id=?").get(row.handoff_v2_id);
    return { ...parseJson(row.manifest), status: row.status, manifest_checksum: row.manifest_checksum, receipt, case_creation_proposal: proposalRow ? serializeCaseCreationProposal(proposalRow) : null, trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at, state_transition_applied: false };
  }

  function listHandoffsV2(projectId, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    return db.prepare("SELECT * FROM governance_handoffs_v2 WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY id DESC")
      .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeHandoffV2);
  }

  function buildHandoffV2(projectId, payload, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    const replay = db.prepare("SELECT * FROM governance_handoffs_v2 WHERE tenant_id=? AND organization_id=? AND idempotency_key=?")
      .get(ctx.tenant_id, ctx.organization_id, ctx.idempotency_key);
    if (replay) return { ...serializeHandoffV2(replay), idempotent_replay: true };
    const space = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
      .get(payload.structured_space_ref, ctx.tenant_id, ctx.organization_id, projectId);
    const layout = db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
      .get(payload.approved_layout_ref, ctx.tenant_id, ctx.organization_id, projectId);
    const proposal = db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE proposal_snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
      .get(payload.approved_proposal_ref, ctx.tenant_id, ctx.organization_id, projectId);
    if (!space || space.status !== "approved") fail("Handoff V2 requires an approved StructuredSpace.", "HANDOFF_V2_SPACE_APPROVAL_REQUIRED", 409);
    if (!layout || layout.status !== "approved") fail("Handoff V2 requires an approved Auto Layout.", "HANDOFF_V2_LAYOUT_APPROVAL_REQUIRED", 409);
    if (layout.structured_space_ref !== space.snapshot_id) fail("Approved layout does not reference the selected StructuredSpace.", "HANDOFF_V2_REFERENCE_MISMATCH", 409);
    if (!proposal || proposal.status !== "approved") fail("Handoff V2 requires an approved Proposal Snapshot.", "HANDOFF_V2_PROPOSAL_APPROVAL_REQUIRED", 409);
    if (proposal.structured_space_ref !== space.snapshot_id || proposal.approved_layout_ref !== layout.layout_id) fail("Approved Proposal Snapshot does not reference the selected space and layout.", "HANDOFF_V2_REFERENCE_MISMATCH", 409);
    if (payload.structured_space_checksum && payload.structured_space_checksum !== space.checksum) fail("StructuredSpace checksum mismatch.", "HANDOFF_V2_CHECKSUM_MISMATCH", 409);
    if (payload.layout_checksum && payload.layout_checksum !== layout.checksum) fail("Auto Layout checksum mismatch.", "HANDOFF_V2_CHECKSUM_MISMATCH", 409);
    const handoffId = uid("handoff_v2");
    const at = now();
    const approvedAssets = db.prepare("SELECT * FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved' ORDER BY logical_asset_id")
      .all(ctx.tenant_id, ctx.organization_id, projectId);
    const approvedLocalArtifacts = db.prepare("SELECT * FROM stylematch_local_artifacts WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved' ORDER BY artifact_kind,logical_artifact_id")
      .all(ctx.tenant_id, ctx.organization_id, projectId);
    const artifactRefs = (kind) => approvedLocalArtifacts.filter((item) => item.artifact_kind === kind)
      .map((item) => ({ id: item.artifact_id, revision: item.revision, checksum: item.checksum, approval_status: "approved" }));
    const manifest = {
      schema_version: handoffV2SchemaVersion,
      handoff_id: handoffId,
      stylematch_project_id: projectId,
      status: "ready_for_intake",
      artifacts: {
        structured_space_ref: { id: space.snapshot_id, revision: space.revision, checksum: space.checksum, approval_status: "approved" },
        approved_layout_ref: { id: layout.layout_id, revision: layout.revision, checksum: layout.checksum, approval_status: "approved" },
        approved_proposal_ref: { id: proposal.proposal_snapshot_id, revision: proposal.revision, checksum: proposal.checksum, approval_status: "approved" },
        approved_viewset_refs: artifactRefs("viewset"),
        material_selection_refs: artifactRefs("material_selection"),
        external_scene_refs: artifactRefs("external_scene"),
        asset_revision_refs: approvedAssets.map((asset) => ({ id: asset.asset_id, revision: asset.revision, checksum: asset.checksum, approval_status: "approved" })),
      },
      evidence_manifest: [
        { evidence_type: "structured_space_snapshot", object_ref: space.snapshot_id, checksum: space.checksum },
        { evidence_type: "approved_auto_layout", object_ref: layout.layout_id, checksum: layout.checksum },
        { evidence_type: "approved_proposal_snapshot", object_ref: proposal.proposal_snapshot_id, checksum: proposal.checksum },
        ...approvedAssets.map((asset) => ({ evidence_type: `approved_asset:${asset.asset_type}`, object_ref: asset.asset_id, checksum: asset.checksum })),
        ...approvedLocalArtifacts.map((item) => ({ evidence_type: `approved_${item.artifact_kind}`, object_ref: item.artifact_id, checksum: item.checksum })),
      ],
      assumptions: Array.isArray(payload.assumptions) ? payload.assumptions : [],
      unresolved_risks: Array.isArray(payload.unresolved_risks) ? payload.unresolved_risks : [],
      authority_boundary: { design_artifact_approval: true, isafe_gate_decision: false, r5_2_state_transition: false },
    };
    const manifestChecksum = sha256(manifest);
    db.prepare(`INSERT INTO governance_handoffs_v2
      (handoff_v2_id,idempotency_key,tenant_id,organization_id,stylematch_project_id,status,schema_version,manifest,manifest_checksum,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,'ready_for_intake',?,?,?,?,?,?)`)
      .run(handoffId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, projectId, handoffV2SchemaVersion,
        JSON.stringify(manifest), manifestChecksum, ctx.trace_id, ctx.user_id, at);
    return serializeHandoffV2(db.prepare("SELECT * FROM governance_handoffs_v2 WHERE handoff_v2_id=?").get(handoffId));
  }

  function receiveHandoffV2(handoffId, payload, ctx) {
    const handoff = db.prepare("SELECT * FROM governance_handoffs_v2 WHERE handoff_v2_id=? AND tenant_id=? AND organization_id=?")
      .get(handoffId, ctx.tenant_id, ctx.organization_id);
    if (!handoff) fail("Governance Handoff V2 not found.", "HANDOFF_V2_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(handoff.stylematch_project_id, ctx);
    const existing = db.prepare("SELECT * FROM governance_handoff_receipts_v2 WHERE handoff_v2_id=?").get(handoffId);
    if (existing) return { handoff: serializeHandoffV2(handoff), receipt: serializeHandoffV2(handoff).receipt, idempotent_replay: true, state_transition_applied: false };
    if (handoff.status !== "ready_for_intake") fail("Handoff is not ready for intake.", "HANDOFF_V2_NOT_READY", 409, { status: handoff.status });
    if (!payload.manifest_checksum || payload.manifest_checksum !== handoff.manifest_checksum) fail("Handoff manifest checksum mismatch.", "HANDOFF_V2_CHECKSUM_MISMATCH", 409);
    const receiptId = uid("receipt_v2");
    const at = now();
    const receiptPayload = {
      schema_version: handoffReceiptSchemaVersion,
      receipt_id: receiptId,
      handoff_id: handoffId,
      status: "intake_received",
      received_manifest_checksum: handoff.manifest_checksum,
      authority_boundary: { case_created: false, gate_decision: false, r5_2_state_transition: false },
    };
    const receiptChecksum = sha256(receiptPayload);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO governance_handoff_receipts_v2
        (receipt_id,handoff_v2_id,idempotency_key,tenant_id,organization_id,status,schema_version,received_manifest_checksum,receipt_payload,receipt_checksum,trace_id,received_by,received_at)
        VALUES (?,?,?,?,?,'intake_received',?,?,?,?,?,?,?)`)
        .run(receiptId, handoffId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, handoffReceiptSchemaVersion,
          handoff.manifest_checksum, JSON.stringify(receiptPayload), receiptChecksum, ctx.trace_id, ctx.user_id, at);
      db.prepare("UPDATE governance_handoffs_v2 SET status='intake_received' WHERE handoff_v2_id=?").run(handoffId);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    const updated = db.prepare("SELECT * FROM governance_handoffs_v2 WHERE handoff_v2_id=?").get(handoffId);
    return { handoff: serializeHandoffV2(updated), receipt: serializeHandoffV2(updated).receipt, idempotent_replay: false, state_transition_applied: false };
  }

  function listCaseCreationProposals(handoffId, ctx) {
    const handoff = db.prepare("SELECT * FROM governance_handoffs_v2 WHERE handoff_v2_id=? AND tenant_id=? AND organization_id=?")
      .get(handoffId, ctx.tenant_id, ctx.organization_id);
    if (!handoff) fail("Governance Handoff V2 not found.", "HANDOFF_V2_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(handoff.stylematch_project_id, ctx);
    return db.prepare("SELECT * FROM isafe_case_creation_proposals WHERE handoff_v2_id=? ORDER BY id DESC").all(handoffId).map(serializeCaseCreationProposal);
  }

  function createCaseCreationProposal(handoffId, payload, ctx) {
    const handoff = db.prepare("SELECT * FROM governance_handoffs_v2 WHERE handoff_v2_id=? AND tenant_id=? AND organization_id=?")
      .get(handoffId, ctx.tenant_id, ctx.organization_id);
    if (!handoff) fail("Governance Handoff V2 not found.", "HANDOFF_V2_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(handoff.stylematch_project_id, ctx);
    const existing = db.prepare("SELECT * FROM isafe_case_creation_proposals WHERE handoff_v2_id=?").get(handoffId);
    if (existing) return { ...serializeCaseCreationProposal(existing), idempotent_replay: true };
    const receipt = db.prepare("SELECT * FROM governance_handoff_receipts_v2 WHERE handoff_v2_id=?").get(handoffId);
    if (!receipt || handoff.status !== "intake_received") fail("A valid iSAFE intake receipt is required.", "HANDOFF_V2_RECEIPT_REQUIRED", 409);
    const handoffManifest = parseJson(handoff.manifest);
    const proposalId = uid("case_proposal");
    const at = now();
    const proposal = {
      schema_version: caseProposalSchemaVersion,
      proposal_id: proposalId,
      handoff_id: handoffId,
      receipt_id: receipt.receipt_id,
      status: "pending_review",
      project_summary: {
        stylematch_project_id: handoff.stylematch_project_id,
        title: String(payload.title || `iSAFE intake for ${handoff.stylematch_project_id}`).trim(),
        applicant_name: String(payload.applicant_name || "").trim(),
        contact: String(payload.contact || "").trim(),
        source_manifest_checksum: handoff.manifest_checksum,
        artifact_refs: handoffManifest.artifacts,
      },
      assumptions: handoffManifest.assumptions || [],
      unresolved_risks: handoffManifest.unresolved_risks || [],
      authority_boundary: { case_created: false, gate_decision: false, r5_2_state_transition: false },
    };
    if (!proposal.project_summary.applicant_name || !proposal.project_summary.contact) fail("applicant_name and contact are required.", "CASE_PROPOSAL_CONTACT_REQUIRED");
    db.prepare(`INSERT INTO isafe_case_creation_proposals
      (proposal_id,handoff_v2_id,receipt_id,idempotency_key,tenant_id,organization_id,stylematch_project_id,status,version,schema_version,proposal_payload,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,?,?,'pending_review',1,?,?,?,?,?)`)
      .run(proposalId, handoffId, receipt.receipt_id, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, handoff.stylematch_project_id,
        caseProposalSchemaVersion, JSON.stringify(proposal), ctx.trace_id, ctx.user_id, at);
    return serializeCaseCreationProposal(db.prepare("SELECT * FROM isafe_case_creation_proposals WHERE proposal_id=?").get(proposalId));
  }

  function decideCaseCreationProposal(proposalId, payload, ctx) {
    const row = db.prepare("SELECT * FROM isafe_case_creation_proposals WHERE proposal_id=? AND tenant_id=? AND organization_id=?")
      .get(proposalId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("Case Creation Proposal not found.", "CASE_PROPOSAL_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
    if (row.status !== "pending_review") return { ...serializeCaseCreationProposal(row), idempotent_replay: true };
    const expected = Number(payload.expected_version);
    if (expected !== row.version) fail("Case Creation Proposal version conflict.", "VERSION_CONFLICT", 409, { expected_version: expected, actual_version: row.version });
    if (!["approved_for_case_creation", "rejected"].includes(payload.decision)) fail("decision must be approved_for_case_creation or rejected.", "CASE_PROPOSAL_DECISION_INVALID");
    if (!String(payload.rationale || "").trim()) fail("rationale is required.", "CASE_PROPOSAL_RATIONALE_REQUIRED");
    const at = now();
    db.prepare("UPDATE isafe_case_creation_proposals SET status=?,version=version+1,reviewed_by=?,review_rationale=?,reviewed_at=?,trace_id=? WHERE proposal_id=? AND version=?")
      .run(payload.decision, ctx.user_id, String(payload.rationale).trim(), at, ctx.trace_id, proposalId, expected);
    return serializeCaseCreationProposal(db.prepare("SELECT * FROM isafe_case_creation_proposals WHERE proposal_id=?").get(proposalId));
  }

  function executeCaseCreationProposal(proposalId, payload, ctx) {
    const proposal = db.prepare("SELECT * FROM isafe_case_creation_proposals WHERE proposal_id=? AND tenant_id=? AND organization_id=?")
      .get(proposalId, ctx.tenant_id, ctx.organization_id);
    if (!proposal) fail("Case Creation Proposal not found.", "CASE_PROPOSAL_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(proposal.stylematch_project_id, ctx);
    const existing = db.prepare("SELECT * FROM isafe_case_creation_executions WHERE proposal_id=?").get(proposalId);
    if (existing) return { execution: serializeCaseCreationExecution(existing), case: getCase(existing.isafe_case_id), idempotent_replay: true, state_transition_applied: false };
    if (proposal.status !== "approved_for_case_creation") fail("Proposal is not approved for case creation.", "CASE_PROPOSAL_APPROVAL_REQUIRED", 409, { status: proposal.status });
    if (Number(payload.expected_version) !== proposal.version) fail("Case Creation Proposal version conflict.", "VERSION_CONFLICT", 409, { expected_version: payload.expected_version, actual_version: proposal.version });
    if (payload.confirmation !== "CREATE_ISAFE_CASE") fail("Explicit CREATE_ISAFE_CASE confirmation is required.", "CASE_CREATION_CONFIRMATION_REQUIRED", 409);
    const handoff = db.prepare("SELECT * FROM governance_handoffs_v2 WHERE handoff_v2_id=?").get(proposal.handoff_v2_id);
    const receipt = db.prepare("SELECT * FROM governance_handoff_receipts_v2 WHERE handoff_v2_id=?").get(proposal.handoff_v2_id);
    if (!handoff || handoff.status !== "intake_received" || !receipt) fail("Received Handoff V2 is required.", "HANDOFF_V2_RECEIPT_REQUIRED", 409);
    const proposalPayload = parseJson(proposal.proposal_payload);
    const isafeCaseId = nextCaseId();
    const executionId = uid("case_execution");
    const projectId = uid("project");
    const journeyId = uid("journey");
    const sourceCaseCode = `HOV2-${proposalId.slice(-12).toUpperCase()}`;
    const at = now();
    const sourcePayload = { intake_channel: "stylematch_handoff_v2", handoff_v2_id: handoff.handoff_v2_id, receipt_id: receipt.receipt_id,
      proposal_id: proposalId, manifest_checksum: handoff.manifest_checksum, project_summary: proposalPayload.project_summary,
      assumptions: proposalPayload.assumptions, unresolved_risks: proposalPayload.unresolved_risks };
    const executionPayload = {
      schema_version: caseExecutionSchemaVersion,
      execution_id: executionId,
      proposal_id: proposalId,
      handoff_id: handoff.handoff_v2_id,
      receipt_id: receipt.receipt_id,
      isafe_case_id: isafeCaseId,
      workspace_url: `http://127.0.0.1:4174/?view=projects&case=${encodeURIComponent(isafeCaseId)}&role=headquarter`,
      initial_state: { current_stage: "INTAKE_pending", gate_status: "intake_pending" },
      authority_boundary: { case_created: true, gate_decision: false, r5_2_state_transition: false },
    };
    const executionChecksum = sha256(executionPayload);
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = db.prepare(`INSERT INTO cases
        (isafe_case_id,source_project_id,source_case_code,title,status,current_stage,gate_status,risk_score,stage_status,trace_id,source_payload,created_at,updated_at,tenant_id,organization_id,journey_id,stylematch_project_id,project_id,handover_id,correlation_id,schema_version,version,intake_channel)
        VALUES (?,?,?,?,?,'INTAKE_pending','intake_pending',88,?,?,?,?,?,?,?,?,?,?,?,?,?,1,'stylematch_handoff_v2')`)
        .run(isafeCaseId, proposal.stylematch_project_id, sourceCaseCode, proposalPayload.project_summary.title, "intake_review", JSON.stringify("case_created_from_approved_proposal"),
          ctx.trace_id, JSON.stringify(sourcePayload), at, at, ctx.tenant_id, ctx.organization_id, journeyId, proposal.stylematch_project_id, projectId, handoff.handoff_v2_id,
          ctx.correlation_id || ctx.trace_id, schemaVersion);
      const caseId = Number(result.lastInsertRowid);
      db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(caseId, "INTAKE_pending", "intake_pending", ctx.user_id, "Case created from approved Handoff V2 proposal; governance not started", ctx.trace_id, at, uid("gate"), "Conditional", "Human governance start required", schemaVersion, 0, 1, `${ctx.idempotency_key}:intake`);
      for (const [type, value, objectRef] of [["handoff_v2_manifest", parseJson(handoff.manifest), handoff.handoff_v2_id], ["case_creation_proposal", proposalPayload, proposalId], ["intake_receipt", parseJson(receipt.receipt_payload), receipt.receipt_id]]) {
        db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(caseId, type, type, sha256(value), JSON.stringify({ source: "StyleMatchAI Handoff V2", captured_at: at }), at, uid("evidence"), ctx.user_id, 1, "headquarter", "project_lifecycle_plus_7_years", 0, "INTAKE_pending", schemaVersion, schemaVersion, objectRef, ctx.trace_id);
      }
      db.prepare(`INSERT INTO isafe_case_creation_executions
        (execution_id,proposal_id,handoff_v2_id,receipt_id,isafe_case_id,idempotency_key,tenant_id,organization_id,schema_version,execution_payload,execution_checksum,trace_id,executed_by,executed_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(executionId, proposalId, handoff.handoff_v2_id, receipt.receipt_id, isafeCaseId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id,
          caseExecutionSchemaVersion, JSON.stringify(executionPayload), executionChecksum, ctx.trace_id, ctx.user_id, at);
      db.prepare("UPDATE isafe_case_creation_proposals SET status='executed',version=version+1,trace_id=? WHERE proposal_id=?").run(ctx.trace_id, proposalId);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { execution: serializeCaseCreationExecution(db.prepare("SELECT * FROM isafe_case_creation_executions WHERE execution_id=?").get(executionId)), case: getCase(isafeCaseId), idempotent_replay: false, state_transition_applied: false };
  }

  function upsertStyleMatchProject(project, syncedAt = now(), explicitUserId = null) {
    const projectId = project.stylematch_project_id || project.project_id || project.id || project.case_code;
    if (!projectId) return null;
    const userId = explicitUserId || project.user_id || null;
    const owner = db.prepare("SELECT user_id FROM stylematch_projects WHERE stylematch_project_id=?").get(projectId);
    if (owner?.user_id && userId && owner.user_id !== userId) return null;
    db.prepare(`
      INSERT INTO stylematch_projects (
        stylematch_project_id,case_code,user_email,user_id,source_status,stage_status,service_option,
        house_type,room_layout,square_footage,budget_range,trace_id,source_payload,synced_at,created_at,updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(stylematch_project_id) DO UPDATE SET
        case_code=excluded.case_code,user_email=excluded.user_email,user_id=COALESCE(excluded.user_id, stylematch_projects.user_id),
        source_status=excluded.source_status,stage_status=excluded.stage_status,service_option=excluded.service_option,
        house_type=excluded.house_type,room_layout=excluded.room_layout,square_footage=excluded.square_footage,
        budget_range=excluded.budget_range,trace_id=excluded.trace_id,source_payload=excluded.source_payload,
        synced_at=excluded.synced_at,updated_at=excluded.updated_at
    `).run(
      projectId, project.case_code || null, project.user_email || null, userId,
      project.match_status || project.status || null, project.stage_status || null, project.service_option || null,
      project.house_type || null, project.room_layout || null,
      Number.isFinite(Number(project.square_footage)) ? Number(project.square_footage) : null,
      project.budget_range || null, project.trace_id || project.correlation_id || uid("tr"),
      JSON.stringify(project), syncedAt, project.created_at || syncedAt, project.updated_at || syncedAt,
    );
    return projectId;
  }

  function upsertStyleMatchStyleTest(styleTest, syncedAt = now(), explicitUserId = null) {
    const styleTestId = styleTest.id || styleTest.style_test_id || styleTest.trace_id;
    if (!styleTestId) return null;
    const userId = explicitUserId || styleTest.user_id || null;
    db.prepare(`
      INSERT INTO stylematch_style_tests (
        style_test_id,user_email,user_id,primary_style,secondary_style,trace_id,source_payload,synced_at,created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(style_test_id) DO UPDATE SET
        user_email=excluded.user_email,user_id=COALESCE(excluded.user_id, stylematch_style_tests.user_id),
        primary_style=excluded.primary_style,secondary_style=excluded.secondary_style,
        trace_id=excluded.trace_id,source_payload=excluded.source_payload,synced_at=excluded.synced_at
    `).run(
      styleTestId, styleTest.user_email || null, userId,
      styleTest.primary_style || styleTest.result?.primary_style || null,
      styleTest.secondary_style || styleTest.result?.secondary_style || null,
      styleTest.trace_id || uid("tr"), JSON.stringify(styleTest), syncedAt, styleTest.created_at || syncedAt,
    );
    return styleTestId;
  }

  function syncStyleMatchLocalStore(payload, ctx) {
    const database = payload.database || payload;
    const projects = Array.isArray(database.projects) ? database.projects : [];
    const styleTests = Array.isArray(database.styleTests) ? database.styleTests : [];
    const syncedAt = now();
    const imported = { projects: 0, style_tests: 0 };
    const explicitUserId = ctx.user_id || payload.user_id || null;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const project of projects) if (upsertStyleMatchProject(project, syncedAt, explicitUserId)) imported.projects += 1;
      for (const styleTest of styleTests) if (upsertStyleMatchStyleTest(styleTest, syncedAt, explicitUserId)) imported.style_tests += 1;
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    emitEvent("stylematch.local_store_synced", ctx, { import_id: uid("stylematch_import"), imported, source: payload.origin || "StyleMatchAI localStorage export", synced_at: syncedAt });
    return { status: "synced", synced_at: syncedAt, imported };
  }

  const serializeStyleMatchProject = (row) => ({ ...row, source_payload: parseJson(row.source_payload) });
  const listStyleMatchProjects = () => db.prepare("SELECT * FROM stylematch_projects ORDER BY COALESCE(updated_at, synced_at) DESC, id DESC").all().map(serializeStyleMatchProject);

  function listUserProjects(user) {
    const rows = db.prepare(`
      SELECT * FROM stylematch_projects
      WHERE user_id = ? OR (user_id IS NULL AND LOWER(user_email) = ?)
      ORDER BY COALESCE(updated_at, synced_at) DESC, id DESC
    `).all(user.user_id, user.email.toLowerCase());
    return { projects: rows.map(serializeStyleMatchProject) };
  }

  function syncUserProjects(user, payload) {
    const database = payload.database || payload;
    const projects = Array.isArray(database.projects) ? database.projects : [];
    const styleTests = Array.isArray(database.styleTests) ? database.styleTests : [];
    const syncedAt = now();
    const imported = { projects: 0, style_tests: 0 };
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const project of projects) if (upsertStyleMatchProject(project, syncedAt, user.user_id)) imported.projects += 1;
      for (const styleTest of styleTests) if (upsertStyleMatchStyleTest(styleTest, syncedAt, user.user_id)) imported.style_tests += 1;
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { status: "synced", synced_at: syncedAt, imported, message: `已成功將 ${imported.projects} 個專案與 ${imported.style_tests} 個風格測驗同步至您的雲端個人空間。` };
  }

  function recordKnowledgeQuery(payload, ctx) {
    const queryId = payload.query_id || uid("kq");
    const results = Array.isArray(payload.results) ? payload.results : [];
    const topSources = results.slice(0, 8).map((item) => ({ document_id: item.documentId || item.document_id || null, category: item.category || item.categoryLabel || null, title: item.title || null, heading: item.heading || null, path: item.path || item.sourceUrl || null, score: item.score ?? null }));
    const at = now();
    db.prepare(`INSERT INTO stylematch_knowledge_queries (query_id,stylematch_project_id,case_code,query_text,answer,result_count,top_sources,source_payload,trace_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(query_id) DO UPDATE SET answer=excluded.answer,result_count=excluded.result_count,top_sources=excluded.top_sources,source_payload=excluded.source_payload`)
      .run(queryId, payload.stylematch_project_id || payload.project_id || null, payload.case_code || null, payload.query || payload.query_text || "", payload.answer || "", results.length, JSON.stringify(topSources), JSON.stringify(payload), ctx.trace_id, at);
    return { query_id: queryId, top_sources: topSources, result_count: results.length, created_at: at };
  }

  function createRiskAssessment(payload, ctx) {
    const assessmentId = payload.assessment_id || uid("risk");
    const score = Number.isFinite(Number(payload.risk_score)) ? Number(payload.risk_score) : null;
    const level = payload.risk_level || (score === null ? "R1" : score >= 85 ? "R4" : score >= 70 ? "R3" : score >= 45 ? "R2" : score >= 20 ? "R1" : "R0");
    const reasons = Array.isArray(payload.reasons) ? payload.reasons : [];
    const at = now();
    db.prepare(`INSERT INTO stylematch_risk_assessments (assessment_id,stylematch_project_id,case_code,risk_level,risk_score,reasons,source_payload,trace_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(assessmentId, payload.stylematch_project_id || payload.project_id || null, payload.case_code || null, level, score, JSON.stringify(reasons), JSON.stringify(payload), ctx.trace_id, at);
    return { assessment_id: assessmentId, risk_level: level, risk_score: score, reasons, created_at: at };
  }

  function createGateEvent(payload, ctx) {
    const gateEventId = payload.gate_event_id || uid("sm_gate");
    const at = now();
    db.prepare(`INSERT INTO stylematch_gate_events (gate_event_id,stylematch_project_id,case_code,gate_key,status,reason,source_payload,trace_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(gateEventId, payload.stylematch_project_id || payload.project_id || null, payload.case_code || null, payload.gate_key || "knowledge_review", payload.status || "pending", payload.reason || "", JSON.stringify(payload), ctx.trace_id, at);
    return { gate_event_id: gateEventId, gate_key: payload.gate_key || "knowledge_review", status: payload.status || "pending", created_at: at };
  }

  function buildStyleMatchPgpPackage(projectIdOrCode, ctx) {
    const project = db.prepare("SELECT * FROM stylematch_projects WHERE stylematch_project_id=? OR case_code=?").get(projectIdOrCode, projectIdOrCode);
    if (!project) fail("StyleMatch project was not found in local SQLite.", "STYLEMATCH_PROJECT_NOT_FOUND", 404);
    const knowledgeQueries = db.prepare("SELECT * FROM stylematch_knowledge_queries WHERE stylematch_project_id=? OR case_code=? ORDER BY id DESC LIMIT 20").all(project.stylematch_project_id, project.case_code)
      .map((row) => ({ ...row, top_sources: parseJson(row.top_sources, []), source_payload: parseJson(row.source_payload) }));
    const risks = db.prepare("SELECT * FROM stylematch_risk_assessments WHERE stylematch_project_id=? OR case_code=? ORDER BY id DESC LIMIT 20").all(project.stylematch_project_id, project.case_code)
      .map((row) => ({ ...row, reasons: parseJson(row.reasons, []), source_payload: parseJson(row.source_payload) }));
    const gates = db.prepare("SELECT * FROM stylematch_gate_events WHERE stylematch_project_id=? OR case_code=? ORDER BY id DESC LIMIT 20").all(project.stylematch_project_id, project.case_code)
      .map((row) => ({ ...row, source_payload: parseJson(row.source_payload) }));
    const at = now();
    const pgp = {
      pgp_id: uid("sm_pgp"), schema: "StyleMatchAI.LocalPGP/0.1", generated_at: at, project: serializeStyleMatchProject(project),
      knowledge_queries: knowledgeQueries, risk_assessments: risks, gate_events: gates,
      status: gates.some((gate) => gate.status === "hold" || gate.status === "fail") ? "review_required" : "draft",
    };
    db.prepare(`INSERT INTO stylematch_pgp_packages (pgp_id,stylematch_project_id,case_code,package_status,package_payload,trace_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(pgp.pgp_id, project.stylematch_project_id, project.case_code, pgp.status, JSON.stringify(pgp), ctx.trace_id, at, at);
    return pgp;
  }

  function ensureWorkspaceOwner(authUser, ctx) {
    const ownerId = authUser ? authUser.user_id : (ctx.user_id || "local-owner");
    const existingCount = db.prepare("SELECT COUNT(*) count FROM stylematch_workspace_members WHERE owner_user_id=?").get(ownerId).count;
    if (!existingCount) {
      const at = now();
      db.prepare("INSERT OR IGNORE INTO stylematch_workspace_members (member_id,owner_user_id,name,email,role,scope,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(uid("wmem"), ownerId, authUser?.name || "Workspace Owner", authUser?.email || "owner@stylematchai.local", "Owner", "方案、付款、成員、專案與整合設定", "active", at, at);
    }
    return ownerId;
  }

  function listWorkspaceMembers(ownerId) {
    return { members: db.prepare("SELECT * FROM stylematch_workspace_members WHERE owner_user_id=? ORDER BY CASE role WHEN 'Owner' THEN 0 WHEN 'Admin' THEN 1 WHEN 'Designer' THEN 2 ELSE 3 END, created_at ASC").all(ownerId) };
  }

  function addWorkspaceMember(ownerId, payload, ctx) {
    const name = String(payload.name || "").trim().slice(0, 60);
    const email = String(payload.email || "").trim().toLowerCase();
    const role = ["Owner", "Admin", "Designer", "Viewer"].includes(payload.role) ? payload.role : "Designer";
    const defaultScopes = { Owner: "方案、付款、成員、專案與整合設定", Admin: "專案管理、案件狀態與報告下載", Designer: "需求整理、提案預覽、圖片與材料內容", Viewer: "僅檢視指定專案及已發布提案" };
    const scope = String(payload.scope || defaultScopes[role]).trim().slice(0, 140);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("請提供有效的成員姓名與 Email。", "INVALID_WORKSPACE_MEMBER", 400);
    const memberId = uid("wmem");
    const at = now();
    db.prepare(`INSERT INTO stylematch_workspace_members (member_id,owner_user_id,name,email,role,scope,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'active',?,?) ON CONFLICT(owner_user_id,email) DO UPDATE SET name=excluded.name,role=excluded.role,scope=excluded.scope,updated_at=excluded.updated_at`)
      .run(memberId, ownerId, name, email, role, scope, at, at);
    productionAdapters.authorize({ role: "owner", action: "project:write", resource: `workspace_member:${email}` }, { ...ctx, user_id: ownerId });
    return { member: db.prepare("SELECT * FROM stylematch_workspace_members WHERE owner_user_id=? AND email=?").get(ownerId, email) };
  }

  function updateWorkspaceMember(ownerId, memberId, payload, ctx) {
    const target = db.prepare("SELECT * FROM stylematch_workspace_members WHERE member_id=? AND owner_user_id=?").get(memberId, ownerId);
    if (!target) fail("找不到工作區成員。", "WORKSPACE_MEMBER_NOT_FOUND", 404);
    const role = ["Owner", "Admin", "Designer", "Viewer"].includes(payload.role) ? payload.role : target.role;
    const scope = payload.scope !== undefined ? String(payload.scope).trim().slice(0, 140) : target.scope;
    const status = ["active", "suspended"].includes(payload.status) ? payload.status : target.status;
    db.prepare("UPDATE stylematch_workspace_members SET role=?,scope=?,status=?,updated_at=? WHERE member_id=?").run(role, scope, status, now(), memberId);
    productionAdapters.authorize({ role: "owner", action: "project:write", resource: `workspace_member:${target.email}` }, { ...ctx, user_id: ownerId });
    return { member: db.prepare("SELECT * FROM stylematch_workspace_members WHERE member_id=?").get(memberId) };
  }

  function deleteWorkspaceMember(ownerId, memberId) {
    const target = db.prepare("SELECT * FROM stylematch_workspace_members WHERE member_id=? AND owner_user_id=?").get(memberId, ownerId);
    if (!target) fail("找不到工作區成員。", "WORKSPACE_MEMBER_NOT_FOUND", 404);
    if (target.role === "Owner") fail("無法移除工作區擁有者。", "CANNOT_REMOVE_OWNER", 409);
    db.prepare("DELETE FROM stylematch_workspace_members WHERE member_id=?").run(memberId);
    return { deleted: true, member_id: memberId };
  }

  function createBudgetEstimate(payload, userId, projectId = null) {
    const estimate = estimateRenovationBudget(payload);
    const estimateId = uid("budget_est");
    db.prepare("INSERT INTO stylematch_budget_estimates (estimate_id,stylematch_project_id,user_id,payload,created_at) VALUES (?,?,?,?,?)")
      .run(estimateId, projectId || payload.stylematch_project_id || null, userId || null, JSON.stringify(estimate), now());
    return { estimate_id: estimateId, ...(projectId ? { stylematch_project_id: projectId } : {}), ...estimate };
  }

  function listBudgetScenarios(projectId) {
    const rows = db.prepare("SELECT * FROM stylematch_budget_scenarios WHERE stylematch_project_id=? ORDER BY version DESC, created_at DESC").all(projectId)
      .map((row) => ({ ...row, items: parseJson(row.items, []) }));
    return { scenarios: rows };
  }

  function createBudgetScenario(projectId, payload, userId) {
    const items = Array.isArray(payload.items) ? payload.items : [];
    const name = String(payload.name || "預算情境").trim().slice(0, 120);
    const latest = db.prepare("SELECT MAX(version) max_ver FROM stylematch_budget_scenarios WHERE stylematch_project_id=?").get(projectId)?.max_ver || 0;
    const scenarioId = payload.scenario_id || uid("bscen");
    const version = latest + 1;
    const totalCents = Number.isFinite(Number(payload.total_cents)) ? Math.round(Number(payload.total_cents)) : 0;
    db.prepare("INSERT INTO stylematch_budget_scenarios (scenario_id,stylematch_project_id,user_id,name,version,parent_scenario_id,items,total_cents,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(scenarioId, projectId, userId || null, name, version, payload.parent_scenario_id || null, JSON.stringify(items), totalCents, now());
    const saved = db.prepare("SELECT * FROM stylematch_budget_scenarios WHERE scenario_id=?").get(scenarioId);
    return { scenario: { ...saved, items: parseJson(saved.items, []) } };
  }

  async function sendEmailNotification(payload) {
    const recipient = String(payload.to || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) fail("A valid recipient email is required.", "INVALID_EMAIL", 400);
    const subject = String(payload.subject || "StyleMatch AI 通知").trim().slice(0, 160);
    const bodyText = String(payload.body || "").trim().slice(0, 8000);
    if (!subject || !bodyText) fail("subject and body are required.", "EMAIL_CONTENT_REQUIRED", 400);
    const notificationId = uid("notif");
    const at = now();
    const emailOutboxDir = join(dataDir, "email-outbox");
    mkdirSync(emailOutboxDir, { recursive: true });
    const outboxPath = join(emailOutboxDir, `${notificationId}.json`);
    const escapedHtml = `<div style="font-family:sans-serif;line-height:1.6;color:#1c1917">${bodyText.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])).replace(/\n/g, "<br/>")}</div>`;
    writeFileSync(outboxPath, JSON.stringify({ notification_id: notificationId, to: recipient, subject, body: bodyText, from_name: payload.from_name || "StyleMatch AI", project_id: payload.project_id || null, case_code: payload.case_code || null, created_at: at }, null, 2), "utf8");
    let status = "outbox_only";
    let providerMessageId = null;
    let deliveryError = null;
    if (smtpHost && smtpFrom) {
      try {
        const info = await sendSmtpMail({ to: recipient, subject, text: bodyText, html: escapedHtml, attachments: [] });
        status = "sent";
        providerMessageId = info.messageId || null;
      } catch (err) {
        status = "failed";
        deliveryError = err.message;
      }
    }
    db.prepare("INSERT INTO stylematch_email_notifications (notification_id,recipient_email,subject,body,from_name,project_id,case_code,status,provider_message_id,outbox_path,error,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(notificationId, recipient, subject, bodyText, payload.from_name || "StyleMatch AI", payload.project_id || null, payload.case_code || null, status, providerMessageId, outboxPath, deliveryError, at, now());
    if (status === "failed") fail("郵件通知寄送失敗，已保存於寄件記錄中。", "EMAIL_DELIVERY_FAILED", 502, { notification_id: notificationId });
    return { success: true, notification_id: notificationId, delivery_status: status, provider_message_id: providerMessageId, message: status === "sent" ? `郵件通知已寄至 ${recipient}` : `通知已保存至待寄佇列 (${recipient})` };
  }

  return {
    listHandoffsV2,
    buildHandoffV2,
    receiveHandoffV2,
    listCaseCreationProposals,
    createCaseCreationProposal,
    decideCaseCreationProposal,
    executeCaseCreationProposal,
    upsertStyleMatchProject,
    upsertStyleMatchStyleTest,
    syncStyleMatchLocalStore,
    listStyleMatchProjects,
    listUserProjects,
    syncUserProjects,
    recordKnowledgeQuery,
    createRiskAssessment,
    createGateEvent,
    buildStyleMatchPgpPackage,
    ensureWorkspaceOwner,
    listWorkspaceMembers,
    addWorkspaceMember,
    updateWorkspaceMember,
    deleteWorkspaceMember,
    createBudgetEstimate,
    listBudgetScenarios,
    createBudgetScenario,
    sendEmailNotification,
  };
}
