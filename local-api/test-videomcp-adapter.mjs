import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CANVAS_POLICY,
  normalizeReferenceImage,
  normalizedCanvas,
} from "./modules/media/media-facade.mjs";
import {
  DAILY_RENDER_LIMIT,
  LOW_CHANGE_MESSAGE,
  SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD,
  STAGING_REFUSAL_MESSAGES,
  assertRenderIdentity,
  createDailyQuotaStore,
  createRestyleRenderService as createVideoMcpAdapter,
  filterLightingTerms,
  resolveDenoiseList,
} from "./modules/pipelines/restyle-render-service.mjs";
import {
  classifyStatus,
  createStdioMcpClient,
  createWebDavSocketClient,
  formatUserErrorMessage,
  interpretVideoJobStatus,
  resolveVideoMcpAccountPriority,
  resolveVideoMcpCommand,
  resolveVgpuClientBin,
} from "./modules/vgpu-gateway/index.mjs";
import {
  DEFAULT_NEGATIVE_PROMPT, DENOISE_BOUNDS, RENDER_STRENGTH, buildRenderPrompt, measureChangeRmse, normalizeRoomKey,
  selectRenderStrength, stripEmoji,
} from "./render-prompt.mjs";
import { createHash } from "node:crypto";

// node:sqlite needs Node >= 22.5; bun:sqlite exposes the same exec/prepare/run/get surface used by the adapter.
async function openDb() {
  try { const { DatabaseSync } = await import("node:sqlite"); return new DatabaseSync(":memory:"); }
  catch { const { Database } = await import("bun:sqlite"); return new Database(":memory:"); }
}

const scratchRoot = join(process.env.XDG_CACHE_HOME || join(process.env.HOME, ".cache"), "scratch", "stylematch-videomcp-test");
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });
// ImageMagick 6 does not write an EXIF block for a fresh JPEG, so splice a minimal big-endian APP1 with Orientation=6.
function withExifOrientation6(jpeg) {
  const tiff = Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "binary"), tiff]);
  const header = Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff]);
  return Buffer.concat([jpeg.subarray(0, 2), header, body, jpeg.subarray(2)]);
}
const legal = (c) => c.width % 64 === 0 && c.height % 64 === 0 && c.pixels >= CANVAS_POLICY.minPixels && c.pixels <= CANVAS_POLICY.maxPixels;
const member = { user_id: "user-a", tenant_id: "tenant-a", member_tier: "certified_member", trace_id: "trace-a" };

test("(a) canvas is always a 64-multiple within 0.75-1.25 MP", () => {
  for (const [w, h] of [[4032, 3024], [3024, 4032], [640, 480], [1920, 1080], [1080, 1920], [5000, 1000], [1216, 832], [100, 100], [8000, 8000]]) {
    const canvas = normalizedCanvas(w, h);
    assert.ok(legal(canvas), `${w}x${h} -> ${canvas.width}x${canvas.height} (${canvas.pixels})`);
  }
  assert.deepEqual(normalizedCanvas(1216, 832), { width: 1216, height: 832, pixels: 1011712 });
  assert.throws(() => normalizedCanvas(0, 10), { code: "VIDEO_IMAGE_DIMENSIONS_INVALID" });
});

