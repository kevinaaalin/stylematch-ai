import { singleProposalPricing } from './singleProposalPricing.js';
import {
  buildIsafeGovernanceSteps,
  buildIsafeWorkspaceUrl,
  ISAFE_CONTRACT_VERSION,
  normalizeIsafeStage,
} from "@/lib/isafeContract";
import { analyzeProject } from "@/lib/projectAnalysis";
import { requireBusinessPlan } from "@/lib/planAccess";
import { revisionLineage } from "@/lib/revisionLineage";
import { imageResultTransaction } from "@/lib/imageResultTransaction";
import { prepareSubscriptionImage } from './subscriptionImageTransaction.js';
import { accountWallet, subscriptionBalance, chargeSubscriptionImage, generateSubscriptionProposal } from './subscriptionWalletClient.js';
import { validateGeneratedImage } from "@/lib/validateGeneratedImage";
import { runDesignProposalWorkflow } from "@/lib/designProposalWorkflow";
import { calculateBudgetScenario } from "@/lib/budgetScenario";
import { proposalContextIssues } from "@/lib/proposalContext";
import { assetType } from "@/lib/assetCompatibility";
import { compactProjectMedia } from "@/lib/proposalMedia";
import { appendProjectFloorPlan } from './projectFloorPlans.js';
import { assertSpacePhotoCount } from "@/lib/spacePhotoContract";
import { hasLocalSingleProposal, canDeliverLocalSingleProposal, assertSingleProposalSpaceLimit } from './singleProposalPolicy.js';
import { completionRooms } from './proposalImageCompletion.js';
import { encodeLocalDatabase, decodeLocalDatabase } from './localMediaEnvelope.js';
import { mergeProposalHistory } from './proposalHistoryMerge.js';
import { saveImportBackup } from './importBackup.js';

const STORAGE_KEY = "stylematch_local_mvp_v1";
const STORAGE_SCHEMA_VERSION = 4;
const DEFAULT_POINT_BALANCE = 100;
const PROPOSAL_GENERATION_COST = 30;
const STORAGE_EVENT_KEY = "stylematch_local_mvp_event_v1";
const STORAGE_CHANNEL_NAME = "stylematch-local-mvp-sync";
const EXPORT_FORMAT = "stylematch-local-mvp-export";
const EXPORT_VERSION = 1;

let syncChannel;

function getSyncChannel() {
  if (typeof window === "undefined" || typeof window.BroadcastChannel === "undefined") return null;
  if (!syncChannel) syncChannel = new window.BroadcastChannel(STORAGE_CHANNEL_NAME);
  return syncChannel;
}

export const CASE_STAGES = [
  { value: "matched_confirmed", label: "TWCID 媒合已確認", tone: "bg-emerald-100 text-emerald-800" },
  { value: "intake_created", label: "需求建檔", tone: "bg-sky-100 text-sky-800" },
  { value: "ai_review", label: "AI 初評", tone: "bg-violet-100 text-violet-800" },
  { value: "matching", label: "TWCID 媒合中", tone: "bg-amber-100 text-amber-800" },
  { value: "matched", label: "已媒合會員", tone: "bg-emerald-100 text-emerald-800" },
  { value: "isafe_ready", label: "待轉 iSAFE", tone: "bg-orange-100 text-orange-800" },
  { value: "isafe_created", label: "iSAFE 已立案", tone: "bg-teal-100 text-teal-800" },
  { value: "closed", label: "已結案", tone: "bg-stone-200 text-stone-700" },
];

const emptyDatabase = {
  storage_schema_version: STORAGE_SCHEMA_VERSION,
  styleTests: [],
  projects: [],
  isafeCases: [],
  notifications: [],
  auditLogs: [],
  jobs: [],
  point_balance: DEFAULT_POINT_BALANCE,
  point_ledger: [],
};

const legacyStageMap = {
  "需求建檔": "intake_created",
  "AI 初評": "ai_review",
  "TWCID 媒合中": "matching",
  "已媒合會員": "matched",
  "待轉 iSAFE": "isafe_ready",
  "iSAFE 已立案": "isafe_created",
  "已結案": "closed",
};

export function compactProjectData(data) {
  return compactProjectMedia(data);
}

