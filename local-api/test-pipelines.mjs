import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createMediaService, resolvePanoramaCanvas } from "./modules/media/media-facade.mjs";
import { buildComputeSpec as buildFloorplanSpec } from "./modules/pipelines/floorplan-lock-pipeline.mjs";
import { buildComputeSpec as buildImg2ImgSpec } from "./modules/pipelines/img2img-pipeline.mjs";
import { assertInpaintRenderSpec, buildComputeSpec as buildInpaintSpec } from "./modules/pipelines/inpaint-pipeline.mjs";
import { GRAFCET_STATES, runGenerationJob } from "./modules/pipelines/job-runner.mjs";
import { buildComputeSpec as buildPano360Spec } from "./modules/pipelines/pano360-cubemap-pipeline.mjs";
import { buildComputeSpec as buildTxt2ImgSpec } from "./modules/pipelines/txt2img-pipeline.mjs";

const cacheHome = process.env.XDG_CACHE_HOME || join(process.env.HOME || ".", ".cache");
const scratchRoot = join(cacheHome, "scratch", `stylematch-pipelines-test-${Date.now()}`);
mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });

test.after(() => {
  rmSync(scratchRoot, { recursive: true, force: true });
});

function makeTinyTaskDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE ai_image_tasks (
      ai_task_id TEXT PRIMARY KEY,
      prompt_id TEXT,
      tenant_id TEXT,
      organization_id TEXT,
      purpose TEXT,
      consent_ref TEXT,
      trace_id TEXT,
      idempotency_key TEXT UNIQUE,
      stylematch_project_id TEXT,
      case_code TEXT,
      prompt TEXT,
      negative_prompt TEXT,
      workflow_version TEXT,
      checkpoint TEXT,
      seed INTEGER,
      width INTEGER,
      height INTEGER,
      status TEXT,
      created_at TEXT,
      updated_at TEXT,
      style_id TEXT,
      style_catalog_version TEXT,
      source_media_count INTEGER,
      requested_output_type TEXT,
      operation_metadata TEXT,
      provider_id TEXT,
      model_id TEXT,
      synthid_required INTEGER,
      provider_metadata TEXT,
      user_id TEXT,
      output_path TEXT,
      output_mime_type TEXT,
      output_sha256 TEXT,
      quality_report TEXT,
      error TEXT
    );
  `);
  return db;
}

function makeFakeTaskStore(db) {
  return {
    getById: (id) => db.prepare("SELECT * FROM ai_image_tasks WHERE ai_task_id=?").get(id),
    insertQueued(row) {
      db.prepare(
        `INSERT INTO ai_image_tasks (ai_task_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,requested_output_type,operation_metadata,user_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        row.aiTaskId,
        row.tenantId,
        row.organizationId,
        row.purpose,
        row.consentRef,
        row.traceId,
        row.idempotencyKey,
        row.prompt,
        row.negativePrompt,
        row.workflowVersion,
        row.checkpoint,
        row.seed,
        row.width,
        row.height,
        "queued",
        row.at,
        row.at,
        row.outputType,
        JSON.stringify(row.operation || {}),
        row.userId,
      );
    },
    markCompleted(aiTaskId, result) {
      db.prepare(
        "UPDATE ai_image_tasks SET status='completed',output_path=?,output_sha256=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?",
      ).run(
        result.outputPath || null,
        result.outputSha256 || null,
        JSON.stringify(result.providerMetadata || {}),
        new Date().toISOString(),
        aiTaskId,
      );
    },
    markFailed(aiTaskId, failure) {
      db.prepare(
        "UPDATE ai_image_tasks SET status='failed',error=?,provider_metadata=?,updated_at=? WHERE ai_task_id=?",
      ).run(failure.safeMessage, JSON.stringify(failure.providerMetadata || {}), new Date().toISOString(), aiTaskId);
    },
  };
}