test("(a) EXIF-rotated photo is baked upright, stripped and resized to a legal canvas", () => {
  const dir = mkdtempSync(join(scratchRoot, "img-"));
  try {
    const source = join(dir, "rotated.jpg");
    // 4000x3000 landscape pixels tagged orientation 6 (displayed as portrait 3000x4000).
    const plain = join(dir, "plain.jpg");
    const made = spawnSync("convert", ["-size", "4000x3000", "gradient:red-blue", plain], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
    writeFileSync(source, withExifOrientation6(readFileSync(plain)));
    const tag = spawnSync("identify", ["-format", "%[orientation]", source], { encoding: "utf8" }).stdout.trim();
    assert.equal(tag, "RightTop", "fixture must carry the EXIF orientation it tests");
    const result = normalizeReferenceImage({ sourcePath: source, outputPath: join(dir, "out.png") });
    console.log("normalization", JSON.stringify(result));
    assert.ok(result.output.height > result.output.width, "rotation must be applied (portrait output)");
    assert.ok(legal({ ...result.output, pixels: result.output.width * result.output.height }));
    assert.ok(["Undefined", "TopLeft"].includes(result.output.orientation));
    assert.match(result.sha256, /^[a-f0-9]{64}$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("(b) window/daylight vocabulary is removed and reported; neutral prompts pass untouched", () => {
  const r = filterLightingTerms("Scandinavian living room, large windows with natural light, daylight, 窗景與自然光, oak floor");
  console.log("filter", JSON.stringify(r));
  assert.deepEqual(r.removed.sort(), ["daylight", "natural light", "windows", "窗景", "自然光"].sort());
  assert.doesNotMatch(r.filtered, /window|daylight|natural light|窗|自然光/iu);
  assert.match(r.filtered, /Scandinavian living room/);
  assert.match(r.filtered, /oak floor/);
  assert.equal(r.filtered, "Scandinavian living room, oak floor");
  const clean = filterLightingTerms("modern oak kitchen");
  assert.deepEqual(clean, { filtered: "modern oak kitchen", removed: [] });
});

test("(b) removed terms are written to the audit log at create", async () => {
  const db = await openDb();
  const calls = [];
  const adapter = createVideoMcpAdapter(db, {
    dataDir: mkdtempSync(join(scratchRoot, "data-")), runEnabled: false,
    callTool: async (name, body) => { calls.push({ name, body }); return { status: "ok", data: { job_id: "job-1" } }; },
  });
  const png = spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout;
  const created = await adapter.create({ reference_image: `data:image/png;base64,${png.toString("base64")}`, prompt: "japandi bedroom with sunlight through windows" }, member, { authenticated: true });
  assert.deepEqual(calls.map((c) => c.name), ["video_job_create"]);
  assert.equal(calls[0].body.backend, "interior-restyle-colab");
  assert.doesNotMatch(calls[0].body.clips[0].prompt, /sunlight|windows/);
  const row = db.prepare("SELECT detail FROM stylematch_video_audit_log WHERE render_id=? AND action='video.prompt.filtered'").get(created.render_id);
  assert.deepEqual(JSON.parse(row.detail).removed.sort(), ["sunlight", "windows"]);
});

test("(c) daily limit: 10 reservations succeed, the 11th is refused, next Taipei day resets", async () => {
  const db = await openDb();
  let current = new Date("2026-09-30T15:59:00Z"); // 23:59 Asia/Taipei
  const quota = createDailyQuotaStore(db, { clock: () => current });
  for (let i = 1; i <= DAILY_RENDER_LIMIT; i += 1) assert.equal(quota.reserve().used, i);
  assert.throws(() => quota.reserve(), { code: "VIDEO_DAILY_LIMIT_REACHED", status: 429 });
  assert.equal(quota.inspect().used, 10);
  current = new Date("2026-09-30T16:00:00Z"); // 00:00 next day in Taipei
  assert.equal(quota.inspect().day, "2026-10-01");
  assert.equal(quota.reserve().used, 1);
});

test("(c) authentication gate refuses anonymous, placeholder and non-member identities", () => {
  assert.throws(() => assertRenderIdentity(member, { authenticated: false }), { code: "VIDEO_AUTH_REQUIRED", status: 401 });
  assert.throws(() => assertRenderIdentity({ ...member, user_id: "local-admin" }, { authenticated: true }), { code: "VIDEO_USER_IDENTITY_REQUIRED" });
  assert.throws(() => assertRenderIdentity({ ...member, member_tier: "general_member" }, { authenticated: true }), { code: "VIDEO_MEMBERSHIP_FORBIDDEN", status: 403 });
  assert.equal(assertRenderIdentity(member, { authenticated: true }), "user-a");
});

test("(c) run path: disabled by default, then quota-gated at 10 with a stub (no real video_job_run)", async () => {
  const db = await openDb();
  const calls = [];
  const stub = async (name, body) => {
    calls.push(name);
    if (name === "video_job_create") return { status: "ok", data: { job_id: `job-${calls.length}` } };
    if (name === "video_consent_request") return { status: "ok", data: { request_id: "req" } };
    if (name === "video_consent_grant") return { status: "ok", data: { token: "tok" } };
    if (name === "video_job_run") { assert.equal(body.consent_token, "tok"); return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } }; }
    throw new Error(name);
  };
  const dataDir = mkdtempSync(join(scratchRoot, "run-"));
  const png = spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout;
  const image = `data:image/png;base64,${png.toString("base64")}`;
  const disabled = createVideoMcpAdapter(db, { dataDir, callTool: stub, runEnabled: false });
  const first = await disabled.create({ reference_image: image, prompt: "modern loft" }, member, { authenticated: true });
  await assert.rejects(disabled.authorizeAndRun(first.render_id, member, { authenticated: true }), { code: "VIDEO_RUN_DISABLED" });
  assert.ok(!calls.includes("video_job_run"));

  const enabled = createVideoMcpAdapter(db, { dataDir, callTool: stub, runEnabled: true });
  await assert.rejects(enabled.authorizeAndRun(first.render_id, { ...member, user_id: "user-b" }, { authenticated: true }), { code: "VIDEO_RENDER_FORBIDDEN" });
  let accepted = 0;
  for (let i = 0; i < 11; i += 1) {
    const render = i === 0 ? first : await enabled.create({ reference_image: image, prompt: "modern loft" }, member, { authenticated: true });
    try { await enabled.authorizeAndRun(render.render_id, member, { authenticated: true }); accepted += 1; }
    catch (error) { assert.equal(error.code, "VIDEO_DAILY_LIMIT_REACHED"); }
  }
  assert.equal(accepted, 10);
  assert.equal(calls.filter((c) => c === "video_job_run").length, 10);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM stylematch_video_audit_log WHERE action='video.quota.refused'").get().c, 1);
});

test("synchronous videomcp refusal releases the reservation", async () => {
  const db = await openDb();
  const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout.toString("base64")}`;
  const adapter = createVideoMcpAdapter(db, {
    dataDir: mkdtempSync(join(scratchRoot, "refuse-")), runEnabled: true,
    callTool: async (name) => name === "video_job_create" ? { status: "ok", data: { job_id: "j" } } : { status: "not-run", code: "VMCP_BALANCE_INSUFFICIENT" },
  });
  const render = await adapter.create({ reference_image: image, prompt: "loft" }, member, { authenticated: true });
  await assert.rejects(adapter.authorizeAndRun(render.render_id, member, { authenticated: true }), { code: "VMCP_BALANCE_INSUFFICIENT" });
  assert.equal(adapter.quota.inspect().used, 0);
});

// ---------- R2 ----------

const FAKE_SERVER = `
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => {
  buf += c;
  for (let i = buf.indexOf("\\n"); i >= 0; i = buf.indexOf("\\n")) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\\n");
    if (m.method === "initialize") reply({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0" } });
    else if (m.method === "tools/call") {
      const { name, arguments: args } = m.params;
      if (name === "slow_tool" || (args && args.stall)) continue;
      if (name === "bridge_fail") { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: "VMCP_DAEMON_START_FAILED: x", data: { code: "VMCP_DAEMON_START_FAILED", class: "not-run" } } }) + "\\n"); continue; }
      const outcome = { status: "ok", code: "VMCP_OK", data: { echo: name, args, pid: process.pid } };
      reply({ content: [{ type: "text", text: JSON.stringify(outcome) }], structuredContent: outcome, isError: false });
    }
  }
});
`;

test("R2-1 stdio: registry resolves videomcp-stdio; one long-lived JSON-RPC child serves every call", async () => {
  assert.deepEqual(resolveVideoMcpCommand(), ["/opt/opencode-apps/videomcp/bin/videomcp-stdio"]);
  const dir = mkdtempSync(join(scratchRoot, "stdio-"));
  const regPath = join(dir, "mcp-apps.json");
  writeFileSync(regPath, JSON.stringify({ apps: { videomcp: { enabled: false, command: ["x"] } } }));
  assert.throws(() => resolveVideoMcpCommand(regPath), { code: "VIDEOMCP_NOT_REGISTERED" });
  const script = join(dir, "fake-server.mjs");
  writeFileSync(script, FAKE_SERVER);
  const client = createStdioMcpClient({ command: [process.execPath, script], timeouts: { default: 300, run: 900 } });
  try {
    const a = await client.callTool("video_job_status", { job_id: "j1" });
    const b = await client.callTool("video_job_create", { backend: "interior-restyle-colab" });
    assert.equal(a.data.echo, "video_job_status");
    assert.deepEqual(b.data.args, { backend: "interior-restyle-colab" });
    assert.equal(a.data.pid, b.data.pid, "same child process for both calls");
    assert.equal(client.pid, a.data.pid);
    // Timeout -> indeterminate (unknown), never a refusal; the client stays usable afterwards.
    // The timeout actually armed is reported per call: default for other tools, the run timeout only for video_job_run.
    await assert.rejects(client.callTool("slow_tool", {}), (e) => e.code === "VIDEOMCP_TIMEOUT" && e.details.outcome_class === "indeterminate" && e.details.timeout_ms === 300);
    await assert.rejects(client.callTool("video_job_run", { stall: true }), (e) => e.code === "VIDEOMCP_TIMEOUT" && e.details.outcome_class === "indeterminate" && e.details.timeout_ms === 900);
    await assert.rejects(client.callTool("bridge_fail", {}), (e) => e.details.outcome_class === "not-run" && e.details.vmcp_code === "VMCP_DAEMON_START_FAILED");
    assert.equal((await client.callTool("video_job_status", { job_id: "j2" })).data.pid, a.data.pid);
  } finally { client.close(); }
});

test("R2-4 timeouts: defaults are 15s for tools and 120s for video_job_run", async () => {
  const mod = await import("./modules/vgpu-gateway/index.mjs");
  assert.equal(mod.DEFAULT_TOOL_TIMEOUT_MS, 15000);
  assert.equal(mod.RUN_TOOL_TIMEOUT_MS, 120000);
});

test("R2-3 classifyStatus: only a final receipt ends polling; undecided never becomes failed", () => {
  const final = (status, code = "X") => ({ status: "ok", code: "VMCP_OK", data: { final: true, result: { status, code } } });
  assert.deepEqual(classifyStatus(final("ok", "VMCP_OK")), { final: true, status: "completed" });
  assert.deepEqual(classifyStatus(final("failed", "VMCP_BATCH_PARTIAL")), { final: true, status: "failed" });
  assert.deepEqual(classifyStatus(final("not-run", "VMCP_CANCELLED")), { final: true, status: "failed" });
  assert.deepEqual(classifyStatus({ status: "ok", data: { final: false } }), { final: false, status: "running" });
  assert.deepEqual(classifyStatus({ status: "indeterminate", code: "VMCP_STATE_STALE", data: {} }), { final: false, status: "unknown" });
  assert.deepEqual(classifyStatus({ status: "indeterminate", code: "VMCP_RESULT_RECEIPT_UNREADABLE", data: { final: true } }), { final: false, status: "unknown" });
  assert.deepEqual(classifyStatus(final("indeterminate", "VMCP_REMOTE_UNDECIDED")), { final: false, status: "unknown" });
  assert.deepEqual(classifyStatus({ status: "ok", data: { final: true, result: null } }), { final: false, status: "unknown" });
});

/** A running render driven by a scripted status sequence; the export dir and image bytes are real files. */
async function runningRender(statusScript) {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "settle-"));
  const exportDir = join(dataDir, "exports");
  mkdirSync(exportDir, { recursive: true });
  const calls = [];
  let step = 0;
  const callTool = async (name, body) => {
    calls.push({ name, body });
    if (name === "video_job_create") return { status: "ok", data: { job_id: "job-s" } };
    if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-9", disclosure: { account_id: "acct-a", max_cost_units: 3.24 } } };
    if (name === "video_consent_grant") return { status: "ok", data: { token: "t" } };
    if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
    if (name === "video_job_status") { const next = statusScript[Math.min(step, statusScript.length - 1)]; step += 1; if (next instanceof Error) throw next; return typeof next === "function" ? next(exportDir) : next; }
    throw new Error(name);
  };
  const adapter = createVideoMcpAdapter(db, { dataDir, exportDir, runEnabled: true, callTool });
  const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout.toString("base64")}`;
  const render = await adapter.create({ reference_image: image, prompt: "loft" }, member, { authenticated: true });
  await adapter.authorizeAndRun(render.render_id, member, { authenticated: true });
  const poll = () => adapter.status(render.render_id, member, { authenticated: true });
  const settledRows = () => db.prepare("SELECT detail FROM stylematch_video_audit_log WHERE render_id=? AND action='video.job.settled'").all(render.render_id).map((r) => JSON.parse(r.detail));
  return { adapter, db, exportDir, calls, render, poll, settledRows };
}
function okReceipt(exportDir, { corrupt = false, missing = false } = {}) {
  const bytes = spawnSync("convert", ["-size", "1216x832", "xc:teal", "PNG:-"]).stdout;
  const path = join(exportDir, "job-s_clip_1.png");
  if (!missing) writeFileSync(path, bytes);
  const sha = createHash("sha256").update(corrupt ? Buffer.from("other") : bytes).digest("hex");
  return { status: "ok", code: "VMCP_OK", data: { final: true, result: { status: "ok", code: "VMCP_OK", data: {
    account_id: "acct-a", clips: [{ index: 1, status: "ok", code: "VMCP_OK", path, bytes: bytes.length, sha256: sha }],
    spend: { status: "ok", code: "VMCP_OK", data: { spent_units: 1.37, method: "balance_delta" } } } } } };
}

test("R2-2/3/6 completed: artefact copied locally, sha256 verified, served from the copy; settled audited once with flat fields", async () => {
  const r = await runningRender([{ status: "ok", data: { final: false } }, (dir) => okReceipt(dir)]);
  assert.equal((await r.poll()).status, "running");
  const done = await r.poll();
  assert.equal(done.status, "completed");
  assert.equal(done.final, true);
  const row = r.db.prepare("SELECT output_path,output_sha256 FROM stylematch_video_render_jobs WHERE render_id=?").get(r.render.render_id);
  assert.ok(row.output_path.includes(r.render.render_id) && !row.output_path.startsWith(r.exportDir), "served path is the local copy");
  assert.equal(createHash("sha256").update(readFileSync(row.output_path)).digest("hex"), row.output_sha256);
  rmSync(join(r.exportDir, "job-s_clip_1.png"));
  assert.equal(r.adapter.readImage(r.render.render_id, member, "after", { authenticated: true }).bytes.length > 0, true, "after image needs no videomcp export");
  const pollsBefore = r.calls.filter((c) => c.name === "video_job_status").length;
  await r.poll(); await r.poll();
  assert.equal(r.calls.filter((c) => c.name === "video_job_status").length, pollsBefore, "terminal render is not re-polled");
  const settled = r.settledRows();
  console.log("settled", JSON.stringify(settled));
  assert.equal(settled.length, 1, "settled audit written exactly once");
  assert.equal(settled[0].actual_cost, 1.37);
  assert.equal(settled[0].account, "acct-a");
  assert.equal(settled[0].request_id, "req-9");
  assert.equal(settled[0].status, "completed");
});