function nowIso() {
  return new Date().toISOString();
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function makeTraceId() {
  return `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function stageExists(stage) {
  return CASE_STAGES.some((item) => item.value === stage);
}

function normalizeStage(stage) {
  if (stageExists(stage)) return stage;
  return legacyStageMap[stage] || "intake_created";
}

function getYear(date = new Date()) {
  return date.getFullYear();
}

function nextSequence(items, field, prefix, year = getYear()) {
  const matcher = new RegExp(`^${prefix}-${year}-(\\d{4})$`);
  const max = items.reduce((highest, item) => {
    const match = String(item[field] || "").match(matcher);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
  return String(max + 1).padStart(4, "0");
}

function nextCaseCode(database) {
  const year = getYear();
  return `SM-${year}-${nextSequence(database.projects || [], "case_code", "SM", year)}`;
}

function nextTwcidMatchId(database) {
  const year = getYear();
  return `TWCID-${year}-${nextSequence(database.projects || [], "twcid_match_id", "TWCID", year)}`;
}

function nextIsafeCaseId(database) {
  const year = getYear();
  return `IS-${year}-${nextSequence(database.projects || [], "isafe_case_id", "IS", year)}`;
}

function makeTimelineEvent({ title, status, actor = "StyleMatch AI", detail = "", at = nowIso(), traceId }) {
  return {
    id: randomId("tl"),
    at,
    title,
    status,
    actor,
    detail,
    trace_id: traceId || makeTraceId(),
  };
}

function makeAuditLog({
  action,
  targetType,
  targetId,
  userId = "local-admin",
  detail = "",
  traceId,
  at = nowIso(),
}) {
  return {
    id: randomId("aud"),
    user_id: userId,
    action,
    target_type: targetType,
    target_id: targetId,
    ip: "localStorage",
    detail,
    trace_id: traceId || makeTraceId(),
    created_at: at,
  };
}

function makeJob({ project, type, status = "queued", detail = "", traceId, at = nowIso() }) {
  return {
    id: randomId("job"),
    project_id: project.project_id,
    case_code: project.case_code,
    type,
    status,
    detail,
    trace_id: traceId || makeTraceId(),
    created_at: at,
    updated_at: at,
  };
}

function serviceMatchStatus(serviceOption) {
  if (serviceOption === "ai_proposal") return "AI 提案流程";
  if (serviceOption === "platform_matching" || serviceOption === "twcid_platform") return "等待 TWCID 媒合";
  return "尚未選擇服務";
}

function initialStageForService(serviceOption) {
  if (["platform_matching", "twcid_platform", "isafe_governance"].includes(serviceOption)) return "matching";
  return "ai_review";
}

function normalizeProject(project, index, styleTests = []) {
  const createdAt = project.created_at || nowIso();
  const id = project.id || randomId("project");
  const projectId = project.project_id || id;
  const caseCode = project.case_code || `SM-${getYear(new Date(createdAt))}-${String(index + 1).padStart(4, "0")}`;
  const traceId = project.trace_id || makeTraceId();
  const stageStatus = normalizeStage(project.stage_status || project.current_stage);
  const timeline = Array.isArray(project.timeline) && project.timeline.length
    ? project.timeline
    : [
        makeTimelineEvent({
          title: "案件建立",
          status: "intake_created",
          actor: "localStorage MVP",
          detail: "由既有資料自動補齊案件時間軸。",
          at: createdAt,
          traceId,
        }),
      ];

  const matchingStyleTest = styleTests.find((test) => test.user_email && test.user_email === project.user_email);
  const compacted = compactProjectData(project);
  return {
    ...compacted,
    id,
    project_id: projectId,
    stylematch_project_id: project.stylematch_project_id || projectId,
    canonical_project_id: project.canonical_project_id || null,
    journey_id: project.journey_id || null,
    handover_id: project.handover_id || null,
    tenant_id: project.tenant_id || "tenant_local_tigi",
    organization_id: project.organization_id || "org_local_headquarter",
    correlation_id: project.correlation_id || traceId,
    case_code: caseCode,
    twcid_match_id: project.twcid_match_id || null,
    isafe_case_id: project.isafe_case_id || null,
    stage_status: stageStatus,
    current_stage: project.isafe_case_id
      ? normalizeIsafeStage(project.isafe_current_stage || project.current_stage)
      : null,
    isafe_current_stage: project.isafe_case_id
      ? normalizeIsafeStage(project.isafe_current_stage || project.current_stage)
      : null,
    gate_status: project.gate_status || "not_started",
    pgp_url: project.pgp_url || "",
    match_status: project.match_status || serviceMatchStatus(project.service_option),
    trace_id: traceId,
    timeline,
    audit_log_ids: Array.isArray(project.audit_log_ids) ? project.audit_log_ids : [],
    created_at: createdAt,
    updated_at: project.updated_at || createdAt,
    analysis: project.analysis || analyzeProject(compacted, matchingStyleTest),
  };
}

function makeIsafeCaseFromProject(project, { traceId, at = nowIso() } = {}) {
  const createdAt = at;
  return {
    id: `isafe_${project.isafe_case_id}`,
    isafe_case_id: project.isafe_case_id,
    isafe_project_id: project.isafe_case_id,
    source_project_id: project.project_id,
    stylematch_project_id: project.stylematch_project_id || project.project_id,
    project_id: project.canonical_project_id || null,
    journey_id: project.journey_id || null,
    handover_id: project.handover_id || null,
    source_case_code: project.case_code,
    source: "StyleMatchAI",
    title: `${project.case_code} iSAFE 監管專案`,
    status: "intake_pending",
    current_stage: "INTAKE_pending",
    gate_status: "intake_pending",
    risk_score: null,
    risk_assessment: {
      value: null,
      status: "pilot_unverified",
      formal: false,
      human_confirmation: false,
      note: "StyleMatch 離線快照不提供正式風險判定。",
    },
    contract_version: ISAFE_CONTRACT_VERSION,
    pgp_url: project.pgp_url || `local://isafe/${project.isafe_case_id}/pgp`,
    workspace_url: buildIsafeWorkspaceUrl(project.isafe_case_id),
    owner: "local-admin",
    governance_steps: buildIsafeGovernanceSteps("INTAKE_pending"),
    evidence_summary: {
      timeline_events: Array.isArray(project.timeline) ? project.timeline.length : 0,
      source_audit_logs: Array.isArray(project.audit_log_ids) ? project.audit_log_ids.length : 0,
      project_photos: project.total_photo_count || 0,
      reference_photos: project.reference_photo_count || 0,
    },
    timeline: [
      makeTimelineEvent({
        title: "iSAFE 交接候選已建立",
        status: "INTAKE_pending",
        actor: "StyleMatch AI",
        detail: `由 ${project.case_code} 建立非正式交接候選；須由 iSAFE 正式受理後才可進入 D1。`,
        at: createdAt,
        traceId,
      }),
    ],
    trace_id: traceId || project.trace_id || makeTraceId(),
    created_at: createdAt,
    updated_at: createdAt,
  };
}

function normalizeIsafeCase(isafeCase, index) {
  const createdAt = isafeCase.created_at || nowIso();
  const currentStage = normalizeIsafeStage(isafeCase.current_stage);
  return {
    id: isafeCase.id || `isafe_${isafeCase.isafe_case_id || index + 1}`,
    isafe_case_id: isafeCase.isafe_case_id,
    isafe_project_id: isafeCase.isafe_project_id || isafeCase.isafe_case_id,
    source_project_id: isafeCase.source_project_id || null,
    stylematch_project_id: isafeCase.stylematch_project_id || isafeCase.source_project_id || null,
    project_id: isafeCase.project_id || null,
    journey_id: isafeCase.journey_id || null,
    handover_id: isafeCase.handover_id || null,
    tenant_id: isafeCase.tenant_id || "tenant_local_tigi",
    organization_id: isafeCase.organization_id || "org_local_headquarter",
    correlation_id: isafeCase.correlation_id || isafeCase.trace_id || null,
    source_case_code: isafeCase.source_case_code || null,
    source: isafeCase.source || "StyleMatchAI",
    title: isafeCase.title || `${isafeCase.source_case_code || "StyleMatch"} iSAFE 監管專案`,
    status: isafeCase.status || "active",
    current_stage: currentStage,
    gate_status: isafeCase.gate_status || "D1_pending",
    risk_score: Number.isFinite(isafeCase.risk_score) ? isafeCase.risk_score : null,
    risk_assessment: isafeCase.risk_assessment || {
      value: Number.isFinite(isafeCase.risk_score) ? isafeCase.risk_score : null,
      status: "pilot_unverified",
      formal: false,
      human_confirmation: false,
    },
    contract_version: isafeCase.contract_version || isafeCase.schema_version || ISAFE_CONTRACT_VERSION,
    pgp_url: isafeCase.pgp_url || (isafeCase.isafe_case_id ? `local://isafe/${isafeCase.isafe_case_id}/pgp` : ""),
    workspace_url: buildIsafeWorkspaceUrl(isafeCase.isafe_case_id),
    owner: isafeCase.owner || "local-admin",
    governance_steps: buildIsafeGovernanceSteps(currentStage),
    evidence_summary: isafeCase.evidence_summary || {},
    timeline: Array.isArray(isafeCase.timeline) ? isafeCase.timeline : [],
    trace_id: isafeCase.trace_id || makeTraceId(),
    created_at: createdAt,
    updated_at: isafeCase.updated_at || createdAt,
  };
}

