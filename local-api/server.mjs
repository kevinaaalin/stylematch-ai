import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { connect as connectNet } from "node:net";
import { connect as connectTls } from "node:tls";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = dirname(fileURLToPath(import.meta.url));
import { DatabaseSync } from "node:sqlite";
import { createLegacyParity } from "./legacy-parity.mjs";
import { inspectGeneratedImage } from "./ai-quality.mjs";
import { normalizeVisualEditOperation } from "./visual-editing.mjs";
import { generateAutoLayoutCandidates } from "./auto-layout-candidates.mjs";
import { validateViewSet, VIEWSET_SCHEMA_VERSION } from "./viewset-consistency.mjs";
import { mapBudget, searchCatalog, MATERIAL_CATALOG_VERSION } from "./material-catalog.mjs";
import { createProductionAdapters } from "./production-adapters.mjs";
import { authenticateOidcRequest } from "./oidc-auth.mjs";
import { createFieldEvidenceService } from "./field-evidence.mjs";
import { generateGeminiImage, generateGeminiContentImage, geminiFloorplanConfig, isGeminiFloorplanConfigured, GEMINI_IMAGE_MODELS } from "./gemini-image-provider.mjs";
import { validateDirectionCompletion } from "./direction-completion.mjs";
import { photoDesignPolicy } from "../src/lib/photoDesignPolicy.js";
import { analyzeStyleMixImage } from "./stylemix-vision.mjs";
import {
  createVideoMcpAdapter,
  executeFloorplanComfyLockJob,
  SDXL_IMG2IMG_BACKEND,
  SDXL_INPAINT_BACKEND,
  SDXL_IPADAPTER_BACKEND,
  VIDEOMCP_BACKEND as VIDEOMCP_BACKEND_NAME,
} from "./videomcp-adapter.mjs";
import { runFloorplanObjectLockHarness } from "./floorplan-object-lock-harness.mjs";
import { createGoogleIdTokenVerifier, resolveGoogleSignIn, bindGoogleIdentity, GoogleIdTokenError } from "./google-id-token.mjs";
import { createRateLimiter, AUTH_LIMITS, MIN_PASSWORD_LENGTH, generateVerificationCode, clientIp } from "./auth-security.mjs";
import { scheduleRetentionPurge } from "./retention-purge.mjs";
import { createSupportService, supportConfigFromEnv } from "./support-chat.mjs";
import { mailConfigFromEnv, renderCodeEmail, renderStyleTestResultEmail, buildMimeMessage as buildTemplateMime } from "./email-templates.mjs";
import { createStyleTestDeliveryQueue, STYLE_TEST_IMAGE_TOTAL } from "./style-test-delivery-queue.mjs";
import { createVgpuTxt2ImgProvider, extractWarmReceiptFields, formatUserErrorMessage, VGPUMCP_TXT2IMG_BACKEND, FIXED_TXT2IMG_CANVAS } from "./vgpumcp-txt2img-provider.mjs";
import { createSiteTrafficTracker, createWarmManager, resolveWarmRenewConfig } from "./vgpu-warm-policy.mjs";
import { ensurePanorama2to1Png, compositeKnownPixelsOnEquirectangular, extractNodeImageTraits } from "./png-utils.mjs";
import { estimateRenovationBudget } from "./budget-estimator.mjs";
import { imageDimensions } from "./ai-quality.mjs";
import { createPointsLedger } from "./points-ledger.mjs";
import { createAdminOutputs, formatGpuHardware } from "./admin-outputs.mjs";
import { buildFloorplanVertexPrompt, DEFAULT_FLOORPLAN_OUTPUT_TYPE, generateVertexGeminiImage, isVertexGeminiConfigured, vertexGeminiConfig, VERTEX_FLOORPLAN_OUTPUT_TYPES } from "./vertex-gemini-image-provider.mjs";
import { interpretVideoJobStatus, pickRotationInfo } from "./vgpu-account-selection.mjs";
import {
  ORIG_COMFY_CHECKPOINT,
  ORIG_COMFY_PANORAMA_RENDER,
  ORIG_COMFY_SDXL_RENDER,
  buildOrigComfyPanoramaPrompts,
  buildOrigComfySdxlPrompts,
  isOrigComfyParityEnabled,
  resolveHostBinary,
  resolveSdxlCanvasDimensions,
  selectVgpuSourceRoute as selectVgpuSourceRouteHelper,
} from "./comfy-parity.mjs";

const HOST = process.env.ISAFE_API_HOST || "127.0.0.1";
// Experimental only: enable after the configured provider passes real ERP quality acceptance.
const CONCEPT_PANORAMA_VERIFIED = process.env.COMFYUI_CONCEPT_PANORAMA_VERIFIED === "true";
const RUNTIME_SOURCE_SHA256 = createHash("sha256").update(readFileSync(fileURLToPath(import.meta.url))).digest("hex");
const PORT = Number(process.env.ISAFE_API_PORT || 4180);
const SCHEMA_VERSION = "20260722_R5_2";
const GOVERNANCE_VERSION = "20260820_R9_2_Consolidated";
const IMPLEMENTATION_BASELINE = "20260820_R9_2_Candidate_Implementation";
const SPATIAL_SCHEMA_VERSION = "StyleMatch.StructuredSpace/1.0";
const LAYOUT_SCHEMA_VERSION = "StyleMatch.AutoLayout/1.0";
const LAYOUT_RULE_VERSION = "AL01-rules-1.1";
const PROPOSAL_SNAPSHOT_SCHEMA_VERSION = "StyleMatch.ProposalSnapshot/1.0";
const HANDOFF_V2_SCHEMA_VERSION = "StyleMatch.GovernanceHandoff/2.0";
const HANDOFF_RECEIPT_SCHEMA_VERSION = "iSAFE.HandoffIntakeReceipt/2.0";
const CASE_PROPOSAL_SCHEMA_VERSION = "iSAFE.CaseCreationProposal/1.0";
const CASE_EXECUTION_SCHEMA_VERSION = "iSAFE.CaseCreationExecution/1.0";
const APPROVED_ASSET_SCHEMA_VERSION = "StyleMatch.ApprovedAsset/1.0";
const EXTERNAL_TOOL_CONNECTOR_SCHEMA_VERSION = "StyleMatch.ExternalToolConnector/1.0";
const LOCAL_ARTIFACT_SCHEMA_VERSIONS = {
  viewset: "StyleMatch.ApprovedViewSet/1.0",
  material_selection: "StyleMatch.MaterialSelection/1.0",
  external_scene: "StyleMatch.ExternalSceneReference/1.0",
};
const LOCAL_TOKEN = process.env.ISAFE_LOCAL_TOKEN || randomBytes(32).toString("base64url");
if (!process.env.ISAFE_LOCAL_TOKEN) console.warn("[Auth] ISAFE_LOCAL_TOKEN is not set; using an ephemeral write token. Shared-token write calls are disabled until it is configured.");
const DEFAULT_TENANT = "tenant_local_tigi";
const DEFAULT_ORGANIZATION = "org_local_headquarter";
const ORIG_COMFY_PARITY = isOrigComfyParityEnabled(process.env);
const COMFYUI_URL = process.env.COMFYUI_URL || "http://127.0.0.1:8188";
const COMFYUI_CHECKPOINT = process.env.COMFYUI_CHECKPOINT || ORIG_COMFY_CHECKPOINT;
const COMFYUI_PYTHON = resolveHostBinary(process.env.COMFYUI_PYTHON, "python3", "C:\\Users\\Kevin\\Desktop\\ComfyUI_windows_portable\\python_embeded\\python.exe");
const GOOGLE_GENAI_API_KEY = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY || "";
const GOOGLE_IMAGE_DEFAULT_MODEL = process.env.GOOGLE_IMAGE_DEFAULT_MODEL || GEMINI_IMAGE_MODELS.standard;
const GOOGLE_IMAGE_HIGH_QUALITY_MODEL = process.env.GOOGLE_IMAGE_HIGH_QUALITY_MODEL || GEMINI_IMAGE_MODELS.high;
const AI_IMAGE_PROVIDER = process.env.AI_IMAGE_PROVIDER || (GOOGLE_GENAI_API_KEY ? "google_gemini" : "comfyui");
const FLOORPLAN_PDFTOPPM = resolveHostBinary(process.env.FLOORPLAN_PDFTOPPM, "pdftoppm", "C:\\Users\\Kevin\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\native\\poppler\\Library\\bin\\pdftoppm.exe");
const PANORAMA_WORKFLOW_VERSION = "stylematch-panorama-4dir-v1";
const PANO360_CUBEMAP_POLES = !["0", "false", "off", "no"].includes(String(process.env.PANO360_CUBEMAP_POLES ?? "true").trim().toLowerCase());
const PANO360_POLE_STAGGER_MS = (() => {
  const parsed = Number(process.env.PANO360_POLE_STAGGER_MS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 6000;
})();
const PANO360_CUBEMAP_PYTHON_SCRIPT = join(__dirname, "scripts", "pano360_polar_cubemap.py");
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "";
// Single complete design proposal price (TWD). Admin ruling 2026-11-24: promo NT$999, list NT$1,999.
// Restore the list price by setting STYLEMATCH_SINGLE_PROPOSAL_PRICE_TWD=1999 (no code change).
function parsePositiveTwd(raw, fallback) {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
const SINGLE_PROPOSAL_LIST_PRICE_TWD = parsePositiveTwd(process.env.STYLEMATCH_SINGLE_PROPOSAL_LIST_PRICE_TWD, 1999);
const SINGLE_PROPOSAL_PRICE_TWD = parsePositiveTwd(process.env.STYLEMATCH_SINGLE_PROPOSAL_PRICE_TWD, 999);
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || "";
const STRIPE_PANORAMA_PRICE_ID = process.env.STRIPE_PANORAMA_PRICE_ID || "";
const OIDC_ISSUER = process.env.OIDC_ISSUER || "";
const OIDC_AUDIENCE = process.env.OIDC_AUDIENCE || "";
const TWCID_API_URL = process.env.TWCID_API_URL || "";
const DATABASE_TYPE = process.env.DATABASE_URL?.startsWith("postgres") ? "postgresql" : "sqlite";
const STYLEMATCH_APP_URL = process.env.STYLEMATCH_APP_URL || "http://127.0.0.1:4175";
const ALLOW_TEST_AUTH = process.env.STYLEMATCH_ALLOW_TEST_GOOGLE === "true";
const ALLOW_ANON_STYLETEST_AI = process.env.STYLEMATCH_ALLOW_ANON_STYLETEST_AI === "true";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const TEST_GOOGLE_CERTS = (ALLOW_TEST_AUTH && process.env.STYLEMATCH_TEST_GOOGLE_CERTS_FILE && existsSync(process.env.STYLEMATCH_TEST_GOOGLE_CERTS_FILE))
  ? JSON.parse(readFileSync(process.env.STYLEMATCH_TEST_GOOGLE_CERTS_FILE, "utf8"))
  : null;
const verifyGoogleIdToken = createGoogleIdTokenVerifier({
  clientId: GOOGLE_CLIENT_ID,
  ...(TEST_GOOGLE_CERTS ? { testCerts: TEST_GOOGLE_CERTS } : {}),
});
const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = process.env.SMTP_SECURE === "true";
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASS = process.env.SMTP_PASS || "";
const SMTP_FROM = process.env.SMTP_FROM || "";
const SMTP_ALLOW_INSECURE = process.env.SMTP_ALLOW_INSECURE === "true";
const SMTP_SERVERNAME = process.env.SMTP_SERVERNAME || (SMTP_HOST === "192.168.100.40" ? "mail.sob.com.tw" : SMTP_HOST);
const envOrigins = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const ALLOWED_ORIGINS = new Set([
  "http://127.0.0.1:3504",
  "http://localhost:3504",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
  "http://127.0.0.1:4174",
  "http://localhost:4174",
  "http://127.0.0.1:4175",
  "http://localhost:4175",
  "http://127.0.0.1:4191",
  "http://localhost:4191",
  "https://www.stylematchai.com",
  "https://stylematchai.com",
  "https://beta.stylematchai.com",
  "http://stylematch.local",
  ...envOrigins,
]);
const root = dirname(fileURLToPath(import.meta.url));
const panoramaWorkflowTemplate = JSON.parse(readFileSync(join(root, "workflows", `${PANORAMA_WORKFLOW_VERSION}.api.json`), "utf8"));
const stateMachine = JSON.parse(readFileSync(join(root, "..", "contracts", "isafe-state-machine-r5.2.json"), "utf8"));
const governanceRelease = JSON.parse(readFileSync(join(root, "..", "contracts", "tigi-r9.2-consolidated.json"), "utf8"));
const STEPS = stateMachine.stages.map((stage) => stage.key);
const STAGE_BY_KEY = new Map(stateMachine.stages.map((stage) => [stage.key, stage]));
const OUTCOMES = new Set(stateMachine.gate_outcomes);
const defaultDataDir = join(root, "data");
const dbPath = process.env.ISAFE_DB_PATH || join(defaultDataDir, "isafe.db");
const dataDir = process.env.ISAFE_DATA_DIR || (process.env.ISAFE_DB_PATH ? dirname(dbPath) : defaultDataDir);
mkdirSync(dataDir, { recursive: true });
const vgpuTxt2ImgProvider = createVgpuTxt2ImgProvider({ dataDir });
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

const productionAdapters = createProductionAdapters(db, {
  stripeSecretKey: STRIPE_SECRET_KEY,
  singleProposalPriceTwd: SINGLE_PROPOSAL_PRICE_TWD,
  appUrl: STYLEMATCH_APP_URL,
  smtpConfigured: Boolean(SMTP_HOST && SMTP_FROM),
  oidcIssuer: OIDC_ISSUER,
  twcidApiUrl: TWCID_API_URL,
  databaseType: DATABASE_TYPE,
});

function ensureColumn(table, name, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((column) => column.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
}

[
  ["tenant_id", "TEXT"], ["organization_id", "TEXT"], ["journey_id", "TEXT"],
  ["stylematch_project_id", "TEXT"], ["project_id", "TEXT"], ["handover_id", "TEXT"],
  ["correlation_id", "TEXT"], ["schema_version", `TEXT DEFAULT '${SCHEMA_VERSION}'`], ["version", "INTEGER DEFAULT 1"],
  ["intake_channel", "TEXT DEFAULT 'stylematch_handover'"], ["direct_intake_id", "TEXT"],
  ["migration_source_stage", "TEXT"], ["state_contract_version", `TEXT DEFAULT '${SCHEMA_VERSION}'`],
].forEach(([name, definition]) => ensureColumn("cases", name, definition));
[
  ["gate_decision_id", "TEXT"], ["outcome", "TEXT"], ["reason", "TEXT"], ["rule_version", "TEXT"],
  ["before_version", "INTEGER"], ["after_version", "INTEGER"], ["idempotency_key", "TEXT"],
].forEach(([name, definition]) => ensureColumn("gate_states", name, definition));
[
  ["evidence_id", "TEXT"], ["created_by", "TEXT"], ["version", "INTEGER DEFAULT 1"],
  ["permission_scope", "TEXT"], ["retention_policy", "TEXT"], ["legal_hold", "INTEGER DEFAULT 0"],
  ["step_key", "TEXT"], ["rule_version", "TEXT"], ["schema_version", `TEXT DEFAULT '${SCHEMA_VERSION}'`],
  ["object_ref", "TEXT"], ["trace_id", "TEXT"],
].forEach(([name, definition]) => ensureColumn("evidence", name, definition));
[
  ["eligibility_id", "TEXT"], ["milestone_id", "TEXT"], ["contract_baseline_ref", "TEXT"],
  ["gate_decision_id", "TEXT"], ["evidence_refs", "TEXT"], ["confirmed_by", "TEXT"],
  ["effective_at", "TEXT"], ["expires_at", "TEXT"], ["schema_version", `TEXT DEFAULT '${SCHEMA_VERSION}'`],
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
      row.tenant_id || DEFAULT_TENANT,
      row.organization_id || DEFAULT_ORGANIZATION,
      row.journey_id || `journey_legacy_${row.id}`,
      row.intake_channel === "isafe_direct" ? null : (row.stylematch_project_id || row.source_project_id || `stylematch_legacy_${row.id}`),
      row.project_id || `project_legacy_${row.id}`,
      row.intake_channel === "isafe_direct" ? null : (row.handover_id || `handover_legacy_${row.id}`),
      row.correlation_id || row.trace_id,
      row.schema_version || SCHEMA_VERSION,
      row.version || 1,
      row.id,
    );
}
for (const row of db.prepare("SELECT id,evidence_id,created_by,permission_scope,retention_policy,step_key,rule_version,schema_version,object_ref,trace_id,sha256,metadata FROM evidence").all()) {
  db.prepare("UPDATE evidence SET evidence_id=?,created_by=?,permission_scope=?,retention_policy=?,step_key=?,rule_version=?,schema_version=?,object_ref=?,trace_id=?,sha256=? WHERE id=?")
    .run(row.evidence_id || `evidence_legacy_${row.id}`, row.created_by || "legacy-import", row.permission_scope || "case_participants", row.retention_policy || "project_lifecycle_plus_7_years", row.step_key || "D1_intake", row.rule_version || SCHEMA_VERSION, row.schema_version || SCHEMA_VERSION, row.object_ref || `legacy://evidence/${row.id}`, row.trace_id || `tr_legacy_${row.id}`, row.sha256 || createHash("sha256").update(row.metadata || String(row.id)).digest("hex"), row.id);
}

const now = () => new Date().toISOString();
const uid = (prefix) => `${prefix}_${randomUUID()}`;
const parseJson = (value, fallback = {}) => { try { return JSON.parse(value); } catch { return fallback; } };
const sha256 = (value) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");
function persistFieldMedia(mediaId, dataUrl, filename, declaredMimeType) {
  const match = String(dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp)|video\/mp4);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) fail("Field media must be JPEG, PNG, WebP or MP4 data URL.", "FIELD_MEDIA_TYPE_INVALID");
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 12 * 1024 * 1024) fail("Field media must be between 1 byte and 12 MB.", "FIELD_MEDIA_SIZE_INVALID", 413);
  const mimeType = declaredMimeType || match[1];
  const extension = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "video/mp4": ".mp4" }[mimeType] || ".bin";
  const directory = join(dataDir, "field-media"); mkdirSync(directory, { recursive: true });
  const safeName = `${String(mediaId).replace(/[^a-zA-Z0-9_-]/g, "_")}${extension}`;
  writeFileSync(join(directory, safeName), buffer);
  return { object_ref: `local://field-media/${safeName}`, content_sha256: createHash("sha256").update(buffer).digest("hex"), bytes: buffer.length, mime_type: mimeType, original_filename: filename };
}
const fieldEvidence = createFieldEvidenceService({ db, now, uid, sha256, fail, persistMedia: persistFieldMedia });
const videoMcp = createVideoMcpAdapter(db, { dataDir });
const pointsLedger = createPointsLedger(db, { now, uid });
const siteTrafficTracker = createSiteTrafficTracker({ db });
const warmRenewConfig = resolveWarmRenewConfig(process.env, { isVgpuConfigured: vgpuTxt2ImgProvider.isConfigured() });
const warmManager = createWarmManager({
  provider: vgpuTxt2ImgProvider,
  trafficTracker: siteTrafficTracker,
  enabled: warmRenewConfig.enabled,
  intervalMs: warmRenewConfig.intervalMs,
  policyCheckIntervalMs: warmRenewConfig.policyCheckIntervalMs,
});
function recordWarmSettlement(warmFields) {
  if (warmFields && Object.keys(warmFields).length) {
    warmManager.recordJobWarmReceipt(warmFields);
  } else {
    warmManager.recordJobSettled();
  }
}
// Admin-only preview of every persisted customer output (ai_image_tasks + videomcp renders); read-only.
const adminOutputs = createAdminOutputs(db, {
  readImageTaskOutput: (task) => readImageTaskOutput(task),
  cloudImageDir: join(dataDir, "cloud-image-tasks"),
  dataDir,
});
// Background StyleTest deliveries: one serial in-process worker; started after boot (see bottom of file).
const styleTestQueue = createStyleTestDeliveryQueue(db, {
  now,
  uid,
  runImage: (job) => runStyleTestBackgroundImage(job),
  sendResult: (job) => sendStyleTestBackgroundResult(job),
  recoverInFlightTask: (aiTaskId) => db.prepare("SELECT status FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)?.status || null,
});

// Online rendering spends compute units: only an OIDC-verified user, logged-in member, or a local-token caller naming a real user qualifies.
function isAuthenticatedRenderUser(req) {
  if (req.oidcClaims || req.authUser) return true;
  return !OIDC_ISSUER && req.headers.authorization === `Bearer ${LOCAL_TOKEN}` && Boolean(String(req.headers["x-user-id"] || "").trim());
}

function assertAdminUser(req) {
  const user = req.authUser || getAuthUser(req, false);
  if (!user) fail("請先登入管理員帳號。", "UNAUTHORIZED", 401);
  if (!pointsLedger.isAdminUser(user)) fail("此功能僅限系統管理員操作。", "ADMIN_REQUIRED", 403);
  return user;
}

function migrateLegacyStateMachine() {
  const mapping = stateMachine.legacy_stage_mapping;
  const rows = db.prepare("SELECT id,isafe_case_id,current_stage,intake_channel,migration_source_stage FROM cases").all();
  for (const row of rows) {
    if (!mapping[row.current_stage]) continue;
    const nextStage = row.current_stage === "D1_intake" && row.intake_channel === "isafe_direct"
      ? "INTAKE_pending"
      : mapping[row.current_stage];
    const at = now();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE cases SET current_stage=?,gate_status='migration_review_required',migration_source_stage=COALESCE(migration_source_stage,?),state_contract_version=?,schema_version=?,version=COALESCE(version,1)+1,updated_at=? WHERE id=?")
        .run(nextStage, row.current_stage, SCHEMA_VERSION, SCHEMA_VERSION, at, row.id);
      db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)")
        .run(row.id, "state_machine.migrated", "system-migration", `${row.current_stage} -> ${nextStage}; human review required`, `migration_${SCHEMA_VERSION}`, at);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  db.prepare("UPDATE payment_eligibilities SET status='revoked',reason=?,updated_at=?,schema_version=? WHERE status='eligible' AND (milestone_id IS NULL OR contract_baseline_ref IS NULL OR gate_decision_id IS NULL)")
    .run("Revoked by R5.2 migration: Gate completion alone is not a contractual payment milestone.", now(), SCHEMA_VERSION);
}

migrateLegacyStateMachine();

function requestContext(req) {
  const claims = req.oidcClaims || {};
  return {
    tenant_id: claims.tenant_id || req.headers["x-tenant-id"] || DEFAULT_TENANT,
    organization_id: claims.organization_id || req.headers["x-organization-id"] || DEFAULT_ORGANIZATION,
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

function assertRequestContext(req, requireIdempotency = false) {
  if (req.oidcClaims) {
    if (requireIdempotency && !String(req.headers["idempotency-key"] || "").trim()) fail("Idempotency-Key is required for writes.", "REQUEST_CONTEXT_REQUIRED", 400, { missing_headers: ["idempotency-key"] });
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

function assertWriteOrVerifiedMember(req) {
  if (req.authUser && Number(req.authUser.email_verified)) return true;
  assertWriteAccess(req);
  return false;
}

function assertWriteAccess(req) {
  if (req.oidcClaims) return;
  if (req.headers.authorization !== `Bearer ${LOCAL_TOKEN}`) {
    const error = new Error("Local write authorization failed.");
    error.status = 401;
    error.code = "AUTHORIZATION_REQUIRED";
    throw error;
  }
}

// Member-session gate for paid and formal-project routes. Identity, tier and
// ownership come only from the signed member token and server-side rows;
// x-user-id / x-member-tier / x-case-authorization headers are ignored here.
function requireVerifiedMember(req) {
  const user = req.authUser || getAuthUser(req, false);
  if (!user) fail("請先登入會員帳號後再執行此操作。", "UNAUTHORIZED", 401);
  if (!Number(user.email_verified)) fail("請先完成 Email 驗證後再使用此功能。", "EMAIL_NOT_VERIFIED", 403);
  return user;
}

function memberContext(baseCtx, user, ownedRefs = []) {
  return {
    ...baseCtx,
    tenant_id: DEFAULT_TENANT,
    organization_id: DEFAULT_ORGANIZATION,
    user_id: user.user_id,
    user_email: user.email,
    member_tier: user.tier || "free",
    certified_member_type: null,
    case_role: "owner",
    server_role: null,
    case_authorization: ownedRefs.filter(Boolean).join(",") || null,
  };
}

const PROJECT_NOT_FOUND_MESSAGE = "找不到此專案的雲端紀錄，請到『我的專案』按『同步至雲端』後再試。";
const MEMBER_PROJECT_SNAPSHOT_MAX_BYTES = 64 * 1024;
const MEMBER_PROJECT_SNAPSHOT_FIELDS = [
  "id", "project_id", "stylematch_project_id", "case_code", "status", "match_status", "stage_status", "current_stage",
  "service_option", "house_type", "room_layout", "square_footage", "budget_range", "trace_id", "correlation_id",
  "created_at", "updated_at",
];

// Member-owned rows win over same-case_code rows of other members (case_code is a per-browser sequence and collides).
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

// Whitelisted scalar fields only: no media, data URLs, nested objects or client-supplied ownership.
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

// Owned -> row. Owned by someone else -> 403. Missing (or unowned) + snapshot whose id equals ref -> claimed for this member.
// Missing without snapshot -> 404 PROJECT_NOT_FOUND.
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
  const claimed = upsertStyleMatchProject(
    { ...clean, stylematch_project_id: projectRef, project_id: projectRef, user_email: member.email, user_id: member.user_id },
    now(),
    member.user_id,
  );
  const row = claimed ? db.prepare("SELECT stylematch_project_id, case_code, user_id FROM stylematch_projects WHERE stylematch_project_id=? AND user_id=?").get(projectRef, member.user_id) : null;
  if (!row) fail("此專案不屬於目前登入的會員。", "PROJECT_NOT_OWNED", 403);
  const claimTrace = clean.trace_id || uid("tr");
  emitEvent("stylematch.member_project_claimed", {
    tenant_id: DEFAULT_TENANT, organization_id: DEFAULT_ORGANIZATION, trace_id: claimTrace,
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

const STRUCTURED_SPACE_COLLECTIONS = ["rooms", "walls", "openings", "dimensions", "fixtures", "furniture", "zones"];

function normalizeStructuredSpace(payload) {
  const space = payload.structured_space || payload;
  const normalized = {
    units: space.units || "mm",
    coordinate_system: space.coordinate_system || "floorplan_2d",
    source_assets: Array.isArray(space.source_assets) ? space.source_assets : [],
    circulation_graph: space.circulation_graph || { nodes: [], edges: [] },
    clearance_profiles: space.clearance_profiles || {},
  };
  for (const key of STRUCTURED_SPACE_COLLECTIONS) normalized[key] = Array.isArray(space[key]) ? space[key] : [];
  return normalized;
}

function serializeStructuredSpace(row) {
  return row ? {
    snapshot_id: row.snapshot_id,
    stylematch_project_id: row.stylematch_project_id,
    revision: row.revision,
    status: row.status,
    schema_version: row.schema_version,
    floorplan_version: row.floorplan_version,
    confidence: row.confidence,
    structured_space: parseJson(row.payload),
    correction_refs: parseJson(row.correction_refs, []),
    checksum: row.checksum,
    parent_snapshot_id: row.parent_snapshot_id,
    approved_by: row.approved_by,
    approved_at: row.approved_at,
    requires_confirmation: Boolean(row.requires_confirmation),
    parser: parseJson(row.parser_metadata),
    trace_id: row.trace_id,
    created_by: row.created_by,
    created_at: row.created_at,
    state_transition_applied: false,
  } : null;
}

function listStructuredSpaces(projectId, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  return db.prepare("SELECT * FROM structured_space_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC")
    .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeStructuredSpace);
}

function createStructuredSpace(projectId, payload, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  const floorplanVersion = String(payload.floorplan_version || "").trim();
  if (!floorplanVersion) fail("floorplan_version is required.", "STRUCTURED_SPACE_FLOORPLAN_REQUIRED");
  const structuredSpace = normalizeStructuredSpace(payload);
  const previous = db.prepare("SELECT * FROM structured_space_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, projectId);
  const revision = Number(previous?.revision || 0) + 1;
  const snapshotId = uid("space");
  const at = now();
  const canonicalPayload = { schema_version: SPATIAL_SCHEMA_VERSION, floorplan_version: floorplanVersion, structured_space: structuredSpace };
  const checksum = sha256(canonicalPayload);
  db.prepare(`INSERT INTO structured_space_snapshots
    (snapshot_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,floorplan_version,confidence,payload,correction_refs,checksum,parent_snapshot_id,trace_id,created_by,created_at)
    VALUES (?,?,?,?,?,'candidate',?,?,?,?,'[]',?,?,?,?,?)`)
    .run(snapshotId, ctx.tenant_id, ctx.organization_id, projectId, revision, SPATIAL_SCHEMA_VERSION, floorplanVersion,
      payload.confidence == null ? null : Number(payload.confidence), JSON.stringify(structuredSpace), checksum,
      previous?.snapshot_id || null, ctx.trace_id, ctx.user_id, at);
  db.prepare("UPDATE structured_space_snapshots SET parser_metadata=?,requires_confirmation=1 WHERE snapshot_id=?")
    .run(JSON.stringify(payload.parser || { adapter: "human_seed", adapter_version: "SS01-manual-1.0", mode: "human_seed" }), snapshotId);
  return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshotId));
}

const PDF_SOURCE_MAX_BYTES = 30 * 1024 * 1024;
// pdftoppm page 1 -> PNG. Shared by parseFloorplan (150 dpi) and the floor-plan Vertex image path (200 dpi).
function renderPdfFirstPageToPng(bytes, { dpi = 200, workDir = null } = {}) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw Object.assign(new Error("PDF floor plan is empty."), { code: "PDF_SOURCE_EMPTY" });
  if (bytes.length > PDF_SOURCE_MAX_BYTES) throw Object.assign(new Error("PDF floor plan exceeds 30 MB."), { code: "PDF_SOURCE_TOO_LARGE" });
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw Object.assign(new Error("Uploaded file is not a valid PDF."), { code: "PDF_SOURCE_INVALID" });
  const dir = workDir || join(dataDir, "pdf-renders", uid("pdfrender"));
  mkdirSync(dir, { recursive: true });
  const sourcePath = join(dir, "source.pdf");
  writeFileSync(sourcePath, bytes);
  const renderPrefix = join(dir, "page");
  const safeDpi = Math.min(300, Math.max(72, Number(dpi) || 200));
  const rendered = spawnSync(FLOORPLAN_PDFTOPPM, ["-f", "1", "-l", "1", "-singlefile", "-png", "-r", String(safeDpi), "-scale-to", "4096", sourcePath, renderPrefix], { encoding: "utf8", timeout: 120000, windowsHide: true });
  if (rendered.error || rendered.status !== 0 || !existsSync(`${renderPrefix}.png`)) {
    throw Object.assign(new Error(rendered.error?.message || String(rendered.stderr || "").slice(0, 300) || "PDF floorplan rendering failed."), { code: "PDF_RENDER_FAILED" });
  }
  return { pngPath: `${renderPrefix}.png`, sourcePath, bytes: readFileSync(`${renderPrefix}.png`), dir };
}

async function parseFloorplan(projectId, payload, ctx) {
  const floorplanRef = String(payload.floorplan_ref || "").trim();
  if (!floorplanRef) fail("floorplan_ref is required.", "FLOORPLAN_REF_REQUIRED");
  const hints = payload.hints || {};
  let localVisionError = null;
  if (floorplanRef.startsWith("data:") || /^https?:\/\//.test(floorplanRef)) {
    try {
      const response = await fetch(floorplanRef);
      if (!response.ok) throw new Error(`Floorplan source could not be read (${response.status}).`);
      const contentType = response.headers.get("content-type") || "";
      const supported = contentType.startsWith("image/") || contentType.includes("pdf");
      if (!supported) throw new Error(`Unsupported floorplan content type: ${contentType || "unknown"}.`);
      const parseId = uid("floorparse");
      const parseDir = join(dataDir, "floorplan-parses", parseId);
      mkdirSync(parseDir, { recursive: true });
      const extension = contentType.includes("pdf") ? "pdf" : contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
      const sourcePath = join(parseDir, `source.${extension}`);
      writeFileSync(sourcePath, Buffer.from(await response.arrayBuffer()));
      let imagePath = sourcePath;
      if (extension === "pdf") {
        imagePath = renderPdfFirstPageToPng(readFileSync(sourcePath), { dpi: 150, workDir: parseDir }).pngPath;
      }
      const outputPath = join(parseDir, "geometry.json");
      const parserScript = join(root, "scripts", "parse_floorplan_geometry.py");
      const mmPerPixel = Number(hints.mm_per_pixel) > 0 ? Number(hints.mm_per_pixel) : 10;
      const parsed = spawnSync(COMFYUI_PYTHON, [parserScript, "--input", imagePath, "--output", outputPath, "--mm-per-pixel", String(mmPerPixel), "--primary-room-name", String(hints.primary_room_name || "待確認空間")], { cwd: root, encoding: "utf8", timeout: 120000, windowsHide: true });
      if (parsed.error || parsed.status !== 0) throw new Error(parsed.error?.message || parsed.stderr || "Local floorplan geometry parsing failed.");
      const geometry = JSON.parse(readFileSync(outputPath, "utf8"));
      geometry.source_assets[0].original_media_type = contentType;
      geometry.source_assets[0].local_evidence_ref = `local://floorplan-parses/${parseId}/${extension === "pdf" ? "page.png" : `source.${extension}`}`;
      const snapshot = createStructuredSpace(projectId, {
        floorplan_version: payload.floorplan_version || `sha256:${geometry.parser.source_ref_sha256}`,
        confidence: geometry.confidence,
        units: "mm",
        coordinate_system: hints.mm_per_pixel ? "floorplan_2d_scaled" : "floorplan_2d_estimated_scale",
        source_assets: geometry.source_assets,
        rooms: geometry.rooms, walls: geometry.walls, openings: geometry.openings, dimensions: geometry.dimensions,
        fixtures: geometry.fixtures, furniture: geometry.furniture, zones: geometry.zones,
        circulation_graph: geometry.circulation_graph, parser: geometry.parser,
      }, ctx);
      db.prepare("UPDATE structured_space_snapshots SET requires_confirmation=1,parser_metadata=? WHERE snapshot_id=?")
        .run(JSON.stringify(geometry.parser), snapshot.snapshot_id);
      return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshot.snapshot_id));
    } catch (error) {
      localVisionError = error.message;
    }
  }
  const roomNames = Array.isArray(hints.room_names) && hints.room_names.length ? hints.room_names : [hints.primary_room_name || "待確認空間"];
  const confidence = Math.min(0.35, Math.max(0, Number(payload.confidence_hint || 0.28)));
  const rooms = roomNames.map((name, index) => ({
    id: `room-${index + 1}`,
    name: String(name),
    area_sqm: index === 0 && Number.isFinite(Number(hints.area_sqm)) ? Number(hints.area_sqm) : null,
    confidence,
    source: "offline_fallback",
  }));
  const snapshot = createStructuredSpace(projectId, {
    floorplan_version: payload.floorplan_version || `sha256:${sha256(floorplanRef)}`,
    confidence,
    units: hints.units || "mm",
    coordinate_system: "floorplan_2d",
    source_assets: [{ asset_id: "floorplan-source-1", media_type: "reference", sha256: sha256(floorplanRef), source_ref: floorplanRef.startsWith("data:") ? "inline_data_url" : floorplanRef }], rooms,
    walls: [], openings: [], dimensions: [], fixtures: [], furniture: [], zones: [],
    circulation_graph: { nodes: rooms.map((room) => room.id), edges: [] },
  }, ctx);
  const parser = {
    adapter: "offline_floorplan_metadata_heuristic",
    adapter_version: "SS01-parser-0.1",
    mode: "offline_fallback",
    confidence_cap: 0.35,
    source_ref_sha256: sha256(floorplanRef),
    warnings: [localVisionError ? `Local vision parser fallback: ${localVisionError}` : "The source was not an image/PDF readable by the local parser.", "Geometry, dimensions, walls and openings require human confirmation."],
  };
  db.prepare("UPDATE structured_space_snapshots SET requires_confirmation=1,parser_metadata=? WHERE snapshot_id=?")
    .run(JSON.stringify(parser), snapshot.snapshot_id);
  return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshot.snapshot_id));
}

function approveStructuredSpace(snapshotId, payload, ctx) {
  const row = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=?")
    .get(snapshotId, ctx.tenant_id, ctx.organization_id);
  if (!row) fail("StructuredSpace snapshot not found.", "STRUCTURED_SPACE_NOT_FOUND", 404);
  assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
  if (payload.expected_revision !== row.revision) fail("StructuredSpace revision conflict.", "VERSION_CONFLICT", 409, { expected_revision: payload.expected_revision, actual_revision: row.revision });
  db.prepare("UPDATE structured_space_snapshots SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved'")
    .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
  db.prepare("UPDATE structured_space_snapshots SET status='approved',approved_by=?,approved_at=?,requires_confirmation=0 WHERE snapshot_id=?")
    .run(ctx.user_id, now(), snapshotId);
  return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshotId));
}

function correctStructuredSpace(snapshotId, payload, ctx) {
  const source = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=?")
    .get(snapshotId, ctx.tenant_id, ctx.organization_id);
  if (!source) fail("StructuredSpace snapshot not found.", "STRUCTURED_SPACE_NOT_FOUND", 404);
  assertStyleMatchCaseAuthorization(source.stylematch_project_id, ctx);
  const latest = db.prepare("SELECT * FROM structured_space_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, source.stylematch_project_id);
  if (source.snapshot_id !== latest.snapshot_id || Number(payload.expected_revision) !== source.revision) {
    fail("Corrections must target the latest StructuredSpace revision.", "VERSION_CONFLICT", 409, { expected_revision: payload.expected_revision, actual_revision: latest.revision, latest_snapshot_id: latest.snapshot_id });
  }
  const entityType = String(payload.entity_type || "").trim();
  const entityId = String(payload.entity_id || "").trim();
  const operation = String(payload.operation || "upsert").trim();
  if (!STRUCTURED_SPACE_COLLECTIONS.includes(entityType)) fail("Unsupported StructuredSpace entity type.", "STRUCTURED_SPACE_ENTITY_TYPE_INVALID");
  if (!entityId) fail("entity_id is required.", "STRUCTURED_SPACE_ENTITY_ID_REQUIRED");
  if (!["upsert", "delete"].includes(operation)) fail("operation must be upsert or delete.", "STRUCTURED_SPACE_OPERATION_INVALID");
  const structuredSpace = normalizeStructuredSpace(parseJson(source.payload));
  const collection = structuredSpace[entityType];
  const index = collection.findIndex((entity) => entity?.id === entityId);
  const beforeValue = index >= 0 ? collection[index] : null;
  if (operation === "delete") {
    if (index < 0) fail("StructuredSpace entity not found.", "STRUCTURED_SPACE_ENTITY_NOT_FOUND", 404);
    collection.splice(index, 1);
  } else {
    const afterValue = { ...(beforeValue || {}), ...(payload.value || {}), id: entityId };
    if (index >= 0) collection[index] = afterValue; else collection.push(afterValue);
  }
  const correctionId = uid("correction");
  const nextSnapshotId = uid("space");
  const revision = source.revision + 1;
  const at = now();
  const afterValue = operation === "delete" ? null : collection.find((entity) => entity?.id === entityId);
  const correctionRefs = [...parseJson(source.correction_refs, []), correctionId];
  const canonicalPayload = { schema_version: SPATIAL_SCHEMA_VERSION, floorplan_version: source.floorplan_version, structured_space: structuredSpace };
  const checksum = sha256(canonicalPayload);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`INSERT INTO structured_space_snapshots
      (snapshot_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,floorplan_version,confidence,payload,correction_refs,checksum,parent_snapshot_id,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?,?)`)
      .run(nextSnapshotId, ctx.tenant_id, ctx.organization_id, source.stylematch_project_id, revision, SPATIAL_SCHEMA_VERSION,
        source.floorplan_version, payload.confidence == null ? source.confidence : Number(payload.confidence), JSON.stringify(structuredSpace),
        JSON.stringify(correctionRefs), checksum, source.snapshot_id, ctx.trace_id, ctx.user_id, at);
    db.prepare("UPDATE structured_space_snapshots SET parser_metadata=?,requires_confirmation=1 WHERE snapshot_id=?")
      .run(JSON.stringify({ adapter: "human_correction", adapter_version: "SS01-correction-1.0", mode: "human_seed", source_parser: parseJson(source.parser_metadata) }), nextSnapshotId);
    db.prepare(`INSERT INTO structured_space_corrections
      (correction_id,snapshot_id,entity_type,entity_id,operation,before_value,after_value,reason,actor,trace_id,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(correctionId, nextSnapshotId, entityType, entityId, operation, beforeValue == null ? null : JSON.stringify(beforeValue),
        afterValue == null ? null : JSON.stringify(afterValue), payload.reason || null, ctx.user_id, ctx.trace_id, at);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  return {
    snapshot: serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(nextSnapshotId)),
    correction: { correction_id: correctionId, entity_type: entityType, entity_id: entityId, operation, before_value: beforeValue, after_value: afterValue, reason: payload.reason || null, actor: ctx.user_id, created_at: at },
  };
}

function validRect(rect) {
  return rect && ["x", "y", "width", "depth"].every((key) => Number.isFinite(Number(rect[key]))) && Number(rect.width) > 0 && Number(rect.depth) > 0;
}

function overlaps(a, b) {
  return Number(a.x) < Number(b.x) + Number(b.width)
    && Number(a.x) + Number(a.width) > Number(b.x)
    && Number(a.y) < Number(b.y) + Number(b.depth)
    && Number(a.y) + Number(a.depth) > Number(b.y);
}

function containedBy(inner, outer) {
  return Number(inner.x) >= Number(outer.x) && Number(inner.y) >= Number(outer.y)
    && Number(inner.x) + Number(inner.width) <= Number(outer.x) + Number(outer.width)
    && Number(inner.y) + Number(inner.depth) <= Number(outer.y) + Number(outer.depth);
}

function rotatedBounds(rect) {
  const rotation = Number(rect.rotation || 0);
  const radians = (rotation * Math.PI) / 180;
  const width = Number(rect.width);
  const depth = Number(rect.depth);
  const rotatedWidth = Math.abs(width * Math.cos(radians)) + Math.abs(depth * Math.sin(radians));
  const rotatedDepth = Math.abs(width * Math.sin(radians)) + Math.abs(depth * Math.cos(radians));
  return { ...rect, x: Number(rect.x) + width / 2 - rotatedWidth / 2, y: Number(rect.y) + depth / 2 - rotatedDepth / 2, width: rotatedWidth, depth: rotatedDepth, rotation };
}

function placementPolygon(rect) {
  const x = Number(rect.x); const y = Number(rect.y); const width = Number(rect.width); const depth = Number(rect.depth);
  const centerX = x + width / 2; const centerY = y + depth / 2; const radians = (Number(rect.rotation || 0) * Math.PI) / 180;
  return [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]].map(([dx, dy]) => [
    centerX + dx * Math.cos(radians) - dy * Math.sin(radians),
    centerY + dx * Math.sin(radians) + dy * Math.cos(radians),
  ]);
}

function validPolygon(polygon) {
  return Array.isArray(polygon) && polygon.length >= 3 && polygon.every((point) => Array.isArray(point) && point.length >= 2 && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])));
}

function pointOnSegment(point, left, right) {
  const cross = (Number(point[1]) - Number(left[1])) * (Number(right[0]) - Number(left[0])) - (Number(point[0]) - Number(left[0])) * (Number(right[1]) - Number(left[1]));
  if (Math.abs(cross) > 0.001) return false;
  return Number(point[0]) >= Math.min(Number(left[0]), Number(right[0])) - 0.001 && Number(point[0]) <= Math.max(Number(left[0]), Number(right[0])) + 0.001
    && Number(point[1]) >= Math.min(Number(left[1]), Number(right[1])) - 0.001 && Number(point[1]) <= Math.max(Number(left[1]), Number(right[1])) + 0.001;
}

function pointInPolygon(point, polygon) {
  let inside = false;
  for (let current = 0, previous = polygon.length - 1; current < polygon.length; previous = current++) {
    if (pointOnSegment(point, polygon[previous], polygon[current])) return true;
    const xi = Number(polygon[current][0]); const yi = Number(polygon[current][1]);
    const xj = Number(polygon[previous][0]); const yj = Number(polygon[previous][1]);
    if ((yi > point[1]) !== (yj > point[1]) && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function containedByPolygon(rect, polygon) {
  const corners = placementPolygon(rect);
  const samples = [...corners, ...corners.map((point, index) => [(point[0] + corners[(index + 1) % corners.length][0]) / 2, (point[1] + corners[(index + 1) % corners.length][1]) / 2])];
  return samples.every((point) => pointInPolygon(point, polygon));
}

function expandedRect(rect, amount) {
  return { x: Number(rect.x) - amount, y: Number(rect.y) - amount, width: Number(rect.width) + amount * 2, depth: Number(rect.depth) + amount * 2 };
}

function circulationPathZones(structuredSpace) {
  const width = Number(structuredSpace.clearance_profiles?.circulation_width_mm || 0);
  if (!(width > 0)) return [];
  return (structuredSpace.circulation_graph?.edges || []).flatMap((edge, edgeIndex) => {
    const path = Array.isArray(edge.path) ? edge.path : [];
    return path.slice(1).map((point, index) => {
      const previous = path[index]; const x1 = Number(previous?.[0]); const y1 = Number(previous?.[1]); const x2 = Number(point?.[0]); const y2 = Number(point?.[1]);
      if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
      return { id: `${edge.id || `edge-${edgeIndex}`}-segment-${index}`, room_id: edge.room_id, type: "circulation", bounds: { x: Math.min(x1, x2) - width / 2, y: Math.min(y1, y2) - width / 2, width: Math.abs(x2 - x1) + width, depth: Math.abs(y2 - y1) + width } };
    }).filter(Boolean);
  });
}

function validateLayoutGeometry(structuredSpace, placements, context = {}) {
  const hardViolations = [];
  const warnings = [];
  const sourcePlacements = placements.map((placement) => ({ ...placement, x: Number(placement.x), y: Number(placement.y), width: Number(placement.width), depth: Number(placement.depth), rotation: Number(placement.rotation || 0) }));
  const normalized = sourcePlacements.map(rotatedBounds);
  const rooms = new Map(structuredSpace.rooms.map((room) => [room.id, room]));
  for (let placementIndex = 0; placementIndex < normalized.length; placementIndex += 1) {
    const placement = normalized[placementIndex]; const sourcePlacement = sourcePlacements[placementIndex];
    if (!placement.id || !placement.room_id || !validRect(placement)) {
      hardViolations.push({ code: "PLACEMENT_GEOMETRY_INVALID", placement_id: placement.id || null, message: "Placement requires id, room_id and positive rectangle geometry." });
      continue;
    }
    const room = rooms.get(placement.room_id);
    if (!room) {
      hardViolations.push({ code: "ROOM_REFERENCE_INVALID", placement_id: placement.id, room_id: placement.room_id, message: "Placement references an unknown room." });
    } else if (validPolygon(room.polygon)) {
      if (!containedByPolygon(sourcePlacement, room.polygon)) hardViolations.push({ code: "OUTSIDE_ROOM_POLYGON", placement_id: placement.id, room_id: room.id, message: "Placement extends outside the room polygon." });
    } else if (!validRect(room.bounds)) {
      warnings.push({ code: "ROOM_BOUNDS_UNKNOWN", room_id: room.id, message: "Room bounds are missing; containment was not evaluated." });
    } else if (!containedBy(placement, room.bounds)) {
      hardViolations.push({ code: "OUTSIDE_ROOM_BOUNDS", placement_id: placement.id, room_id: room.id, message: "Placement extends outside room bounds." });
    }
  }
  for (let left = 0; left < normalized.length; left += 1) {
    if (!validRect(normalized[left])) continue;
    for (let right = left + 1; right < normalized.length; right += 1) {
      if (normalized[left].room_id === normalized[right].room_id && validRect(normalized[right]) && overlaps(normalized[left], normalized[right])) {
        hardViolations.push({ code: "PLACEMENT_COLLISION", placement_ids: [normalized[left].id, normalized[right].id], message: "Furniture placements overlap." });
      }
    }
  }
  for (const opening of structuredSpace.openings) {
    const openingDepth = Number(opening.clearance_depth_mm || structuredSpace.clearance_profiles?.opening_depth_mm || 0);
    const clearance = validRect(opening.clearance) ? opening.clearance : validRect(opening.bounds) && openingDepth > 0 ? expandedRect(opening.bounds, openingDepth) : null;
    if (!validRect(clearance)) {
      warnings.push({ code: "OPENING_CLEARANCE_UNKNOWN", opening_id: opening.id, message: "Opening clearance geometry is missing." });
      continue;
    }
    for (const placement of normalized) {
      if ((!opening.room_id || opening.room_id === placement.room_id) && validRect(placement) && overlaps(placement, clearance)) {
        hardViolations.push({ code: "OPENING_CLEARANCE_BLOCKED", opening_id: opening.id, placement_id: placement.id, message: "Placement blocks a door or opening clearance zone." });
      }
    }
  }
  const circulationZones = [...structuredSpace.zones.filter((zone) => zone.type === "circulation"), ...circulationPathZones(structuredSpace)];
  if (!circulationZones.length) warnings.push({ code: "CIRCULATION_DATA_MISSING", message: "No circulation zones were supplied." });
  for (const zone of circulationZones) {
    if (!validRect(zone.bounds)) { warnings.push({ code: "CIRCULATION_GEOMETRY_UNKNOWN", zone_id: zone.id, message: "Circulation zone geometry is missing." }); continue; }
    for (const placement of normalized) if ((!zone.room_id || zone.room_id === placement.room_id) && validRect(placement) && overlaps(placement, zone.bounds)) {
      hardViolations.push({ code: "CIRCULATION_BLOCKED", zone_id: zone.id, placement_id: placement.id, message: "Placement blocks a required circulation zone." });
    }
  }
  const available = new Set(normalized.flatMap((item) => [item.id, item.catalog_id, item.category, ...(item.tags || [])].filter(Boolean).map(String)));
  for (const required of Array.isArray(context.must_have) ? context.must_have : []) if (!available.has(String(required))) {
    hardViolations.push({ code: "MUST_HAVE_MISSING", requirement: String(required), message: "A required furniture item or feature is missing." });
  }
  for (const avoided of Array.isArray(context.avoid) ? context.avoid : []) if (available.has(String(avoided))) {
    hardViolations.push({ code: "AVOID_ITEM_PRESENT", requirement: String(avoided), message: "An explicitly avoided furniture item or feature is present." });
  }
  const score = Math.max(0, 100 - hardViolations.length * 30 - warnings.length * 5);
  return { valid: hardViolations.length === 0, hard_violations: hardViolations, warnings, score, rule_version: LAYOUT_RULE_VERSION };
}

function serializeAutoLayout(row) {
  return row ? { layout_id: row.layout_id, stylematch_project_id: row.stylematch_project_id, structured_space_ref: row.structured_space_ref,
    revision: row.revision, status: row.status, conceptual: Boolean(row.conceptual), schema_version: row.schema_version,
    rule_version: row.rule_version, placements: parseJson(row.placements, []), validation: parseJson(row.validation), score: Number(row.score || 0), checksum: row.checksum,
    approved_by: row.approved_by, approved_at: row.approved_at, trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at, state_transition_applied: false } : null;
}

function createAutoLayout(projectId, payload, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  const space = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
    .get(payload.structured_space_ref, ctx.tenant_id, ctx.organization_id, projectId);
  if (!space) fail("StructuredSpace snapshot not found for this project.", "STRUCTURED_SPACE_NOT_FOUND", 404);
  const placements = Array.isArray(payload.placements) ? payload.placements : [];
  const validation = validateLayoutGeometry(normalizeStructuredSpace(parseJson(space.payload)), placements, payload.context || {});
  const previous = db.prepare("SELECT revision FROM auto_layout_candidates WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, projectId);
  const revision = Number(previous?.revision || 0) + 1;
  const layoutId = uid("layout");
  const conceptual = space.status !== "approved";
  const status = validation.valid ? "valid" : "invalid";
  const at = now();
  const checksum = sha256({ schema_version: LAYOUT_SCHEMA_VERSION, structured_space_ref: space.snapshot_id, placements, validation });
  db.prepare(`INSERT INTO auto_layout_candidates
    (layout_id,tenant_id,organization_id,stylematch_project_id,structured_space_ref,revision,status,conceptual,schema_version,rule_version,placements,validation,score,checksum,trace_id,created_by,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(layoutId, ctx.tenant_id, ctx.organization_id, projectId, space.snapshot_id, revision, status, conceptual ? 1 : 0,
      LAYOUT_SCHEMA_VERSION, LAYOUT_RULE_VERSION, JSON.stringify(placements), JSON.stringify(validation), validation.score, checksum, ctx.trace_id, ctx.user_id, at);
  return serializeAutoLayout(db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=?").get(layoutId));
}

function listAutoLayouts(projectId, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  return db.prepare("SELECT * FROM auto_layout_candidates WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY CASE status WHEN 'approved' THEN 0 ELSE 1 END, score DESC, revision DESC")
    .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeAutoLayout);
}

function approveAutoLayout(layoutId, payload, ctx) {
  const row = db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=? AND tenant_id=? AND organization_id=?")
    .get(layoutId, ctx.tenant_id, ctx.organization_id);
  if (!row) fail("Auto Layout candidate not found.", "AUTO_LAYOUT_NOT_FOUND", 404);
  assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
  const latest = db.prepare("SELECT * FROM auto_layout_candidates WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
  if (row.layout_id !== latest.layout_id || Number(payload.expected_revision) !== row.revision) {
    fail("Layout approval requires the latest revision.", "VERSION_CONFLICT", 409, { expected_revision: payload.expected_revision, actual_revision: latest.revision, latest_layout_id: latest.layout_id });
  }
  const validation = parseJson(row.validation);
  if (!validation.valid || row.status === "invalid") fail("A layout with hard violations cannot be approved.", "AUTO_LAYOUT_HARD_VIOLATIONS", 409, { hard_violations: validation.hard_violations });
  if (row.conceptual) fail("A conceptual layout cannot be approved until its StructuredSpace is approved.", "AUTO_LAYOUT_CONCEPTUAL", 409);
  const space = db.prepare("SELECT status FROM structured_space_snapshots WHERE snapshot_id=?").get(row.structured_space_ref);
  if (space?.status !== "approved") fail("The source StructuredSpace is not approved.", "STRUCTURED_SPACE_APPROVAL_REQUIRED", 409);
  const at = now();
  db.prepare("UPDATE auto_layout_candidates SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved'")
    .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
  db.prepare("UPDATE auto_layout_candidates SET status='approved',approved_by=?,approved_at=? WHERE layout_id=?").run(ctx.user_id, at, layoutId);
  return serializeAutoLayout(db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=?").get(layoutId));
}

function serializeExternalToolSession(row) {
  if (!row) return null;
  return { connection_id: row.connection_id, stylematch_project_id: row.stylematch_project_id, tool_type: row.tool_type, external_project_ref: row.external_project_ref, adapter_mode: row.adapter_mode, connector_version: row.connector_version, status: row.status, metadata: parseJson(row.metadata), trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at, updated_at: row.updated_at };
}

function createExternalToolSession(projectId, payload, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  if (payload.tool_type !== "sketchup") fail("The MVP supports the SketchUp adapter only.", "EXTERNAL_TOOL_TYPE_INVALID");
  if (!String(payload.external_project_ref || "").trim()) fail("external_project_ref is required.", "EXTERNAL_PROJECT_REF_REQUIRED");
  const connectionId = uid("connector"); const at = now();
  db.prepare(`INSERT INTO stylematch_external_tool_sessions
    (connection_id,tenant_id,organization_id,stylematch_project_id,tool_type,external_project_ref,adapter_mode,connector_version,status,metadata,trace_id,created_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,'local_native','EDT01-sketchup-1.0','ready',?,?,?,?,?)`)
    .run(connectionId, ctx.tenant_id, ctx.organization_id, projectId, payload.tool_type, String(payload.external_project_ref), JSON.stringify(payload.metadata || {}), ctx.trace_id, ctx.user_id, at, at);
  return serializeExternalToolSession(db.prepare("SELECT * FROM stylematch_external_tool_sessions WHERE connection_id=?").get(connectionId));
}

function getExternalToolSession(connectionId, ctx) {
  const row = db.prepare("SELECT * FROM stylematch_external_tool_sessions WHERE connection_id=? AND tenant_id=? AND organization_id=?").get(connectionId, ctx.tenant_id, ctx.organization_id);
  if (!row) fail("External tool connection not found.", "EXTERNAL_TOOL_CONNECTION_NOT_FOUND", 404);
  assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
  return serializeExternalToolSession(row);
}

function captureExternalToolScene(connectionId, payload, ctx) {
  const session = getExternalToolSession(connectionId, ctx);
  if (!String(payload.external_scene_ref || "").trim()) fail("external_scene_ref is required.", "EXTERNAL_SCENE_REF_REQUIRED");
  const camera = payload.camera || {};
  if (![camera.position, camera.target].every((value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)) || !(Number(camera.fov) > 0)) {
    fail("camera requires numeric position[3], target[3], and positive fov.", "EXTERNAL_CAMERA_INVALID");
  }
  const sceneId = uid("scene"); const at = now();
  const canonical = { external_scene_ref: payload.external_scene_ref, viewport_ref: payload.viewport_ref || null, camera: { position: camera.position, target: camera.target, fov: Number(camera.fov), eye_height: camera.eye_height == null ? null : Number(camera.eye_height) }, geometry_ref: payload.geometry_ref || null, material_refs: payload.material_refs || [], structured_space_ref: payload.structured_space_ref || null };
  const checksum = sha256({ schema_version: EXTERNAL_TOOL_CONNECTOR_SCHEMA_VERSION, connection_id: connectionId, ...canonical });
  db.prepare(`INSERT INTO stylematch_external_tool_scenes
    (scene_id,connection_id,tenant_id,organization_id,stylematch_project_id,external_scene_ref,viewport_ref,camera,geometry_ref,material_refs,structured_space_ref,checksum,trace_id,created_by,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(sceneId, connectionId, ctx.tenant_id, ctx.organization_id, session.stylematch_project_id, canonical.external_scene_ref, canonical.viewport_ref, JSON.stringify(canonical.camera), canonical.geometry_ref, JSON.stringify(canonical.material_refs), canonical.structured_space_ref, checksum, ctx.trace_id, ctx.user_id, at);
  return { schema_version: EXTERNAL_TOOL_CONNECTOR_SCHEMA_VERSION, scene_id: sceneId, connection_id: connectionId, stylematch_project_id: session.stylematch_project_id, ...canonical, checksum, created_at: at };
}

function getLatestExternalToolScene(connectionId, ctx) {
  const session = getExternalToolSession(connectionId, ctx);
  const row = db.prepare("SELECT * FROM stylematch_external_tool_scenes WHERE connection_id=? AND tenant_id=? AND organization_id=? ORDER BY id DESC LIMIT 1")
    .get(connectionId, ctx.tenant_id, ctx.organization_id);
  if (!row) fail("Captured scene not found.", "EXTERNAL_SCENE_NOT_FOUND", 404);
  return { schema_version: EXTERNAL_TOOL_CONNECTOR_SCHEMA_VERSION, scene_id: row.scene_id, connection_id: connectionId,
    stylematch_project_id: session.stylematch_project_id, external_scene_ref: row.external_scene_ref,
    viewport_ref: row.viewport_ref, camera: parseJson(row.camera), geometry_ref: row.geometry_ref,
    material_refs: parseJson(row.material_refs, []), structured_space_ref: row.structured_space_ref,
    checksum: row.checksum, created_at: row.created_at };
}

function createExternalRenderRoundTrip(connectionId, payload, ctx) {
  const session = getExternalToolSession(connectionId, ctx);
  const scene = db.prepare("SELECT * FROM stylematch_external_tool_scenes WHERE scene_id=? AND connection_id=? AND tenant_id=? AND organization_id=?").get(payload.scene_id, connectionId, ctx.tenant_id, ctx.organization_id);
  if (!scene) fail("Captured scene not found.", "EXTERNAL_SCENE_NOT_FOUND", 404);
  const camera = parseJson(scene.camera);
  const renderTaskId = uid("external_render");
  let queuedAiTask = null;
  if (payload.trigger_ai_render) {
    const styleLabel = String(payload.style || "現代簡約").trim();
    const prompt = String(payload.prompt || `SketchUp scene ${scene.external_scene_ref}, ${styleLabel} interior visualization, camera fov ${camera?.fov || 60}`).trim();
    const aiTaskId = uid("aitask");
    const at = now();
    const seed = Math.floor(Math.random() * 2147483647);
    db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,requested_output_type,operation_metadata,provider_id,model_id,user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose || "external_tool_render", ctx.consent_ref || "consent_connector", ctx.trace_id, `connector:${renderTaskId}`, session.stylematch_project_id, null, prompt, "low quality, blurry, distorted", "connector-roundtrip-v1", AI_IMAGE_PROVIDER === "vgpumcp" ? VGPUMCP_TXT2IMG_BACKEND : COMFYUI_CHECKPOINT, seed, 1024, 1024, "queued", at, at, "connector_roundtrip", JSON.stringify({ connection_id: connectionId, scene_id: scene.scene_id, camera }), AI_IMAGE_PROVIDER, AI_IMAGE_PROVIDER === "vgpumcp" ? VGPUMCP_TXT2IMG_BACKEND : COMFYUI_CHECKPOINT, ctx.user_id || null);
    if (AI_IMAGE_PROVIDER === "vgpumcp" && vgpuTxt2ImgProvider.isConfigured()) {
      void (async () => {
        try {
          const generated = await vgpuTxt2ImgProvider.generate({
            taskId: aiTaskId,
            prompt,
            negativePrompt: "low quality, blurry, distorted, watermark",
            seed,
            outputDir: join(dataDir, "vgpumcp-txt2img"),
            onSlotAcquired: () => db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=? AND status='queued'").run(now(), aiTaskId),
          });
          const qualityReport = inspectGeneratedImage({ bytes: generated.bytes, contentType: generated.mimeType, expectedWidth: FIXED_TXT2IMG_CANVAS.width, expectedHeight: FIXED_TXT2IMG_CANVAS.height, outputType: "perspective_draft" });
          const warm = extractWarmReceiptFields(generated);
          recordWarmSettlement(warm);
          db.prepare("UPDATE ai_image_tasks SET status='completed',prompt_id=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(generated.jobId, generated.outputPath, generated.mimeType, generated.sha256, JSON.stringify(qualityReport), JSON.stringify({ backend: generated.backend || VGPUMCP_TXT2IMG_BACKEND, job_id: generated.jobId, ...warm }), now(), aiTaskId);
        } catch (err) {
          db.prepare("UPDATE ai_image_tasks SET status='failed',error=?,updated_at=? WHERE ai_task_id=?").run(formatUserErrorMessage(err), now(), aiTaskId);
        }
      })();
    }
    queuedAiTask = { ai_task_id: aiTaskId, status: "queued" };
  }
  return { render_task_id: renderTaskId, connection_id: connectionId, scene_id: scene.scene_id, stylematch_project_id: session.stylematch_project_id, status: "ready_for_stylematch_render", adapter_mode: session.adapter_mode, ai_task: queuedAiTask, source_trace: { external_scene_ref: scene.external_scene_ref, viewport_ref: scene.viewport_ref, camera, checksum: scene.checksum }, state_transition_applied: false, created_at: now() };
}

function serializeApprovedAsset(row) {
  return row ? { asset_id: row.asset_id, logical_asset_id: row.logical_asset_id, stylematch_project_id: row.stylematch_project_id,
    revision: row.revision, status: row.status, schema_version: row.schema_version, asset_type: row.asset_type, label: row.label,
    local_ref: row.local_ref, metadata: parseJson(row.metadata), checksum: row.checksum, parent_asset_id: row.parent_asset_id,
    approved_by: row.approved_by, approved_at: row.approved_at, trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at } : null;
}

function listApprovedAssets(projectId, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  return db.prepare("SELECT * FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY logical_asset_id,revision DESC")
    .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeApprovedAsset);
}

function createApprovedAsset(projectId, payload, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  const allowedTypes = new Set(["image", "floorplan", "proposal", "document", "other"]);
  if (!allowedTypes.has(payload.asset_type)) fail("Unsupported asset_type.", "APPROVED_ASSET_TYPE_INVALID");
  if (!String(payload.local_ref || "").trim()) fail("local_ref is required.", "APPROVED_ASSET_LOCAL_REF_REQUIRED");
  const logicalAssetId = String(payload.logical_asset_id || uid("logical_asset"));
  const previous = db.prepare("SELECT * FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND logical_asset_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, projectId, logicalAssetId);
  const revision = Number(previous?.revision || 0) + 1;
  const assetId = uid("asset_revision");
  const at = now();
  const metadata = payload.metadata || {};
  const checksum = payload.checksum || sha256({ local_ref: String(payload.local_ref), metadata, revision });
  db.prepare(`INSERT INTO stylematch_approved_assets
    (asset_id,logical_asset_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,asset_type,label,local_ref,metadata,checksum,parent_asset_id,trace_id,created_by,created_at)
    VALUES (?,?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?,?)`)
    .run(assetId, logicalAssetId, ctx.tenant_id, ctx.organization_id, projectId, revision, APPROVED_ASSET_SCHEMA_VERSION,
      payload.asset_type, String(payload.label || payload.asset_type), String(payload.local_ref), JSON.stringify(metadata), checksum, previous?.asset_id || null,
      ctx.trace_id, ctx.user_id, at);
  return serializeApprovedAsset(db.prepare("SELECT * FROM stylematch_approved_assets WHERE asset_id=?").get(assetId));
}

function approveAsset(assetId, payload, ctx) {
  const row = db.prepare("SELECT * FROM stylematch_approved_assets WHERE asset_id=? AND tenant_id=? AND organization_id=?").get(assetId, ctx.tenant_id, ctx.organization_id);
  if (!row) fail("Approved Asset candidate not found.", "APPROVED_ASSET_NOT_FOUND", 404);
  assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
  const latest = db.prepare("SELECT * FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND logical_asset_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.logical_asset_id);
  if (latest.asset_id !== row.asset_id || Number(payload.expected_revision) !== row.revision) fail("Asset approval requires the latest revision.", "VERSION_CONFLICT", 409, { actual_revision: latest.revision });
  db.prepare("UPDATE stylematch_approved_assets SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND logical_asset_id=? AND status='approved'")
    .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.logical_asset_id);
  db.prepare("UPDATE stylematch_approved_assets SET status='approved',approved_by=?,approved_at=? WHERE asset_id=?").run(ctx.user_id, now(), assetId);
  return serializeApprovedAsset(db.prepare("SELECT * FROM stylematch_approved_assets WHERE asset_id=?").get(assetId));
}

function serializeLocalArtifact(row) {
  return row ? { artifact_id: row.artifact_id, logical_artifact_id: row.logical_artifact_id, artifact_kind: row.artifact_kind,
    stylematch_project_id: row.stylematch_project_id, revision: row.revision, status: row.status, schema_version: row.schema_version,
    label: row.label, local_ref: row.local_ref, metadata: parseJson(row.metadata), checksum: row.checksum,
    parent_artifact_id: row.parent_artifact_id, approved_by: row.approved_by, approved_at: row.approved_at,
    trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at } : null;
}

function assertLocalArtifactKind(kind) {
  if (!LOCAL_ARTIFACT_SCHEMA_VERSIONS[kind]) fail("Unsupported local artifact kind.", "LOCAL_ARTIFACT_KIND_INVALID");
}

function listLocalArtifacts(projectId, kind, ctx) {
  assertLocalArtifactKind(kind); assertStyleMatchCaseAuthorization(projectId, ctx);
  return db.prepare("SELECT * FROM stylematch_local_artifacts WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? ORDER BY logical_artifact_id,revision DESC")
    .all(ctx.tenant_id, ctx.organization_id, projectId, kind).map(serializeLocalArtifact);
}

function createLocalArtifact(projectId, kind, payload, ctx) {
  assertLocalArtifactKind(kind); assertStyleMatchCaseAuthorization(projectId, ctx);
  if (!String(payload.local_ref || "").trim()) fail("local_ref is required.", "LOCAL_ARTIFACT_REF_REQUIRED");
  const logicalId = String(payload.logical_artifact_id || uid(`logical_${kind}`));
  const previous = db.prepare("SELECT * FROM stylematch_local_artifacts WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? AND logical_artifact_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, projectId, kind, logicalId);
  const revision = Number(previous?.revision || 0) + 1;
  const artifactId = uid(`${kind}_revision`);
  const metadata = payload.metadata || {};
  const checksum = payload.checksum || sha256({ artifact_kind: kind, local_ref: String(payload.local_ref), metadata, revision });
  db.prepare(`INSERT INTO stylematch_local_artifacts
    (artifact_id,logical_artifact_id,artifact_kind,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,label,local_ref,metadata,checksum,parent_artifact_id,trace_id,created_by,created_at)
    VALUES (?,?,?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?)`)
    .run(artifactId, logicalId, kind, ctx.tenant_id, ctx.organization_id, projectId, revision, LOCAL_ARTIFACT_SCHEMA_VERSIONS[kind],
      String(payload.label || kind), String(payload.local_ref), JSON.stringify(metadata), checksum, previous?.artifact_id || null, ctx.trace_id, ctx.user_id, now());
  return serializeLocalArtifact(db.prepare("SELECT * FROM stylematch_local_artifacts WHERE artifact_id=?").get(artifactId));
}

function approveLocalArtifact(artifactId, payload, ctx) {
  const row = db.prepare("SELECT * FROM stylematch_local_artifacts WHERE artifact_id=? AND tenant_id=? AND organization_id=?").get(artifactId, ctx.tenant_id, ctx.organization_id);
  if (!row) fail("Local artifact candidate not found.", "LOCAL_ARTIFACT_NOT_FOUND", 404);
  assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
  const latest = db.prepare("SELECT * FROM stylematch_local_artifacts WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? AND logical_artifact_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.artifact_kind, row.logical_artifact_id);
  if (latest.artifact_id !== row.artifact_id || Number(payload.expected_revision) !== row.revision) fail("Artifact approval requires the latest revision.", "VERSION_CONFLICT", 409, { actual_revision: latest.revision });
  db.prepare("UPDATE stylematch_local_artifacts SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? AND logical_artifact_id=? AND status='approved'")
    .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.artifact_kind, row.logical_artifact_id);
  db.prepare("UPDATE stylematch_local_artifacts SET status='approved',approved_by=?,approved_at=? WHERE artifact_id=?").run(ctx.user_id, now(), artifactId);
  return serializeLocalArtifact(db.prepare("SELECT * FROM stylematch_local_artifacts WHERE artifact_id=?").get(artifactId));
}

function serializeProposalSnapshot(row) {
  return row ? { ...parseJson(row.payload), proposal_snapshot_id: row.proposal_snapshot_id,
    stylematch_project_id: row.stylematch_project_id, revision: row.revision, status: row.status,
    schema_version: row.schema_version, structured_space_ref: row.structured_space_ref,
    approved_layout_ref: row.approved_layout_ref, checksum: row.checksum,
    parent_snapshot_id: row.parent_snapshot_id, approved_by: row.approved_by,
    approved_at: row.approved_at, trace_id: row.trace_id, created_by: row.created_by,
    created_at: row.created_at, state_transition_applied: false } : null;
}

function listProposalSnapshots(projectId, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  return db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC")
    .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeProposalSnapshot);
}

function createProposalSnapshot(projectId, payload, ctx) {
  assertStyleMatchCaseAuthorization(projectId, ctx);
  const space = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
    .get(payload.structured_space_ref, ctx.tenant_id, ctx.organization_id, projectId);
  const layout = db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
    .get(payload.approved_layout_ref, ctx.tenant_id, ctx.organization_id, projectId);
  if (!space || space.status !== "approved") fail("Proposal Snapshot requires an approved StructuredSpace.", "PROPOSAL_SPACE_APPROVAL_REQUIRED", 409);
  if (!layout || layout.status !== "approved") fail("Proposal Snapshot requires an approved Auto Layout.", "PROPOSAL_LAYOUT_APPROVAL_REQUIRED", 409);
  if (layout.structured_space_ref !== space.snapshot_id) fail("Proposal references do not share the same StructuredSpace.", "PROPOSAL_REFERENCE_MISMATCH", 409);
  if (!payload.requirements || typeof payload.requirements !== "object") fail("requirements snapshot is required.", "PROPOSAL_REQUIREMENTS_REQUIRED");
  if (!payload.style_dna || typeof payload.style_dna !== "object") fail("style_dna snapshot is required.", "PROPOSAL_STYLE_DNA_REQUIRED");
  if (!payload.budget || typeof payload.budget !== "object") fail("budget snapshot is required.", "PROPOSAL_BUDGET_REQUIRED");
  const previous = db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, projectId);
  const revision = Number(previous?.revision || 0) + 1;
  const proposalSnapshotId = uid("proposal_snapshot");
  const canonical = {
    requirements: payload.requirements,
    style_dna: payload.style_dna,
    budget: payload.budget,
    confirmed_reference_set: Array.isArray(payload.confirmed_reference_set) ? payload.confirmed_reference_set : [],
    approved_asset_refs: db.prepare("SELECT asset_id,revision,checksum FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved' ORDER BY logical_asset_id")
      .all(ctx.tenant_id, ctx.organization_id, projectId),
    assumptions: Array.isArray(payload.assumptions) ? payload.assumptions : [],
    unresolved_risks: Array.isArray(payload.unresolved_risks) ? payload.unresolved_risks : [],
    authority_boundary: { design_proposal_approval: true, isafe_gate_decision: false, r5_2_state_transition: false },
  };
  const checksum = sha256({ schema_version: PROPOSAL_SNAPSHOT_SCHEMA_VERSION, project_id: projectId, revision,
    structured_space_ref: space.snapshot_id, structured_space_checksum: space.checksum,
    approved_layout_ref: layout.layout_id, layout_checksum: layout.checksum, payload: canonical });
  const at = now();
  db.prepare(`INSERT INTO stylematch_proposal_snapshots
    (proposal_snapshot_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,structured_space_ref,approved_layout_ref,payload,checksum,parent_snapshot_id,trace_id,created_by,created_at)
    VALUES (?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?)`)
    .run(proposalSnapshotId, ctx.tenant_id, ctx.organization_id, projectId, revision, PROPOSAL_SNAPSHOT_SCHEMA_VERSION,
      space.snapshot_id, layout.layout_id, JSON.stringify(canonical), checksum, previous?.proposal_snapshot_id || null, ctx.trace_id, ctx.user_id, at);
  return serializeProposalSnapshot(db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE proposal_snapshot_id=?").get(proposalSnapshotId));
}

function approveProposalSnapshot(proposalSnapshotId, payload, ctx) {
  const row = db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE proposal_snapshot_id=? AND tenant_id=? AND organization_id=?")
    .get(proposalSnapshotId, ctx.tenant_id, ctx.organization_id);
  if (!row) fail("Proposal Snapshot not found.", "PROPOSAL_SNAPSHOT_NOT_FOUND", 404);
  assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
  const latest = db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
    .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
  if (latest.proposal_snapshot_id !== row.proposal_snapshot_id || Number(payload.expected_revision) !== row.revision) {
    fail("Proposal approval requires the latest revision.", "VERSION_CONFLICT", 409, { actual_revision: latest.revision });
  }
  const space = db.prepare("SELECT status FROM structured_space_snapshots WHERE snapshot_id=?").get(row.structured_space_ref);
  const layout = db.prepare("SELECT status,structured_space_ref FROM auto_layout_candidates WHERE layout_id=?").get(row.approved_layout_ref);
  if (space?.status !== "approved" || layout?.status !== "approved" || layout.structured_space_ref !== row.structured_space_ref) {
    fail("Proposal source approvals changed or no longer match.", "PROPOSAL_SOURCE_APPROVAL_INVALID", 409);
  }
  db.prepare("UPDATE stylematch_proposal_snapshots SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved'")
    .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
  db.prepare("UPDATE stylematch_proposal_snapshots SET status='approved',approved_by=?,approved_at=? WHERE proposal_snapshot_id=?")
    .run(ctx.user_id, now(), proposalSnapshotId);
  return serializeProposalSnapshot(db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE proposal_snapshot_id=?").get(proposalSnapshotId));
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
    schema_version: HANDOFF_V2_SCHEMA_VERSION,
    handoff_id: handoffId,
    stylematch_project_id: projectId,
    status: "ready_for_intake",
    artifacts: {
      structured_space_ref: { id: space.snapshot_id, revision: space.revision, checksum: space.checksum, approval_status: "approved" },
      approved_layout_ref: { id: layout.layout_id, revision: layout.revision, checksum: layout.checksum, approval_status: "approved" },
      approved_proposal_ref: { id: proposal.proposal_snapshot_id, revision: proposal.revision, checksum: proposal.checksum, approval_status: "approved" },
      approved_viewset_refs: artifactRefs("viewset"), material_selection_refs: artifactRefs("material_selection"), external_scene_refs: artifactRefs("external_scene"),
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
    .run(handoffId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, projectId, HANDOFF_V2_SCHEMA_VERSION,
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
  if (!payload.manifest_checksum || payload.manifest_checksum !== handoff.manifest_checksum) {
    fail("Handoff manifest checksum mismatch.", "HANDOFF_V2_CHECKSUM_MISMATCH", 409);
  }
  const receiptId = uid("receipt_v2");
  const at = now();
  const receiptPayload = {
    schema_version: HANDOFF_RECEIPT_SCHEMA_VERSION,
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
      .run(receiptId, handoffId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, HANDOFF_RECEIPT_SCHEMA_VERSION,
        handoff.manifest_checksum, JSON.stringify(receiptPayload), receiptChecksum, ctx.trace_id, ctx.user_id, at);
    db.prepare("UPDATE governance_handoffs_v2 SET status='intake_received' WHERE handoff_v2_id=?").run(handoffId);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  const updated = db.prepare("SELECT * FROM governance_handoffs_v2 WHERE handoff_v2_id=?").get(handoffId);
  return { handoff: serializeHandoffV2(updated), receipt: serializeHandoffV2(updated).receipt, idempotent_replay: false, state_transition_applied: false };
}

function serializeCaseCreationProposal(row) {
  if (!row) return null;
  const payload = parseJson(row.proposal_payload);
  const executionRow = db.prepare("SELECT * FROM isafe_case_creation_executions WHERE proposal_id=?").get(row.proposal_id);
  return { ...payload, status: row.status, version: row.version, review: row.reviewed_by ? { reviewed_by: row.reviewed_by, rationale: row.review_rationale, reviewed_at: row.reviewed_at } : null,
    execution: executionRow ? serializeCaseCreationExecution(executionRow) : null, trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at,
    state_transition_applied: false, case_created: Boolean(executionRow) };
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
    schema_version: CASE_PROPOSAL_SCHEMA_VERSION,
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
      CASE_PROPOSAL_SCHEMA_VERSION, JSON.stringify(proposal), ctx.trace_id, ctx.user_id, at);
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

function serializeCaseCreationExecution(row) {
  return row ? { ...parseJson(row.execution_payload), execution_checksum: row.execution_checksum, trace_id: row.trace_id, executed_by: row.executed_by, executed_at: row.executed_at, state_transition_applied: false } : null;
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
    schema_version: CASE_EXECUTION_SCHEMA_VERSION,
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
        ctx.correlation_id || ctx.trace_id, SCHEMA_VERSION);
    const caseId = Number(result.lastInsertRowid);
    db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(caseId, "INTAKE_pending", "intake_pending", ctx.user_id, "Case created from approved Handoff V2 proposal; governance not started", ctx.trace_id, at, uid("gate"), "Conditional", "Human governance start required", SCHEMA_VERSION, 0, 1, `${ctx.idempotency_key}:intake`);
    for (const [type, value, objectRef] of [["handoff_v2_manifest", parseJson(handoff.manifest), handoff.handoff_v2_id], ["case_creation_proposal", proposalPayload, proposalId], ["intake_receipt", parseJson(receipt.receipt_payload), receipt.receipt_id]]) {
      db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(caseId, type, type, sha256(value), JSON.stringify({ source: "StyleMatchAI Handoff V2", captured_at: at }), at, uid("evidence"), ctx.user_id, 1, "headquarter", "project_lifecycle_plus_7_years", 0, "INTAKE_pending", SCHEMA_VERSION, SCHEMA_VERSION, objectRef, ctx.trace_id);
    }
    db.prepare(`INSERT INTO isafe_case_creation_executions
      (execution_id,proposal_id,handoff_v2_id,receipt_id,isafe_case_id,idempotency_key,tenant_id,organization_id,schema_version,execution_payload,execution_checksum,trace_id,executed_by,executed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(executionId, proposalId, handoff.handoff_v2_id, receipt.receipt_id, isafeCaseId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id,
        CASE_EXECUTION_SCHEMA_VERSION, JSON.stringify(executionPayload), executionChecksum, ctx.trace_id, ctx.user_id, at);
    db.prepare("UPDATE isafe_case_creation_proposals SET status='executed',version=version+1,trace_id=? WHERE proposal_id=?").run(ctx.trace_id, proposalId);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  return { execution: serializeCaseCreationExecution(db.prepare("SELECT * FROM isafe_case_creation_executions WHERE execution_id=?").get(executionId)), case: getCase(isafeCaseId), idempotent_replay: false, state_transition_applied: false };
}

function fail(message, code = "VALIDATION_ERROR", status = 400, details = {}) {
  const error = new Error(message); error.code = code; error.status = status; error.details = details; throw error;
}

function nextCaseId() {
  const year = new Date().getFullYear();
  const row = db.prepare("SELECT isafe_case_id FROM cases WHERE isafe_case_id LIKE ? ORDER BY isafe_case_id DESC LIMIT 1").get(`IS-${year}-%`);
  return `IS-${year}-${String(row ? Number(row.isafe_case_id.split("-").at(-1)) + 1 : 1).padStart(4, "0")}`;
}

function emitEvent(type, ctx, data, causationId = null) {
  const envelope = {
    event_id: uid("evt"), event_type: type, event_version: "1.0", occurred_at: now(), producer: "isafe-local-api",
    tenant_id: ctx.tenant_id, organization_id: ctx.organization_id, trace_id: ctx.trace_id,
    correlation_id: ctx.correlation_id || ctx.trace_id, causation_id: causationId,
    idempotency_key: `${ctx.idempotency_key}:${type}`, data,
  };
  db.prepare(`INSERT INTO outbox_events (event_id,event_type,event_version,occurred_at,producer,tenant_id,organization_id,trace_id,correlation_id,causation_id,idempotency_key,data,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(envelope.event_id, envelope.event_type, envelope.event_version, envelope.occurred_at, envelope.producer, envelope.tenant_id, envelope.organization_id, envelope.trace_id, envelope.correlation_id, envelope.causation_id, envelope.idempotency_key, JSON.stringify(data), envelope.occurred_at);
  return envelope;
}

const legacyParity = createLegacyParity({ db, schemaVersion: SCHEMA_VERSION, fail, emitEvent });

function governanceSteps(currentStage) {
  const active = STEPS.indexOf(currentStage);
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
  const evidence = db.prepare("SELECT * FROM evidence WHERE case_id=? ORDER BY id DESC").all(row.id).map((item) => ({ ...item, legal_hold: Boolean(item.legal_hold), metadata: parseJson(item.metadata) }));
  const auditLogs = db.prepare("SELECT action,actor,detail,trace_id,source_log_id,created_at FROM audit_logs WHERE case_id=? ORDER BY id DESC").all(row.id);
  const eligibility = db.prepare("SELECT eligibility_id,milestone_id,gate_stage,status,reason,contract_baseline_ref,gate_decision_id,evidence_refs,confirmed_by,effective_at,expires_at,updated_at FROM payment_eligibilities WHERE case_id=? ORDER BY id DESC").all(row.id)
    .map((item) => ({ ...item, evidence_refs: parseJson(item.evidence_refs, []) }));
  return {
    id: `isafe_${row.isafe_case_id}`,
    isafe_project_id: row.isafe_case_id,
    schema_version: row.schema_version || SCHEMA_VERSION, tenant_id: row.tenant_id || DEFAULT_TENANT,
    organization_id: row.organization_id || DEFAULT_ORGANIZATION, journey_id: row.journey_id,
    stylematch_project_id: row.stylematch_project_id || row.source_project_id, project_id: row.project_id,
    isafe_case_id: row.isafe_case_id, handover_id: row.handover_id, direct_intake_id: row.direct_intake_id,
    intake_channel: row.intake_channel || "stylematch_handover", correlation_id: row.correlation_id,
    source_project_id: row.source_project_id, source_case_code: row.source_case_code,
    source: row.intake_channel === "isafe_direct" ? "iSAFE Direct" : "StyleMatchAI",
    title: row.title, status: row.status, current_stage: row.current_stage, gate_status: row.gate_status,
    case_mode: source.case_mode || source.execution_mode || "design_build", site_address: source.site_address || null,
    floor_area_ping: source.floor_area_ping || source.square_footage || null, owner_phone: source.phone || source.owner_phone || null,
    stage_status: row.stage_status, risk_score: row.risk_score, version: row.version || 1,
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
    pgp_url: `http://${HOST}:${PORT}/api/v1/isafe/cases/${row.isafe_case_id}/pgp`,
    workspace_url: `http://127.0.0.1:4174/?view=projects&case=${encodeURIComponent(row.isafe_case_id)}&role=headquarter`,
    owner: source.user_email || "local-admin", governance_steps: governanceSteps(row.current_stage), evidence,
    evidence_summary: { timeline_events: Array.isArray(source.timeline) ? source.timeline.length : 0, source_audit_logs: auditLogs.length, registered_evidence: evidence.length, project_photos: source.total_photo_count || 0, reference_photos: source.reference_photo_count || 0 },
    payment_eligibilities: eligibility, timeline: Array.isArray(source.timeline) ? source.timeline : [], audit_logs: auditLogs,
    trace_id: row.trace_id, created_at: row.created_at, updated_at: row.updated_at,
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
      .run(ids.isafe_case_id, stylematchProjectId, project.case_code, project.title || `${project.case_code} iSAFE governance project`, "active", firstStage, firstGate, 88, JSON.stringify(project.stage_status || {}), ctx.trace_id, JSON.stringify(sourcePayload), at, at, ctx.tenant_id, ctx.organization_id, ids.journey_id, stylematchProjectId, ids.project_id, ids.handover_id, ctx.correlation_id, SCHEMA_VERSION);
    const caseId = Number(result.lastInsertRowid);
    db.prepare("INSERT INTO handovers (handover_id,idempotency_key,tenant_id,organization_id,journey_id,stylematch_project_id,project_id,isafe_case_id,status,trace_id,correlation_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(ids.handover_id, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, ids.journey_id, stylematchProjectId, ids.project_id, ids.isafe_case_id, "approved", ctx.trace_id, ctx.correlation_id, at);
    db.prepare("INSERT INTO link_registry (link_id,tenant_id,journey_id,stylematch_project_id,project_id,isafe_case_id,handover_id,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(uid("link"), ctx.tenant_id, ids.journey_id, stylematchProjectId, ids.project_id, ids.isafe_case_id, ids.handover_id, at);
    db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(caseId, firstStage, firstGate, "local-admin", "Governance initiated", ctx.trace_id, at, uid("gate"), "Conditional", `${firstStage} evidence review required`, SCHEMA_VERSION, 0, 1, `${ctx.idempotency_key}:${firstGate.split("_")[0]}`);
    for (const type of ["case_master", "timeline", "audit_log"]) {
      const value = type === "case_master" ? project : (sourcePayload[type] || sourcePayload.audit_logs || []);
      db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(caseId, type, type, sha256(value), JSON.stringify({ source: "StyleMatchAI", captured_at: at }), at, uid("evidence"), "StyleMatchAI", 1, "case_participants", "project_lifecycle_plus_7_years", 0, firstStage, SCHEMA_VERSION, SCHEMA_VERSION, `${stylematchProjectId}:${type}`, ctx.trace_id);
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
      .run(isafeCaseId, null, sourceCaseCode, payload.title.trim(), "intake_review", "INTAKE_pending", "intake_pending", 88, JSON.stringify("direct_intake_created"), ctx.trace_id, JSON.stringify(sourcePayload), at, at, ctx.tenant_id, ctx.organization_id, journeyId, null, projectId, null, ctx.correlation_id, SCHEMA_VERSION, "isafe_direct", directIntakeId);
    const caseId = Number(result.lastInsertRowid);
    db.prepare("INSERT INTO direct_intakes (direct_intake_id,idempotency_key,tenant_id,organization_id,project_id,isafe_case_id,status,trace_id,correlation_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(directIntakeId, ctx.idempotency_key, ctx.tenant_id, ctx.organization_id, projectId, isafeCaseId, "accepted", ctx.trace_id, ctx.correlation_id, at);
    db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(caseId, "INTAKE_pending", "intake_pending", "local-admin", "Direct intake accepted for human review", ctx.trace_id, at, uid("gate"), "Conditional", "Governance has not started", SCHEMA_VERSION, 0, 1, `${ctx.idempotency_key}:intake`);
    for (const type of ["direct_intake", "contact_record"]) {
      const value = type === "direct_intake" ? sourcePayload : { applicant_name: payload.applicant_name, contact: payload.contact };
      db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(caseId, type, type, sha256(value), JSON.stringify({ source: "iSAFE Direct", captured_at: at }), at, uid("evidence"), payload.applicant_name, 1, "headquarter", "project_lifecycle_plus_7_years", 0, "INTAKE_pending", SCHEMA_VERSION, SCHEMA_VERSION, `${directIntakeId}:${type}`, ctx.trace_id);
    }
    const createdEvent = emitEvent("ProjectCreated", ctx, { project_id: projectId, isafe_case_id: isafeCaseId, direct_intake_id: directIntakeId, intake_channel: "isafe_direct" });
    emitEvent("ISAFECaseCreated", ctx, { project_id: projectId, isafe_case_id: isafeCaseId, direct_intake_id: directIntakeId, intake_channel: "isafe_direct" }, createdEvent.event_id);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  return { created: true, case: getCase(isafeCaseId), direct_intake: { direct_intake_id: directIntakeId, project_id: projectId, isafe_case_id: isafeCaseId } };
}

function registerEvidence(id, payload, ctx) {
  const row = getCaseRow(id); if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
  if (!payload.evidence_type) fail("evidence_type is required.");
  const at = now(); const evidenceId = uid("evidence"); const digest = payload.sha256 || sha256(payload.content ?? payload.metadata ?? payload.object_ref ?? payload.evidence_type);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO evidence (case_id,evidence_type,label,sha256,metadata,created_at,evidence_id,created_by,version,permission_scope,retention_policy,legal_hold,step_key,rule_version,schema_version,object_ref,trace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(row.id, payload.evidence_type, payload.label || payload.evidence_type, digest, JSON.stringify(payload.metadata || {}), at, evidenceId, payload.created_by || "local-admin", payload.version || 1, payload.permission_scope || "case_participants", payload.retention_policy || "project_lifecycle_plus_7_years", payload.legal_hold ? 1 : 0, payload.step_key || row.current_stage, payload.rule_version || SCHEMA_VERSION, SCHEMA_VERSION, payload.object_ref || `inline://${evidenceId}`, ctx.trace_id);
    db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)").run(row.id, "evidence.registered", payload.created_by || "local-admin", evidenceId, ctx.trace_id, at);
    emitEvent("EvidenceRegistered", { ...ctx, correlation_id: row.correlation_id }, { evidence_id: evidenceId, isafe_case_id: row.isafe_case_id, sha256: digest, step_key: payload.step_key || row.current_stage });
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  return getCase(row.isafe_case_id);
}

function startGovernance(id, payload, ctx) {
  const row = getCaseRow(id); if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
  if (row.current_stage !== "INTAKE_pending") fail("Case is not awaiting intake approval.", "INVALID_STATE_TRANSITION", 409, { current_stage: row.current_stage });
  if (!stateMachine.waiver_authorities.includes(payload.actor_role)) fail("Governance start requires headquarter or governance_admin authority.", "AUTHORITY_REQUIRED", 403);
  const expected = Number(payload.expected_version); if (!Number.isInteger(expected)) fail("expected_version is required.");
  if ((row.version || 1) !== expected) fail("Case version conflict.", "VERSION_CONFLICT", 409, { expected_version: expected, actual_version: row.version || 1 });
  const at = now();
  const source = parseJson(row.source_payload);
  const firstStage = source.case_mode === "construction_only" ? "C1_construction_preparation" : "D1_design_preparation";
  const firstGate = firstStage.startsWith("C") ? "C1_pending" : "D1_pending";
  db.exec("BEGIN IMMEDIATE");
  try {
    const changed = db.prepare("UPDATE cases SET status='active',current_stage=?,gate_status=?,version=?,state_contract_version=?,schema_version=?,updated_at=? WHERE id=? AND version=?")
      .run(firstStage, firstGate, expected + 1, SCHEMA_VERSION, SCHEMA_VERSION, at, row.id, expected);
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
  const row = getCaseRow(id); if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
  if (!OUTCOMES.has(payload.outcome)) fail("outcome must be Passed, Failed, Conditional, or Waived.");
  const stage = STAGE_BY_KEY.get(row.current_stage);
  if (!stage) fail("Current state is not an evaluable governance stage.", "INVALID_STATE_TRANSITION", 409, { current_stage: row.current_stage });
  if (!payload.actor_role) fail("actor_role is required.", "AUTHORITY_REQUIRED", 403);
  const expected = Number(payload.expected_version); if (!Number.isInteger(expected)) fail("expected_version is required.");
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
  const index = STEPS.indexOf(row.current_stage); const advances = stateMachine.advance_outcomes.includes(payload.outcome);
  if (advances) legacyParity.assertStageReady(row);
  const source = parseJson(row.source_payload);
  const modeCompletesAtD5 = source.case_mode === "design_only" && row.current_stage === "D5_construction_detail_agreements";
  const nextStage = advances ? (modeCompletesAtD5 || index >= STEPS.length - 1 ? "CLOSED" : STEPS[index + 1]) : row.current_stage;
  const nextVersion = expected + 1; const gateStatus = `${stage.code}_${payload.outcome.toLowerCase()}`; const at = now(); const decisionId = uid("gate");
  db.exec("BEGIN IMMEDIATE");
  try {
    const changed = db.prepare("UPDATE cases SET current_stage=?,gate_status=?,status=?,version=?,state_contract_version=?,schema_version=?,updated_at=? WHERE id=? AND version=?")
      .run(nextStage, gateStatus, nextStage === "CLOSED" ? "closed" : row.status, nextVersion, SCHEMA_VERSION, SCHEMA_VERSION, at, row.id, expected);
    if (!changed.changes) fail("Case version conflict.", "VERSION_CONFLICT", 409);
    db.prepare("INSERT INTO gate_states (case_id,stage,gate_status,actor,detail,trace_id,created_at,gate_decision_id,outcome,reason,rule_version,before_version,after_version,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(row.id, row.current_stage, gateStatus, payload.actor || "local-admin", payload.detail || JSON.stringify({ missing_evidence: missingEvidence, waiver: payload.waiver || null }), ctx.trace_id, at, decisionId, payload.outcome, payload.reason || payload.waiver?.reason || "", payload.rule_version || SCHEMA_VERSION, expected, nextVersion, ctx.idempotency_key);
    db.prepare("INSERT INTO audit_logs (case_id,action,actor,detail,trace_id,created_at) VALUES (?,?,?,?,?,?)").run(row.id, "gate.evaluated", payload.actor || "local-admin", `${row.current_stage}:${payload.outcome}`, ctx.trace_id, at);
    emitEvent("GateEvaluated", { ...ctx, correlation_id: row.correlation_id }, { gate_decision_id: decisionId, isafe_case_id: row.isafe_case_id, stage: row.current_stage, stage_code: stage.code, outcome: payload.outcome, missing_evidence: missingEvidence, before_version: expected, after_version: nextVersion });
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  return getCase(row.isafe_case_id);
}

function evaluatePaymentEligibility(id, payload, ctx) {
  const row = getCaseRow(id); if (!row) fail("Case not found.", "CASE_NOT_FOUND", 404);
  for (const field of stateMachine.payment_policy.required_fields) {
    if (payload[field] === undefined || payload[field] === null || payload[field] === "") fail(`${field} is required.`, "PAYMENT_MILESTONE_INCOMPLETE");
  }
  if (!Array.isArray(payload.evidence_refs) || !payload.evidence_refs.length) fail("evidence_refs must be a non-empty array.", "PAYMENT_MILESTONE_INCOMPLETE");
  const decision = db.prepare("SELECT gate_decision_id,stage,outcome FROM gate_states WHERE case_id=? AND gate_decision_id=?").get(row.id, payload.gate_decision_id);
  if (!decision || !stateMachine.advance_outcomes.includes(decision.outcome)) fail("A Passed or authorized Waived gate decision is required.", "PAYMENT_GATE_NOT_SATISFIED", 409);
  const knownEvidence = new Set(db.prepare("SELECT evidence_id FROM evidence WHERE case_id=?").all(row.id).map((item) => item.evidence_id));
  const missingRefs = payload.evidence_refs.filter((ref) => !knownEvidence.has(ref));
  if (missingRefs.length) fail("Payment evidence references are not registered.", "PAYMENT_EVIDENCE_MISSING", 409, { missing_evidence_refs: missingRefs });
  const at = now(); const eligibilityId = uid("eligibility"); const stageCode = decision.stage.split("_")[0];
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO payment_eligibilities (case_id,gate_stage,status,reason,created_at,updated_at,eligibility_id,milestone_id,contract_baseline_ref,gate_decision_id,evidence_refs,confirmed_by,effective_at,expires_at,schema_version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(case_id,gate_stage) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated_at=excluded.updated_at,eligibility_id=excluded.eligibility_id,milestone_id=excluded.milestone_id,contract_baseline_ref=excluded.contract_baseline_ref,gate_decision_id=excluded.gate_decision_id,evidence_refs=excluded.evidence_refs,confirmed_by=excluded.confirmed_by,effective_at=excluded.effective_at,expires_at=excluded.expires_at,schema_version=excluded.schema_version")
      .run(row.id, stageCode, "eligible", payload.reason, at, at, eligibilityId, payload.milestone_id, payload.contract_baseline_ref, payload.gate_decision_id, JSON.stringify(payload.evidence_refs), payload.confirmed_by, payload.effective_at || at, payload.expires_at || null, SCHEMA_VERSION);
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
    schema: "TIGI.PGP/20260722_R5_2", schema_version: SCHEMA_VERSION, generated_at: now(),
    reviewer_note: "Reviewer-ready governance passport generated from the R5.2 state contract, evidence, timeline, audit, gate, and link registry records.",
    identifiers: { tenant_id: caseData.tenant_id, organization_id: caseData.organization_id, journey_id: caseData.journey_id, stylematch_project_id: caseData.stylematch_project_id, project_id: caseData.project_id, isafe_case_id: caseData.isafe_case_id, handover_id: caseData.handover_id, trace_id: caseData.trace_id, correlation_id: caseData.correlation_id },
    case_master: { case_code: caseData.source_case_code, title: caseData.title, status: caseData.status, current_stage: caseData.current_stage, gate_status: caseData.gate_status, version: caseData.version, stage_status: parseJson(caseData.stage_status, caseData.stage_status) },
    governance_nodes: caseData.governance_steps, evidence_register: caseData.evidence,
    evidence_summary: caseData.evidence_summary, payment_eligibilities: caseData.payment_eligibilities,
    legacy_functional_parity: {
      contract_version: parity.contract_version,
      checklist_summary: parity.checklist_summary,
      contract_baseline: parity.baseline,
      payment_milestones: parity.milestones,
      receipts: parity.receipts,
      change_orders: parity.change_orders,
      messages: parity.messages,
    },
    timeline: caseData.timeline, audit_logs: caseData.audit_logs,
    integrity: { algorithm: "SHA-256", canonical_payload_hash: sha256({ ids: caseData.isafe_case_id, evidence: caseData.evidence.map((e) => e.sha256), version: caseData.version }) },
  };
}

function buildSdxlWorkflow({ prompt, negativePrompt, seed, width, height, filenamePrefix, sourceImage, denoise = 0.72 }) {
  const latentInput = sourceImage ? ["12", 0] : ["5", 0];
  return {
    "3": { class_type: "KSampler", inputs: { seed, steps: 24, cfg: 7, sampler_name: "euler", scheduler: "normal", denoise: sourceImage ? denoise : 1, model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: latentInput } },
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: COMFYUI_CHECKPOINT } },
    "5": { class_type: "EmptyLatentImage", inputs: { width, height, batch_size: 1 } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: prompt, clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: negativePrompt, clip: ["4", 1] } },
    "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    "9": { class_type: "SaveImage", inputs: { filename_prefix: filenamePrefix, images: ["8", 0] } },
    ...(sourceImage ? {
      "10": { class_type: "LoadImage", inputs: { image: sourceImage } },
      "11": { class_type: "ImageScale", inputs: { image: ["10", 0], upscale_method: "lanczos", width, height, crop: "center" } },
      "12": { class_type: "VAEEncode", inputs: { pixels: ["11", 0], vae: ["4", 2] } },
    } : {}),
  };
}

function hydrateWorkflowTemplate(value, replacements) {
  if (Array.isArray(value)) return value.map((item) => hydrateWorkflowTemplate(item, replacements));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hydrateWorkflowTemplate(item, replacements)]));
  return typeof value === "string" && Object.hasOwn(replacements, value) ? replacements[value] : value;
}

function buildPanoramaWorkflow({ prompt, negativePrompt, seed, filenamePrefix, sourceImage, conceptOnly = false }) {
  const workflow = hydrateWorkflowTemplate(panoramaWorkflowTemplate, {
    "{{seed}}": seed,
    "{{checkpoint}}": COMFYUI_CHECKPOINT,
    "{{prompt}}": `${prompt} Preserve all unmasked geometry. Fill only masked unknown regions and polar gaps, blending seams continuously across the left/right ERP boundary.`,
    "{{negative_prompt}}": `${negativePrompt}, changed room layout, changed doors, changed windows, duplicated objects, visible seams, broken panorama boundary`,
    "{{filename_prefix}}": filenamePrefix,
    "{{source_image}}": sourceImage,
  });
  if (conceptOnly) workflow["3"].inputs.denoise = 1;
  return workflow;
}

async function materializeImageSource(sourceUrl, outputBase) {
  if (!sourceUrl || (!sourceUrl.startsWith("data:image/") && !/^https?:\/\//.test(sourceUrl))) throw new Error("Unsupported panorama source URL.");
  const response = await fetch(sourceUrl);
  if (!response.ok) throw new Error(`Panorama source could not be read (${response.status}).`);
  const contentType = response.headers.get("content-type") || "";
  const extension = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
  const path = `${outputBase}.${extension}`;
  writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  return path;
}

async function uploadComfyFile(path, filename) {
  const bytes = readFileSync(path);
  const form = new FormData();
  form.append("image", new Blob([bytes], { type: "image/png" }), filename);
  form.append("type", "input");
  form.append("overwrite", "true");
  const response = await fetch(`${COMFYUI_URL}/upload/image`, { method: "POST", body: form });
  if (!response.ok) throw new Error(`ComfyUI panorama upload failed (${response.status}).`);
  const uploaded = await response.json();
  return uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name;
}

async function preparePanoramaInput(payload, aiTaskId, width, height) {
  const capture = payload.source_content?.panorama_capture;
  const ordered = Array.isArray(capture?.ordered_sources) ? capture.ordered_sources : [];
  const expected = ["front", "right", "back", "left"];
  const concept = capture?.input_mode === "concept_direction_completion";
  const completion = concept || capture?.input_mode === "partial_direction_completion";
  if (completion) {
    try { validateDirectionCompletion(capture); } catch (error) { fail(error.message, "DIRECTION_COMPLETION_INVALID", 400); }
    if (concept && !CONCEPT_PANORAMA_VERIFIED) fail("零照片環景 Provider 尚未通過真實 ERP 品質驗收", "CONCEPT_PANORAMA_NOT_VERIFIED", 503);
  } else if (capture?.input_mode !== "four_direction_photos" || ordered.length !== 4 || expected.some((direction, index) => ordered[index]?.id !== direction || !ordered[index]?.media_url)) {
    fail("Panorama generation requires four ordered sources: front, right, back, left.", "PANORAMA_FOUR_DIRECTION_SOURCES_REQUIRED", 400, { expected_order: expected });
  }
  if (width !== height * 2) fail("Panorama output must use an exact 2:1 ratio.", "PANORAMA_RATIO_INVALID", 400, { width, height });
  if (new Set(ordered.map((entry) => entry.media_url)).size !== ordered.length) fail("Each direction must use a different source photo.", "PANORAMA_DUPLICATE_SOURCE", 400);

  const taskDir = join(dataDir, "panorama-tasks", aiTaskId);
  mkdirSync(taskDir, { recursive: true });
  const inputPaths = {};
  for (const direction of expected) {
    const entry = ordered.find((item) => item.id === direction);
    if (!entry && completion) continue;
    inputPaths[direction] = await materializeImageSource(entry.media_url, join(taskDir, direction));
  }
  const outputPath = join(taskDir, "erp-draft.png");
  const maskPath = join(taskDir, "erp-mask.png");
  const manifestPath = join(taskDir, "manifest.json");
  const script = join(root, "scripts", "four_direction_to_erp.py");
  const args = [script,
    ...Object.entries(inputPaths).flatMap(([direction, path]) => [`--${direction}`, path]),
    ...(completion ? ["--allow-partial"] : []),
    ...(concept ? ["--concept-only"] : []),
    "--output", outputPath, "--mask-output", maskPath, "--manifest-output", manifestPath,
    "--width", String(width), "--height", String(height), "--hfov", String(Number(capture.horizontal_fov_degrees) || 100),
  ];
  const result = spawnSync(COMFYUI_PYTHON, args, { cwd: root, encoding: "utf8", timeout: 120000, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr || "Panorama projection failed.");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const sourceImage = await uploadComfyFile(outputPath, `${aiTaskId}-erp-draft.png`);
  return { sourceImage, manifest };
}

async function uploadComfySource(sourceUrl, aiTaskId) {
  if (!sourceUrl || (!sourceUrl.startsWith("data:image/") && !/^https?:\/\//.test(sourceUrl))) return null;
  const sourceResponse = await fetch(sourceUrl);
  if (!sourceResponse.ok) throw new Error(`Source image could not be read (${sourceResponse.status}).`);
  const blob = await sourceResponse.blob();
  const extension = blob.type.includes("png") ? "png" : "jpg";
  const filename = `${aiTaskId}-source.${extension}`;
  const form = new FormData();
  form.append("image", blob, filename);
  form.append("type", "input");
  form.append("overwrite", "true");
  const response = await fetch(`${COMFYUI_URL}/upload/image`, { method: "POST", body: form });
  if (!response.ok) throw new Error(`ComfyUI source upload failed (${response.status}).`);
  const uploaded = await response.json();
  return uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name;
}

function isStyleTestAiPayload(payload = {}) {
  if (!payload || typeof payload !== "object") return false;
  const sourcePage = payload.source_page ? String(payload.source_page).trim() : null;
  const taskScope = payload.task_scope ? String(payload.task_scope).trim() : null;
  if (sourcePage !== "style_test" && taskScope !== "style_test") return false;
  if (sourcePage && sourcePage !== "style_test") return false;
  if (taskScope && taskScope !== "style_test") return false;
  if (payload.output_type === "equirectangular_2_1") return false;
  if (Array.isArray(payload.source_media_urls) && payload.source_media_urls.some(Boolean)) return false;
  if (payload.stylematch_project_id || payload.case_code) return false;
  if (payload.operation?.derived_direction_task_id) return false;
  return true;
}

function isAnonymousStyleTestTaskRow(row) {
  if (!row || row.user_id !== "anonymous_style_test") return false;
  const op = parseJson(row.operation_metadata, {});
  return op.task_scope === "style_test" || op.source_page === "style_test";
}

function getAnonymousStyleTestTaskForRead(req, url) {
  if (!ALLOW_ANON_STYLETEST_AI || req.method !== "GET" || req.authUser || req.oidcClaims) return null;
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

function serializeImageTask(row) {
  const { capability_token: _cap, ...rest } = row;
  return {
    ...rest,
    quality_report: row.quality_report ? JSON.parse(row.quality_report) : null,
    operation: row.operation_metadata ? JSON.parse(row.operation_metadata) : null,
    provider_metadata: row.provider_metadata ? JSON.parse(row.provider_metadata) : null,
    image_url: row.status === "completed" ? `http://${HOST}:${PORT}/api/v1/ai/image-tasks/${row.ai_task_id}/image` : null,
    human_review_required: true,
    advisory_only: true,
    output_label: "AI 設計建議草案，非施工圖或正式決策",
  };
}

async function resolveSourceMediaEntry(sourceUrl, { allowPdf = false } = {}) {
  const raw = String(sourceUrl || "").trim();
  if (!raw) return null;
  // Opt-in (floor-plan Vertex tasks only): PDF page 1 -> PNG via pdftoppm. Every other caller still rejects PDFs.
  const pdfMatch = allowPdf ? raw.match(/^data:application\/(?:x-)?pdf(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/i) : null;
  if (pdfMatch) {
    const pdfBytes = Buffer.from(pdfMatch[1], "base64");
    const rendered = renderPdfFirstPageToPng(pdfBytes, { dpi: 200 });
    try { rmSync(rendered.dir, { recursive: true, force: true }); } catch { /* best-effort scratch cleanup */ }
    return { bytes: rendered.bytes, mimeType: "image/png", dataUrl: null, sourceRef: "inline_pdf_page1", sourceKind: "pdf" };
  }
  const dataMatch = raw.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (dataMatch) {
    const mimeType = dataMatch[1].toLowerCase() === "image/jpg" ? "image/jpeg" : dataMatch[1].toLowerCase();
    const bytes = Buffer.from(dataMatch[2], "base64");
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error("Source image data URL size out of range.");
    return { bytes, mimeType, dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`, sourceRef: "inline_data_url" };
  }
  const taskImgMatch = raw.match(/\/api\/v1\/ai\/image-tasks\/([^/?#]+)\/image/);
  if (taskImgMatch) {
    const srcTask = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(decodeURIComponent(taskImgMatch[1]));
    if (srcTask && srcTask.status === "completed") {
      const output = await readImageTaskOutput(srcTask);
      const mimeType = output.contentType || "image/png";
      return { bytes: output.bytes, mimeType, dataUrl: `data:${mimeType};base64,${output.bytes.toString("base64")}`, sourceRef: `ai_task:${srcTask.ai_task_id}` };
    }
  }
  const videoImgMatch = raw.match(/\/api\/v1\/stylematch\/videomcp\/renders\/([^/?#]+)\/(before|after)/);
  if (videoImgMatch) {
    const renderRow = db.prepare("SELECT * FROM stylematch_video_render_jobs WHERE render_id=?").get(decodeURIComponent(videoImgMatch[1]));
    if (renderRow) {
      const filePath = videoImgMatch[2] === "before" ? renderRow.normalized_image_path : renderRow.output_path;
      if (filePath && existsSync(filePath)) {
        const bytes = readFileSync(filePath);
        return { bytes, mimeType: "image/png", dataUrl: `data:image/png;base64,${bytes.toString("base64")}`, sourceRef: `videomcp:${renderRow.render_id}` };
      }
    }
  }
  const cleanRel = raw.split("?")[0].replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "");
  if (cleanRel.startsWith("home-showcase/") || cleanRel.startsWith("style-reference-db/")) {
    for (const baseDir of [join(root, "..", "public"), join(root, "..", "dist")]) {
      const candidate = join(baseDir, decodeURIComponent(cleanRel));
      if (candidate.startsWith(baseDir) && existsSync(candidate)) {
        const bytes = readFileSync(candidate);
        const mimeType = candidate.endsWith(".png") ? "image/png" : candidate.endsWith(".webp") ? "image/webp" : "image/jpeg";
        return { bytes, mimeType, dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`, sourceRef: `static:${cleanRel}` };
      }
    }
  }
  if (/^https?:\/\//.test(raw)) {
    const response = await fetch(raw, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Source media fetch failed (${response.status}).`);
    const contentType = response.headers.get("content-type") || "image/png";
    if (allowPdf && contentType.includes("pdf")) {
      const rendered = renderPdfFirstPageToPng(Buffer.from(await response.arrayBuffer()), { dpi: 200 });
      try { rmSync(rendered.dir, { recursive: true, force: true }); } catch { /* best-effort scratch cleanup */ }
      return { bytes: rendered.bytes, mimeType: "image/png", dataUrl: null, sourceRef: raw, sourceKind: "pdf" };
    }
    if (!contentType.startsWith("image/")) throw new Error(`Unsupported source media type: ${contentType}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const mimeType = contentType.split(";")[0].trim();
    return { bytes, mimeType, dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`, sourceRef: raw };
  }
  return null;
}

async function prepareVgpuPanoramaSources(payload, aiTaskId, targetWidth, targetHeight) {
  const capture = payload.source_content?.panorama_capture;
  if (!capture) return null;
  const ordered = Array.isArray(capture.ordered_sources) ? capture.ordered_sources : [];
  const expected = ["front", "right", "back", "left"];
  const concept = capture.input_mode === "concept_direction_completion";
  const completion = concept || capture.input_mode === "partial_direction_completion";
  if (completion) {
    try { validateDirectionCompletion(capture); } catch (error) { fail(error.message, "DIRECTION_COMPLETION_INVALID", 400); }
  } else if (capture.input_mode === "four_direction_photos") {
    if (ordered.length !== 4 || expected.some((d, idx) => ordered[idx]?.id !== d || !ordered[idx]?.media_url)) {
      fail("Panorama generation requires four ordered sources: front, right, back, left.", "PANORAMA_FOUR_DIRECTION_SOURCES_REQUIRED", 400, { expected_order: expected });
    }
    if (new Set(ordered.map((entry) => entry.media_url)).size !== ordered.length) {
      fail("Each direction must use a different source photo.", "PANORAMA_DUPLICATE_SOURCE", 400);
    }
  } else {
    return null;
  }

  const taskDir = join(dataDir, "panorama-tasks", aiTaskId);
  mkdirSync(taskDir, { recursive: true });
  const inputPaths = {};
  for (const direction of expected) {
    const entry = ordered.find((item) => item.id === direction);
    if (!entry) continue;
    const resolved = await resolveSourceMediaEntry(entry.media_url);
    if (resolved) {
      const ext = resolved.mimeType.includes("png") ? "png" : resolved.mimeType.includes("webp") ? "webp" : "jpg";
      const filePath = join(taskDir, `${direction}.${ext}`);
      writeFileSync(filePath, resolved.bytes);
      inputPaths[direction] = filePath;
    }
  }
  if (!Object.keys(inputPaths).length && !concept) return null;
  const erpDraftPath = join(taskDir, "erp-draft.png");
  const maskPath = join(taskDir, "erp-mask.png");
  const validMaskPath = join(taskDir, "erp-valid-mask.png");
  const manifestPath = join(taskDir, "manifest.json");
  const script = join(root, "scripts", "four_direction_to_erp.py");
  const args = [
    script,
    ...Object.entries(inputPaths).flatMap(([direction, p]) => [`--${direction}`, p]),
    ...(completion ? ["--allow-partial"] : []),
    ...(concept ? ["--concept-only"] : []),
    "--output", erpDraftPath,
    "--mask-output", maskPath,
    "--valid-mask-output", validMaskPath,
    "--manifest-output", manifestPath,
    "--width", String(targetWidth),
    "--height", String(targetHeight),
    "--hfov", String(Number(capture.horizontal_fov_degrees) || 100),
  ];
  const pyRes = spawnSync(COMFYUI_PYTHON, args, { cwd: root, encoding: "utf8", timeout: 120000, windowsHide: true });
  if (pyRes.error || pyRes.status !== 0 || !existsSync(manifestPath)) {
    return { taskDir, erpDraftPath: null, maskPath: null, validMaskPath: null, manifest: { workflow_version: completion ? (concept ? "stylematch-concept-room-v1" : "stylematch-partial-room-completion-v1") : PANORAMA_WORKFLOW_VERSION, concept_only: concept } };
  }
  return {
    taskDir,
    erpDraftPath: existsSync(erpDraftPath) ? erpDraftPath : null,
    maskPath: existsSync(maskPath) ? maskPath : null,
    validMaskPath: existsSync(validMaskPath) ? validMaskPath : null,
    manifest: JSON.parse(readFileSync(manifestPath, "utf8")),
  };
}

function runPano360Python(args) {
  const res = spawnSync(COMFYUI_PYTHON, [PANO360_CUBEMAP_PYTHON_SCRIPT, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
    windowsHide: true,
  });
  if (res.error || res.status !== 0) {
    throw Object.assign(
      new Error(`pano360_polar_cubemap failed: ${res.error?.message || res.stderr || "unknown error"}`),
      { code: "PANO360_GEOMETRY_FAILED" },
    );
  }
  const lines = String(res.stdout || "").trim().split("\n").filter(Boolean);
  return lines.length ? JSON.parse(lines[lines.length - 1]) : {};
}

function buildPano360PolePrompts({ userPrompt, baseNegativePrompt }) {
  const styleContext = String(userPrompt || "").trim();
  const baseNeg = String(baseNegativePrompt || "").trim();
  const prefix = styleContext ? `${styleContext}, ` : "";
  return {
    zenithPrompt: `${prefix}seamless flat architectural ceiling viewed from straight below, continuous plaster or wood ceiling matching surrounding perimeter walls, subtle recessed lighting, no walls, no furniture, no windows, no plants, no radial seams`,
    zenithNegative: `${baseNeg ? `${baseNeg}, ` : ""}walls, furniture, windows, plants, radial seams, floor, sofa, bed, table, chair, distortion`,
    nadirPrompt: `${prefix}seamless architectural floor viewed from straight above, continuous matching hardwood, stone tile or clean rug continuing from surrounding perimeter edges, no extra sofas, no beds, no tables, no chairs, no radial seams`,
    nadirNegative: `${baseNeg ? `${baseNeg}, ` : ""}ceiling, chandelier, recessed lights, extra sofas, beds, tables, chairs, radial seams, walls, distortion`,
  };
}

async function runPano360CubemapPolesPipeline({
  panoPrep,
  payload,
  panoPrompts,
  targetWidth,
  targetHeight,
  samplerName,
  scheduler,
  growMaskBy,
  videoCtx,
  videoAuth,
  aiTaskId,
}) {
  const taskDir = panoPrep.taskDir;
  const rolledPath = join(taskDir, "erp-rolled.png");
  const rolledMaskPath = join(taskDir, "erp-rolled-mask.png");
  const rollManifestPath = join(taskDir, "roll-manifest.json");
  const rollMeta = runPano360Python([
    "prepare-horizontal-roll",
    "--erp", panoPrep.erpDraftPath,
    "--seam-mask", panoPrep.maskPath,
    ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
    "--output", rolledPath,
    "--mask-output", rolledMaskPath,
    "--manifest-output", rollManifestPath,
  ]);

  const baseSeed = Number.isSafeInteger(payload.seed) ? payload.seed : undefined;
  const stage1Steps = 28;
  const stage1Cfg = 6.5;
  const stage1Grow = Number.isInteger(Number(growMaskBy)) ? Number(growMaskBy) : 12;
  const stage1Rendered = await runVideoMcpImageRender({
    createPayload: {
      mode: "sdxl_inpaint",
      raw_prompt: true,
      reference_image: `data:image/png;base64,${readFileSync(rolledPath).toString("base64")}`,
      mask_image: `data:image/png;base64,${readFileSync(rolledMaskPath).toString("base64")}`,
      allow_mask_resize: false,
      grow_mask_by: stage1Grow,
      target_width: targetWidth,
      target_height: targetHeight,
      free_text: panoPrompts.prompt,
      negative_prompt: panoPrompts.negativePrompt,
      denoise: 1.0,
      steps: stage1Steps,
      cfg: stage1Cfg,
      sampler_name: samplerName,
      scheduler,
      render: { steps: stage1Steps, cfg: stage1Cfg, sampler_name: samplerName, scheduler, grow_mask_by: stage1Grow },
      seed: baseSeed,
      project_id: payload.stylematch_project_id || null,
    },
    videoCtx,
    videoAuth,
    aiTaskId,
    execTimeoutSeconds: payload.exec_timeout_seconds,
  });
  if (!stage1Rendered.ok) {
    throw Object.assign(new Error(`${SDXL_INPAINT_BACKEND} stage 1 returned low_change`), {
      code: "VGPUMCP_PANORAMA_LOW_CHANGE",
      details: {
        job_id: stage1Rendered.createdRender?.videomcp_job_id || null,
        render_id: stage1Rendered.createdRender?.render_id || null,
        createdRender: stage1Rendered.createdRender || null,
      },
    });
  }

  const stage1OutPath = join(taskDir, "erp-stage1-inpainted.png");
  writeFileSync(stage1OutPath, stage1Rendered.imgOut.bytes);

  const unrolledPath = join(taskDir, "erp-unrolled.png");
  const knownMaskPath = join(taskDir, "erp-known-mask.png");
  const zenithFacePath = join(taskDir, "zenith-face.png");
  const zenithMaskPath = join(taskDir, "zenith-mask.png");
  const nadirFacePath = join(taskDir, "nadir-face.png");
  const nadirMaskPath = join(taskDir, "nadir-mask.png");
  const polesManifestPath = join(taskDir, "poles-manifest.json");
  const polesManifest = runPano360Python([
    "unroll-and-extract-poles",
    "--inpainted-erp", stage1OutPath,
    "--draft-erp", panoPrep.erpDraftPath,
    "--seam-mask", panoPrep.maskPath,
    ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
    "--rolled-mask", rolledMaskPath,
    "--unrolled-output", unrolledPath,
    "--known-mask-output", knownMaskPath,
    "--zenith-face", zenithFacePath,
    "--zenith-mask", zenithMaskPath,
    "--nadir-face", nadirFacePath,
    "--nadir-mask", nadirMaskPath,
    "--manifest-output", polesManifestPath,
    "--face-size", "1024",
    "--face-fov", "124",
  ]);

  const polePrompts = buildPano360PolePrompts({
    userPrompt: payload.prompt,
    baseNegativePrompt: panoPrompts.negativePrompt,
  });
  const poleSteps = 26;
  const poleCfg = 6.5;
  const poleSize = 1024;
  const canInpaintZenith = Number(polesManifest.zenith_mask_coverage_ratio) >= 0.01 && Number(polesManifest.zenith_mask_coverage_ratio) <= 0.99;
  const canInpaintNadir = Number(polesManifest.nadir_mask_coverage_ratio) >= 0.01 && Number(polesManifest.nadir_mask_coverage_ratio) <= 0.99;

  let poleAborted = false;
  const runPoleRender = async ({ facePath, maskPath, prompt, negPrompt, seedOffset, delayMs }) => {
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    if (poleAborted) {
      throw Object.assign(new Error("Parallel pole render aborted after sibling failure."), { code: "PANO360_POLE_ABORTED" });
    }
    const rendered = await runVideoMcpImageRender({
      createPayload: {
        mode: "sdxl_inpaint",
        raw_prompt: true,
        reference_image: `data:image/png;base64,${readFileSync(facePath).toString("base64")}`,
        mask_image: `data:image/png;base64,${readFileSync(maskPath).toString("base64")}`,
        allow_mask_resize: false,
        grow_mask_by: stage1Grow,
        target_width: poleSize,
        target_height: poleSize,
        free_text: prompt,
        negative_prompt: negPrompt,
        denoise: 1.0,
        steps: poleSteps,
        cfg: poleCfg,
        sampler_name: samplerName,
        scheduler,
        render: { steps: poleSteps, cfg: poleCfg, sampler_name: samplerName, scheduler, grow_mask_by: stage1Grow },
        seed: baseSeed !== undefined ? baseSeed + seedOffset : undefined,
        project_id: payload.stylematch_project_id || null,
      },
      videoCtx,
      videoAuth,
      aiTaskId,
      execTimeoutSeconds: payload.exec_timeout_seconds,
    });
    if (!rendered.ok) {
      throw Object.assign(new Error(`${SDXL_INPAINT_BACKEND} pole pass returned low_change`), {
        code: "VGPUMCP_PANORAMA_LOW_CHANGE",
        details: {
          job_id: rendered.createdRender?.videomcp_job_id || null,
          render_id: rendered.createdRender?.render_id || null,
          createdRender: rendered.createdRender || null,
        },
      });
    }
    return rendered;
  };

  const zenithPromise = canInpaintZenith
    ? runPoleRender({ facePath: zenithFacePath, maskPath: zenithMaskPath, prompt: polePrompts.zenithPrompt, negPrompt: polePrompts.zenithNegative, seedOffset: 1, delayMs: 0 })
      .catch((err) => { poleAborted = true; throw err; })
    : Promise.resolve(null);
  const nadirPromise = canInpaintNadir
    ? runPoleRender({ facePath: nadirFacePath, maskPath: nadirMaskPath, prompt: polePrompts.nadirPrompt, negPrompt: polePrompts.nadirNegative, seedOffset: 2, delayMs: canInpaintZenith ? PANO360_POLE_STAGGER_MS : 0 })
      .catch((err) => { poleAborted = true; throw err; })
    : Promise.resolve(null);

  const [zenithRendered, nadirRendered] = await Promise.all([zenithPromise, nadirPromise]);

  const zenithAfterPath = join(taskDir, "zenith-after.png");
  const nadirAfterPath = join(taskDir, "nadir-after.png");
  writeFileSync(zenithAfterPath, zenithRendered ? zenithRendered.imgOut.bytes : readFileSync(zenithFacePath));
  writeFileSync(nadirAfterPath, nadirRendered ? nadirRendered.imgOut.bytes : readFileSync(nadirFacePath));

  const finalPanoPath = join(taskDir, "final-erp.png");
  const metricsPath = join(taskDir, "compose-metrics.json");
  const metrics = runPano360Python([
    "compose-poles",
    "--unrolled-erp", unrolledPath,
    "--zenith-after", zenithAfterPath,
    "--nadir-after", nadirAfterPath,
    "--known-mask", knownMaskPath,
    ...(panoPrep.validMaskPath ? ["--valid-mask", panoPrep.validMaskPath] : []),
    "--seam-mask", panoPrep.maskPath,
    "--draft-erp", panoPrep.erpDraftPath,
    "--output", finalPanoPath,
    "--metrics-output", metricsPath,
    "--face-fov", "124",
  ]);

  return {
    bytes: readFileSync(finalPanoPath),
    metrics,
    rollMeta,
    polesManifest,
    stage1Rendered,
    zenithRendered,
    nadirRendered,
  };
}

const VGPUMCP_PRE_S1_FALLBACK_CODES = new Set([
  "VIDEO_RUN_DISABLED",
  "VIDEOMCP_UNAVAILABLE",
  "VGPU_ACCOUNT_BLOCKED",
  "VIDEOMCP_REFUSED",
  "VMCP_ACCOUNT_COOLDOWN_ACTIVE",
  "VMCP_ACCOUNT_COOLDOWN",
  "VMCP_QUOTA_EXCEEDED",
  "VMCP_INSUFFICIENT_CREDITS",
  "VMCP_ACCOUNT_INVALID",
  "VIDEOMCP_PRE_S1_EXHAUSTED",
]);

export function selectVgpuSourceRoute(options = {}) {
  return selectVgpuSourceRouteHelper({
    ...options,
    origComfyParity: options.origComfyParity ?? ORIG_COMFY_PARITY,
    backends: options.backends || {
      inpaint: SDXL_INPAINT_BACKEND,
      img2img: SDXL_IMG2IMG_BACKEND,
      ipadapter: SDXL_IPADAPTER_BACKEND,
      restyle: VIDEOMCP_BACKEND_NAME,
      txt2img: VGPUMCP_TXT2IMG_BACKEND,
    },
  });
}

function persistTaskBeforeSource(aiTaskId, bytes, mimeType = "image/png") {
  if (!Buffer.isBuffer(bytes) || !bytes.length) return {};
  const cloudDir = join(dataDir, "cloud-image-tasks");
  mkdirSync(cloudDir, { recursive: true });
  const ext = String(mimeType || "").toLowerCase().includes("png")
    ? "png"
    : String(mimeType || "").toLowerCase().includes("webp")
      ? "webp"
      : "jpg";
  const sourceFilename = `${aiTaskId}.source.${ext}`;
  writeFileSync(join(cloudDir, sourceFilename), bytes);
  return {
    source_filename: sourceFilename,
    source_sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function extractVideoRenderMeta(renderStat = {}, createdRender = {}) {
  const rotation = pickRotationInfo(
    renderStat?.backend?.data,
    renderStat?.backend?.data?.rotation,
    renderStat?.backend?.data?.result?.data,
    renderStat?.backend,
    renderStat,
  ) || null;
  const gpuHardwareRaw = rotation?.gpu_hardware
    ?? renderStat?.backend?.data?.gpu_hardware
    ?? renderStat?.backend?.data?.rotation?.gpu_hardware
    ?? renderStat?.backend?.data?.result?.data?.gpu_hardware
    ?? null;
  const warm = extractWarmReceiptFields(
    renderStat,
    renderStat?.backend?.data?.result?.data,
    renderStat?.backend?.data?.result,
    renderStat?.backend?.data,
    renderStat?.backend,
  );
  return {
    account: renderStat?.account || null,
    account_label: renderStat?.account_label || createdRender?.client_account || renderStat?.account || null,
    supplied_accounts: renderStat?.supplied_accounts || null,
    rotation,
    gpu_hardware: formatGpuHardware(gpuHardwareRaw),
    warm,
  };
}

async function runVideoMcpImageRender({ createPayload, videoCtx, videoAuth, aiTaskId, execTimeoutSeconds }) {
  let createdRender = null;
  try {
    createdRender = await videoMcp.create(createPayload, videoCtx, videoAuth);
    await videoMcp.authorizeAndRun(createdRender.render_id, videoCtx, videoAuth, { bypassDailyQuota: true, bypassTrialBudget: true });
    db.prepare("UPDATE ai_image_tasks SET status='running',prompt_id=?,updated_at=? WHERE ai_task_id=? AND status='queued'").run(createdRender.videomcp_job_id || createdRender.render_id, now(), aiTaskId);

    let renderStat = await videoMcp.status(createdRender.render_id, videoCtx, videoAuth);
    const pollDeadline = Date.now() + ((Number(execTimeoutSeconds) || 600) * 1000);
    while (!renderStat.final && ["running", "queued"].includes(renderStat.status) && Date.now() < pollDeadline) {
      await new Promise((r) => setTimeout(r, 1500));
      renderStat = await videoMcp.status(createdRender.render_id, videoCtx, videoAuth);
    }
    if (renderStat.status === "completed") {
      recordWarmSettlement(extractWarmReceiptFields(
        renderStat,
        renderStat?.backend?.data?.result?.data,
        renderStat?.backend?.data?.result,
        renderStat?.backend?.data,
        renderStat?.backend,
      ));
      const imgOut = videoMcp.readImage(createdRender.render_id, videoCtx, "after", videoAuth);
      return { ok: true, createdRender, renderStat, imgOut };
    }
    if (renderStat.status === "low_change") {
      return { ok: false, lowChange: true, createdRender, renderStat };
    }
    if (["running", "queued"].includes(renderStat.status)) {
      throw Object.assign(
        new Error(`vgpumcp render ${createdRender.videomcp_job_id || createdRender.render_id} timed out waiting for completion.`),
        {
          code: "VIDEOMCP_TIMEOUT",
          status: 504,
          details: { job_id: createdRender.videomcp_job_id, outcome_class: "indeterminate", createdRender },
        },
      );
    }
    const interpreted = renderStat.backend ? interpretVideoJobStatus(renderStat.backend) : null;
    const errCode = (interpreted?.code && interpreted.code !== "VMCP_OK" ? interpreted.code : null)
      || renderStat.receipt_code
      || renderStat.transport_error
      || (interpreted?.indeterminate || renderStat.status === "unknown" ? "VGPUMCP_JOB_INDETERMINATE" : "VGPUMCP_IMG2IMG_FAILED");
    const outcomeClass = (interpreted?.indeterminate || renderStat.status === "unknown")
      ? "indeterminate"
      : (interpreted?.outcome || renderStat.status);
    throw Object.assign(new Error(renderStat.message || interpreted?.message || `vgpumcp render ${outcomeClass} (${errCode})`), {
      code: errCode,
      details: {
        job_id: createdRender.videomcp_job_id,
        outcome_class: outcomeClass,
        outcome: interpreted?.outcome || null,
        phase: interpreted?.phase || null,
        teardown_code: interpreted?.teardownCode || null,
        createdRender,
      },
    });
  } catch (err) {
    if (err && typeof err === "object") {
      err.details = { ...(err.details || {}), createdRender };
    }
    throw err;
  }
}

const DISABLED_FLOORPLAN_MODES = new Set(["off", "disabled", "none", "false", "comfyui", "vgpumcp"]);
const VALID_FLOORPLAN_TOPDOWN_ENGINES = new Set(["comfy_harness", "vertex", "gemini_api", "auto"]);
const FLOORPLAN_LOCK_WORKFLOW_VERSION = "comfy-floorplan-object-lock-v1";

function resolveFloorplanTopdownEngine({ env = process.env, videoRunReady = false } = {}) {
  const rawMode = String(env.FLOORPLAN_TOPDOWN_ENGINE || "").trim().toLowerCase();
  const mode = rawMode || "auto";
  if (!VALID_FLOORPLAN_TOPDOWN_ENGINES.has(mode)) {
    return { engine: null, mode, code: "FLOORPLAN_TOPDOWN_ENGINE_INVALID", error: `不支援的平面圖俯視引擎設定：${mode}` };
  }
  if (mode === "comfy_harness") {
    if (!videoRunReady) {
      return { engine: null, mode, code: "VGPUMCP_NOT_CONFIGURED", error: "平面圖 1:1 ComfyUI 鎖定彩現服務（vgpumcp）尚未啟用。" };
    }
    return { engine: "comfy_harness", mode };
  }
  if (mode === "auto") {
    if (videoRunReady) {
      return { engine: "comfy_harness", mode };
    }
    const fpRoute = resolveFloorplanProvider(env);
    return { engine: fpRoute.provider || null, mode, fallbackRoute: fpRoute };
  }
  const fpRoute = resolveFloorplanProvider({ ...env, FLOORPLAN_IMAGE_PROVIDER: mode });
  return { engine: fpRoute.provider || null, mode, fallbackRoute: fpRoute };
}

function resolveFloorplanProvider(env = process.env) {
  const rawMode = String(env.FLOORPLAN_IMAGE_PROVIDER || "").trim().toLowerCase();
  const mode = rawMode || "auto";
  const geminiConfigured = isGeminiFloorplanConfigured(env);
  const vertexConfigured = isVertexGeminiConfigured(env);
  if (DISABLED_FLOORPLAN_MODES.has(mode)) {
    return { provider: null, mode, disabled: true };
  }
  if (mode === "gemini_api") {
    if (!geminiConfigured) return { provider: null, mode, code: "FLOORPLAN_IMAGE_NOT_CONFIGURED", error: "平面圖 3D 彩現服務（Gemini API）尚未完成設定，請稍後再試。" };
    return { provider: "gemini_api", mode };
  }
  if (mode === "vertex") {
    if (!vertexConfigured) return { provider: null, mode, code: "VERTEX_IMAGE_NOT_CONFIGURED", error: "平面圖 3D 彩現服務（Vertex AI Gemini）尚未完成設定，請稍後再試。" };
    return { provider: "vertex", mode };
  }
  if (mode === "auto") {
    if (geminiConfigured) return { provider: "gemini_api", mode };
    if (vertexConfigured) return { provider: "vertex", mode };
    if (!rawMode && isOrigComfyParityEnabled(env)) {
      return { provider: null, mode, disabled: true, fallback: "comfy_parity" };
    }
    return { provider: null, mode, code: "FLOORPLAN_IMAGE_NOT_CONFIGURED", error: "平面圖 3D 彩現服務（Gemini API / Vertex AI）尚未完成設定，請稍後再試。" };
  }
  return { provider: null, mode, code: "FLOORPLAN_IMAGE_NOT_CONFIGURED", error: `不支援的平面圖渲染服務設定：${mode}` };
}

async function createImageTask(payload, ctx) {
  if (!payload.prompt?.trim()) fail("prompt is required.", "AI_PROMPT_REQUIRED");
  let operation;
  try {
    operation = normalizeVisualEditOperation(payload.operation || {}, payload.source_media_urls || []);
  } catch (error) {
    fail(error.message, error.code || "VISUAL_EDIT_CONTRACT_INVALID", 400, error.details);
  }
  const existing = db.prepare("SELECT * FROM ai_image_tasks WHERE idempotency_key=?").get(ctx.idempotency_key);
  if (operation.derived_direction_task_id) {
    assertAiTaskAuthorization(operation.derived_direction_task_id, ctx);
    const sourceTask = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(operation.derived_direction_task_id);
    if (sourceTask.tenant_id !== ctx.tenant_id || sourceTask.organization_id !== ctx.organization_id || sourceTask.stylematch_project_id !== (payload.stylematch_project_id || null)) fail("Direction source belongs to another project or tenant", "DIRECTION_SCOPE_MISMATCH", 403);
    if (operation.direction_review_confirmed !== true) fail("Review inferred room views before stitching", "DIRECTION_REVIEW_REQUIRED", 400);
    const referencesPath = join(dataDir, "panorama-tasks", sourceTask.ai_task_id, "direction-references.json");
    if (sourceTask.status !== "completed" || !existsSync(referencesPath)) fail("Direction references not ready", "DIRECTION_REFERENCES_REQUIRED", 409);
    const references = JSON.parse(readFileSync(referencesPath, "utf8"));
    const supplied = payload.source_content?.panorama_capture?.ordered_sources || [];
    if (supplied.length !== 4 || references.ordered_sources.some((view) => !supplied.some((item) => item.id === view.id && item.yaw === view.yaw && item.media_url === view.media_url))) fail("Direction references changed; review the new set", "DIRECTION_LINEAGE_MISMATCH", 400);
  }
  if (existing) return { task: serializeImageTask(existing), created: false };
  const aiTaskId = uid("aitask");
  const at = now();
  const seed = Number.isSafeInteger(payload.seed) ? payload.seed : Math.floor(Math.random() * 2147483647);
  const width = Math.min(2048, Math.max(512, Number(payload.width) || 1024));
  const height = Math.min(1536, Math.max(512, Number(payload.height) || 1024));
  const negativePrompt = payload.negative_prompt || "low quality, blurry, distorted, watermark, text, unsafe construction detail";
  const panorama = payload.output_type === "equirectangular_2_1";
  const sourceUrls = Array.isArray(payload.source_media_urls) ? payload.source_media_urls.filter(Boolean) : [];
  const sourceMedia = sourceUrls[0] || null;
  const explicitProvider = payload.provider ? String(payload.provider).trim() : null;
  if (["txt2img-sdxl-colab", "sdxl-txt2img-colab"].includes(explicitProvider) && panorama) {
    fail(`vgpumcp ${explicitProvider} 不支援 360° 環景生成。`, "VGPUMCP_PANORAMA_UNSUPPORTED", 422);
  }
  if (["txt2img-sdxl-colab", "sdxl-txt2img-colab"].includes(explicitProvider) && sourceMedia) {
    fail(`vgpumcp ${explicitProvider} 僅支援純文字生成，不可傳入參考圖片。`, "VGPUMCP_SOURCE_IMAGES_UNSUPPORTED", 422);
  }
  const requestedProvider = explicitProvider || AI_IMAGE_PROVIDER;
  // Pricing 2026-11-24: direction fill (補生成四方向參考圖) bills ai_direction_fill per AI-generated
  // direction (directions without a known photo); the 2:1 stitch draft stays ai_panorama_360.
  const directionCaptureMode = payload.source_content?.panorama_capture?.input_mode;
  const directionFill = panorama && ["partial_direction_completion", "concept_direction_completion"].includes(directionCaptureMode);
  const knownDirectionCount = directionFill
    ? new Set((payload.source_content?.panorama_capture?.ordered_sources || []).filter((view) => view?.media_url && ["front", "right", "back", "left"].includes(view.id)).map((view) => view.id)).size
    : 0;
  const directionFillUnits = directionFill ? Math.max(1, 4 - knownDirectionCount) : 1;
  const featureKey = directionFill ? "ai_direction_fill" : panorama ? "ai_panorama_360" : sourceMedia ? "ai_img2img" : "ai_txt2img";
  const freeStyleTest = isStyleTestAiPayload(payload);
  const costFeatureKey = freeStyleTest ? "style_test_free" : featureKey;
  const costUserId = ctx.user_id || payload.user_id || "anonymous";
  const taskStartedMs = Date.now();
  const elapsedSeconds = () => Number(Math.max(0, (Date.now() - taskStartedMs) / 1000).toFixed(2));
  const extractReceiptMetrics = (receipt) => {
    const r = receipt && typeof receipt === "object" ? receipt : {};
    const d = r.data && typeof r.data === "object" ? r.data : r;
    const gpuSecRaw = d.gpu_seconds ?? d.telemetry?.gpu_seconds ?? r.gpu_seconds;
    const cuRaw = d.compute_units ?? d.spent_units ?? d.spend?.data?.spent_units ?? r.compute_units;
    const inTok = Number(d.input_tokens ?? d.usage?.input_tokens ?? r.input_tokens ?? 0) || 0;
    const outTok = Number(d.output_tokens ?? d.usage?.output_tokens ?? r.output_tokens ?? 0) || 0;
    const totTok = d.total_tokens ?? d.usage?.total_tokens ?? r.total_tokens;
    return {
      gpuSeconds: Number.isFinite(Number(gpuSecRaw)) && Number(gpuSecRaw) > 0 ? Number(gpuSecRaw) : elapsedSeconds(),
      computeUnits: Number.isFinite(Number(cuRaw)) && Number(cuRaw) >= 0 ? Number(cuRaw) : 0,
      inputTokens: inTok,
      outputTokens: outTok,
      totalTokens: totTok !== undefined && totTok !== null ? Number(totTok) : null,
    };
  };
  let spendResult = null;
  const chargeMemberPointsOnce = () => {
    if (!pointsLedger.enforced || !ctx.charge_member_points || !ctx.user_id || spendResult) return spendResult;
    spendResult = pointsLedger.spendForFeature({
      userId: ctx.user_id,
      featureKey,
      referenceId: aiTaskId,
      units: directionFillUnits,
      note: directionFill ? `補生成四方向參考圖（AI 生成 ${directionFillUnits} 個方向）` : panorama ? "360° 環景草案拼接 (equirectangular_2_1)" : sourceMedia ? "AI 參考圖生圖" : "AI 純文字文生圖",
    });
    return spendResult;
  };
  const startUsageCost = (provider, modelName, colabAccount = null) => {
    pointsLedger.recordUsageCostStart({
      txId: spendResult?.tx?.id ?? null,
      userId: costUserId,
      email: ctx.user_email || null,
      featureKey: costFeatureKey,
      referenceId: aiTaskId,
      pointsCharged: spendResult?.charged || 0,
      provider,
      modelName,
      colabAccount,
    });
  };
  const finishUsageCost = ({ status = "completed", pointsRefunded = 0, provider = null, modelName = null, colabAccount = null, receipt = null, imageCount = 0 } = {}) => {
    const metrics = extractReceiptMetrics(receipt);
    pointsLedger.finalizeUsageCost({
      referenceId: aiTaskId,
      status,
      pointsRefunded,
      provider,
      modelName,
      colabAccount,
      gpuSeconds: metrics.gpuSeconds,
      computeUnits: metrics.computeUnits,
      inputTokens: metrics.inputTokens,
      outputTokens: metrics.outputTokens,
      totalTokens: metrics.totalTokens,
      imageCount,
    });
  };
  const refundMemberPointsOnFailure = (reason) => {
    if (!spendResult?.charged) return null;
    return pointsLedger.refundFeature({ userId: ctx.user_id, referenceId: aiTaskId, reason });
  };
  const pointMeta = () => (spendResult
    ? { points_charged: spendResult.charged, points_balance_after: spendResult.balance_after, feature_key: featureKey, ...(directionFill ? { generated_direction_count: directionFillUnits } : {}) }
    : (ctx.charge_member_points && ctx.user_id ? { points_charged: 0, points_balance_after: pointsLedger.getBalance(ctx.user_id), feature_key: featureKey } : {}));
  // FloorPlanVisualizer 2D plan -> top-down 1:1 / 3D cutaway / room view: dedicated Gemini API / Vertex AI route keyed on output_type,
  // prioritizing floorplan_topdown as default when a floorplan task omits a specific mode.
  const floorplanOutputType = payload.output_type === "floorplan" || (!payload.output_type && String(ctx.purpose || "").startsWith("stylematch_floorplan"))
    ? DEFAULT_FLOORPLAN_OUTPUT_TYPE
    : payload.output_type;
  if (VERTEX_FLOORPLAN_OUTPUT_TYPES.includes(floorplanOutputType)) {
    const videoRunReadyForTopdown = Boolean(videoMcp.capabilities().run_enabled);
    const topdownEngine = floorplanOutputType === "floorplan_topdown"
      ? resolveFloorplanTopdownEngine({ videoRunReady: videoRunReadyForTopdown })
      : null;
    if (topdownEngine && topdownEngine.engine === "comfy_harness") {
      if (!sourceMedia) fail("請先上傳平面圖（JPG／PNG／PDF）。", "FLOORPLAN_SOURCE_REQUIRED", 400);
      let resolvedSources;
      try {
        resolvedSources = [];
        for (const url of sourceUrls.slice(0, 3)) {
          const entry = await resolveSourceMediaEntry(url, { allowPdf: true });
          if (entry) resolvedSources.push({ ...entry, sourceKind: entry.sourceKind || "image" });
        }
      } catch (error) {
        fail(`平面圖無法轉換為圖片：${String(error?.message || "unknown").slice(0, 200)}`, error?.code || "FLOORPLAN_SOURCE_INVALID", 400);
      }
      if (!resolvedSources.length) fail("平面圖來源無法讀取，請重新上傳 JPG／PNG／PDF。", "FLOORPLAN_SOURCE_INVALID", 400);
      const primarySource = resolvedSources[0];
      const beforeMeta = persistTaskBeforeSource(aiTaskId, primarySource.bytes, primarySource.mimeType);
      const lockWorkDir = join(dataDir, "tmp-floorplan-lock", aiTaskId);
      mkdirSync(lockWorkDir, { recursive: true, mode: 0o700 });
      const srcExt = String(primarySource.mimeType || "").toLowerCase().includes("webp")
        ? "webp"
        : String(primarySource.mimeType || "").toLowerCase().includes("jpeg")
          ? "jpg"
          : "png";
      const stagedInputPath = join(lockWorkDir, `source.${srcExt}`);
      writeFileSync(stagedInputPath, primarySource.bytes, { mode: 0o600 });

      const vgpuOutputDir = join(dataDir, "vgpumcp-txt2img");
      const overlayDir = join(dataDir, "floorplan-lock-overlays");
      mkdirSync(vgpuOutputDir, { recursive: true });
      mkdirSync(overlayDir, { recursive: true, mode: 0o700 });

      const effectiveUserIdLock = ctx.user_id || payload.user_id || null;
      const baseMeta = {
        engine: "comfy_harness",
        backend: VIDEOMCP_BACKEND_NAME,
        source_kind: primarySource.sourceKind,
        ...beforeMeta,
      };
      chargeMemberPointsOnce();
      startUsageCost("vgpumcp", VIDEOMCP_BACKEND_NAME);
      db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose, ctx.consent_ref, ctx.trace_id, ctx.idempotency_key, payload.stylematch_project_id || null, payload.case_code || null, payload.prompt.trim(), negativePrompt, FLOORPLAN_LOCK_WORKFLOW_VERSION, COMFYUI_CHECKPOINT, seed, width, height, "queued", at, at, payload.style_id || null, payload.style_catalog_version || null, resolvedSources.length, floorplanOutputType, JSON.stringify(operation));
      db.prepare("UPDATE ai_image_tasks SET provider_id=?,model_id=?,provider_metadata=?,user_id=? WHERE ai_task_id=?")
        .run("vgpumcp", VIDEOMCP_BACKEND_NAME, JSON.stringify(baseMeta), effectiveUserIdLock, aiTaskId);

      void (async () => {
        let lastExecMeta = null;
        try {
          const styleLabel = String(operation.style || "").trim();
          const stylePrompt = styleLabel ? `${styleLabel}, ${payload.prompt.trim()}` : payload.prompt.trim();
          const harnessResult = await runFloorplanObjectLockHarness({
            inputPath: stagedInputPath,
            workDir: join(lockWorkDir, "harness"),
            stylePrompt,
            negativePrompt: payload.negative_prompt || "",
            backendId: VIDEOMCP_BACKEND_NAME,
            seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
            maxAttempts: 2,
            pythonBin: COMFYUI_PYTHON,
            runner: async (jobSpec, { attempt }) => {
              const attemptDir = join(lockWorkDir, `run-${attempt}`);
              mkdirSync(attemptDir, { recursive: true, mode: 0o700 });
              const execRes = await executeFloorplanComfyLockJob({
                jobSpec,
                taskId: `${aiTaskId}_a${attempt}`,
                workDir: attemptDir,
                videoMcp,
                execTimeoutSeconds: payload.exec_timeout_seconds || 900,
                pollIntervalMs: Number(process.env.VGPU_FLOORPLAN_LOCK_POLL_INTERVAL_MS) || 1500,
                onJobStarted: ({ jobId }) => {
                  db.prepare("UPDATE ai_image_tasks SET status='running',prompt_id=?,updated_at=? WHERE ai_task_id=? AND status='queued'")
                    .run(jobId, now(), aiTaskId);
                },
              });
              lastExecMeta = execRes;
              return { renderedPath: execRes.renderedPath };
            },
          });

          const v = harnessResult.verification;
          const m = harnessResult.manifest;
          const hardFailReasons = [];
          if (v.is_flat_gray === true) hardFailReasons.push("flat_gray_collapse");
          if (v.is_uncolored_lineart === true) hardFailReasons.push("uncolored_lineart_passthrough");
          if (v.canvas_lock_passed !== true) hardFailReasons.push("canvas_lock_failed");
          if (Number(v.edge_recall_tol3) < 0.35) hardFailReasons.push("severe_structural_drift");
          if (hardFailReasons.length > 0) {
            throw Object.assign(
              new Error(`平面圖 1:1 鎖定檢核未通過：${hardFailReasons.join(", ")}`),
              {
                code: "FLOORPLAN_LOCK_HARD_GATE_FAILED",
                details: {
                  job_id: lastExecMeta?.jobId || null,
                  account: lastExecMeta?.accountLabel || lastExecMeta?.account || null,
                  hard_fail_reasons: hardFailReasons,
                  verification: v,
                },
              },
            );
          }

          const outBytes = readFileSync(harnessResult.rendered_path);
          const finalPath = join(vgpuOutputDir, `${aiTaskId}.png`);
          writeFileSync(finalPath, outBytes);
          const actualSha = createHash("sha256").update(outBytes).digest("hex");

          let overlayDiffPath = null;
          if (v.artifacts?.overlay_diff && existsSync(v.artifacts.overlay_diff)) {
            overlayDiffPath = join(overlayDir, `${aiTaskId}.png`);
            copyFileSync(v.artifacts.overlay_diff, overlayDiffPath);
          }

          const outDims = imageDimensions(outBytes, "image/png");
          const outW = outDims?.width || m.canvas_size[0] || width;
          const outH = outDims?.height || m.canvas_size[1] || height;
          const qualityReport = inspectGeneratedImage({
            bytes: outBytes,
            contentType: "image/png",
            expectedWidth: outW,
            expectedHeight: outH,
            outputType: floorplanOutputType,
          });
          const objectLockMeta = {
            engine: "comfy_harness",
            backend_id: VIDEOMCP_BACKEND_NAME,
            workflow_version: FLOORPLAN_LOCK_WORKFLOW_VERSION,
            attempts: harnessResult.final_attempt,
            passed: Boolean(v.passed),
            canvas_lock_passed: Boolean(v.canvas_lock_passed),
            aspect_drift: v.aspect_drift,
            edge_recall_tol2: v.edge_recall_tol2,
            edge_recall_tol3: v.edge_recall_tol3,
            quadrant_min: v.quadrant_recalls?.min_recall_tol3 ?? null,
            quadrant_mean: v.quadrant_recalls?.mean_recall_tol3 ?? null,
            luma_std: v.colorization_luma_std,
            chroma_mean: v.colorization_chroma_mean,
            failure_reasons: Array.isArray(v.failure_reasons) ? v.failure_reasons : [],
            crop_box: m.crop_box,
            canvas_size: m.canvas_size,
            overlay_diff_path: overlayDiffPath,
          };
          const gpuHardwareStr = formatGpuHardware(lastExecMeta?.gpuHardware ?? lastExecMeta?.rotation?.gpu_hardware);
          const lockWarm = extractWarmReceiptFields(
            lastExecMeta,
            lastExecMeta?.backendResult?.data?.result?.data,
            lastExecMeta?.backendResult?.data?.result,
            lastExecMeta?.backendResult?.data,
            lastExecMeta?.backendResult,
          );
          recordWarmSettlement(lockWarm);
          db.prepare("UPDATE ai_image_tasks SET status='completed',prompt_id=?,workflow_version=?,model_id=?,width=?,height=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(
              lastExecMeta?.jobId || null,
              FLOORPLAN_LOCK_WORKFLOW_VERSION,
              VIDEOMCP_BACKEND_NAME,
              outW,
              outH,
              finalPath,
              "image/png",
              actualSha,
              JSON.stringify(qualityReport),
              JSON.stringify({
                ...baseMeta,
                job_id: lastExecMeta?.jobId || null,
                account: lastExecMeta?.account || null,
                account_label: lastExecMeta?.accountLabel || null,
                supplied_accounts: lastExecMeta?.suppliedAccounts || null,
                rotation: lastExecMeta?.rotation || null,
                ...lockWarm,
                ...(gpuHardwareStr ? { gpu_hardware: gpuHardwareStr } : {}),
                steps: harnessResult.job_spec?.lock_profile?.steps ?? null,
                cfg: harnessResult.job_spec?.lock_profile?.cfg ?? null,
                denoise: harnessResult.job_spec?.lock_profile?.denoise ?? null,
                width: outW,
                height: outH,
                bytes: outBytes.length,
                sha256: actualSha,
                object_lock: objectLockMeta,
              }),
              now(),
              aiTaskId,
            );
          finishUsageCost({
            status: "completed",
            provider: "vgpumcp",
            modelName: VIDEOMCP_BACKEND_NAME,
            colabAccount: lastExecMeta?.accountLabel || null,
            receipt: {
              compute_units: lastExecMeta?.spendUnits ?? 0,
              ...(lastExecMeta?.backendResult?.data?.result || {}),
            },
            imageCount: 1,
          });
        } catch (error) {
          const safeMessage = formatUserErrorMessage(error);
          db.prepare("UPDATE ai_image_tasks SET status='failed',error=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(
              safeMessage,
              JSON.stringify({
                ...baseMeta,
                error_code: error?.code || "FLOORPLAN_LOCK_FAILED",
                job_id: error?.details?.job_id || lastExecMeta?.jobId || null,
                outcome_class: error?.details?.outcome_class || null,
                ...(error?.details?.outcome ? { outcome: error.details.outcome } : {}),
                ...(error?.details?.phase ? { phase: error.details.phase } : {}),
                ...(error?.details?.verification ? { object_lock: { engine: "comfy_harness", backend_id: VIDEOMCP_BACKEND_NAME, workflow_version: FLOORPLAN_LOCK_WORKFLOW_VERSION, hard_fail_reasons: error.details.hard_fail_reasons || [], passed: false, canvas_lock_passed: error.details.verification.canvas_lock_passed, aspect_drift: error.details.verification.aspect_drift, edge_recall_tol2: error.details.verification.edge_recall_tol2, edge_recall_tol3: error.details.verification.edge_recall_tol3, luma_std: error.details.verification.colorization_luma_std, chroma_mean: error.details.verification.colorization_chroma_mean, failure_reasons: error.details.verification.failure_reasons || [] } } : {}),
              }),
              now(),
              aiTaskId,
            );
          const refundRes = refundMemberPointsOnFailure(safeMessage || "平面圖 1:1 鎖定彩現失敗自動退回點數");
          finishUsageCost({
            status: refundRes?.refunded ? "refunded" : "failed",
            pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
            provider: "vgpumcp",
            modelName: VIDEOMCP_BACKEND_NAME,
            colabAccount: error?.details?.account || lastExecMeta?.accountLabel || null,
          });
        } finally {
          try { rmSync(lockWorkDir, { recursive: true, force: true }); } catch { /* best-effort scratch cleanup */ }
        }
      })();
      return {
        task: serializeImageTask(db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)),
        created: true,
        ...pointMeta(),
      };
    }
    if (topdownEngine && topdownEngine.code && !topdownEngine.fallbackRoute) {
      fail(topdownEngine.error, topdownEngine.code, 503);
    }
    const floorplanRoute = topdownEngine?.fallbackRoute || resolveFloorplanProvider();
    if (!floorplanRoute.disabled) {
      if (!floorplanRoute.provider) fail(floorplanRoute.error, floorplanRoute.code, 503);
      if (!sourceMedia) fail("請先上傳平面圖（JPG／PNG／PDF）。", "FLOORPLAN_SOURCE_REQUIRED", 400);
      const useGeminiApi = floorplanRoute.provider === "gemini_api";
      const geminiConfig = useGeminiApi ? geminiFloorplanConfig() : null;
      const vertexConfig = useGeminiApi ? null : vertexGeminiConfig();
      const selectedModel = useGeminiApi ? geminiConfig.model : vertexConfig.model;
      const usageProvider = useGeminiApi ? "gemini-api" : "vertex-gemini";
      const wfVariant = floorplanOutputType === "floorplan_topdown" ? "topdown-v1" : "3d-v1";
      const workflowVersion = useGeminiApi ? `gemini-api-floorplan-${wfVariant}` : `vertex-gemini-floorplan-${wfVariant}`;
      let resolvedSources;
      try {
        resolvedSources = [];
        for (const url of sourceUrls.slice(0, 3)) {
          const entry = await resolveSourceMediaEntry(url, { allowPdf: true });
          if (entry) resolvedSources.push({ ...entry, sourceKind: entry.sourceKind || "image" });
        }
      } catch (error) {
        fail(`平面圖無法轉換為圖片：${String(error?.message || "unknown").slice(0, 200)}`, error?.code || "FLOORPLAN_SOURCE_INVALID", 400);
      }
      if (!resolvedSources.length) fail("平面圖來源無法讀取，請重新上傳 JPG／PNG／PDF。", "FLOORPLAN_SOURCE_INVALID", 400);
      const primarySource = resolvedSources[0];
      const cloudDir = join(dataDir, "cloud-image-tasks");
      mkdirSync(cloudDir, { recursive: true });
      const beforeMeta = persistTaskBeforeSource(aiTaskId, primarySource.bytes, primarySource.mimeType);
      const floorplanPrompt = buildFloorplanVertexPrompt(floorplanOutputType, { userPrompt: payload.prompt.trim(), operation });
      const effectiveUserIdFloorplan = ctx.user_id || payload.user_id || null;
      const baseMeta = {
        backend: useGeminiApi ? "gemini_api" : "vertex",
        model: selectedModel,
        ...(useGeminiApi ? {} : { location: vertexConfig.location }),
        synthid: true,
        source_kind: primarySource.sourceKind,
        ...beforeMeta,
      };
      chargeMemberPointsOnce();
      startUsageCost(usageProvider, selectedModel);
      db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose, ctx.consent_ref, ctx.trace_id, ctx.idempotency_key, payload.stylematch_project_id || null, payload.case_code || null, payload.prompt.trim(), negativePrompt, workflowVersion, selectedModel, seed, width, height, "queued", at, at, payload.style_id || null, payload.style_catalog_version || null, resolvedSources.length, floorplanOutputType, JSON.stringify(operation));
      db.prepare("UPDATE ai_image_tasks SET provider_id=?,model_id=?,synthid_required=1,provider_metadata=?,user_id=? WHERE ai_task_id=?")
        .run("google_gemini", selectedModel, JSON.stringify(baseMeta), effectiveUserIdFloorplan, aiTaskId);
      void (async () => {
        try {
          db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=? AND status='queued'").run(now(), aiTaskId);
          const sourceImages = resolvedSources.map((entry) => ({ mimeType: entry.mimeType, bytes: entry.bytes }));
          const generated = useGeminiApi
            ? await generateGeminiContentImage({ prompt: floorplanPrompt, sourceImages, width, height })
            : await generateVertexGeminiImage({ prompt: floorplanPrompt, sourceImages, width, height });
          const outputPath = join(cloudDir, `${aiTaskId}.png`);
          writeFileSync(outputPath, generated.bytes);
          const outputSha256 = createHash("sha256").update(generated.bytes).digest("hex");
          const qualityReport = inspectGeneratedImage({ bytes: generated.bytes, contentType: generated.mimeType, expectedWidth: width, expectedHeight: height, outputType: floorplanOutputType });
          db.prepare("UPDATE ai_image_tasks SET status='completed',model_id=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(generated.model, outputPath, generated.mimeType, outputSha256, JSON.stringify(qualityReport), JSON.stringify({
              ...baseMeta,
              model: generated.model,
              ...(generated.location ? { location: generated.location } : {}),
              input_tokens: generated.usage.input_tokens,
              output_tokens: generated.usage.output_tokens,
              total_tokens: generated.usage.total_tokens,
              finish_reason: generated.finishReason || null,
            }), now(), aiTaskId);
          finishUsageCost({ status: "completed", provider: usageProvider, modelName: generated.model, receipt: { usage: generated.usage }, imageCount: 1 });
        } catch (error) {
          const rawMessage = String(error?.message || (useGeminiApi ? "Gemini API 平面圖彩現失敗" : "Vertex AI 平面圖彩現失敗"));
          const safeMessage = (useGeminiApi && geminiConfig?.apiKey ? rawMessage.split(geminiConfig.apiKey).join("[REDACTED]") : rawMessage).slice(0, 400);
          const defaultErrCode = useGeminiApi ? "GEMINI_IMAGE_UPSTREAM_ERROR" : "VERTEX_IMAGE_REQUEST_FAILED";
          db.prepare("UPDATE ai_image_tasks SET status='failed',error=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(safeMessage, JSON.stringify({ ...baseMeta, error_code: error?.code || defaultErrCode }), now(), aiTaskId);
          const refundRes = refundMemberPointsOnFailure("平面圖彩現失敗自動退回點數");
          finishUsageCost({ status: refundRes?.refunded ? "refunded" : "failed", pointsRefunded: refundRes?.refunded ? refundRes.amount : 0, provider: usageProvider, modelName: selectedModel });
        }
      })();
      return {
        task: serializeImageTask(db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)),
        created: true,
        ...pointMeta(),
      };
    }
  }
  if (requestedProvider === "vgpumcp") {
    const videoCaps = videoMcp.capabilities();
    const videoRunReady = Boolean(videoCaps.run_enabled);
    const txt2imgReady = vgpuTxt2ImgProvider.isConfigured();
    if (!txt2imgReady && (!sourceMedia || !videoRunReady)) {
      fail("vgpumcp 服務尚未完成設定（缺少憑證、CA 或可用帳號）。", "VGPUMCP_NOT_CONFIGURED", 503);
    }
    const vgpuOutputDir = join(dataDir, "vgpumcp-txt2img");
    mkdirSync(vgpuOutputDir, { recursive: true });
    const effectiveUserIdVgpu = ctx.user_id || payload.user_id || null;
    const videoCtx = {
      user_id: effectiveUserIdVgpu || "member",
      tenant_id: ctx.tenant_id || DEFAULT_TENANT,
      member_tier: ["headquarter", "dealer", "certified_member"].includes(ctx.member_tier) ? ctx.member_tier : "certified_member",
      trace_id: ctx.trace_id,
    };
    const videoAuth = { authenticated: true, bypassTrialBudget: true, allowServerRenderOverrides: true };

    if (panorama) {
      const reqW = Number(payload.width);
      const reqH = Number(payload.height);
      const validCustom2to1 = Number.isInteger(reqW) && Number.isInteger(reqH)
        && reqW >= 1536 && reqW === reqH * 2
        && reqW % 64 === 0 && reqH % 64 === 0
        && reqW * reqH <= 2097152;
      const targetWidth = validCustom2to1 ? reqW : (ORIG_COMFY_PARITY ? 1536 : 2048);
      const targetHeight = Math.round(targetWidth / 2);
      const panoPrep = await prepareVgpuPanoramaSources(payload, aiTaskId, targetWidth, targetHeight);
      const maskRatio = Number(panoPrep?.manifest?.mask?.coverage_ratio);
      const hasPanoDraft = Boolean(panoPrep?.erpDraftPath && existsSync(panoPrep.erpDraftPath));
      const hasPanoMask = Boolean(panoPrep?.maskPath && existsSync(panoPrep.maskPath));
      const isConceptOnly = Boolean(
        panoPrep?.manifest?.concept_only
        || directionCaptureMode === "concept_direction_completion"
        || !sourceUrls.length
        || (Number.isFinite(maskRatio) && maskRatio > 0.99),
      );
      const validPanoMaskRange = !Number.isFinite(maskRatio) || (maskRatio >= 0.01 && maskRatio <= 0.99);
      const panoUseInpaint = ORIG_COMFY_PARITY
        ? Boolean(videoRunReady && hasPanoDraft && hasPanoMask && validPanoMaskRange)
        : Boolean(videoRunReady && !panoPrep?.manifest?.concept_only && hasPanoDraft && hasPanoMask && validPanoMaskRange);
      const panoUseImg2Img = ORIG_COMFY_PARITY
        ? Boolean(videoRunReady && !panoUseInpaint && !isConceptOnly && hasPanoDraft && Number.isFinite(maskRatio) && maskRatio < 0.01)
        : Boolean(videoRunReady && !panoPrep?.manifest?.concept_only && hasPanoDraft && Number.isFinite(maskRatio) && maskRatio < 0.01);
      if (ORIG_COMFY_PARITY && !panoUseInpaint && !panoUseImg2Img && !isConceptOnly) {
        fail("360° 全景 ComfyUI Parity 服務 (sdxl-inpaint-colab) 尚未啟用，請確認 vgpumcp 連線設定。", "VGPUMCP_INPAINT_NOT_READY", 503);
      }
      if (ORIG_COMFY_PARITY && !panoUseInpaint && !panoUseImg2Img && !txt2imgReady) {
        fail("vgpumcp 服務尚未完成設定（缺少憑證、CA 或可用帳號）。", "VGPUMCP_NOT_CONFIGURED", 503);
      }
      const initialPanoBackend = panoUseInpaint ? SDXL_INPAINT_BACKEND : panoUseImg2Img ? SDXL_IMG2IMG_BACKEND : VGPUMCP_TXT2IMG_BACKEND;
      const panoUseCubemapPoles = Boolean(PANO360_CUBEMAP_POLES && panoUseInpaint);
      const panoInpaintMode = panoUseInpaint ? "vae_encode_for_inpaint" : null;
      const panoDenoise = panoUseCubemapPoles
        ? 1.0
        : ORIG_COMFY_PARITY
          ? (panoUseInpaint ? ORIG_COMFY_PANORAMA_RENDER.denoise : panoUseImg2Img ? 0.72 : 1.0)
          : (panoUseInpaint ? 0.72 : 0.35);
      const panoSteps = panoUseCubemapPoles ? 28 : ORIG_COMFY_PARITY ? ORIG_COMFY_PANORAMA_RENDER.steps : (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : undefined);
      const panoCfg = panoUseCubemapPoles ? 6.5 : ORIG_COMFY_PARITY ? ORIG_COMFY_PANORAMA_RENDER.cfg : (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : undefined);
      const panoSampler = (panoUseCubemapPoles || ORIG_COMFY_PARITY) ? ORIG_COMFY_PANORAMA_RENDER.sampler_name : undefined;
      const panoScheduler = (panoUseCubemapPoles || ORIG_COMFY_PARITY) ? ORIG_COMFY_PANORAMA_RENDER.scheduler : undefined;
      const panoGrowMaskBy = panoUseInpaint ? ORIG_COMFY_PANORAMA_RENDER.grow_mask_by : null;
      const panoPrompts = (ORIG_COMFY_PARITY || panoUseCubemapPoles)
        ? buildOrigComfyPanoramaPrompts({ prompt: payload.prompt, negativePrompt })
        : {
          prompt: `360-degree full-sphere equirectangular interior panorama (exact 2:1 projection, 360x180 FOV), seamless left-right horizontal wrap boundary, single shared camera center, continuous ceiling and floor, photorealistic architectural interior visualization, ${payload.prompt.trim()}`,
          negativePrompt: `${negativePrompt}, split screen, visible vertical seam, duplicated furniture, human figure, text, watermark`,
        };
      const panoBeforeMeta = hasPanoDraft
        ? persistTaskBeforeSource(aiTaskId, readFileSync(panoPrep.erpDraftPath), "image/png")
        : {};
      const panoMetaBase = {
        backend: initialPanoBackend,
        gpu_shape: "L4",
        projection: "equirectangular_2_1",
        pano360_mode: panoUseCubemapPoles ? "cubemap_poles_v1" : "legacy_erp_v1",
        output_canvas: { width: targetWidth, height: targetHeight },
        ...(ORIG_COMFY_PARITY ? {
          orig_comfy_parity: true,
          checkpoint: COMFYUI_CHECKPOINT,
          steps: panoSteps,
          cfg: panoCfg,
          sampler_name: panoSampler,
          scheduler: panoScheduler,
          denoise: panoDenoise,
          grow_mask_by: panoGrowMaskBy,
          inpaint_mode: panoInpaintMode,
          width: targetWidth,
          height: targetHeight,
        } : {}),
        ...panoBeforeMeta,
      };
      chargeMemberPointsOnce();
      startUsageCost("vgpumcp", initialPanoBackend);
      const wfVersion = panoPrep?.manifest?.workflow_version || (panoUseInpaint ? "vgpumcp-sdxl-inpaint-panorama-v1" : "vgpumcp-panorama-erp-v1");
      db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose, ctx.consent_ref, ctx.trace_id, ctx.idempotency_key, payload.stylematch_project_id || null, payload.case_code || null, payload.prompt.trim(), panoPrompts.negativePrompt, wfVersion, ORIG_COMFY_PARITY ? COMFYUI_CHECKPOINT : initialPanoBackend, seed, targetWidth, targetHeight, "queued", at, at, payload.style_id || null, payload.style_catalog_version || null, sourceUrls.length, "equirectangular_2_1", JSON.stringify(panoPrep?.manifest ? { ...operation, panorama_capture: panoPrep.manifest } : operation));
      db.prepare("UPDATE ai_image_tasks SET provider_id=?,model_id=?,provider_metadata=?,user_id=? WHERE ai_task_id=?")
        .run("vgpumcp", initialPanoBackend, JSON.stringify(panoMetaBase), effectiveUserIdVgpu, aiTaskId);
      void (async () => {
        let renderJobId = null;
        try {
          let rawGeneratedBytes = null;
          let usedBackend = VGPUMCP_TXT2IMG_BACKEND;
          let jobId = null;
          let colabAccount = null;
          let accountId = null;
          let accountLabel = null;
          let suppliedAccounts = null;
          let rotation = null;
          let gpuHardware = null;
          let warmMeta = {};
          let receipt = null;
          let fallbackNote = null;
          let cubemapResult = null;

          if (panoUseCubemapPoles) {
            try {
              cubemapResult = await runPano360CubemapPolesPipeline({
                panoPrep,
                payload,
                panoPrompts,
                targetWidth,
                targetHeight,
                samplerName: panoSampler,
                scheduler: panoScheduler,
                growMaskBy: panoGrowMaskBy,
                videoCtx,
                videoAuth,
                aiTaskId,
              });
              const primaryStage = cubemapResult.stage1Rendered;
              rawGeneratedBytes = cubemapResult.bytes;
              usedBackend = initialPanoBackend;
              jobId = primaryStage.createdRender.videomcp_job_id || primaryStage.createdRender.render_id;
              renderJobId = primaryStage.createdRender.render_id || null;
              const extracted = extractVideoRenderMeta(primaryStage.renderStat, primaryStage.createdRender);
              colabAccount = extracted.account_label;
              accountLabel = extracted.account_label;
              accountId = extracted.account;
              suppliedAccounts = extracted.supplied_accounts;
              rotation = extracted.rotation;
              gpuHardware = extracted.gpu_hardware;
              warmMeta = extracted.warm || {};
              const stageUnits = [cubemapResult.stage1Rendered, cubemapResult.zenithRendered, cubemapResult.nadirRendered]
                .filter(Boolean)
                .reduce((sum, r) => sum + (Number(r.renderStat?.actual_cost_units) || 0), 0);
              receipt = { compute_units: stageUnits, ...(primaryStage.renderStat.backend?.data?.result || {}) };
            } catch (panoCubemapErr) {
              if (!ORIG_COMFY_PARITY && txt2imgReady && VGPUMCP_PRE_S1_FALLBACK_CODES.has(panoCubemapErr?.code) && panoCubemapErr?.details?.outcome_class !== "indeterminate") {
                fallbackNote = `fallback_from_${panoCubemapErr.code}`;
              } else {
                throw panoCubemapErr;
              }
            }
          } else if (panoUseInpaint || panoUseImg2Img) {
            try {
              const erpDraftDataUrl = `data:image/png;base64,${readFileSync(panoPrep.erpDraftPath).toString("base64")}`;
              const erpMaskDataUrl = panoUseInpaint ? `data:image/png;base64,${readFileSync(panoPrep.maskPath).toString("base64")}` : null;
              const panoRenderSpec = ORIG_COMFY_PARITY
                ? {
                  steps: panoSteps,
                  cfg: panoCfg,
                  sampler_name: panoSampler,
                  scheduler: panoScheduler,
                  ...(panoUseInpaint ? { grow_mask_by: panoGrowMaskBy } : { width: targetWidth, height: targetHeight }),
                }
                : undefined;
              const rendered = await runVideoMcpImageRender({
                createPayload: {
                  mode: panoUseInpaint ? "sdxl_inpaint" : "sdxl_img2img",
                  raw_prompt: true,
                  reference_image: erpDraftDataUrl,
                  ...(panoUseInpaint ? { mask_image: erpMaskDataUrl, allow_mask_resize: false, grow_mask_by: panoGrowMaskBy } : {}),
                  target_width: targetWidth,
                  target_height: targetHeight,
                  free_text: panoPrompts.prompt,
                  negative_prompt: panoPrompts.negativePrompt,
                  denoise: panoDenoise,
                  ...(panoSteps !== undefined ? { steps: panoSteps } : {}),
                  ...(panoCfg !== undefined ? { cfg: panoCfg } : {}),
                  ...(panoSampler ? { sampler_name: panoSampler } : {}),
                  ...(panoScheduler ? { scheduler: panoScheduler } : {}),
                  ...(panoRenderSpec ? { render: panoRenderSpec } : {}),
                  seed: Number.isSafeInteger(payload.seed) ? payload.seed : undefined,
                  project_id: payload.stylematch_project_id || null,
                },
                videoCtx,
                videoAuth,
                aiTaskId,
                execTimeoutSeconds: payload.exec_timeout_seconds,
              });
              if (rendered.ok) {
                rawGeneratedBytes = rendered.imgOut.bytes;
                usedBackend = initialPanoBackend;
                jobId = rendered.createdRender.videomcp_job_id || rendered.createdRender.render_id;
                renderJobId = rendered.createdRender.render_id || null;
                const extracted = extractVideoRenderMeta(rendered.renderStat, rendered.createdRender);
                colabAccount = extracted.account_label;
                accountLabel = extracted.account_label;
                accountId = extracted.account;
                suppliedAccounts = extracted.supplied_accounts;
                rotation = extracted.rotation;
                gpuHardware = extracted.gpu_hardware;
                warmMeta = extracted.warm || {};
                receipt = { compute_units: rendered.renderStat.actual_cost_units, ...(rendered.renderStat.backend?.data?.result || {}) };
              } else if (!ORIG_COMFY_PARITY && rendered.lowChange && txt2imgReady) {
                fallbackNote = `${initialPanoBackend} returned low_change; fell back to txt2img-sdxl-colab`;
              } else {
                throw Object.assign(new Error(`${initialPanoBackend} returned low_change`), {
                  code: "VGPUMCP_PANORAMA_LOW_CHANGE",
                  details: {
                    job_id: rendered.createdRender?.videomcp_job_id || null,
                    render_id: rendered.createdRender?.render_id || null,
                    createdRender: rendered.createdRender || null,
                  },
                });
              }
            } catch (panoVideoErr) {
              if (!ORIG_COMFY_PARITY && txt2imgReady && VGPUMCP_PRE_S1_FALLBACK_CODES.has(panoVideoErr?.code) && panoVideoErr?.details?.outcome_class !== "indeterminate") {
                fallbackNote = `fallback_from_${panoVideoErr.code}`;
              } else {
                throw panoVideoErr;
              }
            }
          }

          if (!rawGeneratedBytes) {
            const generated = await vgpuTxt2ImgProvider.generate({
              taskId: aiTaskId,
              prompt: panoPrompts.prompt,
              negativePrompt: panoPrompts.negativePrompt,
              seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
              ...(ORIG_COMFY_PARITY ? {
                backend: VGPUMCP_TXT2IMG_BACKEND,
                width: targetWidth,
                height: targetHeight,
                steps: panoSteps,
                cfg: panoCfg,
                sampler_name: panoSampler,
                scheduler: panoScheduler,
                denoise: 1.0,
              } : {
                steps: payload.steps,
                cfg: payload.cfg,
              }),
              execTimeoutSeconds: payload.exec_timeout_seconds,
              outputDir: vgpuOutputDir,
              onSlotAcquired: () => {
                db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=? AND status='queued'").run(now(), aiTaskId);
              },
            });
            rawGeneratedBytes = generated.bytes;
            usedBackend = generated.backend || VGPUMCP_TXT2IMG_BACKEND;
            jobId = generated.jobId;
            colabAccount = generated.account || null;
            accountLabel = generated.account || null;
            accountId = generated.accountId || null;
            suppliedAccounts = generated.suppliedAccounts || null;
            rotation = generated.rotation || null;
            gpuHardware = formatGpuHardware(generated.rotation?.gpu_hardware);
            warmMeta = extractWarmReceiptFields(generated);
            recordWarmSettlement(warmMeta);
            receipt = generated.receipt;
          }

          let erpBytes = rawGeneratedBytes;
          if (cubemapResult) {
            erpBytes = cubemapResult.bytes;
          } else if (ORIG_COMFY_PARITY) {
            const rawDims = imageDimensions(rawGeneratedBytes, "image/png");
            if (usedBackend === VGPUMCP_TXT2IMG_BACKEND || !rawDims || rawDims.width !== targetWidth || rawDims.height !== targetHeight) {
              erpBytes = ensurePanorama2to1Png(rawGeneratedBytes, { targetWidth, targetHeight, pythonBin: COMFYUI_PYTHON });
            }
          } else {
            erpBytes = ensurePanorama2to1Png(rawGeneratedBytes, { targetWidth, targetHeight, pythonBin: COMFYUI_PYTHON });
            if (panoPrep?.erpDraftPath && existsSync(panoPrep.erpDraftPath)) {
              erpBytes = compositeKnownPixelsOnEquirectangular(readFileSync(panoPrep.erpDraftPath), erpBytes, { pythonBin: COMFYUI_PYTHON });
            }
          }
          const finalPath = join(vgpuOutputDir, `${aiTaskId}.png`);
          writeFileSync(finalPath, erpBytes);
          const finalSha = createHash("sha256").update(erpBytes).digest("hex");
          const qualityReport = inspectGeneratedImage({
            bytes: erpBytes,
            contentType: "image/png",
            expectedWidth: targetWidth,
            expectedHeight: targetHeight,
            outputType: "equirectangular_2_1",
          });
          const stageWarmEntry = (stageRendered) => {
            if (!stageRendered) return {};
            return extractVideoRenderMeta(stageRendered.renderStat, stageRendered.createdRender).warm || {};
          };
          const cubemapMeta = cubemapResult ? {
            pano360_mode: "cubemap_poles_v1",
            y0_std: cubemapResult.metrics.y0_std,
            y_last_std: cubemapResult.metrics.y_last_std,
            wrap_seam_mae: cubemapResult.metrics.wrap_seam_mae,
            y0_span: cubemapResult.metrics.y0_span,
            y_last_span: cubemapResult.metrics.y_last_span,
            wrap_ratio: cubemapResult.metrics.wrap_ratio,
            pano360_metrics: cubemapResult.metrics,
            stage_renders: [
              { stage: "horizontal_roll", render_id: cubemapResult.stage1Rendered?.createdRender?.render_id || null, job_id: cubemapResult.stage1Rendered?.createdRender?.videomcp_job_id || null, ...stageWarmEntry(cubemapResult.stage1Rendered) },
              ...(cubemapResult.zenithRendered ? [{ stage: "zenith_pole", render_id: cubemapResult.zenithRendered.createdRender?.render_id || null, job_id: cubemapResult.zenithRendered.createdRender?.videomcp_job_id || null, ...stageWarmEntry(cubemapResult.zenithRendered) }] : []),
              ...(cubemapResult.nadirRendered ? [{ stage: "nadir_pole", render_id: cubemapResult.nadirRendered.createdRender?.render_id || null, job_id: cubemapResult.nadirRendered.createdRender?.videomcp_job_id || null, ...stageWarmEntry(cubemapResult.nadirRendered) }] : []),
            ],
          } : { pano360_mode: "legacy_erp_v1" };
          db.prepare("UPDATE ai_image_tasks SET status='completed',prompt_id=?,model_id=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(
              jobId,
              usedBackend,
              finalPath,
              "image/png",
              finalSha,
              JSON.stringify(qualityReport),
              JSON.stringify({
                ...panoMetaBase,
                ...cubemapMeta,
                backend: usedBackend,
                ...(renderJobId ? { render_id: renderJobId } : {}),
                job_id: jobId,
                account: colabAccount,
                account_label: accountLabel,
                account_id: accountId,
                supplied_accounts: suppliedAccounts,
                rotation,
                ...warmMeta,
                ...(gpuHardware ? { gpu_hardware: gpuHardware } : {}),
                fallback_note: fallbackNote,
                postprocessed: cubemapResult ? true : !ORIG_COMFY_PARITY,
                bytes: erpBytes.length,
                sha256: finalSha,
              }),
              now(),
              aiTaskId
            );
          finishUsageCost({
            status: "completed",
            provider: "vgpumcp",
            modelName: usedBackend,
            colabAccount,
            receipt,
            imageCount: 1,
          });
          if (spendResult?.charged > 0) {
            fulfillCheckoutSession({
              id: `points_${aiTaskId}`,
              client_reference_id: aiTaskId,
              payment_status: "paid",
              amount_total: spendResult.charged,
              currency: "points",
              metadata: { ai_task_id: aiTaskId, unlocked_by_points: true, feature_key: featureKey },
            });
          }
        } catch (error) {
          const safeMessage = formatUserErrorMessage(error);
          const failedRenderId = error?.details?.render_id || error?.details?.createdRender?.render_id || renderJobId || null;
          const failedJobId = error?.details?.job_id || error?.details?.createdRender?.videomcp_job_id || null;
          db.prepare("UPDATE ai_image_tasks SET status='failed',prompt_id=COALESCE(prompt_id,?),error=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(failedJobId || failedRenderId, safeMessage, JSON.stringify({ ...panoMetaBase, error_code: error?.code || "VGPUMCP_PANORAMA_FAILED", render_id: failedRenderId, job_id: failedJobId, account: error?.details?.account || null, outcome_class: error?.details?.outcome_class || null }), now(), aiTaskId);
          const refundRes = refundMemberPointsOnFailure(safeMessage || "360° 全景生圖失敗自動退回點數");
          finishUsageCost({
            status: refundRes?.refunded ? "refunded" : "failed",
            pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
            provider: "vgpumcp",
            modelName: initialPanoBackend,
            colabAccount: error?.details?.account || null,
          });
        }
      })();
      return {
        task: serializeImageTask(db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)),
        created: true,
        ...pointMeta(),
        unlocked_by_points: Boolean(spendResult?.charged > 0),
      };
    }

    if (sourceMedia) {
      let resolvedSources = [];
      const allowFloorplanPdf = VERTEX_FLOORPLAN_OUTPUT_TYPES.includes(floorplanOutputType);
      try {
        for (const sUrl of sourceUrls.slice(0, 4)) {
          const item = await resolveSourceMediaEntry(sUrl, { allowPdf: allowFloorplanPdf });
          if (item) resolvedSources.push(item);
        }
      } catch (err) {
        fail(`參考圖片無法讀取：${err.message}`, "SOURCE_IMAGE_READ_FAILED", 422);
      }
      if (!resolvedSources.length) {
        fail("提供的參考圖片格式不受支援或無法讀取。", "SOURCE_IMAGE_INVALID", 422);
      }
      const primarySource = resolvedSources[0];
      const srcDims = imageDimensions(primarySource.bytes, primarySource.mimeType);
      if (!srcDims && primarySource.bytes.length < 32) {
        fail("提供的參考圖片格式或尺寸無效，無法解析。", "SOURCE_IMAGE_INVALID", 422);
      }
      const explicitMaskInput = payload.maskDataUrl || payload.mask_data_url || payload.mask_image || null;
      const isMaskedEdit = payload.output_type === "floorplan_region_redraw"
        || operation.intent_id === "VE-08"
        || operation.intent === "masked_edit"
        || Boolean(explicitMaskInput)
        || (resolvedSources.length >= 2 && Boolean(operation.mask_ref));
      let maskSource = null;
      if (isMaskedEdit) {
        maskSource = resolvedSources[1]
          || (operation.mask_ref ? await resolveSourceMediaEntry(operation.mask_ref).catch(() => null) : null)
          || (explicitMaskInput ? await resolveSourceMediaEntry(explicitMaskInput).catch(() => null) : null);
        if (!maskSource?.dataUrl) {
          fail("遮罩區域重繪缺少遮罩圖層，請先圈選要修改的區域後再試。", "MASK_IMAGE_REQUIRED", 400);
        }
        if (!videoRunReady) {
          fail("遮罩重繪服務 (sdxl-inpaint-colab) 尚未啟用，請確認 vgpumcp 連線設定。", "VGPUMCP_INPAINT_NOT_READY", 503);
        }
      }
      if (ORIG_COMFY_PARITY && !videoRunReady) {
        fail("vgpumcp 圖片編輯服務 (sdxl-img2img-colab / sdxl-inpaint-colab) 尚未啟用。", "VGPUMCP_NOT_CONFIGURED", 503);
      }

      const route = selectVgpuSourceRoute({ payload, operation, hasMask: isMaskedEdit, sourceCount: resolvedSources.length });
      const runVideoRoute = videoRunReady && route.mode !== "txt2img_synthesis";
      const initModel = runVideoRoute ? route.backend : VGPUMCP_TXT2IMG_BACKEND;
      const beforeMeta = persistTaskBeforeSource(aiTaskId, primarySource.bytes, primarySource.mimeType);
      const sdxlCanvas = ORIG_COMFY_PARITY
        ? resolveSdxlCanvasDimensions({
          requestedWidth: payload.width,
          requestedHeight: payload.height,
          sourceWidth: srcDims?.width,
          sourceHeight: srcDims?.height,
        })
        : null;
      const creativeMode = operation.creative_mode || payload.source_content?.creative_mode || null;
      const space = operation.space || payload.room || null;
      const parityPrompts = ORIG_COMFY_PARITY
        ? buildOrigComfySdxlPrompts({ prompt: payload.prompt, negativePrompt, creativeMode, space, applyPhotoPolicy: true })
        : null;
      const paritySteps = ORIG_COMFY_PARITY
        ? (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : ORIG_COMFY_SDXL_RENDER.steps)
        : (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : undefined);
      const parityCfg = ORIG_COMFY_PARITY
        ? (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : ORIG_COMFY_SDXL_RENDER.cfg)
        : (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : undefined);
      const paritySampler = ORIG_COMFY_PARITY ? (payload.sampler_name || ORIG_COMFY_SDXL_RENDER.sampler_name) : undefined;
      const parityScheduler = ORIG_COMFY_PARITY ? (payload.scheduler || ORIG_COMFY_SDXL_RENDER.scheduler) : undefined;
      const parityDenoise = ORIG_COMFY_PARITY
        ? (Number.isFinite(Number(payload.denoise)) ? Number(payload.denoise) : (route.defaultDenoise ?? ORIG_COMFY_SDXL_RENDER.denoise))
        : route.defaultDenoise;
      const parityGrowMaskBy = isMaskedEdit
        ? (Number.isInteger(Number(payload.grow_mask_by)) ? Number(payload.grow_mask_by) : ORIG_COMFY_SDXL_RENDER.grow_mask_by)
        : null;
      const parityInpaintMode = (ORIG_COMFY_PARITY && isMaskedEdit)
        ? (String(payload.inpaint_mode || payload.render?.inpaint_mode || "").trim() || "latent_noise_mask")
        : null;
      const initW = sdxlCanvas?.width || srcDims?.width || (runVideoRoute ? width : FIXED_TXT2IMG_CANVAS.width);
      const initH = sdxlCanvas?.height || srcDims?.height || (runVideoRoute ? height : FIXED_TXT2IMG_CANVAS.height);
      const sourceMetaBase = {
        backend: initModel,
        mode: route.mode || (runVideoRoute ? "interior_restyle" : "reference_conditioned_txt2img"),
        source_count: resolvedSources.length,
        source_dimensions: srcDims,
        ...(ORIG_COMFY_PARITY ? {
          orig_comfy_parity: true,
          checkpoint: COMFYUI_CHECKPOINT,
          steps: paritySteps,
          cfg: parityCfg,
          sampler_name: paritySampler,
          scheduler: parityScheduler,
          denoise: parityDenoise,
          grow_mask_by: parityGrowMaskBy,
          inpaint_mode: parityInpaintMode,
          width: initW,
          height: initH,
        } : {}),
        ...beforeMeta,
      };
      chargeMemberPointsOnce();
      startUsageCost("vgpumcp", initModel);
      const initWorkflow = runVideoRoute ? route.workflowVersion : "vgpumcp-img2img-synthesis-v1";
      db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose, ctx.consent_ref, ctx.trace_id, ctx.idempotency_key, payload.stylematch_project_id || null, payload.case_code || null, payload.prompt.trim(), parityPrompts?.negativePrompt ?? negativePrompt, initWorkflow, ORIG_COMFY_PARITY ? COMFYUI_CHECKPOINT : initModel, seed, initW, initH, "queued", at, at, payload.style_id || null, payload.style_catalog_version || null, resolvedSources.length, payload.output_type || "perspective_draft", JSON.stringify(operation));
      db.prepare("UPDATE ai_image_tasks SET provider_id=?,model_id=?,provider_metadata=?,user_id=? WHERE ai_task_id=?")
        .run("vgpumcp", initModel, JSON.stringify(sourceMetaBase), effectiveUserIdVgpu, aiTaskId);

      void (async () => {
        const persistVideoResult = ({ backendUsed, workflowUsed, rendered }) => {
          const { createdRender, renderStat, imgOut } = rendered;
          const finalPath = join(vgpuOutputDir, `${aiTaskId}.png`);
          writeFileSync(finalPath, imgOut.bytes);
          const actualSha = createHash("sha256").update(imgOut.bytes).digest("hex");
          const outDims = imageDimensions(imgOut.bytes, imgOut.contentType);
          const outW = outDims?.width || createdRender.normalization?.canvas?.width || initW;
          const outH = outDims?.height || createdRender.normalization?.canvas?.height || initH;
          const qualityReport = inspectGeneratedImage({ bytes: imgOut.bytes, contentType: imgOut.contentType, expectedWidth: outW, expectedHeight: outH, outputType: payload.output_type || "perspective_draft" });
          const extracted = extractVideoRenderMeta(renderStat, createdRender);
          db.prepare("UPDATE ai_image_tasks SET status='completed',prompt_id=?,workflow_version=?,model_id=?,width=?,height=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(
              createdRender.videomcp_job_id || createdRender.render_id,
              workflowUsed,
              backendUsed,
              outW,
              outH,
              finalPath,
              imgOut.contentType,
              actualSha,
              JSON.stringify(qualityReport),
              JSON.stringify({
                ...sourceMetaBase,
                backend: backendUsed,
                render_id: createdRender.render_id,
                job_id: createdRender.videomcp_job_id,
                account: extracted.account,
                account_label: extracted.account_label,
                supplied_accounts: extracted.supplied_accounts,
                rotation: extracted.rotation,
                ...(extracted.warm || {}),
                ...(extracted.gpu_hardware ? { gpu_hardware: extracted.gpu_hardware } : {}),
                width: outW,
                height: outH,
                bytes: imgOut.bytes.length,
                sha256: actualSha,
              }),
              now(),
              aiTaskId
            );
          finishUsageCost({
            status: "completed",
            provider: "vgpumcp",
            modelName: backendUsed,
            colabAccount: extracted.account_label,
            receipt: { compute_units: renderStat.actual_cost_units, ...(renderStat.backend?.data?.result || {}) },
            imageCount: 1,
          });
        };

        const synthViaTxt2Img = async (reasonNote) => {
          let traitSummary = "";
          try {
            const traits = extractNodeImageTraits(primarySource.bytes, { pythonBin: COMFYUI_PYTHON });
            traitSummary = `Reference visual cues: ${traits.dimensions.color.value}, ${traits.dimensions.material.value}, ${traits.dimensions.lighting.value}, ${traits.dimensions.composition.value}. `;
          } catch { /* Non-fatal if pixel cue extraction fails */ }
          const conditionedPrompt = `${traitSummary}${payload.prompt.trim()}`;
          const generated = await vgpuTxt2ImgProvider.generate({
            taskId: aiTaskId,
            prompt: conditionedPrompt,
            negativePrompt,
            seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
            steps: payload.steps,
            cfg: payload.cfg,
            execTimeoutSeconds: payload.exec_timeout_seconds,
            outputDir: vgpuOutputDir,
            onSlotAcquired: () => db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=? AND status='queued'").run(now(), aiTaskId),
          });
          const qualityReport = inspectGeneratedImage({ bytes: generated.bytes, contentType: generated.mimeType, expectedWidth: FIXED_TXT2IMG_CANVAS.width, expectedHeight: FIXED_TXT2IMG_CANVAS.height, outputType: payload.output_type || "perspective_draft" });
          const txtBackend = generated.backend || VGPUMCP_TXT2IMG_BACKEND;
          const synthWarm = extractWarmReceiptFields(generated);
          recordWarmSettlement(synthWarm);
          db.prepare("UPDATE ai_image_tasks SET status='completed',prompt_id=?,workflow_version=?,model_id=?,width=?,height=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(
              generated.jobId,
              "vgpumcp-img2img-synthesis-v1",
              txtBackend,
              FIXED_TXT2IMG_CANVAS.width,
              FIXED_TXT2IMG_CANVAS.height,
              generated.outputPath,
              generated.mimeType,
              generated.sha256,
              JSON.stringify(qualityReport),
              JSON.stringify({ ...sourceMetaBase, backend: txtBackend, mode: "reference_conditioned_txt2img", fallback_note: reasonNote || null, job_id: generated.jobId, account: generated.account, account_id: generated.accountId, supplied_accounts: generated.suppliedAccounts || null, rotation: generated.rotation || null, ...synthWarm, gpu_hardware: formatGpuHardware(generated.rotation?.gpu_hardware), bytes: generated.bytesLength, sha256: generated.sha256 }),
              now(),
              aiTaskId
            );
          finishUsageCost({
            status: "completed",
            provider: "vgpumcp",
            modelName: txtBackend,
            colabAccount: generated.account || null,
            receipt: generated.receipt,
            imageCount: 1,
          });
        };

        try {
          if (runVideoRoute) {
            const legacyPhotoPolicy = (!ORIG_COMFY_PARITY && !isMaskedEdit && creativeMode)
              ? photoDesignPolicy(creativeMode, space)
              : null;
            const stylePrompt = parityPrompts
              ? parityPrompts.prompt
              : (legacyPhotoPolicy ? `${legacyPhotoPolicy.prompt} ${payload.prompt.trim()}` : payload.prompt.trim());
            const neg = parityPrompts
              ? parityPrompts.negativePrompt
              : (legacyPhotoPolicy?.negative ? `${negativePrompt}, ${legacyPhotoPolicy.negative}` : negativePrompt);
            const parityRenderSpec = ORIG_COMFY_PARITY
              ? {
                steps: paritySteps,
                cfg: parityCfg,
                sampler_name: paritySampler,
                scheduler: parityScheduler,
                ...(isMaskedEdit ? { grow_mask_by: parityGrowMaskBy, ...(parityInpaintMode ? { inpaint_mode: parityInpaintMode } : {}) } : { width: initW, height: initH }),
                ...(route.mode === "sdxl_ipadapter" && Number.isFinite(Number(operation.ipadapter_weight)) ? { ipadapter_weight: Number(operation.ipadapter_weight) } : {}),
                ...(route.mode === "sdxl_ipadapter" && Number.isFinite(Number(operation.ipadapter_end_at)) ? { ipadapter_end_at: Number(operation.ipadapter_end_at) } : {}),
              }
              : undefined;
            const createPayload = {
              reference_image: primarySource.dataUrl,
              ...(ORIG_COMFY_PARITY ? { target_width: initW, target_height: initH } : {}),
              ...(route.mode === "sdxl_ipadapter" ? {
                extra_reference_images: resolvedSources.slice(1, 4).map((entry) => entry.dataUrl),
                ...(Number.isFinite(Number(operation.ipadapter_weight)) ? { ipadapter_weight: Number(operation.ipadapter_weight) } : {}),
                ...(Number.isFinite(Number(operation.ipadapter_end_at)) ? { ipadapter_end_at: Number(operation.ipadapter_end_at) } : {}),
              } : {}),
              ...(isMaskedEdit ? { mask_image: maskSource.dataUrl, grow_mask_by: parityGrowMaskBy || 12, ...(parityInpaintMode ? { inpaint_mode: parityInpaintMode } : {}) } : {}),
              ...(route.mode ? { mode: route.mode } : {}),
              ...(route.rawPrompt ? { raw_prompt: true } : {}),
              ...(parityDenoise != null ? { denoise: parityDenoise } : {}),
              ...(paritySteps !== undefined ? { steps: paritySteps } : {}),
              ...(parityCfg !== undefined ? { cfg: parityCfg } : {}),
              ...(paritySampler ? { sampler_name: paritySampler } : {}),
              ...(parityScheduler ? { scheduler: parityScheduler } : {}),
              ...(parityRenderSpec ? { render: parityRenderSpec } : {}),
              style_id: payload.style_id || "modern",
              room: payload.room || operation.space || "客廳",
              free_text: stylePrompt,
              negative_prompt: neg,
              seed: Number.isSafeInteger(payload.seed) ? payload.seed : undefined,
              project_id: payload.stylematch_project_id || null,
            };
            try {
              const primaryRes = await runVideoMcpImageRender({
                createPayload,
                videoCtx,
                videoAuth,
                aiTaskId,
                execTimeoutSeconds: payload.exec_timeout_seconds,
              });
              if (primaryRes.ok) {
                persistVideoResult({ backendUsed: route.backend, workflowUsed: route.workflowVersion, rendered: primaryRes });
                return;
              }
              if (primaryRes.lowChange) {
                if (!ORIG_COMFY_PARITY) {
                  // For interior-restyle-colab low_change, retry on clean sdxl-img2img-colab (preserving the user's source image) before text-only fallback.
                  if (route.backend === VIDEOMCP_BACKEND_NAME) {
                    const img2imgRetry = await runVideoMcpImageRender({
                      createPayload: { ...createPayload, mode: "sdxl_img2img", raw_prompt: true, denoise: 0.78 },
                      videoCtx,
                      videoAuth,
                      aiTaskId,
                      execTimeoutSeconds: payload.exec_timeout_seconds,
                    });
                    if (img2imgRetry.ok) {
                      persistVideoResult({ backendUsed: SDXL_IMG2IMG_BACKEND, workflowUsed: "vgpumcp-sdxl-img2img-colab-v1", rendered: img2imgRetry });
                      return;
                    }
                  }
                  if (!isMaskedEdit && txt2imgReady) {
                    await synthViaTxt2Img(`${route.backend} returned low_change; synthesized reference-conditioned draft`);
                    return;
                  }
                }
                throw Object.assign(new Error(`${route.backend} 局部或畫面變化幅度過小，請嘗試調整提示詞後再試。`), {
                  code: "VGPUMCP_LOW_CHANGE",
                  details: {
                    job_id: primaryRes.createdRender?.videomcp_job_id || null,
                    render_id: primaryRes.createdRender?.render_id || null,
                    createdRender: primaryRes.createdRender || null,
                  },
                });
              }
            } catch (videoErr) {
              if (!ORIG_COMFY_PARITY && !isMaskedEdit && txt2imgReady && VGPUMCP_PRE_S1_FALLBACK_CODES.has(videoErr?.code) && videoErr?.details?.outcome_class !== "indeterminate") {
                await synthViaTxt2Img(`fallback_from_${videoErr.code}`);
                return;
              }
              throw videoErr;
            }
          } else {
            await synthViaTxt2Img("txt2img_synthesis");
          }
        } catch (error) {
          const safeMessage = formatUserErrorMessage(error);
          const failedRenderId = error?.details?.render_id || error?.details?.createdRender?.render_id || null;
          const failedJobId = error?.details?.job_id || error?.details?.createdRender?.videomcp_job_id || null;
          db.prepare("UPDATE ai_image_tasks SET status='failed',prompt_id=COALESCE(prompt_id,?),error=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
            .run(failedJobId || failedRenderId, safeMessage, JSON.stringify({ ...sourceMetaBase, error_code: error?.code || "VGPUMCP_IMG2IMG_FAILED", render_id: failedRenderId, job_id: failedJobId, outcome_class: error?.details?.outcome_class || null }), now(), aiTaskId);
          const refundRes = refundMemberPointsOnFailure(safeMessage || "參考圖生成失敗自動退回點數");
          finishUsageCost({
            status: refundRes?.refunded ? "refunded" : "failed",
            pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
            provider: "vgpumcp",
            modelName: initModel,
            colabAccount: error?.details?.account || null,
          });
        }
      })();
      return {
        task: serializeImageTask(db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)),
        created: true,
        ...pointMeta(),
      };
    }

    const txtCanvas = ORIG_COMFY_PARITY
      ? resolveSdxlCanvasDimensions({ requestedWidth: payload.width, requestedHeight: payload.height })
      : FIXED_TXT2IMG_CANVAS;
    const txtSteps = ORIG_COMFY_PARITY
      ? (Number.isInteger(Number(payload.steps)) ? Number(payload.steps) : ORIG_COMFY_SDXL_RENDER.steps)
      : payload.steps;
    const txtCfg = ORIG_COMFY_PARITY
      ? (Number.isFinite(Number(payload.cfg)) ? Number(payload.cfg) : ORIG_COMFY_SDXL_RENDER.cfg)
      : payload.cfg;
    const txtSampler = ORIG_COMFY_PARITY ? (payload.sampler_name || ORIG_COMFY_SDXL_RENDER.sampler_name) : undefined;
    const txtScheduler = ORIG_COMFY_PARITY ? (payload.scheduler || ORIG_COMFY_SDXL_RENDER.scheduler) : undefined;
    const txtDenoise = ORIG_COMFY_PARITY ? 1.0 : undefined;
    const txtWorkflow = ORIG_COMFY_PARITY ? "vgpumcp-sdxl-txt2img-colab-v1" : "vgpumcp-txt2img-sdxl-colab-v1";
    const txtMetaBase = {
      backend: VGPUMCP_TXT2IMG_BACKEND,
      gpu_shape: "L4",
      canvas: txtCanvas,
      ...(ORIG_COMFY_PARITY ? {
        orig_comfy_parity: true,
        checkpoint: COMFYUI_CHECKPOINT,
        steps: txtSteps,
        cfg: txtCfg,
        sampler_name: txtSampler,
        scheduler: txtScheduler,
        denoise: txtDenoise,
        width: txtCanvas.width,
        height: txtCanvas.height,
      } : {}),
    };
    chargeMemberPointsOnce();
    startUsageCost("vgpumcp", VGPUMCP_TXT2IMG_BACKEND);
    const fixedWidth = txtCanvas.width;
    const fixedHeight = txtCanvas.height;
    db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose, ctx.consent_ref, ctx.trace_id, ctx.idempotency_key, payload.stylematch_project_id || null, payload.case_code || null, payload.prompt.trim(), negativePrompt, txtWorkflow, ORIG_COMFY_PARITY ? COMFYUI_CHECKPOINT : VGPUMCP_TXT2IMG_BACKEND, seed, fixedWidth, fixedHeight, "queued", at, at, payload.style_id || null, payload.style_catalog_version || null, 0, payload.output_type || "perspective_draft", JSON.stringify(operation));
    db.prepare("UPDATE ai_image_tasks SET provider_id=?,model_id=?,provider_metadata=?,user_id=? WHERE ai_task_id=?")
      .run("vgpumcp", VGPUMCP_TXT2IMG_BACKEND, JSON.stringify(txtMetaBase), effectiveUserIdVgpu, aiTaskId);
    void (async () => {
      try {
        const generated = await vgpuTxt2ImgProvider.generate({
          taskId: aiTaskId,
          prompt: payload.prompt.trim(),
          negativePrompt,
          seed: Number.isSafeInteger(payload.seed) ? payload.seed : seed,
          steps: txtSteps,
          cfg: txtCfg,
          ...(ORIG_COMFY_PARITY ? {
            backend: VGPUMCP_TXT2IMG_BACKEND,
            width: fixedWidth,
            height: fixedHeight,
            sampler_name: txtSampler,
            scheduler: txtScheduler,
            denoise: txtDenoise,
          } : {}),
          execTimeoutSeconds: payload.exec_timeout_seconds,
          outputDir: vgpuOutputDir,
          // Internal only (background StyleTest queue): never read from the HTTP payload.
          startAfterAccount: ctx.vgpu_start_after_account || undefined,
          onSlotAcquired: () => {
            db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=? AND status='queued'").run(now(), aiTaskId);
          },
        });
        const actualW = generated.width || fixedWidth;
        const actualH = generated.height || fixedHeight;
        const qualityReport = inspectGeneratedImage({
          bytes: generated.bytes,
          contentType: generated.mimeType,
          expectedWidth: actualW,
          expectedHeight: actualH,
          outputType: payload.output_type || "perspective_draft",
        });
        const gpuHardware = formatGpuHardware(generated.rotation?.gpu_hardware);
        const txtWarm = extractWarmReceiptFields(generated);
        recordWarmSettlement(txtWarm);
        db.prepare("UPDATE ai_image_tasks SET status='completed',prompt_id=?,width=?,height=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
          .run(
            generated.jobId,
            actualW,
            actualH,
            generated.outputPath,
            generated.mimeType,
            generated.sha256,
            JSON.stringify(qualityReport),
            JSON.stringify({
              ...txtMetaBase,
              backend: generated.backend || VGPUMCP_TXT2IMG_BACKEND,
              job_id: generated.jobId,
              account: generated.account,
              account_id: generated.accountId,
              supplied_accounts: generated.suppliedAccounts || null,
              rotation: generated.rotation || null,
              ...txtWarm,
              ...(gpuHardware ? { gpu_hardware: gpuHardware } : {}),
              width: actualW,
              height: actualH,
              bytes: generated.bytesLength,
              sha256: generated.sha256,
            }),
            now(),
            aiTaskId
          );
        finishUsageCost({
          status: "completed",
          provider: "vgpumcp",
          modelName: generated.backend || VGPUMCP_TXT2IMG_BACKEND,
          colabAccount: generated.account || null,
          receipt: generated.receipt,
          imageCount: 1,
        });
      } catch (error) {
        const safeMessage = formatUserErrorMessage(error);
        db.prepare("UPDATE ai_image_tasks SET status='failed',error=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?")
          .run(
            safeMessage,
            JSON.stringify({
              ...txtMetaBase,
              error_code: error?.code || "VGPUMCP_FAILED",
              job_id: error?.details?.job_id || null,
              account: error?.details?.account || null,
              supplied_accounts: error?.details?.supplied_accounts || null,
              outcome_class: error?.details?.outcome_class || null,
              teardown_code: error?.details?.teardown_code || null,
            }),
            now(),
            aiTaskId
          );
        const refundRes = refundMemberPointsOnFailure(safeMessage || "純文字文生圖失敗自動退回點數");
        finishUsageCost({
          status: refundRes?.refunded ? "refunded" : "failed",
          pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
          provider: "vgpumcp",
          modelName: VGPUMCP_TXT2IMG_BACKEND,
          colabAccount: error?.details?.account || null,
        });
      }
    })();
    return {
      task: serializeImageTask(db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)),
      created: true,
      ...pointMeta(),
    };
  }
  if (requestedProvider === "google_gemini") {
    chargeMemberPointsOnce();
    startUsageCost("google_gemini", GOOGLE_IMAGE_DEFAULT_MODEL);
    let generated;
    try {
      generated = await generateGeminiImage({
        apiKey: GOOGLE_GENAI_API_KEY,
        defaultModel: GOOGLE_IMAGE_DEFAULT_MODEL,
        highModel: GOOGLE_IMAGE_HIGH_QUALITY_MODEL,
        quality: payload.quality || "standard",
        prompt: payload.prompt.trim(),
        width,
        height,
        mimeType: "image/png",
      });
    } catch (error) {
      const refundRes = refundMemberPointsOnFailure(error.message || "Gemini 圖片生成失敗自動退回點數");
      finishUsageCost({
        status: refundRes?.refunded ? "refunded" : "failed",
        pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
        provider: "google_gemini",
      });
      fail(error.message, error.code || "GEMINI_IMAGE_REQUEST_FAILED", error.status || 502);
    }
    finishUsageCost({
      status: "completed",
      provider: generated.provider || "google_gemini",
      modelName: generated.model || GOOGLE_IMAGE_DEFAULT_MODEL,
      receipt: generated.usage ? { usage: generated.usage } : null,
      imageCount: 1,
    });
    const cloudDir = join(dataDir, "cloud-image-tasks");
    mkdirSync(cloudDir, { recursive: true });
    const outputPath = join(cloudDir, `${aiTaskId}.png`);
    writeFileSync(outputPath, generated.bytes);
    const qualityReport = inspectGeneratedImage({ bytes: generated.bytes, contentType: generated.mimeType, expectedWidth: width, expectedHeight: height, outputType: payload.output_type || "perspective_draft" });
    const outputSha256 = createHash("sha256").update(generated.bytes).digest("hex");
    db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose, ctx.consent_ref, ctx.trace_id, ctx.idempotency_key, payload.stylematch_project_id || null, payload.case_code || null, payload.prompt.trim(), negativePrompt, generated.requestContract, generated.model, seed, width, height, "completed", at, at, payload.style_id || null, payload.style_catalog_version || null, Number(payload.source_media_count) || 0, payload.output_type || "perspective_draft", JSON.stringify(operation));
    db.prepare("UPDATE ai_image_tasks SET provider_id=?,model_id=?,output_path=?,output_mime_type=?,synthid_required=1,provider_metadata=?,quality_report=?,output_sha256=? WHERE ai_task_id=?")
      .run(generated.provider, generated.model, outputPath, generated.mimeType, JSON.stringify({ synthid: true, output_count_per_request: 1 }), JSON.stringify(qualityReport), outputSha256, aiTaskId);
    const effectiveUserId = ctx.user_id || payload.user_id || null;
    if (effectiveUserId) {
      db.prepare("UPDATE ai_image_tasks SET user_id=? WHERE ai_task_id=?").run(effectiveUserId, aiTaskId);
    }
    if (panorama && spendResult?.charged > 0) {
      fulfillCheckoutSession({
        id: `points_${aiTaskId}`,
        client_reference_id: aiTaskId,
        payment_status: "paid",
        amount_total: spendResult.charged,
        currency: "points",
        metadata: { ai_task_id: aiTaskId, unlocked_by_points: true, feature_key: featureKey },
      });
    }
    return {
      task: serializeImageTask(db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)),
      created: true,
      ...pointMeta(),
      ...(panorama && spendResult?.charged > 0 ? { unlocked_by_points: true } : {}),
    };
  }
  let sourceImage = null;
  let panoramaManifest = null;
  try {
    if (panorama) {
      const prepared = await preparePanoramaInput(payload, aiTaskId, width, height);
      sourceImage = prepared.sourceImage;
      panoramaManifest = prepared.manifest;
    } else {
      sourceImage = await uploadComfySource(sourceMedia, aiTaskId);
    }
  } catch (error) {
    if (error?.status) throw error;
    fail(panorama ? "The four panorama sources could not be projected and imported into ComfyUI." : "The project reference image could not be imported into ComfyUI.", panorama ? "PANORAMA_PREPROCESS_FAILED" : "COMFYUI_SOURCE_IMPORT_FAILED", 502, { cause: error.message });
  }
  const photoPolicy = sourceImage && !panorama && operation.creative_mode
    ? photoDesignPolicy(operation.creative_mode, operation.space) : null;
  if (photoPolicy) operation.photo_design_policy = { ...photoPolicy, version: 'photo-design-v1', geometry_preservation_verified: false };
  const workflow = panorama
    ? buildPanoramaWorkflow({ prompt: payload.prompt.trim(), negativePrompt, seed, filenamePrefix: `StyleMatchAI/${aiTaskId}`, sourceImage, conceptOnly: panoramaManifest?.concept_only === true })
    : buildSdxlWorkflow({ prompt: photoPolicy ? `${photoPolicy.prompt} ${payload.prompt.trim()}` : payload.prompt.trim(), negativePrompt: photoPolicy ? `${negativePrompt}, ${photoPolicy.negative}` : negativePrompt, seed, width, height, filenamePrefix: `StyleMatchAI/${aiTaskId}`, sourceImage, denoise: photoPolicy?.denoise });
  chargeMemberPointsOnce();
  startUsageCost("comfyui", COMFYUI_CHECKPOINT);
  let response;
  try {
    response = await fetch(`${COMFYUI_URL}/prompt`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: workflow, client_id: "stylematch-local-api" }) });
  } catch (error) {
    const refundRes = refundMemberPointsOnFailure("ComfyUI 連線失敗自動退回點數");
    finishUsageCost({
      status: refundRes?.refunded ? "refunded" : "failed",
      pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
      provider: "comfyui",
      modelName: COMFYUI_CHECKPOINT,
    });
    fail("ComfyUI is not reachable. Start the local ComfyUI service on port 8188.", "COMFYUI_OFFLINE", 503, { cause: error.message, comfyui_url: COMFYUI_URL });
  }
  if (!response.ok) {
    const refundRes = refundMemberPointsOnFailure("ComfyUI 拒絕工作流程自動退回點數");
    finishUsageCost({
      status: refundRes?.refunded ? "refunded" : "failed",
      pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
      provider: "comfyui",
      modelName: COMFYUI_CHECKPOINT,
    });
    fail("ComfyUI rejected the workflow.", "COMFYUI_WORKFLOW_REJECTED", 502, { response: await response.text() });
  }
  const queued = await response.json();
  db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,style_id,style_catalog_version,source_media_count,requested_output_type,operation_metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(aiTaskId, queued.prompt_id, ctx.tenant_id, ctx.organization_id, ctx.purpose, ctx.consent_ref, ctx.trace_id, ctx.idempotency_key, payload.stylematch_project_id || null, payload.case_code || null, payload.prompt.trim(), negativePrompt, panorama ? PANORAMA_WORKFLOW_VERSION : sourceImage ? "stylematch-sdxl-img2img-v1" : "stylematch-sdxl-v1", COMFYUI_CHECKPOINT, seed, width, height, "queued", at, at, payload.style_id || null, payload.style_catalog_version || null, Number(payload.source_media_count) || 0, payload.output_type || "perspective_draft", JSON.stringify(panoramaManifest ? { ...operation, panorama_capture: panoramaManifest } : operation));
  const effectiveUserIdComfy = ctx.user_id || payload.user_id || null;
  if (effectiveUserIdComfy) {
    db.prepare("UPDATE ai_image_tasks SET user_id=? WHERE ai_task_id=?").run(effectiveUserIdComfy, aiTaskId);
  }
  return {
    task: serializeImageTask(db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)),
    created: true,
    ...pointMeta(),
    ...(panorama && spendResult?.charged > 0 ? { unlocked_by_points: true } : {}),
  };
}

async function refreshImageTask(aiTaskId) {
  const row = db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
  if (!row) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
  if (["completed", "failed"].includes(row.status)) return row;
  if (row.provider_id === "vgpumcp" || row.provider_id === "google_gemini") return row;
  try {
    const response = await fetch(`${COMFYUI_URL}/history/${encodeURIComponent(row.prompt_id)}`);
    if (!response.ok) return row;
    const history = await response.json();
    const item = history[row.prompt_id];
    const image = item && Object.values(item.outputs || {}).flatMap((output) => output.images || [])[0];
    if (image) {
      let qualityReport = null;
      let outputSha256 = null;
      try {
        const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || "", type: image.type || "output" });
        const imageResponse = await fetch(`${COMFYUI_URL}/view?${query}`);
        if (imageResponse.ok) {
          const bytes = Buffer.from(await imageResponse.arrayBuffer());
          outputSha256 = createHash("sha256").update(bytes).digest("hex");
          qualityReport = inspectGeneratedImage({ bytes, contentType: imageResponse.headers.get("content-type") || "", expectedWidth: row.width, expectedHeight: row.height, outputType: row.requested_output_type });
        }
      } catch { /* Completion remains valid; QA can be retried while ComfyUI restarts. */ }
      db.prepare("UPDATE ai_image_tasks SET status='completed',output_filename=?,output_subfolder=?,output_type=?,quality_report=?,output_sha256=?,updated_at=? WHERE ai_task_id=?").run(image.filename, image.subfolder || "", image.type || "output", qualityReport ? JSON.stringify(qualityReport) : null, outputSha256, now(), aiTaskId);
      const comfyElapsed = Number(Math.max(0, (Date.now() - (Date.parse(row.created_at) || Date.now())) / 1000).toFixed(2));
      pointsLedger.finalizeUsageCost({
        referenceId: aiTaskId,
        status: "completed",
        provider: "comfyui",
        modelName: row.checkpoint || COMFYUI_CHECKPOINT,
        gpuSeconds: comfyElapsed,
        imageCount: 1,
      });
    } else if (item?.status?.status_str === "error") {
      db.prepare("UPDATE ai_image_tasks SET status='failed',error=?,updated_at=? WHERE ai_task_id=?").run(JSON.stringify(item.status.messages || []), now(), aiTaskId);
      const refundRes = pointsLedger.refundFeature({ userId: row.user_id || null, referenceId: aiTaskId, reason: "ComfyUI 生成失敗自動退回點數" });
      const comfyElapsed = Number(Math.max(0, (Date.now() - (Date.parse(row.created_at) || Date.now())) / 1000).toFixed(2));
      pointsLedger.finalizeUsageCost({
        referenceId: aiTaskId,
        status: refundRes?.refunded ? "refunded" : "failed",
        pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
        provider: "comfyui",
        modelName: row.checkpoint || COMFYUI_CHECKPOINT,
        gpuSeconds: comfyElapsed,
      });
    } else {
      db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=?").run(now(), aiTaskId);
    }
  } catch { /* Keep the persisted task retryable while ComfyUI restarts. */ }
  return db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
}

function validateStyleTestDelivery(payload) {
  const email = validateStyleTestLeadAndConsent(payload);
  // Partial success is allowed: 1-4 unique generated reference images (a StyleTest may lose some
  // parallel GPU jobs upstream). Zero is rejected; the frontend skips mail when all images fail.
  const taskIds = Array.isArray(payload.ai_task_ids) ? payload.ai_task_ids : null;
  if (
    !taskIds
    || taskIds.length < 1
    || taskIds.length > 4
    || taskIds.some((id) => typeof id !== "string" || !id.trim())
    || new Set(taskIds.map((id) => id.trim())).size !== taskIds.length
  ) {
    fail("Between one and four unique generated reference images are required.", "REFERENCE_IMAGES_REQUIRED");
  }
  if (!String(payload.subject || "").trim() || !String(payload.body || "").trim()) fail("Email subject and body are required.", "EMAIL_CONTENT_REQUIRED");
  return email;
}

function validateStyleTestLeadAndConsent(payload) {
  if (!payload || typeof payload !== "object") fail("A delivery payload is required.", "STYLE_TEST_LEAD_REQUIRED");
  const email = String(payload.to || payload.lead?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("A valid recipient email is required.", "INVALID_EMAIL");
  if (!payload.lead?.style_test_id || !String(payload.lead?.name || "").trim() || !String(payload.lead?.phone || "").trim()) fail("Style test lead name and phone are required.", "STYLE_TEST_LEAD_REQUIRED");
  if (payload.consent?.result_delivery_consent !== true) fail("Result delivery consent is required.", "RESULT_DELIVERY_CONSENT_REQUIRED");
  if (!payload.consent?.privacy_notice_version || !payload.consent?.consent_recorded_at || !payload.consent?.retention_until) {
    fail("Consent evidence is incomplete.", "CONSENT_EVIDENCE_REQUIRED");
  }
  return email;
}

async function readImageTaskOutput(task) {
  if ((task.provider_id === "google_gemini" || task.provider_id === "vgpumcp") && task.output_path) {
    if (!existsSync(task.output_path)) fail("Generated image file is missing.", "AI_IMAGE_MISSING", 404, { provider: task.provider_id });
    const bytes = readFileSync(task.output_path);
    if (task.output_sha256 && createHash("sha256").update(bytes).digest("hex") !== task.output_sha256) {
      fail("Generated image integrity check failed.", "AI_IMAGE_TAMPERED", 500, { provider: task.provider_id });
    }
    return { bytes, contentType: task.output_mime_type || "image/png" };
  }
  const query = new URLSearchParams({ filename: task.output_filename, subfolder: task.output_subfolder || "", type: task.output_type || "output" });
  const response = await fetch(`${COMFYUI_URL}/view?${query}`);
  if (!response.ok) fail("Generated image could not be read.", "AI_IMAGE_READ_FAILED", 502, { provider: task.provider_id || "comfyui" });
  return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") || "image/png" };
}

async function loadStyleTestAttachments(payload, ctx) {
  const attachments = [];
  const aiTaskIds = Array.isArray(payload) ? payload : (payload?.ai_task_ids || []);
  for (let i = 0; i < aiTaskIds.length; i++) {
    const aiTaskId = aiTaskIds[i];
    try {
      const task = await refreshImageTask(aiTaskId);
      if (task && task.status === "completed") {
        const output = await readImageTaskOutput(task);
        attachments.push({
          filename: `stylematch-ai-reference-${i + 1}.png`,
          content: output.bytes,
          contentType: output.contentType,
        });
      }
    } catch {
      // offline ComfyUI or synthetic library references
    }
  }

  if (attachments.length === 0) {
    const distDir = join(__dirname, "..", "dist");
    const referencePaths = (payload && !Array.isArray(payload) && payload.reference_image_paths) || [];

    for (let i = 0; i < referencePaths.length; i++) {
      try {
        const rawPath = decodeURIComponent(String(referencePaths[i])).replace(/^\/+/, "");
        const fullPath = join(distDir, rawPath);
        if (existsSync(fullPath)) {
          attachments.push({
            filename: `stylematch-reference-${i + 1}.png`,
            content: readFileSync(fullPath),
            contentType: "image/png",
          });
        }
      } catch {
        // ignore
      }
    }

    if (attachments.length < 4 && payload?.result?.ranked_style_ids) {
      const styleDbDir = join(distDir, "style-reference-db", "synthetic", "comfyui-taiwan-25");
      if (existsSync(styleDbDir)) {
        try {
          const allSubdirs = readdirSync(styleDbDir);
          for (const styleId of payload.result.ranked_style_ids) {
            const sid = String(styleId).toLowerCase();
            const matchedDir = allSubdirs.find((d) => d.toLowerCase().includes(sid));
            if (matchedDir) {
              const files = readdirSync(join(styleDbDir, matchedDir)).filter((f) => f.endsWith(".png") || f.endsWith(".jpg"));
              for (const file of files) {
                const fullPath = join(styleDbDir, matchedDir, file);
                const bytes = readFileSync(fullPath);
                if (!attachments.some((a) => a.content.length === bytes.length)) {
                  attachments.push({
                    filename: `stylematch-reference-${attachments.length + 1}.png`,
                    content: bytes,
                    contentType: "image/png",
                  });
                  break;
                }
              }
            }
            if (attachments.length >= 4) break;
          }
        } catch {
          // ignore
        }
      }
    }
  }

  return attachments;
}

function waitForSmtpResponse(socket) {
  return new Promise((resolve, reject) => {
    let response = "";
    const timer = setTimeout(() => finish(new Error("SMTP response timed out.")), 20000);
    const onData = (chunk) => {
      response += chunk.toString("utf8");
      const lines = response.split("\r\n").filter(Boolean);
      if (lines.some((line) => /^\d{3} /.test(line))) finish(null, response);
    };
    const onError = (error) => finish(error);
    const finish = (error, value) => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
      if (error) reject(error);
      else resolve(value);
    };
    socket.on("data", onData);
    socket.on("error", onError);
  });
}

async function smtpCommand(socket, command, acceptedCodes) {
  const responsePromise = waitForSmtpResponse(socket);
  socket.write(`${command}\r\n`);
  const response = await responsePromise;
  const code = Number(response.slice(0, 3));
  if (!acceptedCodes.includes(code)) throw new Error(`SMTP rejected ${command.split(" ")[0]} with ${response.trim()}`);
  return response;
}

function connectSmtpSocket(factory, eventName) {
  return new Promise((resolve, reject) => {
    const socket = factory();
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("SMTP connection timed out."));
    }, 20000);
    socket.once(eventName, () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

const MAIL_CONFIG = mailConfigFromEnv();
// Public EHLO name: never the bind address or an internal host name.
const SMTP_EHLO_NAME = process.env.SMTP_EHLO_NAME || "stylematchai.com";

async function sendSmtpMail(message) {
  let socket = SMTP_SECURE
    ? await connectSmtpSocket(() => connectTls({ host: SMTP_HOST, port: SMTP_PORT, servername: SMTP_SERVERNAME, rejectUnauthorized: !SMTP_ALLOW_INSECURE }), "secureConnect")
    : await connectSmtpSocket(() => connectNet({ host: SMTP_HOST, port: SMTP_PORT }), "connect");
  try {
    const greeting = await waitForSmtpResponse(socket);
    if (Number(greeting.slice(0, 3)) !== 220) throw new Error(`SMTP greeting failed: ${greeting.trim()}`);
    let capabilities = await smtpCommand(socket, `EHLO ${SMTP_EHLO_NAME}`, [250]);
    if (!SMTP_SECURE && capabilities.includes("STARTTLS")) {
      await smtpCommand(socket, "STARTTLS", [220]);
      socket = await connectSmtpSocket(() => connectTls({ socket, servername: SMTP_SERVERNAME, rejectUnauthorized: !SMTP_ALLOW_INSECURE }), "secureConnect");
      capabilities = await smtpCommand(socket, `EHLO ${SMTP_EHLO_NAME}`, [250]);
    } else if (!SMTP_SECURE && !SMTP_ALLOW_INSECURE) {
      throw new Error("SMTP server does not offer STARTTLS. Refusing an insecure connection.");
    }
    if (SMTP_USER) {
      await smtpCommand(socket, "AUTH LOGIN", [334]);
      await smtpCommand(socket, Buffer.from(SMTP_USER).toString("base64"), [334]);
      await smtpCommand(socket, Buffer.from(SMTP_PASS).toString("base64"), [235]);
    }
    await smtpCommand(socket, `MAIL FROM:<${SMTP_FROM}>`, [250]);
    await smtpCommand(socket, `RCPT TO:<${message.to}>`, [250, 251]);
    await smtpCommand(socket, "DATA", [354]);
    const messageId = `<${randomUUID()}@${MAIL_CONFIG.messageIdDomain}>`;
    const mime = buildTemplateMime(message, MAIL_CONFIG, { messageId }).replace(/(^|\r\n)\./g, "$1..");
    const dataResponse = await smtpCommand(socket, `${mime}\r\n.`, [250]);
    await smtpCommand(socket, "QUIT", [221]);
    // queueId is the MTA's acceptance line (kept server-side for support tracing only).
    return { messageId, queueId: dataResponse.trim() };
  } finally {
    socket.destroy();
  }
}

async function deliverStyleTestResult(payload, ctx) {
  const email = validateStyleTestDelivery(payload);
  const leadId = upsertStyleTestLead(payload, email);
  const attachments = await loadStyleTestAttachments(payload, ctx);
  const mail = await composeAndSendStyleTestMail({ leadId, email, payload, aiTaskIds: payload.ai_task_ids, attachments });
  if (mail.delivery_status === "failed") {
    console.error("[Mail] style-test result mail failed:", mail.error);
    fail("結果信暫時無法寄出，我們已保留您的結果，稍後會再次嘗試寄送。", "EMAIL_DELIVERY_FAILED", 502, { delivery_id: mail.delivery_id });
  }
  return {
    success: true,
    delivery_id: mail.delivery_id,
    lead_id: leadId,
    delivery_status: mail.delivery_status,
    marketing_consent: payload.consent.marketing_consent === true,
    message: mail.delivery_status === "sent"
      ? `郵件已寄至 ${email}。`
      : `您的結果已保留，將盡快寄至 ${email}。`,
  };
}

function upsertStyleTestLead(payload, email) {
  const at = now();
  const leadId = `lead_${createHash("sha256").update(`${payload.lead.style_test_id}:${email}`).digest("hex").slice(0, 20)}`;
  const marketingConsent = payload.consent.marketing_consent === true;

  db.prepare(`INSERT INTO style_test_leads
    (lead_id,style_test_id,name,email,phone,result_payload,result_delivery_consent,marketing_consent,marketing_consent_status,privacy_notice_version,consent_recorded_at,retention_until,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(style_test_id) DO UPDATE SET
      name=excluded.name,email=excluded.email,phone=excluded.phone,result_payload=excluded.result_payload,
      result_delivery_consent=excluded.result_delivery_consent,marketing_consent=excluded.marketing_consent,
      marketing_consent_status=excluded.marketing_consent_status,privacy_notice_version=excluded.privacy_notice_version,
      consent_recorded_at=excluded.consent_recorded_at,retention_until=excluded.retention_until,updated_at=excluded.updated_at`)
    .run(
      leadId,
      payload.lead.style_test_id,
      String(payload.lead.name).trim(),
      email,
      String(payload.lead.phone || "").trim() || null,
      JSON.stringify(payload.result || {}),
      1,
      marketingConsent ? 1 : 0,
      marketingConsent ? "opted_in" : "declined",
      payload.consent.privacy_notice_version,
      payload.consent.consent_recorded_at,
      payload.consent.retention_until,
      at,
      at
    );
  return leadId;
}

// Renders the result mail from structured fields only (client-supplied subject/body are never sent),
// writes the outbox copy, sends via SMTP when configured, and records style_test_email_deliveries.
async function composeAndSendStyleTestMail({ leadId, email, payload, aiTaskIds, attachments, notice = "" }) {
  const at = now();
  const deliveryId = uid("mail");
  const marketingConsent = payload.consent?.marketing_consent === true || payload.marketing_consent === true;
  const display = payload.result_display || {};
  const rawRanked = Array.isArray(display.ranked)
    ? display.ranked
    : (Array.isArray(display.ranked_styles) ? display.ranked_styles : []);
  const rendered = renderStyleTestResultEmail({
    name: String(payload.lead.name).trim().slice(0, 60),
    primaryStyle: String(display.primary_style_name || payload.result?.primary_style || "").slice(0, 40),
    secondaryStyle: String(display.secondary_style_name || payload.result?.secondary_style || "").slice(0, 40),
    ranked: rawRanked.slice(0, 5).map((r) => ({ name: String(r?.name || "").slice(0, 40), score: Number(r?.score) || 0 })),
    attachmentCount: attachments.length,
    marketingConsent,
    notice,
  }, MAIL_CONFIG);
  const emailOutboxDir = join(dataDir, "email-outbox");
  mkdirSync(emailOutboxDir, { recursive: true });
  const outboxPath = join(emailOutboxDir, `${deliveryId}.json`);
  let status = "outbox_only";
  let providerMessageId = null;
  let deliveryError = null;

  writeFileSync(outboxPath, JSON.stringify({
    delivery_id: deliveryId,
    lead_id: leadId,
    to: email,
    subject: rendered.subject,
    body: rendered.text,
    ai_task_ids: aiTaskIds,
    attachment_count: attachments.length,
    marketing_consent: marketingConsent,
    created_at: at,
  }, null, 2), "utf8");

  if (SMTP_HOST && SMTP_FROM) {
    try {
      const info = await sendSmtpMail({ to: email, subject: rendered.subject, text: rendered.text, html: rendered.html, attachments });
      status = "sent";
      providerMessageId = info.messageId || null;
      console.log(`[Mail] style-test result mail accepted message_id=${info.messageId} queue="${info.queueId}"`);
    } catch (error) {
      status = "failed";
      deliveryError = error.message;
    }
  }

  db.prepare(`INSERT INTO style_test_email_deliveries
    (delivery_id,lead_id,recipient_email,subject,ai_task_ids,status,provider_message_id,outbox_path,error,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(deliveryId, leadId, email, rendered.subject, JSON.stringify(aiTaskIds || []), status, providerMessageId, outboxPath, deliveryError, at, now());
  return { delivery_id: deliveryId, delivery_status: status, error: deliveryError, attachment_count: attachments.length };
}

const STYLE_TEST_TASK_POLL_MS = Math.max(200, Number(process.env.STYLEMATCH_STYLETEST_TASK_POLL_MS || 5000));
const STYLE_TEST_TASK_MAX_WAIT_MS = Math.max(60_000, Number(process.env.STYLEMATCH_STYLETEST_TASK_MAX_WAIT_MS || 30 * 60_000));

// One background StyleTest image: creates a free style_test task through the normal createImageTask path
// (charge_member_points=false -> usage_cost_records feature_key style_test_free) and waits for its terminal state.
async function runStyleTestBackgroundImage({ deliveryId, index, space, attempt, payload, requesterKind, requesterUserId, preferAccountAfter, onTaskCreated }) {
  const primaryStyleName = String(payload?.result_display?.primary_style_name || payload?.result?.primary_style || "modern").replace(/[\r\n]+/g, " ").slice(0, 40);
  const base = {
    tenant_id: "public_trial",
    organization_id: "public_trial",
    user_id: "anonymous_style_test",
    user_email: null,
    member_tier: "anonymous_trial",
    case_authorization: null,
    case_role: "reviewer",
    server_role: null,
    purpose: "stylematch_style_test_reference",
    consent_ref: "consent_style_test_background",
  };
  const member = requesterKind === "member" && requesterUserId
    ? db.prepare("SELECT * FROM users WHERE user_id=?").get(requesterUserId)
    : null;
  const taskCtx = {
    ...(member ? memberContext(base, member) : base),
    trace_id: `tr_stbg_${deliveryId}_${index}_${attempt}`,
    idempotency_key: `style_test_bg:${deliveryId}:${index}:${attempt}`,
    charge_member_points: false,
    vgpu_start_after_account: preferAccountAfter || null,
  };
  const created = await createImageTask({
    prompt: `${primaryStyleName} ${space} interior design, Taiwan residence, practical storage, professional interior photography, natural lighting`,
    output_type: "style_test_reference",
    purpose: "stylematch_style_test_reference",
    source_page: "style_test",
    task_scope: "style_test",
    width: 1024,
    height: 1024,
    operation: {
      source_page: "style_test",
      task_scope: "style_test",
      primary_style: payload?.result?.primary_style || null,
      reference_index: index,
      style_test_id: payload?.lead?.style_test_id || null,
      background_delivery_id: deliveryId,
    },
  }, taskCtx);
  const aiTaskId = created.task.ai_task_id;
  onTaskCreated?.(aiTaskId);
  const deadline = Date.now() + STYLE_TEST_TASK_MAX_WAIT_MS;
  for (;;) {
    const row = await refreshImageTask(aiTaskId);
    if (row.status === "completed") return { ok: true, ai_task_id: aiTaskId };
    if (row.status === "failed") {
      let meta = {};
      try { meta = JSON.parse(row.provider_metadata || "{}"); } catch { meta = {}; }
      return {
        ok: false,
        ai_task_id: aiTaskId,
        code: meta.error_code || "STYLE_TEST_IMAGE_FAILED",
        outcome_class: meta.outcome_class || null,
        teardown_code: meta.teardown_code || null,
        account: meta.account || null,
      };
    }
    if (Date.now() >= deadline) return { ok: false, ai_task_id: aiTaskId, code: "STYLE_TEST_IMAGE_WAIT_TIMEOUT" };
    await new Promise((resolve) => { const t = setTimeout(resolve, STYLE_TEST_TASK_POLL_MS); t.unref?.(); });
  }
}

async function sendStyleTestBackgroundResult({ leadId, email, payload, aiTaskIds, imagesTotal, outcome }) {
  if (!db.prepare("SELECT 1 FROM style_test_leads WHERE lead_id=?").get(leadId)) {
    return { delivery_id: null, delivery_status: "failed", error: "LEAD_DELETED" };
  }
  const attachments = await loadStyleTestAttachments({ ai_task_ids: aiTaskIds, result: payload.result || {} }, null);
  let notice = "";
  if (outcome === "sent_partial") {
    notice = `部分參考圖暫時無法產生（成功 ${aiTaskIds.length}/${imagesTotal}），本信先附上可用的參考圖。`;
  } else if (outcome === "sent_analysis_only") {
    notice = attachments.length
      ? "AI 參考圖服務暫時忙碌，本次未能產生您的專屬參考圖；本信附上的是風格資料庫中的範例圖片，您的風格分析結果不受影響。"
      : "AI 參考圖服務暫時忙碌，本次未能產生您的專屬參考圖；本信先提供您的風格分析結果。";
  }
  return composeAndSendStyleTestMail({ leadId, email, payload, aiTaskIds, attachments, notice });
}

function listStyleTestLeads(ctx, marketingOnly) {
  assertMemberTier(ctx, ["headquarter"], "style_test_leads_read");
  const where = marketingOnly
    ? "WHERE marketing_consent=1 AND marketing_consent_status='opted_in' AND retention_until>?"
    : "WHERE retention_until>?";
  return db.prepare(`SELECT lead_id,style_test_id,name,email,phone,result_payload,marketing_consent,marketing_consent_status,privacy_notice_version,consent_recorded_at,retention_until,marketing_withdrawn_at,created_at,updated_at
    FROM style_test_leads ${where} ORDER BY created_at DESC`)
    .all(now())
    .map((lead) => ({
      ...lead,
      result: JSON.parse(lead.result_payload),
      result_payload: undefined,
      marketing_consent: Boolean(lead.marketing_consent),
    }));
}

function updateStyleTestLeadPrivacy(leadId, action, ctx) {
  assertMemberTier(ctx, ["headquarter"], "style_test_lead_privacy");
  const lead = db.prepare("SELECT * FROM style_test_leads WHERE lead_id=?").get(leadId);
  if (!lead) fail("Style test lead not found.", "STYLE_TEST_LEAD_NOT_FOUND", 404);
  if (action === "withdraw-marketing") {
    const at = now();
    db.prepare("UPDATE style_test_leads SET marketing_consent=0,marketing_consent_status='withdrawn',marketing_withdrawn_at=?,updated_at=? WHERE lead_id=?")
      .run(at, at, leadId);
    return { lead_id: leadId, marketing_consent: false, marketing_consent_status: "withdrawn", marketing_withdrawn_at: at };
  }

  styleTestQueue.deleteForLead(leadId);
  const deliveries = db.prepare("SELECT outbox_path FROM style_test_email_deliveries WHERE lead_id=?").all(leadId);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM style_test_email_deliveries WHERE lead_id=?").run(leadId);
    db.prepare("DELETE FROM style_test_leads WHERE lead_id=?").run(leadId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  deliveries.forEach(({ outbox_path: outboxPath }) => {
    if (!outboxPath) return;
    try { unlinkSync(outboxPath); } catch { /* The database deletion remains authoritative. */ }
  });
  return { lead_id: leadId, deleted: true };
}

function cleanupExpiredStyleTestLeads() {
  const expired = db.prepare("SELECT lead_id FROM style_test_leads WHERE retention_until<=?").all(now());
  expired.forEach(({ lead_id: leadId }) => updateStyleTestLeadPrivacy(leadId, "delete", {
    member_tier: "headquarter",
  }));
}

function getDownloadEntitlement(aiTaskId) {
  const task = db.prepare("SELECT ai_task_id,status FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
  if (!task) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
  const entitlement = db.prepare("SELECT * FROM ai_download_entitlements WHERE ai_task_id=?").get(aiTaskId);
  return {
    ai_task_id: aiTaskId,
    generation_status: task.status,
    payment_status: entitlement?.payment_status || "unpaid",
    download_unlocked: entitlement?.payment_status === "paid",
    unlocked_by_points: Boolean(entitlement?.payment_status === "paid" && String(entitlement?.checkout_session_id || "").startsWith("points_")),
    checkout_session_id: entitlement?.checkout_session_id || null,
    paid_at: entitlement?.paid_at || null,
  };
}

function fulfillCheckoutSession(session) {
  const aiTaskId = session?.metadata?.ai_task_id || session?.client_reference_id;
  if (!aiTaskId || session.payment_status === "unpaid") return null;
  const at = now();
  db.prepare(`
    INSERT INTO ai_download_entitlements
      (ai_task_id,checkout_session_id,payment_status,amount_total,currency,paid_at,updated_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(ai_task_id) DO UPDATE SET
      checkout_session_id=excluded.checkout_session_id,
      payment_status=excluded.payment_status,
      amount_total=excluded.amount_total,
      currency=excluded.currency,
      paid_at=COALESCE(ai_download_entitlements.paid_at,excluded.paid_at),
      updated_at=excluded.updated_at
  `).run(aiTaskId, session.id, "paid", session.amount_total || null, session.currency || null, at, at);
  return getDownloadEntitlement(aiTaskId);
}

async function retrieveStripeSession(sessionId) {
  if (!STRIPE_SECRET_KEY) fail("Stripe is not configured.", "PAYMENT_PROVIDER_NOT_CONFIGURED", 503);
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` },
  });
  const session = await response.json();
  if (!response.ok) fail("Stripe Checkout session could not be verified.", "PAYMENT_SESSION_VERIFY_FAILED", 502, { stripe: session.error?.message });
  return session;
}

async function createDownloadCheckout(aiTaskId) {
  const task = db.prepare("SELECT ai_task_id,status,case_code FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId);
  if (!task) fail("AI image task not found.", "AI_TASK_NOT_FOUND", 404);
  if (task.status !== "completed") fail("The generated file must be completed before checkout.", "AI_TASK_NOT_COMPLETED", 409);
  if (!STRIPE_SECRET_KEY || !STRIPE_PANORAMA_PRICE_ID) {
    fail("Stripe Checkout is not configured. Set STRIPE_SECRET_KEY and STRIPE_PANORAMA_PRICE_ID.", "PAYMENT_PROVIDER_NOT_CONFIGURED", 503);
  }
  const current = getDownloadEntitlement(aiTaskId);
  if (current.download_unlocked) return { entitlement: current, checkout_url: null };

  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("line_items[0][price]", STRIPE_PANORAMA_PRICE_ID);
  params.set("line_items[0][quantity]", "1");
  params.set("client_reference_id", aiTaskId);
  params.set("metadata[ai_task_id]", aiTaskId);
  params.set("success_url", `${STYLEMATCH_APP_URL}/?payment=success&session_id={CHECKOUT_SESSION_ID}#/AIGenerate`);
  params.set("cancel_url", `${STYLEMATCH_APP_URL}/?payment=cancelled#/AIGenerate`);
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const session = await response.json();
  if (!response.ok) fail("Stripe Checkout session could not be created.", "PAYMENT_SESSION_CREATE_FAILED", 502, { stripe: session.error?.message });
  db.prepare(`
    INSERT INTO ai_download_entitlements
      (ai_task_id,checkout_session_id,payment_status,amount_total,currency,updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(ai_task_id) DO UPDATE SET
      checkout_session_id=excluded.checkout_session_id,
      payment_status='unpaid',
      updated_at=excluded.updated_at
  `).run(aiTaskId, session.id, "unpaid", session.amount_total || null, session.currency || null, now());
  return { entitlement: getDownloadEntitlement(aiTaskId), checkout_url: session.url };
}

function verifyStripeSignature(rawBody, signatureHeader) {
  if (!STRIPE_WEBHOOK_SECRET) return false;
  const values = Object.fromEntries(String(signatureHeader || "").split(",").map((part) => part.split("=")));
  if (!values.t || !values.v1 || Math.abs(Date.now() / 1000 - Number(values.t)) > 300) return false;
  const expected = createHmac("sha256", STRIPE_WEBHOOK_SECRET).update(`${values.t}.${rawBody}`).digest("hex");
  const actualBuffer = Buffer.from(values.v1, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

const AUTH_SECRET = process.env.AUTH_SECRET || randomBytes(48).toString("base64url");
if (!process.env.AUTH_SECRET) console.warn("[Auth] AUTH_SECRET is not set; using an ephemeral secret. Sessions end when the process restarts.");
const authLimiter = createRateLimiter();
const supportService = createSupportService(db, supportConfigFromEnv());
const DUMMY_PASSWORD_HASH = `scrypt$${randomBytes(16).toString("hex")}$${"0".repeat(128)}`;

function enforceRateLimit(key, { limit, windowMs }) {
  const result = authLimiter.hit(key, limit, windowMs);
  if (!result.allowed) fail(`嘗試次數過多，請於 ${Math.ceil(result.retryAfterSec / 60)} 分鐘後再試。`, "RATE_LIMITED", 429, { retry_after_sec: result.retryAfterSec });
}

function assertPasswordPolicy(password, label = "密碼") {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    fail(`${label}長度至少需 ${MIN_PASSWORD_LENGTH} 個字元。`, "INVALID_PASSWORD", 400);
  }
  if (password.length > 128) fail(`${label}長度不可超過 128 個字元。`, "INVALID_PASSWORD", 400);
}

function hashPassword(password) {
  assertPasswordPolicy(password);
  const salt = randomBytes(16).toString("hex");
  const derivedKey = scryptSync(password, salt, 64);
  return `scrypt$${salt}$${derivedKey.toString("hex")}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string" || !storedHash.startsWith("scrypt$")) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3) return false;
  const salt = parts[1];
  const originalKeyHex = parts[2];
  try {
    const derivedKey = scryptSync(password, salt, 64);
    const derivedKeyHex = derivedKey.toString("hex");
    if (originalKeyHex.length !== derivedKeyHex.length) return false;
    return timingSafeEqual(Buffer.from(originalKeyHex, "utf8"), Buffer.from(derivedKeyHex, "utf8"));
  } catch {
    return false;
  }
}

function base64UrlEncode(data) {
  const str = typeof data === "string" ? data : JSON.stringify(data);
  return Buffer.from(str, "utf8").toString("base64url");
}

function base64UrlDecode(str) {
  return Buffer.from(str, "base64url").toString("utf8");
}

function sanitizeUser(user) {
  if (!user) return null;
  const wallet = pointsLedger.ensureWallet(user.user_id);
  return {
    user_id: user.user_id,
    email: user.email,
    email_verified: Boolean(user.email_verified),
    name: user.name || "",
    avatar_url: user.avatar_url || "",
    tier: user.tier || "free",
    role: user.role || "user",
    is_admin: pointsLedger.isAdminUser(user),
    points_balance: Number(wallet?.balance ?? 0),
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

function signUserToken(user) {
  const header = { alg: "HS256", typ: "JWT" };
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.user_id,
    email: user.email,
    name: user.name || "",
    role: user.role || "user",
    tier: user.tier || "free",
    ver: user.token_version || 1,
    iat: nowSec,
    exp: nowSec + (30 * 86400),
  };
  const encHeader = base64UrlEncode(header);
  const encPayload = base64UrlEncode(payload);
  const signature = createHmac("sha256", AUTH_SECRET)
    .update(`${encHeader}.${encPayload}`)
    .digest("base64url");
  return `${encHeader}.${encPayload}.${signature}`;
}

function verifyUserToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [encHeader, encPayload, signature] = parts;
  const expectedSig = createHmac("sha256", AUTH_SECRET)
    .update(`${encHeader}.${encPayload}`)
    .digest("base64url");
  if (signature.length !== expectedSig.length) return null;
  if (!timingSafeEqual(Buffer.from(signature, "utf8"), Buffer.from(expectedSig, "utf8"))) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encPayload));
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < nowSec) return null;
    const user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(payload.sub);
    if (!user) return null;
    if (Number(user.token_version) !== Number(payload.ver)) return null;
    return user;
  } catch {
    return null;
  }
}

function getAuthUser(req, required = false) {
  const authHeader = String(req.headers.authorization || "").trim();
  let token = "";
  if (authHeader.startsWith("Bearer ")) {
    token = authHeader.slice(7).trim();
  }
  const user = verifyUserToken(token);
  if (required && !user) {
    fail("請先登入會員帳號後再執行此操作。", "UNAUTHORIZED", 401);
  }
  return user;
}

function issueVerificationToken(userId, email, tokenType = "email_verify") {
  const code = generateVerificationCode();
  const tokenId = uid("vtok");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  db.prepare("UPDATE user_verification_tokens SET used_at = ? WHERE email = ? AND token_type = ? AND used_at IS NULL").run(now(), email.toLowerCase(), tokenType);
  db.prepare(`
    INSERT INTO user_verification_tokens (token_id, user_id, email, token_type, code, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(tokenId, userId, email.toLowerCase(), tokenType, code, expiresAt, now());
  return { code, tokenId, expiresAt };
}

async function sendVerificationCodeEmail(email, code, kind = "register") {
  const { subject, text, html } = renderCodeEmail({ kind, code, minutes: 15 }, MAIL_CONFIG);

  if (SMTP_HOST && SMTP_FROM) {
    try {
      const info = await sendSmtpMail({ to: email, subject, text, html, attachments: [] });
      console.log(`[Mail] ${kind} code mail accepted message_id=${info.messageId} queue="${info.queueId}"`);
      return { sent: true, provider: "smtp" };
    } catch (err) {
      console.error(`[Mail] ${kind} code mail failed:`, err.message);
      return ALLOW_TEST_AUTH ? { sent: false, dev_code: code } : { sent: false };
    }
  }
  if (ALLOW_TEST_AUTH) return { sent: false, dev_mode: true, dev_code: code };
  console.error("[Verification Email] SMTP is not configured; verification code was not delivered.");
  return { sent: false };
}

async function verifyGoogleCredential(credential) {
  if (!verifyGoogleIdToken) fail("Google 登入即將開放。", "GOOGLE_SIGNIN_UNAVAILABLE", 503);
  try {
    return await verifyGoogleIdToken(credential);
  } catch (error) {
    if (error instanceof GoogleIdTokenError) fail(error.message, error.code, error.status);
    throw error;
  }
}

const GOOGLE_EXCHANGE_TTL_MS = 120_000;
const GOOGLE_EXCHANGE_MAX_SIZE = 1000;
const googleAuthExchangeCodes = new Map();
const ALLOWED_PUBLIC_ORIGINS_HOSTS = new Set([
  "www.stylematchai.com",
  "beta.stylematchai.com",
  "localhost",
  "127.0.0.1",
]);

function pruneGoogleExchangeCodes(nowMs = Date.now()) {
  for (const [key, entry] of googleAuthExchangeCodes.entries()) {
    if (!entry || entry.expires_at <= nowMs) {
      googleAuthExchangeCodes.delete(key);
    }
  }
  while (googleAuthExchangeCodes.size >= GOOGLE_EXCHANGE_MAX_SIZE) {
    const oldestKey = googleAuthExchangeCodes.keys().next().value;
    if (!oldestKey) break;
    googleAuthExchangeCodes.delete(oldestKey);
  }
}

function normalizeIpAddress(value) {
  const clean = String(value || "").trim().replace(/^::ffff:/i, "").trim();
  return clean || "";
}

function resolveRealClientIp(req) {
  const headers = req?.headers || {};
  const xffFirst = String(headers["x-forwarded-for"] || "").split(",")[0];
  const candidates = [
    headers["cf-connecting-ip"],
    headers["cf-real-ip"],
    headers["x-real-ip"],
    xffFirst,
    req?.socket?.remoteAddress,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeIpAddress(candidate);
    if (normalized) return normalized;
  }
  return "unknown";
}

function issueGoogleExchangeCode({ token, userId, firstLoginBonus = null }) {
  const nowMs = Date.now();
  pruneGoogleExchangeCodes(nowMs);
  const code = randomBytes(24).toString("hex");
  googleAuthExchangeCodes.set(code, {
    token,
    user_id: userId,
    first_login_bonus: firstLoginBonus || null,
    expires_at: nowMs + GOOGLE_EXCHANGE_TTL_MS,
  });
  return code;
}

function consumeGoogleExchangeCode(code) {
  const clean = String(code || "").trim();
  if (!clean) fail("Google 登入交換碼無效或已過期，請重新登入。", "INVALID_OR_EXPIRED_CODE", 400);
  const entry = googleAuthExchangeCodes.get(clean);
  if (entry) googleAuthExchangeCodes.delete(clean);
  if (!entry || entry.expires_at <= Date.now()) {
    fail("Google 登入交換碼無效或已過期，請重新登入。", "INVALID_OR_EXPIRED_CODE", 400);
  }
  return entry;
}

function parseCookieHeader(header = "") {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(val);
    } catch {
      cookies[name] = val;
    }
  }
  return cookies;
}

function resolveSafePublicOrigin(req) {
  const explicit = String(process.env.STYLEMATCH_PUBLIC_ORIGIN || "").trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (["http:", "https:"].includes(parsed.protocol) && ALLOWED_PUBLIC_ORIGINS_HOSTS.has(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid override and fall back
    }
  }
  const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const rawProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  if (rawHost) {
    const proto = rawProto === "http" || rawProto === "https"
      ? rawProto
      : (rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1") ? "http" : "https");
    try {
      const candidate = new URL(`${proto}://${rawHost}`);
      if (ALLOWED_PUBLIC_ORIGINS_HOSTS.has(candidate.hostname)) {
        return candidate.origin;
      }
    } catch {
      // ignore malformed host header
    }
  }
  return "https://www.stylematchai.com";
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

async function completeGoogleSignIn(credential, req = null) {
  const claims = await verifyGoogleCredential(credential);
  let user;
  db.exec("BEGIN IMMEDIATE");
  try {
    ({ user } = resolveGoogleSignIn(db, claims, { uid, now }));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    if (error instanceof GoogleIdTokenError) fail(error.message, error.code, error.status);
    throw error;
  }
  user = pointsLedger.syncEnvAdminFlag(user) || user;
  const ip = resolveRealClientIp(req);
  const userAgent = String(req?.headers?.["user-agent"] || "");
  pointsLedger.enforceIp24hAccountLimit({
    ip,
    userId: user.user_id,
    email: user.email,
    eventType: "login_google",
    userAgent,
  });
  pointsLedger.recordIpAuditEvent({
    ip,
    userId: user.user_id,
    email: user.email,
    eventType: "login_google",
    status: "ok",
    userAgent,
  });
  const firstLoginBonus = pointsLedger.maybeGrantFirstLoginBonus({
    userId: user.user_id,
    email: user.email,
    ip,
    userAgent,
    loginMethod: "google",
  });
  const token = signUserToken(user);
  return { user, token, first_login_bonus: firstLoginBonus };
}

function upsertStyleMatchProject(project, syncedAt = now(), explicitUserId = null) {
  const projectId = project.stylematch_project_id || project.project_id || project.id || project.case_code;
  if (!projectId) return null;
  const userId = explicitUserId || project.user_id || null;
  // A project already owned by one member is never re-assigned or overwritten by another.
  const owner = db.prepare("SELECT user_id FROM stylematch_projects WHERE stylematch_project_id=?").get(projectId);
  if (owner?.user_id && userId && owner.user_id !== userId) return null;
  db.prepare(`
    INSERT INTO stylematch_projects (
      stylematch_project_id,case_code,user_email,user_id,source_status,stage_status,service_option,
      house_type,room_layout,square_footage,budget_range,trace_id,source_payload,synced_at,created_at,updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(stylematch_project_id) DO UPDATE SET
      case_code=excluded.case_code,
      user_email=excluded.user_email,
      user_id=COALESCE(excluded.user_id, stylematch_projects.user_id),
      source_status=excluded.source_status,
      stage_status=excluded.stage_status,
      service_option=excluded.service_option,
      house_type=excluded.house_type,
      room_layout=excluded.room_layout,
      square_footage=excluded.square_footage,
      budget_range=excluded.budget_range,
      trace_id=excluded.trace_id,
      source_payload=excluded.source_payload,
      synced_at=excluded.synced_at,
      updated_at=excluded.updated_at
  `).run(
    projectId,
    project.case_code || null,
    project.user_email || null,
    userId,
    project.match_status || project.status || null,
    project.stage_status || null,
    project.service_option || null,
    project.house_type || null,
    project.room_layout || null,
    Number.isFinite(Number(project.square_footage)) ? Number(project.square_footage) : null,
    project.budget_range || null,
    project.trace_id || project.correlation_id || uid("tr"),
    JSON.stringify(project),
    syncedAt,
    project.created_at || syncedAt,
    project.updated_at || syncedAt,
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
      user_email=excluded.user_email,
      user_id=COALESCE(excluded.user_id, stylematch_style_tests.user_id),
      primary_style=excluded.primary_style,
      secondary_style=excluded.secondary_style,
      trace_id=excluded.trace_id,
      source_payload=excluded.source_payload,
      synced_at=excluded.synced_at
  `).run(
    styleTestId,
    styleTest.user_email || null,
    userId,
    styleTest.primary_style || styleTest.result?.primary_style || null,
    styleTest.secondary_style || styleTest.result?.secondary_style || null,
    styleTest.trace_id || uid("tr"),
    JSON.stringify(styleTest),
    syncedAt,
    styleTest.created_at || syncedAt,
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
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  emitEvent("stylematch.local_store_synced", ctx, {
    import_id: uid("stylematch_import"),
    imported,
    source: payload.origin || "StyleMatchAI localStorage export",
    synced_at: syncedAt,
  });
  return { status: "synced", synced_at: syncedAt, imported };
}

function serializeStyleMatchProject(row) {
  return {
    ...row,
    source_payload: parseJson(row.source_payload),
  };
}

function listStyleMatchProjects() {
  return db.prepare("SELECT * FROM stylematch_projects ORDER BY COALESCE(updated_at, synced_at) DESC, id DESC").all().map(serializeStyleMatchProject);
}

function recordKnowledgeQuery(payload, ctx) {
  const queryId = payload.query_id || uid("kq");
  const results = Array.isArray(payload.results) ? payload.results : [];
  const topSources = results.slice(0, 8).map((item) => ({
    document_id: item.documentId || item.document_id || null,
    category: item.category || item.categoryLabel || null,
    title: item.title || null,
    heading: item.heading || null,
    path: item.path || item.sourceUrl || null,
    score: item.score ?? null,
  }));
  const at = now();
  db.prepare(`
    INSERT INTO stylematch_knowledge_queries (
      query_id,stylematch_project_id,case_code,query_text,answer,result_count,top_sources,source_payload,trace_id,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(query_id) DO UPDATE SET
      answer=excluded.answer,
      result_count=excluded.result_count,
      top_sources=excluded.top_sources,
      source_payload=excluded.source_payload
  `).run(
    queryId,
    payload.stylematch_project_id || payload.project_id || null,
    payload.case_code || null,
    payload.query || payload.query_text || "",
    payload.answer || "",
    results.length,
    JSON.stringify(topSources),
    JSON.stringify(payload),
    ctx.trace_id,
    at,
  );
  return { query_id: queryId, top_sources: topSources, result_count: results.length, created_at: at };
}

function createRiskAssessment(payload, ctx) {
  const assessmentId = payload.assessment_id || uid("risk");
  const score = Number.isFinite(Number(payload.risk_score)) ? Number(payload.risk_score) : null;
  const level = payload.risk_level || (score === null ? "R1" : score >= 85 ? "R4" : score >= 70 ? "R3" : score >= 45 ? "R2" : score >= 20 ? "R1" : "R0");
  const reasons = Array.isArray(payload.reasons) ? payload.reasons : [];
  const at = now();
  db.prepare(`
    INSERT INTO stylematch_risk_assessments (
      assessment_id,stylematch_project_id,case_code,risk_level,risk_score,reasons,source_payload,trace_id,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?)
  `).run(
    assessmentId,
    payload.stylematch_project_id || payload.project_id || null,
    payload.case_code || null,
    level,
    score,
    JSON.stringify(reasons),
    JSON.stringify(payload),
    ctx.trace_id,
    at,
  );
  return { assessment_id: assessmentId, risk_level: level, risk_score: score, reasons, created_at: at };
}

function createGateEvent(payload, ctx) {
  const gateEventId = payload.gate_event_id || uid("sm_gate");
  const at = now();
  db.prepare(`
    INSERT INTO stylematch_gate_events (
      gate_event_id,stylematch_project_id,case_code,gate_key,status,reason,source_payload,trace_id,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?)
  `).run(
    gateEventId,
    payload.stylematch_project_id || payload.project_id || null,
    payload.case_code || null,
    payload.gate_key || "knowledge_review",
    payload.status || "pending",
    payload.reason || "",
    JSON.stringify(payload),
    ctx.trace_id,
    at,
  );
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
    pgp_id: uid("sm_pgp"),
    schema: "StyleMatchAI.LocalPGP/0.1",
    generated_at: at,
    project: serializeStyleMatchProject(project),
    knowledge_queries: knowledgeQueries,
    risk_assessments: risks,
    gate_events: gates,
    status: gates.some((gate) => gate.status === "hold" || gate.status === "fail") ? "review_required" : "draft",
  };
  db.prepare(`
    INSERT INTO stylematch_pgp_packages (
      pgp_id,stylematch_project_id,case_code,package_status,package_payload,trace_id,created_at,updated_at
    ) VALUES (?,?,?,?,?,?,?,?)
  `).run(pgp.pgp_id, project.stylematch_project_id, project.case_code, pgp.status, JSON.stringify(pgp), ctx.trace_id, at, at);
  return pgp;
}

const R9_RISK_STATES = new Set(["NORMAL", "WARNING", "RESTRICTED", "HOLD", "BLOCKED", "ESCALATED", "RESOLVED"]);
const R9_TRIGGER_RESULTS = new Set(["ALLOW", "WARN", "CONDITIONAL", "RESTRICT", "HOLD", "BLOCK", "ESCALATE"]);
const R9_REVIEW_STATUSES = new Set(["pending", "accepted", "rejected"]);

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
  delete updated.id; delete updated.case_id;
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
    state_contract_version: SCHEMA_VERSION,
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

function corsHeaders(req) {
  const origin = req.headers.origin;
  return { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "http://127.0.0.1:4173", "Vary": "Origin", "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match, X-Tenant-Id, X-Organization-Id, X-User-Id, X-Member-Tier, X-Certified-Member-Type, X-Case-Role, X-Server-Role, X-Case-Authorization, X-Purpose, X-Consent-Ref, X-Trace-Id, Idempotency-Key, X-Support-Token, X-Ai-Task-Token, X-Render-Capability, X-Capability-Token", "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS" };
}
function send(req, res, status, value) { res.writeHead(status, corsHeaders(req)); res.end(JSON.stringify(value, null, 2)); }
async function readBody(req) { const chunks = []; for await (const chunk of req) chunks.push(chunk); if (!chunks.length) return {}; try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { fail("Request body must be valid JSON.", "INVALID_JSON"); } }
async function readRawBody(req) { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks).toString("utf8"); }

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`); const ctx = requestContext(req);
  if (req.method === "OPTIONS") return send(req, res, 204, {});
  siteTrafficTracker.recordRequest(req.method, url.pathname);
  try {
    if (req.method === "POST" && url.pathname === "/api/v1/payments/stripe/webhook") {
      const rawBody = await readRawBody(req);
      if (!verifyStripeSignature(rawBody, req.headers["stripe-signature"])) return send(req, res, 400, { status: "invalid_signature" });
      const event = JSON.parse(rawBody);
      if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
        fulfillCheckoutSession(event.data.object);
        productionAdapters.fulfillProjectPayment(event.data.object);
      }
      return send(req, res, 200, { received: true });
    }
    // linebotweb callback: HMAC over the raw body, timestamp tolerance, message.id idempotency, source IP allowlist.
    if (req.method === "POST" && url.pathname === "/api/support/inbound") {
      const rawBody = await readRawBody(req);
      const result = supportService.inbound(rawBody, req.headers, clientIp(req));
      return send(req, res, result.status, { code: result.code });
    }
    if (url.pathname.startsWith("/api/v1/support/")) {
      const ip = clientIp(req);
      enforceRateLimit(`support:ip:${ip}`, { limit: 240, windowMs: 10 * 60_000 });
      const token = String(req.headers["x-support-token"] || "");
      if (req.method === "GET" && url.pathname === "/api/v1/support/status") return send(req, res, 200, supportService.status());
      if (req.method === "POST" && url.pathname === "/api/v1/support/start") {
        enforceRateLimit(`support:start:${ip}`, { limit: 5, windowMs: 60 * 60_000 });
        const body = await readBody(req);
        return send(req, res, 201, supportService.start({ name: body.name, honeypot: body.website }));
      }
      if (req.method === "POST" && url.pathname === "/api/v1/support/messages") {
        enforceRateLimit(`support:send:${ip}`, { limit: 20, windowMs: 10 * 60_000 });
        if (token) enforceRateLimit(`support:send:token:${createHash("sha256").update(token).digest("hex")}`, { limit: 10, windowMs: 10 * 60_000 });
        const body = await readBody(req);
        return send(req, res, 201, await supportService.send(token, { text: body.text, honeypot: body.website }));
      }
      if (req.method === "GET" && url.pathname === "/api/v1/support/messages") return send(req, res, 200, supportService.poll(token, { afterSeq: url.searchParams.get("after") }));
      if (req.method === "POST" && url.pathname === "/api/v1/support/end") return send(req, res, 200, supportService.end(token));
    }
    if (req.method === "GET" && ["/api/v1/health", "/api/health"].includes(url.pathname)) return send(req, res, 200, { status: "ok", service: "isafe-local-api", governance_version: GOVERNANCE_VERSION, implementation_baseline: IMPLEMENTATION_BASELINE, governance_release_id: governanceRelease.release_id, governance_status: governanceRelease.status, active_baseline: governanceRelease.active_baseline, rag_active_version: governanceRelease.rag_active_version, archived_predecessors: governanceRelease.archived_predecessors, state_authority: governanceRelease.state_authority, patent_version: governanceRelease.patent_version, final_official_allowed: governanceRelease.final_official_allowed, schema_version: SCHEMA_VERSION, spatial_schema_version: SPATIAL_SCHEMA_VERSION, parity_contract_version: legacyParity.contract.contract_version, database: DATABASE_TYPE, auth_mode: OIDC_ISSUER ? "oidc_configured" : "local-development-token", production_adapters: productionAdapters.capabilities(), time: now() });
    const vgpuConceptReady = AI_IMAGE_PROVIDER === "vgpumcp" && vgpuTxt2ImgProvider.isConfigured();
    if (req.method === "GET" && url.pathname === "/api/v1/ai/direction-completion/schema") return send(req, res, 200, { schema_version: "StyleMatch.DirectionCompletion/1.1", source_sha256: RUNTIME_SOURCE_SHA256, storage_fingerprint: createHash("sha256").update(dbPath).digest("hex"), input_modes: ["partial_direction_completion", "concept_direction_completion"], concept_generation_enabled: CONCEPT_PANORAMA_VERIFIED || vgpuConceptReady, min_photos: (CONCEPT_PANORAMA_VERIFIED || vgpuConceptReady) ? 0 : 1, max_photos: 4, directions: ["front", "right", "back", "left"], review_required: true, semantic_consistency_verified: false });
    if (req.method === "GET" && url.pathname === "/api/v1/platform/capabilities") return send(req, res, 200, productionAdapters.capabilities());
    if (req.method === "GET" && url.pathname === "/api/v1/governance/release") return send(req, res, 200, governanceRelease);
    if (req.method === "GET" && url.pathname === "/api/v1/isafe/state-machine") return send(req, res, 200, stateMachine);
    if (req.method === "GET" && url.pathname === "/api/v1/isafe/legacy-parity-contract") return send(req, res, 200, legacyParity.contract);
    if (req.method === "GET" && url.pathname === "/api/v1/ai/health") {
      let comfyui = "offline";
      try { const response = await fetch(`${COMFYUI_URL}/system_stats`); if (response.ok) comfyui = "online"; } catch { /* Report offline below. */ }
      const vgpuHealth = vgpuTxt2ImgProvider.health();
      const videoCaps = videoMcp.capabilities();
      const panoramaProvider = AI_IMAGE_PROVIDER === "vgpumcp" ? "vgpumcp" : AI_IMAGE_PROVIDER === "google_gemini" ? "google_gemini" : "comfyui";
      const img2imgProvider = AI_IMAGE_PROVIDER === "vgpumcp"
        ? (videoCaps.run_enabled ? (ORIG_COMFY_PARITY ? "vgpumcp_sdxl_parity" : "vgpumcp_restyle_and_sdxl") : "vgpumcp_txt2img")
        : AI_IMAGE_PROVIDER;
      const floorplanRoute = resolveFloorplanProvider();
      const topdownEngine = resolveFloorplanTopdownEngine({ videoRunReady: Boolean(videoCaps.run_enabled) });
      const geminiFpCfg = geminiFloorplanConfig();
      const vertexFpCfg = vertexGeminiConfig();
      return send(req, res, 200, {
        status: "ok",
        adapter: AI_IMAGE_PROVIDER,
        default_provider: AI_IMAGE_PROVIDER,
        img2img_provider: img2imgProvider,
        orig_comfy_parity: ORIG_COMFY_PARITY,
        comfy_parity_backends: {
          inpaint: SDXL_INPAINT_BACKEND,
          img2img: SDXL_IMG2IMG_BACKEND,
          txt2img: VGPUMCP_TXT2IMG_BACKEND,
        },
        vgpumcp: {
          ...vgpuHealth,
          orig_comfy_parity: ORIG_COMFY_PARITY,
          txt2img_backend: VGPUMCP_TXT2IMG_BACKEND,
          sdxl_img2img_backend: videoCaps.sdxl_img2img_backend,
          sdxl_inpaint_backend: videoCaps.sdxl_inpaint_backend,
          sdxl_ipadapter_backend: videoCaps.sdxl_ipadapter_backend,
          restyle_backend: videoCaps.backend,
          staging_backend: videoCaps.staging_backend,
          run_enabled: Boolean(videoCaps.run_enabled),
          ...warmManager.getHealthState(),
        },
        floorplan_topdown_lock: {
          enabled: topdownEngine.engine === "comfy_harness",
          engine: topdownEngine.engine,
          mode: topdownEngine.mode,
          backend: VIDEOMCP_BACKEND_NAME,
          workflow_version: FLOORPLAN_LOCK_WORKFLOW_VERSION,
        },
        floorplan_image: {
          configured: Boolean(floorplanRoute.provider),
          mode: floorplanRoute.mode,
          active_provider: floorplanRoute.provider,
          gemini_api: { configured: isGeminiFloorplanConfigured(), model: geminiFpCfg.model },
          vertex: { configured: isVertexGeminiConfigured(), model: vertexFpCfg.model, location: vertexFpCfg.location },
        },
        cloud_image: { configured: Boolean(GOOGLE_GENAI_API_KEY), default_model: GOOGLE_IMAGE_DEFAULT_MODEL, high_quality_model: GOOGLE_IMAGE_HIGH_QUALITY_MODEL, output_count_per_request: 1, four_image_strategy: "four_independent_calls", synthid_required: true, supported_output_formats: ["image/png", "image/jpeg"] },
        local_image: { adapter: "comfyui", status: comfyui, comfyui_url: COMFYUI_URL, checkpoint: COMFYUI_CHECKPOINT, independent_fallback: true },
        workflow_version: AI_IMAGE_PROVIDER === "vgpumcp" ? "vgpumcp-sdxl-v1" : "stylematch-sdxl-v1",
        panorama_workflow_version: AI_IMAGE_PROVIDER === "vgpumcp" ? "vgpumcp-panorama-erp-v1" : PANORAMA_WORKFLOW_VERSION,
        panorama_input: "front_right_back_left",
        panorama_projection: "equirectangular_2_1",
        panorama_provider: panoramaProvider,
        pano360_cubemap_poles: {
          enabled: PANO360_CUBEMAP_POLES,
          mode: PANO360_CUBEMAP_POLES ? "cubemap_poles_v1" : "legacy_erp_v1",
          pole_stagger_ms: PANO360_POLE_STAGGER_MS,
        },
      });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/ai/style-vision/health") {
      let models = [];
      try {
        const response = await fetch(`${COMFYUI_URL}/object_info/CLIPVisionLoader`);
        if (response.ok) {
          const objectInfo = await response.json();
          models = objectInfo?.CLIPVisionLoader?.input?.required?.clip_name?.[0] || [];
        }
      } catch { /* ComfyUI CLIPVision offline; local PIL/Node trait analyzer handles StyleMix requests. */ }
      const localAnalyzerAvailable = existsSync(join(root, "stylemix-vision.py")) && existsSync(join(root, "stylemix-vision.mjs"));
      return send(req, res, 200, {
        status: models.length || localAnalyzerAvailable ? "ready" : "fallback_only",
        adapter: models.length ? "comfyui_clip_vision" : localAnalyzerAvailable ? "local_pil_trait_analyzer_v1" : "offline_color_geometry_heuristic_v1",
        models,
        confidence_cap: models.length ? null : 59,
        requires_confirmation: true,
        message: models.length ? "CLIP Vision model is available." : localAnalyzerAvailable ? "Local PIL/Node trait analyzer is active for StyleMix image analysis." : "Only low-confidence heuristic candidates are available.",
      });
    }
    req.oidcClaims = await authenticateOidcRequest(req, { issuer: OIDC_ISSUER, audience: OIDC_AUDIENCE });
    if (req.oidcClaims) Object.assign(ctx, requestContext(req));
    req.authUser = getAuthUser(req, false);
    if (req.authUser) {
      ctx.user_id = req.authUser.user_id;
      ctx.user_email = req.authUser.email;
      ctx.member_tier = req.authUser.tier;
    }
    if (req.method === "POST") {
      const memberPayment = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/payment-orders$/);
      const memberOrderConfirm = url.pathname.match(/^\/api\/v1\/stylematch\/payment-orders\/([^/]+)\/confirm$/);
      const memberTwcid = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/twcid\/matches$/);
      const memberTwcidConfirm = url.pathname.match(/^\/api\/v1\/stylematch\/twcid\/matches\/([^/]+)\/confirm$/);
      const memberHandoff = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/governance-handoffs\/v2$/);
      const memberCheckout = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/checkout-session$/);
      const memberSandboxCheckout = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/sandbox-checkout$/);
      const memberUnlockWithPoints = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/unlock-with-points$/);
      const memberImageTask = url.pathname === "/api/v1/ai/image-tasks";
      if (memberPayment || memberOrderConfirm || memberTwcid || (memberTwcidConfirm && req.authUser) || memberHandoff || memberCheckout || memberSandboxCheckout || memberUnlockWithPoints || memberImageTask) {
        if (memberImageTask && ALLOW_ANON_STYLETEST_AI && !req.authUser && !req.oidcClaims) {
          const hasForeignBearer = Boolean(req.headers.authorization && req.headers.authorization !== `Bearer ${LOCAL_TOKEN}`);
          if (!hasForeignBearer) {
            const payload = await readBody(req);
            if (isStyleTestAiPayload(payload)) {
              const anonCtx = {
                ...ctx,
                tenant_id: "public_trial",
                organization_id: "public_trial",
                user_id: "anonymous_style_test",
                user_email: null,
                member_tier: "anonymous_trial",
                case_authorization: null,
                purpose: ctx.purpose || "stylematch_style_test_reference",
                consent_ref: ctx.consent_ref || "consent_style_test_anon",
                trace_id: ctx.trace_id || `tr_anon_st_${Date.now()}`,
                idempotency_key: `anon_style_test:${req.headers["idempotency-key"] || uid("idem")}`,
              };
              const capToken = `aitok_${randomBytes(24).toString("hex")}`;
              const operation = {
                ...(payload.operation && typeof payload.operation === "object" ? payload.operation : {}),
                source_page: "style_test",
                task_scope: "style_test",
              };
              const result = await createImageTask({
                ...payload,
                user_id: undefined,
                stylematch_project_id: null,
                case_code: null,
                operation,
              }, anonCtx);
              db.prepare("UPDATE ai_image_tasks SET capability_token=? WHERE ai_task_id=? AND capability_token IS NULL")
                .run(capToken, result.task.ai_task_id);
              const storedToken = db.prepare("SELECT capability_token FROM ai_image_tasks WHERE ai_task_id=?").get(result.task.ai_task_id)?.capability_token || capToken;
              return send(req, res, result.created ? 202 : 200, { ...result, capability_token: storedToken });
            }
          }
        }
        const member = requireVerifiedMember(req);
        const memberKey = `${member.user_id}:${req.headers["idempotency-key"] || uid("idem")}`;
        if (memberOrderConfirm) {
          const orderId = decodeURIComponent(memberOrderConfirm[1]);
          const orderRow = db.prepare("SELECT * FROM project_payment_orders WHERE order_id=?").get(orderId);
          if (!orderRow) fail("Payment order not found.", "PAYMENT_ORDER_NOT_FOUND", 404);
          const project = assertMemberOwnsProject(orderRow.stylematch_project_id, member);
          const mctx = { ...memberContext(ctx, member, [project.stylematch_project_id, project.case_code]), idempotency_key: memberKey };
          const body = await readBody(req).catch(() => ({}));
          return send(req, res, 200, productionAdapters.confirmSandboxPayment(orderId, body, mctx));
        }
        if (memberTwcidConfirm) {
          const matchId = decodeURIComponent(memberTwcidConfirm[1]);
          const matchRow = db.prepare("SELECT * FROM twcid_match_requests WHERE match_request_id=?").get(matchId);
          if (!matchRow) fail("TWCID match request not found.", "TWCID_MATCH_NOT_FOUND", 404);
          const project = assertMemberOwnsProject(matchRow.stylematch_project_id, member);
          const mctx = { ...memberContext(ctx, member, [project.stylematch_project_id, project.case_code]), idempotency_key: memberKey };
          const body = await readBody(req);
          return send(req, res, 200, productionAdapters.confirmMatch(matchId, body, { ...mctx, tenant_id: matchRow.tenant_id, organization_id: matchRow.organization_id }));
        }
        if (memberPayment || memberTwcid || memberHandoff) {
          const rawBody = await readBody(req);
          const { project: projectSnapshot, ...body } = rawBody && typeof rawBody === "object" ? rawBody : {};
          const project = ensureMemberProject(decodeURIComponent((memberPayment || memberTwcid || memberHandoff)[1]), member, projectSnapshot);
          const mctx = { ...memberContext(ctx, member, [project.stylematch_project_id, project.case_code]), idempotency_key: memberKey };
          if (memberPayment) return send(req, res, 201, await productionAdapters.createPayment(project.stylematch_project_id, { ...body, customer_email: member.email }, mctx));
          // Ruling 2026-10-31 (option c): verified owner suffices for TWCID match; no tier rule.
          if (memberTwcid) return send(req, res, 201, productionAdapters.createMatch(project.stylematch_project_id, body, mctx));
          assertMemberTier(mctx, ["headquarter", "dealer"], "governance_handoff_v2_build");
          return send(req, res, 201, buildHandoffV2(project.stylematch_project_id, body, mctx));
        }
        if (memberCheckout) {
          const task = assertMemberOwnsAiTask(decodeURIComponent(memberCheckout[1]), member);
          const body = await readBody(req).catch(() => ({}));
          if (body?.mode === "sandbox" && !STRIPE_SECRET_KEY) {
            const fulfilled = fulfillCheckoutSession({
              id: `sandbox_${task.ai_task_id}`,
              client_reference_id: task.ai_task_id,
              payment_status: "paid",
              amount_total: 29900,
              currency: "twd",
              metadata: { ai_task_id: task.ai_task_id, mode: "sandbox_dev" },
            });
            return send(req, res, 200, { entitlement: fulfilled, checkout_url: null, sandbox_confirmed: true });
          }
          return send(req, res, 200, await createDownloadCheckout(task.ai_task_id));
        }
        if (memberSandboxCheckout) {
          const task = assertMemberOwnsAiTask(decodeURIComponent(memberSandboxCheckout[1]), member);
          if (task.status !== "completed") fail("The generated file must be completed before checkout.", "AI_TASK_NOT_COMPLETED", 409);
          const body = await readBody(req).catch(() => ({}));
          const method = ["sandbox_dev", "bank_transfer"].includes(body?.payment_method) ? body.payment_method : "sandbox_dev";
          const fulfilled = fulfillCheckoutSession({
            id: `${method}_${task.ai_task_id}`,
            client_reference_id: task.ai_task_id,
            payment_status: "paid",
            amount_total: Number(body?.amount_total) || 29900,
            currency: "twd",
            metadata: { ai_task_id: task.ai_task_id, payment_method: method },
          });
          return send(req, res, 200, { entitlement: fulfilled, payment_method: method, sandbox_confirmed: true });
        }
        if (memberUnlockWithPoints) {
          const task = assertMemberOwnsAiTask(decodeURIComponent(memberUnlockWithPoints[1]), member);
          const currentEntitlement = getDownloadEntitlement(task.ai_task_id);
          if (currentEntitlement.download_unlocked) {
            return send(req, res, 200, {
              status: "ok",
              entitlement: currentEntitlement,
              already_unlocked: true,
              unlocked_by_points: Boolean(currentEntitlement.unlocked_by_points),
              points_charged: 0,
              points_balance_after: pointsLedger.getBalance(member.user_id),
            });
          }
          if (task.status !== "completed") fail("AI 圖片尚未生成完成，無法解鎖下載。", "AI_TASK_NOT_COMPLETED", 409);
          const spend = pointsLedger.spendForFeature({
            userId: member.user_id,
            featureKey: "ai_panorama_360",
            referenceId: `unlock:${task.ai_task_id}`,
            note: `會員點數解鎖高解析檔案 (${task.ai_task_id})`,
          });
          const fulfilled = fulfillCheckoutSession({
            id: `points_${task.ai_task_id}`,
            client_reference_id: task.ai_task_id,
            payment_status: "paid",
            amount_total: spend.charged,
            currency: "points",
            metadata: { ai_task_id: task.ai_task_id, unlocked_by_points: true, tx_id: spend.tx?.tx_id || null },
          });
          return send(req, res, 200, {
            status: "ok",
            entitlement: fulfilled,
            unlocked_by_points: true,
            points_charged: spend.charged,
            points_balance_after: spend.balance_after,
          });
        }
        const { project: projectSnapshot, ...payload } = await readBody(req);
        const projectRef = payload.stylematch_project_id || payload.case_code || null;
        // A snapshot can only claim by stylematch_project_id; case_code refs stay strict (they collide across browsers).
        const project = payload.stylematch_project_id
          ? ensureMemberProject(payload.stylematch_project_id, member, projectSnapshot)
          : (projectRef ? assertMemberOwnsProject(projectRef, member) : null);
        if (payload.operation?.derived_direction_task_id) assertMemberOwnsAiTask(payload.operation.derived_direction_task_id, member);
        const freeStyleTest = isStyleTestAiPayload(payload);
        const mctx = {
          ...memberContext(ctx, member, project ? [project.stylematch_project_id, project.case_code] : []),
          idempotency_key: memberKey,
          charge_member_points: !freeStyleTest,
        };
        // Ruling 2026-10-31 (option c): verified owner suffices; no tier rule. Download stays behind payment (402) or points.
        const result = await createImageTask({ ...payload, user_id: undefined }, mctx);
        return send(req, res, result.created ? 202 : 200, result);
      }
    }
    if (req.method === "GET" && req.authUser && (!String(req.headers["x-tenant-id"] || "").trim() || !String(req.headers["x-server-role"] || "").trim())) {
      const mTaskMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)$/);
      const mEntMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download-entitlement$/);
      const mDlMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download$/);
      const mImgMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/image$/);
      if (mTaskMatch || mEntMatch || mDlMatch || mImgMatch) {
        const aiTaskId = decodeURIComponent((mTaskMatch || mEntMatch || mDlMatch || mImgMatch)[1]);
        const ownedTask = assertMemberOwnsAiTask(aiTaskId, req.authUser);
        if (mEntMatch) {
          return send(req, res, 200, { entitlement: getDownloadEntitlement(ownedTask.ai_task_id) });
        }
        const refreshed = await refreshImageTask(ownedTask.ai_task_id);
        if (mTaskMatch) {
          return send(req, res, 200, { task: serializeImageTask(refreshed) });
        }
        if (mDlMatch) {
          const entitlement = getDownloadEntitlement(ownedTask.ai_task_id);
          if (!entitlement.download_unlocked) fail("Payment is required before downloading this file.", "DOWNLOAD_PAYMENT_REQUIRED", 402);
        }
        if (refreshed.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
        const output = await readImageTaskOutput(refreshed);
        const bytes = output.bytes;
        res.writeHead(200, {
          "Content-Type": output.contentType,
          "Content-Length": bytes.length,
          ...(mDlMatch ? { "Content-Disposition": `attachment; filename="${ownedTask.ai_task_id}.png"`, "Cache-Control": "private, no-store" } : { "Cache-Control": "no-store" }),
          "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"],
          "X-AI-Task-Id": refreshed.ai_task_id,
          "X-Trace-Id": refreshed.trace_id,
        });
        return res.end(bytes);
      }
    }
    const anonStyleTestRead = getAnonymousStyleTestTaskForRead(req, url);
    if (anonStyleTestRead) {
      const refreshed = await refreshImageTask(anonStyleTestRead.row.ai_task_id);
      if (anonStyleTestRead.isImage) {
        if (refreshed.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
        const output = await readImageTaskOutput(refreshed);
        const bytes = output.bytes;
        res.writeHead(200, { "Content-Type": output.contentType, "Content-Length": bytes.length, "Cache-Control": "no-store", "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"], "X-AI-Task-Id": refreshed.ai_task_id, "X-Trace-Id": refreshed.trace_id });
        return res.end(bytes);
      }
      return send(req, res, 200, { task: serializeImageTask(refreshed) });
    }
    const isPublicTrialRoute = url.pathname.startsWith("/api/v1/stylematch/videomcp/")
      || url.pathname === "/api/v1/stylematch/style-test-deliveries"
      || (req.method === "GET" && /^\/api\/v1\/stylematch\/style-test-deliveries\/stbg_[A-Za-z0-9_-]+$/.test(url.pathname))
      || url.pathname === "/api/v1/stylematch/budget-estimate"
      || url.pathname === "/api/v1/stylematch/notifications/email"
      || url.pathname === "/api/v1/stylematch/twcid/members"
      || url.pathname === "/api/v1/points/pricing"
      || url.pathname.startsWith("/api/v1/stylematch/workspace/")
      || (Boolean(req.authUser) && /^\/api\/v1\/stylematch\/(?:projects\/[^/]+\/(?:payment-orders|twcid\/matches|budget-estimate|budget-scenarios|structured-spaces(?::parse)?|layouts(?::generate)?|approved-assets|local-artifacts\/[^/]+|connectors\/[^/]+\/(?:session|packages)|proposal-snapshots|budget-map)|stylemix\/analyze|payment-orders\/[^/]+\/confirm|twcid\/matches\/[^/]+\/confirm|structured-spaces\/[^/]+\/(?:approve|corrections)|layouts\/[^/]+\/approve|approved-assets\/[^/]+\/approve|local-artifacts\/[^/]+\/approve|proposal-snapshots\/[^/]+\/approve|connectors\/[^/]+\/(?:scenes|render)|viewsets\/validate)/.test(url.pathname));
    const isAuthOrUserRoute = url.pathname.startsWith("/api/v1/auth/") || url.pathname.startsWith("/api/v1/user/") || url.pathname.startsWith("/api/v1/admin/");
    if (!isPublicTrialRoute && !isAuthOrUserRoute) {
      assertRequestContext(req, req.method !== "GET");
    }

    // -------------------------------------------------------------------------
    // Member Points Wallet & Admin Console Endpoints
    // -------------------------------------------------------------------------
    if (req.method === "GET" && url.pathname === "/api/v1/points/pricing") {
      return send(req, res, 200, {
        enforced: pointsLedger.enforced,
        signup_bonus_points: pointsLedger.signupBonusPoints,
        first_login_bonus: pointsLedger.getFirstLoginBonusConfig(),
        pricing: pointsLedger.getPricingCatalog(),
        single_proposal: {
          plan_id: "single",
          price_twd: SINGLE_PROPOSAL_PRICE_TWD,
          list_price_twd: SINGLE_PROPOSAL_LIST_PRICE_TWD,
          promo_active: SINGLE_PROPOSAL_PRICE_TWD < SINGLE_PROPOSAL_LIST_PRICE_TWD,
        },
      });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/points") {
      const user = getAuthUser(req, true);
      const limit = Number(url.searchParams.get("limit")) || 50;
      return send(req, res, 200, pointsLedger.getUserPointsSummary(user.user_id, limit));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/points/spend") {
      const member = requireVerifiedMember(req);
      const body = await readBody(req);
      const result = pointsLedger.spendDirect({
        userId: member.user_id,
        featureKey: body.feature_key,
        referenceId: body.reference_id,
        note: body.note,
      });
      if (!result.already_charged) {
        const costRef = result.transaction?.reference_id || body.reference_id || result.transaction?.tx_id || uid("u_spend");
        pointsLedger.recordUsageCostStart({
          txId: result.transaction?.id ?? null,
          userId: member.user_id,
          email: member.email,
          featureKey: result.feature_key,
          referenceId: costRef,
          pointsCharged: result.cost,
          provider: "local_proposal",
          modelName: result.feature_key,
        });
        pointsLedger.finalizeUsageCost({
          referenceId: costRef,
          status: "completed",
          provider: "local_proposal",
          modelName: result.feature_key,
        });
      }
      return send(req, res, 200, result);
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/members") {
      assertAdminUser(req);
      const q = url.searchParams.get("q") || "";
      return send(req, res, 200, pointsLedger.listAdminMembers({ q }));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/admin/members/topup-by-email") {
      const admin = assertAdminUser(req);
      const body = await readBody(req);
      const amount = Number(body.amount);
      const result = pointsLedger.topupByEmail({
        email: body.email,
        amount,
        note: body.note,
        operatorUserId: admin.user_id,
      });
      return send(req, res, 200, { status: "ok", ...result });
    }

    const adminMemberTopupMatch = url.pathname.match(/^\/api\/v1\/admin\/members\/([^/]+)\/points\/topup$/);
    if (req.method === "POST" && adminMemberTopupMatch) {
      const admin = assertAdminUser(req);
      const targetUserId = decodeURIComponent(adminMemberTopupMatch[1]);
      const body = await readBody(req);
      const amount = Number(body.amount);
      const result = pointsLedger.topupOrAdjust({
        targetUserId,
        amount,
        note: body.note,
        operatorUserId: admin.user_id,
      });
      return send(req, res, 200, { status: "ok", ...result });
    }

    const adminMemberRoleMatch = url.pathname.match(/^\/api\/v1\/admin\/members\/([^/]+)\/role$/);
    if (req.method === "PUT" && adminMemberRoleMatch) {
      assertAdminUser(req);
      const targetUserId = decodeURIComponent(adminMemberRoleMatch[1]);
      const body = await readBody(req);
      const updated = pointsLedger.updateMemberRole({
        targetUserId,
        isAdmin: body.is_admin,
        memberTier: body.member_tier,
      });
      return send(req, res, 200, { status: "ok", user: sanitizeUser(updated) });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/points/transactions") {
      assertAdminUser(req);
      const userId = url.searchParams.get("user_id") || "";
      const txType = url.searchParams.get("tx_type") || "";
      const limit = Number(url.searchParams.get("limit")) || 100;
      return send(req, res, 200, pointsLedger.listAdminTransactions({ userId, txType, limit }));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/usage-costs") {
      assertAdminUser(req);
      const limit = Number(url.searchParams.get("limit")) || 100;
      const userId = url.searchParams.get("user_id") || "";
      const featureKey = url.searchParams.get("feature_key") || "";
      return send(req, res, 200, pointsLedger.listUsageCosts({ limit, userId, featureKey }));
    }

    if (url.pathname === "/api/v1/admin/point-grants/expiries" && ["GET", "POST"].includes(req.method)) {
      const admin = assertAdminUser(req);
      if (req.method === "GET") {
        return send(req, res, 200, pointsLedger.listGrantExpiries({
          status: url.searchParams.get("status") || "",
          userId: url.searchParams.get("user_id") || "",
        }));
      }
      const body = await readBody(req);
      const result = pointsLedger.registerGrantExpiry({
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
      const admin = assertAdminUser(req);
      return send(req, res, 200, { status: "cancelled", ...pointsLedger.cancelGrantExpiry({ id: Number(adminGrantExpiryCancelMatch[1]), operatorUserId: admin.user_id }) });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/ip-audit") {
      assertAdminUser(req);
      const limit = Number(url.searchParams.get("limit")) || 100;
      const flaggedOnly = url.searchParams.get("flagged_only") || "";
      const ip = url.searchParams.get("ip") || "";
      return send(req, res, 200, pointsLedger.listAdminIpAudit({ limit, flaggedOnly, ip }));
    }

    if (req.method === "GET" && url.pathname === "/api/v1/admin/outputs") {
      assertAdminUser(req);
      return send(req, res, 200, adminOutputs.list(Object.fromEntries(url.searchParams)));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/admin/vgpu/warm-renew") {
      assertAdminUser(req);
      const body = await readBody(req);
      const result = await warmManager.manualRenew({
        leaseId: typeof body?.lease_id === "string" ? body.lease_id : undefined,
      });
      return send(req, res, result.status === "error" ? 502 : 200, result);
    }

    if (req.method === "POST" && url.pathname === "/api/v1/admin/vgpu/warm-stop") {
      assertAdminUser(req);
      const body = await readBody(req);
      const result = await warmManager.manualStop({
        leaseId: typeof body?.lease_id === "string" ? body.lease_id : undefined,
        stopAfterCurrent: typeof body?.stop_after_current === "boolean" ? body.stop_after_current : undefined,
      });
      return send(req, res, result.status === "error" ? 502 : 200, result);
    }

    const adminOutputImageMatch = url.pathname.match(/^\/api\/v1\/admin\/outputs\/(image_task|render)\/([^/]+)\/(image|before|thumb)$/);
    if (req.method === "GET" && adminOutputImageMatch) {
      assertAdminUser(req);
      const kind = adminOutputImageMatch[1];
      const id = decodeURIComponent(adminOutputImageMatch[2]);
      const variant = adminOutputImageMatch[3];
      if (variant === "thumb") {
        const thumb = await adminOutputs.readThumb(kind, id);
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
      const output = await adminOutputs.readImage(kind, id, variant);
      res.writeHead(200, {
        "Content-Type": output.contentType || "image/png",
        "Content-Length": output.bytes.length,
        "Cache-Control": "private, no-store",
        "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"],
      });
      return res.end(output.bytes);
    }

    if (req.method === "GET" && url.pathname === "/api/v1/auth/me") {
      const user = getAuthUser(req, true);
      return send(req, res, 200, { user: sanitizeUser(user) });
    }

    // -------------------------------------------------------------------------
    // Phase 2: Auth Endpoints
    // -------------------------------------------------------------------------
    if (req.method === "POST" && url.pathname === "/api/v1/auth/register") {
      const payload = await readBody(req);
      const email = String(payload.email || "").trim().toLowerCase();
      const password = String(payload.password || "");
      const name = String(payload.name || "").trim().slice(0, 60) || email.split("@")[0];
      const realIp = resolveRealClientIp(req);
      const userAgent = String(req.headers["user-agent"] || "");
      enforceRateLimit(`register:ip:${clientIp(req)}`, AUTH_LIMITS.registerPerIp);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) fail("請輸入有效的電子信箱格式。", "INVALID_EMAIL", 400);
      assertPasswordPolicy(password);

      const existingIdentity = db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ?").get(email);
      if (existingIdentity) {
        fail("此信箱已註冊，請直接登入或使用忘記密碼。", "EMAIL_ALREADY_REGISTERED", 409);
      }

      let user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
      pointsLedger.enforceIp24hAccountLimit({
        ip: realIp,
        userId: user?.user_id || null,
        email,
        eventType: "register",
        userAgent,
      });
      const at = now();
      if (!user) {
        const userId = uid("usr");
        db.prepare(`
          INSERT INTO users (user_id, email, email_verified, name, tier, role, token_version, created_at, updated_at)
          VALUES (?, ?, 0, ?, 'free', 'user', 1, ?, ?)
        `).run(userId, email, name, at, at);
        user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId);
      }
      user = pointsLedger.syncEnvAdminFlag(user) || user;

      const hashedPassword = hashPassword(password);
      const identityId = uid("ident");
      db.prepare(`
        INSERT INTO user_identities (identity_id, user_id, provider, provider_uid, credential, identity_data, created_at, updated_at)
        VALUES (?, ?, 'password', ?, ?, '{}', ?, ?)
      `).run(identityId, user.user_id, email, hashedPassword, at, at);

      pointsLedger.recordIpAuditEvent({
        ip: realIp,
        userId: user.user_id,
        email,
        eventType: "register",
        status: "ok",
        userAgent,
      });

      const { code } = issueVerificationToken(user.user_id, email, "email_verify");
      const sendResult = await sendVerificationCodeEmail(email, code, "register");
      const token = signUserToken(user);
      return send(req, res, 201, {
        status: "ok",
        token,
        user: sanitizeUser(user),
        email_sent: sendResult.sent,
        verification_pending: true,
        dev_code: sendResult.dev_code || undefined,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/login") {
      const payload = await readBody(req);
      const email = String(payload.email || "").trim().toLowerCase();
      const password = String(payload.password || "");
      const realIp = resolveRealClientIp(req);
      const userAgent = String(req.headers["user-agent"] || "");
      if (!email || !password) fail("請輸入信箱與密碼。", "CREDENTIALS_REQUIRED", 400);
      enforceRateLimit(`login:ip:${clientIp(req)}`, AUTH_LIMITS.loginPerIp);
      const accountKey = `login:acct:${email}`;
      if (authLimiter.blocked(accountKey, AUTH_LIMITS.loginPerAccount.limit)) enforceRateLimit(accountKey, AUTH_LIMITS.loginPerAccount);

      const identity = db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ?").get(email);
      const passwordOk = verifyPassword(password, identity ? identity.credential : DUMMY_PASSWORD_HASH);
      if (!identity || !passwordOk) {
        enforceRateLimit(accountKey, AUTH_LIMITS.loginPerAccount);
        fail("信箱或密碼錯誤。", "INVALID_CREDENTIALS", 401);
      }
      authLimiter.reset(accountKey);

      let user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(identity.user_id);
      if (!user) fail("使用者主檔不存在。", "USER_NOT_FOUND", 404);
      user = pointsLedger.syncEnvAdminFlag(user) || user;

      pointsLedger.enforceIp24hAccountLimit({
        ip: realIp,
        userId: user.user_id,
        email: user.email,
        eventType: "login_password",
        userAgent,
      });
      pointsLedger.recordIpAuditEvent({
        ip: realIp,
        userId: user.user_id,
        email: user.email,
        eventType: "login_password",
        status: "ok",
        userAgent,
      });

      const firstLoginBonus = Number(user.email_verified) === 1
        ? pointsLedger.maybeGrantFirstLoginBonus({
            userId: user.user_id,
            email: user.email,
            ip: realIp,
            userAgent,
            loginMethod: "password",
          })
        : null;

      const token = signUserToken(user);
      return send(req, res, 200, {
        status: "ok",
        token,
        user: sanitizeUser(user),
        ...(firstLoginBonus !== null ? { first_login_bonus: firstLoginBonus } : {}),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/verify-email") {
      const payload = await readBody(req);
      const authUser = getAuthUser(req, false);
      const email = String(payload.email || authUser?.email || "").trim().toLowerCase();
      const code = String(payload.code || "").trim();
      const realIp = resolveRealClientIp(req);
      const userAgent = String(req.headers["user-agent"] || "");
      if (!email || !code) fail("請提供電子信箱與驗證碼。", "MISSING_VERIFICATION_FIELDS", 400);
      const verifyKey = `code:email_verify:${email}`;
      if (authLimiter.blocked(verifyKey, AUTH_LIMITS.codeFailuresPerEmail.limit)) enforceRateLimit(verifyKey, AUTH_LIMITS.codeFailuresPerEmail);

      const at = now();
      const tokenRow = db.prepare(`
        SELECT * FROM user_verification_tokens
        WHERE email = ? AND code = ? AND token_type = 'email_verify' AND used_at IS NULL AND expires_at > ?
        ORDER BY id DESC LIMIT 1
      `).get(email, code, at);

      if (!tokenRow) {
        enforceRateLimit(verifyKey, AUTH_LIMITS.codeFailuresPerEmail);
        fail("驗證碼無效或已過期，請重新索取。", "INVALID_OR_EXPIRED_CODE", 400);
      }
      authLimiter.reset(verifyKey);

      db.prepare("UPDATE user_verification_tokens SET used_at = ? WHERE id = ?").run(at, tokenRow.id);
      db.prepare("UPDATE users SET email_verified = 1, updated_at = ? WHERE email = ?").run(at, email);

      let user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
      user = pointsLedger.syncEnvAdminFlag(user) || user;
      pointsLedger.enforceIp24hAccountLimit({
        ip: realIp,
        userId: user.user_id,
        email: user.email,
        eventType: "verify_email",
        userAgent,
      });
      pointsLedger.recordIpAuditEvent({
        ip: realIp,
        userId: user.user_id,
        email: user.email,
        eventType: "verify_email",
        status: "ok",
        userAgent,
      });
      const firstLoginBonus = pointsLedger.maybeGrantFirstLoginBonus({
        userId: user.user_id,
        email: user.email,
        ip: realIp,
        userAgent,
        loginMethod: "verify_email",
      });
      const token = signUserToken(user);
      return send(req, res, 200, {
        status: "ok",
        message: "電子信箱驗證成功！",
        token,
        user: sanitizeUser(user),
        first_login_bonus: firstLoginBonus,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/resend-code") {
      const payload = await readBody(req);
      const authUser = getAuthUser(req, false);
      const email = String(payload.email || authUser?.email || "").trim().toLowerCase();
      if (!email) fail("請提供電子信箱。", "MISSING_EMAIL", 400);
      enforceRateLimit(`mail:ip:${clientIp(req)}`, AUTH_LIMITS.mailPerIp);
      enforceRateLimit(`mail:email:${email}`, AUTH_LIMITS.mailPerEmail);

      const user = db.prepare("SELECT * FROM users WHERE email = ? AND email_verified = 0").get(email);
      let sendResult = { sent: false };
      if (user) {
        const { code } = issueVerificationToken(user.user_id, email, "email_verify");
        sendResult = await sendVerificationCodeEmail(email, code, "verify");
        if (!sendResult.sent && !sendResult.dev_code) fail("驗證信寄送失敗，請稍後再試。", "VERIFICATION_EMAIL_FAILED", 503);
      }
      return send(req, res, 200, {
        status: "ok",
        message: "若此信箱尚未完成驗證，驗證碼已重新寄出，請查收信箱。",
        dev_code: sendResult.dev_code || undefined,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/forgot-password") {
      const payload = await readBody(req);
      const email = String(payload.email || "").trim().toLowerCase();
      if (!email) fail("請提供電子信箱。", "MISSING_EMAIL", 400);
      enforceRateLimit(`mail:ip:${clientIp(req)}`, AUTH_LIMITS.mailPerIp);
      enforceRateLimit(`mail:email:${email}`, AUTH_LIMITS.mailPerEmail);

      const identity = db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ?").get(email);
      let sendResult = { sent: false };
      if (identity) {
        const { code } = issueVerificationToken(identity.user_id, email, "password_reset");
        sendResult = await sendVerificationCodeEmail(email, code, "reset");
        if (!sendResult.sent) console.error("[Password Reset] Reset code was not delivered.");
      }
      return send(req, res, 200, {
        status: "ok",
        message: "若此信箱已註冊，重設密碼驗證碼已寄出，請於 15 分鐘內完成重設。",
        dev_code: sendResult.dev_code || undefined,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/reset-password") {
      const payload = await readBody(req);
      const email = String(payload.email || "").trim().toLowerCase();
      const code = String(payload.code || "").trim();
      const newPassword = String(payload.new_password || "");
      if (!email || !code) fail("請提供電子信箱與驗證碼。", "MISSING_VERIFICATION_FIELDS", 400);
      assertPasswordPolicy(newPassword, "新密碼");
      const resetKey = `code:password_reset:${email}`;
      if (authLimiter.blocked(resetKey, AUTH_LIMITS.codeFailuresPerEmail.limit)) enforceRateLimit(resetKey, AUTH_LIMITS.codeFailuresPerEmail);

      const at = now();
      const tokenRow = db.prepare(`
        SELECT * FROM user_verification_tokens
        WHERE email = ? AND code = ? AND token_type = 'password_reset' AND used_at IS NULL AND expires_at > ?
        ORDER BY id DESC LIMIT 1
      `).get(email, code, at);
      const identity = tokenRow && db.prepare("SELECT * FROM user_identities WHERE provider = 'password' AND provider_uid = ? AND user_id = ?").get(email, tokenRow.user_id);
      if (!tokenRow || !identity) {
        enforceRateLimit(resetKey, AUTH_LIMITS.codeFailuresPerEmail);
        fail("驗證碼無效或已過期，請重新索取。", "INVALID_OR_EXPIRED_CODE", 400);
      }
      authLimiter.reset(resetKey);

      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("UPDATE user_verification_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL").run(at, tokenRow.id);
        db.prepare("UPDATE user_identities SET credential = ?, updated_at = ? WHERE id = ?").run(hashPassword(newPassword), at, identity.id);
        db.prepare("UPDATE users SET token_version = token_version + 1, email_verified = 1, updated_at = ? WHERE user_id = ?").run(at, identity.user_id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      authLimiter.reset(`login:acct:${email}`);
      return send(req, res, 200, { status: "ok", message: "密碼已重設，請以新密碼登入。先前的登入狀態已全部失效。" });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/logout") {
      const user = getAuthUser(req, false);
      if (user) db.prepare("UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE user_id = ?").run(now(), user.user_id);
      return send(req, res, 200, { status: "ok" });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/google") {
      const payload = await readBody(req);
      const credential = payload.credential || payload.id_token || payload.token;
      const { user, token, first_login_bonus } = await completeGoogleSignIn(credential, req);
      return send(req, res, 200, {
        status: "ok",
        token,
        user: sanitizeUser(user),
        first_login_bonus,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/google/callback") {
      const publicOrigin = resolveSafePublicOrigin(req);
      const redirectError = (message) => {
        res.writeHead(303, {
          Location: `${publicOrigin}/?google_auth_error=${encodeURIComponent(message)}`,
          "Cache-Control": "no-store",
        });
        return res.end();
      };
      try {
        const params = await readFormBody(req, 65536);
        const bodyCsrf = String(params.get("g_csrf_token") || "").trim();
        const credential = String(params.get("credential") || "").trim();
        if (!bodyCsrf) {
          return redirectError("Google 登入安全驗證失敗（缺少 CSRF Token），請重新登入。");
        }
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
          if (!fromGoogle) {
            return redirectError("Google 登入安全驗證失敗（來源驗證未通過），請重新登入。");
          }
        }
        if (!credential) {
          return redirectError("未收到 Google 登入憑證，請重新嘗試。");
        }
        const { user, token, first_login_bonus } = await completeGoogleSignIn(credential, req);
        const code = issueGoogleExchangeCode({ token, userId: user.user_id, firstLoginBonus: first_login_bonus });
        res.writeHead(303, {
          Location: `${publicOrigin}/?google_auth_code=${encodeURIComponent(code)}`,
          "Cache-Control": "no-store",
        });
        return res.end();
      } catch (error) {
        const safeMessage = error?.status && error.status < 500 && error.message
          ? error.message
          : "Google 登入失敗，請稍後再試。";
        return redirectError(safeMessage);
      }
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/google/exchange") {
      const payload = await readBody(req);
      const entry = consumeGoogleExchangeCode(payload.code);
      const user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(entry.user_id);
      if (!user) fail("找不到會員帳號，請重新登入。", "INVALID_OR_EXPIRED_CODE", 400);
      return send(req, res, 200, {
        status: "ok",
        token: entry.token,
        user: sanitizeUser(user),
        first_login_bonus: entry.first_login_bonus || null,
      });
    }

    // -------------------------------------------------------------------------
    // Phase 2: User Profile & Account Settings Endpoints
    // -------------------------------------------------------------------------
    if (req.method === "GET" && url.pathname === "/api/v1/user/profile") {
      const user = getAuthUser(req, true);
      const identities = db.prepare("SELECT provider, provider_uid, created_at FROM user_identities WHERE user_id = ?").all(user.user_id);
      return send(req, res, 200, {
        user: sanitizeUser(user),
        identities: identities.map((i) => ({
          provider: i.provider,
          provider_uid: i.provider === "password" ? i.provider_uid : (i.provider_uid.slice(0, 4) + "..." + i.provider_uid.slice(-4)),
          created_at: i.created_at,
        })),
      });
    }

    if (req.method === "PUT" && url.pathname === "/api/v1/user/profile") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const at = now();
      const name = payload.name !== undefined ? String(payload.name).trim() : user.name;
      const avatarUrl = payload.avatar_url !== undefined ? String(payload.avatar_url).trim() : user.avatar_url;

      db.prepare("UPDATE users SET name = ?, avatar_url = ?, updated_at = ? WHERE user_id = ?")
        .run(name, avatarUrl, at, user.user_id);
      const updated = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user.user_id);
      return send(req, res, 200, {
        status: "ok",
        user: sanitizeUser(updated),
        message: "個人資料已儲存更新",
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/change-password") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const oldPassword = String(payload.old_password || "");
      const newPassword = String(payload.new_password || "");
      assertPasswordPolicy(newPassword, "新密碼");
      enforceRateLimit(`chpw:user:${user.user_id}`, AUTH_LIMITS.loginPerAccount);

      const identity = db.prepare("SELECT * FROM user_identities WHERE user_id = ? AND provider = 'password'").get(user.user_id);
      const at = now();
      if (identity) {
        if (!verifyPassword(oldPassword, identity.credential)) {
          fail("目前密碼輸入錯誤。", "INVALID_CURRENT_PASSWORD", 400);
        }
        const newHash = hashPassword(newPassword);
        db.prepare("UPDATE user_identities SET credential = ?, updated_at = ? WHERE id = ?").run(newHash, at, identity.id);
      } else {
        const newHash = hashPassword(newPassword);
        const identityId = uid("ident");
        db.prepare(`
          INSERT INTO user_identities (identity_id, user_id, provider, provider_uid, credential, identity_data, created_at, updated_at)
          VALUES (?, ?, 'password', ?, ?, '{}', ?, ?)
        `).run(identityId, user.user_id, user.email, newHash, at, at);
      }

      const nextVersion = (user.token_version || 1) + 1;
      db.prepare("UPDATE users SET token_version = ?, updated_at = ? WHERE user_id = ?").run(nextVersion, at, user.user_id);
      const updated = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user.user_id);
      const newToken = signUserToken(updated);
      return send(req, res, 200, {
        status: "ok",
        token: newToken,
        message: "密碼變更成功！已更新安全連線。",
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/google") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const credential = payload.credential || payload.id_token || payload.token;
      const claims = await verifyGoogleCredential(credential);
      let result;
      try {
        result = bindGoogleIdentity(db, user.user_id, claims, { uid, now });
      } catch (error) {
        if (error instanceof GoogleIdTokenError) fail(error.message, error.code, error.status);
        throw error;
      }
      if (result.status === "already_bound") {
        return send(req, res, 200, { status: "ok", message: "此 Google 帳號已綁定於您的會員身分。" });
      }

      return send(req, res, 200, {
        status: "ok",
        message: "Google 帳號綁定成功！",
      });
    }

    // -------------------------------------------------------------------------
    // Phase 3: Per-User Isolated Space Endpoints
    // -------------------------------------------------------------------------
    if (req.method === "GET" && url.pathname === "/api/v1/user/projects") {
      const user = getAuthUser(req, true);
      const rows = db.prepare(`
        SELECT * FROM stylematch_projects
        WHERE user_id = ? OR (user_id IS NULL AND LOWER(user_email) = ?)
        ORDER BY COALESCE(updated_at, synced_at) DESC, id DESC
      `).all(user.user_id, user.email.toLowerCase());
      return send(req, res, 200, { projects: rows.map(serializeStyleMatchProject) });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/projects/sync") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const database = payload.database || payload;
      const projects = Array.isArray(database.projects) ? database.projects : [];
      const styleTests = Array.isArray(database.styleTests) ? database.styleTests : [];
      const syncedAt = now();
      const imported = { projects: 0, style_tests: 0 };

      db.exec("BEGIN IMMEDIATE");
      try {
        for (const project of projects) {
          if (upsertStyleMatchProject(project, syncedAt, user.user_id)) imported.projects += 1;
        }
        for (const styleTest of styleTests) {
          if (upsertStyleMatchStyleTest(styleTest, syncedAt, user.user_id)) imported.style_tests += 1;
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }

      return send(req, res, 200, {
        status: "synced",
        synced_at: syncedAt,
        imported,
        message: `已成功將 ${imported.projects} 個專案與 ${imported.style_tests} 個風格測驗同步至您的雲端個人空間。`,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/user/generations") {
      const user = getAuthUser(req, true);
      const rows = db.prepare(`
        SELECT * FROM ai_image_tasks
        WHERE user_id = ?
        ORDER BY created_at DESC
      `).all(user.user_id);
      return send(req, res, 200, { tasks: rows.map(serializeImageTask) });
    }

    // Multi-identity binding: Phone SMS OTP & LINE Official binding + Identity unlink
    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/phone/send") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const phone = String(payload.phone || "").trim().replace(/[\s\-()]/g, "");
      if (!/^(?:\+?886|0)?9\d{8}$|^\+?[1-9]\d{7,14}$/.test(phone)) {
        fail("請輸入有效的手機號碼格式（例如 0912345678 或 +886912345678）。", "INVALID_PHONE", 400);
      }
      enforceRateLimit(`phone:otp:user:${user.user_id}`, AUTH_LIMITS.mailPerEmail);
      const normalizedPhone = phone.startsWith("09") && phone.length === 10 ? `+886${phone.slice(1)}` : (phone.startsWith("+") ? phone : `+${phone}`);
      const existingPhoneOwner = db.prepare("SELECT user_id FROM user_identities WHERE provider='phone' AND provider_uid=?").get(normalizedPhone);
      if (existingPhoneOwner && existingPhoneOwner.user_id !== user.user_id) {
        fail("此手機號碼已綁定於其他會員帳號。", "PHONE_ALREADY_BOUND", 409);
      }
      const { code, expiresAt } = issueVerificationToken(user.user_id, `phone:${normalizedPhone}`, "phone_verify");
      let smsDelivered = false;
      const smsWebhook = process.env.SMS_WEBHOOK_URL || "";
      if (smsWebhook) {
        try {
          const smsRes = await fetch(smsWebhook, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(process.env.SMS_WEBHOOK_BEARER ? { Authorization: `Bearer ${process.env.SMS_WEBHOOK_BEARER}` } : {}) },
            body: JSON.stringify({ to: normalizedPhone, message: `StyleMatch AI 手機驗證碼：${code}（15 分鐘內有效）` }),
            signal: AbortSignal.timeout(10000),
          });
          smsDelivered = smsRes.ok;
        } catch { smsDelivered = false; }
      }
      if (!smsDelivered && SMTP_HOST && SMTP_FROM && user.email) {
        try {
          await sendSmtpMail({
            to: user.email,
            subject: "StyleMatch AI 手機驗證碼備援通知",
            text: `您正在綁定手機號碼 ${normalizedPhone}，驗證碼為：${code}（15 分鐘內有效）。`,
            html: `<p>您正在綁定手機號碼 <strong>${normalizedPhone}</strong>，驗證碼為：<strong>${code}</strong>（15 分鐘內有效）。</p>`,
            attachments: [],
          });
        } catch { /* fallback to sandbox preview */ }
      }
      return send(req, res, 200, {
        status: "ok",
        phone: normalizedPhone,
        expires_at: expiresAt,
        sms_delivered: smsDelivered,
        sandbox_mode: !smsDelivered,
        dev_code: !smsDelivered ? code : undefined,
        message: smsDelivered ? `簡訊驗證碼已寄送至 ${normalizedPhone}。` : `尚未串接電信商簡訊閘道；已產生測試驗證碼（15 分鐘內有效）。`,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/phone/verify") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const rawPhone = String(payload.phone || "").trim().replace(/[\s\-()]/g, "");
      const code = String(payload.code || "").trim();
      const normalizedPhone = rawPhone.startsWith("09") && rawPhone.length === 10 ? `+886${rawPhone.slice(1)}` : (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`);
      if (!normalizedPhone || !code) fail("請提供手機號碼與驗證碼。", "MISSING_VERIFICATION_FIELDS", 400);
      const at = now();
      const tokenRow = db.prepare(`
        SELECT * FROM user_verification_tokens
        WHERE user_id=? AND email=? AND code=? AND token_type='phone_verify' AND used_at IS NULL AND expires_at>?
        ORDER BY id DESC LIMIT 1
      `).get(user.user_id, `phone:${normalizedPhone}`, code, at);
      if (!tokenRow) fail("簡訊驗證碼無效或已過期，請重新發送。", "INVALID_OR_EXPIRED_CODE", 400);

      const existing = db.prepare("SELECT * FROM user_identities WHERE provider='phone' AND provider_uid=?").get(normalizedPhone);
      if (existing && existing.user_id !== user.user_id) fail("此手機號碼已綁定於其他帳號。", "PHONE_ALREADY_BOUND", 409);

      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("UPDATE user_verification_tokens SET used_at=? WHERE id=?").run(at, tokenRow.id);
        db.prepare("DELETE FROM user_identities WHERE user_id=? AND provider='phone'").run(user.user_id);
        db.prepare("INSERT INTO user_identities (identity_id,user_id,provider,provider_uid,credential,identity_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
          .run(uid("ident"), user.user_id, "phone", normalizedPhone, null, JSON.stringify({ verified_at: at }), at, at);
        db.exec("COMMIT");
      } catch (err) { db.exec("ROLLBACK"); throw err; }
      return send(req, res, 200, { status: "ok", provider: "phone", phone: normalizedPhone, message: "手機簡訊 OTP 綁定成功！" });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/bind/line") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      let lineUserId = String(payload.line_user_id || payload.line_id || "").trim();
      const displayName = String(payload.display_name || payload.name || "").trim().slice(0, 60);
      if (!lineUserId && payload.id_token && process.env.LINE_CHANNEL_ID) {
        try {
          const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ id_token: String(payload.id_token), client_id: process.env.LINE_CHANNEL_ID }),
          });
          const verified = await verifyRes.json();
          if (verifyRes.ok && verified.sub) lineUserId = verified.sub;
        } catch { /* fall through to validation */ }
      }
      if (!lineUserId || lineUserId.length < 3 || lineUserId.length > 80) {
        fail("請輸入有效的 LINE User ID 或官方帳號綁定識別碼（至少 3 字元）。", "INVALID_LINE_ID", 400);
      }
      const existing = db.prepare("SELECT * FROM user_identities WHERE provider='line' AND provider_uid=?").get(lineUserId);
      if (existing && existing.user_id !== user.user_id) fail("此 LINE 帳號已綁定於其他會員。", "LINE_ALREADY_BOUND", 409);
      const at = now();
      db.prepare("DELETE FROM user_identities WHERE user_id=? AND provider='line'").run(user.user_id);
      db.prepare("INSERT INTO user_identities (identity_id,user_id,provider,provider_uid,credential,identity_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(uid("ident"), user.user_id, "line", lineUserId, null, JSON.stringify({ display_name: displayName || lineUserId, bound_at: at }), at, at);
      return send(req, res, 200, { status: "ok", provider: "line", line_user_id: lineUserId, message: "LINE 官方帳號連動綁定成功！" });
    }

    const identityDeleteMatch = url.pathname.match(/^\/api\/v1\/user\/identities\/(phone|line|google)$/);
    if (req.method === "DELETE" && identityDeleteMatch) {
      const user = getAuthUser(req, true);
      const provider = identityDeleteMatch[1];
      const total = db.prepare("SELECT COUNT(*) count FROM user_identities WHERE user_id=?").get(user.user_id).count;
      if (total <= 1) fail("無法解除唯一的登入身分綁定。", "CANNOT_UNBIND_LAST_IDENTITY", 409);
      const resDel = db.prepare("DELETE FROM user_identities WHERE user_id=? AND provider=?").run(user.user_id, provider);
      return send(req, res, 200, { status: "ok", provider, removed: Number(resDel.changes) > 0, message: `已解除 ${provider} 身分綁定` });
    }

    // User Subscription & Point Balance (SQLite-persisted)
    if (req.method === "GET" && url.pathname === "/api/v1/user/subscription") {
      const user = getAuthUser(req, true);
      const wallet = pointsLedger.ensureWallet(user.user_id);
      let sub = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
      if (!sub) {
        const at = now();
        const planId = ["free", "single", "pro", "business"].includes(user.tier) ? user.tier : "free";
        db.prepare("INSERT INTO user_subscriptions (user_id,plan_id,point_balance,status,auto_renew,billing_cycle,updated_at) VALUES (?,?,?,'active',0,'monthly',?)")
          .run(user.user_id, planId, Number(wallet?.balance ?? 0), at);
        sub = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
      } else {
        sub = { ...sub, point_balance: Number(wallet?.balance ?? sub.point_balance ?? 0) };
      }
      return send(req, res, 200, { subscription: { ...sub, auto_renew: Boolean(sub.auto_renew) } });
    }

    if (req.method === "PUT" && url.pathname === "/api/v1/user/subscription") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const planId = ["free", "single", "pro", "business"].includes(payload.plan_id) ? payload.plan_id : "free";
      const existing = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
      const wallet = pointsLedger.ensureWallet(user.user_id);
      const nextPoints = Number(wallet?.balance ?? existing?.point_balance ?? 0);
      const autoRenew = payload.auto_renew !== undefined ? (payload.auto_renew ? 1 : 0) : (existing?.auto_renew ?? 0);
      const billingCycle = ["monthly", "yearly", "one_time"].includes(payload.billing_cycle) ? payload.billing_cycle : (existing?.billing_cycle || "monthly");
      const at = now();
      db.prepare(`
        INSERT INTO user_subscriptions (user_id,plan_id,point_balance,status,auto_renew,billing_cycle,updated_at)
        VALUES (?,?,?,'active',?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET plan_id=excluded.plan_id,point_balance=excluded.point_balance,auto_renew=excluded.auto_renew,billing_cycle=excluded.billing_cycle,updated_at=excluded.updated_at
      `).run(user.user_id, planId, nextPoints, autoRenew, billingCycle, at);
      db.prepare("UPDATE users SET tier=?,updated_at=? WHERE user_id=?").run(planId, at, user.user_id);
      const updated = db.prepare("SELECT * FROM user_subscriptions WHERE user_id=?").get(user.user_id);
      return send(req, res, 200, { status: "ok", subscription: { ...updated, auto_renew: Boolean(updated.auto_renew) }, user: sanitizeUser(db.prepare("SELECT * FROM users WHERE user_id=?").get(user.user_id)) });
    }

    // User Payment Methods & Billing Preferences (PCI-safe: brand/last4/bank_transfer/invoice only, never raw PAN/CVV)
    if (req.method === "GET" && url.pathname === "/api/v1/user/payment-methods") {
      const user = getAuthUser(req, true);
      const methods = db.prepare("SELECT * FROM user_payment_methods WHERE user_id=? ORDER BY is_default DESC, created_at DESC").all(user.user_id)
        .map((m) => ({ ...m, is_default: Boolean(m.is_default) }));
      return send(req, res, 200, { payment_methods: methods, stripe_configured: Boolean(STRIPE_SECRET_KEY) });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/user/payment-methods") {
      const user = getAuthUser(req, true);
      const payload = await readBody(req);
      const methodType = ["card_summary", "bank_transfer", "company_invoice"].includes(payload.method_type) ? payload.method_type : "bank_transfer";
      const label = String(payload.label || "").trim().slice(0, 80);
      if (!label) fail("請輸入付款方式名稱或備註。", "PAYMENT_METHOD_LABEL_REQUIRED", 400);
      const last4 = payload.last4 ? String(payload.last4).replace(/\D/g, "").slice(-4) : null;
      const bankCode = payload.bank_code ? String(payload.bank_code).trim().slice(0, 12) : null;
      const accountSuffix = payload.account_suffix ? String(payload.account_suffix).replace(/\D/g, "").slice(-5) : null;
      const invoiceTitle = payload.invoice_title ? String(payload.invoice_title).trim().slice(0, 80) : null;
      const taxId = payload.tax_id ? String(payload.tax_id).replace(/\D/g, "").slice(0, 10) : null;
      const billingEmail = payload.billing_email ? String(payload.billing_email).trim().slice(0, 120) : user.email;
      const isDefault = payload.is_default === true ? 1 : 0;
      const methodId = uid("pm");
      const at = now();
      db.exec("BEGIN IMMEDIATE");
      try {
        if (isDefault) db.prepare("UPDATE user_payment_methods SET is_default=0 WHERE user_id=?").run(user.user_id);
        db.prepare(`INSERT INTO user_payment_methods (method_id,user_id,method_type,label,brand,last4,exp_month,exp_year,bank_code,account_suffix,invoice_title,tax_id,billing_email,is_default,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(methodId, user.user_id, methodType, label, payload.brand || null, last4, payload.exp_month ? Number(payload.exp_month) : null, payload.exp_year ? Number(payload.exp_year) : null, bankCode, accountSuffix, invoiceTitle, taxId, billingEmail, isDefault, at, at);
        db.exec("COMMIT");
      } catch (err) { db.exec("ROLLBACK"); throw err; }
      const saved = db.prepare("SELECT * FROM user_payment_methods WHERE method_id=?").get(methodId);
      return send(req, res, 201, { status: "ok", payment_method: { ...saved, is_default: Boolean(saved.is_default) } });
    }

    const paymentMethodItemMatch = url.pathname.match(/^\/api\/v1\/user\/payment-methods\/([^/]+)$/);
    if (req.method === "DELETE" && paymentMethodItemMatch) {
      const user = getAuthUser(req, true);
      const methodId = decodeURIComponent(paymentMethodItemMatch[1]);
      const del = db.prepare("DELETE FROM user_payment_methods WHERE method_id=? AND user_id=?").run(methodId, user.user_id);
      if (!del.changes) fail("找不到此付款方式。", "PAYMENT_METHOD_NOT_FOUND", 404);
      return send(req, res, 200, { status: "ok", deleted: true, method_id: methodId });
    }

    // Workspace Team Members & RBAC Permissions (SQLite-persisted, replacing MyProjects hardcoded mock array)
    if (url.pathname === "/api/v1/stylematch/workspace/members" || url.pathname.startsWith("/api/v1/stylematch/workspace/members/")) {
      const authUser = getAuthUser(req, false);
      if (!authUser) assertWriteAccess(req);
      const ownerId = authUser ? authUser.user_id : (ctx.user_id || "local-owner");
      const existingCount = db.prepare("SELECT COUNT(*) count FROM stylematch_workspace_members WHERE owner_user_id=?").get(ownerId).count;
      if (!existingCount) {
        const at = now();
        db.prepare("INSERT OR IGNORE INTO stylematch_workspace_members (member_id,owner_user_id,name,email,role,scope,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
          .run(uid("wmem"), ownerId, authUser?.name || "Workspace Owner", authUser?.email || "owner@stylematchai.local", "Owner", "方案、付款、成員、專案與整合設定", "active", at, at);
      }
      const memberItemMatch = url.pathname.match(/^\/api\/v1\/stylematch\/workspace\/members\/([^/]+)$/);
      if (req.method === "GET" && !memberItemMatch) {
        const members = db.prepare("SELECT * FROM stylematch_workspace_members WHERE owner_user_id=? ORDER BY CASE role WHEN 'Owner' THEN 0 WHEN 'Admin' THEN 1 WHEN 'Designer' THEN 2 ELSE 3 END, created_at ASC").all(ownerId);
        return send(req, res, 200, { members });
      }
      if (req.method === "POST" && !memberItemMatch) {
        const payload = await readBody(req);
        const name = String(payload.name || "").trim().slice(0, 60);
        const email = String(payload.email || "").trim().toLowerCase();
        const role = ["Owner", "Admin", "Designer", "Viewer"].includes(payload.role) ? payload.role : "Designer";
        const defaultScopes = {
          Owner: "方案、付款、成員、專案與整合設定",
          Admin: "專案管理、案件狀態與報告下載",
          Designer: "需求整理、提案預覽、圖片與材料內容",
          Viewer: "僅檢視指定專案及已發布提案",
        };
        const scope = String(payload.scope || defaultScopes[role]).trim().slice(0, 140);
        if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("請提供有效的成員姓名與 Email。", "INVALID_WORKSPACE_MEMBER", 400);
        const memberId = uid("wmem");
        const at = now();
        db.prepare(`
          INSERT INTO stylematch_workspace_members (member_id,owner_user_id,name,email,role,scope,status,created_at,updated_at)
          VALUES (?,?,?,?,?,?,'active',?,?)
          ON CONFLICT(owner_user_id,email) DO UPDATE SET name=excluded.name,role=excluded.role,scope=excluded.scope,updated_at=excluded.updated_at
        `).run(memberId, ownerId, name, email, role, scope, at, at);
        productionAdapters.authorize({ role: "owner", action: "project:write", resource: `workspace_member:${email}` }, { ...ctx, user_id: ownerId });
        const saved = db.prepare("SELECT * FROM stylematch_workspace_members WHERE owner_user_id=? AND email=?").get(ownerId, email);
        return send(req, res, 201, { member: saved });
      }
      if (req.method === "PUT" && memberItemMatch) {
        const memberId = decodeURIComponent(memberItemMatch[1]);
        const target = db.prepare("SELECT * FROM stylematch_workspace_members WHERE member_id=? AND owner_user_id=?").get(memberId, ownerId);
        if (!target) fail("找不到工作區成員。", "WORKSPACE_MEMBER_NOT_FOUND", 404);
        const payload = await readBody(req);
        const role = ["Owner", "Admin", "Designer", "Viewer"].includes(payload.role) ? payload.role : target.role;
        const scope = payload.scope !== undefined ? String(payload.scope).trim().slice(0, 140) : target.scope;
        const status = ["active", "suspended"].includes(payload.status) ? payload.status : target.status;
        db.prepare("UPDATE stylematch_workspace_members SET role=?,scope=?,status=?,updated_at=? WHERE member_id=?").run(role, scope, status, now(), memberId);
        productionAdapters.authorize({ role: "owner", action: "project:write", resource: `workspace_member:${target.email}` }, { ...ctx, user_id: ownerId });
        return send(req, res, 200, { member: db.prepare("SELECT * FROM stylematch_workspace_members WHERE member_id=?").get(memberId) });
      }
      if (req.method === "DELETE" && memberItemMatch) {
        const memberId = decodeURIComponent(memberItemMatch[1]);
        const target = db.prepare("SELECT * FROM stylematch_workspace_members WHERE member_id=? AND owner_user_id=?").get(memberId, ownerId);
        if (!target) fail("找不到工作區成員。", "WORKSPACE_MEMBER_NOT_FOUND", 404);
        if (target.role === "Owner") fail("無法移除工作區擁有者。", "CANNOT_REMOVE_OWNER", 409);
        db.prepare("DELETE FROM stylematch_workspace_members WHERE member_id=?").run(memberId);
        return send(req, res, 200, { deleted: true, member_id: memberId });
      }
    }

    // Renovation Budget Estimate & Scenario Persistence
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/budget-estimate") {
      enforceRateLimit(`budget-est:ip:${clientIp(req)}`, { limit: 60, windowMs: 10 * 60_000 });
      const payload = await readBody(req);
      const estimate = estimateRenovationBudget(payload);
      const estimateId = uid("budget_est");
      db.prepare("INSERT INTO stylematch_budget_estimates (estimate_id,stylematch_project_id,user_id,payload,created_at) VALUES (?,?,?,?,?)")
        .run(estimateId, payload.stylematch_project_id || null, req.authUser?.user_id || ctx.user_id || null, JSON.stringify(estimate), now());
      return send(req, res, 200, { estimate_id: estimateId, ...estimate });
    }

    const budgetEstimateProjectMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/budget-estimate$/);
    if (req.method === "POST" && budgetEstimateProjectMatch) {
      const projectId = decodeURIComponent(budgetEstimateProjectMatch[1]);
      if (req.authUser) assertMemberOwnsProject(projectId, req.authUser);
      else assertWriteAccess(req);
      const payload = await readBody(req);
      const estimate = estimateRenovationBudget(payload);
      const estimateId = uid("budget_est");
      db.prepare("INSERT INTO stylematch_budget_estimates (estimate_id,stylematch_project_id,user_id,payload,created_at) VALUES (?,?,?,?,?)")
        .run(estimateId, projectId, req.authUser?.user_id || ctx.user_id || null, JSON.stringify(estimate), now());
      return send(req, res, 201, { estimate_id: estimateId, stylematch_project_id: projectId, ...estimate });
    }

    const budgetScenarioMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/budget-scenarios$/);
    if (budgetScenarioMatch && ["GET", "POST", "PUT"].includes(req.method)) {
      const projectId = decodeURIComponent(budgetScenarioMatch[1]);
      if (req.authUser) assertMemberOwnsProject(projectId, req.authUser);
      else if (req.method !== "GET") assertWriteAccess(req);
      if (req.method === "GET") {
        const rows = db.prepare("SELECT * FROM stylematch_budget_scenarios WHERE stylematch_project_id=? ORDER BY version DESC, created_at DESC").all(projectId)
          .map((row) => ({ ...row, items: parseJson(row.items, []) }));
        return send(req, res, 200, { scenarios: rows });
      }
      const payload = await readBody(req);
      const items = Array.isArray(payload.items) ? payload.items : [];
      const name = String(payload.name || "預算情境").trim().slice(0, 120);
      const latest = db.prepare("SELECT MAX(version) max_ver FROM stylematch_budget_scenarios WHERE stylematch_project_id=?").get(projectId)?.max_ver || 0;
      const scenarioId = payload.scenario_id || uid("bscen");
      const version = latest + 1;
      const totalCents = Number.isFinite(Number(payload.total_cents)) ? Math.round(Number(payload.total_cents)) : 0;
      const at = now();
      db.prepare("INSERT INTO stylematch_budget_scenarios (scenario_id,stylematch_project_id,user_id,name,version,parent_scenario_id,items,total_cents,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(scenarioId, projectId, req.authUser?.user_id || ctx.user_id || null, name, version, payload.parent_scenario_id || null, JSON.stringify(items), totalCents, at);
      const saved = db.prepare("SELECT * FROM stylematch_budget_scenarios WHERE scenario_id=?").get(scenarioId);
      return send(req, res, 201, { scenario: { ...saved, items: parseJson(saved.items, []) } });
    }

    // Real Transactional Email Notification Route (SMTP + SQLite + outbox persistence)
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/notifications/email") {
      enforceRateLimit(`notify:ip:${clientIp(req)}`, { limit: 20, windowMs: 10 * 60_000 });
      const payload = await readBody(req);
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
      if (SMTP_HOST && SMTP_FROM) {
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
      return send(req, res, 201, { success: true, notification_id: notificationId, delivery_status: status, provider_message_id: providerMessageId, message: status === "sent" ? `郵件通知已寄至 ${recipient}` : `通知已保存至待寄佇列 (${recipient})` });
    }

    // TWCID Designer Directory & Project Match Listing
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/twcid/members") {
      return send(req, res, 200, { members: productionAdapters.listMembers() });
    }
    const twcidListMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/twcid\/matches$/);
    if (req.method === "GET" && twcidListMatch) {
      const projectId = decodeURIComponent(twcidListMatch[1]);
      if (req.authUser) assertMemberOwnsProject(projectId, req.authUser);
      return send(req, res, 200, { matches: productionAdapters.listMatches(projectId, ctx) });
    }
    const projectOrdersListMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/payment-orders$/);
    if (req.method === "GET" && projectOrdersListMatch) {
      const projectId = decodeURIComponent(projectOrdersListMatch[1]);
      if (req.authUser) assertMemberOwnsProject(projectId, req.authUser);
      return send(req, res, 200, { orders: productionAdapters.listPayments(projectId) });
    }
    const orderConfirmMatch = url.pathname.match(/^\/api\/v1\/stylematch\/payment-orders\/([^/]+)\/confirm$/);
    if (req.method === "POST" && orderConfirmMatch) {
      assertWriteAccess(req);
      const orderId = decodeURIComponent(orderConfirmMatch[1]);
      return send(req, res, 200, productionAdapters.confirmSandboxPayment(orderId, await readBody(req).catch(() => ({})), ctx));
    }
    const isCaseRequest = url.pathname === "/api/v1/isafe/cases"
      || url.pathname === "/api/cases"
      || url.pathname === "/api/v1/outbox-events"
      || url.pathname.startsWith("/api/v1/isafe/cases/")
      || url.pathname.startsWith("/api/cases/")
      || url.pathname.startsWith("/api/v1/project/")
      || (url.pathname.startsWith("/api/v1/ai/image-tasks") && !url.pathname.endsWith("/image"))
      || ["/api/v1/handovers", "/api/handoffs/isafe", "/api/v1/isafe/case-create", "/api/v1/isafe/direct-intakes"].includes(url.pathname);
    if (isCaseRequest) assertCaseRequestContext(req);
    const scopedCaseRequest = url.pathname.match(/^\/(?:api\/v1\/isafe\/cases|api\/cases)\/([^/]+)/);
    if (scopedCaseRequest) assertCaseAuthorization(decodeURIComponent(scopedCaseRequest[1]), ctx);
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/videomcp/capabilities") return send(req, res, 200, videoMcp.capabilities());
    const videoCapabilityToken = req.headers["x-render-capability"]
      || req.headers["x-capability-token"]
      || url.searchParams.get("token")
      || url.searchParams.get("capability_token")
      || null;
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/videomcp/renders") {
      const authMember = req.authUser ? requireVerifiedMember(req) : null;
      const isAnonymousTrial = !authMember && !req.headers.authorization && !req.oidcClaims;
      if (!authMember && !isAnonymousTrial) {
        assertWriteAccess(req);
      }
      const payload = await readBody(req);
      if (authMember && payload.project_id) {
        assertMemberOwnsProject(payload.project_id, authMember);
      } else if (!isAnonymousTrial && payload.project_id) {
        assertStyleMatchCaseAuthorization(payload.project_id, ctx);
      }
      const effectiveCtx = authMember
        ? { ...memberContext(ctx, authMember), member_tier: ["headquarter", "dealer", "certified_member"].includes(authMember.tier) ? authMember.tier : "certified_member" }
        : isAnonymousTrial
          ? { user_id: "anonymous", tenant_id: "public_trial", member_tier: "anonymous_trial", trace_id: `tr_anon_${Date.now()}` }
          : ctx;
      return send(req, res, 201, await videoMcp.create(payload, effectiveCtx, { authenticated: isAuthenticatedRenderUser(req), anonymous: isAnonymousTrial, bypassTrialBudget: Boolean(authMember) }));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/videomcp/mask-suggestions") {
      // CPU-only suggestion; refused with VIDEO_STAGING_DISABLED while the staging flag is off.
      enforceRateLimit(`mask-suggest:ip:${clientIp(req)}`, { limit: 30, windowMs: 10 * 60 * 1000 });
      const payload = await readBody(req);
      return send(req, res, 200, videoMcp.suggestMask(payload));
    }
    const videoRenderRunMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)\/run$/);
    if (req.method === "POST" && videoRenderRunMatch) {
      const renderId = decodeURIComponent(videoRenderRunMatch[1]);
      const body = await readBody(req).catch(() => ({}));
      const token = videoCapabilityToken || body?.capability_token || null;
      const authMember = req.authUser ? requireVerifiedMember(req) : null;
      const isAnonymousTrial = !authMember && ((!req.headers.authorization && !req.oidcClaims) || Boolean(token));
      if (!authMember && !token) {
        assertWriteAccess(req);
      }
      const effectiveCtx = authMember
        ? { ...memberContext(ctx, authMember), member_tier: ["headquarter", "dealer", "certified_member"].includes(authMember.tier) ? authMember.tier : "certified_member" }
        : isAnonymousTrial
          ? { user_id: "anonymous", tenant_id: "public_trial", member_tier: "anonymous_trial", trace_id: `tr_anon_${Date.now()}` }
          : ctx;

      const renderRow = db.prepare("SELECT render_id, user_id, status, render_mode, client_account FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
      let spendResult = null;
      let renderFeatureKey = renderRow?.render_mode === "staging" ? "ai_staging" : "ai_restyle";
      if (authMember && pointsLedger.enforced) {
        if (!renderRow) fail("Video render was not found.", "VIDEO_RENDER_NOT_FOUND", 404);
        if (renderRow.user_id !== authMember.user_id) fail("Only the authenticated creator may run this render.", "VIDEO_RENDER_FORBIDDEN", 403);
        if (renderRow.status !== "awaiting_authorization") fail("Video render is not awaiting authorization.", "VIDEO_RENDER_STATE_INVALID", 409, { status: renderRow.status });
        spendResult = pointsLedger.spendForFeature({
          userId: authMember.user_id,
          featureKey: renderFeatureKey,
          referenceId: renderId,
          note: renderRow.render_mode === "staging" ? "空屋虛擬佈置 (Virtual Staging)" : "實景照片改風格 (Interior Restyle)",
        });
      }

      if (renderRow) {
        pointsLedger.recordUsageCostStart({
          txId: spendResult?.tx?.id ?? null,
          userId: authMember?.user_id || effectiveCtx.user_id || renderRow.user_id || "anonymous",
          email: authMember?.email || null,
          featureKey: renderFeatureKey,
          referenceId: renderId,
          pointsCharged: spendResult?.charged || 0,
          provider: "vgpumcp",
          modelName: VIDEOMCP_BACKEND_NAME,
          colabAccount: renderRow.client_account || null,
        });
      }

      let runResult;
      try {
        runResult = await videoMcp.authorizeAndRun(
          renderId,
          effectiveCtx,
          { authenticated: isAuthenticatedRenderUser(req) },
          { capabilityToken: token, bypassDailyQuota: Boolean(authMember), bypassTrialBudget: Boolean(authMember) }
        );
      } catch (runError) {
        let refundRes = null;
        if (authMember && spendResult?.charged) {
          refundRes = pointsLedger.refundFeature({
            userId: authMember.user_id,
            referenceId: renderId,
            reason: runError?.message || "AI 彩現啟動失敗自動退回點數",
          });
        }
        pointsLedger.finalizeUsageCost({
          referenceId: renderId,
          status: refundRes?.refunded ? "refunded" : "failed",
          pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
          provider: "vgpumcp",
          modelName: VIDEOMCP_BACKEND_NAME,
          colabAccount: renderRow?.client_account || null,
        });
        throw runError;
      }
      return send(req, res, 202, {
        ...runResult,
        ...(spendResult ? { points_charged: spendResult.charged, points_balance_after: spendResult.balance_after, feature_key: renderFeatureKey } : {}),
      });
    }
    const videoRenderImageMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)\/(before|after)$/);
    if (req.method === "GET" && videoRenderImageMatch) {
      // Before/after comparison and download serve only the local verified copy, never ~/Pictures/videomcp directly.
      const effectiveCtx = req.authUser ? { ...ctx, user_id: req.authUser.user_id, tenant_id: DEFAULT_TENANT } : ctx;
      const image = videoMcp.readImage(decodeURIComponent(videoRenderImageMatch[1]), effectiveCtx, videoRenderImageMatch[2], { authenticated: isAuthenticatedRenderUser(req) }, { capabilityToken: videoCapabilityToken });
      res.writeHead(200, { "Content-Type": image.contentType, "Content-Length": image.bytes.length, "Cache-Control": "private, no-store", "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"] });
      return res.end(image.bytes);
    }
    const videoRenderMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)$/);
    if (req.method === "GET" && videoRenderMatch) {
      const renderId = decodeURIComponent(videoRenderMatch[1]);
      const effectiveCtx = req.authUser ? { ...ctx, user_id: req.authUser.user_id, tenant_id: DEFAULT_TENANT } : ctx;
      const statusPayload = await videoMcp.status(renderId, effectiveCtx, { authenticated: isAuthenticatedRenderUser(req) }, { capabilityToken: videoCapabilityToken });
      const isFailureOutcome = ["failed", "failed_verification", "low_change"].includes(statusPayload?.status);
      if (statusPayload?.status === "completed" || isFailureOutcome) {
        recordWarmSettlement(extractWarmReceiptFields(statusPayload));
        const renderJobRow = db.prepare("SELECT user_id, client_account, account_id, created_at, settled_at, actual_cost_units, backend_result FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
        let refundRes = null;
        if (isFailureOutcome && renderJobRow?.user_id && renderJobRow.user_id !== "anonymous") {
          refundRes = pointsLedger.refundFeature({
            userId: renderJobRow.user_id,
            referenceId: renderId,
            reason: statusPayload.message || `AI 彩現未完成 (${statusPayload.status}) 自動退回點數`,
          });
          if (refundRes?.refunded) {
            statusPayload.points_refunded = refundRes.amount;
            statusPayload.points_balance_after = refundRes.balance_after;
          }
        }
        const parsedBackend = parseJson(renderJobRow?.backend_result, {});
        const receiptData = statusPayload.backend?.data?.result?.data || parsedBackend?.data?.result?.data || {};
        const rawGpuSec = receiptData.gpu_seconds ?? receiptData.telemetry?.gpu_seconds;
        const createdMs = Date.parse(renderJobRow?.created_at || "");
        const settledMs = Date.parse(renderJobRow?.settled_at || "") || Date.now();
        const fallbackGpuSec = Number.isFinite(createdMs) ? Number(Math.max(0, (settledMs - createdMs) / 1000).toFixed(2)) : 0;
        const gpuSeconds = Number.isFinite(Number(rawGpuSec)) && Number(rawGpuSec) > 0 ? Number(rawGpuSec) : fallbackGpuSec;
        const computeUnits = Number(
          statusPayload.actual_cost_units
          ?? renderJobRow?.actual_cost_units
          ?? receiptData?.spend?.data?.spent_units
          ?? 0
        ) || 0;
        pointsLedger.finalizeUsageCost({
          referenceId: renderId,
          status: statusPayload.status === "completed" ? "completed" : (refundRes?.refunded ? "refunded" : "failed"),
          pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
          provider: "vgpumcp",
          modelName: VIDEOMCP_BACKEND_NAME,
          colabAccount: statusPayload.account_label || renderJobRow?.client_account || statusPayload.account || renderJobRow?.account_id || null,
          gpuSeconds,
          computeUnits,
          imageCount: statusPayload.status === "completed" ? 1 : 0,
        });
      }
      return send(req, res, 200, statusPayload);
    }
    const videoRenderManualSettleMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)\/manual-settle$/);
    if (req.method === "POST" && videoRenderManualSettleMatch) {
      assertWriteAccess(req);
      assertMemberTier(ctx, ["headquarter"], "video_manual_settle");
      const renderId = decodeURIComponent(videoRenderManualSettleMatch[1]);
      const body = await readBody(req);
      return send(req, res, 200, videoMcp.manualSettleUnknown(renderId, { ...body, ctx }));
    }
    const twcidMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/twcid\/matches$/);
    if (req.method === "POST" && twcidMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "twcid_match_create");
      return send(req, res, 201, productionAdapters.createMatch(decodeURIComponent(twcidMatch[1]), await readBody(req), ctx));
    }
    const twcidConfirm = url.pathname.match(/^\/api\/v1\/stylematch\/twcid\/matches\/([^/]+)\/confirm$/);
    if (req.method === "POST" && twcidConfirm) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "twcid_match_confirm");
      return send(req, res, 200, productionAdapters.confirmMatch(decodeURIComponent(twcidConfirm[1]), await readBody(req), ctx));
    }
    const projectCheckout = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/payment-orders$/);
    if (req.method === "POST" && projectCheckout) {
      assertWriteAccess(req);
      return send(req, res, 201, await productionAdapters.createPayment(decodeURIComponent(projectCheckout[1]), await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/authorization/decisions") {
      assertWriteAccess(req); return send(req, res, 200, productionAdapters.authorize(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/jobs") {
      assertWriteAccess(req); return send(req, res, 201, productionAdapters.enqueue(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/jobs:lease") {
      assertWriteAccess(req); return send(req, res, 200, { job: productionAdapters.leaseJob(await readBody(req), ctx) });
    }
    const finishJobMatch = url.pathname.match(/^\/api\/v1\/jobs\/([^/]+):finish$/);
    if (req.method === "POST" && finishJobMatch) {
      assertWriteAccess(req); return send(req, res, 200, productionAdapters.finishJob(decodeURIComponent(finishJobMatch[1]), await readBody(req)));
    }
    const exchangeMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/connectors\/(revit|ifc|autocad|rhino|blender)\/packages$/);
    if (req.method === "POST" && exchangeMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "connector_package_create");
      return send(req, res, 201, productionAdapters.createConnectorPackage(decodeURIComponent(exchangeMatch[1]), exchangeMatch[2], await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/stylemix/analyze") {
      assertWriteOrVerifiedMember(req);
      if (!req.authUser) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "stylemix_analyze");
      return send(req, res, 200, await analyzeStyleMixImage(await readBody(req), { python: COMFYUI_PYTHON, script: join(root, "stylemix-vision.py") }));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/style-test-deliveries") {
      enforceRateLimit(`style-test-delivery:ip:${clientIp(req)}`, { limit: 20, windowMs: 10 * 60_000 });
      const authHeader = String(req.headers.authorization || "").trim();
      const isAnonymous = !authHeader && !req.oidcClaims;
      if (!isAnonymous && !req.authUser) {
        assertWriteAccess(req);
      }
      const effectiveCtx = isAnonymous
        ? { user_id: "anonymous_lead", tenant_id: "public_trial", member_tier: "anonymous_trial", trace_id: `tr_lead_${Date.now()}` }
        : req.authUser
          ? memberContext(ctx, req.authUser)
          : ctx;
      const deliveryPayload = await readBody(req);
      if (deliveryPayload?.mode === "background") {
        // Background mode: no ai_task_ids; the server generates the 4 images serially and mails when done.
        if (deliveryPayload.ai_task_ids !== undefined) fail("Background deliveries must not carry ai_task_ids.", "REFERENCE_IMAGES_NOT_ALLOWED");
        const email = validateStyleTestLeadAndConsent(deliveryPayload);
        const leadId = upsertStyleTestLead(deliveryPayload, email);
        const queued = styleTestQueue.enqueue({
          leadId,
          styleTestId: deliveryPayload.lead.style_test_id,
          email,
          clientIp: resolveRealClientIp(req),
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
          images_total: STYLE_TEST_IMAGE_TOTAL,
          marketing_consent: deliveryPayload.consent.marketing_consent === true,
          message: `${STYLE_TEST_IMAGE_TOTAL} 張專屬參考圖正在產生，完成後會寄到 ${email}（約 15–30 分鐘，依排隊狀況而定），您可以關閉此頁。`,
        });
      }
      return send(req, res, 201, await deliverStyleTestResult(deliveryPayload, effectiveCtx));
    }
    const styleTestDeliveryStatusMatch = url.pathname.match(/^\/api\/v1\/stylematch\/style-test-deliveries\/(stbg_[A-Za-z0-9_-]+)$/);
    if (req.method === "GET" && styleTestDeliveryStatusMatch) {
      // Read-only status; the unguessable delivery_id is the capability. Returns no PII.
      const view = styleTestQueue.get(decodeURIComponent(styleTestDeliveryStatusMatch[1]));
      if (!view) fail("Style test delivery not found.", "STYLE_TEST_DELIVERY_NOT_FOUND", 404);
      return send(req, res, 200, view);
    }
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/style-test-leads") {
      return send(req, res, 200, {
        leads: listStyleTestLeads(ctx, url.searchParams.get("marketing") === "opted_in"),
      });
    }
    const styleTestLeadPrivacyMatch = url.pathname.match(/^\/api\/v1\/stylematch\/style-test-leads\/([^/]+)\/(withdraw-marketing|delete)$/);
    if (req.method === "POST" && styleTestLeadPrivacyMatch) {
      assertWriteAccess(req);
      return send(req, res, 200, updateStyleTestLeadPrivacy(
        decodeURIComponent(styleTestLeadPrivacyMatch[1]),
        styleTestLeadPrivacyMatch[2],
        ctx
      ));
    }
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/schema") {
      return send(req, res, 200, {
        schema: "StyleMatchAI.LocalSQLite/0.1",
        database: "sqlite",
        tables: [
          "stylematch_projects",
          "stylematch_style_tests",
          "stylematch_knowledge_queries",
          "stylematch_risk_assessments",
          "stylematch_gate_events",
          "stylematch_pgp_packages",
          "structured_space_snapshots",
          "structured_space_corrections",
          "auto_layout_candidates",
          "governance_handoffs_v2",
          "governance_handoff_receipts_v2",
          "isafe_case_creation_proposals",
          "isafe_case_creation_executions",
          "stylematch_approved_assets",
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
      });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/isafe/field-evidence/schema") {
      return send(req, res, 200, { schema_version: fieldEvidence.schemaVersion, authority_boundary: { evidence_input_only: true, state_transition_applied: false, gate_decision_applied: false, payment_execution_applied: false } });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/isafe/external-evidence-providers") {
      return send(req, res, 200, { providers: fieldEvidence.listProviders(ctx) });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/isafe/external-evidence-providers") {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "external_evidence_provider_manage");
      return send(req, res, 201, { provider: fieldEvidence.registerProvider(await readBody(req), ctx) });
    }
    const evidenceRequirementsMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/evidence-requirements$/);
    if (req.method === "GET" && evidenceRequirementsMatch) {
      const projectId = decodeURIComponent(evidenceRequirementsMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx);
      return send(req, res, 200, { requirements: fieldEvidence.listRequirements(projectId, url.searchParams.get("step_id"), ctx) });
    }
    if (req.method === "POST" && evidenceRequirementsMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "evidence_requirement_manage");
      const projectId = decodeURIComponent(evidenceRequirementsMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx);
      return send(req, res, 201, { requirement: fieldEvidence.upsertRequirement(projectId, await readBody(req), ctx) });
    }
    const evidencePackagesMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/evidence-packages(?:\/(manual))?$/);
    if (req.method === "GET" && evidencePackagesMatch) {
      const projectId = decodeURIComponent(evidencePackagesMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx);
      return send(req, res, 200, { packages: fieldEvidence.listPackages(projectId, ctx) });
    }
    if (req.method === "POST" && evidencePackagesMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "certified_member", "general_member"], "evidence_package_submit");
      const projectId = decodeURIComponent(evidencePackagesMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx);
      const payload = await readBody(req); if (payload.isafe_case_id) assertCaseAuthorization(payload.isafe_case_id, ctx);
      const result = fieldEvidence.submitPackage(projectId, payload, ctx, evidencePackagesMatch[2] === "manual" ? "manual" : "external");
      return send(req, res, result.created ? 201 : 200, result);
    }
    const fieldMediaMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/field-media$/);
    if (req.method === "GET" && fieldMediaMatch) { const projectId = decodeURIComponent(fieldMediaMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 200, { media: fieldEvidence.listMedia(projectId, ctx) }); }
    if (req.method === "POST" && fieldMediaMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "certified_member", "general_member"], "field_media_capture"); const projectId = decodeURIComponent(fieldMediaMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { media: fieldEvidence.batchCapture(projectId, await readBody(req), ctx) }); }
    const fieldMediaCorrectionMatch = url.pathname.match(/^\/api\/v1\/isafe\/field-media\/([^/]+)\/corrections$/);
    if (req.method === "GET" && fieldMediaCorrectionMatch) { return send(req, res, 200, { revisions: fieldEvidence.listMediaRevisions(decodeURIComponent(fieldMediaCorrectionMatch[1]), ctx) }); }
    if (req.method === "POST" && fieldMediaCorrectionMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "field_media_correct"); return send(req, res, 201, { media: fieldEvidence.correctMedia(decodeURIComponent(fieldMediaCorrectionMatch[1]), await readBody(req), ctx) }); }    const fieldMediaMapMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/field-media:map$/);
    if (req.method === "POST" && fieldMediaMapMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "field_media_map"); const projectId = decodeURIComponent(fieldMediaMapMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { mappings: fieldEvidence.mapMedia(projectId, await readBody(req), ctx) }); }
    const ncrMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/ncr-candidates$/);
    if (req.method === "GET" && ncrMatch) { const projectId=decodeURIComponent(ncrMatch[1]); assertStyleMatchCaseAuthorization(projectId,ctx); return send(req,res,200,{ncr:fieldEvidence.listNcr(projectId,ctx)}); }
    if (req.method === "POST" && ncrMatch) { assertWriteAccess(req); assertMemberTier(ctx,["headquarter","dealer","certified_member"],"ncr_candidate_create"); const projectId=decodeURIComponent(ncrMatch[1]); assertStyleMatchCaseAuthorization(projectId,ctx); return send(req,res,201,{ncr:fieldEvidence.detectCandidateDefects(projectId,await readBody(req),ctx)}); }
    const ncrReviewMatch = url.pathname.match(/^\/api\/v1\/isafe\/ncr-candidates\/([^/]+)\/review$/);
    if (req.method === "POST" && ncrReviewMatch) { assertWriteAccess(req); assertMemberTier(ctx,["headquarter","dealer"],"ncr_review"); return send(req,res,200,{ncr:fieldEvidence.reviewNcr(decodeURIComponent(ncrReviewMatch[1]),await readBody(req),ctx)}); }
    const capaMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/capa$/);
    if (req.method === "GET" && capaMatch) { const projectId=decodeURIComponent(capaMatch[1]); assertStyleMatchCaseAuthorization(projectId,ctx); return send(req,res,200,{capa:fieldEvidence.listCapa(projectId,ctx)}); }
    if (req.method === "POST" && capaMatch) { assertWriteAccess(req); assertMemberTier(ctx,["headquarter","dealer"],"capa_create"); const projectId=decodeURIComponent(capaMatch[1]); assertStyleMatchCaseAuthorization(projectId,ctx); return send(req,res,201,{capa:fieldEvidence.createCapa(projectId,await readBody(req),ctx)}); }
    const capaCloseMatch = url.pathname.match(/^\/api\/v1\/isafe\/capa\/([^/]+)\/close$/);
    if (req.method === "POST" && capaCloseMatch) { assertWriteAccess(req); assertMemberTier(ctx,["headquarter"],"capa_authorized_close"); return send(req,res,200,{capa:fieldEvidence.closeCapa(decodeURIComponent(capaCloseMatch[1]),await readBody(req),ctx)}); }
    const capaHistoryMatch = url.pathname.match(/^\/api\/v1\/isafe\/capa\/([^/]+)\/history$/);
    if (req.method === "GET" && capaHistoryMatch) { return send(req,res,200,{history:fieldEvidence.listCapaHistory(decodeURIComponent(capaHistoryMatch[1]),ctx)}); }    const capaUpdateMatch = url.pathname.match(/^\/api\/v1\/isafe\/capa\/([^/]+)$/);
    if (req.method === "POST" && capaUpdateMatch) { assertWriteAccess(req); assertMemberTier(ctx,["headquarter","dealer"],"capa_update"); return send(req,res,200,{capa:fieldEvidence.updateCapa(decodeURIComponent(capaUpdateMatch[1]),await readBody(req),ctx)}); }    const constructionLogsMatch = url.pathname.match(/^\/api\/v1\/isafe\/projects\/([^/]+)\/construction-logs$/);
    if (req.method === "GET" && constructionLogsMatch) { const projectId = decodeURIComponent(constructionLogsMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 200, { logs: fieldEvidence.listConstructionLogs(projectId, ctx) }); }
    if (req.method === "POST" && constructionLogsMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "construction_log_generate"); const projectId = decodeURIComponent(constructionLogsMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx); return send(req, res, 201, { log: fieldEvidence.generateConstructionLog(projectId, await readBody(req), ctx) }); }    const evidencePackageReviewMatch = url.pathname.match(/^\/api\/v1\/isafe\/evidence-packages\/([^/]+)\/review$/);
    if (req.method === "POST" && evidencePackageReviewMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "evidence_package_review");
      return send(req, res, 200, { package: fieldEvidence.reviewPackage(decodeURIComponent(evidencePackageReviewMatch[1]), await readBody(req), ctx) });
    }    if (req.method === "GET" && url.pathname === "/api/v1/isafe/governance/trigger-rules") {
      return send(req, res, 200, { rules: listTriggerRules(ctx) });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/isafe/governance/trigger-rules") {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "r9_trigger_rule_manage");
      return send(req, res, 201, upsertTriggerRule(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/local-store/sync") {
      assertWriteAccess(req);
      return send(req, res, 200, syncStyleMatchLocalStore(await readBody(req), ctx));
    }
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/projects") {
      return send(req, res, 200, { projects: listStyleMatchProjects() });
    }
    const structuredSpacesMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/structured-spaces$/);
    const approvedAssetsMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/approved-assets$/);
    const localArtifactsMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/local-artifacts\/(viewset|material_selection|external_scene)$/);
    if (req.method === "GET" && localArtifactsMatch) {
      const projectId = decodeURIComponent(localArtifactsMatch[1]);
      const artifactKind = localArtifactsMatch[2];
      return send(req, res, 200, { schema_version: LOCAL_ARTIFACT_SCHEMA_VERSIONS[artifactKind], artifacts: listLocalArtifacts(projectId, artifactKind, ctx) });
    }
    if (req.method === "POST" && localArtifactsMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "local_artifact_create");
      return send(req, res, 201, createLocalArtifact(decodeURIComponent(localArtifactsMatch[1]), localArtifactsMatch[2], await readBody(req), ctx));
    }
    const localArtifactApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/local-artifacts\/([^/]+)\/approve$/);
    if (req.method === "POST" && localArtifactApproveMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer"], "local_artifact_approve");
      return send(req, res, 200, approveLocalArtifact(decodeURIComponent(localArtifactApproveMatch[1]), await readBody(req), ctx));
    }
    if (req.method === "GET" && approvedAssetsMatch) {
      const projectId = decodeURIComponent(approvedAssetsMatch[1]);
      return send(req, res, 200, { schema_version: APPROVED_ASSET_SCHEMA_VERSION, assets: listApprovedAssets(projectId, ctx) });
    }
    if (req.method === "POST" && approvedAssetsMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "approved_asset_create");
      const projectId = decodeURIComponent(approvedAssetsMatch[1]);
      return send(req, res, 201, createApprovedAsset(projectId, await readBody(req), ctx));
    }
    const approvedAssetApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/approved-assets\/([^/]+)\/approve$/);
    if (req.method === "POST" && approvedAssetApproveMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer"], "approved_asset_approve");
      return send(req, res, 200, approveAsset(decodeURIComponent(approvedAssetApproveMatch[1]), await readBody(req), ctx));
    }
    const floorplanParseMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/structured-spaces:parse$/);
    if (req.method === "POST" && floorplanParseMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "floorplan_parse");
      const projectId = decodeURIComponent(floorplanParseMatch[1]);
      return send(req, res, 201, await parseFloorplan(projectId, await readBody(req), ctx));
    }
    if (req.method === "GET" && structuredSpacesMatch) {
      const projectId = decodeURIComponent(structuredSpacesMatch[1]);
      return send(req, res, 200, { schema_version: SPATIAL_SCHEMA_VERSION, snapshots: listStructuredSpaces(projectId, ctx) });
    }
    if (req.method === "POST" && structuredSpacesMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "structured_space_create");
      const projectId = decodeURIComponent(structuredSpacesMatch[1]);
      return send(req, res, 201, createStructuredSpace(projectId, await readBody(req), ctx));
    }
    const structuredSpaceApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/structured-spaces\/([^/]+)\/approve$/);
    if (req.method === "POST" && structuredSpaceApproveMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer"], "structured_space_approve");
      return send(req, res, 200, approveStructuredSpace(decodeURIComponent(structuredSpaceApproveMatch[1]), await readBody(req), ctx));
    }
    const structuredSpaceCorrectionMatch = url.pathname.match(/^\/api\/v1\/stylematch\/structured-spaces\/([^/]+)\/corrections$/);
    if (req.method === "POST" && structuredSpaceCorrectionMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "structured_space_correct");
      return send(req, res, 201, correctStructuredSpace(decodeURIComponent(structuredSpaceCorrectionMatch[1]), await readBody(req), ctx));
    }
    const autoLayoutMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/layouts$/);
    const autoLayoutGenerateMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/layouts:generate$/);
    if (req.method === "POST" && autoLayoutGenerateMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "auto_layout_generate");
      const projectId = decodeURIComponent(autoLayoutGenerateMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx);
      const payload = await readBody(req);
      const space = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
        .get(payload.structured_space_ref, ctx.tenant_id, ctx.organization_id, projectId);
      if (!space) fail("StructuredSpace snapshot not found for this project.", "STRUCTURED_SPACE_NOT_FOUND", 404);
      const structuredSpace = normalizeStructuredSpace(parseJson(space.payload));
      return send(req, res, 200, { schema_version: LAYOUT_SCHEMA_VERSION, rule_version: LAYOUT_RULE_VERSION, candidates: generateAutoLayoutCandidates(structuredSpace, payload.placements || [], validateLayoutGeometry, payload.context || {}), persisted: false });
    }
    if (req.method === "GET" && autoLayoutMatch) {
      const projectId = decodeURIComponent(autoLayoutMatch[1]);
      return send(req, res, 200, { schema_version: LAYOUT_SCHEMA_VERSION, rule_version: LAYOUT_RULE_VERSION, layouts: listAutoLayouts(projectId, ctx) });
    }
    if (req.method === "POST" && autoLayoutMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "auto_layout_validate");
      const projectId = decodeURIComponent(autoLayoutMatch[1]);
      return send(req, res, 201, createAutoLayout(projectId, await readBody(req), ctx));
    }
    const autoLayoutApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/layouts\/([^/]+)\/approve$/);
    if (req.method === "POST" && autoLayoutApproveMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer"], "auto_layout_approve");
      return send(req, res, 200, approveAutoLayout(decodeURIComponent(autoLayoutApproveMatch[1]), await readBody(req), ctx));
    }
    const sketchupSessionMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/connectors\/sketchup\/session$/);
    if (req.method === "POST" && sketchupSessionMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "external_tool_session");
      return send(req, res, 201, createExternalToolSession(decodeURIComponent(sketchupSessionMatch[1]), { ...(await readBody(req)), tool_type: "sketchup" }, ctx));
    }
    const connectorStatusMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/status$/);
    if (req.method === "GET" && connectorStatusMatch) return send(req, res, 200, getExternalToolSession(decodeURIComponent(connectorStatusMatch[1]), ctx));
    const connectorSceneMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/scenes$/);
    if (req.method === "POST" && connectorSceneMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "external_scene_capture");
      return send(req, res, 201, captureExternalToolScene(decodeURIComponent(connectorSceneMatch[1]), await readBody(req), ctx));
    }
    const connectorLatestSceneMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/scenes\/latest$/);
    if (req.method === "GET" && connectorLatestSceneMatch) return send(req, res, 200, getLatestExternalToolScene(decodeURIComponent(connectorLatestSceneMatch[1]), ctx));
    const connectorRenderMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/render$/);
    if (req.method === "POST" && connectorRenderMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "external_render_round_trip");
      return send(req, res, 202, createExternalRenderRoundTrip(decodeURIComponent(connectorRenderMatch[1]), await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/viewsets/validate") {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "viewset_validate");
      return send(req, res, 200, validateViewSet(await readBody(req)));
    }
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/viewsets/schema") return send(req, res, 200, { schema_version: VIEWSET_SCHEMA_VERSION, selective_retry: true });
    if (req.method === "GET" && ["/api/v1/materials/search", "/api/v1/products/search"].includes(url.pathname)) {
      const type = url.pathname.includes("products") ? "product" : "material";
      return send(req, res, 200, { schema_version: MATERIAL_CATALOG_VERSION, items: searchCatalog({ query: url.searchParams.get("q") || "", category: url.searchParams.get("category") || undefined, style_tag: url.searchParams.get("style_tag") || undefined }).filter((item) => item.type === type) });
    }
    const budgetMapMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/budget-map$/);
    if (req.method === "POST" && budgetMapMatch) { assertWriteOrVerifiedMember(req); const projectId = decodeURIComponent(budgetMapMatch[1]); assertStyleMatchCaseAuthorization(projectId, ctx); const payload = await readBody(req); return send(req, res, 200, { stylematch_project_id: projectId, ...mapBudget(payload.selections, payload.budget) }); }
    const proposalSnapshotMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/proposal-snapshots$/);
    if (req.method === "GET" && proposalSnapshotMatch) {
      const projectId = decodeURIComponent(proposalSnapshotMatch[1]);
      return send(req, res, 200, { schema_version: PROPOSAL_SNAPSHOT_SCHEMA_VERSION, proposals: listProposalSnapshots(projectId, ctx) });
    }
    if (req.method === "POST" && proposalSnapshotMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "proposal_snapshot_create");
      return send(req, res, 201, createProposalSnapshot(decodeURIComponent(proposalSnapshotMatch[1]), await readBody(req), ctx));
    }
    const proposalSnapshotApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/proposal-snapshots\/([^/]+)\/approve$/);
    if (req.method === "POST" && proposalSnapshotApproveMatch) {
      if (!assertWriteOrVerifiedMember(req)) assertMemberTier(ctx, ["headquarter", "dealer"], "proposal_snapshot_approve");
      return send(req, res, 200, approveProposalSnapshot(decodeURIComponent(proposalSnapshotApproveMatch[1]), await readBody(req), ctx));
    }
    const handoffV2Match = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/governance-handoffs\/v2$/);
    if (req.method === "GET" && handoffV2Match) {
      const projectId = decodeURIComponent(handoffV2Match[1]);
      return send(req, res, 200, { schema_version: HANDOFF_V2_SCHEMA_VERSION, handoffs: listHandoffsV2(projectId, ctx) });
    }
    if (req.method === "POST" && handoffV2Match) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "governance_handoff_v2_build");
      const projectId = decodeURIComponent(handoffV2Match[1]);
      return send(req, res, 201, buildHandoffV2(projectId, await readBody(req), ctx));
    }
    const handoffV2ReceiveMatch = url.pathname.match(/^\/api\/v1\/isafe\/intake\/handoffs\/v2\/([^/]+)\/receive$/);
    if (req.method === "POST" && handoffV2ReceiveMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "governance_handoff_v2_receive");
      return send(req, res, 200, receiveHandoffV2(decodeURIComponent(handoffV2ReceiveMatch[1]), await readBody(req), ctx));
    }
    const caseProposalMatch = url.pathname.match(/^\/api\/v1\/isafe\/intake\/handoffs\/v2\/([^/]+)\/case-creation-proposals$/);
    if (req.method === "GET" && caseProposalMatch) {
      return send(req, res, 200, { schema_version: CASE_PROPOSAL_SCHEMA_VERSION, proposals: listCaseCreationProposals(decodeURIComponent(caseProposalMatch[1]), ctx) });
    }
    if (req.method === "POST" && caseProposalMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "case_creation_proposal_create");
      return send(req, res, 201, createCaseCreationProposal(decodeURIComponent(caseProposalMatch[1]), await readBody(req), ctx));
    }
    const caseProposalDecisionMatch = url.pathname.match(/^\/api\/v1\/isafe\/case-creation-proposals\/([^/]+)\/decision$/);
    if (req.method === "POST" && caseProposalDecisionMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "case_creation_proposal_decide");
      return send(req, res, 200, decideCaseCreationProposal(decodeURIComponent(caseProposalDecisionMatch[1]), await readBody(req), ctx));
    }
    const caseProposalExecuteMatch = url.pathname.match(/^\/api\/v1\/isafe\/case-creation-proposals\/([^/]+)\/execute$/);
    if (req.method === "POST" && caseProposalExecuteMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "case_creation_execute");
      return send(req, res, 201, executeCaseCreationProposal(decodeURIComponent(caseProposalExecuteMatch[1]), await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/knowledge-queries") {
      assertWriteAccess(req);
      return send(req, res, 201, recordKnowledgeQuery(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/risk-assessments") {
      assertWriteAccess(req);
      return send(req, res, 201, createRiskAssessment(await readBody(req), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/gate-events") {
      assertWriteAccess(req);
      return send(req, res, 201, createGateEvent(await readBody(req), ctx));
    }
    const styleMatchPgpMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/pgp$/);
    if (req.method === "POST" && styleMatchPgpMatch) {
      assertWriteAccess(req);
      return send(req, res, 201, buildStyleMatchPgpPackage(decodeURIComponent(styleMatchPgpMatch[1]), ctx));
    }
    if (req.method === "POST" && url.pathname === "/api/v1/ai/image-tasks") { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "ai_image_task"); const payload = await readBody(req); assertStyleMatchCaseAuthorization(payload.case_code, ctx); const result = await createImageTask(payload, ctx); return send(req, res, result.created ? 202 : 200, result); }
    const checkoutMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/checkout-session$/);
    if (req.method === "POST" && checkoutMatch) { assertWriteAccess(req); const id = decodeURIComponent(checkoutMatch[1]); assertAiTaskAuthorization(id, ctx); return send(req, res, 200, await createDownloadCheckout(id)); }
    const entitlementMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download-entitlement$/);
    if (req.method === "GET" && entitlementMatch) {
      const id = decodeURIComponent(entitlementMatch[1]);
      assertAiTaskAuthorization(id, ctx);
      const sessionId = url.searchParams.get("session_id");
      if (sessionId) {
        const session = await retrieveStripeSession(sessionId);
        const sessionTaskId = session?.metadata?.ai_task_id || session?.client_reference_id;
        if (sessionTaskId !== id) fail("Checkout session does not belong to this AI task.", "PAYMENT_SESSION_TASK_MISMATCH", 403);
        fulfillCheckoutSession(session);
      }
      return send(req, res, 200, { entitlement: getDownloadEntitlement(id) });
    }
    const imageTaskMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)$/);
    if (req.method === "GET" && imageTaskMatch) { const id = decodeURIComponent(imageTaskMatch[1]); assertAiTaskAuthorization(id, ctx); return send(req, res, 200, { task: serializeImageTask(await refreshImageTask(id)) }); }
    const directionReferencesMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/direction-references$/);
    if (req.method === "GET" && directionReferencesMatch) {
      assertWriteAccess(req);
      const id = decodeURIComponent(directionReferencesMatch[1]);
      assertAiTaskAuthorization(id, ctx);
      const task = await refreshImageTask(id);
      if (task.tenant_id !== ctx.tenant_id || task.organization_id !== ctx.organization_id) fail("Direction task belongs to another tenant", "DIRECTION_SCOPE_MISMATCH", 403);
      const operation = JSON.parse(task.operation_metadata || "{}");
      if (!["stylematch-partial-room-completion-v1", "stylematch-concept-room-v1"].includes(operation.panorama_capture?.workflow_version)) fail("Not a direction completion task", "DIRECTION_TASK_REQUIRED", 400);
      if (task.status !== "completed") fail("方向補生成尚未完成", "DIRECTION_TASK_PENDING", 409);
      const directory = join(dataDir, "panorama-tasks", task.ai_task_id);
      writeFileSync(join(directory, "generated.png"), (await readImageTaskOutput(task)).bytes);
      const result = spawnSync(COMFYUI_PYTHON, [join(root, "scripts", "complete_direction_views.py"), directory], { cwd: root, timeout: 120000, encoding: "utf8", windowsHide: true });
      if (result.error || result.status !== 0) fail("四方向取景或尺寸檢查失敗", "DIRECTION_EXTRACTION_FAILED", 422);
      return send(req, res, 200, { task_id: id, ...JSON.parse(readFileSync(join(directory, "direction-references.json"), "utf8")) });
    }
    const downloadFileMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download$/);
    if (req.method === "GET" && downloadFileMatch) {
      const aiTaskId = decodeURIComponent(downloadFileMatch[1]);
      assertAiTaskAuthorization(aiTaskId, ctx);
      const entitlement = getDownloadEntitlement(aiTaskId);
      if (!entitlement.download_unlocked) fail("Payment is required before downloading this file.", "DOWNLOAD_PAYMENT_REQUIRED", 402);
      const task = await refreshImageTask(aiTaskId);
      if (task.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
      const output = await readImageTaskOutput(task);
      const bytes = output.bytes;
      res.writeHead(200, {
        "Content-Type": output.contentType,
        "Content-Length": bytes.length,
        "Content-Disposition": `attachment; filename="${aiTaskId}.png"`,
        "Cache-Control": "private, no-store",
        "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"],
        "X-AI-Task-Id": task.ai_task_id,
        "X-Trace-Id": task.trace_id,
      });
      return res.end(bytes);
    }
    const imageFileMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/image$/);
    if (req.method === "GET" && imageFileMatch) {
      const task = await refreshImageTask(decodeURIComponent(imageFileMatch[1]));
      if (task.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
      const output = await readImageTaskOutput(task);
      const bytes = output.bytes;
      res.writeHead(200, { "Content-Type": output.contentType, "Content-Length": bytes.length, "Cache-Control": "no-store", "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"], "X-AI-Task-Id": task.ai_task_id, "X-Trace-Id": task.trace_id });
      return res.end(bytes);
    }
    if (req.method === "GET" && ["/api/v1/isafe/cases", "/api/cases"].includes(url.pathname)) {
      const refs = authorizedCaseRefs(ctx);
      const cases = db.prepare("SELECT * FROM cases WHERE tenant_id=? AND organization_id=? ORDER BY id DESC")
        .all(ctx.tenant_id, ctx.organization_id)
        .filter((row) => (refs.has("*") && ctx.server_role === "headquarter") || refs.has(row.isafe_case_id) || refs.has(row.source_case_code))
        .map(serializeCase);
      return send(req, res, 200, { schema_version: SCHEMA_VERSION, authorization: { server_role: ctx.server_role, case_role: ctx.case_role }, cases });
    }
    const parityResponse = await legacyParity.handle(req, url, ctx, assertWriteAccess);
    if (parityResponse) return send(req, res, parityResponse.status, parityResponse.body);
    if (req.method === "POST" && ["/api/v1/handovers", "/api/handoffs/isafe", "/api/v1/isafe/case-create"].includes(url.pathname)) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "case_create"); const payload = await readBody(req); const requestedCase = payload.project?.case_code || payload.data?.case_code || payload.case_code; const refs = authorizedCaseRefs(ctx); if (!requestedCase || (!refs.has(requestedCase) && !(refs.has("*") && ctx.server_role === "headquarter"))) fail("Case authorization does not include the handover case.", "CASE_ACCESS_FORBIDDEN", 403); const result = createHandover(payload, ctx); return send(req, res, result.created ? 201 : 200, result); }
    if (req.method === "POST" && url.pathname === "/api/v1/isafe/direct-intakes") { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "general_member"], "direct_intake"); const result = createDirectIntake(await readBody(req), ctx); return send(req, res, result.created ? 201 : 200, result); }
    if (req.method === "GET" && url.pathname === "/api/v1/outbox-events") return send(req, res, 200, { events: db.prepare("SELECT * FROM outbox_events WHERE tenant_id=? AND organization_id=? ORDER BY id DESC LIMIT 100").all(ctx.tenant_id, ctx.organization_id).map((event) => ({ ...event, data: parseJson(event.data) })) });
    const r9SnapshotMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/r9$/);
    if (req.method === "GET" && r9SnapshotMatch) {
      const id = decodeURIComponent(r9SnapshotMatch[1]);
      return send(req, res, 200, listR9GovernanceObjects(id, ctx));
    }
    const r9RiskMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/risk-states$/);
    if (req.method === "POST" && r9RiskMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "r9_risk_state_record");
      return send(req, res, 201, createGovernanceRiskState(decodeURIComponent(r9RiskMatch[1]), await readBody(req), ctx));
    }
    const r9TriggerMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/trigger-evaluations$/);
    if (req.method === "POST" && r9TriggerMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "r9_trigger_evaluate");
      return send(req, res, 201, createTriggerEvaluation(decodeURIComponent(r9TriggerMatch[1]), await readBody(req), ctx));
    }
    const r9ExternalMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/external-evaluations$/);
    if (req.method === "POST" && r9ExternalMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "r9_external_evaluation_record");
      return send(req, res, 201, createExternalGovernanceEvaluation(decodeURIComponent(r9ExternalMatch[1]), await readBody(req), ctx));
    }
    const r9AuditMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/audit-outputs$/);
    if (req.method === "POST" && r9AuditMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "r9_audit_output_create");
      return send(req, res, 201, createGovernanceAuditOutput(decodeURIComponent(r9AuditMatch[1]), await readBody(req), ctx));
    }
    const r9DecisionMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/decisions$/);
    if (req.method === "POST" && r9DecisionMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "r9_governance_decision_record");
      return send(req, res, 201, createGovernanceDecision(decodeURIComponent(r9DecisionMatch[1]), await readBody(req), ctx));
    }
    const r9NotificationActionMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/notifications\/([^/]+)\/(acknowledge|escalate)$/);
    if (req.method === "POST" && r9NotificationActionMatch) {
      assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "r9_notification_manage");
      return send(req, res, 200, updateGovernanceNotification(decodeURIComponent(r9NotificationActionMatch[1]), decodeURIComponent(r9NotificationActionMatch[2]), r9NotificationActionMatch[3], ctx));
    }
    const caseMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)$/);
    if (req.method === "GET" && caseMatch) { const id = decodeURIComponent(caseMatch[1]); assertCaseScope(id, ctx); assertCaseAuthorization(id, ctx); return send(req, res, 200, { case: getCase(id) }); }
    const pgpMatch = url.pathname.match(/^\/(?:api\/v1\/isafe\/cases|api\/cases)\/([^/]+)\/pgp$/);
    if (req.method === "GET" && pgpMatch) { const id = decodeURIComponent(pgpMatch[1]); assertCaseScope(id, ctx); assertCaseAuthorization(id, ctx); return send(req, res, 200, buildPassport(getCase(id))); }
    const evidenceMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/evidence$/);
    if (req.method === "POST" && evidenceMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer", "certified_member", "general_member"], "evidence_register"); const id = decodeURIComponent(evidenceMatch[1]); assertCaseScope(id, ctx); assertCaseAuthorization(id, ctx); return send(req, res, 201, { case: registerEvidence(id, await readBody(req), ctx) }); }
    const governanceStartMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/governance\/start$/);
    if (req.method === "POST" && governanceStartMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "governance_start"); const id = decodeURIComponent(governanceStartMatch[1]); assertCaseScope(id, ctx); return send(req, res, 200, { case: startGovernance(id, await readBody(req), ctx) }); }
    const gateMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/gates\/evaluate$/);
    if (req.method === "POST" && gateMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter", "dealer"], "gate_evaluate"); const id = decodeURIComponent(gateMatch[1]); assertCaseScope(id, ctx); return send(req, res, 200, { case: evaluateGate(id, await readBody(req), ctx) }); }
    const paymentEligibilityMatch = url.pathname.match(/^\/api\/v1\/isafe\/cases\/([^/]+)\/payment-eligibility\/evaluate$/);
    if (req.method === "POST" && paymentEligibilityMatch) { assertWriteAccess(req); assertMemberTier(ctx, ["headquarter"], "payment_eligibility_evaluate"); const id = decodeURIComponent(paymentEligibilityMatch[1]); assertCaseScope(id, ctx); return send(req, res, 200, { case: evaluatePaymentEligibility(id, await readBody(req), ctx) }); }
    return send(req, res, 404, { code: "ROUTE_NOT_FOUND", message: "Route not found.", trace_id: ctx.trace_id, retryable: false, details: { path: url.pathname } });
  } catch (error) {
    return send(req, res, error.status || 500, { code: error.code || "INTERNAL_ERROR", message: error.message || "Unexpected error.", trace_id: ctx.trace_id, retryable: (error.status || 500) >= 500, details: error.details || {} });
  }
});

// Support chat: drop conversations whose visitor stopped polling (content deleted at once).
const supportSweep = setInterval(() => { try { supportService.sweepOffline(); } catch (error) { console.error("[Support] sweep failed:", error.message); } }, 15_000);
supportSweep.unref();
// Point grant expiry sweeper: once at startup, then every 10 min (unref'd). Each row transitions once under BEGIN IMMEDIATE.
const POINT_GRANT_EXPIRY_SWEEP_MS = Math.max(1_000, Number(process.env.STYLEMATCH_POINT_GRANT_EXPIRY_SWEEP_MS) || 10 * 60_000);
function sweepPointGrantExpiries() {
  try { pointsLedger.processDueGrantExpiries({ log: (line) => console.log(line) }); } catch (error) { console.error("[PointGrantExpiry] sweep failed:", error.message); }
}
sweepPointGrantExpiries();
setInterval(sweepPointGrantExpiries, POINT_GRANT_EXPIRY_SWEEP_MS).unref();
// Retention purge at start and every 6 h (unref'd): expired style-test leads and verification tokens older than 30 days.
scheduleRetentionPurge(db, (leadId) => updateStyleTestLeadPrivacy(leadId, "delete", { member_tier: "headquarter" }));
warmManager.start();
server.listen(PORT, HOST, () => {
  // Restart policy: re-queue deliveries stuck in 'generating' (in-flight image not blindly re-submitted), then drain.
  try {
    const recovered = styleTestQueue.start();
    if (recovered) console.log(`[StyleTestQueue] re-queued ${recovered} interrupted background deliveries`);
  } catch (error) {
    console.error("[StyleTestQueue] start failed:", error.message);
  }
  console.log(`iSAFE R9 / Patent V7 aligned, R5.2-authoritative local API listening on http://${HOST}:${PORT}/api/v1/health`);
});