test("R2-2 sha256 mismatch and missing file are failed_verification, never completed", async () => {
  const bad = await runningRender([(dir) => okReceipt(dir, { corrupt: true })]);
  const b = await bad.poll();
  assert.equal(b.status, "failed_verification");
  assert.equal(bad.settledRows()[0].verification.reason, "sha256 mismatch");
  assert.throws(() => bad.adapter.readImage(bad.render.render_id, member, "after", { authenticated: true }), { code: "VIDEO_OUTPUT_NOT_READY" });
  const gone = await runningRender([(dir) => okReceipt(dir, { missing: true })]);
  assert.equal((await gone.poll()).status, "failed_verification");
  assert.equal(gone.settledRows()[0].verification.reason, "exported file is missing");
});

test("R2-3 failed receipt keeps its code; transport errors and undecided codes stay unknown and polling resumes", async () => {
  const timeout = Object.assign(new Error("t"), { code: "VIDEOMCP_TIMEOUT", details: { outcome_class: "indeterminate" } });
  const r = await runningRender([
    timeout,
    { status: "indeterminate", code: "VMCP_STATE_STALE", data: { final: false } },
    { status: "indeterminate", code: "VMCP_RESULT_RECEIPT_UNREADABLE", data: { final: true } },
    { status: "ok", data: { final: true, result: { status: "failed", code: "VMCP_REMOTE_EXEC_FAILED", data: { account_id: "acct-a", spend: { status: "ok", data: { spent_units: 0.8 } } } } } },
  ]);
  for (let i = 0; i < 3; i += 1) {
    const s = await r.poll();
    assert.equal(s.status, "unknown", `poll ${i + 1}`);
    assert.equal(s.final, false);
  }
  assert.equal(r.settledRows().length, 0, "no settled audit while unknown");
  const failed = await r.poll();
  assert.equal(failed.status, "failed");
  assert.equal(failed.receipt_code, "VMCP_REMOTE_EXEC_FAILED");
  await r.poll();
  assert.equal(r.settledRows().length, 1);
  assert.equal(r.settledRows()[0].actual_cost, 0.8);
});

test("R2-5 denoise is chosen by the server per mode and only headquarter may override it", async () => {
  const db = await openDb();
  const calls = [];
  const adapter = createVideoMcpAdapter(db, { dataDir: mkdtempSync(join(scratchRoot, "denoise-")), runEnabled: false, callTool: async (name, body) => { calls.push(body); return { status: "ok", data: { job_id: `j${calls.length}` } }; } });
  const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout.toString("base64")}`;
  await adapter.create({ reference_image: image, prompt: "loft" }, member, { authenticated: true });
  assert.equal(calls[0].clips[0].denoise, RENDER_STRENGTH.furnish.denoise, "empty-room furnishing default");
  assert.deepEqual(calls[0].render, { ...RENDER_STRENGTH.furnish.render });
  await adapter.create({ reference_image: image, prompt: "loft", mode: "restyle" }, member, { authenticated: true });
  assert.equal(calls[1].clips[0].denoise, 0.55);
  assert.deepEqual(calls[1].render, {});
  for (const forbidden of [{ denoise: 0.7 }, { denoise_sweep: [0.6, 0.7] }, { render: { depth_end: 0.1 } }]) {
    await assert.rejects(adapter.create({ reference_image: image, prompt: "loft", ...forbidden }, member, { authenticated: true }), { code: "VIDEO_DENOISE_FORBIDDEN", status: 403 });
    await assert.rejects(adapter.create({ reference_image: image, prompt: "loft", ...forbidden }, { user_id: "anonymous", member_tier: "anonymous_trial" }, { authenticated: false }), { code: "VIDEO_DENOISE_FORBIDDEN" });
  }
  assert.equal(calls.length, 2, "a forbidden override never reaches videomcp");
  const hq = { ...member, member_tier: "headquarter" };
  await adapter.create({ reference_image: image, prompt: "loft", denoise: 0.7 }, hq, { authenticated: true });
  assert.equal(calls[2].clips[0].denoise, 0.7);
  await adapter.create({ reference_image: image, prompt: "loft", denoise_sweep: [0.55, 0.65, 0.75, 0.85] }, hq, { authenticated: true });
  assert.deepEqual(calls[3].clips.map((c) => c.denoise), [0.55, 0.65, 0.75, 0.85]);
  assert.equal(new Set(calls[3].clips.map((c) => c.prompt)).size, 1);
  await assert.rejects(adapter.create({ reference_image: image, prompt: "loft", denoise: 0.3 }, hq, { authenticated: true }), { code: "VIDEO_DENOISE_INVALID" });
  await assert.rejects(adapter.create({ reference_image: image, prompt: "loft", denoise_sweep: [0.5, 0.6, 0.7, 0.8, 0.9] }, hq, { authenticated: true }), { code: "VIDEO_DENOISE_INVALID" });
});

test("prompt builder: English catalog prompt + room furniture terms, emoji stripped, free text is a suffix, default negative", () => {
  const p = buildRenderPrompt({ style_id: "北歐風", room: "客廳", free_text: "✨ 溫潤木質", mode: "furnish" });
  assert.equal(p.style_id, "scandinavian");
  assert.equal(p.room_key, "living_room");
  assert.match(p.prompt, /^photorealistic interior photograph, fully furnished scandinavian interior/);
  assert.match(p.prompt, /sofa, coffee table, area rug, floor lamp/);
  assert.ok(p.prompt.endsWith(", 溫潤木質"), p.prompt);
  assert.doesNotMatch(p.prompt, /\p{Extended_Pictographic}/u);
  assert.equal(p.negative_prompt, DEFAULT_NEGATIVE_PROMPT);
  assert.match(DEFAULT_NEGATIVE_PROMPT, /empty room, unfurnished, bare walls, vacant, no furniture/);
  const bed = buildRenderPrompt({ style_id: "japanese", room: "主臥室", negative_prompt: "🛋️ clutter" });
  assert.match(bed.prompt, /bedroom, bed with headboard/);
  assert.equal(bed.negative_prompt, `${DEFAULT_NEGATIVE_PROMPT}, clutter`);
  assert.equal(buildRenderPrompt({}).style_id, "modern");
  assert.equal(normalizeRoomKey("不存在"), "room");
  assert.equal(stripEmoji("🏛️ 現代奢石"), "現代奢石");
  // The lighting filter still applies to the composed prompt (catalog "abundant daylight" is removed).
  const filtered = filterLightingTerms(p.prompt);
  assert.ok(filtered.removed.includes("daylight"));
  assert.match(filtered.filtered, /sofa/);
});

test("staging prompt: names every room item, drops floor-preservation wording; furnish prompt unchanged", () => {
  const s = buildRenderPrompt({ style_id: "modern", room: "客廳", free_text: "on the existing light grey tile floor, 保留原有地磚，溫潤木質", staging: true });
  assert.equal(s.mode, "furnish");
  assert.match(s.prompt, /a furnished .*living room with sofa, coffee table, area rug, floor lamp, side table, wall art/);
  assert.doesNotMatch(s.prompt, /existing|tile floor|保留原有地磚|原有地磚/u);
  assert.ok(s.prompt.endsWith(", 溫潤木質"), s.prompt);
  for (const room of ["主臥室", "書房", "餐廳"]) {
    const p = buildRenderPrompt({ room, staging: true });
    // Terms follow the first " with " (an item may itself contain "with", e.g. "bed with headboard").
    const terms = p.prompt.slice(p.prompt.indexOf(" with ") + 6);
    assert.ok(terms && terms.split(",").length >= 5, `${room}: ${p.prompt}`);
  }
  const f = buildRenderPrompt({ style_id: "modern", room: "客廳", free_text: "on the existing tile floor", mode: "furnish" });
  assert.match(f.prompt, /fully furnished/);
  assert.match(f.prompt, /existing tile floor/, "furnish mode keeps free text untouched");
});

test("strength selection: furnish 0.80 with weak ControlNet, restyle 0.55, within backend bounds", () => {
  assert.deepEqual(selectRenderStrength("furnish"), { denoise: 0.8, render: { depth_strength: 0.35, depth_end: 0.5, canny_strength: 0.15 } });
  assert.deepEqual(selectRenderStrength("restyle"), { denoise: 0.55, render: {} });
  assert.deepEqual(selectRenderStrength("bogus"), selectRenderStrength("furnish"));
  for (const mode of ["furnish", "restyle"]) {
    const { denoise } = selectRenderStrength(mode);
    assert.ok(denoise >= DENOISE_BOUNDS.min && denoise <= DENOISE_BOUNDS.max);
  }
  assert.deepEqual(resolveDenoiseList({}, 0.8), [0.8]);
});

test("measureChangeRmse: identical images ~0, different images large, unreadable -> null", () => {
  const dir = mkdtempSync(join(scratchRoot, "rmse-"));
  try {
    const a = join(dir, "a.png"); const b = join(dir, "b.png"); const small = join(dir, "s.png");
    spawnSync("convert", ["-size", "256x128", "xc:gray", a]);
    spawnSync("convert", ["-size", "256x128", "xc:white", b]);
    spawnSync("convert", ["-size", "128x64", "xc:gray", small]);
    assert.equal(measureChangeRmse({ inputPath: a, outputPath: a, probePath: join(dir, "p.png") }), 0);
    assert.ok(measureChangeRmse({ inputPath: a, outputPath: b, probePath: join(dir, "p.png") }) > 0.4);
    assert.ok(measureChangeRmse({ inputPath: a, outputPath: small, probePath: join(dir, "p.png") }) < 0.01, "resized to the input canvas first");
    assert.equal(measureChangeRmse({ inputPath: a, outputPath: join(dir, "missing.png"), probePath: join(dir, "p.png") }), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** A running render whose verified output is either a copy of the normalized input or a visibly different image. */
async function guardRender({ nearCopy, spentUnits = 0, receiptStatus = "ok" }) {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "guard-"));
  const exportDir = join(dataDir, "exports");
  mkdirSync(exportDir, { recursive: true });
  let normalizedPath = null;
  const callTool = async (name) => {
    if (name === "video_job_create") return { status: "ok", data: { job_id: "job-g" } };
    if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-g", disclosure: { account_id: "acct-a" } } };
    if (name === "video_consent_grant") return { status: "ok", data: { token: "t" } };
    if (name === "video_job_run") return { status: "ok", data: { final: false } };
    if (name === "video_job_status") {
      const spend = { status: "ok", data: { spent_units: spentUnits } };
      if (receiptStatus !== "ok") return { status: "ok", data: { final: true, result: { status: receiptStatus, code: "VMCP_REMOTE_EXEC_FAILED", data: { spend } } } };
      const bytes = nearCopy ? readFileSync(normalizedPath) : spawnSync("convert", ["-size", "1216x832", "xc:teal", "PNG:-"]).stdout;
      const path = join(exportDir, "job-g_clip_1.png");
      writeFileSync(path, bytes);
      return { status: "ok", data: { final: true, result: { status: "ok", code: "VMCP_OK", data: {
        clips: [{ index: 1, status: "ok", path, sha256: createHash("sha256").update(bytes).digest("hex") }], spend } } } };
    }
    throw new Error(name);
  };
  const adapter = createVideoMcpAdapter(db, { dataDir, exportDir, runEnabled: true, callTool, quota: {} });
  const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1216x832", "gradient:gray-white", "PNG:-"]).stdout.toString("base64")}`;
  const render = await adapter.create({ reference_image: image, style_id: "modern", room: "客廳" }, member, { authenticated: true });
  normalizedPath = db.prepare("SELECT normalized_image_path p FROM stylematch_video_render_jobs WHERE render_id=?").get(render.render_id).p;
  await adapter.authorizeAndRun(render.render_id, member, { authenticated: true });
  return { adapter, db, render };
}

