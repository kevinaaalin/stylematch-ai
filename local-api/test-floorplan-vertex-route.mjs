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
const scratchRoot = join(cacheHome, "scratch", `stylematch-floorplan-vertex-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

const PNG_SRC = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f1b6c10000000049454e44ae426082", "hex");
const PNG_OUT = Buffer.concat([PNG_SRC, Buffer.from("vertex-output")]);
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

async function startFakeVertex() {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    requests.push({ url: req.url, auth: req.headers.authorization, body });
    const prompt = body.contents?.[0]?.parts?.[0]?.text || "";
    res.setHeader("Content-Type", "application/json");
    if (prompt.includes("FAILME")) { res.statusCode = 500; return res.end(JSON.stringify({ error: { message: "fake vertex outage" } })); }
    res.end(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "image/png", data: PNG_OUT.toString("base64") } }] } }], usageMetadata: { promptTokenCount: 111, candidatesTokenCount: 222, totalTokenCount: 333 } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, requests, origin: `http://127.0.0.1:${server.address().port}` };
}

function startApi(name, extraEnv) {
  const port = 15000 + Math.floor(Math.random() * 3000);
  const dataDir = join(scratchRoot, name);
  mkdirSync(dataDir, { recursive: true });
  const adminEmail = `fp_admin_${name}@example.com`;
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      VERTEX_PROJECT_ID: "", VERTEX_PROJECT: "", VERTEX_ACCESS_TOKEN: "", VERTEX_SA_JSON: "", GOOGLE_APPLICATION_CREDENTIALS: "", VERTEX_USE_ADC: "", VERTEX_API_BASE_URL: "",
      FLOORPLAN_IMAGE_PROVIDER: "", FLOORPLAN_GEMINI_API_KEY: "", FLOORPLAN_GEMINI_MODEL: "", GEMINI_IMAGE_MODEL: "", GEMINI_API_BASE_URL: "",
      AI_IMAGE_PROVIDER: "vgpumcp", COMFYUI_URL: "http://127.0.0.1:9", GOOGLE_GENAI_API_KEY: "", GEMINI_API_KEY: "",
      VGPU_CLIENT_SERVER: "", VGPU_TXT2IMG_CREDENTIALS_JSON: "", STYLEMATCH_VIDEOMCP_RUN_ENABLED: "false",
      ISAFE_API_PORT: String(port), ISAFE_DB_PATH: join(dataDir, "api.db"), ISAFE_DATA_DIR: dataDir, ISAFE_LOCAL_TOKEN: `fp-${name}-token`,
      AUTH_SECRET: `fp-${name}-secret`, STYLEMATCH_ALLOW_TEST_GOOGLE: "true", STYLEMATCH_ADMIN_EMAILS: adminEmail, STYLEMATCH_POINTS_ENFORCED: "true",
      STYLEMATCH_SIGNUP_BONUS_POINTS: "50", STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0", SMTP_HOST: "", STRIPE_SECRET_KEY: "",
      ...extraEnv,
    },
    stdio: "ignore",
  });
  const origin = `http://127.0.0.1:${port}`;
  const call = async (path, { token, method = "GET", body, idem } = {}) => {
    const res = await fetch(`${origin}${path}`, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(idem ? { "Idempotency-Key": idem } : {}) }, body: body ? JSON.stringify(body) : undefined });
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

