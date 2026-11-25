// Renders the AdminOutputs inbox row body (the "email" a click expands) with real-shaped vgpumcp metadata.
// Regression for the blank-screen-on-click bug: gpu_hardware from vgpumcp is an object ({ devices: [...] },
// vgpumcp src/colab/exec.ts parseGpuIdentity), and rendering an object as a React child unmounts the whole app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
// Bundle lives under the repo's node_modules/.cache so bare imports (react, react-dom) resolve to the repo copies.
const scratch = join(repoRoot, "node_modules", ".cache", `admin-outputs-ui-${process.pid}-${Date.now()}`);

async function loadPage() {
  mkdirSync(scratch, { recursive: true, mode: 0o700 });
  const outfile = join(scratch, "admin-outputs.bundle.mjs");
  await build({
    entryPoints: [join(repoRoot, "src/pages/AdminOutputs.jsx")],
    bundle: true,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    outfile,
    alias: { "@": join(repoRoot, "src") },
    // One shared React instance between the bundle and react-dom/server (hooks break with two copies).
    external: ["react", "react/*", "react-dom", "react-dom/*", "react-router-dom"],
    loader: { ".js": "jsx" },
    define: { "import.meta.env": "{}" },
    logLevel: "silent",
  });
  // Minimal browser globals the page's module graph touches at import time (no DOM rendering needed for SSR markup).
  globalThis.window ??= globalThis;
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const page = await import(pathToFileURL(outfile).href);
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  return { page, React, renderToStaticMarkup };
}

const realShapedItem = {
  kind: "image_task",
  id: "aitask_real",
  feature_key: "ai_txt2img",
  purpose: "stylematch_design_recommendation_draft",
  status: "completed",
  status_group: "completed",
  created_at: "2026-11-24T01:00:00.000Z",
  completed_at: "2026-11-24T01:02:00.000Z",
  duration_seconds: 120,
  member: { user_id: "u1", email: "m@example.com", name: "王小明" },
  case_code: "SM-2026-0001",
  project_id: null,
  provider: {
    provider_id: "vgpumcp",
    model_id: "txt2img-sdxl-colab",
    backend: "vgpumcp-txt2img",
    job_id: "job_1",
    account_label: "kinmencabin",
    supplied_accounts: ["kinmencabin", "braworm"],
    actual_shape: "L4",
    gpu_hardware: { devices: [{ name: "NVIDIA L4", vram_total_mib: 23034, driver_version: "550.54.15" }] },
    shape_attempts: ["L4"],
  },
  points_charged: 10,
  points_refunded: 0,
  prompt_summary: "Warm japandi living room",
  style: { primary: "japandi" },
  error: null,
  width: 1024,
  height: 1024,
  output_sha256: "a".repeat(64),
  source_media_count: 0,
  image_url: "/api/v1/admin/outputs/image_task/aitask_real/image",
  before_image_url: null,
};

test("AdminOutputs expanded body renders real-shaped vgpumcp metadata (object gpu_hardware, object style) without throwing", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const html = renderToStaticMarkup(React.createElement(page.MessageBody, { item: realShapedItem, defaultShowDetails: true }));
  assert.match(html, /NVIDIA L4/);
  assert.match(html, /23034 MiB/);
  assert.match(html, /kinmencabin/);
  assert.match(html, /收折詳細資訊/);
  assert.doesNotMatch(html, /\[object Object\]/);
});

test("AdminOutputs expanded body renders ComfyUI parity metadata and Before/After panels cleanly", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const parityItem = {
    ...realShapedItem,
    id: "aitask_parity",
    feature_key: "ai_img2img",
    before_image_url: "/api/v1/admin/outputs/image_task/aitask_parity/before",
    source_media_count: 1,
    width: 1280,
    height: 768,
    provider: {
      ...realShapedItem.provider,
      model_id: "sdxl-inpaint-colab",
      backend: "sdxl-inpaint-colab",
      orig_comfy_parity: true,
      checkpoint: "sd_xl_base_1.0.safetensors",
      sampler_name: "dpmpp_2m",
      scheduler: "karras",
      steps: 28,
      cfg: 6.5,
      denoise: 0.72,
      grow_mask_by: 12,
      inpaint_mode: "latent_noise_mask",
    },
  };
  const html = renderToStaticMarkup(React.createElement(page.MessageBody, { item: parityItem, defaultShowDetails: true }));
  assert.match(html, /sd_xl_base_1\.0\.safetensors/);
  assert.match(html, /origin\/main \(d162676\)/);
  assert.match(html, /dpmpp_2m \/ karras/);
  assert.match(html, /steps 28 · cfg 6\.5 · denoise 0\.72 · grow_mask_by 12 · inpaint_mode latent_noise_mask/);
  assert.match(html, /原始照片（Before）/);
  assert.match(html, /產出（After）/);
  assert.doesNotMatch(html, /\[object Object\]/);

  const rowHtml = renderToStaticMarkup(React.createElement(page.InboxRow, {
    item: { ...parityItem, thumb_url: "/api/v1/admin/outputs/image_task/aitask_parity/thumb" },
    expanded: false,
    read: false,
    onToggle: () => {},
  }));
  assert.match(rowHtml, /王小明/);
  assert.doesNotMatch(rowHtml, /\[object Object\]/);

  assert.equal(page.featureLabel({ output_type: "floorplan_topdown", purpose: "stylematch_floorplan_topdown" }), "平面圖（正俯視）");
  assert.equal(page.featureLabel({ output_type: "floorplan_birdseye", purpose: "stylematch_floorplan_birdseye" }), "平面圖（鳥瞰）");
  assert.equal(page.featureLabel({ output_type: "floorplan_room_view", purpose: "stylematch_floorplan_room_view" }), "平面圖（視角）");
  assert.equal(page.featureLabel({ purpose: "stylematch_floorplan_region_redraw" }), "平面圖");
});

