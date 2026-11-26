import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildComputeSpec } from "./modules/pipelines/pano360-cubemap-pipeline.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-pano360-hybrid3-test-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

test.after(() => {
  rmSync(scratchRoot, { recursive: true, force: true });
});

function makeSixDirDataUrls(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const res = spawnSync(
    "python3",
    [
      "-c",
      `
import base64, json, os, numpy as np
from PIL import Image
out = os.environ["OUT_DIR"]
specs = {
    "front": ((640, 480), (210, 190, 170)),
    "right": ((640, 480), (190, 200, 180)),
    "back": ((640, 480), (185, 195, 205)),
    "left": ((640, 480), (205, 190, 175)),
    "ceiling": ((512, 512), (235, 232, 224)),
    "floor": ((512, 512), (132, 102, 74)),
}
urls = {}
for name, ((w, h), base) in specs.items():
    arr = np.zeros((h, w, 3), dtype=np.uint8)
    arr[:] = np.array(base, dtype=np.uint8)
    if name in ("front", "right", "back", "left"):
        arr[:h//4] = np.clip(np.array(base) * 1.12, 0, 255)
        arr[3*h//4:] = np.clip(np.array(base) * 0.65, 0, 255)
    else:
        yy, xx = np.mgrid[0:h, 0:w]
        arr[..., 0] = np.clip(base[0] + (xx - w/2) * 0.03, 0, 255)
        arr[..., 1] = np.clip(base[1] + (yy - h/2) * 0.03, 0, 255)
    p = os.path.join(out, f"{name}.png")
    Image.fromarray(arr, mode="RGB").save(p, format="PNG")
    urls[name] = "data:image/png;base64," + base64.b64encode(open(p, "rb").read()).decode("ascii")
print(json.dumps(urls))
`,
    ],
    { encoding: "utf8", env: { ...process.env, TMPDIR: scratchRoot, OUT_DIR: dir } },
  );
  assert.equal(res.status, 0, `python3 fixture failed: ${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

function startCpuOnlyApi(name) {
  const probe = createHttpServer();
  return new Promise((resolveReady) => {
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(async () => {
        const dataDir = join(scratchRoot, name);
        mkdirSync(dataDir, { recursive: true });
        const adminEmail = `hybrid_admin_${name}@example.com`;
        const child = spawn(process.execPath, ["server.mjs"], {
          cwd: __dirname,
          env: {
            ...process.env,
            TMPDIR: scratchRoot,
            AI_IMAGE_PROVIDER: "vgpumcp",
            STYLEMATCH_ORIG_COMFY_PARITY: "true",
            COMFYUI_URL: "http://127.0.0.1:9",
            GOOGLE_GENAI_API_KEY: "",
            VGPU_CLIENT_SERVER: "",
            VGPU_TXT2IMG_CREDENTIALS_JSON: "",
            STYLEMATCH_VIDEOMCP_RUN_ENABLED: "false",
            ISAFE_API_PORT: String(port),
            ISAFE_DB_PATH: join(dataDir, "api.db"),
            ISAFE_DATA_DIR: dataDir,
            ISAFE_LOCAL_TOKEN: `hybrid-tok-${name}`,
            AUTH_SECRET: `hybrid-secret-${name}`,
            STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
            STYLEMATCH_ADMIN_EMAILS: adminEmail,
            STYLEMATCH_POINTS_ENFORCED: "true",
            STYLEMATCH_SIGNUP_BONUS_POINTS: "100",
            STYLEMATCH_FIRST_LOGIN_BONUS_POINTS: "0",
            SMTP_HOST: "",
            STRIPE_SECRET_KEY: "",
          },
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stderr = "";
        child.stderr.on("data", (c) => { stderr += c.toString("utf8"); });
        child.on("exit", (code) => {
          if (code !== null && code !== 0) {
            console.error(`[startCpuOnlyApi:${name}] exited code=${code}: ${stderr.slice(-1200)}`);
          }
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
          return { status: res.status, contentType: type, data: type.startsWith("application/json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
        };
        for (let i = 0; i < 100; i += 1) {
          try { if ((await fetch(`${origin}/api/v1/health`)).ok) break; } catch { /* boot */ }
          await new Promise((r) => setTimeout(r, 100));
        }
        const register = async (email) => {
          const reg = await call("/api/v1/auth/register", { method: "POST", body: { email, password: "HybridTest123!", name: email.split("@")[0] } });
          assert.equal(reg.status, 201, JSON.stringify(reg.data));
          const ok = await call("/api/v1/auth/verify-email", { method: "POST", token: reg.data.token, body: { code: reg.data.dev_code, email } });
          assert.equal(ok.status, 200, JSON.stringify(ok.data));
          return { token: ok.data.token || reg.data.token, userId: ok.data.user.user_id };
        };
        resolveReady({ child, call, register, adminEmail });
      });
    });
  });
}

async function waitTask(call, token, taskId) {
  for (let i = 0; i < 300; i += 1) {
    const res = await call(`/api/v1/ai/image-tasks/${taskId}`, { token });
    const task = res.data?.task;
    if (task && !["queued", "running"].includes(task.status)) return task;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${taskId}`);
}

