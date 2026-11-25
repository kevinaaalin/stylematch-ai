# Design: frontend_pages-modularization

## Context

Phase 1 (`plans/architecture_idef0-modularization/`) decomposed `local-api/server.mjs` (8,213 -> 271 LOC) and stabilized backend contracts across `A1`–`A6`. On the frontend, three core pages remain monoliths totaling **4,259 LOC**:

1. `src/pages/AdminOutputs.jsx` (**926 LOC**): Exports 12 symbols tested directly by `local-api/test-admin-outputs-ui.mjs` (`useIsDesktop`, `DEFAULT_ADMIN_OUTPUTS_FILTERS`, `refundSummary`, `featureLabel`, `isPanorama360Item`, `formatGpuHardware`, `toDisplayText`, `MessageBody`, `InboxRow`, `AdminOutputsBrowser`, `AdminOutputsFilterBar`, `default`), alongside module-level fetch queue state (`pumpImageFetchQueue` at L141) and 9 `IconTooltipButton` usages (L262, L339, L349, L367, L386, L397, L411, L420, L463, L719, L728).
2. `src/pages/AdminPoints.jsx` (**1,311 LOC**): Defines inline `UsageCostsTab` (L109–326) and `IpAuditTab` (L327–568), calls `structuredSpaceApi` (`getAdminMembers`, `getAdminPointTransactions`, `adminTopupMember`, `adminTopupMemberByEmail`, `adminUpdateMemberRole`) plus direct `authFetch` calls to `/api/v1/admin/usage-costs?limit=100` (L639), `/api/v1/admin/ip-audit` (L653), and `/api/v1/admin/point-grants/expiries` (L686).
3. `src/pages/AIGenerate.jsx` (**2,022 LOC**): Contains 12 direct `fetch()` calls (L403, L404, L437, L464, L512, L535, L561, L629, L750, L815, L857, L879, L1051, L1137, L1185, L1227, L1235), dual `mode` tabs (`image` / `panorama`), 5 generation modes (`txt2img`, `img2img`, `inpaint` via `stagingMode`, `floorplan`, `panorama` 360° + `directionSet`), `localStorage` caches (`stylematch_ai_current_task_v1`, `stylematch_trial_renders`), and 11 `IconTooltipButton` usages.

## Goals / Non-Goals

**Goals**
- Decompose all 3 frontend pages 1:1 with `idef0.json` (`A1`–`A4`) and `grafcet.json` (`S0`–`S5`, `G2`–`G4`).
- Reduce each page shell (`AdminOutputs.jsx`, `AdminPoints.jsx`, `AIGenerate.jsx`) to `<= 350` LOC and keep every leaf hook/component `<= 450` LOC.
- Enforce a strict 4-layer frontend DAG (`api/contracts` -> `hooks/state` -> `components` -> `pages`) via `scripts/test-frontend-architecture-boundaries.mjs`.
- Eliminate direct `fetch()` calls inside presentational components (`src/components/**`) and page shells (`src/pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx`).
- Enforce `AGENTS.md` `IconTooltipButton` conventions and `./node_modules/.bin/vite build` build safety.

**Non-Goals**
- Refactoring other pages (`Home.jsx`, `StyleMix.jsx`, `FloorPlanVisualizer.jsx`) or `src/components/ui/*` in Phase 2.
- Modifying `src/data/styleTestImageManifest.js`, `local-api/**`, or `beta`.
- Altering backend REST routes, point ledger math, or existing user-facing copy/layouts.

## Target Folder Structure