test("low-change guard: near-copy output is low_change, not success; budget reservation and daily slot are returned", async () => {
  const r = await guardRender({ nearCopy: true, spentUnits: 0 });
  assert.equal(r.adapter.quota.inspect().used, 1);
  assert.equal(r.adapter.trialBudget.inspect().reserved_units, 5);
  const s = await r.adapter.status(r.render.render_id, member, { authenticated: true });
  assert.equal(s.status, "low_change");
  assert.equal(s.final, true);
  assert.equal(s.message, LOW_CHANGE_MESSAGE);
  assert.equal(s.receipt_code, "STYLEMATCH_LOW_CHANGE");
  assert.equal(r.adapter.quota.inspect().used, 0, "daily slot released");
  assert.deepEqual([r.adapter.trialBudget.inspect().reserved_units, r.adapter.trialBudget.inspect().spent_units], [0, 0]);
  assert.throws(() => r.adapter.readImage(r.render.render_id, member, "after", { authenticated: true }), { code: "VIDEO_OUTPUT_NOT_READY" });
  const settled = JSON.parse(r.db.prepare("SELECT detail FROM stylematch_video_audit_log WHERE action='video.job.settled'").get().detail);
  assert.equal(settled.change.low_change, true);
  assert.ok(settled.change.max_rmse < 0.12);
  assert.equal(settled.quota_released, true);
  await r.adapter.status(r.render.render_id, member, { authenticated: true });
  assert.equal(r.adapter.quota.inspect().used, 0, "terminal row releases exactly once");
});

test("low-change guard: a real change stays completed and keeps the daily slot", async () => {
  const r = await guardRender({ nearCopy: false, spentUnits: 0.5 });
  const s = await r.adapter.status(r.render.render_id, member, { authenticated: true });
  assert.equal(s.status, "completed");
  assert.equal(r.adapter.quota.inspect().used, 1);
  assert.equal(r.adapter.trialBudget.inspect().spent_units, 0.5);
});

// As served by vgpumcp 3b115a8 (capability_digest b879fc8a...3b00).
const STAGING_DESCRIPTOR = {
  backend_id: "interior-staging-colab", readiness: "ready", graph_kind: "image_inpaint", gpu_shapes: ["L4"], max_clips: 4,
  render_params: {
    steps: { type: "integer", min: 10, max: 60, default: 30 }, cfg: { type: "number", min: 1, max: 12, default: 5 },
    depth_strength: { type: "number", min: 0, max: 1.5, default: 0.4 }, depth_end: { type: "number", min: 0, max: 1, default: 0.4 },
    canny_strength: { type: "number", min: 0, max: 1.5, default: 0.35 }, canny_end: { type: "number", min: 0, max: 1, default: 0.5 },
    grow_mask_px: { type: "integer", min: 0, max: 64, default: 8 }, feather_px: { type: "integer", min: 0, max: 64, default: 16 },
    inpaint_patch: { type: "boolean", default: true },
  },
  clip_params: { denoise: { type: "number", min: 0.6, max: 1, default: 1 } },
  mask_input: { role: "mask", format: "png", bit_depth: 8, colour_types: [0, 2, 4, 6], canvas: "equals_reference", threshold: 128, coverage_percent: [1, 90], max_bytes: 20971520 },
};
const sha256Of = (bytes) => createHash("sha256").update(bytes).digest("hex");
/** vgpumcp create echo: data.mask carries the digest of the staged mask bytes. */
const maskEcho = (body, puts = []) => {
  const put = puts.find((p) => p.path === body.mask_image);
  return { sha256: sha256Of(put ? put.bytes : readFileSync(body.mask_image)), coverage_percent: 49.5 };
};
const stagingDisclosure = (maskSha, overrides = {}) => ({
  account_id: "acct-a", images_leaving_host: 2, image_sha256: ["ref-sha", maskSha],
  images: [{ role: "reference", sha256: "ref-sha" }, { role: "mask", sha256: maskSha, coverage_percent: 49.5 }], ...overrides,
});
const pngDataUrl = (args) => `data:image/png;base64,${spawnSync("convert", args).stdout.toString("base64")}`;
const stagingRef = () => pngDataUrl(["-size", "1216x832", "gradient:gray-white", "PNG:-"]);
const stagingMask = (size = "1216x832") => pngDataUrl(["-size", size, "xc:black", "-fill", "white", "-draw", "rectangle 0,420 1215,831", "PNG:-"]);

async function stagingAdapter({ stagingEnabled = true, descriptor = STAGING_DESCRIPTOR, webdav = true, extra = {} } = {}) {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "staging-"));
  const calls = [];
  const puts = [];
  const callTool = async (name, body) => {
    calls.push({ name, body });
    if (name === "video_backends") return { status: "ok", data: descriptor ? [{ backend_id: "interior-restyle-colab", readiness: "ready" }, descriptor] : [] };
    if (name === "vgpumcp_cache_provision") return { status: "ok", data: {} };
    if (extra.callTool) {
      const answer = await extra.callTool(name, body, puts);
      if (answer !== undefined) return answer;
    }
    if (name === "video_job_create") return { status: "ok", data: { job_id: `job-${calls.length}`, ...(body.mask_image ? { mask: maskEcho(body, puts) } : {}) } };
    throw new Error(name);
  };
  const webdavClient = webdav ? { getDavPrefix: () => "", setDavPrefix: () => {}, putInput: async (path, bytes) => { puts.push({ path, bytes }); return path; }, getOutput: async () => Buffer.alloc(0) } : undefined;
  const adapter = createVideoMcpAdapter(db, { dataDir, runEnabled: true, callTool, stagingEnabled, ...(webdavClient ? { webdavClient } : {}), ...(extra.options || {}) });
  return { adapter, db, calls, puts, dataDir };
}

test("staging flag off (default): staging create and mask suggestion are refused before videomcp; furnish is unchanged", async () => {
  delete process.env.STYLEMATCH_STAGING_ENABLED;
  const db = await openDb();
  const calls = [];
  const adapter = createVideoMcpAdapter(db, { dataDir: mkdtempSync(join(scratchRoot, "staging-off-")), runEnabled: false, callTool: async (name, body) => { calls.push({ name, body }); return { status: "ok", data: { job_id: "j" } }; } });
  assert.equal(adapter.capabilities().staging_enabled, false);
  await assert.rejects(adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true }), { code: "VIDEO_STAGING_DISABLED", status: 503 });
  assert.throws(() => adapter.suggestMask({ reference_image: stagingRef() }), { code: "VIDEO_STAGING_DISABLED" });
  assert.equal(calls.length, 0, "nothing reaches videomcp while the flag is off");
  const furnish = await adapter.create({ reference_image: stagingRef(), style_id: "modern", room: "客廳" }, member, { authenticated: true });
  assert.equal(furnish.mode, "furnish");
  assert.equal(calls[0].body.backend, "interior-restyle-colab");
  assert.equal(calls[0].body.mask_image, undefined);
  assert.equal(calls[0].body.clips[0].denoise, RENDER_STRENGTH.furnish.denoise);
});

