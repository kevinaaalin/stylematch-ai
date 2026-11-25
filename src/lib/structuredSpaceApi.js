import { API_ORIGIN, localDevelopmentToken, memberAuthHeaders, notifyMemberGate } from './deploymentConfig.js';

function headers(write = false) {
  let token = "";
  try {
    token = localDevelopmentToken();
  } catch {
    token = "";
  }
  const memberHdr = memberAuthHeaders();
  const authHeader = token ? { Authorization: `Bearer ${token}` } : memberHdr;
  return {
    "Content-Type": "application/json",
    ...(write ? { ...authHeader, "Idempotency-Key": crypto.randomUUID() } : memberHdr),
    "X-Tenant-Id": "tenant_local_tigi",
    "X-Organization-Id": "org_local_headquarter",
    "X-User-Id": "stylematch-local-user",
    "X-Member-Tier": "headquarter",
    "X-Case-Role": "designer",
    "X-Server-Role": "headquarter",
    "X-Case-Authorization": "*",
    "X-Purpose": "structured_space_workspace",
    "X-Consent-Ref": "local_project_consent",
    "X-Trace-Id": crypto.randomUUID(),
  };
}

async function read(response) {
  const data = await response.json();
  if (!response.ok) {
    notifyMemberGate(data.code);
    const error = new Error(data.message || data.error || "StructuredSpace 服務暫時無法使用");
    error.code = data.code;
    error.status = response.status;
    throw error;
  }
  return data;
}

// Paid / formal-project writes: member session token only, no shared token or identity headers.
function memberHeaders() {
  return { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID(), ...memberAuthHeaders() };
}

export async function listStructuredSpaces(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/structured-spaces`, { headers: headers() }).then(read);
}

export async function analyzeStyleMixImage(image) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/stylemix/analyze`, {
    method: 'POST', headers: headers(true), body: JSON.stringify({ image }),
  }).then(read);
}

export async function createStructuredSpace(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/structured-spaces`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function parseFloorplan(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/structured-spaces:parse`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function approveStructuredSpace(snapshotId, revision) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/structured-spaces/${encodeURIComponent(snapshotId)}/approve`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ expected_revision: revision }),
  }).then(read);
}

export async function correctStructuredSpace(snapshotId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/structured-spaces/${encodeURIComponent(snapshotId)}/corrections`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function listAutoLayouts(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/layouts`, { headers: headers() }).then(read);
}

export async function validateAutoLayout(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/layouts`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function generateAutoLayoutCandidates(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/layouts:generate`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function approveAutoLayout(layoutId, revision) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/layouts/${encodeURIComponent(layoutId)}/approve`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ expected_revision: revision }),
  }).then(read);
}

export async function listProposalSnapshots(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/proposal-snapshots`, { headers: headers() }).then(read);
}

export async function createProposalSnapshot(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/proposal-snapshots`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function approveProposalSnapshot(proposalSnapshotId, revision) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/proposal-snapshots/${encodeURIComponent(proposalSnapshotId)}/approve`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ expected_revision: revision }),
  }).then(read);
}

export async function listGovernanceHandoffsV2(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/governance-handoffs/v2`, { headers: headers() }).then(read);
}

export async function buildGovernanceHandoffV2(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/governance-handoffs/v2`, {
    method: "POST", headers: memberHeaders(), body: JSON.stringify(payload),
  }).then(read);
}

export async function receiveGovernanceHandoffV2(handoffId, manifestChecksum) {
  return fetch(`${API_ORIGIN}/api/v1/isafe/intake/handoffs/v2/${encodeURIComponent(handoffId)}/receive`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ manifest_checksum: manifestChecksum }),
  }).then(read);
}

export async function createCaseCreationProposal(handoffId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/isafe/intake/handoffs/v2/${encodeURIComponent(handoffId)}/case-creation-proposals`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function decideCaseCreationProposal(proposalId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/isafe/case-creation-proposals/${encodeURIComponent(proposalId)}/decision`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function executeCaseCreationProposal(proposalId, version) {
  return fetch(`${API_ORIGIN}/api/v1/isafe/case-creation-proposals/${encodeURIComponent(proposalId)}/execute`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ expected_version: version, confirmation: "CREATE_ISAFE_CASE" }),
  }).then(read);
}

export async function listApprovedAssets(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/approved-assets`, { headers: headers() }).then(read);
}

