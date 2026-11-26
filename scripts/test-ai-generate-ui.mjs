import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

import {
  buildDefaultTrialPrompt,
  buildPanoramaOrImageTaskPayload,
  buildResolvedPrompt,
  buildTxt2ImgTaskPayload,
  collectProjectMedia,
  mergeTrialHistory,
  panoramaCaptureDirections,
  resolveAiModeSummary,
  updateTrialHistoryStatus,
} from "../src/components/ai-generate/aiGeneratePresets.js";
import {
  fillEmptyPanoramaDirections,
  getDirectionCompletionDisableReasons,
  getPanoramaGenerateDisableReasons,
  getUniqueSpacePhotoUrls,
} from "../src/lib/panoramaFormHelpers.js";
import {
  classifyImageTaskOutcome,
  validatePanoramaOrProjectGeneration,
} from "../src/hooks/ai-generate/useGenerationPolling.js";
import {
  classifyTrialPollTerminal,
  shouldRetryTxt2ImgPollError,
} from "../src/hooks/ai-generate/useTrialRenderWorkflow.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const scratch = join(repoRoot, "node_modules", ".cache", `ai-generate-ui-${process.pid}-${Date.now()}`);

const originalWindow = globalThis.window;
const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  globalThis.window = originalWindow;
  globalThis.localStorage = originalLocalStorage;
});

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
    external: ["react", "react/*", "react-dom", "react-dom/*", "react-router-dom"],
    loader: { ".js": "jsx" },
    define: { "import.meta.env": JSON.stringify({ BASE_URL: "/" }) },
    logLevel: "silent",
  });
  globalThis.window ??= globalThis;
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const mod = await import(pathToFileURL(outfile).href);
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { MemoryRouter } = await import("react-router-dom");
  return { mod, React, renderToStaticMarkup, MemoryRouter };
}

