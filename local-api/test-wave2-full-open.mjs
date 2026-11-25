import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  DAILY_RENDER_LIMIT,
  TRIAL_BUDGET_TOTAL_CAP,
  createDailyQuotaStore,
  createRestyleRenderService as createVideoMcpAdapter,
  createTrialBudgetStore,
  resolveDailyRenderLimit,
  resolveTrialBudgetCap,
} from "./modules/pipelines/restyle-render-service.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-wave2-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

function pngBuffer(size = "1024x1024", fill = "tan") {
  const res = spawnSync("convert", ["-size", size, `xc:${fill}`, "PNG:-"]);
  assert.equal(res.status, 0, `ImageMagick convert failed: ${res.stderr}`);
  return res.stdout;
}

function pngDataUrl(size = "1216x832", fill = "gradient:gray-white") {
  const res = spawnSync("convert", ["-size", size, fill, "PNG:-"]);
  assert.equal(res.status, 0, `ImageMagick convert failed: ${res.stderr}`);
  return `data:image/png;base64,${res.stdout.toString("base64")}`;
}

async function waitForServer(origin) {
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await fetch(`${origin}/api/v1/health`)).ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Test API did not start on ${origin}`);
}

async function killChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      resolve();
    }, 3000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test("videomcp daily limit and trial budget cap keep defaults when unset and honor env overrides", () => {
  assert.equal(resolveDailyRenderLimit({}), DAILY_RENDER_LIMIT);
  assert.equal(resolveDailyRenderLimit({ STYLEMATCH_VIDEOMCP_DAILY_LIMIT: "" }), DAILY_RENDER_LIMIT);
  assert.equal(resolveDailyRenderLimit({ STYLEMATCH_VIDEOMCP_DAILY_LIMIT: "0" }), DAILY_RENDER_LIMIT);
  assert.equal(resolveDailyRenderLimit({ STYLEMATCH_VIDEOMCP_DAILY_LIMIT: "-5" }), DAILY_RENDER_LIMIT);
  assert.equal(resolveDailyRenderLimit({ STYLEMATCH_VIDEOMCP_DAILY_LIMIT: "200" }), 200);

  assert.equal(resolveTrialBudgetCap({}), TRIAL_BUDGET_TOTAL_CAP);
  assert.equal(resolveTrialBudgetCap({ STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP: "" }), TRIAL_BUDGET_TOTAL_CAP);
  assert.equal(resolveTrialBudgetCap({ STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP: "-10" }), TRIAL_BUDGET_TOTAL_CAP);
  assert.equal(resolveTrialBudgetCap({ STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP: "1400" }), 1400);

  const prevDaily = process.env.STYLEMATCH_VIDEOMCP_DAILY_LIMIT;
  const prevCap = process.env.STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP;
  const db = new DatabaseSync(":memory:");
  try {
    // Seed existing DB row at default 200 cap with prior spend, then raise via env override
    delete process.env.STYLEMATCH_VIDEOMCP_DAILY_LIMIT;
    delete process.env.STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP;
    const initialBudget = createTrialBudgetStore(db);
    assert.equal(initialBudget.inspect().total_cap, 200);
    const res = initialBudget.reserve(5);
    initialBudget.settle(res.reserved_amount, 2.5);

    process.env.STYLEMATCH_VIDEOMCP_DAILY_LIMIT = "200";
    process.env.STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP = "1400";
    const adapter = createVideoMcpAdapter(db, {
      dataDir: join(scratchRoot, "caps"),
      runEnabled: false,
      callTool: async () => ({ status: "ok", data: {} }),
    });
    const caps = adapter.capabilities();
    assert.equal(caps.daily_limit, 200);
    assert.equal(caps.quota.limit, 200);
    assert.equal(caps.quota.remaining, 200);
    assert.equal(caps.trial_budget.total_cap, 1400);
    assert.equal(caps.trial_budget.spent_units, 2.5);
    assert.equal(caps.trial_budget.remaining_units, 1397.5);
  } finally {
    db.close();
    if (prevDaily === undefined) delete process.env.STYLEMATCH_VIDEOMCP_DAILY_LIMIT;
    else process.env.STYLEMATCH_VIDEOMCP_DAILY_LIMIT = prevDaily;
    if (prevCap === undefined) delete process.env.STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP;
    else process.env.STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP = prevCap;
  }
});

test("HTTP server flags: STYLEMATCH_ALLOW_ANON_STYLETEST_AI default false vs true + dev caps + staging enabled", async (t) => {
  const samplePng = pngBuffer("1024x1024", "tan");
  const mockComfy = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/prompt") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ prompt_id: "mock-prompt-1" }));
    }
    if (req.method === "GET" && req.url === "/history/mock-prompt-1") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({
        "mock-prompt-1": {
          status: { status_str: "success" },
          outputs: { "9": { images: [{ filename: "mock.png", subfolder: "", type: "output" }] } },
        },
      }));
    }
    if (req.method === "GET" && req.url?.startsWith("/view?")) {
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(samplePng);
    }
    res.writeHead(404);
    return res.end();
  });
  await new Promise((resolve) => mockComfy.listen(0, "127.0.0.1", resolve));
  const comfyPort = mockComfy.address().port;

  const defaultPort = Number(process.env.WAVE2_TEST_PORT_DEFAULT || 10003);
  const openPort = Number(process.env.WAVE2_TEST_PORT_OPEN || 10004);
  const defaultOrigin = `http://127.0.0.1:${defaultPort}`;
  const openOrigin = `http://127.0.0.1:${openPort}`;

  const defaultDir = join(scratchRoot, "srv-default");
  const openDir = join(scratchRoot, "srv-open");
  mkdirSync(defaultDir, { recursive: true });
  mkdirSync(openDir, { recursive: true });

  const commonEnv = {
    ...process.env,
    COMFYUI_URL: `http://127.0.0.1:${comfyPort}`,
    AI_IMAGE_PROVIDER: "comfyui",
    GOOGLE_GENAI_API_KEY: "",
    GEMINI_API_KEY: "",
    ISAFE_LOCAL_TOKEN: "wave2-local-token",
    AUTH_SECRET: "wave2-auth-secret",
    STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
    SMTP_HOST: "",
    STRIPE_SECRET_KEY: "",
    STRIPE_PANORAMA_PRICE_ID: "",
  };

  const defaultChild = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...commonEnv,
      ISAFE_API_PORT: String(defaultPort),
      ISAFE_DB_PATH: join(defaultDir, "default.db"),
      ISAFE_DATA_DIR: defaultDir,
      STYLEMATCH_ALLOW_ANON_STYLETEST_AI: "",
      STYLEMATCH_STAGING_ENABLED: "",
      STYLEMATCH_VIDEOMCP_DAILY_LIMIT: "",
      STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP: "",
    },
    stdio: "ignore",
  });

  const openChild = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...commonEnv,
      ISAFE_API_PORT: String(openPort),
      ISAFE_DB_PATH: join(openDir, "open.db"),
      ISAFE_DATA_DIR: openDir,
      STYLEMATCH_ALLOW_ANON_STYLETEST_AI: "true",
      STYLEMATCH_STAGING_ENABLED: "true",
      STYLEMATCH_VIDEOMCP_DAILY_LIMIT: "200",
      STYLEMATCH_VIDEOMCP_TRIAL_BUDGET_CAP: "1400",
    },
    stdio: "ignore",
  });

  try {
    await Promise.all([waitForServer(defaultOrigin), waitForServer(openOrigin)]);

    await t.test("default mode rejects anonymous style_test AI creation with 401", async () => {
      const res = await fetch(`${defaultOrigin}/api/v1/ai/image-tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Nordic living room",
          output_type: "style_test_reference",
          source_page: "style_test",
          task_scope: "style_test",
        }),
      });
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.code, "UNAUTHORIZED");
    });

    await t.test("open mode exposes staging_enabled=true, daily_limit=200, trial_budget=1400, and mask-suggestions", async () => {
      const capsRes = await fetch(`${openOrigin}/api/v1/stylematch/videomcp/capabilities`);
      assert.equal(capsRes.status, 200);
      const caps = await capsRes.json();
      assert.equal(caps.staging_enabled, true);
      assert.equal(caps.daily_limit, 200);
      assert.equal(caps.quota.limit, 200);
      assert.equal(caps.trial_budget.total_cap, 1400);

      const suggestRes = await fetch(`${openOrigin}/api/v1/stylematch/videomcp/mask-suggestions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference_image: pngDataUrl() }),
      });
      assert.equal(suggestRes.status, 200);
      const suggest = await suggestRes.json();
      assert.ok(suggest.normalized_image.startsWith("data:image/png;base64,"));
      assert.ok(suggest.mask_image.startsWith("data:image/png;base64,"));
    });

    await t.test("open mode rejects anonymous non-style_test, panorama, source_media, and project-bound tasks with 401", async () => {
      const cases = [
        { prompt: "Normal user txt2img without style_test tag" },
        { prompt: "Panorama", source_page: "style_test", output_type: "equirectangular_2_1" },
        { prompt: "Img2img", source_page: "style_test", source_media_urls: ["https://example.com/a.png"] },
        { prompt: "Project", source_page: "style_test", stylematch_project_id: "proj_1" },
        { prompt: "Case", task_scope: "style_test", case_code: "SM-1" },
        { prompt: "Mismatched", source_page: "ai_generate", task_scope: "style_test" },
      ];
      for (const payload of cases) {
        const res = await fetch(`${openOrigin}/api/v1/ai/image-tasks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 401, `Expected 401 for payload ${JSON.stringify(payload)}`);
      }
    });

    await t.test("open mode allows anonymous style_test POST, poll GET, and /image read, while rejecting invalid capability token and protecting member tasks", async () => {
      // Seed a member-owned non-style_test task directly to verify isolation
      const db = new DatabaseSync(join(openDir, "open.db"));
      const at = new Date().toISOString();
      db.prepare("INSERT INTO ai_image_tasks (ai_task_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,user_id) VALUES (?,'t','o','p','c','tr',?,'p','','w','c',1,512,512,'completed',?,?,?)")
        .run("member-private-task", "idem-private", at, at, "usr_private_1");
      db.close();

      // Anonymous poll of private member task without case headers must still be rejected (403 CASE_AUTHORIZATION_REQUIRED or 400 REQUEST_CONTEXT_REQUIRED)
      const privateRes = await fetch(`${openOrigin}/api/v1/ai/image-tasks/member-private-task`);
      assert.ok([400, 401, 403].includes(privateRes.status), `Expected rejection on member task, got ${privateRes.status}`);

      // Create anonymous StyleTest task
      const createRes = await fetch(`${openOrigin}/api/v1/ai/image-tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Japanese Japandi living room interior design",
          output_type: "style_test_reference",
          purpose: "stylematch_style_test_reference",
          source_page: "style_test",
          task_scope: "style_test",
          width: 1024,
          height: 1024,
        }),
      });
      assert.equal(createRes.status, 202);
      const created = await createRes.json();
      assert.ok(created.capability_token?.startsWith("aitok_"));
      const taskId = created.task.ai_task_id;
      assert.equal(created.task.capability_token, undefined, "capability_token must not be exposed inside serialized task");

      // Wrong token must be rejected
      const badTokRes = await fetch(`${openOrigin}/api/v1/ai/image-tasks/${taskId}`, {
        headers: { "X-Ai-Task-Token": "wrong-token" },
      });
      assert.equal(badTokRes.status, 403);

      // Valid poll completes and returns task
      const pollRes = await fetch(`${openOrigin}/api/v1/ai/image-tasks/${taskId}`, {
        headers: { "X-Ai-Task-Token": created.capability_token },
      });
      assert.equal(pollRes.status, 200);
      const polled = await pollRes.json();
      assert.equal(polled.task.status, "completed");

      // Image bytes readable with capability token
      const imgRes = await fetch(`${openOrigin}/api/v1/ai/image-tasks/${taskId}/image`, {
        headers: { "X-Ai-Task-Token": created.capability_token },
      });
      assert.equal(imgRes.status, 200);
      assert.equal(imgRes.headers.get("content-type"), "image/png");
      const bytes = Buffer.from(await imgRes.arrayBuffer());
      assert.deepEqual(bytes, samplePng);
    });
  } finally {
    await Promise.all([killChild(defaultChild), killChild(openChild)]);
    await new Promise((resolve) => mockComfy.close(resolve));
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});
