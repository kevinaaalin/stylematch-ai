# Errors: frontend_pages-modularization

## Outcome Codomain

Every functional module (`A1`–`A4`) and GRAFCET runtime flow (`S0`–`S5`) MUST resolve to a discriminated outcome from this exhaustive codomain. Bare booleans or silent `null` returns must not collapse `ok`, `failed`, `empty`, `not-run`, and `indeterminate`.

| Module | Value | Class | Means | Emitted at |
| ------ | ----- | ----- | ----- | ---------- |
| A1 (`api` & `guard`) | `boundary_and_api_ok` | ok | Static DAG/UI guard passed or REST response parsed cleanly | `scripts/test-frontend-architecture-boundaries.mjs:analyzeFrontendBoundaries` |
| A1 (`api` & `guard`) | `boundary_or_api_failed` | failed | DAG violation, component `fetch()`, native `title`, LOC ceiling exceeded, or HTTP `4xx`/`5xx` error | `src/contracts/frontendOutcomeContracts.js:createOutcome` |
| A1 (`api` & `guard`) | `api_empty_payload` | empty | HTTP `200` succeeded with 0 records or empty capabilities list | `src/contracts/frontendOutcomeContracts.js:createOutcome` |
| A1 (`api` & `guard`) | `guard_not_run_unmigrated` | not-run | Pre-slice target file skipped only when transitional `split:` applies in `planned`/`implementing` | `scripts/test-frontend-architecture-boundaries.mjs:analyzeFrontendBoundaries` |
| A1 (`api` & `guard`) | `n/a (static AST scan and fetch status decode are deterministic)` | indeterminate | AST scan and HTTP response decoding terminate deterministically | `n/a (deterministic static/HTTP evaluation)` |
| A2 (`AdminOutputs`) | `outputs_loaded` | ok | Inbox items or authenticated output image blob rendered cleanly | `src/hooks/admin-outputs/useAdminOutputsInbox.js:load` |
| A2 (`AdminOutputs`) | `outputs_load_failed` | failed | `401`/`403` `ADMIN_REQUIRED`, network error, or blob decode failure | `src/hooks/admin-outputs/useAdminOutputsInbox.js:load` |
| A2 (`AdminOutputs`) | `outputs_inbox_empty` | empty | Query succeeded and matched 0 output rows for active filters | `src/components/admin-outputs/AdminOutputsBrowser.jsx:renderEmpty` |
| A2 (`AdminOutputs`) | `outputs_fetch_skipped_unauth` | not-run | Query skipped while `authLoading` is true or user lacks `isAdmin` | `src/hooks/admin-outputs/useAdminOutputsInbox.js:useEffect` |
| A2 (`AdminOutputs`) | `n/a (cursor pagination resolves synchronously on HTTP settle)` | indeterminate | Inbox list state settles on response completion or catch | `n/a (request settles to ok/empty/failed)` |
| A3 (`AdminPoints`) | `console_action_settled` | ok | Tab dataset loaded or top-up/adjustment/role mutation committed | `src/hooks/admin-points/useAdminPointsConsole.js:loadConsoleData` |
| A3 (`AdminPoints`) | `console_action_failed` | failed | Invalid top-up amount, `ADMIN_REQUIRED`, or ledger mutation error | `src/hooks/admin-points/useAdminPointsConsole.js:handleCustomAdjustSubmit` |
| A3 (`AdminPoints`) | `console_tab_empty` | empty | Member search, transaction filter, usage-costs, or IP audit returned 0 rows | `src/components/admin-points/PointTransactionsLedger.jsx:renderEmpty` |
| A3 (`AdminPoints`) | `console_tab_lazy_idle` | not-run | Inactive tab (`costs` or `ip-audit`) fetch deferred until tab selection | `src/hooks/admin-points/useAdminPointsConsole.js:useEffect` |
| A3 (`AdminPoints`) | `n/a (admin wallet mutations use synchronous HTTP request/response)` | indeterminate | Admin wallet mutations commit or fail within single HTTP request | `n/a (synchronous HTTP mutation)` |
| A4 (`AIGenerate`) | `generation_completed` | ok | Task or trial render reached `completed` with valid output image URL | `src/hooks/ai-generate/useGenerationPolling.js:pollTask` |
| A4 (`AIGenerate`) | `generation_failed` | failed | Mode validation failed, `POINTS_INSUFFICIENT`, or compute task failed | `src/hooks/ai-generate/useGenerationPolling.js:startGeneration` |
| A4 (`AIGenerate`) | `generation_history_empty` | empty | `trialHistory` or project media picker has 0 prior items | `src/components/ai-generate/TrialRenderHistoryList.jsx:renderEmpty` |
| A4 (`AIGenerate`) | `generation_submit_gated` | not-run | Submit disabled by missing source media, insufficient mask coverage, or quota exhausted | `src/hooks/ai-generate/useAiGenerationSession.js:disableReasons` |
| A4 (`AIGenerate`) | `generation_polling_pending` | indeterminate | Async task remains `queued`/`running` across poll window with monotonic `updatedAtMs` | `src/hooks/ai-generate/useGenerationPolling.js:pollTask` |