test("A51 txt2img buildComputeSpec: enforces parity dimensions & never leaks render.denoise", () => {
  const std = buildTxt2ImgSpec({ payload: { prompt: "Nordic living room" }, seed: 123, origComfyParity: false });
  assert.equal(std.mode, "txt2img");
  assert.deepEqual(std.canvas, { width: 1024, height: 1024 });
  assert.equal(Object.hasOwn(std.render, "denoise"), false);

  const parity = buildTxt2ImgSpec({
    payload: { prompt: "Industrial loft", negative_prompt: "blurry", width: 1344, height: 768 },
    seed: 99,
    origComfyParity: true,
    defaultBackend: "sdxl-txt2img-colab",
  });
  assert.equal(parity.backend, "sdxl-txt2img-colab");
  assert.deepEqual(parity.render, {
    width: 1344,
    height: 768,
    steps: 24,
    cfg: 7,
    sampler_name: "euler",
    scheduler: "normal",
  });
  assert.equal(Object.hasOwn(parity.render, "denoise"), false);
  assert.equal(parity.denoise, 1.0);
});

test("A52 img2img buildComputeSpec: explicitly sets render.width/height and IP-Adapter parameters", () => {
  const img2img = buildImg2ImgSpec({
    payload: { prompt: "Warm oak bedroom", width: 1280, height: 768 },
    operation: { creative_mode: "保留格局，重新設計家具與材質", space: "臥室" },
    route: { mode: "sdxl_img2img", backend: "sdxl-img2img-colab", rawPrompt: true, defaultDenoise: 0.85 },
    sourceDims: { width: 1280, height: 768 },
    primarySource: { dataUrl: "data:image/png;base64,AA==" },
    origComfyParity: true,
  });
  assert.equal(img2img.mode, "sdxl_img2img");
  assert.equal(img2img.backend, "sdxl-img2img-colab");
  assert.equal(img2img.render.width, 1280);
  assert.equal(img2img.render.height, 768);
  assert.equal(Object.hasOwn(img2img.render, "denoise"), false);
  assert.equal(img2img.denoise, 0.85);

  const ipadapter = buildImg2ImgSpec({
    payload: { prompt: "Apply marble style", width: 1024, height: 1024 },
    operation: { ipadapter_weight: 0.65, ipadapter_end_at: 0.85 },
    route: { mode: "sdxl_ipadapter", backend: "sdxl-ipadapter-colab", rawPrompt: true, defaultDenoise: 0.75 },
    sourceDims: { width: 1024, height: 1024 },
    primarySource: { dataUrl: "data:image/png;base64,AA==" },
    extraSources: [{ dataUrl: "data:image/png;base64,BB==" }],
    origComfyParity: true,
  });
  assert.equal(ipadapter.render.width, 1024);
  assert.equal(ipadapter.render.height, 1024);
  assert.equal(ipadapter.render.ipadapter_weight, 0.65);
  assert.equal(ipadapter.render.ipadapter_end_at, 0.85);
  assert.equal(ipadapter.createPayload.extra_reference_images.length, 1);
});

test("A53 inpaint buildComputeSpec: enforces grow_mask_by/inpaint_mode and FORBIDS render.width/height", () => {
  const spec = buildInpaintSpec({
    payload: {
      prompt: "Replace sofa",
      width: 1024,
      height: 768,
      grow_mask_by: 16,
      inpaint_mode: "latent_noise_mask",
      render: { width: 1024, height: 768, denoise: 0.7 },
    },
    operation: { intent: "masked_edit" },
    route: { mode: "sdxl_inpaint", backend: "sdxl-inpaint-colab", defaultDenoise: 0.72 },
    sourceDims: { width: 1024, height: 768 },
    primarySource: { dataUrl: "data:image/png;base64,AA==" },
    maskSource: { dataUrl: "data:image/png;base64,BB==" },
    origComfyParity: true,
  });
  assert.equal(spec.mode, "sdxl_inpaint");
  assert.equal(spec.backend, "sdxl-inpaint-colab");
  assert.equal(spec.render.grow_mask_by, 16);
  assert.equal(spec.render.inpaint_mode, "latent_noise_mask");
  assert.equal(Object.hasOwn(spec.render, "width"), false, "sdxl_inpaint MUST forbid render.width");
  assert.equal(Object.hasOwn(spec.render, "height"), false, "sdxl_inpaint MUST forbid render.height");
  assert.equal(Object.hasOwn(spec.render, "denoise"), false, "sdxl_inpaint MUST forbid render.denoise");
  assert.equal(spec.createPayload.target_width, 1024);
  assert.equal(spec.createPayload.target_height, 768);

  assert.throws(
    () => assertInpaintRenderSpec({ width: 1024, height: 768 }),
    (err) => err.code === "VMCP_RENDER_PARAM_OUT_OF_RANGE" && err.status === 422,
  );
  assert.throws(
    () => buildInpaintSpec({ payload: { prompt: "x", inpaint_mode: "bad_mode" } }),
    (err) => err.code === "VMCP_RENDER_PARAM_OUT_OF_RANGE",
  );
});

