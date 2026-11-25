import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-floorplan-gemini-api-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

const PNG_SRC = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f1b6c10000000049454e44ae426082", "hex");
const PNG_OUT_GEMINI = Buffer.concat([PNG_SRC, Buffer.from("gemini-api-output")]);
const PNG_OUT_VERTEX = Buffer.concat([PNG_SRC, Buffer.from("vertex-output")]);
const PDFTOPPM_AVAILABLE = spawnSync("pdftoppm", ["-v"], { encoding: "utf8" }).status === 0;

function minimalPdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 150] /Contents 4 0 R >>",
  ];
  const stream = "0 0 0 RG 4 w 20 20 160 110 re S 100 20 m 100 130 l S";
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  let body = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((obj, i) => { offsets.push(body.length); body += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

async function startFakeGeminiApi() {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    requests.push({ url: req.url, apiKeyHeader: req.headers["x-goog-api-key"], body });
    const prompt = body.contents?.[0]?.parts?.[0]?.text || "";
    res.setHeader("Content-Type", "application/json");
    if (prompt.includes("FAILME")) {
      res.statusCode = 500;
      return res.end(JSON.stringify({ error: { message: `fake gemini upstream failure with ${req.headers["x-goog-api-key"] || ""}` } }));
    }
    if (prompt.includes("NOIMAGE")) {
      return res.end(JSON.stringify({ candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [{ text: "blocked" }] } }] }));
    }
    res.end(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "3D cutaway ready" }, { inlineData: { mimeType: "image/png", data: PNG_OUT_GEMINI.toString("base64") } }] } }],
      usageMetadata: { promptTokenCount: 410, candidatesTokenCount: 520, totalTokenCount: 930 },
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, requests, origin: `http://127.0.0.1:${server.address().port}` };
}

async function startFakeVertex() {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    requests.push({ url: req.url, auth: req.headers.authorization, body });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "image/png", data: PNG_OUT_VERTEX.toString("base64") } }] } }],
      usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 300, totalTokenCount: 500 },
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, requests, origin: `http://127.0.0.1:${server.address().port}` };
}

