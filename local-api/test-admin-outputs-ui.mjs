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

async function loadComponent(relPath, bundleName) {
  mkdirSync(scratch, { recursive: true, mode: 0o700 });
  const outfile = join(scratch, bundleName);
  await build({
    entryPoints: [join(repoRoot, relPath)],
    bundle: true,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    outfile,
    alias: { "@": join(repoRoot, "src") },
    // One shared React instance between the bundle and react-dom/server (hooks break with two copies).
    external: ["react", "react/*", "react-dom", "react-dom/*", "react-router-dom"],
    loader: { ".js": "jsx" },
    define: { "import.meta.env": JSON.stringify({ BASE_URL: "/" }) },
    logLevel: "silent",
  });
  // Minimal browser globals the page's module graph touches at import time (no DOM rendering needed for SSR markup).
  globalThis.window ??= globalThis;
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const mod = await import(pathToFileURL(outfile).href);
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  return { mod, page: mod, React, renderToStaticMarkup };
}

async function loadPage() {
  return loadComponent("src/pages/AdminOutputs.jsx", "admin-outputs.bundle.mjs");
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

function extractButtonByAriaLabel(html, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(new RegExp(`<button\\b[^>]*aria-label="${escaped}"[^>]*>([\\s\\S]*?)</button>`));
  assert.ok(match, `Expected button with aria-label="${label}"`);
  return match[0];
}

function assertIconOnlyButton(html, label) {
  const btnHtml = extractButtonByAriaLabel(html, label);
  assert.doesNotMatch(btnHtml, /\btitle="/, `Button "${label}" must not emit native title attribute`);
  assert.match(btnHtml, /<svg\b/, `Button "${label}" must render an icon SVG`);
  const inner = btnHtml.replace(/^<button\b[^>]*>/, "").replace(/<\/button>$/, "");
  const withoutSvg = inner.replace(/<svg\b[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "").trim();
  assert.equal(withoutSvg, "", `Button "${label}" must not render visible text next to its icon (got "${withoutSvg}")`);
}

test("AdminOutputs expanded body renders real-shaped vgpumcp metadata (object gpu_hardware, object style) without throwing", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const html = renderToStaticMarkup(React.createElement(page.MessageBody, { item: realShapedItem, defaultShowDetails: true }));
  assert.match(html, /NVIDIA L4/);
  assert.match(html, /23034 MiB/);
  assert.match(html, /kinmencabin/);
  assertIconOnlyButton(html, "收折詳細資訊");
  assertIconOnlyButton(html, "開新分頁看原圖");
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
  assertIconOnlyButton(html, "展開詳細資訊");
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
  assertIconOnlyButton(midHtml, "上一則");
  assertIconOnlyButton(midHtml, "下一則");

  const firstHtml = renderToStaticMarkup(React.createElement(page.MessageBody, {
    item: realShapedItem,
    index: 0,
    totalCount: 2,
    onPrev: () => {},
    onNext: () => {},
  }));
  assertIconOnlyButton(firstHtml, "上一則");
  assert.match(extractButtonByAriaLabel(firstHtml, "上一則"), /\bdisabled=""/);

  const lastHtml = renderToStaticMarkup(React.createElement(page.MessageBody, {
    item: realShapedItem,
    index: 1,
    totalCount: 2,
    onPrev: () => {},
    onNext: () => {},
    hasMore: true,
    onLoadMore: () => {},
  }));
  assertIconOnlyButton(lastHtml, "下一則");
  assert.match(extractButtonByAriaLabel(lastHtml, "下一則"), /\bdisabled=""/);
  assert.match(lastHtml, />載入更多<\/button>/);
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
  assertIconOnlyButton(html, "360° 環景檢視");
  assertIconOnlyButton(html, "平面檢視");
  assertIconOnlyButton(html, "開新分頁看原圖（Before）");
  assertIconOnlyButton(html, "開新分頁看原圖");
  assert.match(html, /data-testid="admin-panorama-360-viewer"/);
  assert.match(html, /<canvas/);
  assertIconOnlyButton(html, "放大");
  assertIconOnlyButton(html, "縮小");
  assertIconOnlyButton(html, "自動旋轉");
  assertIconOnlyButton(html, "重設視角");
  assertIconOnlyButton(html, "全螢幕");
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

test("useIsDesktop handles missing window/matchMedia safely and reads (min-width: 1024px)", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const prevMatchMedia = globalThis.window.matchMedia;
  const prevWindow = globalThis.window;
  const Probe = () => React.createElement("span", { "data-desktop": String(page.useIsDesktop()) });

  try {
    delete globalThis.window.matchMedia;
    assert.match(renderToStaticMarkup(React.createElement(Probe)), /data-desktop="false"/);

    globalThis.window.matchMedia = (query) => ({
      matches: query === "(min-width: 1024px)",
      addEventListener() {},
      removeEventListener() {},
    });
    assert.match(renderToStaticMarkup(React.createElement(Probe)), /data-desktop="true"/);

    globalThis.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    assert.match(renderToStaticMarkup(React.createElement(Probe)), /data-desktop="false"/);

    globalThis.window = undefined;
    assert.match(renderToStaticMarkup(React.createElement(Probe)), /data-desktop="false"/);
  } finally {
    globalThis.window = prevWindow;
    if (prevMatchMedia === undefined) delete globalThis.window.matchMedia;
    else globalThis.window.matchMedia = prevMatchMedia;
  }
});

test("AdminOutputsBrowser renders single pinned-top stage on desktop, none when collapsed, and inline accordion on mobile", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const panoItem = {
    ...realShapedItem,
    id: "aitask_pano_2",
    feature_key: "ai_panorama_360",
    output_type: "equirectangular_2_1",
    before_image_url: "/api/v1/admin/outputs/image_task/aitask_pano_2/before",
    image_url: "/api/v1/admin/outputs/image_task/aitask_pano_2/image",
  };
  const twoItems = [realShapedItem, panoItem];
  const countMatches = (html, pattern) => (html.match(pattern) || []).length;

  // 1) Desktop with active selection: pinned upper preview + independent scrollable list + single MessageBody + close button.
  const desktopOpenHtml = renderToStaticMarkup(React.createElement(page.AdminOutputsBrowser, {
    items: twoItems,
    expandedKey: "image_task:aitask_real",
    isDesktop: true,
    readKeys: new Set(["image_task:aitask_real"]),
  }));
  assert.match(desktopOpenHtml, /data-testid="admin-outputs-desktop-preview"/);
  assert.match(desktopOpenHtml, /data-testid="admin-outputs-desktop-list"/);
  assert.match(desktopOpenHtml, /overflow-y-auto/);
  assert.match(desktopOpenHtml, /data-testid="admin-outputs-close-preview"/);
  assertIconOnlyButton(desktopOpenHtml, "收合預覽");
  assertIconOnlyButton(desktopOpenHtml, "上一則");
  assertIconOnlyButton(desktopOpenHtml, "下一則");
  assert.match(desktopOpenHtml, /第 1 \/ 2 則/);
  assert.equal(countMatches(desktopOpenHtml, /data-testid="admin-outputs-desktop-preview"/g), 1);
  assert.equal(countMatches(desktopOpenHtml, /data-testid="admin-output-message-body"/g), 1);
  // Ensure the upper preview precedes the lower list and no MessageBody sits inside <ul>.
  const previewPos = desktopOpenHtml.indexOf('data-testid="admin-outputs-desktop-preview"');
  const listPos = desktopOpenHtml.indexOf('data-testid="admin-outputs-desktop-list"');
  const bodyPos = desktopOpenHtml.indexOf('data-testid="admin-output-message-body"');
  assert.ok(previewPos >= 0 && bodyPos > previewPos && listPos > bodyPos);
  assert.doesNotMatch(desktopOpenHtml.slice(listPos), /data-testid="admin-output-message-body"/);

  // 2) Desktop with panorama active: exactly ONE WebGL panorama viewer mounts.
  const desktopPanoHtml = renderToStaticMarkup(React.createElement(page.AdminOutputsBrowser, {
    items: twoItems,
    expandedKey: "image_task:aitask_pano_2",
    isDesktop: true,
  }));
  assert.equal(countMatches(desktopPanoHtml, /data-testid="admin-panorama-360-viewer"/g), 1);
  assert.equal(countMatches(desktopPanoHtml, /data-testid="admin-output-message-body"/g), 1);
  assert.match(desktopPanoHtml, /第 2 \/ 2 則/);

  // 3) Desktop with no selection (expandedKey === ""): no empty preview box, full-height list.
  const desktopClosedHtml = renderToStaticMarkup(React.createElement(page.AdminOutputsBrowser, {
    items: twoItems,
    expandedKey: "",
    isDesktop: true,
  }));
  assert.doesNotMatch(desktopClosedHtml, /data-testid="admin-outputs-desktop-preview"/);
  assert.doesNotMatch(desktopClosedHtml, /data-testid="admin-outputs-desktop-list"/);
  assert.match(desktopClosedHtml, /data-testid="admin-outputs-list"/);
  assert.equal(countMatches(desktopClosedHtml, /data-testid="admin-output-message-body"/g), 0);

  // 4) Mobile (< 1024px) fallback: no desktop preview stage; inline accordion renders inside the expanded row.
  const mobileOpenHtml = renderToStaticMarkup(React.createElement(page.AdminOutputsBrowser, {
    items: twoItems,
    expandedKey: "image_task:aitask_real",
    isDesktop: false,
  }));
  assert.doesNotMatch(mobileOpenHtml, /data-testid="admin-outputs-desktop-preview"/);
  assert.match(mobileOpenHtml, /data-testid="admin-outputs-list"/);
  assert.equal(countMatches(mobileOpenHtml, /data-testid="admin-output-message-body"/g), 1);
  const ulStart = mobileOpenHtml.indexOf("<ul");
  assert.ok(ulStart >= 0);
  assert.match(mobileOpenHtml.slice(ulStart), /data-testid="admin-output-message-body"/);
});

test("AdminOutputsFilterBar renders icon-only 搜尋 and 重新整理 buttons with aria-label and no visible text", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();
  const filterHtml = renderToStaticMarkup(React.createElement(page.AdminOutputsFilterBar, {
    filters: page.DEFAULT_ADMIN_OUTPUTS_FILTERS,
    loading: false,
    itemCount: 3,
    hasMore: false,
  }));
  assertIconOnlyButton(filterHtml, "搜尋");
  assertIconOnlyButton(filterHtml, "重新整理");
  assert.match(filterHtml, /已載入 3 筆/);
});

test("IconTooltipButton forwards full-width and flex-stretch layout classes onto disabled wrapper span", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { mod, React, renderToStaticMarkup } = await loadComponent("src/components/IconTooltipButton.jsx", "icon-tooltip-btn.bundle.mjs");
  const IconStub = () => React.createElement("svg", { "aria-hidden": "true" });

  const fullWidthHtml = renderToStaticMarkup(React.createElement(mod.IconTooltipButton, {
    label: "啟動空間創意彩現 (10 點)",
    disabled: true,
    className: "w-full bg-amber-600 text-white hover:bg-amber-700 font-semibold",
    icon: React.createElement(IconStub),
  }));
  assert.match(fullWidthHtml, /^<span class="inline-flex w-full"[^>]*><button\b/);
  assert.doesNotMatch(fullWidthHtml, /^<span class="[^"]*bg-amber-600/);
  assert.match(fullWidthHtml, /aria-label="啟動空間創意彩現 \(10 點\)"/);
  assert.match(fullWidthHtml, /\bdisabled=""/);
  assert.doesNotMatch(fullWidthHtml, /\btitle="/);

  const flexBlockHtml = renderToStaticMarkup(React.createElement(mod.IconTooltipButton, {
    label: "彈性寬度按鈕",
    disabled: true,
    className: "block sm:w-full flex-1 text-white",
    icon: React.createElement(IconStub),
  }));
  assert.match(flexBlockHtml, /^<span class="block sm:w-full flex-1"[^>]*><button\b/);
});

