# Tasks: frontend_pages-modularization

## Slice 0: Frontend Architecture Boundary Guard & Characterization Baseline

- [x] 0.1 Create `scripts/test-frontend-architecture-boundaries.mjs` enforcing the 4-layer frontend DAG (`api/contracts` -> `hooks/state` -> `components` -> `pages`), page shell ceiling (`<= 350` LOC), leaf ceiling (`<= 450` LOC), zero direct `fetch()` inside `src/components/**` and modularized page shells, zero native `title=` on `IconTooltipButton`, and immutable `src/data/styleTestImageManifest.js` SHA-256 — artifact: scripts/test-frontend-architecture-boundaries.mjs
- [x] 0.2 Extract shared typed API layer (`src/contracts/frontendOutcomeContracts.js`, `src/api/frontendApiFacade.js`, `src/api/adminOutputsApi.js`, `src/api/adminPointsApi.js`, `src/api/aiGenerateApi.js`) with unit tests and record baseline UI characterization (`local-api/test-admin-outputs-ui.mjs`, `npm run lint`, `./node_modules/.bin/vite build`) — artifact: src/api/frontendApiFacade.js

## Slice 1: Decompose `AdminOutputs.jsx` (926 LOC -> <= 350 LOC Shell)

- [ ] 1.1 Extract `A21` hooks (`src/hooks/admin-outputs/useAdminOutputsInbox.js`, `src/hooks/admin-outputs/useIsDesktop.js`) and `A22` image queue (`src/hooks/admin-outputs/adminOutputsImageQueue.js`) — split: src/pages/AdminOutputs.jsx — artifact: src/hooks/admin-outputs/useAdminOutputsInbox.js
- [ ] 1.2 Extract `A24` formatters & inspector (`src/components/admin-outputs/outputFormatters.js`, `src/components/admin-outputs/OutputMessageBody.jsx`) and `A22`/`A23` UI components (`AuthImagePanel.jsx`, `AdminOutputsFilterBar.jsx`, `InboxRow.jsx`, `AdminOutputsBrowser.jsx`) enforcing `IconTooltipButton` rules — artifact: src/components/admin-outputs/AdminOutputsBrowser.jsx
- [ ] 1.3 Shrink `src/pages/AdminOutputs.jsx` to a `<= 350` LOC thin shell preserving all named re-exports for `local-api/test-admin-outputs-ui.mjs` and verify Slice 1 gate (`test-admin-outputs-ui.mjs` 11/11, `test-frontend-architecture-boundaries.mjs`, `npm run lint`) — artifact: src/pages/AdminOutputs.jsx

## Slice 2: Decompose `AdminPoints.jsx` (1,311 LOC -> <= 350 LOC Shell)

- [ ] 2.1 Extract `A31` console hook (`src/hooks/admin-points/useAdminPointsConsole.js`) and pure formatters (`src/components/admin-points/adminPointsFormatters.js`) — split: src/pages/AdminPoints.jsx — artifact: src/hooks/admin-points/useAdminPointsConsole.js
- [ ] 2.2 Extract `A32` wallet/expiry/top-up components (`GrantExpiriesBanner.jsx`, `QuickTopupAndAdjustCards.jsx`, `MemberWalletDirectory.jsx`), `A33` `PointTransactionsLedger.jsx`, and `A34` `UsageCostsTab.jsx` & `IpAuditTab.jsx` — artifact: src/components/admin-points/MemberWalletDirectory.jsx
- [ ] 2.3 Shrink `src/pages/AdminPoints.jsx` to a `<= 350` LOC thin shell and verify Slice 2 gate (characterization tests for top-up, self-wallet refresh, IP audit supplement jump, `test-frontend-architecture-boundaries.mjs`, `npm run lint`) — artifact: src/pages/AdminPoints.jsx

## Slice 3: Decompose `AIGenerate.jsx` (2,022 LOC -> <= 350 LOC Shell)

- [ ] 3.1 Extract `A41` session/polling hooks & presets (`src/hooks/ai-generate/useAiGenerationSession.js`, `src/hooks/ai-generate/useGenerationPolling.js`, `src/components/ai-generate/aiGeneratePresets.js`) covering all 5 AI modes (`txt2img`, `img2img`, `inpaint`, `floorplan`, `panorama`) — split: src/pages/AIGenerate.jsx — artifact: src/hooks/ai-generate/useGenerationPolling.js
- [ ] 3.2 Extract `A42`–`A45` UI panels (`GenerationModeForm.jsx`, `PanoramaDirectionsForm.jsx`, `SourceMediaStagePanel.jsx`, `TrialRenderHistoryList.jsx`, `GenerationPreviewCanvas.jsx`, `EntitlementSettlementBar.jsx`) enforcing `IconTooltipButton` and pure text buttons untouched — artifact: src/components/ai-generate/GenerationPreviewCanvas.jsx
- [ ] 3.3 Shrink `src/pages/AIGenerate.jsx` to a `<= 350` LOC thin shell and verify Slice 3 gate (5-mode form/mask/trial-history unit tests, `test-frontend-architecture-boundaries.mjs`, `npm run lint`) — artifact: src/pages/AIGenerate.jsx

## Slice 4: Full UI Verification, Safe Vite Build & CT100 `www` Cutover

- [ ] 4.1 Run full frontend & UI verification (`STYLEMATCH_FRONTEND_ARCH_STRICT=1 node --test scripts/test-frontend-architecture-boundaries.mjs`, `node --test local-api/test-admin-outputs-ui.mjs`, `npm run lint` 0/0, `./node_modules/.bin/vite build` — NEVER `npm run build`) and confirm `src/data/styleTestImageManifest.js` SHA-256 unchanged — artifact: scripts/test-frontend-architecture-boundaries.mjs
- [ ] 4.2 Execute Playwright visual verification on CT100 `www` across desktop and mobile viewports (`AIGenerate`, `AdminPoints`, `AdminOutputs`, `IconTooltipButton` hover/focus tooltips, pure text buttons intact) and complete cutover — artifact: none (live CT100 visual verification executed during Slice 4)