test("A54 floorplan-lock buildComputeSpec: selects comfy_harness when videoRunReady and falls back cleanly", () => {
  const lockSpec = buildFloorplanSpec({
    payload: { prompt: "Japandi oak floor" },
    operation: { style: "日式侘寂風" },
    floorplanOutputType: "floorplan_topdown",
    env: {},
    videoRunReady: true,
    seed: 42,
  });
  assert.equal(lockSpec.engine, "comfy_harness");
  assert.equal(lockSpec.workflowVersion, "comfy-floorplan-object-lock-v1");
  assert.equal(lockSpec.render.depth_strength, 0);
  assert.equal(lockSpec.render.canny_strength, 0.95);
  assert.equal(lockSpec.denoise, 1.0);

  const vertexSpec = buildFloorplanSpec({
    payload: { prompt: "3D dollhouse" },
    floorplanOutputType: "floorplan_birdseye",
    env: { FLOORPLAN_IMAGE_PROVIDER: "vertex", VERTEX_PROJECT_ID: "p", VERTEX_ACCESS_TOKEN: "t" },
    videoRunReady: true,
  });
  assert.equal(vertexSpec.engine, "vertex");
  assert.equal(vertexSpec.workflowVersion, "vertex-gemini-floorplan-3d-v1");
});

test("A55 pano360-cubemap buildComputeSpec: stage1/zenith/nadir forbid render.width/height and preserve legacy rollback", () => {
  const dir = join(scratchRoot, "pano-spec");
  mkdirSync(dir, { recursive: true });
  const draftPath = join(dir, "erp-draft.png");
  const maskPath = join(dir, "erp-mask.png");
  writeFileSync(draftPath, Buffer.from("89504e470d0a1a0a", "hex"));
  writeFileSync(maskPath, Buffer.from("89504e470d0a1a0a", "hex"));

  const panoPrep = {
    erpDraftPath: draftPath,
    maskPath,
    manifest: { mask: { coverage_ratio: 0.42 }, concept_only: false },
  };
  const payload = {
    prompt: "Warm Scandinavian living room",
    width: 1536,
    height: 768,
    source_media_urls: ["a", "b", "c", "d"],
  };

  const cubemapSpec = buildPano360Spec({
    payload,
    panoPrep,
    origComfyParity: true,
    cubemapEnabled: true,
    videoRunReady: true,
    txt2imgReady: true,
  });
  assert.equal(cubemapSpec.mode, "pano360_cubemap");
  assert.equal(cubemapSpec.panoUseCubemapPoles, true);
  assert.equal(cubemapSpec.stage1Spec.backend, "sdxl-inpaint-colab");
  assert.equal(cubemapSpec.stage1Spec.denoise, 1.0);
  assert.equal(cubemapSpec.stage1Spec.render.steps, 28);
  assert.equal(cubemapSpec.zenithSpec.render.steps, 26);
  assert.equal(cubemapSpec.nadirSpec.render.steps, 26);

  for (const stage of [cubemapSpec.stage1Spec, cubemapSpec.zenithSpec, cubemapSpec.nadirSpec, cubemapSpec.pitchedCeilingSpec, cubemapSpec.pitchedFloorSpec]) {
    assert.equal(Object.hasOwn(stage.render, "width"), false, "pano360 inpaint stage MUST forbid render.width");
    assert.equal(Object.hasOwn(stage.render, "height"), false, "pano360 inpaint stage MUST forbid render.height");
    assert.equal(Object.hasOwn(stage.render, "denoise"), false, "pano360 inpaint stage MUST forbid render.denoise");
  }
  assert.equal(cubemapSpec.pitchedCeilingSpec.render.inpaint_mode, "latent_noise_mask");
  assert.equal(cubemapSpec.pitchedFloorSpec.render.inpaint_mode, "latent_noise_mask");
  assert.equal(cubemapSpec.pitchedCeilingSpec.denoise, 0.9);
  assert.equal(cubemapSpec.pitchedFloorSpec.denoise, 0.9);

  const legacySpec = buildPano360Spec({
    payload,
    panoPrep,
    origComfyParity: true,
    cubemapEnabled: false,
    videoRunReady: true,
    txt2imgReady: true,
  });
  assert.equal(legacySpec.mode, "pano360_legacy");
  assert.equal(legacySpec.panoUseCubemapPoles, false);
  assert.equal(Object.hasOwn(legacySpec.legacyErpSpec.render, "width"), false);
  assert.equal(Object.hasOwn(legacySpec.legacyErpSpec.render, "height"), false);
});