test("staging payload: interior-staging-colab, mask_image is one inputs/ path, grow/feather/denoise from the live descriptor", async () => {
  const s = await stagingAdapter();
  const r = await s.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask(), style_id: "modern", room: "客廳" }, member, { authenticated: true });
  const create = s.calls.find((c) => c.name === "video_job_create").body;
  assert.equal(create.backend, "interior-staging-colab");
  assert.equal(create.gpu_shape, "L4");
  assert.deepEqual(create.reference_images, [`inputs/${r.render_id}.png`]);
  assert.equal(create.mask_image, `inputs/${r.render_id}_mask.png`);
  assert.equal(typeof create.mask_image, "string");
  assert.deepEqual(create.render, { grow_mask_px: 8, feather_px: 16 });
  assert.deepEqual(create.clips.map((c) => c.denoise), [1]);
  assert.equal(create.exec_timeout_seconds, 600, "validated staging timeout, not the restyle 1800");
  assert.match(create.clips[0].prompt, /a furnished .*living room with sofa, coffee table, area rug, floor lamp, side table, wall art/);
  assert.deepEqual(s.puts.map((p) => p.path), [`inputs/${r.render_id}.png`, `inputs/${r.render_id}_mask.png`]);
  const maskPut = s.puts[1].bytes;
  assert.equal(createHash("sha256").update(maskPut).digest("hex"), r.mask.sha256, "the staged bytes are the digest the row records");
  const info = spawnSync("identify", ["-format", "%w %h %[channels] %[bit-depth]", "png:-"], { input: maskPut, encoding: "utf8" }).stdout.trim().split(/\s+/u);
  assert.deepEqual([info[0], info[1], info[3]], ["1216", "832", "8"]);
  assert.match(info[2], /^gray/u);
  assert.ok(r.mask.coverage > 0.45 && r.mask.coverage < 0.55, `coverage ${r.mask.coverage}`);
  const ihdr = maskPut.indexOf("IHDR");
  // IHDR data after the 4-byte type: width(4) height(4) bit_depth colour_type compression filter interlace.
  assert.equal(maskPut[ihdr + 12], 8, "bit depth 8");
  assert.equal(maskPut[ihdr + 13], 0, "colour type 0");
  assert.equal(maskPut[ihdr + 16], 0, "non-interlaced");
  assert.ok(maskPut.length <= STAGING_DESCRIPTOR.mask_input.max_bytes);
  const allowedRender = new Set(Object.keys(STAGING_DESCRIPTOR.render_params));
  assert.ok(Object.keys(create.render).every((key) => allowedRender.has(key)), "render keys are a subset of the served whitelist");
  assert.equal(create.render.denoise, undefined, "denoise is per clip, never in render");
  const row = s.db.prepare("SELECT render_mode,mask_sha256,mask_path FROM stylematch_video_render_jobs WHERE render_id=?").get(r.render_id);
  assert.equal(row.render_mode, "staging");
  assert.equal(row.mask_sha256, r.mask.sha256);
  assert.equal(r.mode, "staging");
});

test("staging refusals: mask missing, canvas mismatch, coverage, backend not ready - none creates a job", async () => {
  const s = await stagingAdapter();
  await assert.rejects(s.adapter.create({ reference_image: stagingRef(), mode: "staging" }, member, { authenticated: true }), { code: "VIDEO_MASK_REQUIRED" });
  await assert.rejects(s.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask("1200x832") }, member, { authenticated: true }), { code: "VIDEO_MASK_CANVAS_MISMATCH" });
  await assert.rejects(s.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: pngDataUrl(["-size", "1216x832", "xc:white", "PNG:-"]) }, member, { authenticated: true }), { code: "VIDEO_MASK_COVERAGE_OUT_OF_RANGE" });
  assert.equal(s.calls.filter((c) => c.name === "video_job_create").length, 0);
  const notReady = await stagingAdapter({ descriptor: { ...STAGING_DESCRIPTOR, readiness: "not_ready", readiness_reasons: ["pins"] } });
  await assert.rejects(notReady.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true }), { code: "VIDEO_STAGING_NOT_READY" });
  const absent = await stagingAdapter({ descriptor: null });
  await assert.rejects(absent.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true }), { code: "VIDEO_STAGING_NOT_READY" });
  assert.equal([...notReady.calls, ...absent.calls].filter((c) => c.name === "video_job_create").length, 0);
});

test("staging create refusals from vgpumcp map to user-safe copy; furnish refusals are unchanged", async () => {
  for (const code of Object.keys(STAGING_REFUSAL_MESSAGES)) {
    const s = await stagingAdapter({ extra: { callTool: async (name) => (name === "video_job_create" ? { status: "failed", code, message: `raw ${code}` } : undefined) } });
    await assert.rejects(
      s.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true }),
      (error) => error.code === code && error.status === 422 && error.message === STAGING_REFUSAL_MESSAGES[code] && !/VMCP|raw/u.test(error.message),
    );
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM stylematch_video_render_jobs").get().n, 0, `${code}: no row`);
  }
  const f = await stagingAdapter({ extra: { callTool: async (name) => (name === "video_job_create" ? { status: "failed", code: "VMCP_MASK_UNSUPPORTED", message: "raw" } : undefined) } });
  await assert.rejects(f.adapter.create({ reference_image: stagingRef(), style_id: "modern", room: "客廳" }, member, { authenticated: true }), { code: "VMCP_MASK_UNSUPPORTED", status: 502 });
});

test("staging create: data.mask digest must equal the approved mask, otherwise no row is kept", async () => {
  const s = await stagingAdapter({ extra: { callTool: async (name) => (name === "video_job_create" ? { status: "ok", data: { job_id: "job-x", mask: { sha256: "0".repeat(64), coverage_percent: 50 } } } : undefined) } });
  await assert.rejects(s.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true }), { code: "VIDEO_MASK_DIGEST_MISMATCH" });
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM stylematch_video_render_jobs").get().n, 0);
  const missing = await stagingAdapter({ extra: { callTool: async (name) => (name === "video_job_create" ? { status: "ok", data: { job_id: "job-y" } } : undefined) } });
  await assert.rejects(missing.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true }), { code: "VIDEO_MASK_DIGEST_MISMATCH" });
});

test("staging consent: grant only when the disclosure lists 2 images with the approved mask; otherwise refused and released", async () => {
  const bad = [
    (sha) => stagingDisclosure(sha, { images_leaving_host: 1 }),
    (sha) => stagingDisclosure(sha, { image_sha256: ["ref-sha", "f".repeat(64)] }),
    (sha) => stagingDisclosure(sha, { images: [{ role: "reference", sha256: "ref-sha" }] }),
    () => ({ account_id: "acct-a", images_leaving_host: 1, image_sha256: ["ref-sha"] }),
  ];
  for (const disclosure of [...bad, (sha) => stagingDisclosure(sha)]) {
    const granted = [];
    let maskSha = null;
    const s = await stagingAdapter({ extra: { options: { quota: {} }, callTool: async (name) => {
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "req", disclosure: disclosure(maskSha) } };
      if (name === "video_consent_grant") { granted.push(name); return { status: "ok", data: { token: "t" } }; }
      if (name === "video_job_run") return { status: "ok", data: { final: false } };
      return undefined;
    } } });
    const r = await s.adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true });
    maskSha = r.mask.sha256;
    if (disclosure === bad.at(-1) || bad.includes(disclosure)) {
      await assert.rejects(s.adapter.authorizeAndRun(r.render_id, member, { authenticated: true }), { code: "VIDEO_STAGING_DISCLOSURE_MISMATCH" });
      assert.equal(granted.length, 0, "consent never granted");
      assert.equal(s.adapter.quota.inspect().used, 0, "daily slot released");
      assert.equal(s.adapter.trialBudget.inspect().reserved_units, 0, "reservation released");
    } else {
      const run = await s.adapter.authorizeAndRun(r.render_id, member, { authenticated: true });
      assert.equal(run.status, "running");
      assert.equal(granted.length, 1);
    }
  }
});

test("suggestMask (flag on): CPU suggestion on the normalized canvas, nothing staged or created", async () => {
  const s = await stagingAdapter();
  const m = s.adapter.suggestMask({ reference_image: stagingRef() });
  assert.deepEqual(m.canvas, { width: 1216, height: 832 });
  assert.ok(m.coverage >= 0.01 && m.coverage <= 0.9);
  assert.match(m.mask_image, /^data:image\/png;base64,/u);
  assert.match(m.normalized_image, /^data:image\/png;base64,/u);
  assert.equal(s.calls.length, 0);
  assert.equal(s.puts.length, 0);
});

test("staging low-change guard measures inside the mask: unchanged mask area is low_change and returns slot + reservation", async () => {
  let row = null;
  const s = await stagingAdapter({ webdav: false, extra: {
    options: { quota: {}, exportDir: null },
    callTool: async (name) => {
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-st", disclosure: { account_id: "acct-a" } } };
      if (name === "video_consent_grant") return { status: "ok", data: { token: "t" } };
      if (name === "video_job_run") return { status: "ok", data: { final: false } };
      if (name === "video_job_status") {
        // Output = input with the area ABOVE the mask repainted: a whole-image guard would call this a change.
        const out = join(s.dataDir, "exports", "job-st_clip_1.png");
        mkdirSync(join(s.dataDir, "exports"), { recursive: true });
        spawnSync("convert", [row.normalized_image_path, "-fill", "teal", "-draw", "rectangle 0,0 1215,300", out]);
        const bytes = readFileSync(out);
        return { status: "ok", data: { final: true, result: { status: "ok", code: "VMCP_OK", data: { clips: [{ index: 1, status: "ok", path: out, sha256: createHash("sha256").update(bytes).digest("hex") }], spend: { status: "ok", data: { spent_units: 0 } } } } } };
      }
      throw new Error(name);
    },
  } });
  // exportDir must contain the clip; rebuild the adapter with it now that dataDir is known.
  const adapter = createVideoMcpAdapter(s.db, { dataDir: s.dataDir, exportDir: join(s.dataDir, "exports"), runEnabled: true, stagingEnabled: true, quota: {}, callTool: async (name, body) => {
    if (name === "video_backends") return { status: "ok", data: [STAGING_DESCRIPTOR] };
    if (name === "video_job_create") return { status: "ok", data: { job_id: "job-st", mask: maskEcho(body) } };
    if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-st", disclosure: stagingDisclosure(row.mask_sha256) } };
    if (name === "video_consent_grant") return { status: "ok", data: { token: "t" } };
    if (name === "video_job_run") return { status: "ok", data: { final: false } };
    if (name === "video_job_status") {
      const out = join(s.dataDir, "exports", "job-st_clip_1.png");
      mkdirSync(join(s.dataDir, "exports"), { recursive: true });
      spawnSync("convert", [row.normalized_image_path, "-fill", "teal", "-draw", "rectangle 0,0 1215,300", out]);
      const bytes = readFileSync(out);
      return { status: "ok", data: { final: true, result: { status: "ok", code: "VMCP_OK", data: { clips: [{ index: 1, status: "ok", path: out, sha256: createHash("sha256").update(bytes).digest("hex") }], spend: { status: "ok", data: { spent_units: 0 } } } } } };
    }
    throw new Error(`${name} ${JSON.stringify(body)}`);
  } });
  const r = await adapter.create({ reference_image: stagingRef(), mode: "staging", mask_image: stagingMask() }, member, { authenticated: true });
  row = s.db.prepare("SELECT * FROM stylematch_video_render_jobs WHERE render_id=?").get(r.render_id);
  await adapter.authorizeAndRun(r.render_id, member, { authenticated: true });
  assert.equal(adapter.quota.inspect().used, 1);
  const st = await adapter.status(r.render_id, member, { authenticated: true });
  assert.equal(st.status, "low_change");
  assert.equal(adapter.quota.inspect().used, 0, "daily slot released");
  assert.equal(adapter.trialBudget.inspect().reserved_units, 0, "reservation released");
  const settled = JSON.parse(s.db.prepare("SELECT detail FROM stylematch_video_audit_log WHERE action='video.job.settled' AND render_id=?").get(r.render_id).detail);
  assert.equal(settled.change.scope, "mask");
  assert.equal(settled.change.max_rmse, 0);
});

