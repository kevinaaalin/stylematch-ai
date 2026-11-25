const R9_RISK_STATES = new Set(["NORMAL", "WARNING", "RESTRICTED", "HOLD", "BLOCKED", "ESCALATED", "RESOLVED"]);
const R9_TRIGGER_RESULTS = new Set(["ALLOW", "WARN", "CONDITIONAL", "RESTRICT", "HOLD", "BLOCK", "ESCALATE"]);
const R9_REVIEW_STATUSES = new Set(["pending", "accepted", "rejected"]);

const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

/**
 * Governance Service: R9 / Patent V7 advisory evaluation objects, trigger rules,
 * governance notifications, audit outputs, and decision objects (never transitions R5.2 directly).
 */
export function createR9GovernanceService({
  db,
  schemaVersion,
  governanceRelease,
  now,
  uid,
  sha256,
  fail,
  assertCaseScope,
  assertCaseAuthorization,
  emitEvent,
}) {
  function assertNoDirectStateTransition(payload) {
    const forbidden = ["current_stage", "next_stage", "formal_state", "formal_state_transition", "gate_status"]
      .filter((field) => payload[field] !== undefined);
    if (forbidden.length) {
      fail(
        "R9 evaluation objects cannot directly change the R5.2 state machine. Use the authorized Gate evaluation endpoint.",
        "R9_DIRECT_STATE_TRANSITION_FORBIDDEN",
        409,
        { forbidden_fields: forbidden },
      );
    }
  }

  function caseRowForR9(id, ctx) {
    const row = assertCaseScope(id, ctx);
    assertCaseAuthorization(id, ctx);
    return row;
  }

  function r9RecordEvent(row, action, detail, ctx, eventType, data) {
    const at = now();
    db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)")
      .run(row.id, action, ctx.user_id, detail, ctx.trace_id, at);
    emitEvent(eventType, { ...ctx, correlation_id: row.correlation_id }, data);
    return at;
  }

  function createGovernanceDecision(id, payload, ctx) {
    assertNoDirectStateTransition(payload);
    const row = caseRowForR9(id, ctx);
    if (!payload.decision_type || !payload.outcome || !payload.rationale || !payload.rule_version) {
      fail("decision_type, outcome, rationale, and rule_version are required.");
    }
    const decisionObjectId = payload.decision_object_id || uid("decision");
    const existing = db.prepare("SELECT * FROM governance_decision_objects WHERE decision_object_id=?").get(decisionObjectId);
    if (existing) return { ...existing, source_refs: parseJson(existing.source_refs, []), idempotent_replay: true };
    const sourceRefs = Array.isArray(payload.source_refs) ? payload.source_refs : [];
    const at = now();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO governance_decision_objects (decision_object_id,case_id,decision_type,outcome,rationale,source_refs,authority_role,decided_by,rule_version,trace_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(decisionObjectId, row.id, payload.decision_type, payload.outcome, payload.rationale, JSON.stringify(sourceRefs), ctx.case_role, ctx.user_id, payload.rule_version, ctx.trace_id, at);
      r9RecordEvent(row, "governance.decision.recorded", `${decisionObjectId}:${payload.outcome}`, ctx, "GovernanceDecisionRecorded", { decision_object_id: decisionObjectId, isafe_case_id: row.isafe_case_id, outcome: payload.outcome, state_transition_applied: false });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { decision_object_id: decisionObjectId, decision_type: payload.decision_type, outcome: payload.outcome, rationale: payload.rationale, source_refs: sourceRefs, authority_role: ctx.case_role, decided_by: ctx.user_id, rule_version: payload.rule_version, trace_id: ctx.trace_id, created_at: at, state_transition_applied: false };
  }

  function createGovernanceRiskState(id, payload, ctx) {
    assertNoDirectStateTransition(payload);
    const row = caseRowForR9(id, ctx);
    if (!R9_RISK_STATES.has(payload.state)) fail("state is not a Patent V7 risk state.", "R9_RISK_STATE_INVALID");
    if (!payload.rule_version || !payload.source_type) fail("rule_version and source_type are required.");
    const review = payload.human_review_status || "pending";
    if (!R9_REVIEW_STATUSES.has(review)) fail("human_review_status is invalid.");
    const riskStateId = payload.risk_state_id || uid("risk_state");
    const reasons = Array.isArray(payload.reasons) ? payload.reasons : [];
    const at = now();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO governance_risk_states (risk_state_id,case_id,state,score,reasons,source_type,rule_version,human_review_status,decision_object_id,trace_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(riskStateId, row.id, payload.state, Number.isFinite(Number(payload.score)) ? Number(payload.score) : null, JSON.stringify(reasons), payload.source_type, payload.rule_version, review, payload.decision_object_id || null, ctx.trace_id, ctx.user_id, at);
      r9RecordEvent(row, "governance.risk_state.recorded", `${riskStateId}:${payload.state}`, ctx, "GovernanceRiskStateRecorded", { risk_state_id: riskStateId, isafe_case_id: row.isafe_case_id, state: payload.state, state_transition_applied: false });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { risk_state_id: riskStateId, state: payload.state, score: Number.isFinite(Number(payload.score)) ? Number(payload.score) : null, reasons, source_type: payload.source_type, rule_version: payload.rule_version, human_review_status: review, decision_object_id: payload.decision_object_id || null, trace_id: ctx.trace_id, created_at: at, state_transition_applied: false };
  }

  function upsertTriggerRule(payload, ctx) {
    if (!payload.rule_id || !payload.name || !payload.version || !R9_TRIGGER_RESULTS.has(payload.outcome)) {
      fail("rule_id, name, version, and a valid Patent V7 outcome are required.");
    }
    const status = payload.status || "draft";
    if (!["draft", "active", "retired"].includes(status)) fail("Trigger rule status is invalid.");
    const at = now();
    db.prepare(`
      INSERT INTO governance_trigger_rules (rule_id,tenant_id,organization_id,name,version,status,condition_json,outcome,pending_action,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(rule_id,version,tenant_id,organization_id) DO UPDATE SET
        name=excluded.name,status=excluded.status,condition_json=excluded.condition_json,outcome=excluded.outcome,
        pending_action=excluded.pending_action,updated_at=excluded.updated_at
    `).run(payload.rule_id, ctx.tenant_id, ctx.organization_id, payload.name, payload.version, status, JSON.stringify(payload.condition || {}), payload.outcome, payload.pending_action || null, ctx.user_id, at, at);
    return { rule_id: payload.rule_id, name: payload.name, version: payload.version, status, condition: payload.condition || {}, outcome: payload.outcome, pending_action: payload.pending_action || null, updated_at: at };
  }

  function listTriggerRules(ctx) {
    return db.prepare("SELECT rule_id,name,version,status,condition_json,outcome,pending_action,created_by,created_at,updated_at FROM governance_trigger_rules WHERE tenant_id=? AND organization_id=? ORDER BY id DESC")
      .all(ctx.tenant_id, ctx.organization_id)
      .map((item) => ({ ...item, condition: parseJson(item.condition_json), condition_json: undefined }));
  }

  function queueGovernanceNotification(row, sourceType, sourceId, severity, policyVersion, ctx) {
    const notificationId = uid("notification");
    const at = now();
    db.prepare(`INSERT INTO governance_notifications (notification_id,case_id,source_type,source_id,severity,channel,recipient_role,status,escalation_level,policy_version,due_at,trace_id,created_at) VALUES (?,?,?,?,?,'in_app','reviewer','queued',0,?,?,?,?)`)
      .run(notificationId, row.id, sourceType, sourceId, severity, policyVersion, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), ctx.trace_id, at);
    return notificationId;
  }

  function updateGovernanceNotification(id, notificationId, action, ctx) {
    const row = caseRowForR9(id, ctx);
    const notification = db.prepare("SELECT * FROM governance_notifications WHERE notification_id=? AND case_id=?").get(notificationId, row.id);
    if (!notification) fail("Governance notification was not found.", "R9_NOTIFICATION_NOT_FOUND", 404);
    const at = now();
    if (action === "acknowledge") {
      db.prepare("UPDATE governance_notifications SET status='acknowledged',acknowledged_by=?,acknowledged_at=? WHERE id=?")
        .run(ctx.user_id, at, notification.id);
    } else if (action === "escalate") {
      db.prepare("UPDATE governance_notifications SET status='escalated',escalation_level=escalation_level+1 WHERE id=?")
        .run(notification.id);
    } else {
      fail("Notification action is invalid.");
    }
    r9RecordEvent(row, `governance.notification.${action}d`, notificationId, ctx, action === "acknowledge" ? "GovernanceNotificationAcknowledged" : "GovernanceNotificationEscalated", { notification_id: notificationId, isafe_case_id: row.isafe_case_id, state_transition_applied: false });
    const updated = db.prepare("SELECT * FROM governance_notifications WHERE id=?").get(notification.id);
    delete updated.id;
    delete updated.case_id;
    return { ...updated, state_transition_applied: false };
  }

  function createTriggerEvaluation(id, payload, ctx) {
    assertNoDirectStateTransition(payload);
    const row = caseRowForR9(id, ctx);
    if (!payload.rule_id || !payload.reason) fail("rule_id and reason are required.");
    const configuredRule = db.prepare("SELECT * FROM governance_trigger_rules WHERE rule_id=? AND tenant_id=? AND organization_id=? AND status='active' ORDER BY id DESC LIMIT 1")
      .get(payload.rule_id, ctx.tenant_id, ctx.organization_id);
    const ruleVersion = payload.rule_version || configuredRule?.version;
    const result = payload.result || configuredRule?.outcome;
    if (!ruleVersion) fail("rule_version is required when no active rule exists.", "R9_TRIGGER_RULE_VERSION_REQUIRED");
    if (!R9_TRIGGER_RESULTS.has(result)) fail("result is not a Patent V7 trigger result.", "R9_TRIGGER_RESULT_INVALID");
    const review = payload.human_review_status || "pending";
    if (!R9_REVIEW_STATUSES.has(review)) fail("human_review_status is invalid.");
    const triggerEvaluationId = payload.trigger_evaluation_id || uid("trigger");
    const pendingAction = payload.pending_action || configuredRule?.pending_action || (result === "ALLOW" ? null : "human_governance_review");
    const at = now();
    let notificationId = null;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO governance_trigger_evaluations (trigger_evaluation_id,case_id,rule_id,result,facts,reason,pending_action,rule_version,human_review_status,decision_object_id,trace_id,evaluated_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(triggerEvaluationId, row.id, payload.rule_id, result, JSON.stringify(payload.facts || {}), payload.reason, pendingAction, ruleVersion, review, payload.decision_object_id || null, ctx.trace_id, ctx.user_id, at);
      if (result !== "ALLOW") notificationId = queueGovernanceNotification(row, "trigger_evaluation", triggerEvaluationId, result, ruleVersion, ctx);
      r9RecordEvent(row, "governance.trigger.evaluated", `${triggerEvaluationId}:${result}`, ctx, "GovernanceTriggerEvaluated", { trigger_evaluation_id: triggerEvaluationId, isafe_case_id: row.isafe_case_id, result, pending_action: pendingAction, notification_id: notificationId, state_transition_applied: false });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { trigger_evaluation_id: triggerEvaluationId, rule_id: payload.rule_id, result, facts: payload.facts || {}, reason: payload.reason, pending_action: pendingAction, rule_version: ruleVersion, human_review_status: review, decision_object_id: payload.decision_object_id || null, notification_id: notificationId, trace_id: ctx.trace_id, created_at: at, state_transition_applied: false };
  }

  function createExternalGovernanceEvaluation(id, payload, ctx) {
    assertNoDirectStateTransition(payload);
    const row = caseRowForR9(id, ctx);
    if (!payload.provider_id || !payload.evaluation_type || payload.input === undefined || payload.output === undefined) fail("provider_id, evaluation_type, input, and output are required.");
    const review = payload.review_status || "pending";
    if (!R9_REVIEW_STATUSES.has(review)) fail("review_status is invalid.");
    const externalEvaluationId = payload.external_evaluation_id || uid("external_eval");
    const at = now();
    const inputSha = sha256(payload.input);
    const outputSha = sha256(payload.output);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO external_governance_evaluations (external_evaluation_id,case_id,provider_id,evaluation_type,authority_classification,input_sha256,output_sha256,result,review_status,admitted_by,decision_object_id,trace_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(externalEvaluationId, row.id, payload.provider_id, payload.evaluation_type, payload.authority_classification || "advisory", inputSha, outputSha, JSON.stringify(payload.output), review, review === "accepted" ? ctx.user_id : null, payload.decision_object_id || null, ctx.trace_id, at);
      r9RecordEvent(row, "governance.external_evaluation.recorded", `${externalEvaluationId}:${review}`, ctx, "ExternalGovernanceEvaluationRecorded", { external_evaluation_id: externalEvaluationId, isafe_case_id: row.isafe_case_id, review_status: review, state_transition_applied: false });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { external_evaluation_id: externalEvaluationId, provider_id: payload.provider_id, evaluation_type: payload.evaluation_type, authority_classification: payload.authority_classification || "advisory", input_sha256: inputSha, output_sha256: outputSha, result: payload.output, review_status: review, admitted_by: review === "accepted" ? ctx.user_id : null, decision_object_id: payload.decision_object_id || null, trace_id: ctx.trace_id, created_at: at, state_transition_applied: false };
  }

  function createGovernanceAuditOutput(id, payload, ctx) {
    assertNoDirectStateTransition(payload);
    const row = caseRowForR9(id, ctx);
    if (!payload.output_type || payload.payload === undefined) fail("output_type and payload are required.");
    const auditOutputId = payload.audit_output_id || uid("audit_output");
    const sourceRefs = Array.isArray(payload.source_refs) ? payload.source_refs : [];
    const status = payload.status || "draft";
    const digest = sha256(payload.payload);
    const at = now();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO governance_audit_outputs (audit_output_id,case_id,output_type,status,payload,payload_sha256,source_refs,decision_object_id,signed_by,trace_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(auditOutputId, row.id, payload.output_type, status, JSON.stringify(payload.payload), digest, JSON.stringify(sourceRefs), payload.decision_object_id || null, payload.signed_by || null, ctx.trace_id, ctx.user_id, at);
      r9RecordEvent(row, "governance.audit_output.created", `${auditOutputId}:${status}`, ctx, "GovernanceAuditOutputCreated", { audit_output_id: auditOutputId, isafe_case_id: row.isafe_case_id, payload_sha256: digest, status, state_transition_applied: false });
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return { audit_output_id: auditOutputId, output_type: payload.output_type, status, payload: payload.payload, payload_sha256: digest, source_refs: sourceRefs, decision_object_id: payload.decision_object_id || null, signed_by: payload.signed_by || null, trace_id: ctx.trace_id, created_at: at, state_transition_applied: false };
  }

  function listR9GovernanceObjects(id, ctx) {
    const row = caseRowForR9(id, ctx);
    const parseRows = (sql, fields = []) => db.prepare(sql).all(row.id).map((item) => {
      const output = { ...item };
      for (const field of fields) output[field] = parseJson(output[field], field.endsWith("refs") || field === "reasons" ? [] : {});
      delete output.case_id;
      delete output.id;
      return output;
    });
    return {
      release_id: governanceRelease.release_id,
      state_contract_version: schemaVersion,
      isafe_case_id: row.isafe_case_id,
      current_stage: row.current_stage,
      gate_status: row.gate_status,
      risk_states: parseRows("SELECT * FROM governance_risk_states WHERE case_id=? ORDER BY id DESC", ["reasons"]),
      trigger_evaluations: parseRows("SELECT * FROM governance_trigger_evaluations WHERE case_id=? ORDER BY id DESC", ["facts"]),
      audit_outputs: parseRows("SELECT * FROM governance_audit_outputs WHERE case_id=? ORDER BY id DESC", ["payload", "source_refs"]),
      external_evaluations: parseRows("SELECT * FROM external_governance_evaluations WHERE case_id=? ORDER BY id DESC", ["result"]),
      decision_objects: parseRows("SELECT * FROM governance_decision_objects WHERE case_id=? ORDER BY id DESC", ["source_refs"]),
      notifications: parseRows("SELECT * FROM governance_notifications WHERE case_id=? ORDER BY id DESC"),
    };
  }

  return {
    createGovernanceDecision,
    createGovernanceRiskState,
    upsertTriggerRule,
    listTriggerRules,
    updateGovernanceNotification,
    createTriggerEvaluation,
    createExternalGovernanceEvaluation,
    createGovernanceAuditOutput,
    listR9GovernanceObjects,
  };
}