test("Home Hero primary CTA renders pure text 免費測出你的設計風格 without ArrowRight icon or IconTooltipButton", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { mod, React, renderToStaticMarkup } = await loadComponent("src/pages/Home.jsx", "home.bundle.mjs");
  const { MemoryRouter } = await import("react-router-dom");
  const html = renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(mod.default))
  );
  const heroEnd = html.indexOf("</section>");
  assert.ok(heroEnd > 0);
  const heroHtml = html.slice(0, heroEnd);
  const heroCtaMatch = heroHtml.match(/<a[^>]*href="\/StyleTest"[^>]*>([\s\S]*?)<\/a>/);
  assert.ok(heroCtaMatch, "Expected Hero CTA link to /StyleTest");
  const heroCtaInner = heroCtaMatch[1];
  assert.match(heroCtaInner, /<button[^>]*>免費測出你的設計風格<\/button>/);
  assert.doesNotMatch(heroCtaInner, /<svg\b/);
  assert.doesNotMatch(heroCtaInner, /aria-label="免費測出你的設計風格"/);
});

test("AdminOutputs & AdminPanorama360Viewer render pitch-lock pill only when viewer_constraints.pitch_locked is true", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { page, React, renderToStaticMarkup } = await loadPage();

  const lockedPanoItem = {
    ...realShapedItem,
    id: "aitask_pano_locked",
    feature_key: "ai_panorama_360",
    output_type: "equirectangular_2_1",
    pano360_stitch_mode: "pitch_locked_4dir",
    viewer_constraints: { pitch_locked: true, min_pitch_deg: -32, max_pitch_deg: 32 },
  };
  const lockedHtml = renderToStaticMarkup(React.createElement(page.MessageBody, { item: lockedPanoItem }));
  assert.match(lockedHtml, /data-testid="pano360-pitch-lock-pill"/);
  assert.match(lockedHtml, /真實視角鎖定 ±32°/);
  assert.match(lockedHtml, /aria-label="目前視角">54°</);

  const unlockedPanoItem = {
    ...realShapedItem,
    id: "aitask_pano_6dir",
    feature_key: "ai_panorama_360",
    output_type: "equirectangular_2_1",
    pano360_stitch_mode: "full_6dir_stitch",
    viewer_constraints: { pitch_locked: false, min_pitch_deg: -90, max_pitch_deg: 90 },
  };
  const unlockedHtml = renderToStaticMarkup(React.createElement(page.MessageBody, { item: unlockedPanoItem }));
  assert.doesNotMatch(unlockedHtml, /data-testid="pano360-pitch-lock-pill"/);
  assert.match(unlockedHtml, /aria-label="目前視角">75°</);
});
