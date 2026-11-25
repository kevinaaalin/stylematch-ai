import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFieldEvidenceService } from "../../field-evidence.mjs";
import { createLegacyParity } from "../../legacy-parity.mjs";

const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

/**
 * Governance Service: iSAFE R5.2 Cases, Gate Evaluation, Evidence,
 * Field Evidence, Legacy Parity, Outbox Events, and Passport (PGP).
 */
export function createIsafeCasesService({
  db,
  dataDir,
  host,
  port,
  schemaVersion,
  defaultTenant,
  defaultOrganization,
  stateMachine,
  now,
  uid,
  sha256,
  fail,
}) {
  const steps = stateMachine.stages.map((stage) => stage.key);
  const stageByKey = new Map(stateMachine.stages.map((stage) => [stage.key, stage]));
  const outcomes = new Set(stateMachine.gate_outcomes);

  function persistFieldMedia(mediaId, dataUrl, filename, declaredMimeType) {
    const match = String(dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp)|video\/mp4);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) fail("Field media must be JPEG, PNG, WebP or MP4 data URL.", "FIELD_MEDIA_TYPE_INVALID");
    const buffer = Buffer.from(match[2], "base64");
    if (!buffer.length || buffer.length > 12 * 1024 * 1024) fail("Field media must be between 1 byte and 12 MB.", "FIELD_MEDIA_SIZE_INVALID", 413);
    const mimeType = declaredMimeType || match[1];
    const extension = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "video/mp4": ".mp4" }[mimeType] || ".bin";
    const directory = join(dataDir, "field-media");
    mkdirSync(directory, { recursive: true });
    const safeName = `${String(mediaId).replace(/[^a-zA-Z0-9_-]/g, "_")}${extension}`;
    writeFileSync(join(directory, safeName), buffer);
    return {
      object_ref: `local://field-media/${safeName}`,
      content_sha256: createHash("sha256").update(buffer).digest("hex"),
      bytes: buffer.length,
      mime_type: mimeType,
      original_filename: filename,
    };
  }

  const fieldEvidence = createFieldEvidenceService({ db, now, uid, sha256, fail, persistMedia: persistFieldMedia });

  function nextCaseId() {
    const year = new Date().getFullYear();
    const row = db.prepare("SELECT isafe_case_id FROM cases WHERE isafe_case_id LIKE ? ORDER BY isafe_case_id DESC LIMIT 1").get(`IS-${year}-%`);
    return `IS-${year}-${String(row ? Number(row.isafe_case_id.split("-").at(-1)) + 1 : 1).padStart(4, "0")}`;
  }

  function emitEvent(type, ctx, data, causationId = null) {
    const envelope = {
      event_id: uid("evt"),
      event_type: type,
      event_version: "1.0",
      occurred_at: now(),
      producer: "isafe-local-api",
      tenant_id: ctx.tenant_id,
      organization_id: ctx.organization_id,
      trace_id: ctx.trace_id,
      correlation_id: ctx.correlation_id || ctx.trace_id,
      causation_id: causationId,
      idempotency_key: `${ctx.idempotency_key}:${type}`,
      data,
    };
    db.prepare(`INSERT INTO outbox_events (event_id,event_type,event_version,occurred_at,producer,tenant_id,organization_id,trace_id,correlation_id,causation_id,idempotency_key,data,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(envelope.event_id, envelope.event_type, envelope.event_version, envelope.occurred_at, envelope.producer, envelope.tenant_id, envelope.organization_id, envelope.trace_id, envelope.correlation_id, envelope.causation_id, envelope.idempotency_key, JSON.stringify(data), envelope.occurred_at);
    return envelope;
  }

  const legacyParity = createLegacyParity({ db, schemaVersion, fail, emitEvent });

  function governanceSteps(currentStage) {
    const active = steps.indexOf(currentStage);
    return stateMachine.stages.map((stage, index) => ({
      sequence: stage.sequence,
      code: stage.code,
      key: stage.key,
      phase: stage.phase,
      name: stage.name,
      description: stage.description,
      status: active < 0 ? "not_started" : index < active ? "completed" : index === active ? "active" : "not_started",
      required_evidence: stage.required_evidence,
    }));
  }

  function serializeCase(row) {
    if (!row) return null;
    const source = parseJson(row.source_payload);
    const evidence = db.prepare("SELECT * FROM evidence WHERE case_id=? ORDER BY id DESC").all(row.id)
      .map((item) => ({ ...item, legal_hold: Boolean(item.legal_hold), metadata: parseJson(item.metadata) }));
    const auditLogs = db.prepare("SELECT action,actor,detail,trace_id,source_log_id,created_at FROM audit_logs WHERE case_id=? ORDER BY id DESC").all(row.id);
    const eligibility = db.prepare("SELECT eligibility_id,milestone_id,gate_stage,status,reason,contract_baseline_ref,gate_decision_id,evidence_refs,confirmed_by,effective_at,expires_at,updated_at FROM payment_eligibilities WHERE case_id=? ORDER BY id DESC").all(row.id)
      .map((item) => ({ ...item, evidence_refs: parseJson(item.evidence_refs, []) }));
    return {
      id: `isafe_${row.isafe_case_id}`,
      isafe_project_id: row.isafe_case_id,
      schema_version: row.schema_version || schemaVersion,
      tenant_id: row.tenant_id || defaultTenant,
      organization_id: row.organization_id || defaultOrganization,
      journey_id: row.journey_id,
      stylematch_project_id: row.stylematch_project_id || row.source_project_id,
      project_id: row.project_id,
      isafe_case_id: row.isafe_case_id,
      handover_id: row.handover_id,
      direct_intake_id: row.direct_intake_id,
      intake_channel: row.intake_channel || "stylematch_handover",
      correlation_id: row.correlation_id,
      source_project_id: row.source_project_id,
      source_case_code: row.source_case_code,
      source: row.intake_channel === "isafe_direct" ? "iSAFE Direct" : "StyleMatchAI",
      title: row.title,
      status: row.status,
      current_stage: row.current_stage,
      gate_status: row.gate_status,
      case_mode: source.case_mode || source.execution_mode || "design_build",
      site_address: source.site_address || null,
      floor_area_ping: source.floor_area_ping || source.square_footage || null,
      owner_phone: source.phone || source.owner_phone || null,
      stage_status: row.stage_status,
      risk_score: row.risk_score,
      version: row.version || 1,
      risk_assessment: {
        value: row.risk_score,
        status: "pilot_unverified",
        formal: false,
        source: "legacy_seed",
        rule_version: null,
        confirmed_by: null,
        human_confirmation: false,
        note: "Local pilot indicator only; not a formally approved R6 RiskScore.",
      },
      pgp_url: `http://${host}:${port}/api/v1/isafe/cases/${row.isafe_case_id}/pgp`,
      workspace_url: `http://127.0.0.1:4174/?view=projects&case=${encodeURIComponent(row.isafe_case_id)}&role=headquarter`,
      owner: source.user_email || "local-admin",
      governance_steps: governanceSteps(row.current_stage),
      evidence,
      evidence_summary: {
        timeline_events: Array.isArray(source.timeline) ? source.timeline.length : 0,
        source_audit_logs: auditLogs.length,
        registered_evidence: evidence.length,
        project_photos: source.total_photo_count || 0,
        reference_photos: source.reference_photo_count || 0,
      },
      payment_eligibilities: eligibility,
      timeline: Array.isArray(source.timeline) ? source.timeline : [],
      audit_logs: auditLogs,
      trace_id: row.trace_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  const getCaseRow = (id) => db.prepare("SELECT * FROM cases WHERE isafe_case_id=? OR source_case_code=?").get(id, id);
  const getCase = (id) => serializeCase(getCaseRow(id));

  function assertCaseScope(id, ctx) {
    const row = getCaseRow(id);
    if (!row || row.tenant_id !== ctx.tenant_id || row.organization_id !== ctx.organization_id) {
      fail("Case not found.", "CASE_NOT_FOUND", 404);
    }
    return row;
  }

  function listCases(ctx, authorizedCaseRefs) {
    const refs = authorizedCaseRefs(ctx);
    return db.prepare("SELECT * FROM cases WHERE tenant_id=? AND organization_id=? ORDER BY id DESC")
      .all(ctx.tenant_id, ctx.organization_id)
      .filter((row) => (refs.has("*") && ctx.server_role === "headquarter") || refs.has(row.isafe_case_id) || refs.has(row.source_case_code))
      .map(serializeCase);
  }

  function listOutboxEvents(ctx) {
    return db.prepare("SELECT * FROM outbox_events WHERE tenant_id=? AND organization_id=? ORDER BY id DESC LIMIT 100")
      .all(ctx.tenant_id, ctx.organization_id)
      .map((event) => ({ ...event, data: parseJson(event.data) }));
  }

  function createHandover(payload, ctx) {
    const previous = db.prepare("SELECT isafe_case_id FROM handovers WHERE idempotency_key=?").get(ctx.idempotency_key);
    if (previous) return { created: false, case: getCase(previous.isafe_case_id), idempotent_replay: true };
    const project = payload.project || payload.data || payload;
    if (!project.case_code) fail("case_code is required.");
    if (!project.twcid_match_id || project.match_status !== "matched_confirmed") {
      fail("TWCID match confirmation is required before iSAFE handover.", "MATCH_CONFIRMATION_REQUIRED", 409, {
        required_match_status: "matched_confirmed",
        actual_match_status: project.match_status || null,
        has_twcid_match_id: Boolean(project.twcid_match_id),
      });
    }
    const existing = getCase(project.case_code);
    if (existing) return { created: false, case: existing, idempotent_replay: true };
    const stylematchProjectId = project.stylematch_project_id || project.project_id;
    if (!stylematchProjectId) fail("stylematch_project_id is required.");
    const at = now();
    const ids = { journey_id: project.journey_id || uid("journey"), project_id: project.canonical_project_id || uid("project"), handover_id: uid("handover"), isafe_case_id: nextCaseId() };
    ctx.correlation_id = payload.correlation_id || project.correlation_id || ctx.trace_id;
    const caseMode = ["design_only", "construction_only", "design_build"].includes(project.case_mode || project.execution_mode) ? (project.case_mode || project.execution_mode) : "design_build";
    const firstStage = caseMode === "construction_only" ? "C1_construction_preparation" : "D1_design_preparation";
    const firstGate = caseMode === "construction_only" ? "C1_pending" : "D1_pending";
    const sourcePayload = { ...project, case_mode: caseMode, audit_logs: payload.audit_logs || [], timeline: project.timeline || [] };
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = db.prepare(`INSERT INTO cases (isafe_case_id,source_project_id,source_case_code,title,status,current_stage,gate_status,risk_score,stage_status,trace_id,source_payload,created_at,updated_at,tenant_id,organization_id,journey_id,stylematch_project_id,project_id,handover_id,correlation_id,schema_version,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`)
        .run(ids.isafe_case_id, stylematchProjectId, project.case_code, project.title || `${project.case_code} iSAFE governance project`, "active", firstStage, firstGate, 88, JSON.stringify(project.stage_status || {}), ctx.trace_id, JSON.stringify(sourcePayload), at, at, ctx.tenant_id, ctx.organization_id, ids.journey_id, stylematchProjectId, ids.project_id, ids.handover_id, ctx.correlation_id, schemaVersion);
      const caseId = Number(result.lastInsertRowid);
      db.prepare("INSERT INTO handovers (handover_id,idempotency_key,tenant_id,organization_id,journey_id,stylematch_project_id,project_id,isafe_case_id,status,trace_id,correlation_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(ids.handover_id, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, ids.journey_id, stylematchProjectId, ids.project_id, ids.isafe_case_id, "approved", ctx.trace_id, ctx.correlation_id, at);
      db.prepare("INSERT INTO link_registry (link_id,tenant_id,journey_id,stylematch_project_id,project_id,isafe_case_id,handover_id,created_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(uid("link"), ctx.tenant_id, ids.journey_id, stylematchProjectId, ids.project_id, ids.isafe_case_id, ids.handover_id, at);
      db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(caseId, firstStage, firstGate, "local-admin", "Governance initiated", ctx.trace_id, at, uid("gate"), "Conditional", `${firstStage} evidence review required`, schemaVersion, 0, 1, `${ctx.idempotency_key}:${firstGate.split("_")[0]}`);
      for (const type of ["case_master", "timeline", "audit_log"]) {
        const value = type === "case_master" ? project : (sourcePayload[type] || sourcePayload.audit_logs || []);
        db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(caseId, type, type, sha256(value), JSON.stringify({ source: "StyleMatchAI", captured_at: at }), at, uid("evidence"), "StyleMatchAI", 1, "case_participants", "project_lifecycle_plus_7_years", 0, firstStage, schemaVersion, schemaVersion, `${stylematchProjectId}:${type}`, ctx.trace_id);
      }
      for (const log of payload.audit_logs || []) db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,source_log_id,created_at) VALUES (?,?,?,?,?,?,?)").run(caseId, log.action || "source.audit.imported", log.user_id || "StyleMatchAI", log.detail || "Imported audit event", log.trace_id || ctx.trace_id, log.id || null, log.created_at || at);
      const handoverEvent = emitEvent("ProjectHandoverApproved", ctx, { ...ids, stylematch_project_id: stylematchProjectId });
      emitEvent("ProjectCreated", ctx, { ...ids, stylematch_project_id: stylematchProjectId }, handoverEvent.event_id);
      emitEvent("ISAFECaseCreated", ctx, { ...ids, stylematch_project_id: stylematchProjectId }, handoverEvent.event_id);
      emitEvent("GovernanceInitiated", ctx, { ...ids, current_stage: firstStage, case_mode: caseMode }, handoverEvent.event_id);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { created: true, case: getCase(ids.isafe_case_id), handover: ids };
  }

  function createDirectIntake(payload, ctx) {
    const previous = db.prepare("SELECT isafe_case_id FROM direct_intakes WHERE idempotency_key=?").get(ctx.idempotency_key);
    if (previous) return { created: false, case: getCase(previous.isafe_case_id), idempotent_replay: true };
    if (!payload.title?.trim()) fail("title is required.");
    if (!payload.applicant_name?.trim()) fail("applicant_name is required.");
    if (!payload.contact?.trim()) fail("contact is required.");
    if (payload.case_mode && !["design_only", "construction_only", "design_build"].includes(payload.case_mode)) fail("case_mode is invalid.", "CASE_MODE_INVALID");
    const at = now();
    const directIntakeId = uid("direct_intake");
    const projectId = uid("project");
    const journeyId = uid("journey");
    const isafeCaseId = nextCaseId();
    const sourceCaseCode = `DIRECT-${new Date().getFullYear()}-${directIntakeId.slice(-8).toUpperCase()}`;
    ctx.correlation_id = payload.correlation_id || ctx.trace_id;
    const sourcePayload = { ...payload, intake_channel: "isafe_direct", timeline: [] };
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = db.prepare(`INSERT INTO cases (isafe_case_id,source_project_id,source_case_code,title,status,current_stage,gate_status,risk_score,stage_status,trace_id,source_payload,created_at,updated_at,tenant_id,organization_id,journey_id,stylematch_project_id,project_id,handover_id,correlation_id,schema_version,version,intake_channel,direct_intake_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`)
        .run(isafeCaseId, null, sourceCaseCode, payload.title.trim(), "intake_review", "INTAKE_pending", "intake_pending", 88, JSON.stringify("direct_intake_created"), ctx.trace_id, JSON.stringify(sourcePayload), at, at, ctx.tenant_id, ctx.organization_id, journeyId, null, projectId, null, ctx.correlation_id, schemaVersion, "isafe_direct", directIntakeId);
      const caseId = Number(result.lastInsertRowid);
      db.prepare("INSERT INTO direct_intakes (direct_intake_id,idempotency_key,tenant_id,organization_id,project_id,isafe_case_id,status,trace_id,correlation_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .run(directIntakeId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, projectId, isafeCaseId, "accepted", ctx.trace_id, ctx.correlation_id, at);
      db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(caseId, "INTAKE_pending", "intake_pending", "local-admin", "Direct intake accepted for human review", ctx.trace_id, at, uid("gate"), "Conditional", "Governance has not started", schemaVersion, 0, 1, `${ctx.idempotency_key}:intake`);
      for (const type of ["direct_intake", "contact_record"]) {
        const value = type === "direct_intake" ? sourcePayload : { applicant_name: payload.applicant_name, contact: payload.contact };
        db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(caseId, type, type, sha256(value), JSON.stringify({ source: "iSAFE Direct", captured_at: at }), at, uid("evidence"), payload.applicant_name, 1, "headquarter", "project_lifecycle_plus_7_years", 0, "INTAKE_pending", schemaVersion, schemaVersion, `${directIntakeId}:${type}`, ctx.trace_id);
      }
      const createdEvent = emitEvent("ProjectCreated", ctx, { project_id: projectId, isafe_case_id: isafeCaseId, direct_intake_id: directIntakeId, intake_channel: "isafe_direct" });
      emitEvent("ISAFECaseCreated", ctx, { project_id: projectId, isafe_case_id: isafeCaseId, direct_intake_id: directIntakeId, intake_channel: "isafe_direct" }, createdEvent.event_id);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { created: true, case: getCase(isafeCaseId), direct_intake: { direct_intake_id: directIntakeId, project_id: projectId, isafe_case_id: isafeCaseId } };
  }

  function registerEvidence(id, payload, ctx) {
    const row = getCaseRow(id);
    if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
    if (!payload.evidence_type) fail("evidence_type is required.");
    const at = now();
    const evidenceId = uid("evidence");
    const digest = payload.sha256 || sha256(payload.content ?? payload.metadata ?? payload.object_ref ?? payload.evidence_type);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(row.id, payload.evidence_type, payload.label || payload.evidence_type, digest, JSON.stringify(payload.metadata || {}), at, evidenceId, payload.created_by || "local-admin", payload.version || 1, payload.permission_scope || "case_participants", payload.retention_policy || "project_lifecycle_plus_7_years", payload.legal_hold ? 1 : 0, payload.step_key || row.current_stage, payload.rule_version || schemaVersion, schemaVersion, payload.object_ref || `inline://${evidenceId}`, ctx.trace_id);
      db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)").run(row.id, "evidence.registered", payload.created_by || "local-admin", evidenceId, ctx.trace_id, at);
      emitEvent("EvidenceRegistered", { ...ctx, correlation_id: row.correlation_id }, { evidence_id: evidenceId, isafe_case_id: row.isafe_case_id, sha256: digest, step_key: payload.step_key || row.current_stage });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return getCase(row.isafe_case_id);
  }

  function startGovernance(id, payload, ctx) {
    const row = getCaseRow(id);
    if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
    if (row.current_stage !== "INTAKE_pending") fail("Case is not awaiting intake approval.", "INVALID_STATE_TRANSITION", 409, { current_stage: row.current_stage });
    if (!stateMachine.waiver_authorities.includes(payload.actor_role)) fail("Governance start requires headquarter or governance_admin authority.", "AUTHORITY_REQUIRED", 403);
    const expected = Number(payload.expected_version);
    if (!Number.isInteger(expected)) fail("expected_version is required.");
    if ((row.version || 1) !== expected) fail("Case version conflict.", "VERSION_CONFLICT", 409, { expected_version: expected, actual_version: row.version || 1 });
    const at = now();
    const source = parseJson(row.source_payload);
    const firstStage = source.case_mode === "construction_only" ? "C1_construction_preparation" : "D1_design_preparation";
    const firstGate = firstStage.startsWith("C") ? "C1_pending" : "D1_pending";
    db.exec("BEGIN IMMEDIATE");
    try {
      const changed = db.prepare("UPDATE cases SET status='active',current_stage=?,gate_status=?,version=?,state_contract_version=?,schema_version=?,updated_at=? WHERE id=? AND version=?")
        .run(firstStage, firstGate, expected + 1, schemaVersion, schemaVersion, at, row.id, expected);
      if (!changed.changes) fail("Case version conflict.", "VERSION_CONFLICT", 409);
      db.prepare("UPDATE direct_intakes SET status='governance_started' WHERE isafe_case_id=?").run(row.isafe_case_id);
      db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)")
        .run(row.id, "governance.started", payload.actor || "local-admin", payload.reason || "Direct intake approved", ctx.trace_id, at);
      emitEvent("GovernanceInitiated", { ...ctx, correlation_id: row.correlation_id }, { isafe_case_id: row.isafe_case_id, current_stage: firstStage, case_mode: source.case_mode || "design_build", before_version: expected, after_version: expected + 1 });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return getCase(row.isafe_case_id);
  }

  function evaluateGate(id, payload, ctx) {
    const row = getCaseRow(id);
    if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
    if (!outcomes.has(payload.outcome)) fail("outcome must be Passed, Failed, Conditional, or Waived.");
    const stage = stageByKey.get(row.current_stage);
    if (!stage) fail("Current state is not an evaluable governance stage.", "INVALID_STATE_TRANSITION", 409, { current_stage: row.current_stage });
    if (!payload.actor_role) fail("actor_role is required.", "AUTHORITY_REQUIRED", 403);
    const expected = Number(payload.expected_version);
    if (!Number.isInteger(expected)) fail("expected_version is required.");
    if ((row.version || 1) !== expected) fail("Case version conflict.", "VERSION_CONFLICT", 409, { expected_version: expected, actual_version: row.version || 1 });
    const existingDecision = db.prepare("SELECT gate_decision_id FROM gate_states WHERE case_id=? AND idempotency_key=? ORDER BY id DESC LIMIT 1").get(row.id, ctx.idempotency_key);
    if (existingDecision) return getCase(row.isafe_case_id);
    const evidenceTypes = new Set(db.prepare("SELECT evidence_type FROM evidence WHERE case_id=?").all(row.id).map((item) => item.evidence_type));
    const missingEvidence = stage.required_evidence.filter((type) => !evidenceTypes.has(type));
    if (payload.outcome === "Passed" && missingEvidence.length) {
      fail("Required evidence is incomplete.", "GATE_EVIDENCE_INCOMPLETE", 409, { stage: stage.key, missing_evidence: missingEvidence });
    }
    if (payload.outcome === "Waived") {
      const waiver = payload.waiver || {};
      if (!stateMachine.waiver_authorities.includes(waiver.authority) || waiver.authority !== payload.actor_role) fail("Waiver authority is invalid.", "WAIVER_AUTHORITY_REQUIRED", 403);
      if (!waiver.reason?.trim() || !waiver.expires_at) fail("Waiver reason and expires_at are required.", "WAIVER_DETAILS_REQUIRED", 400);
      if (Number.isNaN(Date.parse(waiver.expires_at)) || Date.parse(waiver.expires_at) <= Date.now()) fail("Waiver expires_at must be a future ISO date.", "WAIVER_EXPIRY_INVALID", 400);
    }
    const index = steps.indexOf(row.current_stage);
    const advances = stateMachine.advance_outcomes.includes(payload.outcome);
    if (advances) legacyParity.assertStageReady(row);
    const source = parseJson(row.source_payload);
    const modeCompletesAtD5 = source.case_mode === "design_only" && row.current_stage === "D5_construction_detail_agreements";
    const nextStage = advances ? (modeCompletesAtD5 || index >= steps.length - 1 ? "CLOSED" : steps[index + 1]) : row.current_stage;
    const nextVersion = expected + 1;
    const gateStatus = `${stage.code}_${payload.outcome.toLowerCase()}`;
    const at = now();
    const decisionId = uid("gate");
    db.exec("BEGIN IMMEDIATE");
    try {
      const changed = db.prepare("UPDATE cases SET current_stage=?,gate_status=?,status=?,version=?,state_contract_version=?,schema_version=?,updated_at=? WHERE id=? AND version=?")
        .run(nextStage, gateStatus, nextStage === "CLOSED" ? "closed" : row.status, nextVersion, schemaVersion, schemaVersion, at, row.id, expected);
      if (!changed.changes) fail("Case version conflict.", "VERSION_CONFLICT", 409);
      db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(row.id, row.current_stage, gateStatus, payload.actor || "local-admin", payload.detail || JSON.stringify({ missing_evidence: missingEvidence, waiver: payload.waiver || null }), ctx.trace_id, at, decisionId, payload.outcome, payload.reason || payload.waiver?.reason || "", payload.rule_version || schemaVersion, expected, nextVersion, ctx.idempotency_key);
      db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)").run(row.id, "gate.evaluated", payload.actor || "local-admin", `${row.current_stage}:${payload.outcome}`, ctx.trace_id, at);
      emitEvent("GateEvaluated", { ...ctx, correlation_id: row.correlation_id }, { gate_decision_id: decisionId, isafe_case_id: row.isafe_case_id, stage: row.current_stage, stage_code: stage.code, outcome: payload.outcome, missing_evidence: missingEvidence, before_version: expected, after_version: nextVersion });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return getCase(row.isafe_case_id);
  }

  function evaluatePaymentEligibility(id, payload, ctx) {
    const row = getCaseRow(id);
    if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
    for (const field of stateMachine.payment_policy.required_fields) {
      if (payload[field] === undefined || payload[field] === null || payload[field] === "") fail(`${field} is required.`, "PAYMENT_MILESTONE_INCOMPLETE");
    }
    if (!Array.isArray(payload.evidence_refs) || !payload.evidence_refs.length) fail("evidence_refs must be a non-empty array.", "PAYMENT_MILESTONE_INCOMPLETE");
    const decision = db.prepare("SELECT gate_decision_id,stage,outcome FROM gate_states WHERE case_id=? AND gate_decision_id=?").get(row.id, payload.gate_decision_id);
    if (!decision || !stateMachine.advance_outcomes.includes(decision.outcome)) fail("A Passed or authorized Waived gate decision is required.", "PAYMENT_GATE_NOT_SATISFIED", 409);
    const knownEvidence = new Set(db.prepare("SELECT evidence_id FROM evidence WHERE case_id=?").all(row.id).map((item) => item.evidence_id));
    const missingRefs = payload.evidence_refs.filter((ref) => !knownEvidence.has(ref));
    if (missingRefs.length) fail("Payment evidence references are not registered.", "PAYMENT_EVIDENCE_MISSING", 409, { missing_evidence_refs: missingRefs });
    const at = now();
    const eligibilityId = uid("eligibility");
    const stageCode = decision.stage.split("_")[0];
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO payment_eligibilities (case_id,gate_stage,status,reason,created_at,updated_at,eligibility_id,milestone_id,contract_baseline_ref,gate_decision_id,evidence_refs,confirmed_by,effective_at,expires_at,schema_version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(case_id,gate_stage) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated_at=excluded.updated_at,eligibility_id=excluded.eligibility_id,milestone_id=excluded.milestone_id,contract_baseline_ref=excluded.contract_baseline_ref,gate_decision_id=excluded.gate_decision_id,evidence_refs=excluded.evidence_refs,confirmed_by=excluded.confirmed_by,effective_at=excluded.effective_at,expires_at=excluded.expires_at,schema_version=excluded.schema_version")
        .run(row.id, stageCode, "eligible", payload.reason, at, at, eligibilityId, payload.milestone_id, payload.contract_baseline_ref, payload.gate_decision_id, JSON.stringify(payload.evidence_refs), payload.confirmed_by, payload.effective_at || at, payload.expires_at || null, schemaVersion);
      db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)")
        .run(row.id, "payment_eligibility.evaluated", payload.confirmed_by, `${payload.milestone_id}:eligible`, ctx.trace_id, at);
      emitEvent("PaymentEligibilityChanged", { ...ctx, correlation_id: row.correlation_id }, { eligibility_id: eligibilityId, isafe_case_id: row.isafe_case_id, gate_stage: decision.stage, milestone_id: payload.milestone_id, status: "eligible", payment_approved: false });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return getCase(row.isafe_case_id);
  }

  function buildPassport(caseData) {
    const parity = legacyParity.serialize(getCaseRow(caseData.isafe_case_id));
    return {
      schema: "TIGI.PGP/20260722_R5_2",
      schema_version: schemaVersion,
      generated_at: now(),
      reviewer_note: "Reviewer-ready governance passport generated from the R5.2 state contract, evidence, timeline, audit, gate, and link registry records.",
      identifiers: { tenant_id: caseData.tenant_id, organization_id: caseData.organization_id, journey_id: caseData.journey_id, stylematch_project_id: caseData.stylematch_project_id, project_id: caseData.project_id, isafe_case_id: caseData.isafe_case_id, handover_id: caseData.handover_id, trace_id: caseData.trace_id, correlation_id: caseData.correlation_id },
      case_master: { case_code: caseData.source_case_code, title: caseData.title, status: caseData.status, current_stage: caseData.current_stage, gate_status: caseData.gate_status, version: caseData.version, stage_status: parseJson(caseData.stage_status, caseData.stage_status) },
      governance_nodes: caseData.governance_steps,
      evidence_register: caseData.evidence,
      evidence_summary: caseData.evidence_summary,
      payment_eligibilities: caseData.payment_eligibilities,
      legacy_functional_parity: {
        contract_version: parity.contract_version,
        checklist_summary: parity.checklist_summary,
        contract_baseline: parity.baseline,
        payment_milestones: parity.milestones,
        receipts: parity.receipts,
        change_orders: parity.change_orders,
        messages: parity.messages,
      },
      timeline: caseData.timeline,
      audit_logs: caseData.audit_logs,
      integrity: { algorithm: "SHA-256", canonical_payload_hash: sha256({ ids: caseData.isafe_case_id, evidence: caseData.evidence.map((e) => e.sha256), version: caseData.version }) },
    };
  }

  return {
    fieldEvidence,
    legacyParity,
    nextCaseId,
    emitEvent,
    getCaseRow,
    getCase,
    assertCaseScope,
    listCases,
    listOutboxEvents,
    createHandover,
    createDirectIntake,
    registerEvidence,
    startGovernance,
    evaluateGate,
    evaluatePaymentEligibility,
    buildPassport,
  };
}
