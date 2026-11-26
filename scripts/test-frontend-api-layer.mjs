import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  createNormalizedApiError,
  createOutcome,
  OUTCOME_CLASSES,
  OUTCOME_CODES,
  readableTraditionalChineseError,
} from "../src/contracts/frontendOutcomeContracts.js";
import {
  API_ORIGIN,
  buildMemberHeaders,
  buildStylematchHeaders,
  requestBlob,
  requestJson,
  resolveApiUrl,
} from "../src/api/frontendApiFacade.js";
import {
  fetchAdminOutputBlob,
  fetchAdminOutputBlobUrl,
  listAdminOutputs,
  listAdminOutputsOutcome,
} from "../src/api/adminOutputsApi.js";
import {
  fetchAdminConsoleData,
  fetchGrantExpiries,
  fetchIpAudit,
  fetchUsageCosts,
  submitMemberTopup,
  updateMemberRole,
} from "../src/api/adminPointsApi.js";
import {
  checkoutAiTaskDownload,
  createAiImageTask,
  createAndPollImageTask,
  createAndPollTrialRender,
  downloadAiTaskOutput,
  fetchAiCapabilitiesAndHealth,
  fetchDirectionReferences,
  fetchDownloadEntitlement,
  fetchSampleLivingRoomBlob,
  requestMaskSuggestions,
  unlockOrCheckoutTask,
  videomcpRenderMediaUrls,
} from "../src/api/aiGenerateApi.js";

const originalLocalStorage = globalThis.localStorage;
const originalFetch = globalThis.fetch;
const originalDispatchEvent = globalThis.dispatchEvent;
const originalCustomEvent = globalThis.CustomEvent;
const originalCreateObjectURL = globalThis.URL?.createObjectURL;

function installMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: (key) => store.delete(key),
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  globalThis.localStorage = originalLocalStorage;
  globalThis.fetch = originalFetch;
  globalThis.dispatchEvent = originalDispatchEvent;
  globalThis.CustomEvent = originalCustomEvent;
  if (globalThis.URL && originalCreateObjectURL !== undefined) {
    globalThis.URL.createObjectURL = originalCreateObjectURL;
  }
});

test("frontendOutcomeContracts validates 5-way codomain, mojibake guard, and normalized errors", () => {
  assert.deepEqual(OUTCOME_CLASSES, ["ok", "failed", "empty", "not-run", "indeterminate"]);

  const pending = createOutcome({
    outcomeClass: "indeterminate",
    code: OUTCOME_CODES.A4_INDETERMINATE,
    module: "A4",
    updatedAtMs: 1700000000000,
  });
  assert.equal(pending.outcome_class, "indeterminate");
  assert.equal(pending.updatedAtMs, 1700000000000);

  const autoTimestampPending = createOutcome({
    outcomeClass: "indeterminate",
    code: OUTCOME_CODES.A4_INDETERMINATE,
    module: "A4",
  });
  assert.equal(typeof autoTimestampPending.updatedAtMs, "number");

  assert.throws(() => createOutcome({ outcomeClass: "unknown", code: "x", module: "A1" }), TypeError);

  assert.equal(readableTraditionalChineseError("點數餘額不足", "預設錯誤"), "點數餘額不足");
  assert.equal(readableTraditionalChineseError("internal error", "預設錯誤"), "預設錯誤");
  assert.equal(readableTraditionalChineseError("Ã¦Â¸Â¬Ã¨Â©Â¦", "預設錯誤"), "預設錯誤");
  assert.equal(readableTraditionalChineseError("\uFFFD", "預設錯誤"), "預設錯誤");

  const err = createNormalizedApiError({
    status: 402,
    code: "POINTS_INSUFFICIENT",
    data: { message: "english only" },
    fallback: "點數不足，請先儲值。",
    module: "A4",
    outcomeCode: OUTCOME_CODES.A4_FAILED,
    enforceTraditionalChinese: true,
  });
  assert.equal(err.status, 402);
  assert.equal(err.code, "POINTS_INSUFFICIENT");
  assert.equal(err.message, "點數不足，請先儲值。");
  assert.equal(err.outcome.outcome_class, "failed");
});

test("frontendApiFacade resolves URLs, attaches Bearer headers, fires member-gate events, and reads blobs", async () => {
  installMockStorage({ stylematch_token: "tok-abc" });
  const events = [];
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  globalThis.dispatchEvent = (ev) => {
    events.push(ev);
    return true;
  };

  assert.equal(resolveApiUrl("/api/v1/admin/outputs"), `${API_ORIGIN}/api/v1/admin/outputs`);
  assert.equal(resolveApiUrl("/home-showcase/living-room-before.jpg", { sameOrigin: true }), "/home-showcase/living-room-before.jpg");

  const memberHdr = buildMemberHeaders({ idempotencyKey: "idem-1" });
  assert.equal(memberHdr.Authorization, "Bearer tok-abc");
  assert.equal(memberHdr["Idempotency-Key"], "idem-1");

  const smHdr = buildStylematchHeaders({ idempotencyKey: "sm-1", purpose: "test_purpose", caseAuthorization: "C-1" });
  assert.equal(smHdr["X-Purpose"], "test_purpose");
  assert.equal(smHdr["X-Case-Authorization"], "C-1");
  assert.equal(smHdr.Authorization, "Bearer tok-abc");

  await assert.rejects(
    () => requestJson("/api/v1/protected", {
      fetchImpl: async () => jsonResponse({ code: "EMAIL_NOT_VERIFIED", message: "請先完成驗證" }, 403),
    }),
    (err) => err.status === 403 && err.code === "EMAIL_NOT_VERIFIED" && err.message === "請先完成驗證",
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.code, "EMAIL_NOT_VERIFIED");

  const blob = await requestBlob("/api/v1/test-blob", {
    fetchImpl: async () => new Response(new Blob(["png-bytes"], { type: "image/png" }), { status: 200 }),
  });
  assert.equal(await blob.text(), "png-bytes");
});