export async function createApprovedAsset(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/approved-assets`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function approveAsset(assetId, revision) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/approved-assets/${encodeURIComponent(assetId)}/approve`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ expected_revision: revision }),
  }).then(read);
}

export async function listLocalArtifacts(projectId, kind) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/local-artifacts/${encodeURIComponent(kind)}`, { headers: headers() }).then(read);
}

export async function createLocalArtifact(projectId, kind, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/local-artifacts/${encodeURIComponent(kind)}`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function approveLocalArtifact(artifactId, revision) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/local-artifacts/${encodeURIComponent(artifactId)}/approve`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ expected_revision: revision }),
  }).then(read);
}

export async function createSketchUpSession(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/connectors/sketchup/session`, { method: "POST", headers: headers(true), body: JSON.stringify(payload) }).then(read);
}

export async function captureSketchUpScene(connectionId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/connectors/${encodeURIComponent(connectionId)}/scenes`, { method: "POST", headers: headers(true), body: JSON.stringify(payload) }).then(read);
}

export async function createSketchUpRenderRoundTrip(connectionId, sceneId, options = {}) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/connectors/${encodeURIComponent(connectionId)}/render`, {
    method: "POST",
    headers: headers(true),
    body: JSON.stringify({ scene_id: sceneId, ...options }),
  }).then(read);
}

export async function validateViewSet(payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/viewsets/validate`, { method: "POST", headers: headers(true), body: JSON.stringify(payload) }).then(read);
}

export async function searchMaterials(query = "") { return fetch(`${API_ORIGIN}/api/v1/materials/search?q=${encodeURIComponent(query)}`, { headers: headers() }).then(read); }
export async function mapMaterialBudget(projectId, payload) { return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/budget-map`, { method: "POST", headers: headers(true), body: JSON.stringify(payload) }).then(read); }

export async function getPlatformCapabilities() {
  return fetch(`${API_ORIGIN}/api/v1/platform/capabilities`).then(read);
}

const PROJECT_CLAIM_FIELDS = [
  "id", "project_id", "stylematch_project_id", "case_code", "status", "match_status", "stage_status", "current_stage",
  "service_option", "house_type", "room_layout", "square_footage", "budget_range", "trace_id", "correlation_id",
  "created_at", "updated_at",
];

// Minimal scalar snapshot so the server can claim a browser-only project for the logged-in member (no media).
export function projectClaimSnapshot(project) {
  if (!project || typeof project !== "object") return undefined;
  const snapshot = {};
  for (const key of PROJECT_CLAIM_FIELDS) {
    const value = project[key];
    if (typeof value === "number" && Number.isFinite(value)) snapshot[key] = value;
    else if (typeof value === "string" && value.trim() && !/^data:/i.test(value.trim())) snapshot[key] = value.trim().slice(0, 200);
  }
  if (!snapshot.stylematch_project_id) snapshot.stylematch_project_id = snapshot.project_id || snapshot.id;
  return snapshot.stylematch_project_id ? snapshot : undefined;
}

export function memberProjectErrorMessage(error, fallback) {
  if (error?.code === "PROJECT_NOT_FOUND") return "找不到此專案的雲端紀錄，請到『我的專案』按『同步至雲端』後再試。";
  if (error?.code === "PROJECT_NOT_OWNED") return "此專案不屬於目前登入的會員。";
  return error?.message || fallback;
}

export async function createProjectPaymentOrder(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/payment-orders`, {
    method: "POST", headers: memberHeaders(), body: JSON.stringify(payload),
  }).then(read);
}

export async function createTwcidMatch(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/twcid/matches`, {
    method: "POST", headers: memberHeaders(), body: JSON.stringify(payload),
  }).then(read);
}

export async function confirmTwcidMatch(matchRequestId, memberId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/twcid/matches/${encodeURIComponent(matchRequestId)}/confirm`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ member_id: memberId }),
  }).then(read);
}

export async function createConnectorExchangePackage(projectId, toolType, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/connectors/${encodeURIComponent(toolType)}/packages`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function confirmProjectPaymentOrder(orderId, payload = {}) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/payment-orders/${encodeURIComponent(orderId)}/confirm`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function listProjectPaymentOrders(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/payment-orders`, {
    headers: headers(),
  }).then(read);
}