test("Hybrid V3 pure-CPU 6-dir stitch & 4-dir pitch-locked fast paths run with zero GPU credentials", async () => {
  const urls = makeSixDirDataUrls(join(scratchRoot, "fixtures"));
  const api = await startCpuOnlyApi("cpu-hybrid");
  try {
    const health = await api.call("/api/v1/ai/health");
    assert.equal(health.status, 200);
    assert.deepEqual(health.data.pano360_hybrid, {
      enabled: true,
      modes: ["full_6dir_stitch", "pitch_locked_4dir", "ai_polar_4dir"],
    });
    assert.equal(health.data.pano360_cubemap_poles?.enabled, true);

    const admin = await api.register(api.adminEmail);
    const member = await api.register(`hybrid_m_${Date.now()}@example.com`);

    // 1. 6-direction full-sphere stitch (no GPU configured)
    const create6 = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "hybrid-6dir-1",
      body: {
        prompt: "Modern Japanese oak lounge panorama",
        output_type: "equirectangular_2_1",
        width: 1536,
        height: 768,
        pano360_mode: "auto",
        source_media_urls: [urls.front, urls.right, urls.back, urls.left, urls.ceiling, urls.floor],
        source_content: {
          panorama_capture: {
            input_mode: "six_direction_photos",
            shared_center_confirmed: true,
            horizontal_fov_degrees: 100,
            ceiling_image: urls.ceiling,
            floor_image: urls.floor,
            ordered_sources: [
              { id: "front", media_url: urls.front },
              { id: "right", media_url: urls.right },
              { id: "back", media_url: urls.back },
              { id: "left", media_url: urls.left },
              { id: "ceiling", media_url: urls.ceiling },
              { id: "floor", media_url: urls.floor },
            ],
          },
        },
      },
    });
    assert.equal(create6.status, 202, JSON.stringify(create6.data));
    const task6 = await waitTask(api.call, member.token, create6.data.task.ai_task_id);
    assert.equal(task6.status, "completed", JSON.stringify(task6));
    assert.equal(task6.provider_id, "cpu");
    assert.equal(task6.pano360_stitch_mode, "full_6dir_stitch");
    assert.equal(task6.gpu_used, false);
    assert.deepEqual(task6.viewer_constraints, { pitch_locked: false, min_pitch_deg: -90, max_pitch_deg: 90 });
    assert.equal(task6.provider_metadata?.pano360_stitch_mode, "full_6dir_stitch");
    assert.equal(task6.provider_metadata?.gpu_used, false);
    assert.equal(task6.provider_metadata?.coverage_ratio, 1);
    assert.ok(task6.provider_metadata?.y0_std <= 3.0, `y0_std=${task6.provider_metadata?.y0_std}`);
    assert.ok(task6.provider_metadata?.y_last_std <= 3.0, `y_last_std=${task6.provider_metadata?.y_last_std}`);

    // 2. 4-direction pitch-locked pure-CPU stitch (no GPU configured)
    const create4 = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "hybrid-4dir-pitchlock-1",
      body: {
        prompt: "Modern Japanese oak lounge 4-dir pitch-locked",
        output_type: "equirectangular_2_1",
        width: 1536,
        height: 768,
        pano360_mode: "pitch_locked_4dir",
        source_media_urls: [urls.front, urls.right, urls.back, urls.left],
        source_content: {
          panorama_capture: {
            input_mode: "four_direction_photos",
            pano360_mode: "pitch_locked_4dir",
            shared_center_confirmed: true,
            horizontal_fov_degrees: 100,
            ordered_sources: [
              { id: "front", media_url: urls.front },
              { id: "right", media_url: urls.right },
              { id: "back", media_url: urls.back },
              { id: "left", media_url: urls.left },
            ],
          },
        },
      },
    });
    assert.equal(create4.status, 202, JSON.stringify(create4.data));
    const task4 = await waitTask(api.call, member.token, create4.data.task.ai_task_id);
    assert.equal(task4.status, "completed", JSON.stringify(task4));
    assert.equal(task4.provider_id, "cpu");
    assert.equal(task4.pano360_stitch_mode, "pitch_locked_4dir");
    assert.equal(task4.gpu_used, false);
    assert.equal(task4.viewer_constraints?.pitch_locked, true);
    assert.ok(task4.viewer_constraints.min_pitch_deg >= -40 && task4.viewer_constraints.min_pitch_deg <= -25);
    assert.ok(task4.viewer_constraints.max_pitch_deg >= 25 && task4.viewer_constraints.max_pitch_deg <= 40);

    // 3. AdminOutputs exposes viewer_constraints & pano360_stitch_mode for both tasks
    const adminOut = await api.call("/api/v1/admin/outputs?limit=20", { token: admin.token });
    assert.equal(adminOut.status, 200);
    const out6 = adminOut.data.items.find((it) => it.id === task6.ai_task_id);
    const out4 = adminOut.data.items.find((it) => it.id === task4.ai_task_id);
    assert.ok(out6 && out4);
    assert.equal(out6.pano360_stitch_mode, "full_6dir_stitch");
    assert.deepEqual(out6.viewer_constraints, { pitch_locked: false, min_pitch_deg: -90, max_pitch_deg: 90 });
    assert.equal(out4.pano360_stitch_mode, "pitch_locked_4dir");
    assert.equal(out4.viewer_constraints?.pitch_locked, true);

    // 3b. Binary image serving works for provider_id === "cpu" across both member and admin endpoints
    for (const [taskObj, token] of [[task6, member.token], [task4, member.token]]) {
      const userImg = await api.call(`/api/v1/ai/image-tasks/${taskObj.ai_task_id}/image`, { token });
      assert.equal(userImg.status, 200);
      assert.match(userImg.contentType, /^image\/png/i);
      assert.ok(Buffer.isBuffer(userImg.data) && userImg.data.length > 1024);
      assert.equal(userImg.data.subarray(0, 4).toString("hex"), "89504e47");

      const adminImg = await api.call(`/api/v1/admin/outputs/image_task/${taskObj.ai_task_id}/image`, { token: admin.token });
      assert.equal(adminImg.status, 200);
      assert.match(adminImg.contentType, /^image\/png/i);
      assert.ok(Buffer.isBuffer(adminImg.data) && adminImg.data.equals(userImg.data));
    }

    // 4. Backward-compatible 4-photo "auto" without GPU must still reject with 503 VGPUMCP_NOT_CONFIGURED
    const createLegacyAuto = await api.call("/api/v1/ai/image-tasks", {
      method: "POST",
      token: member.token,
      idem: "hybrid-4dir-auto-nogpu",
      body: {
        prompt: "Legacy auto 4-dir needs GPU",
        output_type: "equirectangular_2_1",
        width: 1536,
        height: 768,
        source_media_urls: [urls.front, urls.right, urls.back, urls.left],
        source_content: {
          panorama_capture: {
            input_mode: "four_direction_photos",
            shared_center_confirmed: true,
            horizontal_fov_degrees: 100,
            ordered_sources: [
              { id: "front", media_url: urls.front },
              { id: "right", media_url: urls.right },
              { id: "back", media_url: urls.back },
              { id: "left", media_url: urls.left },
            ],
          },
        },
      },
    });
    assert.equal(createLegacyAuto.status, 503);
  } finally {
    api.child.kill("SIGTERM");
  }
});