test("failed receipt returns the daily slot as well as the budget reservation", async () => {
  const r = await guardRender({ nearCopy: false, receiptStatus: "failed", spentUnits: 0 });
  const s = await r.adapter.status(r.render.render_id, member, { authenticated: true });
  assert.equal(s.status, "failed");
  assert.equal(r.adapter.quota.inspect().used, 0);
  assert.equal(r.adapter.trialBudget.inspect().reserved_units, 0);
});

test("VGPU_CLIENT_BIN override, VGPU_CLIENT_ACCOUNT_PRIORITY ordering, and miatlab.api hard-blocking", () => {
  assert.equal(resolveVgpuClientBin({}), "/usr/local/bin/vgpumcp-client");
  assert.equal(resolveVgpuClientBin({ VGPU_CLIENT_BIN: "/opt/stylematch-main/bin/vgpumcp-client" }), "/opt/stylematch-main/bin/vgpumcp-client");

  assert.deepEqual(resolveVideoMcpAccountPriority({}), ["kinmencabin", "braworm", "bigdatadog", "fraworm", "jewery-101", "buyao2014", "raw.sob.com.tw", "yeatsluo"]);
  assert.deepEqual(resolveVideoMcpAccountPriority({ VGPU_CLIENT_ACCOUNT: "braworm" }), ["braworm"]);
  assert.throws(() => resolveVideoMcpAccountPriority({ VGPU_CLIENT_ACCOUNT: "miatlab.api" }), { code: "VGPU_ACCOUNT_BLOCKED" });

  const ordered = resolveVideoMcpAccountPriority({
    VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin, miatlab.api, braworm, bigdatadog, fraworm, jewery-101, raw.sob.com.tw, yeatsluo, braworm",
    VGPU_CLIENT_ACCOUNT: "yeatsluo",
  });
  assert.deepEqual(ordered, ["kinmencabin", "braworm", "bigdatadog", "fraworm", "jewery-101", "raw.sob.com.tw", "yeatsluo"]);
  assert.equal(ordered.includes("miatlab.api"), false);

  assert.throws(
    () => resolveVideoMcpAccountPriority({ VGPU_CLIENT_ACCOUNT_PRIORITY: "miatlab.api, MIATLAB.API" }),
    { code: "VGPU_ACCOUNT_BLOCKED" }
  );

  const cmd = resolveVideoMcpCommand(undefined, {
    env: {
      VGPU_CLIENT_BIN: "/opt/stylematch-main/bin/vgpumcp-client",
      VGPU_CLIENT_ACCOUNT_PRIORITY: "kinmencabin,miatlab.api,braworm",
      VGPU_CLIENT_ACCOUNTS_ROOT: "/opt/stylematch-main/config/accounts",
      VGPU_CLIENT_CA: "/opt/stylematch-main/config/server-ca.pem",
      VGPU_CLIENT_SERVER: "https://192.168.100.141:8100/mcp",
      VGPU_CLIENT_DAV_SOCKET: "/run/stylematch-main/dav.sock",
    },
  });
  assert.deepEqual(cmd, [
    "/opt/stylematch-main/bin/vgpumcp-client",
    "stdio",
    "--accounts-root", "/opt/stylematch-main/config/accounts",
    "--ca", "/opt/stylematch-main/config/server-ca.pem",
    "--server", "https://192.168.100.141:8100/mcp",
    "--dav-socket", "/run/stylematch-main/dav.sock",
    "--account", "kinmencabin",
    "--account", "braworm",
  ]);
});

test("videomcp pre-S1 account failover across create() and authorizeAndRun(), with strict zero-retry on indeterminate", async () => {
  const db = await openDb();
  const dataDir = mkdtempSync(join(scratchRoot, "acct-failover-"));
  const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout.toString("base64")}`;
  const events = [];

  const adapter = createVideoMcpAdapter(db, {
    dataDir,
    runEnabled: true,
    davSocketPath: null,
    accountPriority: ["kinmencabin", "miatlab.api", "braworm", "bigdatadog", "raw.sob.com.tw", "yeatsluo"],
    maxAccountsPerJob: 1,
    callTool: async (name, body, meta) => {
      const acct = meta?.account;
      events.push({ acct, name, body });
      if (name === "video_job_create") {
        if (acct === "kinmencabin") {
          const err = new Error("missing local credential profile");
          err.code = "VIDEOMCP_UNAVAILABLE";
          err.status = 503;
          err.details = { outcome_class: "not-run", vmcp_code: "VGPU_CLIENT_ACCOUNT_NOT_FOUND" };
          throw err;
        }
        return { status: "ok", data: { job_id: `job_${acct}` } };
      }
      if (name === "video_consent_request") {
        if (acct === "braworm") return { status: "not-run", code: "VMCP_CREDENTIAL_EXPIRED" };
        return { status: "ok", data: { request_id: `req_${acct}`, disclosure: { account_id: `hash_${acct}` } } };
      }
      if (name === "video_consent_grant") return { status: "ok", data: { token: `tok_${acct}` } };
      if (name === "video_job_run") {
        if (acct === "bigdatadog") return { status: "not-run", code: "VMCP_ACCOUNT_COOLDOWN_ACTIVE" };
        return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
      }
      if (name === "video_job_status") return { status: "ok", data: { final: false } };
      throw new Error(`Unexpected tool: ${name}`);
    },
  });

  const created = await adapter.create({ reference_image: image, style_id: "modern", room: "客廳" }, member, { authenticated: true });
  assert.equal(created.videomcp_job_id, "job_braworm");

  const running = await adapter.authorizeAndRun(created.render_id, member, { authenticated: true });
  assert.equal(running.status, "running");
  assert.equal(running.disclosure.request_id, "req_raw.sob.com.tw");
  assert.equal(events.some((e) => e.acct === "miatlab.api"), false, "miatlab.api must never be attempted");

  await adapter.status(created.render_id, member, { authenticated: true });
  assert.equal(events.filter((e) => e.name === "video_job_status")[0].acct, "raw.sob.com.tw", "status polls the winning failover account");
  assert.equal(adapter.quota.inspect().used, 1);
  assert.equal(adapter.trialBudget.inspect().reserved_units, 5);

  // Indeterminate during video_job_run must NEVER fail over and must keep status='unknown' + reservation held.
  const db2 = await openDb();
  const indetCalls = [];
  const adapterIndet = createVideoMcpAdapter(db2, {
    dataDir: mkdtempSync(join(scratchRoot, "acct-indet-")),
    runEnabled: true,
    davSocketPath: null,
    accountPriority: ["kinmencabin", "braworm"],
    maxAccountsPerJob: 1,
    callTool: async (name, _body, meta) => {
      indetCalls.push({ acct: meta?.account, name });
      if (name === "video_job_create") return { status: "ok", data: { job_id: `job_${meta.account}` } };
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "req_1", disclosure: { account_id: "hash_k" } } };
      if (name === "video_consent_grant") return { status: "ok", data: { token: "tok_k" } };
      if (name === "video_job_run") {
        const err = new Error("videomcp video_job_run timed out");
        err.code = "VIDEOMCP_TIMEOUT";
        err.status = 504;
        err.details = { outcome_class: "indeterminate" };
        throw err;
      }
      throw new Error(`Unexpected tool: ${name}`);
    },
  });
  const c2 = await adapterIndet.create({ reference_image: image, style_id: "modern", room: "客廳" }, member, { authenticated: true });
  await assert.rejects(adapterIndet.authorizeAndRun(c2.render_id, member, { authenticated: true }), { code: "VIDEOMCP_TIMEOUT" });
  assert.equal(indetCalls.some((e) => e.acct === "braworm"), false, "indeterminate must NEVER failover to braworm");
  assert.equal(adapterIndet.quota.inspect().used, 1, "daily quota held on unknown");
  assert.equal(adapterIndet.trialBudget.inspect().reserved_units, 5, "budget reservation held on unknown");
  const row2 = db2.prepare("SELECT status FROM stylematch_video_render_jobs WHERE render_id=?").get(c2.render_id);
  assert.equal(row2.status, "unknown");
});

test("low-change guard: sdxl_img2img uses 0.02 threshold (0.1168 passes, 0.01 fails) while interior-restyle keeps 0.12", async () => {
  assert.equal(SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD, 0.02);
  const runCase = async ({ mode, reportedRmse }) => {
    const db = await openDb();
    const dir = mkdtempSync(join(scratchRoot, "sdxl-thresh-"));
    const dataDir = join(dir, "data");
    const exportDir = join(dir, "export");
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(exportDir, { recursive: true });
    const compareCmd = join(dir, "mock-compare.sh");
    writeFileSync(compareCmd, `#!/bin/sh\necho "12345 (${reportedRmse})" >&2\nexit 1\n`, "utf8");
    chmodSync(compareCmd, 0o755);

    const outBytes = spawnSync("convert", ["-size", "1280x768", "xc:teal", "PNG:-"]).stdout;
    const outPath = join(exportDir, "job-sdxl_clip_1.png");
    writeFileSync(outPath, outBytes);
    const outSha = createHash("sha256").update(outBytes).digest("hex");

    const callTool = async (name) => {
      if (name === "video_job_create") return { status: "ok", data: { job_id: "job-sdxl" } };
      if (name === "video_consent_request") return { status: "ok", data: { request_id: "req-sdxl", disclosure: { account_id: "acct-a" } } };
      if (name === "video_consent_grant") return { status: "ok", data: { token: "t-sdxl" } };
      if (name === "video_job_run") return { status: "ok", data: { final: false } };
      if (name === "video_job_status") {
        return {
          status: "ok",
          data: {
            final: true,
            result: {
              status: "ok",
              code: "VMCP_OK",
              data: {
                clips: [{ index: 1, status: "ok", path: outPath, sha256: outSha }],
                spend: { status: "ok", data: { spent_units: 0.5 } },
              },
            },
          },
        };
      }
      throw new Error(`Unexpected tool: ${name}`);
    };

    const adapter = createVideoMcpAdapter(db, {
      dataDir,
      exportDir,
      runEnabled: true,
      davSocketPath: null,
      compareCommand: compareCmd,
      callTool,
      quota: {},
    });
    const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1280x768", "gradient:gray-white", "PNG:-"]).stdout.toString("base64")}`;
    const render = await adapter.create({ reference_image: image, style_id: "modern", room: "客廳", mode }, member, { authenticated: true });
    await adapter.authorizeAndRun(render.render_id, member, { authenticated: true });
    const status = await adapter.status(render.render_id, member, { authenticated: true });
    const settled = JSON.parse(db.prepare("SELECT detail FROM stylematch_video_audit_log WHERE action='video.job.settled'").get().detail);
    rmSync(dir, { recursive: true, force: true });
    return { status, settled };
  };

  const img2imgPass = await runCase({ mode: "sdxl_img2img", reportedRmse: 0.1168 });
  assert.equal(img2imgPass.status.status, "completed");
  assert.equal(img2imgPass.settled.change.low_change, false);
  assert.equal(img2imgPass.settled.change.threshold, 0.02);

  const img2imgLow = await runCase({ mode: "sdxl_img2img", reportedRmse: 0.01 });
  assert.equal(img2imgLow.status.status, "low_change");
  assert.equal(img2imgLow.status.receipt_code, "STYLEMATCH_LOW_CHANGE");
  assert.equal(img2imgLow.settled.change.low_change, true);
  assert.equal(img2imgLow.settled.change.threshold, 0.02);

  const restyleLow = await runCase({ mode: "restyle", reportedRmse: 0.1168 });
  assert.equal(restyleLow.status.status, "low_change");
  assert.equal(restyleLow.status.receipt_code, "STYLEMATCH_LOW_CHANGE");
  assert.equal(restyleLow.settled.change.low_change, true);
  assert.equal(restyleLow.settled.change.threshold, 0.12);
});

