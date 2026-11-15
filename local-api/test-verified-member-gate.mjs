import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const port = 14233;
const origin = `http://127.0.0.1:${port}`;
const dataDir = join(__dirname, "data", `test_member_gate_${Date.now()}`);
mkdirSync(dataDir, { recursive: true });
const dbPath = join(dataDir, "test.db");
const SHARED = "shared-test-token-not-a-member-token";

const child = spawn(process.execPath, ["server.mjs"], {
  cwd: __dirname,
  env: { ...process.env, COMFYUI_URL: "http://127.0.0.1:9", AI_IMAGE_PROVIDER: "comfyui", GOOGLE_GENAI_API_KEY: "", GEMINI_API_KEY: "", ISAFE_API_PORT: String(port), ISAFE_DB_PATH: dbPath, ISAFE_DATA_DIR: dataDir, ISAFE_LOCAL_TOKEN: SHARED, AUTH_SECRET: "member-gate-test-secret", STYLEMATCH_ALLOW_TEST_GOOGLE: "true", SMTP_HOST: "", STRIPE_SECRET_KEY: "", STRIPE_PANORAMA_PRICE_ID: "" },
  stdio: "ignore",
});

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try { if ((await fetch(`${origin}/api/v1/health`)).ok) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Test API did not start.");
}

async function call(path, { token, headers = {}, body = {} } = {}) {
  const response = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => ({})) };
}

async function register(email, verify) {
  const reg = await call("/api/v1/auth/register", { body: { email, password: "MemberGate123!", name: "gate" } });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  if (verify) {
    const ok = await call("/api/v1/auth/verify-email", { token: reg.data.token, body: { code: reg.data.dev_code, email } });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
  }
  return { token: reg.data.token, userId: reg.data.user.user_id, email };
}