function startApi(name, extraEnv) {
  const port = 15000 + Math.floor(Math.random() * 3000);
  const dataDir = join(scratchRoot, name);
  mkdirSync(dataDir, { recursive: true });
  const adminEmail = `fp_gemini_admin_${name}@example.com`;
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      VERTEX_PROJECT_ID: "", VERTEX_PROJECT: "", VERTEX_ACCESS_TOKEN: "", VERTEX_SA_JSON: "", GOOGLE_APPLICATION_CREDENTIALS: "", VERTEX_USE_ADC: "", VERTEX_API_BASE_URL: "",
      FLOORPLAN_IMAGE_PROVIDER: "", FLOORPLAN_GEMINI_API_KEY: "", FLOORPLAN_GEMINI_MODEL: "", GEMINI_IMAGE_MODEL: "", GEMINI_API_BASE_URL: "",
      AI_IMAGE_PROVIDER: "vgpumcp", COMFYUI_URL: "http://127.0.0.1:9", GOOGLE_GENAI_API_KEY: "", GEMINI_API_KEY: "",
      VGPU_CLIENT_SERVER: "", VGPU_TXT2IMG_CREDENTIALS_JSON: "", STYLEMATCH_VIDEOMCP_RUN_ENABLED: "false",
      ISAFE_API_PORT: String(port), ISAFE_DB_PATH: join(dataDir, "api.db"), ISAFE_DATA_DIR: dataDir, ISAFE_LOCAL_TOKEN: `fp-gem-${name}-token`,
      AUTH_SECRET: `fp-gem-${name}-secret`, STYLEMATCH_ALLOW_TEST_GOOGLE: "true", STYLEMATCH_ADMIN_EMAILS: adminEmail, STYLEMATCH_POINTS_ENFORCED: "true",
      STYLEMATCH_SIGNUP_BONUS_POINTS: "50", STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0", SMTP_HOST: "", STRIPE_SECRET_KEY: "",
      ...extraEnv,
    },
    stdio: "ignore",
  });
  const origin = `http://127.0.0.1:${port}`;
  const call = async (path, { token, method = "GET", body, idem } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idem ? { "Idempotency-Key": idem } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get("content-type") || "";
    return { status: res.status, data: type.startsWith("application/json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  const ready = async () => {
    for (let i = 0; i < 100; i += 1) {
      try { if ((await fetch(`${origin}/api/v1/health`)).ok) return; } catch { /* boot */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("server did not start");
  };
  const register = async (email) => {
    const reg = await call("/api/v1/auth/register", { method: "POST", body: { email, password: "FloorPlan123!", name: email.split("@")[0] } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const ok = await call("/api/v1/auth/verify-email", { method: "POST", token: reg.data.token, body: { code: reg.data.dev_code, email } });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    return { token: ok.data.token || reg.data.token, userId: reg.data.user.user_id };
  };
  return { child, call, ready, register, adminEmail };
}

async function waitTask(call, token, taskId) {
  let task;
  for (let i = 0; i < 100; i += 1) {
    task = (await call(`/api/v1/ai/image-tasks/${taskId}`, { token })).data.task;
    if (!["queued", "running"].includes(task.status)) return task;
    await new Promise((r) => setTimeout(r, 100));
  }
  return task;
}

const balance = async (call, token) => (await call("/api/v1/auth/me", { token })).data?.user?.points_balance;

test("floorplan Gemini API route: missing key fails closed 503 under gemini_api and auto (even when Vertex is configured for gemini_api)", async () => {
  const api = startApi("unconfigured-gemini", {
    FLOORPLAN_IMAGE_PROVIDER: "gemini_api",
    VERTEX_PROJECT_ID: "sobraw-test",
    VERTEX_ACCESS_TOKEN: "fake-vertex-token",
  });
  try {
    await api.ready();
    const m = await api.register("fp_gem_unconf@example.com");
    const res = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: m.token,
      idem: "fp-gem-unconf-1",
      body: { prompt: "北歐風", output_type: "floorplan_birdseye", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`] },
    });
    assert.equal(res.status, 503, JSON.stringify(res.data));
    assert.equal(res.data.code, "FLOORPLAN_IMAGE_NOT_CONFIGURED");
    assert.equal(await balance(api.call, m.token), 50, "no points deducted when fail-closed");

    const health = await api.call("/api/v1/ai/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.floorplan_image.configured, false);
    assert.equal(health.data.floorplan_image.mode, "gemini_api");
    assert.equal(health.data.floorplan_image.active_provider, null);
    assert.equal(health.data.floorplan_image.gemini_api.configured, false);
    assert.equal(health.data.floorplan_image.vertex.configured, true);
  } finally {
    api.child.kill();
  }
});

test("floorplan Gemini API route: PDF + PNG succeed, x-goog-api-key header, before/after, usage_cost_records, failure refund + key redaction", async () => {
  const fakeGemini = await startFakeGeminiApi();
  const fakeVertex = await startFakeVertex();
  const secretKey = "sobraw-AIzaFakeGeminiSecretKey123";
  const api = startApi("gemini-ok", {
    FLOORPLAN_IMAGE_PROVIDER: "auto",
    FLOORPLAN_GEMINI_API_KEY: secretKey,
    FLOORPLAN_GEMINI_MODEL: "gemini-2.5-flash-image",
    GEMINI_API_BASE_URL: fakeGemini.origin,
    VERTEX_PROJECT_ID: "sobraw-test",
    VERTEX_ACCESS_TOKEN: "fake-vertex-token",
    VERTEX_API_BASE_URL: fakeVertex.origin,
  });
  try {
    await api.ready();
    const admin = await api.register(api.adminEmail);
    const m = await api.register("fp_gem_member@example.com");
    assert.equal(await balance(api.call, m.token), 50);

    // Health check reports gemini_api active without leaking key
    const health = await api.call("/api/v1/ai/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.floorplan_image.configured, true);
    assert.equal(health.data.floorplan_image.active_provider, "gemini_api");
    assert.equal(health.data.floorplan_image.gemini_api.configured, true);
    assert.equal(health.data.floorplan_image.gemini_api.model, "gemini-2.5-flash-image");
    assert.doesNotMatch(JSON.stringify(health.data), new RegExp(secretKey));

    // 1. Real PDF -> pdftoppm PNG -> generativelanguage.googleapis.com/v1beta/models/...:generateContent
    if (!PDFTOPPM_AVAILABLE) {
      console.log("# SKIP PDF conversion: pdftoppm not available on this host");
    } else {
      const pdfRes = await api.call("/api/v1/ai/image-tasks", {
        method: "POST",
        token: m.token,
        idem: "fp-gem-pdf-1",
        body: {
          prompt: "日式侘寂風 全屋剖面",
          output_type: "floorplan_birdseye",
          width: 1024,
          height: 768,
          source_media_urls: [`data:application/pdf;base64,${minimalPdf().toString("base64")}`],
          operation: { style: "日式侘寂", area: "28", height: "280" },
        },
      });
      assert.equal(pdfRes.status, 202, JSON.stringify(pdfRes.data));
      assert.equal(pdfRes.data.feature_key, "ai_img2img");
      assert.equal(pdfRes.data.points_charged, 10);

      const pdfTask = await waitTask(api.call, m.token, pdfRes.data.task.ai_task_id);
      assert.equal(pdfTask.status, "completed", JSON.stringify(pdfTask));
      assert.equal(pdfTask.provider_id, "google_gemini");
      assert.equal(pdfTask.model_id, "gemini-2.5-flash-image");
      assert.equal(pdfTask.provider_metadata.backend, "gemini_api");
      assert.equal(pdfTask.provider_metadata.source_kind, "pdf");
      assert.equal(pdfTask.provider_metadata.input_tokens, 410);
      assert.equal(pdfTask.provider_metadata.output_tokens, 520);
      assert.equal(pdfTask.provider_metadata.total_tokens, 930);

      assert.equal(fakeVertex.requests.length, 0, "auto prefers gemini_api over vertex when configured");
      assert.equal(fakeGemini.requests.length, 1);
      const greq = fakeGemini.requests[0];
      assert.equal(greq.url, "/v1beta/models/gemini-2.5-flash-image:generateContent");
      assert.equal(greq.apiKeyHeader, secretKey);
      assert.doesNotMatch(greq.url, new RegExp(secretKey));
      assert.deepEqual(greq.body.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
      assert.equal(greq.body.generationConfig.imageConfig.aspectRatio, "4:3");
      assert.match(greq.body.contents[0].parts[0].text, /3D top-down cutaway/);
      assert.match(greq.body.contents[0].parts[0].text, /remove ALL Chinese and English text labels/);
      const sentInline = greq.body.contents[0].parts[1].inlineData;
      assert.equal(sentInline.mimeType, "image/png");
      assert.equal(Buffer.from(sentInline.data, "base64").subarray(1, 4).toString(), "PNG");
      assert.equal(await balance(api.call, m.token), 40);

      // Admin outputs & Before/After preview
      const list = await api.call("/api/v1/admin/outputs?kind=image_task", { token: admin.token });
      assert.equal(list.status, 200);
      const item = list.data.items.find((i) => i.id === pdfTask.ai_task_id);
      assert.ok(item);
      assert.equal(item.provider.backend, "gemini_api");
      assert.equal(item.before_image_url, `/api/v1/admin/outputs/image_task/${pdfTask.ai_task_id}/before`);
      assert.doesNotMatch(JSON.stringify(list.data), new RegExp(secretKey));

      const beforeImg = await api.call(item.before_image_url, { token: admin.token });
      assert.equal(beforeImg.status, 200);
      assert.equal(beforeImg.data.subarray(1, 4).toString(), "PNG");

      const afterImg = await api.call(item.image_url, { token: admin.token });
      assert.equal(afterImg.status, 200);
      assert.ok(afterImg.data.equals(PNG_OUT_GEMINI));

      // usage_cost_records checks
      const costs = await api.call("/api/v1/admin/usage-costs?limit=20", { token: admin.token });
      assert.equal(costs.status, 200);
      const costRow = costs.data.records.find((r) => r.reference_id === pdfTask.ai_task_id);
      assert.ok(costRow, "usage_cost_records row exists");
      assert.equal(costRow.provider, "gemini-api");
      assert.equal(costRow.model_name, "gemini-2.5-flash-image");
      assert.equal(costRow.input_tokens, 410);
      assert.equal(costRow.output_tokens, 520);
      assert.equal(costRow.total_tokens, 930);
      assert.equal(costRow.status, "completed");
    }

    // 2. Upstream error -> auto-refunded + API key redacted
    const balBeforeFail = await balance(api.call, m.token);
    const failRes = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: m.token,
      idem: "fp-gem-fail-1",
      body: {
        prompt: "FAILME",
        output_type: "floorplan_room_view",
        source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`],
        operation: { camera_point: { x: 40, y: 50 }, direction: 90, fov: 60 },
      },
    });
    assert.equal(failRes.status, 202, JSON.stringify(failRes.data));
    const failTask = await waitTask(api.call, m.token, failRes.data.task.ai_task_id);
    assert.equal(failTask.status, "failed");
    assert.equal(failTask.provider_metadata.error_code, "GEMINI_IMAGE_UPSTREAM_ERROR");
    assert.doesNotMatch(failTask.error || "", new RegExp(secretKey));
    assert.equal(await balance(api.call, m.token), balBeforeFail, "10 pts auto-refunded on Gemini failure");

    // 3. No image returned -> GEMINI_IMAGE_NO_IMAGE + auto-refunded
    const noImgRes = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: m.token,
      idem: "fp-gem-noimg-1",
      body: {
        prompt: "NOIMAGE",
        output_type: "floorplan_birdseye",
        source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`],
      },
    });
    assert.equal(noImgRes.status, 202, JSON.stringify(noImgRes.data));
    const noImgTask = await waitTask(api.call, m.token, noImgRes.data.task.ai_task_id);
    assert.equal(noImgTask.status, "failed");
    assert.equal(noImgTask.provider_metadata.error_code, "GEMINI_IMAGE_NO_IMAGE");
    assert.equal(await balance(api.call, m.token), balBeforeFail, "10 pts auto-refunded on NO_IMAGE");

    // 4. Non-floorplan tasks stay on vgpumcp
    const persp = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: m.token,
      idem: "fp-gem-persp-1",
      body: { prompt: "restyle", output_type: "perspective_draft", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`] },
    });
    assert.equal(persp.status, 503);
    assert.equal(persp.data.code, "VGPUMCP_NOT_CONFIGURED");
  } finally {
    api.child.kill();
    fakeGemini.server.close();
    fakeVertex.server.close();
  }
});