test("floorplan Vertex route: unconfigured fails closed 503 (no vgpumcp fallback)", async () => {
  const api = startApi("unconfigured", { FLOORPLAN_IMAGE_PROVIDER: "vertex" });
  try {
    await api.ready();
    const m = await api.register("fp_unconf@example.com");
    const res = await api.call("/api/v1/ai/image-tasks", { method: "POST", token: m.token, idem: "fp-unconf-1", body: { prompt: "北歐風", output_type: "floorplan_birdseye", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`] } });
    assert.equal(res.status, 503, JSON.stringify(res.data));
    assert.equal(res.data.code, "VERTEX_IMAGE_NOT_CONFIGURED");
    assert.equal(await balance(api.call, m.token), 50, "no points charged when fail-closed");
  } finally { api.child.kill(); }
});

test("floorplan Vertex route: image + PDF succeed, failure refunds, perspective_draft stays on vgpumcp, admin before/after", async () => {
  const fake = await startFakeVertex();
  const api = startApi("configured", { VERTEX_PROJECT_ID: "sobraw-test", VERTEX_ACCESS_TOKEN: "fake-vertex-token", VERTEX_API_BASE_URL: fake.origin });
  try {
    await api.ready();
    const admin = await api.register(api.adminEmail);
    const m = await api.register("fp_member@example.com");
    assert.equal(await balance(api.call, m.token), 50);

    // 1. PNG floor plan -> Vertex topdown 1:1 (and birdseye backwards compatibility), 10 pts ai_img2img
    const topdownCreated = await api.call("/api/v1/ai/image-tasks", { method: "POST", token: m.token, idem: "fp-topdown-1", body: { prompt: "現代簡約 全屋正俯視", output_type: "floorplan_topdown", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`], operation: { style: "現代簡約", area: "32" } } });
    assert.equal(topdownCreated.status, 202, JSON.stringify(topdownCreated.data));
    const topdownTask = await waitTask(api.call, m.token, topdownCreated.data.task.ai_task_id);
    assert.equal(topdownTask.status, "completed", JSON.stringify(topdownTask));
    assert.equal(topdownTask.workflow_version, "vertex-gemini-floorplan-topdown-v1");
    assert.match(fake.requests[0].body.contents[0].parts[0].text, /90-degree vertical top-down orthographic/);
    assert.match(fake.requests[0].body.contents[0].parts[0].text, /strict 1:1 geometric alignment/);

    const created = await api.call("/api/v1/ai/image-tasks", { method: "POST", token: m.token, idem: "fp-ok-1", body: { prompt: "北歐風 全屋", output_type: "floorplan_birdseye", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`], operation: { style: "北歐", area: "30" } } });
    assert.equal(created.status, 202, JSON.stringify(created.data));
    assert.equal(created.data.feature_key, "ai_img2img");
    assert.equal(created.data.points_charged, 10);
    const task = await waitTask(api.call, m.token, created.data.task.ai_task_id);
    assert.equal(task.status, "completed", JSON.stringify(task));
    assert.equal(task.provider_id, "google_gemini");
    assert.equal(task.provider_metadata.backend, "vertex");
    assert.equal(task.provider_metadata.input_tokens, 111);
    assert.equal(fake.requests.length, 2);
    const vreq = fake.requests[1];
    assert.equal(vreq.url, "/v1/projects/sobraw-test/locations/global/publishers/google/models/gemini-2.5-flash-image:generateContent");
    assert.equal(vreq.auth, "Bearer fake-vertex-token");
    assert.deepEqual(vreq.body.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
    assert.match(vreq.body.contents[0].parts[0].text, /3D top-down cutaway/);
    assert.equal(vreq.body.contents[0].parts[1].inlineData.data, PNG_SRC.toString("base64"));
    assert.equal(await balance(api.call, m.token), 30);

    // 2. Failure -> refunded
    const bad = await api.call("/api/v1/ai/image-tasks", { method: "POST", token: m.token, idem: "fp-fail-1", body: { prompt: "FAILME", output_type: "floorplan_room_view", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`], operation: { camera_point: { x: 40, y: 50 }, direction: 90, fov: 60 } } });
    assert.equal(bad.status, 202, JSON.stringify(bad.data));
    const badTask = await waitTask(api.call, m.token, bad.data.task.ai_task_id);
    assert.equal(badTask.status, "failed");
    assert.equal(badTask.provider_metadata.error_code, "VERTEX_IMAGE_REQUEST_FAILED");
    assert.equal(await balance(api.call, m.token), 30, "10 pts auto-refunded on Vertex failure");

    // 3. perspective_draft with a source keeps the vgpumcp route (unconfigured here -> VGPUMCP_NOT_CONFIGURED, never Vertex)
    const before = fake.requests.length;
    const persp = await api.call("/api/v1/ai/image-tasks", { method: "POST", token: m.token, idem: "fp-persp-1", body: { prompt: "restyle", output_type: "perspective_draft", source_media_urls: [`data:image/png;base64,${PNG_SRC.toString("base64")}`] } });
    assert.equal(persp.status, 503, JSON.stringify(persp.data));
    assert.equal(persp.data.code, "VGPUMCP_NOT_CONFIGURED");
    assert.equal(fake.requests.length, before);

    // 4. Admin outputs: before + image with sha check; primitive-only provider metadata, no paths
    const list = await api.call("/api/v1/admin/outputs?kind=image_task", { token: admin.token });
    assert.equal(list.status, 200, JSON.stringify(list.data));
    const item = list.data.items.find((i) => i.id === task.ai_task_id);
    assert.ok(item);
    assert.equal(item.before_image_url, `/api/v1/admin/outputs/image_task/${task.ai_task_id}/before`);
    for (const [k, v] of Object.entries(item.provider)) assert.ok(v === null || ["string", "number", "boolean"].includes(typeof v) || (Array.isArray(v) && v.every((x) => typeof x === "string")), `provider.${k}`);
    assert.doesNotMatch(JSON.stringify(list.data), /cloud-image-tasks|source_filename|fake-vertex-token/);
    const beforeImg = await api.call(item.before_image_url, { token: admin.token });
    assert.equal(beforeImg.status, 200);
    assert.ok(beforeImg.data.equals(PNG_SRC));
    const afterImg = await api.call(item.image_url, { token: admin.token });
    assert.equal(afterImg.status, 200);
    assert.ok(afterImg.data.equals(PNG_OUT));
    assert.equal((await api.call(item.before_image_url, { token: m.token })).status, 403);

    // 5. PDF floor plan -> pdftoppm page 1 PNG -> Vertex inlineData
    if (!PDFTOPPM_AVAILABLE) {
      console.log("# SKIP PDF conversion: pdftoppm not available on this host");
    } else {
      const pdfRes = await api.call("/api/v1/ai/image-tasks", { method: "POST", token: m.token, idem: "fp-pdf-1", body: { prompt: "日式", output_type: "floorplan_birdseye", source_media_urls: [`data:application/pdf;base64,${minimalPdf().toString("base64")}`] } });
      assert.equal(pdfRes.status, 202, JSON.stringify(pdfRes.data));
      const pdfTask = await waitTask(api.call, m.token, pdfRes.data.task.ai_task_id);
      assert.equal(pdfTask.status, "completed", JSON.stringify(pdfTask));
      assert.equal(pdfTask.provider_metadata.source_kind, "pdf");
      const sent = fake.requests.at(-1).body.contents[0].parts[1].inlineData;
      assert.equal(sent.mimeType, "image/png");
      assert.equal(Buffer.from(sent.data, "base64").subarray(1, 4).toString(), "PNG");
      const pdfBefore = await api.call(`/api/v1/admin/outputs/image_task/${pdfTask.ai_task_id}/before`, { token: admin.token });
      assert.equal(pdfBefore.status, 200);
      assert.equal(pdfBefore.data.subarray(1, 4).toString(), "PNG");
      assert.equal(await balance(api.call, m.token), 20);
    }

    // 6. A PDF on a non-floor-plan route is still not converted (guard stays opt-in).
    const pdfOther = await api.call("/api/v1/ai/image-tasks", { method: "POST", token: m.token, idem: "fp-pdf-other", body: { prompt: "x", output_type: "perspective_draft", source_media_urls: [`data:application/pdf;base64,${minimalPdf().toString("base64")}`] } });
    assert.notEqual(pdfOther.status, 202);
  } finally {
    api.child.kill();
    fake.server.close();
  }
});
