# Proposal: frontend_pages-modularization

## Why

Following Phase 1 backend modularization (`plans/architecture_idef0-modularization/`), three frontend page monoliths in `/home/pkcs12/products/twcid/stylematchai` remain structurally coupled, mixing API `fetch()` orchestration, `localStorage` persistence, complex polling/queue state, pure data formatters, and presentational JSX inside single oversized files:

Measured structural evidence from the current codebase:
- **`src/pages/AIGenerate.jsx` (2,022 lines)**: Combines 12 direct `fetch()` calls across `/api/v1/ai/*` and `/api/v1/stylematch/videomcp/*`, dual `mode` tabs (`image` vs `panorama`), 5 AI generation workflows (`txt2img`, `img2img`, `inpaint`/`stagingMode`, `floorplan`, and `panorama` 4-direction capture + 360°), `localStorage` persistence (`stylematch_ai_current_task_v1`, `stylematch_trial_renders`), mask coverage gating (`StagingMaskEditor`), polling loops, member point unlock, Stripe/sandbox checkout fallback, and project media imports in one 2,022-line component.
- **`src/pages/AdminPoints.jsx` (1,311 lines)**: Combines inline `UsageCostsTab` (218 lines) and `IpAuditTab` (240 lines) subviews, 5 admin endpoint loaders (`/api/v1/admin/members`, `/points/transactions`, `/usage-costs`, `/ip-audit`, `/point-grants/expiries`), quick email top-up, inline custom +/- point adjustment, member tier/role mutation handlers, and transactions ledger table in one 1,311-line component.
- **`src/pages/AdminOutputs.jsx` (926 lines)**: Combines desktop/mobile `useIsDesktop` hook, global bounded-concurrency image blob queue (`enqueueImageFetch`), object-safe metadata formatters (`formatGpuHardware`, `toDisplayText`, `refundSummary`, `featureLabel`), `AuthImage`/`ImagePanel`, `MessageBody`, `InboxRow`, `AdminOutputsBrowser`, `AdminOutputsFilterBar`, and keyboard Escape/Arrow navigation inside one 926-line page file.

Without strict IDEF0/GRAFCET decomposition and a static frontend boundary guard, changes to one UI tab or button risk breaking `IconTooltipButton` accessibility invariants, leaking raw `fetch()` calls into presentational components, or mutating `src/data/styleTestImageManifest.js` via `npm run build` (`prebuild`).

## Original Requirement Wording (Baseline)

- "Phase 2 Frontend Modularization Planning targeting the 3 frontend monoliths identified in Phase 1 (`src/pages/AIGenerate.jsx` 2,022 LOC, `src/pages/AdminPoints.jsx` 1,311 LOC, `src/pages/AdminOutputs.jsx` 926 LOC) using Strangler-Fig Slices 0–4, enforcing `AGENTS.md` `IconTooltipButton` conventions, `./node_modules/.bin/vite build` build safety (never `npm run build`), frontend DAG boundary guard (`api/contracts` -> `hooks/state` -> `components` -> `pages`), page shell `<= 350` LOC, leaf `<= 450` LOC, and zero direct `fetch()` in presentational components."

## Requirement Revision History

- 2026-11-26: Initial Phase 2 proposal authored from targeted audit of `src/pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx`, `src/components/IconTooltipButton.jsx`, `src/lib/structuredSpaceApi.js`, `src/lib/authContext.jsx`, `local-api/test-admin-outputs-ui.mjs`, and `package.json`.

## Effective Requirement Description

