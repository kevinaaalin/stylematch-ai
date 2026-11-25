import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

/**
 * Governance DB Bootstrap: opens SQLite WAL connection, creates all tables & indexes,
 * runs additive column migrations, backfills legacy case/evidence rows,
 * and migrates R5.2 legacy state machine stages.
 */
export function initDatabase({
  dbPath,
  schemaVersion,
  defaultTenant,
  defaultOrganization,
  stateMachine,
  now,
}) {
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      isafe_case_id TEXT NOT NULL UNIQUE,
      source_project_id TEXT,
      source_case_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      current_stage TEXT NOT NULL DEFAULT 'D1_design_preparation',
      gate_status TEXT NOT NULL DEFAULT 'D1_pending',
      risk_score INTEGER NOT NULL DEFAULT 88,
      stage_status TEXT,
      trace_id TEXT NOT NULL,
      source_payload TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS gate_states (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      stage TEXT NOT NULL,
      gate_status TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      evidence_type TEXT NOT NULL,
      label TEXT,
      sha256 TEXT,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT,
      trace_id TEXT NOT NULL,
      source_log_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS payment_eligibilities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      gate_stage TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'not_eligible',
      reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(case_id, gate_stage),
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS handovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      handover_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      journey_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      isafe_case_id TEXT NOT NULL,
      status TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS link_registry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      link_id TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      journey_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      isafe_case_id TEXT NOT NULL,
      handover_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outbox_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      event_version TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      producer TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      causation_id TEXT,
      idempotency_key TEXT NOT NULL,
      data TEXT NOT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS direct_intakes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      direct_intake_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      isafe_case_id TEXT NOT NULL,
      status TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_image_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ai_task_id TEXT NOT NULL UNIQUE,
      prompt_id TEXT,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      purpose TEXT NOT NULL,
      consent_ref TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      stylematch_project_id TEXT,
      case_code TEXT,
      prompt TEXT NOT NULL,
      negative_prompt TEXT NOT NULL,
      workflow_version TEXT NOT NULL,
      checkpoint TEXT NOT NULL,
      seed INTEGER NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      status TEXT NOT NULL,
      output_filename TEXT,
      output_subfolder TEXT,
      output_type TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_download_entitlements (
      ai_task_id TEXT PRIMARY KEY,
      checkout_session_id TEXT UNIQUE,
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      amount_total INTEGER,
      currency TEXT,
      paid_at TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stylematch_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stylematch_project_id TEXT NOT NULL UNIQUE,
      case_code TEXT,
      user_email TEXT,
      source_status TEXT,
      stage_status TEXT,
      service_option TEXT,
      house_type TEXT,
      room_layout TEXT,
      square_footage REAL,
      budget_range TEXT,
      trace_id TEXT,
      source_payload TEXT NOT NULL DEFAULT '{}',
      synced_at TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS stylematch_style_tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      style_test_id TEXT NOT NULL UNIQUE,
      user_email TEXT,
      primary_style TEXT,
      secondary_style TEXT,
      trace_id TEXT,
      source_payload TEXT NOT NULL DEFAULT '{}',
      synced_at TEXT NOT NULL,
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS stylematch_knowledge_queries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query_id TEXT NOT NULL UNIQUE,
      stylematch_project_id TEXT,
      case_code TEXT,
      query_text TEXT NOT NULL,
      answer TEXT,
      result_count INTEGER NOT NULL DEFAULT 0,
      top_sources TEXT NOT NULL DEFAULT '[]',
      source_payload TEXT NOT NULL DEFAULT '{}',
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stylematch_risk_assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assessment_id TEXT NOT NULL UNIQUE,
      stylematch_project_id TEXT,
      case_code TEXT,
      risk_level TEXT NOT NULL,
      risk_score REAL,
      reasons TEXT NOT NULL DEFAULT '[]',
      source_payload TEXT NOT NULL DEFAULT '{}',
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stylematch_gate_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gate_event_id TEXT NOT NULL UNIQUE,
      stylematch_project_id TEXT,
      case_code TEXT,
      gate_key TEXT NOT NULL,
      status TEXT NOT NULL,
      reason TEXT,
      source_payload TEXT NOT NULL DEFAULT '{}',
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stylematch_pgp_packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pgp_id TEXT NOT NULL UNIQUE,
      stylematch_project_id TEXT,
      case_code TEXT,
      package_status TEXT NOT NULL DEFAULT 'draft',
      package_payload TEXT NOT NULL DEFAULT '{}',
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS structured_space_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      snapshot_id TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'candidate',
      schema_version TEXT NOT NULL,
      floorplan_version TEXT NOT NULL,
      confidence REAL,
      payload TEXT NOT NULL,
      correction_refs TEXT NOT NULL DEFAULT '[]',
      checksum TEXT NOT NULL,
      parent_snapshot_id TEXT,
      approved_by TEXT,
      approved_at TEXT,
      requires_confirmation INTEGER NOT NULL DEFAULT 1,
      parser_metadata TEXT NOT NULL DEFAULT '{}',
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, organization_id, stylematch_project_id, revision)
    );
    CREATE TABLE IF NOT EXISTS structured_space_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      correction_id TEXT NOT NULL UNIQUE,
      snapshot_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      before_value TEXT,
      after_value TEXT,
      reason TEXT,
      actor TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(snapshot_id) REFERENCES structured_space_snapshots(snapshot_id)
    );
    CREATE TABLE IF NOT EXISTS auto_layout_candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      layout_id TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      structured_space_ref TEXT NOT NULL,
      revision INTEGER NOT NULL,
      status TEXT NOT NULL,
      conceptual INTEGER NOT NULL DEFAULT 1,
      schema_version TEXT NOT NULL,
      rule_version TEXT NOT NULL,
      placements TEXT NOT NULL,
      validation TEXT NOT NULL,
      score REAL NOT NULL DEFAULT 0,
      checksum TEXT NOT NULL,
      approved_by TEXT,
      approved_at TEXT,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, organization_id, stylematch_project_id, revision),
      FOREIGN KEY(structured_space_ref) REFERENCES structured_space_snapshots(snapshot_id)
    );
    CREATE TABLE IF NOT EXISTS stylematch_proposal_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      proposal_snapshot_id TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'candidate',
      schema_version TEXT NOT NULL,
      structured_space_ref TEXT NOT NULL,
      approved_layout_ref TEXT NOT NULL,
      payload TEXT NOT NULL,
      checksum TEXT NOT NULL,
      parent_snapshot_id TEXT,
      approved_by TEXT,
      approved_at TEXT,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, organization_id, stylematch_project_id, revision),
      FOREIGN KEY(structured_space_ref) REFERENCES structured_space_snapshots(snapshot_id),
      FOREIGN KEY(approved_layout_ref) REFERENCES auto_layout_candidates(layout_id)
    );
    CREATE TABLE IF NOT EXISTS governance_handoffs_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      handoff_v2_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ready_for_intake',
      schema_version TEXT NOT NULL,
      manifest TEXT NOT NULL,
      manifest_checksum TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, organization_id, idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS governance_handoff_receipts_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id TEXT NOT NULL UNIQUE,
      handoff_v2_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'intake_received',
      schema_version TEXT NOT NULL,
      received_manifest_checksum TEXT NOT NULL,
      receipt_payload TEXT NOT NULL,
      receipt_checksum TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      received_by TEXT NOT NULL,
      received_at TEXT NOT NULL,
      FOREIGN KEY(handoff_v2_id) REFERENCES governance_handoffs_v2(handoff_v2_id)
    );
    CREATE TABLE IF NOT EXISTS isafe_case_creation_proposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      proposal_id TEXT NOT NULL UNIQUE,
      handoff_v2_id TEXT NOT NULL UNIQUE,
      receipt_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_review',
      version INTEGER NOT NULL DEFAULT 1,
      schema_version TEXT NOT NULL,
      proposal_payload TEXT NOT NULL,
      reviewed_by TEXT,
      review_rationale TEXT,
      reviewed_at TEXT,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(handoff_v2_id) REFERENCES governance_handoffs_v2(handoff_v2_id),
      FOREIGN KEY(receipt_id) REFERENCES governance_handoff_receipts_v2(receipt_id)
    );
    CREATE TABLE IF NOT EXISTS isafe_case_creation_executions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      execution_id TEXT NOT NULL UNIQUE,
      proposal_id TEXT NOT NULL UNIQUE,
      handoff_v2_id TEXT NOT NULL,
      receipt_id TEXT NOT NULL,
      isafe_case_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      schema_version TEXT NOT NULL,
      execution_payload TEXT NOT NULL,
      execution_checksum TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      executed_by TEXT NOT NULL,
      executed_at TEXT NOT NULL,
      FOREIGN KEY(proposal_id) REFERENCES isafe_case_creation_proposals(proposal_id),
      FOREIGN KEY(handoff_v2_id) REFERENCES governance_handoffs_v2(handoff_v2_id),
      FOREIGN KEY(receipt_id) REFERENCES governance_handoff_receipts_v2(receipt_id)
    );
    CREATE TABLE IF NOT EXISTS stylematch_approved_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id TEXT NOT NULL UNIQUE,
      logical_asset_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'candidate',
      schema_version TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      label TEXT NOT NULL,
      local_ref TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      checksum TEXT NOT NULL,
      parent_asset_id TEXT,
      approved_by TEXT,
      approved_at TEXT,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, organization_id, stylematch_project_id, logical_asset_id, revision)
    );
    CREATE TABLE IF NOT EXISTS stylematch_local_artifacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artifact_id TEXT NOT NULL UNIQUE,
      logical_artifact_id TEXT NOT NULL,
      artifact_kind TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'candidate',
      schema_version TEXT NOT NULL,
      label TEXT NOT NULL,
      local_ref TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      checksum TEXT NOT NULL,
      parent_artifact_id TEXT,
      approved_by TEXT,
      approved_at TEXT,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, organization_id, stylematch_project_id, artifact_kind, logical_artifact_id, revision)
    );
    CREATE TABLE IF NOT EXISTS stylematch_external_tool_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      connection_id TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      tool_type TEXT NOT NULL,
      external_project_ref TEXT NOT NULL,
      adapter_mode TEXT NOT NULL,
      connector_version TEXT NOT NULL,
      status TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stylematch_external_tool_scenes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scene_id TEXT NOT NULL UNIQUE,
      connection_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      stylematch_project_id TEXT NOT NULL,
      external_scene_ref TEXT NOT NULL,
      viewport_ref TEXT,
      camera TEXT NOT NULL,
      geometry_ref TEXT,
      material_refs TEXT NOT NULL DEFAULT '[]',
      structured_space_ref TEXT,
      checksum TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(connection_id) REFERENCES stylematch_external_tool_sessions(connection_id)
    );
    CREATE TABLE IF NOT EXISTS governance_decision_objects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      decision_object_id TEXT NOT NULL UNIQUE,
      case_id INTEGER NOT NULL,
      decision_type TEXT NOT NULL,
      outcome TEXT NOT NULL,
      rationale TEXT NOT NULL,
      source_refs TEXT NOT NULL DEFAULT '[]',
      authority_role TEXT NOT NULL,
      decided_by TEXT NOT NULL,
      rule_version TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS governance_risk_states (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      risk_state_id TEXT NOT NULL UNIQUE,
      case_id INTEGER NOT NULL,
      state TEXT NOT NULL,
      score REAL,
      reasons TEXT NOT NULL DEFAULT '[]',
      source_type TEXT NOT NULL,
      rule_version TEXT NOT NULL,
      human_review_status TEXT NOT NULL DEFAULT 'pending',
      decision_object_id TEXT,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS governance_trigger_evaluations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trigger_evaluation_id TEXT NOT NULL UNIQUE,
      case_id INTEGER NOT NULL,
      rule_id TEXT NOT NULL,
      result TEXT NOT NULL,
      facts TEXT NOT NULL DEFAULT '{}',
      reason TEXT NOT NULL,
      pending_action TEXT,
      rule_version TEXT NOT NULL,
      human_review_status TEXT NOT NULL DEFAULT 'pending',
      decision_object_id TEXT,
      trace_id TEXT NOT NULL,
      evaluated_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS governance_trigger_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      version TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      condition_json TEXT NOT NULL DEFAULT '{}',
      outcome TEXT NOT NULL,
      pending_action TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(rule_id, version, tenant_id, organization_id)
    );
    CREATE TABLE IF NOT EXISTS governance_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notification_id TEXT NOT NULL UNIQUE,
      case_id INTEGER NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      severity TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'in_app',
      recipient_role TEXT NOT NULL DEFAULT 'reviewer',
      status TEXT NOT NULL DEFAULT 'queued',
      escalation_level INTEGER NOT NULL DEFAULT 0,
      policy_version TEXT NOT NULL,
      due_at TEXT,
      acknowledged_by TEXT,
      acknowledged_at TEXT,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS governance_audit_outputs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_output_id TEXT NOT NULL UNIQUE,
      case_id INTEGER NOT NULL,
      output_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      payload TEXT NOT NULL,
      payload_sha256 TEXT NOT NULL,
      source_refs TEXT NOT NULL DEFAULT '[]',
      decision_object_id TEXT,
      signed_by TEXT,
      trace_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS external_governance_evaluations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_evaluation_id TEXT NOT NULL UNIQUE,
      case_id INTEGER NOT NULL,
      provider_id TEXT NOT NULL,
      evaluation_type TEXT NOT NULL,
      authority_classification TEXT NOT NULL DEFAULT 'advisory',
      input_sha256 TEXT NOT NULL,
      output_sha256 TEXT NOT NULL,
      result TEXT NOT NULL,
      review_status TEXT NOT NULL DEFAULT 'pending',
      admitted_by TEXT,
      decision_object_id TEXT,
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(case_id) REFERENCES cases(id)
    );
    CREATE TABLE IF NOT EXISTS style_test_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id TEXT NOT NULL UNIQUE,
      style_test_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      result_payload TEXT NOT NULL,
      result_delivery_consent INTEGER NOT NULL,
      marketing_consent INTEGER NOT NULL DEFAULT 0,
      marketing_consent_status TEXT NOT NULL,
      privacy_notice_version TEXT NOT NULL,
      consent_recorded_at TEXT NOT NULL,
      retention_until TEXT NOT NULL,
      marketing_withdrawn_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS style_test_email_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      delivery_id TEXT NOT NULL UNIQUE,
      lead_id TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      ai_task_ids TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      provider_message_id TEXT,
      outbox_path TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(lead_id) REFERENCES style_test_leads(lead_id)
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      email_verified INTEGER NOT NULL DEFAULT 0,
      name TEXT,
      avatar_url TEXT,
      tier TEXT NOT NULL DEFAULT 'free',
      role TEXT NOT NULL DEFAULT 'user',
      token_version INTEGER NOT NULL DEFAULT 1,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

    CREATE TABLE IF NOT EXISTS user_identities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      identity_id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_uid TEXT NOT NULL,
      credential TEXT,
      identity_data TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(provider, provider_uid),
      FOREIGN KEY(user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_identities_user_id ON user_identities(user_id);
    CREATE INDEX IF NOT EXISTS idx_identities_provider_uid ON user_identities(provider, provider_uid);

    CREATE TABLE IF NOT EXISTS user_verification_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      token_type TEXT NOT NULL,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_verification_user_code ON user_verification_tokens(email, code, token_type);

    CREATE TABLE IF NOT EXISTS user_subscriptions (
      user_id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL DEFAULT 'free',
      point_balance INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      auto_renew INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_payment_methods (
      method_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      method_type TEXT NOT NULL,
      label TEXT NOT NULL,
      brand TEXT,
      last4 TEXT,
      exp_month INTEGER,
      exp_year INTEGER,
      bank_code TEXT,
      account_suffix TEXT,
      invoice_title TEXT,
      tax_id TEXT,
      billing_email TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_methods_user_id ON user_payment_methods(user_id);

    CREATE TABLE IF NOT EXISTS stylematch_workspace_members (
      member_id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      scope TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(owner_user_id, email)
    );

    CREATE TABLE IF NOT EXISTS stylematch_email_notifications (
      notification_id TEXT PRIMARY KEY,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      from_name TEXT,
      project_id TEXT,
      case_code TEXT,
      status TEXT NOT NULL,
      provider_message_id TEXT,
      outbox_path TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stylematch_budget_estimates (
      estimate_id TEXT PRIMARY KEY,
      stylematch_project_id TEXT,
      user_id TEXT,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stylematch_budget_scenarios (
      scenario_id TEXT PRIMARY KEY,
      stylematch_project_id TEXT NOT NULL,
      user_id TEXT,
      name TEXT NOT NULL,
      version INTEGER NOT NULL,
      parent_scenario_id TEXT,
      items TEXT NOT NULL,
      total_cents INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  function ensureColumn(table, name, definition) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((column) => column.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }

  [
    ["tenant_id", "TEXT"], ["organization_id", "TEXT"], ["journey_id", "TEXT"],
    ["stylematch_project_id", "TEXT"], ["project_id", "TEXT"], ["handover_id", "TEXT"],
    ["correlation_id", "TEXT"], ["schema_version", `TEXT DEFAULT '${schemaVersion}'`], ["version", "INTEGER DEFAULT 1"],
    ["intake_channel", "TEXT DEFAULT 'stylematch_handover'"], ["direct_intake_id", "TEXT"],
    ["migration_source_stage", "TEXT"], ["state_contract_version", `TEXT DEFAULT '${schemaVersion}'`],
  ].forEach(([name, definition]) => ensureColumn("cases", name, definition));
  [
    ["gate_decision_id", "TEXT"], ["outcome", "TEXT"], ["reason", "TEXT"], ["rule_version", "TEXT"],
    ["before_version", "INTEGER"], ["after_version", "INTEGER"], ["idempotency_key", "TEXT"],
  ].forEach(([name, definition]) => ensureColumn("gate_states", name, definition));
  [
    ["evidence_id", "TEXT"], ["created_by", "TEXT"], ["version", "INTEGER DEFAULT 1"],
    ["permission_scope", "TEXT"], ["retention_policy", "TEXT"], ["legal_hold", "INTEGER DEFAULT 0"],
    ["step_key", "TEXT"], ["rule_version", "TEXT"], ["schema_version", `TEXT DEFAULT '${schemaVersion}'`],
    ["object_ref", "TEXT"], ["trace_id", "TEXT"],
  ].forEach(([name, definition]) => ensureColumn("evidence", name, definition));
  [
    ["eligibility_id", "TEXT"], ["milestone_id", "TEXT"], ["contract_baseline_ref", "TEXT"],
    ["gate_decision_id", "TEXT"], ["evidence_refs", "TEXT"], ["confirmed_by", "TEXT"],
    ["effective_at", "TEXT"], ["expires_at", "TEXT"], ["schema_version", `TEXT DEFAULT '${schemaVersion}'`],
  ].forEach(([name, definition]) => ensureColumn("payment_eligibilities", name, definition));
  [
    ["style_id", "TEXT"], ["style_catalog_version", "TEXT"], ["source_media_count", "INTEGER DEFAULT 0"],
    ["requested_output_type", "TEXT DEFAULT 'perspective_draft'"], ["quality_report", "TEXT"],
    ["operation_metadata", "TEXT"], ["output_sha256", "TEXT"],
    ["provider_id", "TEXT DEFAULT 'comfyui'"], ["model_id", "TEXT"], ["output_path", "TEXT"],
    ["output_mime_type", "TEXT"], ["synthid_required", "INTEGER DEFAULT 0"], ["provider_metadata", "TEXT"],
  ].forEach(([name, definition]) => ensureColumn("ai_image_tasks", name, definition));
  [
    ["requires_confirmation", "INTEGER NOT NULL DEFAULT 1"],
    ["parser_metadata", "TEXT NOT NULL DEFAULT '{}'"],
  ].forEach(([name, definition]) => ensureColumn("structured_space_snapshots", name, definition));
  [
    ["score", "REAL NOT NULL DEFAULT 0"],
    ["approved_by", "TEXT"],
    ["approved_at", "TEXT"],
  ].forEach(([name, definition]) => ensureColumn("auto_layout_candidates", name, definition));

  ensureColumn("stylematch_projects", "user_id", "TEXT");
  ensureColumn("stylematch_style_tests", "user_id", "TEXT");
  ensureColumn("ai_image_tasks", "user_id", "TEXT");
  ensureColumn("ai_image_tasks", "capability_token", "TEXT");

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_stylematch_projects_user_id ON stylematch_projects(user_id);
    CREATE INDEX IF NOT EXISTS idx_stylematch_style_tests_user_id ON stylematch_style_tests(user_id);
    CREATE INDEX IF NOT EXISTS idx_ai_image_tasks_user_id ON ai_image_tasks(user_id);
  `);

  for (const row of db.prepare("SELECT id,isafe_case_id,source_project_id,trace_id,tenant_id,organization_id,journey_id,stylematch_project_id,project_id,handover_id,correlation_id,schema_version,version,intake_channel FROM cases").all()) {
    db.prepare("UPDATE cases SET tenant_id=?,organization_id=?,journey_id=?,stylematch_project_id=?,project_id=?,handover_id=?,correlation_id=?,schema_version=?,version=? WHERE id=?")
      .run(
        row.tenant_id || defaultTenant,
        row.organization_id || defaultOrganization,
        row.journey_id || `journey_legacy_${row.id}`,
        row.intake_channel === "isafe_direct" ? null : (row.stylematch_project_id || row.source_project_id || `stylematch_legacy_${row.id}`),
        row.project_id || `project_legacy_${row.id}`,
        row.intake_channel === "isafe_direct" ? null : (row.handover_id || `handover_legacy_${row.id}`),
        row.correlation_id || row.trace_id,
        row.schema_version || schemaVersion,
        row.version || 1,
        row.id,
      );
  }
  for (const row of db.prepare("SELECT id,evidence_id,created_by,permission_scope,retention_policy,step_key,rule_version,schema_version,object_ref,trace_id,sha256,metadata FROM evidence").all()) {
    db.prepare("UPDATE evidence SET evidence_id=?,created_by=?,permission_scope=?,retention_policy=?,step_key=?,rule_version=?,schema_version=?,object_ref=?,trace_id=?,sha256=? WHERE id=?")
      .run(
        row.evidence_id || `evidence_legacy_${row.id}`,
        row.created_by || "legacy-import",
        row.permission_scope || "case_participants",
        row.retention_policy || "project_lifecycle_plus_7_years",
        row.step_key || "D1_intake",
        row.rule_version || schemaVersion,
        row.schema_version || schemaVersion,
        row.object_ref || `legacy://evidence/${row.id}`,
        row.trace_id || `tr_legacy_${row.id}`,
        row.sha256 || createHash("sha256").update(row.metadata || String(row.id)).digest("hex"),
        row.id,
      );
  }

  const mapping = stateMachine.legacy_stage_mapping;
  for (const row of db.prepare("SELECT id,isafe_case_id,current_stage,intake_channel,migration_source_stage FROM cases").all()) {
    if (!mapping[row.current_stage]) continue;
    const nextStage = row.current_stage === "D1_intake" && row.intake_channel === "isafe_direct"
      ? "INTAKE_pending"
      : mapping[row.current_stage];
    const at = now();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE cases SET current_stage=?,gate_status='migration_review_required',migration_source_stage=COALESCE(migration_source_stage,?),state_contract_version=?,schema_version=?,version=COALESCE(version,1)+1,updated_at=? WHERE id=?")
        .run(nextStage, row.current_stage, schemaVersion, schemaVersion, at, row.id);
      db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)")
        .run(row.id, "state_machine.migrated", "system-migration", `${row.current_stage} -> ${nextStage}; human review required`, `migration_${schemaVersion}`, at);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  db.prepare("UPDATE payment_eligibilities SET status='revoked',reason=?,updated_at=?,schema_version=? WHERE status='eligible' AND (milestone_id IS NULL OR contract_baseline_ref IS NULL OR gate_decision_id IS NULL)")
    .run("Revoked by R5.2 migration: Gate completion alone is not a contractual payment milestone.", now(), schemaVersion);

  return db;
}