export async function listTwcidMembers() {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/twcid/members`, {
    headers: headers(),
  }).then(read);
}

export async function listTwcidMatches(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/twcid/matches`, {
    headers: headers(),
  }).then(read);
}

export async function estimateRenovationBudgetApi(payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/budget-estimate`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function createProjectBudgetEstimate(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/budget-estimate`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function listProjectBudgetScenarios(projectId) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/budget-scenarios`, {
    headers: headers(),
  }).then(read);
}

export async function saveProjectBudgetScenario(projectId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/stylematch/projects/${encodeURIComponent(projectId)}/budget-scenarios`, {
    method: "POST", headers: headers(true), body: JSON.stringify(payload),
  }).then(read);
}

export async function getPointsPricing() {
  return fetch(`${API_ORIGIN}/api/v1/points/pricing`).then(read);
}

export async function getUserPoints(limit = 50) {
  return fetch(`${API_ORIGIN}/api/v1/user/points?limit=${encodeURIComponent(limit)}`, {
    headers: memberHeaders(),
  }).then(read);
}

export async function spendUserPoints({ feature_key, reference_id, note = "" }) {
  return fetch(`${API_ORIGIN}/api/v1/user/points/spend`, {
    method: "POST",
    headers: memberHeaders(),
    body: JSON.stringify({ feature_key, reference_id, note }),
  }).then(read);
}

export async function unlockAiTaskWithPoints(aiTaskId) {
  return fetch(`${API_ORIGIN}/api/v1/ai/image-tasks/${encodeURIComponent(aiTaskId)}/unlock-with-points`, {
    method: "POST",
    headers: memberHeaders(),
    body: JSON.stringify({}),
  }).then(read);
}

export async function getAdminMembers(q = "") {
  const qs = q ? `?q=${encodeURIComponent(q)}` : "";
  return fetch(`${API_ORIGIN}/api/v1/admin/members${qs}`, {
    headers: memberHeaders(),
  }).then(read);
}

export async function adminTopupMember(userId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/admin/members/${encodeURIComponent(userId)}/points/topup`, {
    method: "POST",
    headers: memberHeaders(),
    body: JSON.stringify(payload),
  }).then(read);
}

export async function adminTopupMemberByEmail(payload) {
  return fetch(`${API_ORIGIN}/api/v1/admin/members/topup-by-email`, {
    method: "POST",
    headers: memberHeaders(),
    body: JSON.stringify(payload),
  }).then(read);
}

export async function adminUpdateMemberRole(userId, payload) {
  return fetch(`${API_ORIGIN}/api/v1/admin/members/${encodeURIComponent(userId)}/role`, {
    method: "PUT",
    headers: memberHeaders(),
    body: JSON.stringify(payload),
  }).then(read);
}

export async function getAdminPointTransactions({ userId = "", txType = "", limit = 100 } = {}) {
  const params = new URLSearchParams();
  if (userId) params.set("user_id", userId);
  if (txType) params.set("tx_type", txType);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return fetch(`${API_ORIGIN}/api/v1/admin/points/transactions${qs}`, {
    headers: memberHeaders(),
  }).then(read);
}

// Admin output preview (客戶產出預覽區). Admin-only; images stream with the member bearer, never via public URLs.
export async function getAdminOutputs({ kind = "", status = "", user = "", q = "", from = "", to = "", limit = 50, cursor = "" } = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ kind, status, user, q, from, to, cursor })) if (value) params.set(key, value);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return fetch(`${API_ORIGIN}/api/v1/admin/outputs${qs}`, { headers: memberAuthHeaders() }).then(read);
}

/** Fetches an admin output image path (e.g. /api/v1/admin/outputs/render/<id>/before) and returns an object URL. */
export async function fetchAdminOutputImage(path) {
  if (!String(path || "").startsWith("/api/v1/admin/outputs/")) throw new Error("圖片路徑不正確");
  const response = await fetch(`${API_ORIGIN}${path}`, { headers: memberAuthHeaders() });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || `圖片載入失敗 (${response.status})`);
  }
  return URL.createObjectURL(await response.blob());
}