function compactDatabase(database) {
  const merged = {
    ...emptyDatabase,
    ...database,
  };
  const currentTime = Date.now();
  const styleTests = (Array.isArray(merged.styleTests) ? merged.styleTests : []).filter((test) => {
    if (!test.retention_until) return true;
    const retentionTime = Date.parse(test.retention_until);
    return Number.isNaN(retentionTime) || retentionTime > currentTime;
  });
  const projects = (merged.projects || []).map((project, index) => normalizeProject(project, index, styleTests));
  const storedIsafeCases = Array.isArray(merged.isafeCases) ? merged.isafeCases : [];
  const migratedIsafeCases = projects
    .filter((project) => project.isafe_case_id)
    .filter((project) => !storedIsafeCases.some(
      (isafeCase) =>
        isafeCase.isafe_case_id === project.isafe_case_id ||
        isafeCase.source_project_id === project.project_id
    ))
    .map((project) => makeIsafeCaseFromProject(project, {
      traceId: project.trace_id,
      at: project.updated_at || project.created_at,
    }));

  return {
    ...merged,
    storage_schema_version: STORAGE_SCHEMA_VERSION,
    projects,
    isafeCases: [...storedIsafeCases, ...migratedIsafeCases].map(normalizeIsafeCase),
    auditLogs: Array.isArray(merged.auditLogs) ? merged.auditLogs : [],
    jobs: Array.isArray(merged.jobs) ? merged.jobs : [],
    point_balance: Number.isFinite(merged.point_balance) ? merged.point_balance : DEFAULT_POINT_BALANCE,
    point_ledger: Array.isArray(merged.point_ledger) ? merged.point_ledger : [],
  };
}

function readDatabase() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...emptyDatabase };
    const parsed = decodeLocalDatabase(raw);
    const compacted = compactDatabase(parsed);
    if (parsed.storage_schema_version !== STORAGE_SCHEMA_VERSION) {
      window.localStorage.setItem(STORAGE_KEY, encodeLocalDatabase(compacted));
    }
    return compacted;
  } catch {
    return { ...emptyDatabase };
  }
}

function writeDatabase(database) {
  try {
    window.localStorage.setItem(STORAGE_KEY, encodeLocalDatabase(compactDatabase(database)));
    notifyDataChanged();
  } catch {
    throw new Error("本機案件資料儲存失敗，請先清出瀏覽器儲存空間後再試。");
  }
}

function notifyDataChanged() {
  const payload = {
    storage_key: STORAGE_KEY,
    source: "localStore",
    updated_at: nowIso(),
    nonce: makeTraceId(),
  };

  window.dispatchEvent(new CustomEvent("stylematch:data-changed", { detail: payload }));
  getSyncChannel()?.postMessage(payload);

  try {
    window.localStorage.setItem(STORAGE_EVENT_KEY, JSON.stringify(payload));
  } catch {
    // Same-tab updates already fired; this fallback only wakes other tabs.
  }
}

function subscribeToDataChanges(callback) {
  if (typeof window === "undefined") return () => {};

  const refresh = () => callback();
  const handleStorage = (event) => {
    if (event.key === STORAGE_KEY || event.key === STORAGE_EVENT_KEY) refresh();
  };
  const handleChannel = (event) => {
    if (event.data?.storage_key === STORAGE_KEY) refresh();
  };
  const channel = getSyncChannel();

  window.addEventListener("stylematch:data-changed", refresh);
  window.addEventListener("storage", handleStorage);
  channel?.addEventListener("message", handleChannel);

  return () => {
    window.removeEventListener("stylematch:data-changed", refresh);
    window.removeEventListener("storage", handleStorage);
    channel?.removeEventListener("message", handleChannel);
  };
}

function recordProjectEvent(database, project, event, audit) {
  const timelineEvent = makeTimelineEvent({ ...event, traceId: audit.trace_id });
  const auditLog = makeAuditLog({
    ...audit,
    targetType: "project",
    targetId: project.project_id,
    traceId: audit.trace_id,
  });

  project.timeline = [timelineEvent, ...(project.timeline || [])];
  project.audit_log_ids = [auditLog.id, ...(project.audit_log_ids || [])];
  project.updated_at = timelineEvent.at;
  database.auditLogs.unshift(auditLog);
}

function recordTimestamp(record) {
  const value = record?.updated_at || record?.created_at || record?.at;
  if (!value) return Number.NEGATIVE_INFINITY;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
}