test("floorplan routing: FLOORPLAN_IMAGE_PROVIDER=vertex still works even when GEMINI_API_KEY is set", async () => {
  const fakeGemini = await startFakeGeminiApi();
  const fakeVertex = await startFakeVertex();
  const api = startApi("force-vertex", {
    FLOORPLAN_IMAGE_PROVIDER: "vertex",
    GEMINI_API_KEY: "unused-gemini-key",
    GEMINI_API_BASE_URL: fakeGemini.origin,
    VERTEX_PROJECT_ID: "sobraw-test",
    VERTEX_ACCESS_TOKEN: "fake-vertex-token",
    VERTEX_API_BASE_URL: fakeVertex.origin,
  });
  try {
    await api.ready();
    const admin = await api.register(api.adminEmail);
    const m = await api.register("fp_force_vtx@example.com");
    const created = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: m.token,
      idem: "fp-vtx-force-1",
      body: { prompt: "現代風", output_type: "floorplan_birdseye", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`] },
    });
    assert.equal(created.status, 202, JSON.stringify(created.data));
    const task = await waitTask(api.call, m.token, created.data.task.ai_task_id);
    assert.equal(task.status, "completed");
    assert.equal(task.provider_metadata.backend, "vertex");
    assert.equal(fakeVertex.requests.length, 1);
    assert.equal(fakeGemini.requests.length, 0);

    const costs = await api.call("/api/v1/admin/usage-costs?limit=10", { token: admin.token });
    const costRow = costs.data.records.find((r) => r.reference_id === task.ai_task_id);
    assert.equal(costRow.provider, "vertex-gemini");
    assert.equal(costRow.input_tokens, 200);
    assert.equal(costRow.output_tokens, 300);
    assert.equal(costRow.total_tokens, 500);
  } finally {
    api.child.kill();
    fakeGemini.server.close();
    fakeVertex.server.close();
  }
});