test("A3 media-facade: 2:1 panorama sizing, before-source persistence, and source media resolution", async () => {
  assert.deepEqual(resolvePanoramaCanvas({ width: 1536, height: 768, origComfyParity: true }), {
    targetWidth: 1536,
    targetHeight: 768,
  });
  assert.deepEqual(resolvePanoramaCanvas({ width: 1000, height: 700, origComfyParity: false }), {
    targetWidth: 2048,
    targetHeight: 1024,
  });

  const mediaDir = join(scratchRoot, "media");
  const media = createMediaService({ dataDir: mediaDir, rootDir: scratchRoot });
  const before = media.persistTaskBeforeSource("aitask_123", Buffer.from([1, 2, 3, 4]), "image/png");
  assert.equal(before.source_filename, "aitask_123.source.png");
  assert.ok(existsSync(join(mediaDir, "cloud-image-tasks", "aitask_123.source.png")));
  assert.equal(readFileSync(join(mediaDir, "cloud-image-tasks", "aitask_123.source.png")).length, 4);

  const none = await media.resolveSourceMediaList([]);
  assert.equal(none.outcome, "media_none_supplied");

  const valid = await media.resolveSourceMediaList(["data:image/png;base64,iVBORw0KGgo="]);
  assert.equal(valid.outcome, "media_prepared");
  assert.equal(valid.items.length, 1);
  assert.equal(valid.items[0].mimeType, "image/png");
});

test("A5 job-runner GRAFCET S0-S7: S2 hold -> S3 -> S4 -> S5 -> S6 atomic commit", async () => {
  const db = makeTinyTaskDb();
  const taskStore = makeFakeTaskStore(db);
  const events = [];
  const ledger = {
    isEnforced: () => true,
    spendForFeature: ({ userId, featureKey, referenceId }) => {
      events.push(["hold", userId, featureKey, referenceId]);
      return { charged: 10, balance_after: 40, tx: { id: "tx_1" } };
    },
    refundFeature: ({ referenceId }) => {
      events.push(["refund", referenceId]);
      return { refunded: true, amount: 10 };
    },
    recordUsageCostStart: ({ referenceId }) => events.push(["cost_start", referenceId]),
    finalizeUsageCost: ({ referenceId, status, pointsRefunded }) =>
      events.push(["cost_end", referenceId, status, pointsRefunded]),
  };

  const plugin = {
    name: "txt2img",
    featureKey: "ai_txt2img",
    prepareMedia: async () => ({ prepared: true }),
    dispatch: async ({ aiTaskId }) => ({
      outputPath: `/out/${aiTaskId}.png`,
      outputSha256: "abc123",
      modelId: "sdxl-txt2img-colab",
      receipt: { compute_units: 1.2 },
    }),
    postProcess: async ({ dispatched }) => dispatched,
  };

  const res = await runGenerationJob(
    plugin,
    { prompt: "Modern room" },
    { user_id: "u1", charge_member_points: true },
    { aiTaskId: "aitask_ok", ledger, taskStore },
  );
  assert.equal(res.outcome, "pipeline_completed");
  assert.equal(res.state, GRAFCET_STATES.S6_COMMIT);
  assert.deepEqual(res.transitions, ["S0", "S1", "S2", "S3", "S4", "S5", "S6"]);
  assert.equal(res.refundResult, null);
  assert.equal(res.task.status, "completed");
  assert.deepEqual(events, [
    ["hold", "u1", "ai_txt2img", "aitask_ok"],
    ["cost_start", "aitask_ok"],
    ["cost_end", "aitask_ok", "completed", 0],
  ]);
});