```text
scripts/
└── test-frontend-architecture-boundaries.mjs    # Slice 0: DAG, LOC, fetch(), IconTooltipButton guard (<= 450 LOC)

src/
├── contracts/
│   └── frontendOutcomeContracts.js             # A11: 5-way outcome codomain & error sanitizer (<= 250 LOC)
├── api/
│   ├── frontendApiFacade.js                    # A1 facade: typed API entry point (<= 300 LOC)
│   ├── adminOutputsApi.js                      # A11: AdminOutputs list & blob fetch client (<= 250 LOC)
│   ├── adminPointsApi.js                       # A11: AdminPoints members/tx/costs/ip-audit/expiries (<= 300 LOC)
│   └── aiGenerateApi.js                        # A11: AIGenerate health/videomcp/tasks/checkout/download (<= 350 LOC)
├── hooks/
│   ├── admin-outputs/
│   │   ├── useAdminOutputsInbox.js             # A21: Filter, cursor pagination, Escape/Arrow keys (<= 350 LOC)
│   │   ├── useIsDesktop.js                     # A21: Responsive split-pane hook & scroll helper (<= 120 LOC)
│   │   └── adminOutputsImageQueue.js           # A22: Bounded-concurrency priority image queue (<= 200 LOC)
│   ├── admin-points/
│   │   └── useAdminPointsConsole.js            # A31: Tab-lazy loaders, top-up/adjust, role sync (<= 350 LOC)
│   └── ai-generate/
│       ├── useAiGenerationSession.js           # A41: Form state, localStore/trialHistory, health/pricing (<= 400 LOC)
│       └── useGenerationPolling.js             # A41: 5-mode submission, polling loop, entitlement sync (<= 420 LOC)
├── components/
│   ├── IconTooltipButton.jsx                   # A12: Existing icon-only tooltip SSOT (128 LOC, untouched)
│   ├── AdminPanorama360Viewer.jsx              # Existing 360° viewer (562 LOC, reused)
│   ├── admin-outputs/
│   │   ├── outputFormatters.js                 # A24: gpu_hardware, toDisplayText, refund/feature labels (<= 220 LOC)
│   │   ├── AuthImagePanel.jsx                  # A22: AuthImage + Before/After ImagePanel (<= 200 LOC)
│   │   ├── AdminOutputsFilterBar.jsx           # A23: Filter toolbar with IconTooltipButton (<= 220 LOC)
│   │   ├── InboxRow.jsx                        # A23: Output row card (<= 200 LOC)
│   │   ├── OutputMessageBody.jsx               # A24: Metadata dl, parity, Prev/Next nav, 360 toggle (<= 380 LOC)
│   │   └── AdminOutputsBrowser.jsx             # A23: Desktop split-pane + mobile accordion (<= 250 LOC)
│   ├── admin-points/
│   │   ├── adminPointsFormatters.js            # A31: TX_TYPE/FEATURE/BONUS/IP labels & formatters (<= 180 LOC)
│   │   ├── GrantExpiriesBanner.jsx             # A32: Grant expiry schedule banner (<= 120 LOC)
│   │   ├── QuickTopupAndAdjustCards.jsx        # A32: Quick email top-up & custom adjustment cards (<= 220 LOC)
│   │   ├── MemberWalletDirectory.jsx           # A32: Searchable member list, quick top-ups, roles (<= 260 LOC)
│   │   ├── PointTransactionsLedger.jsx         # A33: Filterable transaction ledger table (<= 180 LOC)
│   │   ├── UsageCostsTab.jsx                   # A34: Token/GPU usage cost analytics tab (<= 260 LOC)
│   │   └── IpAuditTab.jsx                      # A34: IP multi-account audit & supplement jump (<= 280 LOC)
│   └── ai-generate/
│       ├── aiGeneratePresets.js                # A41: Presets, roomMediaKeys, prompt builder (<= 250 LOC)
│       ├── GenerationModeForm.jsx              # A42: Image/Panorama mode tabs & style controls (<= 380 LOC)
│       ├── PanoramaDirectionsForm.jsx          # A42: 4-direction capture, floorplan, room dims (<= 300 LOC)
│       ├── SourceMediaStagePanel.jsx           # A43: UploadField, sample loader, mask trigger (<= 340 LOC)
│       ├── TrialRenderHistoryList.jsx          # A44: Prior trial render list & restore (<= 160 LOC)
│       ├── GenerationPreviewCanvas.jsx         # A44: Canvas/MaskEditor/PanoramaViewer/History card (<= 360 LOC)
│       └── EntitlementSettlementBar.jsx        # A45: Points unlock, Stripe/sandbox checkout, download (<= 260 LOC)
└── pages/
    ├── AdminOutputs.jsx                        # A2 facade: Thin shell + backward-compat re-exports (<= 350 LOC)
    ├── AdminPoints.jsx                         # A3 facade: Thin shell + KPI strip + lazy tabs (<= 350 LOC)
    └── AIGenerate.jsx                          # A4 facade: Thin shell composing 5-mode studio (<= 350 LOC)
```