test("verified-member gate on paid and formal-project routes", async (t) => {
  try {
    await waitForServer();
    const stamp = Date.now();
    const unverified = await register(`gate_a_${stamp}@example.com`, false);
    const owner = await register(`gate_b_${stamp}@example.com`, true);
    const other = await register(`gate_c_${stamp}@example.com`, true);

    const db = new DatabaseSync(dbPath);
    const at = new Date().toISOString();
    const insertProject = db.prepare("INSERT INTO stylematch_projects (stylematch_project_id,case_code,user_id,source_payload,synced_at,created_at,updated_at) VALUES (?,?,?,'{}',?,?,?)");
    insertProject.run("P-OWNER", "SM-OWNER", owner.userId, at, at, at);
    insertProject.run("P-OTHER", "SM-OTHER", other.userId, at, at, at);
    const insertTask = db.prepare("INSERT INTO ai_image_tasks (ai_task_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,user_id) VALUES (?,'t','o','p','c','tr',?,'p','','w','c',1,512,512,'completed',?,?,?)");
    insertTask.run("task-owner", "idem-owner", at, at, owner.userId);
    insertTask.run("task-other", "idem-other", at, at, other.userId);
    db.close();

    const pay = (project) => `/api/v1/stylematch/projects/${project}/payment-orders`;

    await t.test("no member token -> 401", async () => {
      const r = await call(pay("P-OWNER"));
      assert.equal(r.status, 401);
      assert.equal(r.data.code, "UNAUTHORIZED");
    });

    await t.test("shared write token is not a member token -> 401", async () => {
      const r = await call(pay("P-OWNER"), { token: SHARED, headers: { "X-Member-Tier": "headquarter", "X-User-Id": owner.userId } });
      assert.equal(r.status, 401);
    });

    await t.test("unverified email -> 403 EMAIL_NOT_VERIFIED", async () => {
      const r = await call(pay("P-OWNER"), { token: unverified.token });
      assert.equal(r.status, 403);
      assert.equal(r.data.code, "EMAIL_NOT_VERIFIED");
    });

    await t.test("verified non-owner -> 403 PROJECT_NOT_OWNED", async () => {
      const r = await call(pay("P-OTHER"), { token: owner.token });
      assert.equal(r.status, 403);
      assert.equal(r.data.code, "PROJECT_NOT_OWNED");
    });

    await t.test("spoofed x-user-id / x-case-authorization is ignored", async () => {
      const r = await call(pay("P-OTHER"), { token: owner.token, headers: { "X-User-Id": other.userId, "X-Case-Authorization": "*", "X-Server-Role": "headquarter" } });
      assert.equal(r.status, 403);
      assert.equal(r.data.code, "PROJECT_NOT_OWNED");
    });

    await t.test("verified owner passes the gate (payment order, no provider configured)", async () => {
      const r = await call(pay("P-OWNER"), { token: owner.token, headers: { "X-User-Id": other.userId }, body: { amount: 299900, currency: "twd", customer_email: "spoof@example.com" } });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      assert.equal(r.data.stylematch_project_id, "P-OWNER");
      assert.equal(r.data.configuration_required, true);
      const check = new DatabaseSync(dbPath);
      const row = check.prepare("SELECT customer_email FROM project_payment_orders WHERE order_id=?").get(r.data.order_id);
      check.close();
      assert.equal(row.customer_email, owner.email);
    });

    await t.test("verified free-tier owner passes image-task and TWCID gates; handoff v2 still needs headquarter/dealer", async () => {
      // No image provider is reachable in the test server, so the call stops at the provider (no GPU, no charge).
      const r = await call("/api/v1/ai/image-tasks", { token: owner.token, body: { prompt: "x", stylematch_project_id: "P-OWNER" } });
      assert.notEqual(r.status, 401, JSON.stringify(r.data));
      assert.ok(!["MEMBERSHIP_ACTION_FORBIDDEN", "EMAIL_NOT_VERIFIED", "PROJECT_NOT_OWNED"].includes(r.data.code), JSON.stringify(r.data));
      assert.equal(r.status, 503, JSON.stringify(r.data));
      assert.equal(r.data.code, "COMFYUI_OFFLINE");
      const twcid = await call("/api/v1/stylematch/projects/P-OWNER/twcid/matches", { token: owner.token });
      assert.notEqual(twcid.data.code, "MEMBERSHIP_ACTION_FORBIDDEN", JSON.stringify(twcid.data));
      // Seeded TWCID members exist, so the owner gets an unconfirmed candidate list (no charge; human confirmation still required).
      assert.equal(twcid.status, 201, JSON.stringify(twcid.data));
      assert.equal(twcid.data.status, "candidate_ready");
      assert.equal(twcid.data.requires_human_confirmation, true);
      const handoff = await call("/api/v1/stylematch/projects/P-OWNER/governance-handoffs/v2", { token: owner.token, headers: { "X-Member-Tier": "headquarter" } });
      assert.equal(handoff.status, 403);
      assert.equal(handoff.data.code, "MEMBERSHIP_ACTION_FORBIDDEN");
    });

    await t.test("unverified / non-owner on image-task and TWCID", async () => {
      const u1 = await call("/api/v1/ai/image-tasks", { token: unverified.token, body: { prompt: "x", stylematch_project_id: "P-OWNER" } });
      assert.equal(u1.status, 403); assert.equal(u1.data.code, "EMAIL_NOT_VERIFIED");
      const u2 = await call("/api/v1/stylematch/projects/P-OWNER/twcid/matches", { token: unverified.token });
      assert.equal(u2.status, 403); assert.equal(u2.data.code, "EMAIL_NOT_VERIFIED");
      const n2 = await call("/api/v1/stylematch/projects/P-OTHER/twcid/matches", { token: owner.token });
      assert.equal(n2.status, 403); assert.equal(n2.data.code, "PROJECT_NOT_OWNED");
    });

    await t.test("image task on another member's project -> 403", async () => {
      const r = await call("/api/v1/ai/image-tasks", { token: owner.token, body: { prompt: "x", stylematch_project_id: "P-OTHER" } });
      assert.equal(r.status, 403);
      assert.equal(r.data.code, "PROJECT_NOT_OWNED");
    });

    await t.test("checkout-session ownership", async () => {
      const foreign = await call("/api/v1/ai/image-tasks/task-other/checkout-session", { token: owner.token });
      assert.equal(foreign.status, 403);
      assert.equal(foreign.data.code, "AI_TASK_NOT_OWNED");
      const own = await call("/api/v1/ai/image-tasks/task-owner/checkout-session", { token: owner.token });
      assert.equal(own.status, 503);
      assert.equal(own.data.code, "PAYMENT_PROVIDER_NOT_CONFIGURED");
      const unv = await call("/api/v1/ai/image-tasks/task-owner/checkout-session", { token: unverified.token });
      assert.equal(unv.status, 403);
      assert.equal(unv.data.code, "EMAIL_NOT_VERIFIED");
    });

    await t.test("project sync cannot take over another member's project", async () => {
      const r = await fetch(`${origin}/api/v1/user/projects/sync`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` }, body: JSON.stringify({ projects: [{ stylematch_project_id: "P-OTHER", case_code: "SM-OTHER" }], styleTests: [] }) });
      assert.equal(r.status, 200);
      const check = new DatabaseSync(dbPath);
      const row = check.prepare("SELECT user_id FROM stylematch_projects WHERE stylematch_project_id='P-OTHER'").get();
      check.close();
      assert.equal(row.user_id, other.userId);
    });
  } finally {
    const exited = once(child, "exit");
    child.kill();
    await exited;
    rmSync(dataDir, { recursive: true, force: true });
  }
});
