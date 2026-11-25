---
slug: frontend_pages-modularization
status: planned
auto_generated: true
derived_from: ["proposal.md", "design.md", "tasks.md", ".state.json", "idef0.json", "grafcet.json"]
created: 2026-11-25
updated: 2026-11-25
lang: zh-hant
translated_from: en
source_mtime: 1795638242865
translated_at: 2026-11-25T20:24:36.968Z
---

# 提案：frontend_pages-modularization

_語言：**zh-hant** · [en](./README.en.md)_

> 此為 `frontend_pages-modularization` 主題的自動生成索引。請編輯來源檔案，此 README 會自動鏡像同步，請勿直接手動修改。

## 狀態

**Planned（已規劃）** · 3 筆歷史紀錄 · 最近推進 2026-11-25（mode `promote` 自 designed 推進）

## 來源文件

- [`proposal.md`](./proposal.md) — 背景與目標 · 修改於 2026-11-25
- [`design.md`](./design.md) — 架構與設計決策 · 修改於 2026-11-25
- [`tasks.md`](./tasks.md) — 任務清單 · 0/13 完成 (0%) · 修改於 2026-11-25
- [`idef0.json`](./idef0.json) + [idef0.A0.svg](./idef0.A0.svg), [idef0.A1.svg](./idef0.A1.svg), [idef0.A2.svg](./idef0.A2.svg), [idef0.A3.svg](./idef0.A3.svg), [idef0.A4.svg](./idef0.A4.svg) — 正式 IDEF0 功能分解圖
- [`grafcet.json`](./grafcet.json) + [grafcet.S2.svg](./grafcet.S2.svg), [grafcet.S3.svg](./grafcet.S3.svg), [grafcet.S4.svg](./grafcet.S4.svg), [grafcet.svg](./grafcet.svg) — 正式 GRAFCET 執行期狀態機
- `.state.json` — 生命週期狀態機

## 背景摘要

繼 Phase 1 後端模組化（`plans/architecture_idef0-modularization/`）之後，`/home/pkcs12/products/twcid/stylematchai` 中仍有三個前端頁面巨石檔高度耦合，將 API `fetch()` 呼叫、`localStorage` 持久化、輪詢／佇列狀態管理、純資料格式化與展示層 JSX 混雜在單一超大型檔案中：

現有代碼庫實測結構證據：
- **`src/pages/AIGenerate.jsx`（2,022 行）**：在單一 2,022 行元件中混雜跨 `/api/v1/ai/*` 與 `/api/v1/stylematch/videomcp/*` 的 12 處直接 `fetch()` 呼叫、雙分頁 `mode`（`image` 與 `panorama`）、5 種 AI 生成流程（`txt2img`、`img2img`、`inpaint`/`stagingMode`、`floorplan`、`panorama` 四方向補全與 360°）、`localStorage` 持久化（`stylematch_ai_current_task_v1`、`stylematch_trial_renders`）、遮罩覆蓋率檢核（`StagingMaskEditor`）、輪詢迴圈、會員點數解鎖、Stripe／沙盒結帳退回機制與專案媒體匯入。
- **`src/pages/AdminPoints.jsx`（1,311 行）**：在單一 1,311 行元件中混雜內聯 `UsageCostsTab`（218 行）與 `IpAuditTab`（240 行）子分頁、5 條管理端點載入器（`/api/v1/admin/members`、`/points/transactions`、`/usage-costs`、`/ip-audit`、`/point-grants/expiries`）、Email 快速儲值、內聯自訂增減點面板、會員等級／權限變更處理器與交易帳本表格。
- **`src/pages/AdminOutputs.jsx`（926 行）**：在單一 926 行頁面檔中混雜桌面／行動裝置 `useIsDesktop` hook、全域限流影像 Blob 佇列（`enqueueImageFetch`）、物件安全格式化器（`formatGpuHardware`、`toDisplayText`、`refundSummary`、`featureLabel`）、`AuthImage`/`ImagePanel`、`MessageBody`、`InboxRow`、`AdminOutputsBrowser`、`AdminOutputsFilterBar` 及鍵盤 Escape／方向鍵導覽。