test("A5 job-runner GRAFCET S0-S7: S4 & S5 failure after S2 hold triggers deterministic S7 atomic refund", async () => {
  const db = makeTinyTaskDb();
  const taskStore = makeFakeTaskStore(db);
  const events = [];
  const ledger = {
    isEnforced: () => true,
    spendForFeature: ({ referenceId }) => {
      events.push(["hold", referenceId]);
      return { charged: 10, balance_after: 40, tx: { id: "tx_2" } };
    },
    refundFeature: ({ referenceId }) => {
      events.push(["refund", referenceId]);
      return { refunded: true, amount: 10 };
    },
    recordUsageCostStart: ({ referenceId }) => events.push(["cost_start", referenceId]),
    finalizeUsageCost: ({ referenceId, status, pointsRefunded }) =>
      events.push(["cost_end", referenceId, status, pointsRefunded]),
  };

  const s4FailPlugin = {
    name: "pano360_cubemap",
    featureKey: "ai_panorama_360",
    dispatch: async () => {
      throw Object.assign(new Error("stage1 timeout"), { code: "VIDEOMCP_TIMEOUT" });
    },
  };
  const r1 = await runGenerationJob(
    s4FailPlugin,
    { prompt: "Pano" },
    { user_id: "u1", charge_member_points: true },
    { aiTaskId: "aitask_s4fail", ledger, taskStore },
  );
  assert.equal(r1.outcome, "pipeline_failed");
  assert.equal(r1.state, GRAFCET_STATES.S7_REFUND);
  assert.deepEqual(r1.transitions, ["S0", "S1", "S2", "S3", "S4", "S7"]);
  assert.equal(r1.refundResult.refunded, true);
  assert.equal(r1.task.status, "failed");
  assert.equal(JSON.parse(r1.task.provider_metadata).error_code, "VIDEOMCP_TIMEOUT");

  const s5FailPlugin = {
    name: "floorplan_lock",
    featureKey: "ai_img2img",
    dispatch: async () => ({ renderedPath: join(scratchRoot, "never.png") }),
    postProcess: async () => {
      throw Object.assign(new Error("Lock failed"), { code: "FLOORPLAN_LOCK_HARD_GATE_FAILED" });
    },
  };
  const r2 = await runGenerationJob(
    s5FailPlugin,
    { prompt: "Floorplan" },
    { user_id: "u1", charge_member_points: true },
    { aiTaskId: "aitask_s5fail", ledger, taskStore },
  );
  assert.equal(r2.outcome, "pipeline_failed");
  assert.equal(r2.state, GRAFCET_STATES.S7_REFUND);
  assert.deepEqual(r2.transitions, ["S0", "S1", "S2", "S3", "S4", "S5", "S7"]);
  assert.equal(r2.refundResult.refunded, true);
  assert.equal(events.filter((e) => e[0] === "refund").length, 2);

  // S1 failure before S2 hold never charges or refunds
  await assert.rejects(
    () => runGenerationJob(s4FailPlugin, { prompt: "" }, { user_id: "u1", charge_member_points: true }, { aiTaskId: "aitask_s1", ledger, taskStore }),
    (err) => err.code === "AI_PROMPT_REQUIRED",
  );
  assert.equal(events.filter((e) => e[0] === "hold").length, 2);
});