test("buildComputeSpec preserves backward-compatible ai_polar_4dir routing for 4-dir auto and explicit ai_polar_4dir", () => {
  const dir = join(scratchRoot, "spec-check");
  mkdirSync(dir, { recursive: true });
  const draft = join(dir, "draft.png");
  const mask = join(dir, "mask.png");
  spawnSync("python3", ["-c", `from PIL import Image; Image.new("RGB",(64,32)).save("${draft}"); Image.new("L",(64,32)).save("${mask}")`]);
  assert.ok(existsSync(draft) && existsSync(mask));

  const panoPrep4 = {
    erpDraftPath: draft,
    maskPath: mask,
    manifest: {
      has_ceiling: false,
      has_floor: false,
      missing_ratio: 0.42,
      missing_ratio_after_sliver_fill: 0.42,
      mask: { coverage_ratio: 0.42 },
      horizontal_stitch: { horizontal_gap_ratio: 0 },
      valid_pitch_bounds: { min_pitch_deg: -30, max_pitch_deg: 30 },
    },
  };
  const specAuto4 = buildComputeSpec({
    payload: { prompt: "Test room", source_media_urls: ["a", "b", "c", "d"] },
    panoPrep: panoPrep4,
    origComfyParity: true,
    cubemapEnabled: true,
    videoRunReady: true,
    txt2imgReady: true,
  });
  assert.equal(specAuto4.mode, "pano360_cubemap");
  assert.equal(specAuto4.panoStitchMode, "ai_polar_4dir");
  assert.equal(specAuto4.cpuOnly, false);
  assert.equal(specAuto4.gpuUsed, true);
  assert.equal(specAuto4.viewerConstraints.pitch_locked, false);

  const specExplicitAi = buildComputeSpec({
    payload: { prompt: "Test room", pano360_mode: "ai_polar_4dir", source_media_urls: ["a", "b", "c", "d"] },
    panoPrep: panoPrep4,
    origComfyParity: true,
    cubemapEnabled: true,
    videoRunReady: true,
    txt2imgReady: true,
  });
  assert.equal(specExplicitAi.mode, "pano360_cubemap");
  assert.equal(specExplicitAi.panoStitchMode, "ai_polar_4dir");
  assert.equal(specExplicitAi.gpuUsed, true);
});