test("AdminOutputs collapses technical metadata by default while keeping error banner visible", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const failedItem = {
    ...realShapedItem,
    id: "aitask_failed",
    status: "failed",
    status_group: "failed",
    image_url: null,
    error: "VGPU_TIMEOUT: generation timed out",
    provider: { ...realShapedItem.provider, error_code: "VGPU_TIMEOUT" },
  };
  const html = renderToStaticMarkup(React.createElement(page.MessageBody, { item: failedItem }));
  assert.match(html, /展開詳細資訊/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /VGPU_TIMEOUT: generation timed out/);
  assert.doesNotMatch(html, /<dl/);
  assert.doesNotMatch(html, /NVIDIA L4/);
  assert.doesNotMatch(html, /Warm japandi living room/);
});

test("AdminOutputs renders Prev/Next navigation buttons, position indicator, and load-more boundary state", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const midHtml = renderToStaticMarkup(React.createElement(page.MessageBody, {
    item: realShapedItem,
    index: 2,
    totalCount: 50,
    onPrev: () => {},
    onNext: () => {},
  }));
  assert.match(midHtml, /第 3 \/ 50 則/);
  assert.match(midHtml, /上一則/);
  assert.match(midHtml, /下一則/);

  const firstHtml = renderToStaticMarkup(React.createElement(page.MessageBody, {
    item: realShapedItem,
    index: 0,
    totalCount: 2,
    onPrev: () => {},
    onNext: () => {},
  }));
  assert.match(firstHtml, /disabled="" aria-label="上一則"/);

  const lastHtml = renderToStaticMarkup(React.createElement(page.MessageBody, {
    item: realShapedItem,
    index: 1,
    totalCount: 2,
    onPrev: () => {},
    onNext: () => {},
    hasMore: true,
    onLoadMore: () => {},
  }));
  assert.match(lastHtml, /disabled="" aria-label="下一則"/);
  assert.match(lastHtml, /載入更多/);
});

test("AdminOutputs renders 360 interactive panorama viewer and mode switch for equirectangular/panorama items", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const panoItem = {
    ...realShapedItem,
    id: "aitask_pano",
    feature_key: "ai_panorama_360",
    output_type: "equirectangular_2_1",
    before_image_url: "/api/v1/admin/outputs/image_task/aitask_pano/before",
    image_url: "/api/v1/admin/outputs/image_task/aitask_pano/image",
    width: 2048,
    height: 1024,
  };
  assert.equal(page.isPanorama360Item(panoItem), true);
  assert.equal(page.isPanorama360Item({ feature_key: "ai_img2img", output_type: "equirectangular_2_1" }), true);
  assert.equal(page.isPanorama360Item(realShapedItem), false);

  const html = renderToStaticMarkup(React.createElement(page.MessageBody, { item: panoItem }));
  assert.match(html, /360° 互動環景/);
  assert.match(html, /Before \/ After 平面圖/);
  assert.match(html, /開新分頁看原圖/);
  assert.match(html, /data-testid="admin-panorama-360-viewer"/);
  assert.match(html, /<canvas/);
  assert.match(html, /自動旋轉/);
  assert.match(html, /重設視角/);
  assert.doesNotMatch(html, /\[object Object\]/);
});

test("AdminOutputs defaults filter to completed and renders 已退點 badge and render diagnostics cleanly", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  assert.equal(page.DEFAULT_ADMIN_OUTPUTS_FILTERS.status, "completed");

  const refundedFailItem = {
    ...realShapedItem,
    id: "aitask_refunded",
    status: "failed",
    status_group: "failed",
    error: "VGPU_TIMEOUT",
    points_charged: 10,
    points_refunded: true,
    points_refunded_amount: 10,
    points_net: 0,
    render_job_id: "rnd_paired_1",
    render_status: "unknown",
    render_diagnostics: { render_id: "rnd_paired_1", status: "unknown", receipt_code: "UNDECIDED_TIMEOUT" },
  };
  const refundedRowHtml = renderToStaticMarkup(React.createElement(page.InboxRow, {
    item: refundedFailItem,
    expanded: false,
    read: false,
    onToggle: () => {},
  }));
  assert.match(refundedRowHtml, /已退點/);
  assert.match(refundedRowHtml, /line-through/);
  assert.match(refundedRowHtml, /10 點/);
  assert.doesNotMatch(refundedRowHtml, /\[object Object\]/);

  const nonRefundedRowHtml = renderToStaticMarkup(React.createElement(page.InboxRow, {
    item: { ...refundedFailItem, id: "aitask_charged", points_refunded: false, points_refunded_amount: 0, points_net: 10 },
    expanded: false,
    read: false,
    onToggle: () => {},
  }));
  assert.doesNotMatch(nonRefundedRowHtml, /已退點/);

  const detailHtml = renderToStaticMarkup(React.createElement(page.MessageBody, { item: refundedFailItem, defaultShowDetails: true }));
  assert.match(detailHtml, /扣 10 點，已退 10 點（實扣 0 點）/);
  assert.match(detailHtml, /rnd_paired_1/);
  assert.match(detailHtml, /UNDECIDED_TIMEOUT/);
  assert.doesNotMatch(detailHtml, /\[object Object\]/);
});