function mergeRecords(current = [], incoming = [], getKey = (item) => item.id, reconcile = null) {
  const merged = new Map();
  const summary = { added: 0, updated: 0, skipped: 0, conflicts: 0 };

  current.filter(Boolean).forEach((item, index) => {
    const key = getKey(item) || `__current_${index}`;
    merged.set(key, item);
  });

  incoming.filter(Boolean).forEach((item, index) => {
    const key = getKey(item) || `__incoming_${index}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, item);
      summary.added += 1;
      return;
    }

    summary.conflicts += 1;
    const newer = recordTimestamp(item) > recordTimestamp(existing);
    const selected = reconcile ? reconcile(existing, item, newer ? item : existing) : newer ? item : existing;
    if (newer || (reconcile && JSON.stringify(selected) !== JSON.stringify(existing))) {
      merged.set(key, selected);
      summary.updated += 1;
    } else {
      summary.skipped += 1;
    }
  });

  return { records: Array.from(merged.values()), summary };
}

function projectKey(project) {
  return project.project_id || project.id || project.case_code;
}

function isafeCaseKey(isafeCase) {
  return isafeCase.isafe_case_id || isafeCase.isafe_project_id || isafeCase.id;
}

export const localStore = {
  createStyleTest(data) {
    const database = readDatabase();
    const traceId = makeTraceId();
    const record = {
      ...data,
      id: crypto.randomUUID(),
      created_at: nowIso(),
      trace_id: traceId,
    };
    const auditLog = makeAuditLog({
      action: "style_test.create",
      targetType: "style_test",
      targetId: record.id,
      userId: record.user_email || "anonymous",
      detail: `風格測驗完成：${record.primary_style || "未分類"}`,
      traceId,
      at: record.created_at,
    });

    database.styleTests.unshift(record);
    const latestProject = database.projects
      .filter((project) => project.user_email && project.user_email === record.user_email)
      .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))[0];
    if (latestProject) {
      latestProject.analysis = analyzeProject(latestProject, record);
      latestProject.primary_style = latestProject.analysis.style.primary_style;
      latestProject.secondary_style = latestProject.analysis.style.secondary_style;
      latestProject.updated_at = record.created_at;
    }
    database.auditLogs.unshift(auditLog);
    writeDatabase(database);
    return record;
  },

  saveProposalContext(projectId, values) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.project_id === projectId);
    if (!project) throw new Error("找不到專案。");
    if (!canDeliverLocalSingleProposal(project)) requireBusinessPlan("補充提案資料");
    if (typeof values.project_name !== 'string' || !values.project_name.trim() || values.project_name.length > 120) throw new Error('請填寫有效專案名稱。');
    project.project_name = values.project_name.trim();
    const area = Number(values.square_footage);
    if (!Number.isFinite(area) || area <= 0 || area > 100000) throw new Error("請填寫有效坪數。");
    for (const field of ["room_layout", "budget_range", "primary_style"]) {
      if (typeof values[field] !== "string" || !values[field].trim() || values[field].length > 500) throw new Error("請完整填寫提案資料。");
      project[field] = values[field].trim();
    }
    project.square_footage = area;
    if (Array.isArray(values.space_keys)) {
      const keys = [...new Set(values.space_keys)];
      if (!keys.length || keys.some(key => !/^[a-z][a-z0-9_]*$/.test(key) || key === 'floor_plan')) throw new Error('請選擇有效提案空間。');
      const previous = project.proposal_media?.space_photos || {};
      if (Object.keys(previous).some(key => key !== 'floor_plan' && !keys.includes(key) && previous[key]?.length)) throw new Error('有照片的空間不能直接移除，請先確認原始資料。');
      project.proposal_media = { ...project.proposal_media, space_photos: { ...Object.fromEntries(keys.map(key => [key, previous[key] || []])), ...(previous.floor_plan ? { floor_plan: previous.floor_plan } : {}) } };
      assertSingleProposalSpaceLimit(project);
    }
    project.analysis = analyzeProject(project);
    project.updated_at = nowIso();
    writeDatabase(database);
    return project;
  },

  saveBudgetScenario(projectId, { name, rows, parentId = null }) {
    requireBusinessPlan("商業預算小管家");
    if (!name?.trim() || name.trim().length > 120) throw new Error("請填寫 1 至 120 字的情境名稱。");
    const calculation = calculateBudgetScenario(rows);
    const database = readDatabase();
    const project = database.projects.find((item) => item.project_id === projectId || item.id === projectId);
    if (!project) throw new Error("找不到專案。");
    const scenarios = project.budget_scenarios || [];
    if (parentId && !scenarios.some((item) => item.scenario_id === parentId)) throw new Error("來源預算不屬於此專案。");
    const scenario = { ...calculation, scenario_id: randomId("budget"), name: name.trim(), parent_scenario_id: parentId, version: scenarios.length + 1, status: "candidate", created_at: nowIso() };
    project.budget_scenarios = [scenario, ...scenarios];
    project.updated_at = scenario.created_at;
    writeDatabase(database);
    return scenario;
  },

  createWorkflowProject({ name, workflow, floorPlanUrl }) {
    requireBusinessPlan("建立工具草稿");
    if (!name?.trim() || name.trim().length > 120) throw new Error("請輸入 1 至 120 字的草稿名稱。");
    if (!["AIGenerate", "ImageRender", "Panorama", "StyleMix", "ReferenceCanvas", "FloorPlanVisualizer"].includes(workflow)) throw new Error("不支援的工具。");
    return this.createProject({
      project_name: name.trim(), name: name.trim(), workflow_type: workflow, workflow_only: true,
      ...(workflow === "FloorPlanVisualizer" && floorPlanUrl ? { floor_plan_url: floorPlanUrl } : {}),
    });
  },

  async saveFloorplanWorkspace({ id, name, floorPlanUrl, revisions }) {
    requireBusinessPlan("儲存平面圖專案");
    const title = name?.trim();
    if (!title || title.length > 120) throw new Error("請輸入 1 至 120 字的專案名稱。");
    if (!navigator.locks) throw new Error("此瀏覽器不支援安全的專案寫入，請使用最新版 Chrome 或 Edge。");
    const source = appendProjectFloorPlan({}, floorPlanUrl);
    if (!id || revisions.some(item => item.project_id !== id)) throw new Error("平面圖工作資料無效。");
    return navigator.locks.request("stylematch-image-result", () => {
      const existing = readDatabase().projects.find(item => item.project_id === id);
      if (existing) return existing;
      return this.createProject({
        project_name: title, name: title, workflow_type: "FloorPlanVisualizer", workflow_only: true,
        ...source, reference_revisions: revisions,
      }, id);
    });
  },

  createProject(data, projectId = crypto.randomUUID()) {
    for (const [room, photos] of Object.entries(data.space_photos || data.proposal_media?.space_photos || {})) assertSpacePhotoCount(room, photos.length);
    const database = readDatabase();
    const createdAt = nowIso();
    const traceId = makeTraceId();
    const stageStatus = data.workflow_only ? "intake_created" : initialStageForService(data.service_option);
    const record = {
      ...compactProjectData(data),
      id: crypto.randomUUID(),
      project_id: projectId,
      stylematch_project_id: null,
      canonical_project_id: null,
      journey_id: null,
      handover_id: null,
      tenant_id: "tenant_local_tigi",
      organization_id: "org_local_headquarter",
      case_code: nextCaseCode(database),
      twcid_match_id: null,
      isafe_case_id: null,
      stage_status: stageStatus,
      current_stage: stageStatus,
      gate_status: "not_started",
      pgp_url: "",
      match_status: data.workflow_only ? "not_requested" : serviceMatchStatus(data.service_option),
      trace_id: traceId,
      timeline: data.workflow_only ? [makeTimelineEvent({ title: "工具草稿建立", status: "intake_created", actor: "商業工具", detail: data.workflow_type, at: createdAt, traceId })] : [
        makeTimelineEvent({
          title: "案件建立",
          status: "intake_created",
          actor: "客戶需求表單",
          detail: "需求單已建立 project_id 與 case_code。",
          at: createdAt,
          traceId,
        }),
        makeTimelineEvent({
          title: stageStatus === "matching" ? "進入 TWCID 媒合" : "進入 AI 初評",
          status: stageStatus,
          actor: "StyleMatch AI",
          detail: stageStatus === "matching"
            ? "服務選項需要 TWCID 會員媒合，已排入媒合流程。"
            : "服務選項需要 AI 提案，已排入初評流程。",
          at: createdAt,
          traceId,
        }),
      ],
      audit_log_ids: [],
      created_at: createdAt,
      updated_at: createdAt,
    };

    const matchingStyleTest = database.styleTests.find(
      (test) => test.user_email && test.user_email === data.user_email
    );
    record.analysis = analyzeProject(record, matchingStyleTest);
    record.primary_style = record.analysis.style.primary_style;
    record.secondary_style = record.analysis.style.secondary_style;

    record.stylematch_project_id = record.project_id;
    record.correlation_id = traceId;

    const auditLog = makeAuditLog({
      action: "project.create",
      targetType: "project",
      targetId: record.project_id,
      userId: data.user_email || "anonymous",
      detail: `建立案件 ${record.case_code}`,
      traceId,
      at: createdAt,
    });
    record.audit_log_ids = [auditLog.id];

    database.projects.unshift(record);
    database.auditLogs.unshift(auditLog);
    if (!data.workflow_only) database.jobs.unshift(makeJob({
      project: record,
      type: stageStatus === "matching" ? "twcid_match_request" : "ai_review",
      status: "queued",
      detail: "localStorage MVP 預留 jobs 欄位，待後端 API 接手。",
      traceId,
      at: createdAt,
    }));
    writeDatabase(database);
    return record;
  },

  async saveProjectFloorPlan(projectId, source) {
    requireBusinessPlan("儲存平面圖");
    if (!navigator.locks) throw new Error("此瀏覽器不支援安全的專案寫入，請使用最新版 Chrome 或 Edge。");
    return navigator.locks.request("stylematch-image-result", () => {
      const database = readDatabase();
      const index = database.projects.findIndex(item => item.project_id === projectId);
      if (index < 0) throw new Error("找不到專案。");
      const project = database.projects[index];
      const updated = appendProjectFloorPlan(project, source);
      if (updated === project) return;
      database.projects[index] = { ...updated, updated_at: nowIso() };
      writeDatabase(database);
    });
  },

  async availablePoints() {
    return subscriptionBalance();
  },

  async commitGeneratedRevision(projectId, data, payment, { floorplanDraft } = {}) {
    const included = canDeliverLocalSingleProposal(readDatabase().projects.find(item => item.project_id === projectId)) && payment?.type === 'proposal_space_completion';
    if (!included) requireBusinessPlan("生成成果儲存與扣點");
    const effectivePayment = included ? { ...payment, cost: 0 } : payment;
    if (!navigator.locks) throw new Error("此瀏覽器不支援安全的本地圖片交易，請使用最新版 Edge 或 Chrome。");
    await validateGeneratedImage(data.image_url);
    const walletId = included ? null : (await accountWallet()).id;
    return navigator.locks.request("stylematch-image-result", async () => {
      const readForTransaction = () => {
        const database = readDatabase();
        if (!floorplanDraft) return database;
        if (floorplanDraft.project_id !== projectId || database.projects.some(item => item.project_id === projectId)) {
          throw new Error("平面圖暫存已結束，請開始新的作業。");
        }
        return { ...database, projects: [...database.projects, floorplanDraft] };
      };
      const saveTransaction = (result) => {
        if (floorplanDraft) result.database.projects = result.database.projects.filter(item => item.project_id !== projectId);
        writeDatabase(result.database);
      };
      if (walletId) {
        const ids = { revisionId: randomId('refrev'), transactionId: randomId('points'), at: nowIso() };
        prepareSubscriptionImage(readForTransaction(), projectId, data, effectivePayment, ids, walletId);
        const receipt = await chargeSubscriptionImage(walletId, data);
        if (receipt.points !== effectivePayment.cost) throw new Error('後端扣點與顯示價格不一致，請檢查帳本。');
        const result = prepareSubscriptionImage(readForTransaction(), projectId, data, effectivePayment, ids, walletId);
        if (!result.reused) saveTransaction(result);
        return { ...result, balance: receipt.balance };
      }
      const result = imageResultTransaction(readForTransaction(), projectId, data, effectivePayment, {
        revisionId: randomId("refrev"), transactionId: randomId("points"), at: nowIso(),
      });
      if (!result.reused) {
        const project = result.database.projects.find((item) => item.project_id === result.revision.project_id);
        if (!floorplanDraft) result.database.jobs.unshift(makeJob({ project, type: "reference_revision", status: "completed", detail: result.revision.revision_id, at: result.revision.created_at }));
        saveTransaction(result);
      }
      return result;
    });
  },

  saveReferenceRevision(projectId, data) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project || !data?.image_url) return null;
    const revisions = Array.isArray(project.reference_revisions) ? project.reference_revisions : [];
    const space = data.space || "general";
    const version = revisions.filter((item) => item.space === space).length + 1;
    const at = nowIso();
    const revisionId = randomId("refrev");
    const revision = {
      revision_id: revisionId,
      ...revisionLineage(revisions, data, revisionId),
      asset_type: assetType(data),
      project_id: project.project_id,
      space,
      image_role: data.image_role || "ai_revision",
      image_url: data.image_url,
      source_image_url: data.source_image_url || null,
      instruction: data.instruction || "",
      prompt: data.prompt || "",
      seed: data.seed ?? null,
      source_task_id: data.source_task_id || null,
      workflow_version: data.workflow_version || null,
      checkpoint: data.checkpoint || null,
      generation_source: data.generation_source || "local_store",
      authoritative: data.authoritative === true,
      fallback_reason: data.fallback_reason || null,
      viewpoint: data.viewpoint || null,
      version,
      status: "candidate",
      created_at: at,
    };
    project.reference_revisions = [revision, ...revisions];
    project.updated_at = at;
    database.jobs.unshift(makeJob({ project, type: "reference_revision", status: "completed", detail: `${space} v${version}`, at }));
    writeDatabase(database);
    return revision;
  },

  confirmReferenceSet(projectId, revisionIds = []) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project) return null;
    const revisions = (project.reference_revisions || []).filter((item) => revisionIds.includes(item.revision_id));
    if (!revisions.length) throw new Error("請至少選擇一張採用圖片。");
    const existingSets = Array.isArray(project.confirmed_reference_sets) ? project.confirmed_reference_sets : [];
    const version = existingSets.length + 1;
    const at = nowIso();
    const confirmedSet = Object.freeze({
      confirmed_reference_set_id: randomId("refset"),
      version,
      project_id: project.project_id,
      revision_ids: revisions.map((item) => item.revision_id),
      images: revisions.map((item) => ({ revision_id: item.revision_id, space: item.space, image_url: item.image_url, version: item.version })),
      status: "confirmed",
      confirmed_at: at,
    });
    project.confirmed_reference_sets = [confirmedSet, ...existingSets];
    project.active_confirmed_reference_set_id = confirmedSet.confirmed_reference_set_id;
    project.reference_revisions = (project.reference_revisions || []).map((item) => ({ ...item, status: revisionIds.includes(item.revision_id) ? "adopted" : item.status }));
    project.updated_at = at;
    writeDatabase(database);
    return confirmedSet;
  },

  consumePoints() {
    throw new Error('不再直接扣除瀏覽器舊點數。');
  },
  async generateProposalWithSelectedWallet(projectId, options = {}) {
    const project = readDatabase().projects.find(item => item.project_id === projectId || item.id === projectId);
    if (hasLocalSingleProposal(project)) return this.generateProposalWithPoints(projectId, options);
    const walletId = (await accountWallet()).id;
    requireBusinessPlan('提案草稿');
    if (!project || !navigator.locks) throw new Error('專案或安全交易鎖不可用。');
    return navigator.locks.request('stylematch-proposal-result', async () => {
      const key = options.idempotencyKey || `proposal-${project.project_id}-${project.active_confirmed_reference_set_id}`;
      const prior = readDatabase().point_ledger.find(item => item.idempotency_key === key);
      if (prior) {
        if (prior.project_id !== project.project_id || prior.subscription_wallet_id !== walletId) throw new Error('提案已使用其他帳本計費。');
        return { project, transaction: prior, balance: await this.availablePoints(), reused: true };
      }
      const result = await generateSubscriptionProposal(walletId, project, key);
      const database = readDatabase();
      const target = database.projects.find(item => item.project_id === project.project_id);
      if (!target) throw new Error('本機專案不存在；已產生的提案保留於伺服器。');
      const workflow = result.workflow;
      const at = nowIso();
      const transaction = { transaction_id: randomId('points'), idempotency_key: key, project_id: project.project_id, type: 'proposal_generation', points: 0, external_points: -30, subscription_wallet_id: walletId, billing: 'subscription_wallet_local_acceptance', status: 'completed', created_at: at };
      database.point_ledger.unshift(transaction);
      target.proposal_workflow = workflow;
      target.proposal_document = workflow.version.project_snapshot.proposal_document;
      target.proposal_versions = [workflow.version, ...(target.proposal_versions || []).filter(item => item.version_id !== workflow.version.version_id)];
      target.proposal_generation = { status: 'completed', generated_at: at, confirmed_reference_set_id: workflow.confirmed_reference_set_id, transaction_id: transaction.transaction_id };
      target.updated_at = at;
      writeDatabase(database);
      return { project: target, transaction, balance: result.balance, reused: result.reused };
    });
  },

  generateProposalWithPoints(projectId, { idempotencyKey, cost = PROPOSAL_GENERATION_COST, approvedAssets = [] } = {}) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project) throw new Error("找不到專案。");
    const included = canDeliverLocalSingleProposal(project);
    if (!hasLocalSingleProposal(project)) throw new Error('請使用帳號錢包產生提案。');
    const key = idempotencyKey || `proposal-${project.project_id}-${project.active_confirmed_reference_set_id}`;
    const existing = (database.point_ledger || []).find((item) => item.idempotency_key === key && item.project_id === project.project_id && item.type === 'proposal_generation');
    if (existing && !existing.subscription_wallet_id && existing.points === 0) return { project, transaction: existing, balance: database.point_balance, reused: true };
    if (!included) throw new Error('單次提案已交付，請開啟已儲存的版本。');
    if (included) cost = 0;
    const confirmedSet = (project.confirmed_reference_sets || []).find((item) => item.confirmed_reference_set_id === project.active_confirmed_reference_set_id);
    if (!confirmedSet) throw new Error("請先確認採用的參考圖片。");
    const missingContext = proposalContextIssues(project, confirmedSet);
    if (missingContext.length) throw new Error(`提案資料不足：${missingContext.join("、")}。`);
    if (!Number.isFinite(cost) || (included ? cost !== 0 : cost <= 0)) throw new Error("提案點數設定無效。");
    if (included) {
      assertSingleProposalSpaceLimit(project);
      const rooms = completionRooms(project);
      if (!rooms.length || rooms.some(room => room.revisions.filter(revision => confirmedSet.revision_ids.includes(revision.revision_id)).length < 4)) throw new Error('除陽台外，每個提案空間須確認至少 4 張生成參考圖。');
    }
    if ((database.point_balance || 0) < cost) throw new Error(`點數不足，需要 ${cost} 點。`);
    const at = nowIso();
    const transaction = {
      transaction_id: randomId("points"),
      idempotency_key: key,
      project_id: project.project_id,
      type: "proposal_generation",
      points: -Math.abs(cost),
      status: "completed",
      confirmed_reference_set_id: confirmedSet.confirmed_reference_set_id,
      created_at: at,
    };
    const workflow = runDesignProposalWorkflow(project, { versionId: randomId("proposal"), at, approvedAssets });
    if (workflow.status !== "draft") throw new Error(`提案資料不足：${workflow.missing_inputs.join("、")}。`);
    database.point_balance -= Math.abs(cost);
    database.point_ledger.unshift(transaction);
    project.proposal_generation = {
      status: "completed",
      generated_at: at,
      confirmed_reference_set_id: confirmedSet.confirmed_reference_set_id,
      analysis_schema_version: project.analysis?.schema_version || null,
      transaction_id: transaction.transaction_id,
    };
    project.proposal_images = confirmedSet.images.map((item) => item.image_url);
    project.updated_at = at;
    project.proposal_workflow = workflow;
    project.proposal_document = workflow.version.project_snapshot.proposal_document;
    project.proposal_versions = [workflow.version, ...(project.proposal_versions || [])];
    if (included) project.single_proposal_delivery = { version_id: workflow.version.version_id, delivered_at: at, policy_version: '2026-10-05.1', billing: 'included_local_acceptance' };
    writeDatabase(database);
    return { project, transaction, balance: database.point_balance, reused: false };
  },

  addNotification(data) {
    const database = readDatabase();
    const traceId = makeTraceId();
    const record = {
      ...data,
      id: crypto.randomUUID(),
      delivery_status: data.delivery_status || "localStorage sent",
      trace_id: traceId,
      created_at: nowIso(),
    };
    const auditLog = makeAuditLog({
      action: "notification.send",
      targetType: "notification",
      targetId: record.id,
      userId: data.to || "anonymous",
      detail: `通知寄送：${data.subject || "未命名通知"}`,
      traceId,
      at: record.created_at,
    });

    database.notifications.unshift(record);
    database.auditLogs.unshift(auditLog);
    writeDatabase(database);
    return record;
  },

  getAll() {
    return readDatabase();
  },

  subscribe(callback) {
    return subscribeToDataChanges(callback);
  },

  exportData() {
    return {
      format: EXPORT_FORMAT,
      export_version: EXPORT_VERSION,
      exported_at: nowIso(),
      origin: typeof window === "undefined" ? "unknown" : window.location.origin,
      database: readDatabase(),
    };
  },

  async importData(payload, { mode = "merge" } = {}) {
    if (!['merge', 'replace'].includes(mode)) throw new Error('不支援的資料匯入方式。');
    const parsed = decodeLocalDatabase(typeof payload === "string" ? payload : JSON.stringify(payload));
    if (parsed?.format != null && parsed.format !== EXPORT_FORMAT) throw new Error('不支援的備份格式，未匯入。');
    if (parsed?.format === EXPORT_FORMAT && parsed.export_version !== EXPORT_VERSION) throw new Error('不支援的備份版本，請使用相容版本匯出。');
    const incomingDatabase = parsed?.format === EXPORT_FORMAT ? parsed.database : parsed;
    if (!incomingDatabase || typeof incomingDatabase !== 'object' || !Array.isArray(incomingDatabase.projects) || !Array.isArray(incomingDatabase.styleTests)) {
      throw new Error('檔案不是完整的 StyleMatch 資料備份。');
    }
    if (Number(incomingDatabase.storage_schema_version) > STORAGE_SCHEMA_VERSION) throw new Error('備份資料版本較新，請先更新網站再匯入。');
    const imported = compactDatabase(incomingDatabase || {});
    // Imports must not treat an unreadable existing database as an empty workspace.
    const currentRaw = window.localStorage.getItem(STORAGE_KEY);
    let current;
    try {
      const stored = currentRaw ? decodeLocalDatabase(currentRaw) : emptyDatabase;
      if (!stored || !Array.isArray(stored.projects) || !Array.isArray(stored.styleTests)
        || Number(stored.storage_schema_version) > STORAGE_SCHEMA_VERSION) throw new Error('Invalid stored database');
      current = compactDatabase(stored);
    } catch {
      throw new Error('本機既有資料無法安全讀取，已停止匯入並保留原資料。請先備份及修復資料。');
    }
    const backup = {
      format: EXPORT_FORMAT,
      export_version: EXPORT_VERSION,
      exported_at: nowIso(),
      origin: typeof window === "undefined" ? "unknown" : window.location.origin,
      reason: "before_import",
      database: current,
    };
    const collections = mode === "replace" ? null : {
      styleTests: mergeRecords(current.styleTests, imported.styleTests),
      projects: mergeRecords(current.projects, imported.projects, projectKey, mergeProposalHistory),
      isafeCases: mergeRecords(current.isafeCases, imported.isafeCases, isafeCaseKey),
      notifications: mergeRecords(current.notifications, imported.notifications),
      auditLogs: mergeRecords(current.auditLogs, imported.auditLogs),
      jobs: mergeRecords(current.jobs, imported.jobs),
    };
    const nextDatabase = mode === "replace"
      ? imported
      : compactDatabase({
          ...current,
          styleTests: collections.styleTests.records,
          projects: collections.projects.records,
          isafeCases: collections.isafeCases.records,
          notifications: collections.notifications.records,
          auditLogs: collections.auditLogs.records,
          jobs: collections.jobs.records,
        });

    await saveImportBackup(backup);
    if (window.localStorage.getItem(STORAGE_KEY) !== currentRaw) {
      throw new Error('備份期間案件資料已被其他操作更新，已停止匯入，請重試。');
    }
    writeDatabase(nextDatabase);
    const collectionSummary = mode === "replace"
      ? {}
      : Object.fromEntries(Object.entries(collections).map(([key, value]) => [key, value.summary]));
    return {
      mode,
      backup,
      collections: collectionSummary,
      imported: Object.values(collectionSummary).reduce((total, item) => total + item.added + item.updated, 0),
      skipped: Object.values(collectionSummary).reduce((total, item) => total + item.skipped, 0),
      conflicts: Object.values(collectionSummary).reduce((total, item) => total + item.conflicts, 0),
      projects: nextDatabase.projects.length,
      styleTests: nextDatabase.styleTests.length,
      isafeCases: nextDatabase.isafeCases.length,
      auditLogs: nextDatabase.auditLogs.length,
      jobs: nextDatabase.jobs.length,
    };
  },

  updateProjectStage(projectId, nextStage) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project) return null;

    const stage = normalizeStage(nextStage);
    const traceId = makeTraceId();
    project.stage_status = stage;
    project.match_status = CASE_STAGES.find((item) => item.value === stage)?.label || stage;
    // Product lifecycle changes never mutate authoritative iSAFE Gate or stage state.

    recordProjectEvent(
      database,
      project,
      {
        title: "案件階段更新",
        status: stage,
        actor: "案件控台",
        detail: `stage_status 更新為 ${project.match_status}。`,
      },
      {
        action: "project.stage_update",
        userId: "local-admin",
        detail: `${project.case_code} stage_status=${stage}`,
        traceId,
      }
    );

    writeDatabase(database);
    return project;
  },

  markProjectPayment(projectId, data = {}) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project) throw new Error("找不到要付款的 StyleMatch 專案。");
    const at = nowIso();
    const traceId = makeTraceId();
    project.payment = {
      status: data.status || "paid_test",
      plan_id: data.plan_id || "single",
      amount: data.amount ?? singleProposalPricing().amount,
      currency: data.currency || "TWD",
      provider: data.provider || "local_mvp_test",
      reference: data.reference || `local-pay-${crypto.randomUUID()}`,
      paid_at: at,
    };
    project.updated_at = at;
    project.timeline = [
      ...(project.timeline || []),
      makeTimelineEvent({
        title: "單次提案付款確認",
        status: project.payment.status,
        actor: "StyleMatch AI 本機付款測試",
        detail: `方案 ${project.payment.plan_id}，金額 ${project.payment.currency} ${project.payment.amount}；本機測試不會實際扣款。`,
        at,
        traceId,
      }),
    ];
    const auditLog = makeAuditLog({
      action: "project.payment.confirm_test",
      targetType: "project",
      targetId: project.project_id,
      userId: project.user_email || "anonymous",
      detail: `本機測試付款確認：${project.case_code}`,
      traceId,
      at,
    });
    project.audit_log_ids = [...(project.audit_log_ids || []), auditLog.id];
    database.auditLogs.unshift(auditLog);
    writeDatabase(database);
    return project;
  },

  createTwcidMatch(projectId) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project) return null;

    const traceId = makeTraceId();
    project.twcid_match_id = project.twcid_match_id || nextTwcidMatchId(database);
    project.stage_status = "matched";
    project.match_status = "已媒合 TWCID 會員";

    recordProjectEvent(
      database,
      project,
      {
        title: "TWCID 媒合建立",
        status: "matched",
        actor: "案件控台",
        detail: `twcid_match_id=${project.twcid_match_id}`,
      },
      {
        action: "match_request.create",
        userId: "local-admin",
        detail: `${project.case_code} 建立 ${project.twcid_match_id}`,
        traceId,
      }
    );

    database.jobs.unshift(makeJob({
      project,
      type: "twcid_match_request",
      status: "completed",
      detail: `TWCID match id: ${project.twcid_match_id}`,
      traceId,
    }));
    writeDatabase(database);
    return project;
  },

  confirmTwcidMatch(projectId) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project?.twcid_match_id) return null;

    const traceId = makeTraceId();
    project.stage_status = "matched_confirmed";
    project.match_status = "matched_confirmed";
    recordProjectEvent(
      database,
      project,
      {
        title: "TWCID 媒合確認成功",
        status: "matched_confirmed",
        actor: "local-admin",
        detail: `twcid_match_id=${project.twcid_match_id} 已由人工確認，可申請 iSAFE 交接。`,
      },
      {
        action: "match.confirmed",
        userId: "local-admin",
        detail: `${project.case_code} match_status=matched_confirmed`,
        traceId,
      }
    );
    writeDatabase(database);
    return project;
  },

  createIsafeCase(projectId, remoteCase = null) {
    const database = readDatabase();
    const project = database.projects.find((item) => item.id === projectId || item.project_id === projectId);
    if (!project) return null;

    const traceId = makeTraceId();
    project.isafe_case_id = remoteCase?.isafe_case_id || project.isafe_case_id || nextIsafeCaseId(database);
    project.stage_status = "isafe_created";
    project.current_stage = remoteCase
      ? normalizeIsafeStage(remoteCase.current_stage)
      : "INTAKE_pending";
    project.isafe_current_stage = project.current_stage;
    project.gate_status = remoteCase?.gate_status || "intake_pending";
    project.pgp_url = remoteCase?.pgp_url || project.pgp_url || `local://isafe/${project.isafe_case_id}/pgp`;
    project.stylematch_project_id = remoteCase?.stylematch_project_id || project.stylematch_project_id || project.project_id;
    project.canonical_project_id = remoteCase?.project_id || project.canonical_project_id || null;
    project.journey_id = remoteCase?.journey_id || project.journey_id || null;
    project.handover_id = remoteCase?.handover_id || project.handover_id || null;
    project.correlation_id = remoteCase?.correlation_id || project.correlation_id || traceId;
    project.match_status = remoteCase ? "iSAFE 已立案" : "iSAFE 交接候選";
    const isafeCase = remoteCase
      ? normalizeIsafeCase({
          ...makeIsafeCaseFromProject(project, { traceId }),
          ...remoteCase,
          source_project_id: project.project_id,
          source_case_code: project.case_code,
        }, 0)
      : makeIsafeCaseFromProject(project, { traceId });
    const existingIsafeIndex = database.isafeCases.findIndex(
      (item) =>
        item.isafe_case_id === project.isafe_case_id ||
        item.source_project_id === project.project_id
    );

    recordProjectEvent(
      database,
      project,
      {
        title: "轉入 iSAFE",
        status: "isafe_created",
        actor: "案件控台",
        detail: `isafe_case_id=${project.isafe_case_id}，current_stage=${project.current_stage}。`,
      },
      {
        action: "isafe.case_create",
        userId: "local-admin",
        detail: `${project.case_code} 建立 ${project.isafe_case_id}`,
        traceId,
      }
    );

    database.jobs.unshift(makeJob({
      project,
      type: "isafe_case_create",
      status: "completed",
      detail: `iSAFE case id: ${project.isafe_case_id}`,
      traceId,
    }));
    if (existingIsafeIndex >= 0) {
      database.isafeCases[existingIsafeIndex] = {
        ...database.isafeCases[existingIsafeIndex],
        ...isafeCase,
        timeline: [
          ...(isafeCase.timeline || []),
          ...(database.isafeCases[existingIsafeIndex].timeline || []),
        ],
        updated_at: nowIso(),
      };
    } else {
      database.isafeCases.unshift(isafeCase);
    }
    writeDatabase(database);
    return { project, isafeCase };
  },

  removeStyleTest(id) {
    const database = readDatabase();
    const removed = database.styleTests.find((test) => test.id === id);
    database.styleTests = database.styleTests.filter((test) => test.id !== id);
    if (removed?.user_email) {
      database.notifications = database.notifications.filter(
        (notification) => notification.to !== removed.user_email
      );
    }
    database.auditLogs.unshift(makeAuditLog({
      action: "style_test.delete",
      targetType: "style_test",
      targetId: id,
      userId: removed?.user_email || "local-admin",
      detail: "刪除本機風格測驗紀錄。",
    }));
    writeDatabase(database);
  },

  clear() {
    writeDatabase({ ...emptyDatabase });
  },
};