test("adminOutputsApi builds query params, classifies outcomes, and guards output image paths", async () => {
  installMockStorage({ stylematch_token: "admin-tok" });
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    if (String(url).includes("/api/v1/admin/outputs?")) {
      return jsonResponse({ items: [{ id: "1", kind: "image_task" }], next_cursor: "cur-2" });
    }
    return new Response(new Blob(["img"], { type: "image/webp" }), { status: 200 });
  };

  const data = await listAdminOutputs(
    { kind: "image_task", status: "completed", q: "北歐", limit: 25, cursor: "cur-1" },
    { fetchImpl: mockFetch },
  );
  assert.equal(data.items.length, 1);
  assert.match(calls[0].url, /\/api\/v1\/admin\/outputs\?kind=image_task&status=completed&q=%E5%8C%97%E6%AD%90&cursor=cur-1&limit=25$/);
  assert.equal(calls[0].init.headers.Authorization, "Bearer admin-tok");

  const emptyOutcome = await listAdminOutputsOutcome(
    { status: "failed" },
    { fetchImpl: async () => jsonResponse({ items: [], next_cursor: null }) },
  );
  assert.equal(emptyOutcome.outcome_class, "empty");
  assert.equal(emptyOutcome.code, OUTCOME_CODES.A2_EMPTY);

  await assert.rejects(() => fetchAdminOutputBlob("/etc/passwd", { fetchImpl: mockFetch }), /圖片路徑不正確/);

  globalThis.URL.createObjectURL = () => "blob:admin-output-1";
  const objectUrl = await fetchAdminOutputBlobUrl("/api/v1/admin/outputs/render/123/before", { fetchImpl: mockFetch });
  assert.equal(objectUrl, "blob:admin-output-1");
});

test("adminPointsApi loads console tabs, normalizes grant expiries, and routes top-ups & roles", async () => {
  installMockStorage({ stylematch_token: "admin-tok" });
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method || "GET", headers: init.headers, body: init.body });
    if (url.includes("/admin/members?")) return jsonResponse({ summary: { total_members: 2 }, members: [{ user_id: "u1" }] });
    if (url.includes("/admin/points/transactions")) return jsonResponse({ transactions: [{ id: "tx1", delta: 100 }] });
    if (url.includes("/admin/usage-costs")) return jsonResponse({ records: [{ id: "c1" }] });
    if (url.includes("/admin/ip-audit")) return jsonResponse({ events: [{ id: "ip1" }] });
    if (url.includes("/admin/point-grants/expiries")) return jsonResponse({});
    return jsonResponse({ ok: true, wallet: { balance: 200 } });
  };

  const consoleData = await fetchAdminConsoleData({ q: "alice", txType: "admin_topup", txLimit: 50 }, { fetchImpl: mockFetch });
  assert.equal(consoleData.summary.total_members, 2);
  assert.equal(consoleData.members.length, 1);
  assert.equal(consoleData.transactions.length, 1);

  const costs = await fetchUsageCosts({ limit: 80 }, { fetchImpl: mockFetch });
  assert.equal(costs.records.length, 1);
  const ipAudit = await fetchIpAudit({ limit: 40 }, { fetchImpl: mockFetch });
  assert.equal(ipAudit.events.length, 1);
  const expiries = await fetchGrantExpiries({ fetchImpl: mockFetch });
  assert.deepEqual(expiries.expiries, []);

  await submitMemberTopup({ userId: "u/1", amount: 50, note: "bonus" }, { fetchImpl: mockFetch });
  await submitMemberTopup({ email: "a@b.c", amount: 100, note: "email" }, { fetchImpl: mockFetch });
  await updateMemberRole("u1", { role: "admin" }, { fetchImpl: mockFetch });

  assert.ok(calls.some((c) => c.url.includes("/admin/members/u%2F1/points/topup") && c.method === "POST" && c.headers["Idempotency-Key"]));
  assert.ok(calls.some((c) => c.url.includes("/admin/members/topup-by-email") && c.method === "POST"));
  assert.ok(calls.some((c) => c.url.includes("/admin/members/u1/role") && c.method === "PUT"));
});

