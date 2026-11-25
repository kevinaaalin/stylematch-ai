import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAdminOutputs, decodeCursor, encodeCursor, statusGroup, warmAdminOutputThumbs } from "./admin-outputs.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-admin-outputs-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

const PNG_A = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f1b6c10000000049454e44ae426082", "hex");
const PNG_B = spawnSync("convert", ["-size", "480x360", "xc:teal", "PNG:-"]).stdout;
const sha = (b) => createHash("sha256").update(b).digest("hex");

test("admin-outputs helpers: cursor round-trip and status groups", () => {
  const c = encodeCursor({ created_at: "2026-11-24T00:00:00.000Z", kind: "render", id: "r1" });
  assert.deepEqual(decodeCursor(c), { createdAt: "2026-11-24T00:00:00.000Z", kind: "render", id: "r1" });
  assert.equal(decodeCursor("garbage"), null);
  assert.equal(statusGroup("completed"), "completed");
  assert.equal(statusGroup("failed_verification"), "failed");
  assert.equal(statusGroup("unknown"), "indeterminate");
  assert.equal(statusGroup("running"), "running");
});

test("admin outputs API: admin 200 both kinds, non-admin 403 list+image, pagination, no paths/tokens", async () => {
  const port = 14000 + Math.floor(Math.random() * 900);
  const origin = `http://127.0.0.1:${port}`;
  const dataDir = join(scratchRoot, "api");
  mkdirSync(dataDir, { recursive: true });
  const dbPath = join(dataDir, "api.db");
  const stamp = Date.now();
  const adminEmail = `outputs_admin_${stamp}@example.com`;
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: __dirname,
    env: { ...process.env, AI_IMAGE_PROVIDER: "comfyui", COMFYUI_URL: "http://127.0.0.1:9", GOOGLE_GENAI_API_KEY: "", GEMINI_API_KEY: "", ISAFE_API_PORT: String(port), ISAFE_DB_PATH: dbPath, ISAFE_DATA_DIR: dataDir, ISAFE_LOCAL_TOKEN: "admin-outputs-local-token", AUTH_SECRET: "admin-outputs-secret", STYLEMATCH_ALLOW_TEST_GOOGLE: "true", STYLEMATCH_ADMIN_EMAILS: adminEmail, STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0", SMTP_HOST: "", STRIPE_SECRET_KEY: "" },
    stdio: "ignore",
  });
  const call = async (path, { token, method = "GET", body, headers = {} } = {}) => {
    const res = await fetch(`${origin}${path}`, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const type = res.headers.get("content-type") || "";
    return { status: res.status, type, headers: res.headers, data: type.startsWith("application/json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  const register = async (email, name) => {
    const reg = await call("/api/v1/auth/register", { method: "POST", body: { email, password: "AdminOutputs123!", name } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const ok = await call("/api/v1/auth/verify-email", { method: "POST", token: reg.data.token, body: { code: reg.data.dev_code, email } });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    return { token: ok.data.token || reg.data.token, userId: reg.data.user.user_id };
  };
  try {
    for (let i = 0; i < 80; i += 1) {
      try { if ((await fetch(`${origin}/api/v1/health`)).ok) break; } catch { /* boot */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    const admin = await register(adminEmail, "Output Admin");
    const member = await register(`outputs_member_${stamp}@example.com`, "王小明");

    // Seed persisted outputs directly (no GPU): 3 image tasks + 2 renders, distinct timestamps.
    const outDir = join(dataDir, "seed-outputs");
    mkdirSync(outDir, { recursive: true });
    // Create a large noisy gradient 1536x768 PNG so WebP/JPEG thumbnail compression is dramatically smaller.
    const largePngRes = spawnSync("convert", ["-size", "1536x768", "plasma:fractal", "PNG:-"], { maxBuffer: 32 * 1024 * 1024 });
    assert.equal(largePngRes.status, 0, String(largePngRes.stderr || ""));
    const LARGE_PNG = largePngRes.stdout;
    const taskPng = join(outDir, "task.png"); writeFileSync(taskPng, LARGE_PNG);
    const beforePng = join(outDir, "before.png"); writeFileSync(beforePng, PNG_A);
    const afterPng = join(outDir, "after.png"); writeFileSync(afterPng, PNG_B);
    const db = new DatabaseSync(dbPath);
    const t = (n) => `2026-11-24T0${n}:00:00.000Z`;
    const insTask = db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,error,created_at,updated_at,provider_id,model_id,output_path,output_mime_type,output_sha256,provider_metadata,requested_output_type,source_media_count,operation_metadata,user_id,capability_token)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    insTask.run("aitask_ok", "tenant_local_tigi", "org_local_headquarter", "stylematch_design_recommendation_draft", "c", "tr", "idem_ok", "SM-2026-0001", "Warm japandi living room", "", "v1", "ck", 1, 1024, 1024, "completed", null, t(1), t(2), "vgpumcp", "txt2img-sdxl-colab", taskPng, "image/png", sha(LARGE_PNG),
      JSON.stringify({ backend: "vgpumcp-txt2img", job_id: "job_1", account: "kinmencabin", supplied_accounts: ["kinmencabin", "braworm"], rotation: { actual_shape: "L4", gpu_hardware: { devices: [{ name: "NVIDIA L4", vram_total_mib: 23034, driver_version: "550.54.15" }] } }, access_token: "SECRET_TOKEN_SHOULD_NOT_LEAK" }),
      "perspective_draft", 0, "{}", member.userId, "cap_secret_should_not_leak");
    insTask.run("aitask_fail", "tenant_local_tigi", "org_local_headquarter", "p", "c", "tr", "idem_fail", null, "Panorama living", "", "v1", "ck", 1, 2048, 1024, "failed", "GPU run failed", t(3), t(3), "vgpumcp", "pano", null, null, null,
      JSON.stringify({ backend: "vgpumcp-panorama", error_code: "VGPUMCP_PANORAMA_FAILED", job_id: "job_2" }), "equirectangular_2_1", 0, "{}", member.userId, null);
    insTask.run("aitask_style", "tenant_local_tigi", "org_local_headquarter", "p", "c", "tr", "idem_style", null, "Style test ref", "", "v1", "ck", 1, 1024, 1024, "running", null, t(5), t(5), "vgpumcp", "m", null, null, null, null, "reference", 0, JSON.stringify({ task_scope: "style_test" }), member.userId, null);
    const insRender = db.prepare(`INSERT INTO stylematch_video_render_jobs (render_id,videomcp_job_id,user_id,tenant_id,project_id,status,normalized_image_path,prompt,negative_prompt,trace_id,created_at,updated_at,settled_at,output_path,output_sha256,render_mode,client_account,receipt_code,capability_token)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    insRender.run("render_ok", "vjob_1", member.userId, "tenant_local_tigi", "proj_1", "completed", beforePng, "Restyle to modern", "", "tr", t(4), t(4), "2026-11-24T04:01:30.000Z", afterPng, sha(PNG_B), "restyle", "kinmencabin,braworm", "OK", "cap_render_secret");
    insRender.run("render_unknown", "vjob_2", member.userId, "tenant_local_tigi", null, "unknown", beforePng, "Staging bedroom", "", "tr", t(6), t(6), null, null, null, "staging", "kinmencabin", "UNDECIDED", null);
    db.prepare(`INSERT INTO usage_cost_records (user_id,email,feature_key,reference_id,points_charged,points_refunded,net_points,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(member.userId, "m", "ai_restyle", "render_ok", 10, 0, 10, "completed", t(4), t(4));
    db.close();

    // Access control: no session 401, member 403 on list and image/before/thumb routes.
    assert.equal((await call("/api/v1/admin/outputs")).status, 401);
    assert.equal((await call("/api/v1/admin/outputs", { token: member.token })).status, 403);
    assert.equal((await call("/api/v1/admin/outputs/image_task/aitask_ok/image", { token: member.token })).status, 403);
    assert.equal((await call("/api/v1/admin/outputs/image_task/aitask_ok/thumb", { token: member.token })).status, 403);
    assert.equal((await call("/api/v1/admin/outputs/render/render_ok/before", { token: member.token })).status, 403);

    // Admin list: both kinds, newest first, failures included, nothing secret.
    const all = await call("/api/v1/admin/outputs", { token: admin.token });
    assert.equal(all.status, 200, JSON.stringify(all.data));
    assert.deepEqual(all.data.items.map((i) => i.id), ["render_unknown", "aitask_style", "render_ok", "aitask_fail", "aitask_ok"]);
    assert.equal(all.data.limit, 50);
    assert.equal(all.data.next_cursor, null);
    const byId = Object.fromEntries(all.data.items.map((i) => [i.id, i]));
    assert.equal(byId.render_ok.kind, "render");
    assert.equal(byId.render_ok.feature_key, "ai_restyle");
    assert.equal(byId.render_ok.points_charged, 10);
    assert.equal(byId.render_ok.image_url, "/api/v1/admin/outputs/render/render_ok/image");
    assert.equal(byId.render_ok.thumb_url, "/api/v1/admin/outputs/render/render_ok/thumb");
    assert.equal(byId.render_ok.before_image_url, "/api/v1/admin/outputs/render/render_ok/before");
    assert.equal(byId.aitask_ok.thumb_url, "/api/v1/admin/outputs/image_task/aitask_ok/thumb");
    assert.equal(byId.aitask_fail.thumb_url, null);
    assert.deepEqual(byId.render_ok.provider.supplied_accounts, ["kinmencabin", "braworm"]);
    assert.equal(byId.render_ok.duration_seconds, 90);
    assert.equal(byId.render_unknown.status_group, "indeterminate");
    assert.equal(byId.render_unknown.feature_key, "ai_staging");
    assert.equal(byId.aitask_ok.member.email, `outputs_member_${stamp}@example.com`);
    assert.equal(byId.aitask_ok.member.name, "王小明");
    assert.equal(byId.aitask_ok.case_code, "SM-2026-0001");
    assert.equal(byId.aitask_ok.provider.actual_shape, "L4");
    // Regression (blank screen on row click): vgpumcp gpu_hardware is an object; the API must hand out a string.
    assert.equal(byId.aitask_ok.provider.gpu_hardware, "NVIDIA L4 · 23034 MiB · driver 550.54.15");
    for (const it of all.data.items) for (const [k, v] of Object.entries(it.provider)) {
      assert.ok(v === null || typeof v !== "object" || (Array.isArray(v) && v.every((x) => typeof x === "string")), `provider.${k} must be primitive or string[]`);
    }
    assert.equal(byId.aitask_ok.provider.account_label, "kinmencabin");
    assert.equal(byId.aitask_ok.output_sha256, sha(LARGE_PNG));
    assert.equal(byId.aitask_fail.feature_key, "ai_panorama_360");
    assert.equal(byId.aitask_fail.status_group, "failed");
    assert.equal(byId.aitask_fail.error, "GPU run failed");
    assert.equal(byId.aitask_fail.provider.error_code, "VGPUMCP_PANORAMA_FAILED");
    assert.equal(byId.aitask_fail.image_url, null);
    assert.equal(byId.aitask_style.feature_key, "style_test_free");
    const raw = JSON.stringify(all.data);
    for (const secret of [dataDir, "SECRET_TOKEN_SHOULD_NOT_LEAK", "cap_secret_should_not_leak", "cap_render_secret", "output_path", "normalized_image_path", "capability_token"]) {
      assert.equal(raw.includes(secret), false, `leaked: ${secret}`);
    }

    // Filters.
    const renders = await call("/api/v1/admin/outputs?kind=render", { token: admin.token });
    assert.deepEqual(renders.data.items.map((i) => i.id), ["render_unknown", "render_ok"]);
    const failed = await call("/api/v1/admin/outputs?status=failed", { token: admin.token });
    assert.deepEqual(failed.data.items.map((i) => i.id), ["aitask_fail"]);
    const feature = await call("/api/v1/admin/outputs?kind=ai_txt2img", { token: admin.token });
    assert.deepEqual(feature.data.items.map((i) => i.id), ["aitask_ok"]);
    const search = await call("/api/v1/admin/outputs?q=sm-2026-0001", { token: admin.token });
    assert.deepEqual(search.data.items.map((i) => i.id), ["aitask_ok"]);
    const ranged = await call("/api/v1/admin/outputs?from=2026-11-24T03:00:00.000Z&to=2026-11-24T04:30:00.000Z", { token: admin.token });
    assert.deepEqual(ranged.data.items.map((i) => i.id), ["render_ok", "aitask_fail"]);
    const byUser = await call(`/api/v1/admin/outputs?user=outputs_member_${stamp}`, { token: admin.token });
    assert.equal(byUser.data.count, 5);

    // Pagination: limit=2 walks 3 pages with no overlap; limit capped at 200.
    const seen = [];
    let cursor = "";
    for (let page = 0; page < 5; page += 1) {
      const res = await call(`/api/v1/admin/outputs?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { token: admin.token });
      assert.equal(res.status, 200);
      seen.push(...res.data.items.map((i) => i.id));
      cursor = res.data.next_cursor;
      if (!cursor) break;
    }
    assert.deepEqual(seen, ["render_unknown", "aitask_style", "render_ok", "aitask_fail", "aitask_ok"]);
    assert.equal((await call("/api/v1/admin/outputs?limit=5000", { token: admin.token })).data.limit, 200);

    // Image streaming regardless of owner (admin is not the owner).
    const img = await call("/api/v1/admin/outputs/image_task/aitask_ok/image", { token: admin.token });
    assert.equal(img.status, 200);
    assert.equal(img.type, "image/png");
    assert.equal(img.data.equals(LARGE_PNG), true);

    // Thumbnail endpoint: small <=240px WebP/JPEG, cached on disk, ETag + 304.
    const thumb1 = await call("/api/v1/admin/outputs/image_task/aitask_ok/thumb", { token: admin.token });
    assert.equal(thumb1.status, 200);
    assert.match(thumb1.type, /^image\/(webp|jpeg)$/);
    assert.equal(thumb1.headers.get("x-stylematch-thumb"), "generated");
    assert.match(thumb1.headers.get("cache-control") || "", /private, max-age=86400, immutable/);
    const etag1 = thumb1.headers.get("etag");
    assert.ok(etag1);
    assert.ok(thumb1.data.length > 0 && thumb1.data.length < LARGE_PNG.length / 4, `thumb ${thumb1.data.length}B should be much smaller than ${LARGE_PNG.length}B`);
    const thumbFile = join(dataDir, "thumb-verify");
    writeFileSync(thumbFile, thumb1.data);
    const idOut = spawnSync("identify", ["-format", "%w %h", thumbFile], { encoding: "utf8" });
    assert.equal(idOut.status, 0, idOut.stderr);
    const [tw, th] = idOut.stdout.trim().split(" ").map(Number);
    assert.ok(tw <= 240 && th <= 240 && tw === 240 && th === 120, `expected 240x120 aspect-preserving thumb, got ${tw}x${th}`);

    const thumb2 = await call("/api/v1/admin/outputs/image_task/aitask_ok/thumb", { token: admin.token });
    assert.equal(thumb2.status, 200);
    assert.equal(thumb2.headers.get("x-stylematch-thumb"), "hit");
    assert.equal(thumb2.headers.get("etag"), etag1);
    assert.equal(thumb2.data.equals(thumb1.data), true);

    const thumb304 = await call("/api/v1/admin/outputs/image_task/aitask_ok/thumb", { token: admin.token, headers: { "If-None-Match": etag1 } });
    assert.equal(thumb304.status, 304);
    assert.equal(thumb304.data.length, 0);

    const renderThumb = await call("/api/v1/admin/outputs/render/render_ok/thumb", { token: admin.token });
    assert.equal(renderThumb.status, 200);
    assert.match(renderThumb.type, /^image\/(webp|jpeg)$/);
    const cachedThumbFiles = readdirSync(join(dataDir, "admin-output-thumbs")).filter((f) => !f.startsWith("."));
    assert.ok(cachedThumbFiles.length >= 2);
    const after = await call("/api/v1/admin/outputs/render/render_ok/image", { token: admin.token });
    assert.equal(after.status, 200);
    assert.equal(after.data.equals(PNG_B), true);
    const before = await call("/api/v1/admin/outputs/render/render_ok/before", { token: admin.token });
    assert.equal(before.status, 200);
    assert.equal(before.data.equals(PNG_A), true);
    assert.equal((await call("/api/v1/admin/outputs/image_task/aitask_fail/image", { token: admin.token })).status, 409);
    assert.equal((await call("/api/v1/admin/outputs/render/nope/image", { token: admin.token })).status, 404);
  } finally {
    const exited = once(child, "exit");
    child.kill();
    await exited;
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});

test("admin-outputs thumbnails: dedup, bounded concurrency, invalidation, fallback, and warmAdminOutputThumbs", async (t) => {
  const dir = join(cacheHome, "scratch", `stylematch-thumb-unit-${Date.now()}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users (user_id TEXT PRIMARY KEY, email TEXT, name TEXT);
    CREATE TABLE usage_cost_records (user_id TEXT, email TEXT, feature_key TEXT, reference_id TEXT, points_charged REAL DEFAULT 0, points_refunded REAL DEFAULT 0);
    CREATE TABLE ai_image_tasks (
      ai_task_id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, status TEXT, purpose TEXT, prompt TEXT, style_id TEXT,
      case_code TEXT, stylematch_project_id TEXT, width INTEGER, height INTEGER, error TEXT, output_sha256 TEXT,
      output_path TEXT, output_mime_type TEXT, output_filename TEXT, provider_id TEXT, model_id TEXT,
      requested_output_type TEXT, source_media_count INTEGER, operation_metadata TEXT, provider_metadata TEXT, user_id TEXT
    );
    CREATE TABLE stylematch_video_render_jobs (
      render_id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, settled_at TEXT, status TEXT, prompt TEXT,
      project_id TEXT, render_mode TEXT, videomcp_job_id TEXT, account_id TEXT, client_account TEXT, receipt_code TEXT,
      backend_result TEXT, output_sha256 TEXT, output_path TEXT, normalized_image_path TEXT, create_spec TEXT, user_id TEXT
    );
  `);

  const srcPaths = [];
  for (let i = 0; i < 5; i += 1) {
    const p = join(dir, `src_${i}.png`);
    const bytes = Buffer.concat([PNG_A, Buffer.from(`_${i}`)]);
    writeFileSync(p, bytes);
    srcPaths.push({ id: `task_${i}`, path: p, bytes });
    db.prepare(`INSERT INTO ai_image_tasks (ai_task_id, created_at, updated_at, status, prompt, output_path, output_mime_type, output_sha256, provider_id) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(`task_${i}`, `2026-11-25T00:0${i}:00.000Z`, `2026-11-25T00:0${i}:00.000Z`, "completed", `p${i}`, p, "image/png", sha(bytes), "vgpumcp");
  }

  let genCount = 0;
  let active = 0;
  let maxActive = 0;
  const adminOutputs = createAdminOutputs(db, {
    dataDir: dir,
    maxConcurrentThumbs: 2,
    readImageTaskOutput: (task) => ({ bytes: srcPaths.find((s) => s.id === task.ai_task_id).bytes, contentType: "image/png" }),
    thumbGenerator: async ({ srcPath, tmpBasePath }) => {
      genCount += 1;
      active += 1;
      if (active > maxActive) maxActive = active;
      await new Promise((r) => setTimeout(r, 25));
      const tmpPath = `${tmpBasePath}.webp`;
      writeFileSync(tmpPath, Buffer.from(`RIFFWEBP_${basenameTag(srcPath)}_${genCount}`));
      active -= 1;
      return { tmpPath, ext: "webp", contentType: "image/webp" };
    },
  });

  function basenameTag(p) { return p.split("/").pop(); }

  // 1. In-flight dedup: 8 simultaneous cold requests trigger only 1 generation.
  const coldBurst = await Promise.all(Array.from({ length: 8 }, () => adminOutputs.readThumb("image_task", "task_0")));
  assert.equal(genCount, 1);
  assert.ok(coldBurst.every((r) => r.etag === coldBurst[0].etag && r.bytes.equals(coldBurst[0].bytes)));

  // 2. Subsequent call hits disk cache cleanly without regenerating.
  const cached = await adminOutputs.readThumb("image_task", "task_0");
  assert.equal(cached.thumbStatus, "hit");
  assert.equal(genCount, 1);

  // 3. Cache invalidation when source changes (new bytes + updated mtime/sha256).
  const updatedBytes = Buffer.concat([PNG_A, Buffer.from("_updated_payload")]);
  writeFileSync(srcPaths[0].path, updatedBytes);
  srcPaths[0].bytes = updatedBytes;
  utimesSync(srcPaths[0].path, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
  db.prepare("UPDATE ai_image_tasks SET output_sha256=? WHERE ai_task_id=?").run(sha(updatedBytes), "task_0");
  const regenerated = await adminOutputs.readThumb("image_task", "task_0");
  assert.equal(regenerated.thumbStatus, "generated");
  assert.notEqual(regenerated.etag, cached.etag);
  assert.equal(genCount, 2);

  // 4. Bounded concurrency (maxConcurrentThumbs = 2) + warmAdminOutputThumbs.
  const warm1 = await warmAdminOutputThumbs(adminOutputs, { limit: 10 });
  assert.equal(warm1.total, 5);
  assert.equal(warm1.hit, 1);
  assert.equal(warm1.generated, 4);
  assert.equal(warm1.fallback, 0);
  assert.equal(warm1.failed, 0);
  assert.ok(maxActive <= 2, `concurrency ${maxActive} must stay <= 2`);

  const warm2 = await warmAdminOutputThumbs(adminOutputs, { limit: 10 });
  assert.deepEqual(warm2, { total: 5, hit: 5, generated: 0, fallback: 0, failed: 0 });

  // 5. Fallback serves original image bytes cleanly when thumbnail generator fails.
  const fallbackDir = join(dir, "fallback-cache");
  const failingOutputs = createAdminOutputs(db, {
    thumbCacheDir: fallbackDir,
    readImageTaskOutput: (task) => ({ bytes: srcPaths.find((s) => s.id === task.ai_task_id).bytes, contentType: "image/png" }),
    thumbGenerator: async () => { throw new Error("Simulated encoder missing"); },
  });
  const fb = await failingOutputs.readThumb("image_task", "task_1");
  assert.equal(fb.thumbStatus, "fallback");
  assert.equal(fb.contentType, "image/png");
  assert.equal(fb.bytes.equals(srcPaths[1].bytes), true);
  db.close();
});
