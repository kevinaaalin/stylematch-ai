---
slug: architecture_idef0-modularization
status: planned
auto_generated: true
derived_from: ["proposal.md", "design.md", "tasks.md", ".state.json", "idef0.json", "grafcet.json"]
created: 2026-11-25
updated: 2026-11-25
lang: zh-hant
translated_from: en
source_mtime: 1795628486538
translated_at: 2026-11-25T17:42:01.519Z
---

# 提案：architecture_idef0-modularization

_語言：**zh-hant** · [en](./README.en.md)_

> 此為 `architecture_idef0-modularization` 主題的自動生成索引。請編輯來源檔案，此 README 會自動鏡像同步，請勿直接手動修改。

## 狀態

**Planned（已規劃）** · 3 筆歷史紀錄 · 最近推進 2026-11-25（mode `promote` 自 designed 推進）

## 來源文件

- [`proposal.md`](./proposal.md) — 背景與目標 · 修改於 2026-11-25
- [`design.md`](./design.md) — 架構與設計決策 · 修改於 2026-11-25
- [`tasks.md`](./tasks.md) — 任務清單 · 0/21 完成 (0%) · 修改於 2026-11-25
- [`idef0.json`](./idef0.json) + [idef0.A0.svg](./idef0.A0.svg), [idef0.A4.svg](./idef0.A4.svg), [idef0.A5.svg](./idef0.A5.svg) — 正式 IDEF0 功能分解圖
- [`grafcet.json`](./grafcet.json) + [grafcet.S4.svg](./grafcet.S4.svg), [grafcet.S5.svg](./grafcet.S5.svg), [grafcet.svg](./grafcet.svg) — 正式 GRAFCET 執行期狀態機
- `.state.json` — 生命週期狀態機

## 背景摘要

歷經超過 72 小時的快速功能疊加與被動熱修後，`/home/pkcs12/products/twcid/stylematchai` 後端因結構高度耦合產生反覆回歸（whack-a-mole）：修正單一 AI 生成路徑或 warm-VM 行為時，會無意破壞或漂移相鄰路徑。

現有代碼庫實測結構證據：
- **後端巨石檔（`local-api/server.mjs`，8,213 行）**：混雜 HTTP 路由、CORS/身分驗證/OIDC/Google 登入、點數帳本串接、媒體/PDF/WebDAV 處理、5 種 AI 生成模式（僅 `createImageTask` 即佔第 3251–4658 行、單一函式 1,407 行）、360° 立方體極區全景編排（`runPano360CubemapPolesPipeline`，第 2863–3057 行）、平面圖 1:1 物件鎖定測試、StyleTest 背景寄送、提案快照及跨 40+ 張 SQLite 資料表的 iSAFE R5.2/R9 治理端點。
- **兩套重複且不相容的 VGPU 客戶端（合計 3,839 行）**：`local-api/videomcp-adapter.mjs`（2,154 行，stdio `vgpumcp-client` + WebDAV `dav.sock` + SQLite `stylematch_video_render_jobs`）與 `local-api/vgpumcp-txt2img-provider.mjs`（1,685 行，Node HTTPS / Bun service runner + 記憶體 `tokenCache`），導致實際線上事故：
  1. **`AdminOutputs` 雙表重複列**：`server.mjs` 寫入 `ai_image_tasks` 而 `videomcp-adapter.mjs` 寫入 `stylematch_video_render_jobs`（單筆 360° 立方體任務最多多出 3 筆 `stage1`/`zenith`/`nadir` 列），迫使 `local-api/admin-outputs.mjs:298-456` 維護 160 行的啟發式合併去重器（`mergeTasksAndRenders`）。
  2. **`warm-renew` 與 adapter 不一致**：`local-api/server.mjs:1021-1027` 僅將 `createWarmManager` 綁定於 `vgpuTxt2ImgProvider`，而 `videomcp-adapter.mjs:1885-1896` 另行透過 stdio 實作僅取 `accountList[0]` 的 `warmRenew()`。
  3. **`token_near_expiry` 緩衝期分歧**：`vgpumcp` 強制執行 `600s` warm 關機安全邊界；`vgpumcp-txt2img-provider.mjs:35-36` 設定 `DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS = 900`（15 分鐘）與 `WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS = 1500`（25 分鐘），而 `videomcp-adapter.mjs` 僅被動依賴 `vgpumcp-client` 啟動刷新，缺乏統一 OAuth token pool。
  4. **複製貼上導致的 `runPoleRender` / `render` 參數漂移**：`sdxl_inpaint` 拒絕 `render.width`/`render.height`（`VMCP_RENDER_PARAM_OUT_OF_RANGE`，見 `local-api/comfy-parity.mjs:266` 及 `local-api/server.mjs:2985-2995`、`3855`、`4290`），而 `sdxl_img2img` 卻必須傳入，多處內聯 `createPayload` 重複出錯。
