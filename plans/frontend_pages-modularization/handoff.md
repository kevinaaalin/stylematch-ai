# Handoff: frontend_pages-modularization

## Execution Contract

- Execute **Phase 2 (Frontend Modularization)** strictly in Strangler-Fig order (`Slice 0` -> `Slice 1` -> `Slice 2` -> `Slice 3` -> `Slice 4`) **after** Phase 1 Task `4.3` cutover passes green.
- Every slice MUST pass: (1) slice-specific UI/unit tests, (2) `local-api/test-admin-outputs-ui.mjs` (`11/11`), (3) `scripts/test-frontend-architecture-boundaries.mjs` (`0 fail`, 0 DAG/fetch/tooltip/LOC violations), and (4) `npm run lint` (`0` errors, `0` warnings).
- Done is defined by: `src/pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx` each `<= 350` LOC, every extracted hook/component/API leaf `<= 450` LOC, `0` direct `fetch()` calls in `src/components/**` and decomposed page shells, `0` native `title=` regressions on `IconTooltipButton`, `./node_modules/.bin/vite build` passing cleanly, unchanged `src/data/styleTestImageManifest.js` SHA-256, and Playwright desktop + mobile visual verification on CT100 `www`.

## Required Reads

- `AGENTS.md` (UI Button Convention: `IconTooltipButton` vs pure text-only buttons)
- `plans/architecture_idef0-modularization/design.md` (Phase 1 stabilized backend contracts)
- `plans/frontend_pages-modularization/proposal.md`
- `plans/frontend_pages-modularization/design.md`
- `plans/frontend_pages-modularization/idef0.json`
- `plans/frontend_pages-modularization/grafcet.json`
- `plans/frontend_pages-modularization/errors.md`
- `plans/frontend_pages-modularization/data-schema.json`
- `plans/frontend_pages-modularization/tasks.md`

## Stop Gates In Force

- **Gate 1 (Phase 1 dependency)**: Do NOT begin Slice 1+ runtime edits in `src/pages/` until Phase 1 Task `4.3` CT100 cutover is signed off.
- **Gate 2 (Build command safety)**: ALWAYS run `./node_modules/.bin/vite build`. **NEVER** run `npm run build` (its `prebuild` hook runs `scripts/build-style-test-image-manifest.mjs` and rewrites `src/data/styleTestImageManifest.js`).
- **Gate 3 (UI Button Convention)**: Every icon+text action button MUST use `src/components/IconTooltipButton.jsx` (`aria-label={label}`, zero native `title`, `extractDisabledWrapperClasses` preserved). Pure text-only buttons (`返回點數後台`, `載入更多`, `返回畫布`) MUST remain untouched.
- **Gate 4 (`beta` & manifest freeze)**: NEVER modify `beta` or `src/data/styleTestImageManifest.js` (`sha256: 16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c`).

## Execution-Ready Checklist

- [x] IDEF0 (`A0`, `A1`–`A4`) and GRAFCET (`S0`–`S5`, `G2`–`G4`) validated via `drawmiat` (`validate_diagram`) and rendered to 9 `.svg` artifacts (`idef0.A0.svg`–`idef0.A4.svg`, `grafcet.svg`, `grafcet.S2.svg`–`grafcet.S4.svg`).
- [x] 4-layer Frontend Acyclic Dependency Matrix (DAG) and target folder layout specified in `design.md`.
- [x] Outcome codomain (`ok`/`failed`/`empty`/`not-run`/`indeterminate`) and error catalogue defined in `errors.md`.
- [x] Strangler-Fig Slices 0–4 broken down into verifiable checklist items in `tasks.md`.
- [ ] Slice 0 `scripts/test-frontend-architecture-boundaries.mjs` and `src/api/` extraction executed when Phase 2 implementation begins.

## Phase 2 Pre-Refactor Baseline (2026-11-26)

| File | SHA-256 | Lines (`wc -l`) | Target Exit LOC |
| --- | --- | --- | --- |
| `src/pages/AIGenerate.jsx` | — | `2022` | `<= 350` |
| `src/pages/AdminPoints.jsx` | — | `1311` | `<= 350` |
| `src/pages/AdminOutputs.jsx` | — | `926` | `<= 350` |
| `src/components/IconTooltipButton.jsx` | — | `128` | `<= 250` (unchanged) |
| `src/data/styleTestImageManifest.js` | `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` | — | frozen |

## Slice 0 Characterization Baseline & Receipts (2026-11-26)