1. Establish an IDEF0 (`A0`, `A1`–`A4`) + GRAFCET (`S0`–`S5` with `G2`/`G3`/`G4` sub-grafcets) architectural blueprint as the single source of truth (`idef0.json`, `grafcet.json`) for Phase 2 frontend modularization.
2. Execute Phase 2 via 5 Strangler-Fig slices (`Slice 0`–`Slice 4`):
   - **Slice 0**: Add `scripts/test-frontend-architecture-boundaries.mjs` enforcing the frontend DAG (`api/contracts` -> `hooks/state` -> `components` -> `pages`), LOC ceilings (`<= 350` page shell, `<= 450` leaf), zero direct `fetch()` in presentational components, and zero native `title` regressions on `IconTooltipButton`, plus capture characterization UI tests and immutable `src/data/styleTestImageManifest.js` SHA-256 baseline.
   - **Slice 1**: Decompose `src/pages/AdminOutputs.jsx` (`926` LOC -> `<= 350` LOC shell + `src/hooks/admin-outputs/*` + `src/components/admin-outputs/*`), preserving all existing named exports consumed by `local-api/test-admin-outputs-ui.mjs`.
   - **Slice 2**: Decompose `src/pages/AdminPoints.jsx` (`1,311` LOC -> `<= 350` LOC shell + `src/hooks/admin-points/*` + `src/components/admin-points/*`).
   - **Slice 3**: Decompose `src/pages/AIGenerate.jsx` (`2,022` LOC -> `<= 350` LOC shell + `src/hooks/ai-generate/*` + `src/components/ai-generate/*`).
   - **Slice 4**: Run full offline/UI test suites, `npm run lint` (0 errors / 0 warnings), `./node_modules/.bin/vite build` (never `npm run build`), verify `src/data/styleTestImageManifest.js` SHA-256 unchanged, and run Playwright visual verification on CT100 `www` (desktop & mobile) before cutover.

## Scope

### IN
- `plans/frontend_pages-modularization/` IDEF0 + GRAFCET + OpenSpec specification package in `planned` state.
- Target frontend architecture across `src/api/`, `src/contracts/`, `src/hooks/{admin-outputs,admin-points,ai-generate}/`, `src/components/{admin-outputs,admin-points,ai-generate}/`, `src/pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx`, and `scripts/test-frontend-architecture-boundaries.mjs`.
- Encoding `AGENTS.md` `IconTooltipButton` conventions and `./node_modules/.bin/vite build` safety invariant.

### OUT
- Modifying any `src/**`, `local-api/**`, `dist/**`, `plans/architecture_idef0-modularization/**`, or `beta` files during this planning work order.
- Running `npm run build` (whose `prebuild` script rewrites `src/data/styleTestImageManifest.js`), `git commit`, `git push`, deploy, or live GPU calls.
- Refactoring untouched pages (`Home.jsx`, `StyleMix.jsx`, `FloorPlanVisualizer.jsx`, `ProposalReport.jsx`) or modifying `src/components/ui/*`.

## Non-Goals

- Changing backend REST API URLs, response payloads, or SQLite schemas stabilized in Phase 1 (`plans/architecture_idef0-modularization/`).
- Introducing Redux, Zustand, or a new CSS/component framework — keep React 18 hooks, `useAuth()`, and existing Radix/Tailwind UI primitives.
- Adding icons to pure text-only buttons (`返回點數後台`, `載入更多`, `返回畫布`) — pure text-only buttons remain untouched per `AGENTS.md`.

## Constraints

- **UI Button Convention (`AGENTS.md`)**: Every icon+text action button MUST use `src/components/IconTooltipButton.jsx` (icon-only visual, label+shortcut in portaled tooltip, `aria-label={label}`, NEVER native `title` attribute, `extractDisabledWrapperClasses` layout forwarding). Pure text-only buttons remain untouched.
- **Build Safety**: ALWAYS use `./node_modules/.bin/vite build` (**NEVER** `npm run build`, because `package.json` `prebuild` runs `npm run build:style-test-images` which rewrites `src/data/styleTestImageManifest.js`).
- **Frontend Architecture Boundary Guard**: Static check (`scripts/test-frontend-architecture-boundaries.mjs`) enforces DAG `api/contracts -> hooks/state -> components -> pages`, page shell `<= 350` LOC, leaf component/hook `<= 450` LOC, zero direct `fetch()` inside presentational components (`src/components/**`), and zero native `title=` attributes on `IconTooltipButton`.
- **Immutable Manifest Baseline**: `src/data/styleTestImageManifest.js` SHA-256 (`16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c`) must remain identical across every slice.