- **前端巨石檔排入 Phase 2**：`src/pages/AIGenerate.jsx`（2,022 行）、`src/pages/AdminPoints.jsx`（1,311 行）與 `src/pages/AdminOutputs.jsx`（926 行）於 Phase 1 穩定後端契約後進行拆解。

[完整提案 →](./proposal.md)

## 最近活動

- 2026-11-25: `promote` designed → planned — 完成 Strangler-Fig Slices 0-4 `tasks.md` 與 `handoff.md`，通過全部 12 項 software 產物預檢
- 2026-11-25: `promote` proposed → designed — 完成 IDEF0（A0/A4/A5）、GRAFCET（S0-S7/G4/G5）、`design.md`、`errors.md`、`sequence`、`data-schema`、`test-vectors`、`observability` 與 SVG 繪製
- 2026-11-25: `new` (initial) → proposed — 透過 `plan-init.ts` 建立初始規格包

## Code map

| Activity | Title | Kind | Module | Responsibility | Exports | Key symbols |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Authorize Request Principal | facade | `local-api/modules/auth/auth-facade.mjs` | Facade for member authentication, Google/OIDC token verification, and ABAC case authorization. | `getAuthUser`, `assertAdminUser`, `assertCaseAuthorization`, `requireVerifiedMember` |  |
| A1 | Authorize Request Principal | leaf | `local-api/modules/auth/identity-service.mjs` | Credential hashing, JWT signing, Google ID token exchange, and phone/LINE identity binding. | `completeGoogleSignIn`, `verifyUserToken`, `signUserToken` |  |
| A2 | Settle Points Ledger | facade | `local-api/modules/ledger/ledger-facade.mjs` | Domain facade preserving points-ledger.mjs wallet and point_grant_expiries invariants. | `holdFeaturePoints`, `commitFeatureUsage`, `refundHeldPoints`, `getWalletSummary` |  |
| A2 | Settle Points Ledger | leaf | `local-api/modules/ledger/billing-settlement.mjs` | Atomic BEGIN IMMEDIATE spend/refund transactions and usage_cost_records finalization. | `spendForFeature`, `refundFeature`, `recordUsageCostStart`, `finalizeUsageCost` |  |
| A3 | Ingest Design Media | facade | `local-api/modules/media/media-facade.mjs` | Facade for source media validation, PDF-to-PNG rasterization, and before-image persistence. | `resolveSourceMediaEntry`, `persistTaskBeforeSource`, `normalizeReferenceCanvas` |  |
| A3 | Ingest Design Media | leaf | `local-api/modules/media/source-media-resolver.mjs` | Data URL / HTTP / local showcase image loading, MIME sniffing, and pdftoppm PDF conversion. | `resolveSourceMediaEntry`, `renderPdfFirstPageToPng` |  |
| A3 | Ingest Design Media | leaf | `local-api/modules/media/canvas-normalizer.mjs` | EXIF auto-orient stripping, SDXL 64px canvas bounds, and equirectangular 2:1 projection helpers. | `normalizedCanvas`, `ensurePanorama2to1Png`, `compositeKnownPixelsOnEquirectangular` |  |
| A4 | Orchestrate Compute Gateway | facade | `local-api/modules/vgpu-gateway/index.mjs` | Single unified VGPU gateway facade replacing duplicated videomcp-adapter and vgpumcp-txt2img-provider. | `createVgpuGateway`, `executeComputeJob`, `warmRenew`, `warmStop`, `health` |  |
| A41 | Manage Account Token Pool | leaf | `local-api/modules/vgpu-gateway/account-token-pool.mjs` | Single OAuth refresh pool, miatlab.api blocklist, and up-to-16-account unpinned group selector. | `createAccountTokenPool`, `selectJobAccounts`, `resolveCanonicalAccountId` |  |
| A42 | Execute Unified Compute Transport | leaf | `local-api/modules/vgpu-gateway/unified-transport.mjs` | Unified MCP/REST transport, WebDAV dav.sock staging, polling loop, and pre-S1 startup failover. | `createUnifiedTransport`, `submitAndPollJob`, `stageWebDavAsset` |  |
| A43 | Govern Warm Lease Lifecycle | leaf | `local-api/modules/vgpu-gateway/warm-lease-manager.mjs` | Dynamic 3600s-14400s TTL evaluation, 25m renew timer, and manual/auto warmStop orchestration. | `createWarmLeaseManager`, `createSiteTrafficTracker`, `computeDynamicWarmTimeout` |  |
| A44 | Normalize Compute Spend Receipts | leaf | `local-api/modules/vgpu-gateway/receipt-normalizer.mjs` | Canonical receipt normalization, indeterminate outcome detection, and user-safe error mapping. | `normalizeComputeReceipt`, `interpretJobStatus`, `formatGatewayError` |  |
| A5 | Execute Generation Pipelines | facade | `local-api/modules/pipelines/job-runner.mjs` | Unified GRAFCET S0-S7 job orchestrator binding auth, ledger hold/refund, media prep, gateway dispatch, and pipeline plugins. | `runGenerationJob`, `registerPipeline`, `refreshTaskStatus` |  |
| A51 | Run Text Generation Pipeline | leaf | `local-api/modules/pipelines/txt2img-pipeline.mjs` | Text-to-image prompt hydration, SDXL parity params, and single-pass execution. | `txt2imgPipeline` |  |
| A52 | Run Image Restyle Pipeline | leaf | `local-api/modules/pipelines/img2img-pipeline.mjs` | IMG2IMG restyle/IP-Adapter payload assembly, render.width/height injection, and fallback handling. | `img2imgPipeline` |  |
| A53 | Run Masked Inpaint Pipeline | leaf | `local-api/modules/pipelines/inpaint-pipeline.mjs` | Masked inpaint spec builder enforcing grow_mask_by, inpaint_mode, and no render dimensions. | `inpaintPipeline` |  |
| A54 | Enforce Floorplan Object Lock | leaf | `local-api/modules/pipelines/floorplan-lock-pipeline.mjs` | Floorplan topdown/cutaway pipeline wrapping floorplan-object-lock-harness.mjs and Gemini/Vertex fallback. | `floorplanLockPipeline` |  |
| A55 | Compose Polar Panorama Cubemap | leaf | `local-api/modules/pipelines/pano360-cubemap-pipeline.mjs` | 3-stage 360 cubemap polar panorama pipeline and direction completion lineage verification. | `pano360CubemapPipeline` |  |
| A56 | Deliver Style Test Proposals | leaf | `local-api/modules/pipelines/style-test-proposal-pipeline.mjs` | Background StyleTest delivery queue, lead consent hygiene, and proposal snapshot orchestration. | `styleTestProposalPipeline` |  |
| A6 | Index Customer Output Views | facade | `local-api/modules/outputs/outputs-facade.mjs` | Facade for customer generation history, download entitlements, and admin output list/thumbnail endpoints. | `createOutputsService`, `listAdminOutputs`, `readOutputAsset`, `getDownloadEntitlement` |  |
| A6 | Index Customer Output Views | leaf | `local-api/modules/outputs/task-projection-store.mjs` | Single-table ai_image_tasks projection with nested stage_renders telemetry and WebP thumbnail cache. | `serializeOutputRow`, `warmOutputThumbs`, `listMemberGenerations` |  |

來源基準：[`idef0.json`](./idef0.json) `modules[]` / `codeMap`。

<!-- AUTO-GENERATED by plan-builder MCP plan_sync · 2026-11-25T17:41:26Z · do not edit this file. -->