test("aiGenerateApi covers capabilities, 5-mode task/trial lifecycle, sameOrigin samples, mask suggestions, directions, and checkout fallback", async () => {
  installMockStorage({ stylematch_token: "member-tok" });
  const requests = [];
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    requests.push({ url: u, method: init.method || "GET", headers: init.headers || {}, body: init.body });
    if (u.endsWith("/ai/direction-completion/schema")) return jsonResponse({ concept_generation_enabled: true });
    if (u.endsWith("/ai/health")) return jsonResponse({ adapter: "vgpumcp", vgpumcp: { configured: true } });
    if (u.endsWith("/stylematch/videomcp/capabilities")) return jsonResponse({ trial_budget: { can_cover_job: true } });
    if (u.endsWith("/ai/image-tasks") && init.method === "POST") {
      return jsonResponse({ task: { ai_task_id: "t-1", status: "queued" } });
    }
    if (u.endsWith("/ai/image-tasks/t-1")) return jsonResponse({ task: { ai_task_id: "t-1", status: "completed" } });
    if (u.includes("/download-entitlement")) return jsonResponse({ entitlement: { download_unlocked: false } });
    if (u === "/home-showcase/living-room-before.jpg") return new Response(new Blob(["jpg"]), { status: 200 });
    if (u.endsWith("/mask-suggestions")) return jsonResponse({ polygon: [] });
    if (u.endsWith("/videomcp/renders")) return jsonResponse({ render_id: "r-1", capability_token: "cap-1" });
    if (u.endsWith("/videomcp/renders/r-1/run")) return jsonResponse({ ok: true });
    if (u.endsWith("/videomcp/renders/r-1")) return jsonResponse({ status: "completed", final: true });
    if (u.endsWith("/direction-references")) {
      return jsonResponse({ ordered_sources: [{}, {}, {}, {}], known_pixels_preserved: true, shared_scene: true });
    }
    if (u.endsWith("/download")) return new Response(new Blob(["final-png"]), { status: 200 });
    if (u.endsWith("/checkout-session")) return jsonResponse({ code: "PAYMENT_PROVIDER_NOT_CONFIGURED", message: "no stripe" }, 503);
    if (u.endsWith("/sandbox-checkout")) return jsonResponse({ entitlement: { download_unlocked: true } });
    if (u.endsWith("/unlock-with-points")) return jsonResponse({ entitlement: { download_unlocked: true } });
    throw new Error(`Unexpected URL ${u}`);
  };

  const caps = await fetchAiCapabilitiesAndHealth({ fetchImpl: mockFetch });
  assert.equal(caps.schema.concept_generation_enabled, true);
  assert.equal(caps.health.comfyui, "online");
  assert.equal(caps.capabilities.trial_budget.can_cover_job, true);

  await assert.rejects(
    () => createAiImageTask({}, { isTxt2Img: true }, { fetchImpl: async () => jsonResponse({ code: "UNAUTHORIZED" }, 401) }),
    /使用純文字文生圖需先登入會員並完成 Email 驗證/,
  );

  const polled = await createAndPollImageTask({ prompt: "北歐客廳" }, {}, { fetchImpl: mockFetch });
  assert.equal(polled.latest.status, "completed");

  const ent = await fetchDownloadEntitlement("t-1", { sessionId: "cs_test" }, { fetchImpl: mockFetch });
  assert.equal(ent.entitlement.download_unlocked, false);

  const sampleBlob = await fetchSampleLivingRoomBlob(undefined, { fetchImpl: mockFetch });
  assert.equal(await sampleBlob.text(), "jpg");

  await requestMaskSuggestions("data:image/png;base64,AAA", { fetchImpl: mockFetch });
  const trial = await createAndPollTrialRender({ room: "客廳" }, { isAuthenticated: true }, { fetchImpl: mockFetch });
  assert.equal(trial.status.status, "completed");
  assert.match(videomcpRenderMediaUrls("r-1", "cap-1").afterUrl, /renders\/r-1\/after\?token=cap-1$/);
  const runReq = requests.find((r) => r.url.endsWith("/videomcp/renders/r-1/run"));
  assert.equal(runReq.headers["X-Render-Capability"], "cap-1");
  assert.equal(runReq.headers.Authorization, "Bearer member-tok");

  await fetchDirectionReferences("t-1", {}, { fetchImpl: mockFetch });
  await assert.rejects(
    () => fetchDirectionReferences("t-bad", {}, {
      fetchImpl: async () => jsonResponse({ ordered_sources: [{}], known_pixels_preserved: true, shared_scene: true }),
    }),
    /四方向共同底圖或原圖保留檢查未通過/,
  );

  const dlBlob = await downloadAiTaskOutput("t-1", {}, { fetchImpl: mockFetch });
  assert.equal(await dlBlob.text(), "final-png");

  const sandboxRes = await checkoutAiTaskDownload("t-1", { useSandbox: false }, { fetchImpl: mockFetch });
  assert.equal(sandboxRes.entitlement.download_unlocked, true);

  const ptsRes = await unlockOrCheckoutTask("t-1", { method: "points" }, { fetchImpl: mockFetch });
  assert.equal(ptsRes.entitlement.download_unlocked, true);
});