## Acyclic Dependency Matrix (DAG)

Enforced statically by `scripts/test-frontend-architecture-boundaries.mjs`:

| Layer | Allowed Internal Imports | Forbidden Imports / Patterns (Hard Fail) |
| --- | --- | --- |
| **L1: `api/` & `contracts/`** | `@/lib/deploymentConfig`, `@/lib/structuredSpaceApi`, `contracts/*` | `hooks/*`, `components/*`, `pages/*` |
| **L2: `hooks/{admin-outputs,admin-points,ai-generate}/`** | `api/*`, `contracts/*`, `@/lib/authContext`, `@/lib/localStore`, `@/components/ai-generate/aiGeneratePresets`, `@/components/admin-points/adminPointsFormatters`, `@/components/admin-outputs/outputFormatters` | `pages/*`, presentational JSX components (`*Tab.jsx`, `*Panel.jsx`, `*Browser.jsx`, `*Canvas.jsx`) |
| **L3: `components/{admin-outputs,admin-points,ai-generate}/`** | `contracts/*`, `components/IconTooltipButton`, `components/AdminPanorama360Viewer`, `components/ai/*`, `components/ui/*`, same-domain formatters/presets | Direct `fetch(` calls, `pages/*`, `hooks/*` state-fetching side effects (receive state/callbacks via props), native `title=` on `<IconTooltipButton>` |
| **L4: `pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx`** | Domain `hooks/*`, domain `components/*`, `IconTooltipButton`, `useAuth`, `ui/*` | Direct `fetch(` calls, `> 350` LOC |

**Additional Static Guard Rules**:
1. Zero circular imports across `src/{api,contracts,hooks,components,pages}/**`.
2. Zero `<IconTooltipButton ... title=...>` occurrences anywhere under `src/**`.
3. Pure text-only buttons (`返回點數後台`, `載入更多`, `返回畫布`) remain free of injected icons.
4. `src/data/styleTestImageManifest.js` SHA-256 equals `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c`.

## Decisions

- **DD-1: Extract Shared Typed API Layer (`A11`) Before Decomposing Pages** — Consolidate raw `fetch()` calls from `AdminOutputs.jsx`, `AdminPoints.jsx`, and `AIGenerate.jsx` into `src/api/*` + `src/contracts/frontendOutcomeContracts.js` so hooks stay testable offline without DOM mounting and presentational components remain pure prop-driven views.
- **DD-2: Preserve `AdminOutputs.jsx` Named Re-Exports for SSR UI Tests** — `local-api/test-admin-outputs-ui.mjs` imports `src/pages/AdminOutputs.jsx` and renders `MessageBody`, `InboxRow`, `AdminOutputsBrowser`, `AdminOutputsFilterBar`, `useIsDesktop`, `featureLabel`, `formatGpuHardware`, `toDisplayText`, `refundSummary`, `isPanorama360Item`, and `DEFAULT_ADMIN_OUTPUTS_FILTERS`. `AdminOutputs.jsx` will re-export these symbols from their extracted leaf modules so `test-admin-outputs-ui.mjs` stays 11/11 green at every commit.
- **DD-3: Isolate `AdminOutputs` Media Queue & Keyboard Rules in Dedicated Hooks (`A21`/`A22`)** — Keep `enqueueImageFetch` concurrency limiting and `Escape`/`ArrowLeft`/`ArrowRight` listeners (respecting `event.__iconTooltipDismissed` from `IconTooltipButton` and `document.fullscreenElement` from `AdminPanorama360Viewer`) inside `src/hooks/admin-outputs/` instead of inside JSX components.
- **DD-4: Consolidate `AdminPoints` Lazy Tab State & Self-Wallet Sync (`A31`)** — Extract `useAdminPointsConsole.js` so `members`/`transactions`, `usage-costs`, `ip-audit`, and `point-grants/expiries` loaders share unified error/loading notices, and `IpAuditTab` manual supplement jump flows cleanly into `PointAdjustmentPanel`.
- **DD-5: Split `AIGenerate` Around 5-Mode Form/Stage vs Polling/Settlement (`A41`–`A45`)** — Separate `useAiGenerationSession` (draft/localStorage/media context) and `useGenerationPolling` (async task/trial polling & entitlement check) from 5-mode UI panels (`GenerationModeForm`, `PanoramaDirectionsForm`, `SourceMediaStagePanel`, `GenerationPreviewCanvas`, `EntitlementSettlementBar`), reusing existing `StagingMaskEditor`, `PanoramaViewer`, `ProjectRevisionPicker`, and `RecentRevisionLauncher`.
- **DD-6: Strict `IconTooltipButton` + Pure-Text Split (`AGENTS.md`)** — Enforce `IconTooltipButton` (no native `title`, `aria-label={label}`, portaled tooltip, `extractDisabledWrapperClasses`) on every icon+text action button, while leaving pure text-only buttons (`返回點數後台`, `載入更多`, `返回畫布`) untouched.
- **DD-7: Strict Build Command Safety (`./node_modules/.bin/vite build`)** — All verification gates invoke `./node_modules/.bin/vite build` rather than `npm run build` because `package.json` `prebuild` executes `scripts/build-style-test-image-manifest.mjs`, which would overwrite `src/data/styleTestImageManifest.js`.