## What Changes

- **Plan Package (`plans/frontend_pages-modularization/`)**: Complete `proposed` -> `designed` -> `planned` specification package with IDEF0 (`A0`, `A1`–`A4`), GRAFCET (`S0`–`S5`, `G2`–`G4`), sequence diagrams, schemas, test vectors, error codomain, observability, and Strangler-Fig Slices 0–4.
- **Target Frontend Architecture (executed after Phase 1 Task 4.3 cutover)**:
  - Consolidate raw `fetch()` calls from `AdminOutputs.jsx`, `AdminPoints.jsx`, and `AIGenerate.jsx` into typed `src/api/*` clients and `src/contracts/frontendOutcomeContracts.js`.
  - Extract stateful hooks into `src/hooks/{admin-outputs,admin-points,ai-generate}/` and pure formatters + presentational subviews into `src/components/{admin-outputs,admin-points,ai-generate}/`.
  - Shrink `AdminOutputs.jsx` (926 -> <=350 LOC), `AdminPoints.jsx` (1,311 -> <=350 LOC), and `AIGenerate.jsx` (2,022 -> <=350 LOC) into thin composition shells.

## Capabilities

### New Capabilities
- `frontend-architecture-dag-guard`: Automated static AST/import scanner (`scripts/test-frontend-architecture-boundaries.mjs`) verifying the 4-layer DAG, LOC ceilings, zero component `fetch()`, and `IconTooltipButton` invariants.
- `typed-frontend-api-layer`: Typed REST client layer (`src/api/{adminOutputsApi,adminPointsApi,aiGenerateApi}.js` + `src/api/frontendApiFacade.js`) isolating HTTP transport and 5-way outcome classification from UI components.

### Modified Capabilities
- `admin-outputs-inbox-shell`: `src/pages/AdminOutputs.jsx` decomposed from 926 LOC into <=350 LOC shell + hooks + browser/inspector leaves while retaining backward-compatible named exports for `local-api/test-admin-outputs-ui.mjs`.
- `admin-points-console-shell`: `src/pages/AdminPoints.jsx` decomposed from 1,311 LOC into <=350 LOC shell + console hook + directory/ledger/cost/IP-audit subviews.
- `ai-generate-studio-shell`: `src/pages/AIGenerate.jsx` decomposed from 2,022 LOC into <=350 LOC shell + session/polling hooks + 5-mode form/stage/preview/settlement panels.

## Impact

- **Frontend (`src/`)**: Affects `src/pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx`, adds `src/api/*`, `src/contracts/*`, `src/hooks/{admin-outputs,admin-points,ai-generate}/*`, and `src/components/{admin-outputs,admin-points,ai-generate}/*`; reuses `src/components/IconTooltipButton.jsx`, `src/components/AdminPanorama360Viewer.jsx`, `src/components/ai/{PanoramaViewer,StagingMaskEditor,ProjectRevisionPicker,RecentRevisionLauncher}.jsx`, `src/lib/structuredSpaceApi.js`, `src/lib/authContext.jsx`, and `src/lib/deploymentConfig.js`.
- **Tests (`scripts/`, `local-api/`)**: Preserves `local-api/test-admin-outputs-ui.mjs` (11/11) and browser validation scripts (`scripts/validate-aigenerate-browser.py`, `scripts/validate-panorama-browser.mjs`, etc.); adds `scripts/test-frontend-architecture-boundaries.mjs` and characterization UI tests.
- **Safety**: Zero changes to `src/data/styleTestImageManifest.js`, `local-api/points-ledger.mjs`, or `beta`.