function assertIconOnlyControl(html, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(
    new RegExp(`<(button|a)\\b[^>]*aria-label="${escaped}"[^>]*>([\\s\\S]*?)</\\1>`),
  );
  assert.ok(match, `Expected control with aria-label="${label}"`);
  const controlHtml = match[0];
  assert.doesNotMatch(controlHtml, /\btitle="/, `Control "${label}" must not emit native title attribute`);
  assert.match(controlHtml, /<svg\b/, `Control "${label}" must render an icon SVG`);
  const inner = controlHtml.replace(/^<(?:button|a)\b[^>]*>/, "").replace(/<\/(?:button|a)>$/, "");
  const withoutSvg = inner.replace(/<svg\b[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "").trim();
  assert.equal(withoutSvg, "", `Control "${label}" must not render visible text next to its icon (got "${withoutSvg}")`);
}

function assertPureTextButton(html, text) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(new RegExp(`<button\\b[^>]*>\\s*${escaped}\\s*</button>`));
  assert.ok(match, `Expected pure-text button "${text}"`);
  assert.doesNotMatch(match[0], /<svg\b/, `Pure-text button "${text}" must remain icon-free`);
}

test("aiGeneratePresets covers all 5 AI modes, prompt builder, PDF floorplan guard, and payloads", () => {
  assert.equal(resolveAiModeSummary({ mode: "image", inputType: "無圖片，純文字生成" }).id, "txt2img");
  assert.equal(resolveAiModeSummary({ mode: "image", inputType: "空間實景照片", stagingActive: false }).id, "img2img");
  assert.equal(resolveAiModeSummary({ mode: "image", inputType: "空間實景照片", stagingActive: true }).id, "inpaint");
  assert.equal(resolveAiModeSummary({ mode: "image", inputType: "平面配置圖" }).id, "floorplan");
  assert.equal(resolveAiModeSummary({ mode: "panorama", inputType: "空間實景照片" }).id, "panorama");

  const prompt = buildResolvedPrompt({
    trialPrompt: buildDefaultTrialPrompt("現代極簡", "客廳"),
    style: "現代極簡",
    space: "客廳",
    requirements: "保留窗邊臥榻",
    lighting: "自然光",
    material: "自然木質",
    colorPalette: "米白與暖灰",
  });
  assert.match(prompt, /現代極簡風格客廳/);
  assert.match(prompt, /需求：保留窗邊臥榻/);
  assert.match(prompt, /照明：自然光/);
  assert.match(prompt, /材質：自然木質/);
  assert.match(prompt, /色系：米白與暖灰/);

  const mediaWithPdf = collectProjectMedia(
    {
      proposal_media: {
        space_photos: {
          living_room: ["https://cdn.example/lr1.jpg"],
          floor_plan: ["data:application/pdf;base64,JVBERi0="],
        },
      },
    },
    "客廳",
    ["https://cdn.example/ref1.jpg"],
  );
  assert.equal(mediaWithPdf.excludedPdfFloorPlan, true);
  assert.equal(mediaWithPdf.floorPlan, "");
  assert.deepEqual(mediaWithPdf.all, ["https://cdn.example/lr1.jpg", "https://cdn.example/ref1.jpg"]);

  const txtPayload = buildTxt2ImgTaskPayload({
    resolvedPrompt: "北歐客廳",
    trialNegativePrompt: "",
    style: "北歐簡約",
    space: "客廳",
    selectedProject: { project_id: "p1", case_code: "C001" },
    projectId: "p1",
  });
  assert.equal(txtPayload.width, 1024);
  assert.equal(txtPayload.height, 1024);
  assert.equal(txtPayload.source_media_count, 0);
  assert.equal(txtPayload.operation.input_type, "無圖片，純文字生成");

  const panoPayload = buildPanoramaOrImageTaskPayload({
    mode: "panorama",
    completeDirections: true,
    space: "客餐廳（開放式）",
    style: "現代極簡",
    roomSize: { length: "6.0", width: "4.2", clearHeight: "2.8" },
    heightNotes: "FH 280 cm",
    viewpoint: "空間中央",
    inputType: "空間實景照片",
    creativeMode: "維持格局與主要物件",
    lighting: "自然光",
    material: "自然木質",
    colorPalette: "米白與暖灰",
    requirements: "動線流暢",
    selectedProject: { project_id: "p1", case_code: "C001" },
    projectId: "p1",
    panoramaSources: { front: "https://cdn.example/f.jpg", right: "", back: "", left: "" },
    captureConfirmed: true,
  });
  assert.equal(panoPayload.width, 1536);
  assert.equal(panoPayload.height, 768);
  assert.equal(panoPayload.output_type, "equirectangular_2_1");
  assert.equal(panoPayload.source_content.panorama_capture.input_mode, "partial_direction_completion");
  assert.equal(panoPayload.source_content.panorama_capture.ordered_sources.length, 1);
});

test("panorama direction autofill, disable reasons, and trial history helpers behave deterministically", () => {
  const uniqueUrls = getUniqueSpacePhotoUrls(
    [{ url: "/a.jpg" }, { url: "/a.jpg" }, { url: "/b.jpg" }],
    "https://stylematch.local",
  );
  assert.deepEqual(uniqueUrls, ["https://stylematch.local/a.jpg", "https://stylematch.local/b.jpg"]);

  const filled = fillEmptyPanoramaDirections({
    currentSources: { front: "https://stylematch.local/a.jpg", right: "", back: "", left: "" },
    directions: panoramaCaptureDirections,
    candidateUrls: uniqueUrls,
  });
  assert.equal(filled.filledCount, 1);
  assert.equal(filled.nextSources.right, "https://stylematch.local/b.jpg");
  assert.equal(filled.nextSources.back, "");

  const completionReasons = getDirectionCompletionDisableReasons({
    busy: false,
    directionSetBusy: false,
    hasProject: true,
    hasAuthAccess: true,
    comfyuiOnline: false,
    hasAnySource: false,
    conceptProviderVerified: false,
    captureConfirmed: false,
  });
  assert.equal(completionReasons.length, 3);

  const panoReasons = getPanoramaGenerateDisableReasons({
    busy: false,
    directionSetBusy: false,
    hasProject: true,
    hasAuthAccess: true,
    comfyuiOnline: true,
    isPanoramaMode: true,
    filledCount: 4,
    hasDirectionSet: { task_id: "d1" },
    directionReviewed: false,
  });
  assert.deepEqual(panoReasons, ["請先完成方向圖審閱"]);

  const h1 = mergeTrialHistory([], { render_id: "r1", status: "running", prompt: "A" });
  const h2 = mergeTrialHistory(h1, { render_id: "r1", status: "queued", prompt: "A2" });
  assert.equal(h2.length, 1);
  const h3 = updateTrialHistoryStatus(h2, "r1", "completed");
  assert.equal(h3[0].status, "completed");
});

test("polling outcome classification, abort/retry transitions, and precondition validation work cleanly", () => {
  assert.deepEqual(classifyImageTaskOutcome({ status: "running" }), {
    terminal: false,
    status: "running",
    errorMessage: "",
  });
  assert.equal(classifyImageTaskOutcome({ status: "completed" }).terminal, true);
  const failedOutcome = classifyImageTaskOutcome({ status: "failed", error: "CUDA OOM" });
  assert.equal(failedOutcome.terminal, true);
  assert.equal(failedOutcome.errorMessage, "AI 圖片生成失敗，請稍後再試。");

  assert.equal(classifyTrialPollTerminal({ status: "low_change" }).terminal, true);
  assert.match(classifyTrialPollTerminal({ status: "low_change" }).errorMessage, /變化過小/);
  assert.equal(classifyTrialPollTerminal({ status: "running", final: false }).terminal, false);

  assert.deepEqual(shouldRetryTxt2ImgPollError({ status: 502 }, 1), { retry: true, message: "" });
  assert.equal(shouldRetryTxt2ImgPollError({ status: 502 }, 10).retry, false);
  assert.equal(shouldRetryTxt2ImgPollError(new Error("連線中斷"), 1).retry, false);

  const invalid = validatePanoramaOrProjectGeneration({
    mode: "panorama",
    completeDirections: false,
    isAuthenticated: true,
    selectedProject: { project_id: "p1" },
    panoramaSources: { front: "a", right: "b", back: "", left: "" },
  });
  assert.equal(invalid.ok, false);
  assert.match(invalid.errorMessage, /四方向參考圖/);
});

test("AIGenerate modular UI components enforce IconTooltipButton rules and preserve pure-text buttons", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const formMod = await loadComponent("src/components/ai-generate/GenerationModeForm.jsx", "gen-form.bundle.mjs");
  const wrapRouter = (el) => formMod.React.createElement(formMod.MemoryRouter, null, el);

  const imageFormHtml = formMod.renderToStaticMarkup(
    wrapRouter(
      formMod.React.createElement(formMod.mod.GenerationModeForm, {
        mode: "image",
        space: "客廳",
        style: "現代極簡",
        inputType: "空間實景照片",
        creativeMode: "維持格局與主要物件",
        lighting: "自然光",
        material: "不指定",
        colorPalette: "不指定",
        requirements: "保留動線",
        trialPrompt: "現代極簡客廳",
        sourceImage: "data:image/png;base64,AAA",
        stagingAvailable: true,
        stagingMode: false,
        isAuthenticated: true,
        pointsBalance: 120,
        pointsPricing: { ai_restyle: { cost: 10 }, ai_txt2img: { cost: 10 }, ai_staging: { cost: 10 } },
        roomSize: { length: "5.2", width: "4.0", clearHeight: "2.8" },
        importedMedia: { referenceImages: [], all: [], excludedPdfFloorPlan: false },
      }),
    ),
  );
  assertIconOnlyControl(imageFormHtml, "啟動空間創意彩現 (10 點)");
  assertPureTextButton(imageFormHtml, "載入範例客廳照片");
  assertPureTextButton(imageFormHtml, "無圖片，純文字生成");
  assertPureTextButton(imageFormHtml, "清除圖片");
  assertPureTextButton(imageFormHtml, "啟用擺設");
  assertPureTextButton(imageFormHtml, "重設建議");
  assert.match(imageFormHtml, /data-testid="floorplan-guardrail"/);

  const panoFormHtml = formMod.renderToStaticMarkup(
    wrapRouter(
      formMod.React.createElement(formMod.mod.GenerationModeForm, {
        mode: "panorama",
        space: "客廳",
        style: "現代極簡",
        inputType: "空間實景照片",
        creativeMode: "維持格局與主要物件",
        lighting: "自然光",
        material: "不指定",
        colorPalette: "不指定",
        requirements: "保留動線",
        isAuthenticated: true,
        pointsBalance: 120,
        panoramaStitchCost: 15,
        panoramaSources: { front: "", right: "", back: "", left: "" },
        filledPanoramaCount: 0,
        roomSize: { length: "5.2", width: "4.0", clearHeight: "2.8" },
        importedMedia: { referenceImages: [], all: [], excludedPdfFloorPlan: false },
        panoramaGenerateDisableReasons: ["請為前／右／後／左各選 1 張照片（目前 0/4）"],
        health: { comfyui: "online" },
      }),
    ),
  );
  assertIconOnlyControl(panoFormHtml, "產生 2:1 環景草案（15 點）");
  assertPureTextButton(panoFormHtml, "用此空間照片自動填入四方向");

  const previewMod = await loadComponent(
    "src/components/ai-generate/GenerationPreviewCanvas.jsx",
    "gen-preview.bundle.mjs",
  );
  const sampleHistory = [
    { render_id: "r_1", prompt: "現代極簡客廳", status: "completed", afterUrl: "https://cdn.example/after.png" },
    { render_id: "r_2", prompt: "北歐餐廳", status: "running" },
  ];

  const historyHtml = previewMod.renderToStaticMarkup(
    previewMod.React.createElement(
      previewMod.MemoryRouter,
      null,
      previewMod.React.createElement(previewMod.mod.GenerationPreviewCanvas, {
        mode: "image",
        rightView: "history",
        trialHistory: sampleHistory,
        currentTrialRender: sampleHistory[0],
      }),
    ),
  );
  assert.match(historyHtml, /彩現紀錄 \(2\)/);
  assertPureTextButton(historyHtml, "畫布");
  assertPureTextButton(historyHtml, "返回畫布");
  assertIconOnlyControl(historyHtml, "紀錄 (2)");

  const completedImageHtml = previewMod.renderToStaticMarkup(
    previewMod.React.createElement(
      previewMod.MemoryRouter,
      null,
      previewMod.React.createElement(previewMod.mod.GenerationPreviewCanvas, {
        mode: "image",
        rightView: "canvas",
        trialHistory: sampleHistory,
        selectedProject: { project_id: "proj_1" },
        currentTrialRender: {
          render_id: "r_1",
          status: "completed",
          beforeUrl: "https://cdn.example/before.png",
          afterUrl: "https://cdn.example/after.png",
        },
        task: { ai_task_id: "t_1", status: "completed" },
        entitlement: { download_unlocked: false },
      }),
    ),
  );
  assertIconOnlyControl(completedImageHtml, "下載彩現圖檔");
  assertIconOnlyControl(completedImageHtml, "儲存至專案");
  assertIconOnlyControl(completedImageHtml, "進入提案圖確認");

  const panoSettlementHtml = previewMod.renderToStaticMarkup(
    previewMod.React.createElement(
      previewMod.MemoryRouter,
      null,
      previewMod.React.createElement(previewMod.mod.GenerationPreviewCanvas, {
        mode: "panorama",
        space: "客廳",
        style: "現代極簡",
        selectedProject: { project_id: "proj_1" },
        task: { ai_task_id: "t_pano", status: "completed" },
        entitlement: { download_unlocked: false },
        paymentInfoOpen: true,
        isAuthenticated: true,
        panoramaStitchCost: 15,
      }),
    ),
  );
  assertIconOnlyControl(panoSettlementHtml, "付費後解鎖下載");
  assertIconOnlyControl(panoSettlementHtml, "付費下載說明");
  assertIconOnlyControl(panoSettlementHtml, "使用會員點數解鎖（15 點）");
  assertIconOnlyControl(panoSettlementHtml, "前往安全付款");
  assertIconOnlyControl(panoSettlementHtml, "沙盒／匯款測試解鎖");
  assertIconOnlyControl(panoSettlementHtml, "進入提案圖確認");
});