## Error Catalogue

| Code | Condition | Surface | Recovery |
| ---- | --------- | ------- | -------- |
| `FRONTEND_DAG_VIOLATION` | Module imports upward (e.g. `components` -> `pages` or `api` -> `hooks`) or forms a cycle | `scripts/test-frontend-architecture-boundaries.mjs` (exit 1) | Move shared helpers/types down to `contracts/` or `api/` |
| `COMPONENT_DIRECT_FETCH` | Presentational component (`src/components/**`) or modularized page shell calls `fetch(` directly | `scripts/test-frontend-architecture-boundaries.mjs` (exit 1) | Move HTTP call into `src/api/*` and trigger via `src/hooks/*` |
| `ICON_TOOLTIP_NATIVE_TITLE` | `<IconTooltipButton>` or icon+text action button sets native `title=` or omits `label` | `scripts/test-frontend-architecture-boundaries.mjs` / `test-admin-outputs-ui.mjs` (exit 1) | Remove `title` prop and pass accessible `label` to `IconTooltipButton` |
| `PAGE_SHELL_LOC_EXCEEDED` | Modularized `AdminOutputs.jsx`, `AdminPoints.jsx`, or `AIGenerate.jsx` exceeds `350` LOC | `scripts/test-frontend-architecture-boundaries.mjs` (exit 1) | Extract remaining hook state or JSX subviews into `src/hooks/` or `src/components/` |
| `LEAF_MODULE_LOC_EXCEEDED` | Extracted hook/component/API leaf exceeds `450` LOC | `scripts/test-frontend-architecture-boundaries.mjs` (exit 1) | Split cohesive sub-responsibility in `idef0.json` before splitting code |
| `MANIFEST_CHECKSUM_DRIFT` | `src/data/styleTestImageManifest.js` SHA-256 differs from `16c3701e...c50e2c` (e.g. accidental `npm run build`) | `scripts/test-frontend-architecture-boundaries.mjs` (exit 1) | Restore `styleTestImageManifest.js` and use `./node_modules/.bin/vite build` only |
| `ADMIN_REQUIRED` | Non-admin or unauthenticated user opens `AdminOutputs` or `AdminPoints` | `403` guard card with `openAuthModal` / Home link | Sign in with `headquarter` admin account |
| `OUTPUT_IMAGE_FETCH_FAILED` | Authenticated blob request for output/before/thumb returns non-OK | `AuthImagePanel` inline error badge (`A22`) | Retry refresh or inspect backend `/api/v1/admin/outputs` asset path |
| `MASK_COVERAGE_INSUFFICIENT` | `stagingMode` (`inpaint`) enabled with painted mask area outside valid range | Disabled generate button reason banner (`A43`/`A42`) | Paint region on `StagingMaskEditor` or request `/mask-suggestions` |
| `POINTS_INSUFFICIENT` | Member points balance below feature cost on generation or unlock | Inline rose alert + link to `/Profile?tab=points` (`A45`) | Top up points or run Stripe/sandbox checkout |
| `POLL_INDETERMINATE_TIMEOUT` | Polling `ai_image_tasks` or `videomcp/renders` exceeds client poll budget | `generation_polling_pending` UI notice with `updatedAtMs` (`A41`) | Keep task ID in `sessionStorage`, refresh status manually without double-charging |
