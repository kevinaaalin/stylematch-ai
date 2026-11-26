import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectGeneratedImage } from "./ai-quality.mjs";
import {
  ORIG_COMFY_CHECKPOINT,
  isOrigComfyParityEnabled,
  resolveHostBinary,
  selectVgpuSourceRoute as selectVgpuSourceRouteHelper,
} from "./comfy-parity.mjs";
import { GEMINI_IMAGE_MODELS, geminiFloorplanConfig, isGeminiFloorplanConfigured } from "./gemini-image-provider.mjs";
import { createAuthService } from "./modules/auth/auth-facade.mjs";
import { initDatabase } from "./modules/governance/db-bootstrap.mjs";
import { createHandoffProjectService } from "./modules/governance/handoff-project-service.mjs";
import { createIsafeCasesService } from "./modules/governance/isafe-cases-service.mjs";
import { createR9GovernanceService } from "./modules/governance/r9-governance-service.mjs";
import { createSpatialProjectService } from "./modules/governance/spatial-project-service.mjs";
import { createLedgerService } from "./modules/ledger/ledger-facade.mjs";
import { createMediaService } from "./modules/media/media-facade.mjs";
import { createOutputsService } from "./modules/outputs/outputs-facade.mjs";
import { FLOORPLAN_LOCK_WORKFLOW_VERSION, resolveFloorplanProvider, resolveFloorplanTopdownEngine } from "./modules/pipelines/floorplan-lock-pipeline.mjs";
import { createJobRunner } from "./modules/pipelines/job-runner.mjs";
import { isPano360CubemapPolesEnabled, resolvePano360PoleStaggerMs } from "./modules/pipelines/pano360-cubemap-pipeline.mjs";
import { STYLE_TEST_IMAGE_TOTAL, createSmtpMailer, createStyleTestProposalPipeline, isStyleTestAiPayload } from "./modules/pipelines/style-test-proposal-pipeline.mjs";
import { createAdminRoutes } from "./modules/routes/admin-routes.mjs";
import { createAiGenerationRoutes } from "./modules/routes/ai-generation-routes.mjs";
import { createAuthUserRoutes } from "./modules/routes/auth-user-routes.mjs";
import { createHttpHelpers } from "./modules/routes/http-utils.mjs";
import { createIsafeGovernanceRoutes } from "./modules/routes/isafe-governance-routes.mjs";
import { createStyleMatchProjectRoutes } from "./modules/routes/stylematch-project-routes.mjs";
import { createStyleMatchSpatialRoutes } from "./modules/routes/stylematch-spatial-routes.mjs";
import {
  FIXED_TXT2IMG_CANVAS,
  VGPUMCP_TXT2IMG_BACKEND,
  createSiteTrafficTracker,
  createVgpuTxt2ImgProvider,
  createWarmManager,
  extractWarmReceiptFields,
  formatUserErrorMessage,
  resolveWarmRenewConfig,
} from "./modules/vgpu-gateway/index.mjs";
import { createProductionAdapters } from "./production-adapters.mjs";
import { scheduleRetentionPurge } from "./retention-purge.mjs";
import { createRestyleRenderService } from "./modules/pipelines/restyle-render-service.mjs";
import { SDXL_IMG2IMG_BACKEND, SDXL_INPAINT_BACKEND, VIDEOMCP_BACKEND as VIDEOMCP_BACKEND_NAME } from "./modules/pipelines/restyle-prompt-builder.mjs";
import { createSupportService, supportConfigFromEnv } from "./support-chat.mjs";
import { isVertexGeminiConfigured, vertexGeminiConfig } from "./vertex-gemini-image-provider.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const HOST = process.env.ISAFE_API_HOST || "127.0.0.1";
const PORT = Number(process.env.ISAFE_API_PORT || 4180);
const CONCEPT_PANORAMA_VERIFIED = process.env.COMFYUI_CONCEPT_PANORAMA_VERIFIED === "true";
const RUNTIME_SOURCE_SHA256 = createHash("sha256").update(readFileSync(fileURLToPath(import.meta.url))).digest("hex");
const SCHEMA_VERSION = "20260722_R5_2";
const GOVERNANCE_VERSION = "20260820_R9_2_Consolidated";
const IMPLEMENTATION_BASELINE = "20260820_R9_2_Candidate_Implementation";
const DEFAULT_TENANT = "tenant_local_tigi";
const DEFAULT_ORGANIZATION = "org_local_headquarter";
const LOCAL_TOKEN = process.env.ISAFE_LOCAL_TOKEN || randomBytes(32).toString("base64url");
if (!process.env.ISAFE_LOCAL_TOKEN) console.warn("[Auth] ISAFE_LOCAL_TOKEN is not set; using an ephemeral write token. Shared-token write calls are disabled until it is configured.");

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
const PANO360_CUBEMAP_POLES = isPano360CubemapPolesEnabled(process.env);
const PANO360_POLE_STAGGER_MS = resolvePano360PoleStaggerMs(process.env);
const DATABASE_TYPE = process.env.DATABASE_URL?.startsWith("postgres") ? "postgresql" : "sqlite";
const STYLEMATCH_APP_URL = process.env.STYLEMATCH_APP_URL || "http://127.0.0.1:4175";
const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_FROM = process.env.SMTP_FROM || "";
const SCHEMA_VERSIONS = {
  spatialSchemaVersion: "StyleMatch.StructuredSpace/1.0",
  layoutSchemaVersion: "StyleMatch.AutoLayout/1.0",
  layoutRuleVersion: "AL01-rules-1.1",
  proposalSnapshotSchemaVersion: "StyleMatch.ProposalSnapshot/1.0",
  handoffV2SchemaVersion: "StyleMatch.GovernanceHandoff/2.0",
  handoffReceiptSchemaVersion: "iSAFE.HandoffIntakeReceipt/2.0",
  caseProposalSchemaVersion: "iSAFE.CaseCreationProposal/1.0",
  caseExecutionSchemaVersion: "iSAFE.CaseCreationExecution/1.0",
  approvedAssetSchemaVersion: "StyleMatch.ApprovedAsset/1.0",
  externalToolConnectorSchemaVersion: "StyleMatch.ExternalToolConnector/1.0",
  localArtifactSchemaVersions: { viewset: "StyleMatch.ApprovedViewSet/1.0", material_selection: "StyleMatch.MaterialSelection/1.0", external_scene: "StyleMatch.ExternalSceneReference/1.0" },
};
const ALLOWED_ORIGINS = new Set([
  "http://127.0.0.1:3504", "http://localhost:3504", "http://127.0.0.1:4173", "http://localhost:4173",
  "http://127.0.0.1:4174", "http://localhost:4174", "http://127.0.0.1:4175", "http://localhost:4175",
  "http://127.0.0.1:4191", "http://localhost:4191", "https://www.stylematchai.com", "https://stylematchai.com",
  "https://beta.stylematchai.com", "http://stylematch.local",
  ...(process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
]);

const panoramaWorkflowTemplate = JSON.parse(readFileSync(join(root, "workflows", `${PANORAMA_WORKFLOW_VERSION}.api.json`), "utf8"));
const stateMachine = JSON.parse(readFileSync(join(root, "..", "contracts", "isafe-state-machine-r5.2.json"), "utf8"));
const governanceRelease = JSON.parse(readFileSync(join(root, "..", "contracts", "tigi-r9.2-consolidated.json"), "utf8"));
const defaultDataDir = join(root, "data");
const dbPath = process.env.ISAFE_DB_PATH || join(defaultDataDir, "isafe.db");
const dataDir = process.env.ISAFE_DATA_DIR || (process.env.ISAFE_DB_PATH ? dirname(dbPath) : defaultDataDir);
mkdirSync(dataDir, { recursive: true });

const now = () => new Date().toISOString();
const uid = (prefix) => `${prefix}_${randomUUID()}`;
const sha256 = (value) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");
function fail(message, code = "VALIDATION_ERROR", status = 400, details = {}) {
  const error = new Error(message); error.code = code; error.status = status; error.details = details; throw error;
}

const db = initDatabase({ dbPath, schemaVersion: SCHEMA_VERSION, defaultTenant: DEFAULT_TENANT, defaultOrganization: DEFAULT_ORGANIZATION, stateMachine, now });
const ledger = createLedgerService({ db, env: process.env, now, uid, fail });
const productionAdapters = createProductionAdapters(db, {
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "", singleProposalPriceTwd: ledger.singleProposalPriceTwd,
  appUrl: STYLEMATCH_APP_URL, smtpConfigured: Boolean(SMTP_HOST && SMTP_FROM),
  oidcIssuer: process.env.OIDC_ISSUER || "", twcidApiUrl: process.env.TWCID_API_URL || "", databaseType: DATABASE_TYPE,
});

const vgpuTxt2ImgProvider = createVgpuTxt2ImgProvider({ dataDir });
const videoMcp = createRestyleRenderService(db, { dataDir });
const siteTrafficTracker = createSiteTrafficTracker({ db });
const warmRenewConfig = resolveWarmRenewConfig(process.env, { isVgpuConfigured: vgpuTxt2ImgProvider.isConfigured() });
const warmManager = createWarmManager({ provider: vgpuTxt2ImgProvider, trafficTracker: siteTrafficTracker, ...warmRenewConfig });
const recordWarmSettlement = (warmFields) => (warmFields && Object.keys(warmFields).length ? warmManager.recordJobWarmReceipt(warmFields) : warmManager.recordJobSettled());

const mediaService = createMediaService({ db, dataDir, rootDir: root, comfyUrl: COMFYUI_URL, pythonBin: COMFYUI_PYTHON, pdftoppmBin: FLOORPLAN_PDFTOPPM, uid });
const outputs = createOutputsService({ db, dataDir, host: HOST, port: PORT, comfyUrl: COMFYUI_URL, comfyCheckpoint: COMFYUI_CHECKPOINT, now, fail, ledger, readImageTaskOutput: (t) => mediaService.readImageTaskOutput(t) });
const isafeCases = createIsafeCasesService({ db, dataDir, host: HOST, port: PORT, schemaVersion: SCHEMA_VERSION, defaultTenant: DEFAULT_TENANT, defaultOrganization: DEFAULT_ORGANIZATION, stateMachine, now, uid, sha256, fail });
const auth = createAuthService({
  db, env: process.env, now, uid, fail, localToken: LOCAL_TOKEN, defaultTenant: DEFAULT_TENANT, defaultOrganization: DEFAULT_ORGANIZATION,
  mailConfig: createSmtpMailer(process.env).mailConfig, sendSmtpMail: (msg) => styleTestPipeline.sendSmtpMail(msg),
  ledger, getCaseRow: isafeCases.getCaseRow, upsertProject: (...args) => handoffProject.upsertStyleMatchProject(...args), emitEvent: isafeCases.emitEvent,
});
const r9Governance = createR9GovernanceService({ db, schemaVersion: SCHEMA_VERSION, governanceRelease, now, uid, sha256, fail, assertCaseScope: isafeCases.assertCaseScope, assertCaseAuthorization: auth.assertCaseAuthorization, emitEvent: isafeCases.emitEvent });
const handoffProject = createHandoffProjectService({
  db, dataDir, smtpHost: SMTP_HOST, smtpFrom: SMTP_FROM, schemaVersion: SCHEMA_VERSION, schemaVersions: SCHEMA_VERSIONS,
  now, uid, sha256, fail, assertStyleMatchCaseAuthorization: auth.assertStyleMatchCaseAuthorization,
  getCase: isafeCases.getCase, nextCaseId: isafeCases.nextCaseId, emitEvent: isafeCases.emitEvent,
  sendSmtpMail: (msg) => styleTestPipeline.sendSmtpMail(msg), productionAdapters,
});
const spatial = createSpatialProjectService({
  db, dataDir, rootDir: root, comfyPython: COMFYUI_PYTHON, schemaVersions: SCHEMA_VERSIONS,
  defaultAiProvider: AI_IMAGE_PROVIDER, defaultCheckpoint: AI_IMAGE_PROVIDER === "vgpumcp" ? VGPUMCP_TXT2IMG_BACKEND : COMFYUI_CHECKPOINT,
  now, uid, sha256, fail, assertStyleMatchCaseAuthorization: auth.assertStyleMatchCaseAuthorization,
  renderPdfFirstPageToPng: (bytes, opts) => mediaService.renderPdfFirstPageToPng(bytes, opts),
  onTriggerConnectorAiRender: (AI_IMAGE_PROVIDER === "vgpumcp" && vgpuTxt2ImgProvider.isConfigured()) ? ({ aiTaskId, prompt, seed }) => {
    void (async () => {
      try {
        const generated = await vgpuTxt2ImgProvider.generate({ taskId: aiTaskId, prompt, negativePrompt: "low quality, blurry, distorted, watermark", seed, outputDir: join(dataDir, "vgpumcp-txt2img"), onSlotAcquired: () => { recordWarmSettlement(null); db.prepare("UPDATE ai_image_tasks SET status='running',updated_at=? WHERE ai_task_id=? AND status='queued'").run(now(), aiTaskId); } });
        const qualityReport = inspectGeneratedImage({ bytes: generated.bytes, contentType: generated.mimeType, expectedWidth: FIXED_TXT2IMG_CANVAS.width, expectedHeight: FIXED_TXT2IMG_CANVAS.height, outputType: "perspective_draft" });
        const warm = extractWarmReceiptFields(generated);
        recordWarmSettlement({ ...warm, ...(generated.accountId ? { account_id: generated.accountId } : {}), ...(generated.account ? { account_label: generated.account } : {}) });
        db.prepare("UPDATE ai_image_tasks SET status='completed',prompt_id=?,output_path=?,output_mime_type=?,output_sha256=?,quality_report=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?").run(generated.jobId, generated.outputPath, generated.mimeType, generated.sha256, JSON.stringify(qualityReport), JSON.stringify({ backend: generated.backend || VGPUMCP_TXT2IMG_BACKEND, job_id: generated.jobId, ...warm }), now(), aiTaskId);
      } catch (err) { db.prepare("UPDATE ai_image_tasks SET status='failed',error=?,updated_at=? WHERE ai_task_id=?").run(formatUserErrorMessage(err), now(), aiTaskId); }
    })();
  } : null,
});

const jobRunner = createJobRunner({
  db, dataDir, rootDir: root, env: process.env, now, uid, fail, ledger, vgpuGateway: vgpuTxt2ImgProvider, videoMcp, media: mediaService,
  serializeImageTask: outputs.serializeImageTask, assertAiTaskAuthorization: auth.assertAiTaskAuthorization,
  fulfillCheckoutSession: ledger.fulfillCheckoutSession, recordWarmSettlement, panoramaWorkflowTemplate,
  aiConfig: { origComfyParity: ORIG_COMFY_PARITY, checkpoint: COMFYUI_CHECKPOINT, pythonBin: COMFYUI_PYTHON, comfyUrl: COMFYUI_URL, defaultProvider: AI_IMAGE_PROVIDER, conceptPanoramaVerified: CONCEPT_PANORAMA_VERIFIED, panoramaWorkflowVersion: PANORAMA_WORKFLOW_VERSION, googleConfig: { apiKey: GOOGLE_GENAI_API_KEY, defaultModel: GOOGLE_IMAGE_DEFAULT_MODEL, highModel: GOOGLE_IMAGE_HIGH_QUALITY_MODEL } },
});
const styleTestPipeline = createStyleTestProposalPipeline({
  db, dataDir, rootDir: root, env: process.env, now, uid, fail, assertMemberTier: auth.assertMemberTier,
  memberContext: auth.memberContext, createImageTask: jobRunner.createImageTask, refreshImageTask: outputs.refreshImageTask, readImageTaskOutput: mediaService.readImageTaskOutput,
});
const supportService = createSupportService(db, supportConfigFromEnv());

export function selectVgpuSourceRoute(options = {}) {
  return selectVgpuSourceRouteHelper({ ...options, origComfyParity: options.origComfyParity ?? ORIG_COMFY_PARITY, backends: options.backends || { inpaint: SDXL_INPAINT_BACKEND, img2img: SDXL_IMG2IMG_BACKEND, ipadapter: "sdxl-ipadapter-colab", restyle: VIDEOMCP_BACKEND_NAME, txt2img: VGPUMCP_TXT2IMG_BACKEND } });
}

const http = createHttpHelpers({ allowedOrigins: ALLOWED_ORIGINS, fail });
const adminRoutes = createAdminRoutes({ auth, ledger, outputs, supportService, warmManager, productionAdapters, ...http });
const authUserRoutes = createAuthUserRoutes({ auth, ledger, outputs, handoffProject, db, now, env: process.env, ...http, fail });
const aiRoutes = createAiGenerationRoutes({
  auth, ledger, outputs, jobRunner, mediaService, videoMcp, isStyleTestAiPayload, videomcpBackendName: VIDEOMCP_BACKEND_NAME,
  db, dataDir, rootDir: root, comfyUrl: COMFYUI_URL, comfyPython: COMFYUI_PYTHON, ...http, uid, fail,
  aiHealthConfig: {
    defaultTenant: DEFAULT_TENANT, extractWarmReceiptFields, recordWarmSettlement,
    buildDirectionSchema: () => {
      const vgpuConceptReady = AI_IMAGE_PROVIDER === "vgpumcp" && vgpuTxt2ImgProvider.isConfigured();
      return { schema_version: "StyleMatch.DirectionCompletion/1.1", source_sha256: RUNTIME_SOURCE_SHA256, storage_fingerprint: createHash("sha256").update(dbPath).digest("hex"), input_modes: ["partial_direction_completion", "concept_direction_completion"], concept_generation_enabled: CONCEPT_PANORAMA_VERIFIED || vgpuConceptReady, min_photos: (CONCEPT_PANORAMA_VERIFIED || vgpuConceptReady) ? 0 : 1, max_photos: 4, directions: ["front", "right", "back", "left"], review_required: true, semantic_consistency_verified: false };
    },
    buildAiHealth: async () => {
      let comfyui = "offline";
      try { if ((await fetch(`${COMFYUI_URL}/system_stats`)).ok) comfyui = "online"; } catch { /* offline */ }
      const vgpuHealth = vgpuTxt2ImgProvider.health(); const videoCaps = videoMcp.capabilities();
      const floorplanRoute = resolveFloorplanProvider(); const topdownEngine = resolveFloorplanTopdownEngine({ videoRunReady: Boolean(videoCaps.run_enabled) });
      const geminiFpCfg = geminiFloorplanConfig(); const vertexFpCfg = vertexGeminiConfig();
      return {
        status: "ok", adapter: AI_IMAGE_PROVIDER, default_provider: AI_IMAGE_PROVIDER,
        img2img_provider: AI_IMAGE_PROVIDER === "vgpumcp" ? (videoCaps.run_enabled ? (ORIG_COMFY_PARITY ? "vgpumcp_sdxl_parity" : "vgpumcp_restyle_and_sdxl") : "vgpumcp_txt2img") : AI_IMAGE_PROVIDER,
        orig_comfy_parity: ORIG_COMFY_PARITY, comfy_parity_backends: { inpaint: SDXL_INPAINT_BACKEND, img2img: SDXL_IMG2IMG_BACKEND, txt2img: VGPUMCP_TXT2IMG_BACKEND },
        vgpumcp: { ...vgpuHealth, orig_comfy_parity: ORIG_COMFY_PARITY, txt2img_backend: VGPUMCP_TXT2IMG_BACKEND, sdxl_img2img_backend: videoCaps.sdxl_img2img_backend, sdxl_inpaint_backend: videoCaps.sdxl_inpaint_backend, sdxl_ipadapter_backend: videoCaps.sdxl_ipadapter_backend, restyle_backend: videoCaps.backend, staging_backend: videoCaps.staging_backend, run_enabled: Boolean(videoCaps.run_enabled), ...warmManager.getHealthState() },
        floorplan_topdown_lock: { enabled: topdownEngine.engine === "comfy_harness", engine: topdownEngine.engine, mode: topdownEngine.mode, backend: VIDEOMCP_BACKEND_NAME, workflow_version: FLOORPLAN_LOCK_WORKFLOW_VERSION },
        floorplan_image: { configured: Boolean(floorplanRoute.provider), mode: floorplanRoute.mode, active_provider: floorplanRoute.provider, gemini_api: { configured: isGeminiFloorplanConfigured(), model: geminiFpCfg.model }, vertex: { configured: isVertexGeminiConfigured(), model: vertexFpCfg.model, location: vertexFpCfg.location } },
        cloud_image: { configured: Boolean(GOOGLE_GENAI_API_KEY), default_model: GOOGLE_IMAGE_DEFAULT_MODEL, high_quality_model: GOOGLE_IMAGE_HIGH_QUALITY_MODEL, output_count_per_request: 1, four_image_strategy: "four_independent_calls", synthid_required: true, supported_output_formats: ["image/png", "image/jpeg"] },
        local_image: { adapter: "comfyui", status: comfyui, comfyui_url: COMFYUI_URL, checkpoint: COMFYUI_CHECKPOINT, independent_fallback: true },
        workflow_version: AI_IMAGE_PROVIDER === "vgpumcp" ? "vgpumcp-sdxl-v1" : "stylematch-sdxl-v1",
        panorama_workflow_version: AI_IMAGE_PROVIDER === "vgpumcp" ? "vgpumcp-panorama-erp-v1" : PANORAMA_WORKFLOW_VERSION,
        panorama_input: "front_right_back_left", panorama_projection: "equirectangular_2_1",
        panorama_provider: AI_IMAGE_PROVIDER === "vgpumcp" ? "vgpumcp" : AI_IMAGE_PROVIDER === "google_gemini" ? "google_gemini" : "comfyui",
        pano360_cubemap_poles: { enabled: PANO360_CUBEMAP_POLES, mode: PANO360_CUBEMAP_POLES ? "human_eye_pitched_v2" : "legacy_erp_v1", pole_stagger_ms: PANO360_POLE_STAGGER_MS },
        pano360_hybrid: { enabled: true, modes: ["full_6dir_stitch", "pitch_locked_4dir", "ai_polar_4dir"] },
      };
    },
  },
});
const styleMatchRoutes = createStyleMatchProjectRoutes({
  auth, db, handoffProject, productionAdapters, comfyPython: COMFYUI_PYTHON, rootDir: root, ...http, fail, uid,
  styleTestConfig: { styleTestImageTotal: STYLE_TEST_IMAGE_TOTAL, styleTestQueue: styleTestPipeline.queue, validateStyleTestLeadAndConsent: styleTestPipeline.validateStyleTestLeadAndConsent, upsertStyleTestLead: styleTestPipeline.upsertStyleTestLead, deliverStyleTestResult: styleTestPipeline.deliverStyleTestResult, listStyleTestLeads: styleTestPipeline.listStyleTestLeads, updateStyleTestLeadPrivacy: styleTestPipeline.updateStyleTestLeadPrivacy },
});
const spatialRoutes = createStyleMatchSpatialRoutes({ auth, spatial, schemaVersions: SCHEMA_VERSIONS, ...http });
const isafeRoutes = createIsafeGovernanceRoutes({
  auth, isafeCases, r9Governance, handoffProject, productionAdapters, schemaVersions: SCHEMA_VERSIONS, now, ...http, fail,
  platformConfig: { schemaVersion: SCHEMA_VERSION, governanceVersion: GOVERNANCE_VERSION, implementationBaseline: IMPLEMENTATION_BASELINE, governanceRelease, stateMachine, databaseType: DATABASE_TYPE },
});

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const ctx = auth.requestContext(req);
  if (req.method === "OPTIONS") return http.send(req, res, 204, {});
  siteTrafficTracker.recordRequest(req.method, url.pathname);
  try {
    if (await adminRoutes.handlePreAuthSupportAndWebhook(req, res, url) !== false) return;
    if (isafeRoutes.handlePreAuthPlatformRoutes(req, res, url) !== false) return;
    if (await aiRoutes.handlePreAuthAiHealth(req, res, url) !== false) return;

    await auth.attachRequestIdentity(req, ctx);
    if (await styleMatchRoutes.handleMemberProjectPost(req, res, url, ctx) !== false) return;
    if (await aiRoutes.handleMemberOrAnonAiRoutes(req, res, url, ctx) !== false) return;

    if (!http.isPublicTrialRoute(req, url) && !http.isAuthOrUserRoute(url)) auth.assertRequestContext(req, req.method !== "GET");

    if (await adminRoutes.handlePointsAndAdmin(req, res, url) !== false) return;
    if (await authUserRoutes(req, res, url) !== false) return;
    if (await styleMatchRoutes.handleWorkspaceBudgetAndTwcid(req, res, url, ctx) !== false) return;

    http.assertCaseGuard(req, url, ctx, auth);

    if (await aiRoutes.handleVideoMcpRoutes(req, res, url, ctx) !== false) return;
    if (await styleMatchRoutes.handleStyleTestAndGovernanceObjects(req, res, url, ctx) !== false) return;
    if (await spatialRoutes(req, res, url, ctx) !== false) return;
    if (await aiRoutes.handleCaseAiImageRoutes(req, res, url, ctx) !== false) return;
    if (await isafeRoutes.handleGovernanceAndCaseRoutes(req, res, url, ctx) !== false) return;

    return http.send(req, res, 404, { code: "ROUTE_NOT_FOUND", message: "Route not found.", trace_id: ctx.trace_id, retryable: false, details: { path: url.pathname } });
  } catch (error) {
    return http.send(req, res, error.status || 500, { code: error.code || "INTERNAL_ERROR", message: error.message || "Unexpected error.", trace_id: ctx.trace_id, retryable: (error.status || 500) >= 500, details: error.details || {} });
  }
});

const supportSweep = setInterval(() => { try { supportService.sweepOffline(); } catch (error) { console.error("[Support] sweep failed:", error.message); } }, 15_000);
supportSweep.unref();
ledger.startPointGrantExpirySweeper();
scheduleRetentionPurge(db, (leadId) => styleTestPipeline.updateStyleTestLeadPrivacy(leadId, "delete", { member_tier: "headquarter" }));
warmManager.start();
server.listen(PORT, HOST, () => {
  try {
    const recovered = styleTestPipeline.queue.start();
    if (recovered) console.log(`[StyleTestQueue] re-queued ${recovered} interrupted background deliveries`);
  } catch (error) { console.error("[StyleTestQueue] start failed:", error.message); }
  console.log(`iSAFE R9 / Patent V7 aligned, R5.2-authoritative local API listening on http://${HOST}:${PORT}/api/v1/health`);
});