- **Boundary Guard (`scripts/test-frontend-architecture-boundaries.mjs`, 415 LOC)**: `7/7` passing (`scanned=183, edges=506`, `strict=false`; 1 positive + 5 negative self-tests verifying DAG/cycle detection, direct `fetch()`, `<IconTooltipButton title=` / missing `label`, LOC ceilings, and manifest SHA-256).
- **Typed API & Contract Layer (`src/contracts/**` + `src/api/**`, all `<= 350` LOC)**:
  - `src/contracts/frontendOutcomeContracts.js` (`115` LOC)
  - `src/api/frontendApiFacade.js` (`221` LOC)
  - `src/api/adminOutputsApi.js` (`87` LOC)
  - `src/api/adminPointsApi.js` (`145` LOC)
  - `src/api/aiGenerateApi.js` (`319` LOC)
- **Unit & UI Baseline Gates**:
  - `scripts/test-frontend-api-layer.mjs` (`301` LOC): `5/5` passing
  - `local-api/test-admin-outputs-ui.mjs`: `11/11` passing
  - `npm run lint`: `0` errors, `0` warnings
  - `./node_modules/.bin/vite build`: built cleanly (`2681` modules transformed)
- **Frozen Checksums Verified**:
  - `src/data/styleTestImageManifest.js`: `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c`
  - `local-api/points-ledger.mjs`: `67da4f1bd1b4fdad1fb8043c8a75950bcb8dedb1cf5288071d21428af57b6f22`

## Slice 1 Report (`AdminOutputs.jsx` Decomposition, 2026-11-26)

- **`src/pages/AdminOutputs.jsx`**: `926` -> `175` LOC (`<= 350` LOC thin shell, `migrated: true`, `0` direct `fetch()`, preserves all named re-exports including `OutputMessageBody`, `MessageBody`, `useIsDesktop`, `AdminOutputsBrowser`, `AdminOutputsFilterBar`, `InboxRow`, `DEFAULT_ADMIN_OUTPUTS_FILTERS`, `refundSummary`, `featureLabel`, `isPanorama360Item`, `formatGpuHardware`, `toDisplayText`).
- **Extracted Hooks & Image Queue (`src/hooks/admin-outputs/**`, all `<= 450` LOC)**:
  - `src/hooks/admin-outputs/useAdminOutputsInbox.js` (`188` LOC)
  - `src/hooks/admin-outputs/adminOutputsImageQueue.js` (`71` LOC)
  - `src/hooks/admin-outputs/useIsDesktop.js` (`45` LOC)
- **Extracted Presentational Components & Formatters (`src/components/admin-outputs/**`, all `<= 450` LOC, pure props-driven with `IconTooltipButton` and pure-text `載入更多`/`返回點數後台` preserved)**:
  - `src/components/admin-outputs/outputFormatters.js` (`146` LOC)
  - `src/components/admin-outputs/OutputMessageBody.jsx` (`358` LOC)
  - `src/components/admin-outputs/InboxRow.jsx` (`115` LOC)
  - `src/components/admin-outputs/AdminOutputsFilterBar.jsx` (`111` LOC)
  - `src/components/admin-outputs/AuthImagePanel.jsx` (`101` LOC)
  - `src/components/admin-outputs/AdminOutputsBrowser.jsx` (`95` LOC)
- **Verification**:
  - `scripts/test-frontend-architecture-boundaries.mjs`: `7/7` passing (`scanned=192, edges=528`, `AdminOutputs.jsx` `migrated: true`)
  - `scripts/test-frontend-api-layer.mjs`: `5/5` passing
  - `scripts/test-admin-outputs-hooks.mjs`: `3/3` passing
  - `local-api/test-admin-outputs-ui.mjs`: `11/11` passing
  - `npm run lint`: `0` errors, `0` warnings
  - `./node_modules/.bin/vite build`: exit `0`

## Slice 2 Report (`AdminPoints.jsx` Decomposition, 2026-11-26)

- **`src/pages/AdminPoints.jsx`**: `1,311` -> `243` LOC (`<= 350` LOC thin shell, `migrated: true`, `0` direct `fetch()`/`authFetch()`).
- **Extracted Hook (`src/hooks/admin-points/**`, `<= 450` LOC)**:
  - `src/hooks/admin-points/useAdminPointsConsole.js` (`409` LOC) — initial console load + lazy `costs`/`ip-audit` tabs + read-only grant expiries, top-up by ID & by email, `shouldSyncSelfWallet` self-wallet refresh, member role/tier updates, and `buildManualSupplementDraft` IP-audit supplement jump.