test("interpretVideoJobStatus & classifyStatus terminate immediately on phase=settled / outcome=indeterminate / terminal outcomes", () => {
  const settledIndet = {
    status: "ok",
    code: "VMCP_OK",
    data: { phase: "settled", final: true, outcome: "indeterminate", code: "VMCP_REMOTE_UNDECIDED", message: "remote dropped" },
  };
  const infoIndet = interpretVideoJobStatus(settledIndet);
  assert.equal(infoIndet.terminal, true);
  assert.equal(infoIndet.ok, false);
  assert.equal(infoIndet.indeterminate, true);
  assert.equal(infoIndet.outcome, "indeterminate");
  assert.equal(infoIndet.phase, "settled");
  assert.equal(infoIndet.code, "VMCP_REMOTE_UNDECIDED");
  assert.deepEqual(classifyStatus(settledIndet), { final: false, status: "unknown" });

  const settledFailedNoReceipt = {
    status: "ok",
    code: "VMCP_OK",
    data: { phase: "settled", outcome: "cancelled", code: "VMCP_CANCELLED", message: "cancelled" },
  };
  const infoCancelled = interpretVideoJobStatus(settledFailedNoReceipt);
  assert.equal(infoCancelled.terminal, true);
  assert.equal(infoCancelled.ok, false);
  assert.equal(infoCancelled.indeterminate, false);
  assert.equal(infoCancelled.outcome, "cancelled");
  assert.equal(infoCancelled.code, "VMCP_CANCELLED");
  assert.deepEqual(classifyStatus(settledFailedNoReceipt), { final: true, status: "failed" });

  const running = { status: "ok", code: "VMCP_OK", data: { phase: "running", final: false } };
  assert.equal(interpretVideoJobStatus(running).terminal, false);
  assert.deepEqual(classifyStatus(running), { final: false, status: "running" });
});