## Risks / Trade-offs

- **Risk: Breaking `local-api/test-admin-outputs-ui.mjs` esbuild SSR bundle during Slice 1** — Mitigation: Re-export all 12 symbols from `src/pages/AdminOutputs.jsx` and run `node --test local-api/test-admin-outputs-ui.mjs` immediately after every extracted submodule.
- **Risk: Regressing `IconTooltipButton` Escape key interaction with `AdminOutputs` preview close or fullscreen 360° viewer** — Mitigation: Keep `event.__iconTooltipDismissed` and `document.fullscreenElement` guards covered in characterization tests and verify with Playwright on desktop & mobile in Slice 4.
- **Risk: Accidental `npm run build` invocation rewriting `styleTestImageManifest.js`** — Mitigation: Encode explicit manifest SHA-256 check inside `scripts/test-frontend-architecture-boundaries.mjs` and `tasks.md` gate commands.
- **Risk: Regressing `AIGenerate` anonymous trial quota, `localStorage` recovery, or 5-mode payload fields** — Mitigation: Add Slice 0 characterization unit tests for `aiGeneratePresets` / `buildResolvedPrompt` / `useGenerationPolling` state transitions before moving JSX out of `AIGenerate.jsx`.

## Critical Files

- `src/pages/AIGenerate.jsx` — 2,022-line monolith (12 `fetch()` calls at L403–1235, 5 AI modes, `StagingMaskEditor` at L1856, `PanoramaViewer` at L1900, 11 `IconTooltipButton` usages); target `<= 350` LOC shell.
- `src/pages/AdminPoints.jsx` — 1,311-line monolith (`UsageCostsTab` at L109–326, `IpAuditTab` at L327–568, `authFetch` loaders at L639–686, adjustment panel at L1022); target `<= 350` LOC shell.
- `src/pages/AdminOutputs.jsx` — 926-line monolith (`useIsDesktop` at L57, queue at L141–173, `MessageBody` at L281, `InboxRow` at L536, `AdminOutputsBrowser` at L608, `AdminOutputsFilterBar` at L691, keyboard handler at L824–848); target `<= 350` LOC shell.
- `src/components/IconTooltipButton.jsx` — 128-line UI button SSOT (`extractDisabledWrapperClasses` at L11, `IconTooltipProvider` at L23, `IconTooltipButton` at L41, `event.__iconTooltipDismissed` at L97); untouched.
- `src/lib/structuredSpaceApi.js` — 393-line API helper library (`getAdminOutputs` at L376, `fetchAdminOutputImage` at L385, `getAdminMembers`/`adminTopupMember`/`getAdminPointTransactions` at L333–373, `unlockAiTaskWithPoints` at L325).
- `src/lib/authContext.jsx` — 449-line auth & points wallet context (`useAuth`, `authFetch`, `refreshPoints`, `pointsPricing`, `pointsBalance`).
- `src/data/styleTestImageManifest.js` — Frozen Taiwan-25 style test image manifest (`sha256: 16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c`); untouched.
- `local-api/test-admin-outputs-ui.mjs` — 456-line esbuild + React SSR characterization test suite (`11/11` passing baseline).