- **Extracted Formatters & Components (`src/components/admin-points/**`, all `<= 450` LOC, pure props-driven)**:
  - `src/components/admin-points/adminPointsFormatters.js` (`98` LOC)
  - `src/components/admin-points/GrantExpiriesBanner.jsx` (`52` LOC)
  - `src/components/admin-points/QuickTopupAndAdjustCards.jsx` (`146` LOC)
  - `src/components/admin-points/MemberWalletDirectory.jsx` (`180` LOC)
  - `src/components/admin-points/PointTransactionsLedger.jsx` (`100` LOC)
  - `src/components/admin-points/UsageCostsTab.jsx` (`230` LOC)
  - `src/components/admin-points/IpAuditTab.jsx` (`241` LOC)
- **Unit & UI Characterization Tests**:
  - `scripts/test-admin-points-ui.mjs` (`313` LOC): `4/4` passing
  - `scripts/test-frontend-architecture-boundaries.mjs`: `7/7` passing (`AdminOutputs.jsx` & `AdminPoints.jsx` both `migrated: true`)
  - `scripts/test-frontend-api-layer.mjs`: `5/5` passing
  - `scripts/test-admin-outputs-hooks.mjs`: `3/3` passing
  - `local-api/test-admin-outputs-ui.mjs`: `11/11` passing
  - `./node_modules/.bin/eslint . --max-warnings 0`: `0` errors, `0` warnings
  - `./node_modules/.bin/vite build`: exit `0`

## Slice 3 Report (`AIGenerate.jsx` Decomposition, 2026-11-26)

- **`src/pages/AIGenerate.jsx`**: `2,022` -> `300` LOC (`<= 350` LOC thin shell, `migrated: true`, `0` direct `fetch()`).
- **Extracted Hooks (`src/hooks/ai-generate/**`, all `<= 450` LOC, zero direct `fetch()`)**:
  - `src/hooks/ai-generate/useAiGenerationSession.js` (`420` LOC)
  - `src/hooks/ai-generate/useGenerationPolling.js` (`422` LOC)
  - `src/hooks/ai-generate/useSourceMediaUpload.js` (`174` LOC)
  - `src/hooks/ai-generate/useTrialRenderWorkflow.js` (`437` LOC)
- **Extracted Presets & UI Components (`src/components/ai-generate/**`, all `<= 450` LOC, zero direct `fetch()`)**:
  - `src/components/ai-generate/aiGeneratePresets.js` (`417` LOC)
  - `src/components/ai-generate/GenerationModeForm.jsx` (`363` LOC)
  - `src/components/ai-generate/GenerationPreviewCanvas.jsx` (`293` LOC)
  - `src/components/ai-generate/PanoramaDirectionsForm.jsx` (`280` LOC)
  - `src/components/ai-generate/PromptAndStyleFields.jsx` (`233` LOC)
  - `src/components/ai-generate/SourceMediaStagePanel.jsx` (`172` LOC)
  - `src/components/ai-generate/EntitlementSettlementBar.jsx` (`141` LOC)
  - `src/components/ai-generate/TrialRenderHistoryList.jsx` (`54` LOC)
- **Verification (Strict Final Frontend Architecture Gate Passed!)**:
  - `STYLEMATCH_FRONTEND_ARCH_STRICT=1 node --test scripts/test-frontend-architecture-boundaries.mjs`: `7/7` passing (`scanned=212, edges=597, strict=true`; `AdminOutputs.jsx=175`, `AdminPoints.jsx=243`, `AIGenerate.jsx=300` all `migrated: true, status: "enforced"`)
  - `scripts/test-ai-generate-ui.mjs` (`385` LOC): `4/4` passing
  - Full frontend test bundle (`test-frontend-api-layer` 5 + `test-admin-outputs-hooks` 3 + `test-admin-points-ui` 4 + `test-ai-generate-ui` 4 + `local-api/test-admin-outputs-ui` 11): `27/27` passing (`34/34` incl. strict boundaries)
  - `./node_modules/.bin/eslint . --max-warnings 0`: `0` errors, `0` warnings
  - `./node_modules/.bin/vite build`: exit `0` (`13.02s`)
  - Immutable SHA-256 unchanged: `src/data/styleTestImageManifest.js` (`16c3701e...`), `local-api/points-ledger.mjs` (`67da4f1b...`)