test("WebDAV 507 VMCP_WORKSPACE_FULL triggers workspace close+rotate+retry, persistent 507 is not-run, and DELETE cleans up inputs+outputs", async () => {
  const dir = mkdtempSync(join(scratchRoot, "webdav-507-"));
  const socketPath = join(dir, "dav.sock");
  const vfs = new Map();
  const requests = [];
  let wsFullMode = "rotate_on_ws1"; // "rotate_on_ws1" | "always_full"
  let deleteStatusMode = 200; // 200 | 404 | 405

  const outBytes = spawnSync("convert", ["-size", "1216x832", "xc:olive", "PNG:-"]).stdout;
  const outSha = createHash("sha256").update(outBytes).digest("hex");

  const davServer = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      requests.push({ method: req.method, url: req.url });
      if (req.method === "PUT") {
        if (wsFullMode === "always_full" || (wsFullMode === "rotate_on_ws1" && req.url.startsWith("/dav/ws1/"))) {
          res.writeHead(507, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code: "VMCP_WORKSPACE_FULL", message: "a workspace is limited to 256 entries" }));
          return;
        }
        vfs.set(req.url, body);
        res.writeHead(201);
        res.end();
        return;
      }
      if (req.method === "GET") {
        const data = vfs.get(req.url);
        if (!data) {
          res.writeHead(404);
          res.end("not found");
          return;
        }
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(data);
        return;
      }
      if (req.method === "DELETE") {
        if (/^\/dav\/[^/]+\/?$/.test(req.url)) {
          res.writeHead(403);
          res.end("root delete forbidden");
          return;
        }
        if (deleteStatusMode === 404 || deleteStatusMode === 405) {
          res.writeHead(deleteStatusMode);
          res.end();
          return;
        }
        const prefix = req.url.endsWith("/") ? req.url : `${req.url}/`;
        for (const key of [...vfs.keys()]) {
          if (key === req.url || key.startsWith(prefix)) vfs.delete(key);
        }
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(405);
      res.end();
    });
  });
  await new Promise((resolve) => davServer.listen(socketPath, resolve));

  try {
    const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout.toString("base64")}`;
    const db = await openDb();
    const mcpCalls = [];
    let provisionSeq = 1;
    let activeWs = `ws${provisionSeq}`;

    const adapter = createVideoMcpAdapter(db, {
      dataDir: join(dir, "data"),
      runEnabled: true,
      davSocketPath: socketPath,
      accountPriority: ["kinmencabin"],
      maxAccountsPerJob: 1,
      callTool: async (name, args) => {
        mcpCalls.push({ name, args });
        if (name === "vgpumcp_cache_provision") {
          if (args?.subject_id) {
            provisionSeq += 1;
            activeWs = `ws${provisionSeq}`;
          }
          return { status: "ok", data: { token: activeWs, dav_path: `/dav/${activeWs}/` } };
        }
        if (name === "vgpumcp_cache_close") {
          return { status: "ok", data: { closed: true } };
        }
        if (name === "video_job_create") {
          return { status: "ok", data: { job_id: "job_dav_rot_1" } };
        }
        if (name === "video_consent_request") {
          return { status: "ok", data: { request_id: "req_dav_1", disclosure: { account_id: "acct_1" } } };
        }
        if (name === "video_consent_grant") {
          return { status: "ok", data: { token: "tok_dav_1" } };
        }
        if (name === "video_job_run") {
          return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
        }
        if (name === "video_job_status") {
          vfs.set(`/dav/${activeWs}/outputs/job_dav_rot_1/clip_1.png`, outBytes);
          vfs.set(`/dav/${activeWs}/outputs/job_dav_rot_1/result.json`, Buffer.from("{}"));
          return {
            status: "ok",
            code: "VMCP_OK",
            data: {
              final: true,
              result: {
                status: "ok",
                code: "VMCP_OK",
                data: {
                  account_id: "acct_1",
                  clips: [{ index: 1, status: "ok", path: "outputs/job_dav_rot_1/clip_1.png", sha256: outSha }],
                  spend: { status: "ok", data: { spent_units: 1.0 } },
                },
              },
            },
          };
        }
        throw new Error(`Unexpected tool ${name}`);
      },
    });

    // 1. PUT hits 507 on ws1 (in-flight=0) -> closes ws1 via { token }, re-provisions ws2 with { subject_id }, retries PUT -> succeeds!
    const created = await adapter.create({ reference_image: image, prompt: "modern room" }, member, { authenticated: true });
    assert.equal(created.videomcp_job_id, "job_dav_rot_1");
    assert.equal(mcpCalls.some((c) => c.name === "vgpumcp_cache_close" && c.args.token === "ws1"), true, "must close full ws1 with { token }");
    const provisions = mcpCalls.filter((c) => c.name === "vgpumcp_cache_provision");
    assert.equal(provisions.length, 2, "must re-provision after 507");
    assert.ok(provisions[1].args.subject_id, "re-provision must pass fresh subject_id");
    const puts = requests.filter((r) => r.method === "PUT");
    assert.equal(puts[0].url, `/dav/ws1/inputs/${created.render_id}.png`);
    assert.equal(puts[1].url, `/dav/ws2/inputs/${created.render_id}.png`);

    // 2. While a job is in-flight on ws2, a 507 on ws2 MUST NOT call vgpumcp_cache_close({ token: "ws2" })
    await adapter.authorizeAndRun(created.render_id, member, { authenticated: true });
    wsFullMode = "always_full";
    const closeCountBeforeInFlight507 = mcpCalls.filter((c) => c.name === "vgpumcp_cache_close").length;
    await assert.rejects(
      () => adapter.create({ reference_image: image, prompt: "concurrent job" }, member, { authenticated: true }),
      (err) => err.code === "WEBDAV_REQUEST_FAILED" && err.details?.outcome_class === "not-run" && err.details?.vgpumcp_code === "VMCP_WORKSPACE_FULL",
    );
    assert.equal(
      mcpCalls.filter((c) => c.name === "vgpumcp_cache_close").length,
      closeCountBeforeInFlight507,
      "must NEVER close workspace while in-flight job is active",
    );
    wsFullMode = "rotate_on_ws1";

    // 3. Settle in-flight job -> DELETE cleans up inputs/* and recursive outputs/<job_id> (result.json + clip_1.png), never root
    const settled = await adapter.status(created.render_id, member, { authenticated: true });
    assert.equal(settled.status, "completed");
    const deletes = requests.filter((r) => r.method === "DELETE").map((r) => r.url);
    assert.equal(deletes.includes(`/dav/ws2/inputs/${created.render_id}.png`), true, "input deleted in finally");
    assert.equal(deletes.includes("/dav/ws2/outputs/job_dav_rot_1"), true, "recursive output dir deleted in finally");
    assert.equal(deletes.some((u) => /^\/dav\/[^/]+\/?$/.test(u)), false, "must never DELETE workspace root");
    assert.equal(vfs.size, 0, "all ws2 job entries (inputs, clip_1.png, result.json) removed");

    // 4. DELETE returning 404/405 or root guard does not break deletePath or job completion
    const davClient = createWebDavSocketClient({ davSocketPath: socketPath });
    assert.equal(await davClient.deletePath("/dav/ws2/"), false, "root delete skipped client-side");
    deleteStatusMode = 404;
    assert.equal(await davClient.deletePath("/dav/ws2/inputs/missing.png"), false);
    deleteStatusMode = 405;
    assert.equal(await davClient.deletePath("/dav/ws2/inputs/unsupported.png"), false);

    // 5. Persistent 507 when in-flight=0 fails with WEBDAV_REQUEST_FAILED + outcome_class: "not-run" (never "indeterminate")
    wsFullMode = "always_full";
    let caughtErr = null;
    try {
      await adapter.create({ reference_image: image, prompt: "loft" }, member, { authenticated: true });
    } catch (err) {
      caughtErr = err;
    }
    assert.ok(caughtErr, "persistent 507 must throw");
    assert.equal(caughtErr.code, "WEBDAV_REQUEST_FAILED");
    assert.equal(caughtErr.details?.outcome_class, "not-run", "pre-execution WebDAV error must be not-run, never indeterminate");
    assert.equal(caughtErr.details?.vgpumcp_code, "VMCP_WORKSPACE_FULL");
    assert.doesNotMatch(formatUserErrorMessage(caughtErr), /indeterminate|狀態未明/);
  } finally {
    davServer.close();
    try { unlinkSync(socketPath); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});

test("videomcp-adapter: warmRenew, warmStop, and warm receipt propagation in status() + LOCK", async () => {
  const dir = mkdtempSync(join(scratchRoot, "warm-adapter-"));
  const db = await openDb();
  let mode = "ok";
  try {
    const outPng = spawnSync("convert", ["-size", "1216x832", "xc:blue", "PNG:-"]).stdout;
    const outPath = join(dir, "out.png");
    writeFileSync(outPath, outPng);
    const outSha = createHash("sha256").update(outPng).digest("hex");
    const inPng = spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout;
    const inPath = join(dir, "in.png");
    writeFileSync(inPath, inPng);

    const adapter = createVideoMcpAdapter(db, {
      dataDir: dir,
      exportDir: dir,
      davSocketPath: null,
      runEnabled: true,
      callTool: async (name, body) => {
        if (name === "video_warm_renew") {
          if (mode === "unsupported") throw Object.assign(new Error("Unknown tool video_warm_renew"), { code: "-32601" });
          if (mode === "empty") return { status: "empty", code: "VMCP_WARM_EMPTY", renewed: [] };
          return {
            status: "ok",
            code: "VMCP_OK",
            renewed: [{ lease_id: "lease_adp_1", account_id: "acct-a", warm_family: "sdxl-l4", runtime_id: "rt_adp_1", state: "warm", idle_remaining_seconds: 14000 }],
          };
        }
        if (name === "video_warm_stop") {
          return {
            status: "ok",
            code: "VMCP_OK",
            stopped: [{ lease_id: body.lease_id || "lease_adp_1", account_id: "acct-a", warm_family: "sdxl-l4", runtime_id: "rt_adp_1", teardown_status: body.stop_after_current ? "stop_after_current_scheduled" : "ok" }],
          };
        }
        if (name === "video_job_create") return { status: "ok", data: { job_id: "job_warm_adp_1" } };
        if (name === "video_consent_request") return { status: "ok", data: { request_id: "req_warm_1", disclosure: { account_id: "acct-a" } } };
        if (name === "video_consent_grant") return { status: "ok", data: { token: "tok_warm_1" } };
        if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
        if (name === "video_job_status") {
          return {
            status: "ok",
            data: {
              final: true,
              phase: "settled",
              outcome: "ok",
              result: {
                status: "ok",
                code: "VMCP_OK",
                data: {
                  account_id: "acct-a",
                  clips: [{ index: 1, status: "ok", path: outPath, sha256: outSha }],
                  spend: { status: "ok", data: { spent_units: 1.2 } },
                  warm_reused: true,
                  warm_retained: true,
                  warm_lease_id: "lease_adp_1",
                  warm_family: "sdxl-l4",
                  runtime_id: "rt_adp_1",
                  prep_skipped: true,
                  prep_seconds: 0.25,
                  warm_queue_wait_ms: 8,
                  warm_idle_deadline: "2026-11-26T04:00:00Z",
                  warm_effective_stop_at: "2026-11-26T03:55:00Z",
                  teardown_deferred: true,
                },
              },
            },
          };
        }
        throw new Error(`Unexpected tool ${name}`);
      },
    });

    const rOk = await adapter.warmRenew();
    assert.equal(rOk.status, "ok");
    assert.equal(rOk.renewed[0].lease_id, "lease_adp_1");
    const sOk = await adapter.warmStop({ leaseId: "lease_adp_1", stopAfterCurrent: false });
    assert.equal(sOk.status, "ok");
    assert.equal(sOk.stopped[0].teardown_status, "ok");
    mode = "empty";
    assert.equal((await adapter.warmRenew()).status, "empty");
    mode = "unsupported";
    assert.equal((await adapter.warmRenew()).status, "unsupported");

    const created = await adapter.create({ reference_image: `data:image/png;base64,${inPng.toString("base64")}`, prompt: "warm nordic room" }, member, { authenticated: true });
    await adapter.authorizeAndRun(created.render_id, member, { authenticated: true }, { bypassDailyQuota: true, bypassTrialBudget: true });
    const stat = await adapter.status(created.render_id, member, { authenticated: true });
    assert.equal(stat.status, "completed");
    assert.equal(stat.warm_reused, true);
    assert.equal(stat.warm_retained, true);
    assert.equal(stat.warm_lease_id, "lease_adp_1");
    assert.equal(stat.warm_family, "sdxl-l4");
    assert.equal(stat.runtime_id, "rt_adp_1");
    assert.equal(stat.prep_skipped, true);
    assert.equal(stat.prep_seconds, 0.25);
    assert.equal(stat.warm_queue_wait_ms, 8);
    assert.equal(stat.warm_idle_deadline, "2026-11-26T04:00:00Z");
    assert.equal(stat.warm_effective_stop_at, "2026-11-26T03:55:00Z");
    assert.equal(stat.teardown_deferred, true);

    const lockRes = await adapter.runFloorplanComfyLockJob({
      taskId: "lock_warm_1",
      workDir: join(dir, "lock"),
      pollIntervalMs: 5,
      jobSpec: {
        backend_id: "interior-restyle-colab",
        reference_images: [inPath],
        vgpumcp_clip: { prompt: "lock", denoise: 0.7 },
        vgpumcp_render: { steps: 20, cfg: 6 },
      },
    });
    assert.equal(lockRes.warm_reused, true);
    assert.equal(lockRes.warm_lease_id, "lease_adp_1");
    assert.equal(lockRes.runtime_id, "rt_adp_1");
    assert.equal(lockRes.prep_skipped, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