若未先建立嚴謹的 IDEF0／GRAFCET 分解與靜態前端邊界守衛，修改任一分頁或按鈕皆可能破壞 `IconTooltipButton` 無障礙規範、將原始 `fetch()` 洩漏進展示型元件，或因誤跑 `npm run build`（`prebuild`）而改寫 `src/data/styleTestImageManifest.js`。

[完整提案 →](./proposal.md)

## 最近活動

- 2026-11-25: `promote` designed → planned — 完成 Strangler-Fig Slices 0-4 `tasks.md` 與 `handoff.md`，全部 12 項 software 產物通過 `plan-validate`
- 2026-11-25: `promote` proposed → designed — 完成 IDEF0（A0/A1-A4）、GRAFCET（S0-S5/G2-G4）、`design.md`、`errors.md`、`sequence`、`data-schema`、`test-vectors`、`observability` 與 9 張 SVG 繪製
- 2026-11-25: `new` (initial) → proposed — 透過 `plan-init.ts` 建立初始規格包

## Code map

| Activity | Title | Kind | Module | Responsibility | Exports | Key symbols |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Provide Shared Frontend API And Guardrails | facade | `src/api/frontendApiFacade.js` | Facade exporting typed API clients for AdminOutputs, AdminPoints, and AIGenerate without exposing raw fetch inside components. | `adminOutputsApi`, `adminPointsApi`, `aiGenerateApi` |  |
| A11 | Resolve Typed Backend API Contracts | leaf | `src/api/adminOutputsApi.js` | Typed client for /api/v1/admin/outputs listing and authenticated image/thumbnail blob retrieval. | `listAdminOutputs`, `fetchAdminOutputBlobUrl` |  |
| A11 | Resolve Typed Backend API Contracts | leaf | `src/api/adminPointsApi.js` | Typed client for admin members, point top-up/adjustments, transactions, usage-costs, ip-audit, and grant expiries. | `fetchAdminConsoleData`, `fetchUsageCosts`, `fetchIpAudit`, `fetchGrantExpiries`, `submitMemberTopup`, `updateMemberRole` |  |
| A11 | Resolve Typed Backend API Contracts | leaf | `src/api/aiGenerateApi.js` | Typed client for AI health, direction schema, videomcp capabilities/mask-suggestions/renders, image-tasks, and checkout. | `fetchAiCapabilitiesAndHealth`, `createAndPollImageTask`, `createAndPollTrialRender`, `requestMaskSuggestions`, `unlockOrCheckoutTask`, `downloadAiTaskOutput` |  |
| A11 | Resolve Typed Backend API Contracts | leaf | `src/contracts/frontendOutcomeContracts.js` | Canonical 5-way frontend outcome codomain helpers and Traditional Chinese error sanitization. | `createOutcome`, `readableTraditionalChineseError` |  |
| A12 | Enforce UI Button And DAG Boundaries | leaf | `src/components/IconTooltipButton.jsx` | Existing portaled icon-only tooltip button enforcing aria-label, disabled wrapper layout forwarding, and zero native title. | `IconTooltipProvider`, `IconTooltipButton` |  |
| A12 | Enforce UI Button And DAG Boundaries | leaf | `scripts/test-frontend-architecture-boundaries.mjs` | Automated Slice 0 static guard verifying frontend DAG, <=350 LOC page shells, <=450 LOC leaves, zero component fetch(), and zero native title on IconTooltipButton. | `analyzeFrontendBoundaries` |  |
| A2 | Operate Admin Outputs Inbox | facade | `src/pages/AdminOutputs.jsx` | Thin <=350 LOC page shell wiring auth gate, AdminOutputsFilterBar, AdminOutputsBrowser, and keyboard inbox hook. | `default`, `useIsDesktop`, `DEFAULT_ADMIN_OUTPUTS_FILTERS`, `refundSummary`, `featureLabel`, `isPanorama360Item`, `formatGpuHardware`, `toDisplayText`, `MessageBody`, `InboxRow`, `AdminOutputsBrowser`, `AdminOutputsFilterBar` |  |
| A21 | Coordinate Inbox Query And Keyboard State | leaf | `src/hooks/admin-outputs/useAdminOutputsInbox.js` | State hook for admin outputs loading, cursor append, expanded/read tracking, and Escape/Arrow keyboard navigation. | `DEFAULT_ADMIN_OUTPUTS_FILTERS`, `useAdminOutputsInbox` |  |
| A21 | Coordinate Inbox Query And Keyboard State | leaf | `src/hooks/admin-outputs/useIsDesktop.js` | Responsive desktop split-pane matchMedia hook and container scroll helper. | `useIsDesktop`, `scrollRowIntoContainer` |  |
| A22 | Queue And Display Authenticated Media | leaf | `src/hooks/admin-outputs/adminOutputsImageQueue.js` | Bounded-concurrency priority queue fetching admin output blobs and releasing object URLs cleanly. | `enqueueImageFetch`, `loadPriorityAdminImage`, `openAdminImageInNewTab` |  |
| A22 | Queue And Display Authenticated Media | leaf | `src/components/admin-outputs/AuthImagePanel.jsx` | Lazy-intersecting authenticated image renderer and Before/After ImagePanel with IconTooltipButton. | `AuthImage`, `ImagePanel` |  |
| A23 | Render Output Filter Bar And Browser | leaf | `src/components/admin-outputs/AdminOutputsFilterBar.jsx` | Search/filter toolbar using IconTooltipButton for refresh and clear-filters controls. | `AdminOutputsFilterBar` |  |
| A23 | Render Output Filter Bar And Browser | leaf | `src/components/admin-outputs/InboxRow.jsx` | Single output inbox row displaying thumbnail, member, feature badge, refund badge, and timestamp. | `InboxRow` |  |
| A23 | Render Output Filter Bar And Browser | leaf | `src/components/admin-outputs/AdminOutputsBrowser.jsx` | Responsive split-pane desktop preview + mobile accordion list wrapping InboxRow and MessageBody. | `AdminOutputsBrowser` |  |
| A24 | Inspect Output Telemetry And 360 Preview | leaf | `src/components/admin-outputs/outputFormatters.js` | Pure formatters for gpu_hardware, toDisplayText, refundSummary, featureLabel, Taipei timestamps, and 360 detection. | `refundSummary`, `featureLabel`, `isPanorama360Item`, `formatGpuHardware`, `toDisplayText`, `formatTaipei`, `relativeTime`, `senderName` |  |
| A24 | Inspect Output Telemetry And 360 Preview | leaf | `src/components/admin-outputs/OutputMessageBody.jsx` | Expanded output detail panel with collapsible technical dl, ComfyUI parity metadata, Prev/Next IconTooltipButton nav, and 360 toggle. | `MessageBody`, `MetaRow` |  |
| A3 | Manage Admin Points And Audit Console | facade | `src/pages/AdminPoints.jsx` | Thin <=350 LOC page shell wiring admin gate, summary KPI strip, lazy tabs, and notice banner. | `default` |  |
| A31 | Coordinate Console State And Mutations | leaf | `src/hooks/admin-points/useAdminPointsConsole.js` | Consolidated state and async mutation hook for AdminPoints tabs, top-up/adjustment forms, and self-wallet refresh. | `useAdminPointsConsole` |  |
| A31 | Coordinate Console State And Mutations | leaf | `src/components/admin-points/adminPointsFormatters.js` | Pure formatters and label maps (TX_TYPE_LABELS, FEATURE_LABELS, BONUS_STATUS_META, IP_EVENT_LABELS, ROLE_OPTIONS, fmtInt/Num/Date). | `TX_TYPE_LABELS`, `FEATURE_LABELS`, `BONUS_STATUS_META`, `IP_EVENT_LABELS`, `ROLE_OPTIONS`, `fmtInt`, `fmtNum`, `fmtDateTime`, `fmtDateOnly` |  |
| A32 | Administer Member Wallets And Expiries | leaf | `src/components/admin-points/GrantExpiriesBanner.jsx` | Read-only test-period grant expiry schedule display with error fallback. | `GrantExpiriesBanner` |  |
| A32 | Administer Member Wallets And Expiries | leaf | `src/components/admin-points/QuickTopupAndAdjustCards.jsx` | Quick top-up by email card and inline custom point adjustment panel. | `QuickTopupCard`, `PointAdjustmentPanel` |  |
| A32 | Administer Member Wallets And Expiries | leaf | `src/components/admin-points/MemberWalletDirectory.jsx` | Searchable member wallet directory with +50/+100/+500 quick top-ups, tier selector, and admin toggle. | `MemberWalletDirectory` |  |
| A33 | Display Point Transactions Ledger | leaf | `src/components/admin-points/PointTransactionsLedger.jsx` | Point transactions table with tx_type filter and formatted delta/balance columns. | `PointTransactionsLedger` |  |
| A34 | Inspect Usage Costs And IP Audit | leaf | `src/components/admin-points/UsageCostsTab.jsx` | Token and GPU compute usage cost breakdown by provider/model/feature. | `UsageCostsTab` |  |
| A34 | Inspect Usage Costs And IP Audit | leaf | `src/components/admin-points/IpAuditTab.jsx` | IP multi-account audit, blocked bonus events, and one-click manual supplement callback. | `IpAuditTab` |  |
| A4 | Orchestrate AI Generation Studio | facade | `src/pages/AIGenerate.jsx` | Thin <=350 LOC page shell composing AIGenerate session hook, left form tabs, right preview card, and settlement bar. | `default` |  |
| A41 | Manage Generation Session And Polling | leaf | `src/hooks/ai-generate/useAiGenerationSession.js` | Studio form state, localStore project/media derivation, trialHistory persistence, and pricing/health bootstrap. | `useAiGenerationSession`, `AI_TASK_SESSION_KEY` |  |
| A41 | Manage Generation Session And Polling | leaf | `src/hooks/ai-generate/useGenerationPolling.js` | Async task/trial render submission, GRAFCET polling loop, and entitlement refresh callbacks. | `useGenerationPolling` |  |
| A41 | Manage Generation Session And Polling | leaf | `src/components/ai-generate/aiGeneratePresets.js` | Pure presets, prompt builders, roomMediaKeys, and project media/requirement selectors. | `stylePresets`, `roomPresets`, `inputTypeOptions`, `creativeModeOptions`, `lightingOptions`, `materialOptions`, `colorOptions`, `panoramaCaptureDirections`, `proposalImagesFor`, `collectProjectMedia`, `projectRequirements`, `buildResolvedPrompt` |  |
| A42 | Author Five-Mode Generation Inputs | leaf | `src/components/ai-generate/GenerationModeForm.jsx` | Mode selector tabs, style/space/lighting/material/color controls, and prompt/negative-prompt panels. | `GenerationModeForm`, `StatusPill` |  |
| A42 | Author Five-Mode Generation Inputs | leaf | `src/components/ai-generate/PanoramaDirectionsForm.jsx` | 360 panorama capture confirmation, 4-direction source slots, floorplan upload, and room dimension inputs. | `PanoramaDirectionsForm` |  |
| A43 | Stage Source Media And Masks | leaf | `src/components/ai-generate/SourceMediaStagePanel.jsx` | UploadField, sample living-room loader, project photo picker, text-only toggle, and mask suggestion trigger. | `SourceMediaStagePanel`, `UploadField` |  |
| A44 | Preview Outputs And Trial History | leaf | `src/components/ai-generate/GenerationPreviewCanvas.jsx` | Right-pane preview card switching between canvas, StagingMaskEditor, PanoramaViewer, and TrialRenderHistoryList. | `GenerationPreviewCanvas` |  |
| A44 | Preview Outputs And Trial History | leaf | `src/components/ai-generate/TrialRenderHistoryList.jsx` | Anonymous trial render history list with status badges and one-click prior render restoration. | `TrialRenderHistoryList` |  |
| A45 | Settle Points Unlock And Download | leaf | `src/components/ai-generate/EntitlementSettlementBar.jsx` | Entitlement badge, point unlock IconTooltipButton, Stripe/sandbox checkout buttons, and download action. | `EntitlementSettlementBar` |  |

來源基準：[`idef0.json`](./idef0.json) `modules[]` / `codeMap`。

<!-- AUTO-GENERATED by plan-builder MCP plan_sync · 2026-11-25T20:24:02Z · do not edit this file. -->
