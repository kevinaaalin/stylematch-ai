# Proposal: architecture_idef0-modularization

## Why

After 72+ hours of rapid feature additions and reactive hotfixes across `/home/pkcs12/products/twcid/stylematchai`, structural coupling in the backend has produced a recurring whack-a-mole regression pattern: fixing one AI generation path or warm-VM behavior silently breaks or drifts from sibling paths.

Measured structural evidence from the current codebase:
- **Backend monolith (`local-api/server.mjs`, 8,213 lines)**: Mixes HTTP routing, CORS/auth/OIDC/Google identity, points ledger wiring, media/PDF/WebDAV ingestion, 5 AI generation modes (`createImageTask` alone spans lines 3251–4658, 1,407 lines in a single function), 360° cubemap panorama orchestration (`runPano360CubemapPolesPipeline`, lines 2863–3057), floorplan 1:1 object-lock harness invocation, StyleTest background email delivery, proposal snapshots, and iSAFE R5.2/R9 governance endpoints across 40+ SQLite tables.
- **Two duplicated, incompatible VGPU clients (3,839 lines combined)**: `local-api/videomcp-adapter.mjs` (2,154 lines, stdio `vgpumcp-client` + WebDAV `dav.sock` + SQLite `stylematch_video_render_jobs`) and `local-api/vgpumcp-txt2img-provider.mjs` (1,685 lines, Node HTTPS / Bun service runner + in-memory `tokenCache`), causing real production incidents:
  1. **Dual-table duplicate rows in `AdminOutputs`**: `server.mjs` inserts into `ai_image_tasks` while `videomcp-adapter.mjs` inserts into `stylematch_video_render_jobs` (up to 3 extra rows per 360° cubemap task for `stage1`, `zenith`, and `nadir`), forcing `local-api/admin-outputs.mjs:298-456` to run a 160-line heuristic deduplication merger (`mergeTasksAndRenders`).
  2. **`warm-renew` vs adapter mismatch**: `local-api/server.mjs:1021-1027` wires `createWarmManager` solely to `vgpuTxt2ImgProvider`, while `videomcp-adapter.mjs:1885-1896` defines a separate `warmRenew()` targeting `accountList[0]` over stdio with different behavior.
  3. **`token_near_expiry` buffer discrepancy**: `vgpumcp` enforces a `600s` warm shutdown margin; `vgpumcp-txt2img-provider.mjs:35-36` enforces `DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS = 900` (15m) and `WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS = 1500` (25m), whereas `videomcp-adapter.mjs` relies passively on `vgpumcp-client` startup without a unified OAuth token pool or margin contract.
  4. **Copy-pasted `runPoleRender` / `render` payload drift**: `sdxl_inpaint` rejects `render.width`/`render.height` (`VMCP_RENDER_PARAM_OUT_OF_RANGE`, see `local-api/comfy-parity.mjs:266` and `local-api/server.mjs:2985-2995`, `3855`, `4290`) whereas `sdxl_img2img` requires them, causing repeated payload regressions across duplicated call sites.
- **Frontend monoliths queued for Phase 2**: `src/pages/AIGenerate.jsx` (2,022 lines), `src/pages/AdminPoints.jsx` (1,311 lines), and `src/pages/AdminOutputs.jsx` (926 lines) exhibit the same monolith pressure and are cleanly scoped to Phase 2 after Phase 1 stabilizes backend contracts.

## Original Requirement Wording (Baseline)

- "User (`Yeats`) mandated a real IDEF0 Modularization of `/home/pkcs12/products/twcid/stylematchai`: full-site top-level A-0 / A0 IDEF0 functional decomposition covering the whole platform, with Phase 1 focusing on Backend Core modularization (decomposing `server.mjs` 8,213 lines + unifying the two duplicated VGPU clients into ONE canonical VGPU Gateway), using Strangler-Fig incremental slicing where every extracted slice carries unit + integration + architecture-boundary guard tests (`0 fail`) before moving to the next slice; NO production deploy or live burn-in test during planning."

## Requirement Revision History

- 2026-11-26: Initial proposal authored from targeted codebase archaeology (`local-api/server.mjs`, `videomcp-adapter.mjs`, `vgpumcp-txt2img-provider.mjs`, `points-ledger.mjs`, `admin-outputs.mjs`, `vgpu-warm-policy.mjs`, `vgpu-account-selection.mjs`, `floorplan-object-lock-harness.mjs`, `src/pages/{AIGenerate,AdminPoints,AdminOutputs}.jsx`).

## Effective Requirement Description

1. Establish an authoritative full-platform IDEF0 (`A-0` / `A0` 6-box functional decomposition with `A4` and `A5` child decompositions) and GRAFCET runtime state machine (`S0`–`S7`) as the single architectural source of truth before touching runtime code.
2. Execute **Phase 1 (Backend Core)** via 5 incremental Strangler-Fig slices (`Slice 0`–`Slice 4`):
   - Enforce an Acyclic Dependency Matrix (DAG) via automated architecture-boundary guard tests (`local-api/test-architecture-boundaries.mjs`).
   - Unify `videomcp-adapter.mjs` + `vgpumcp-txt2img-provider.mjs` + `vgpu-account-selection.mjs` + `vgpu-warm-policy.mjs` into ONE canonical `A4` VGPU Compute Gateway (`local-api/modules/vgpu-gateway/`).
   - Extract all 5 AI generation modes (`txt2img`, `img2img`, `inpaint`, `floorplan-lock`, `pano360-cubemap`) plus `style-test`/`proposal` into pluggable `A5` pipeline modules (`local-api/modules/pipelines/`) orchestrated by one GRAFCET job runner.
   - Extract `A1` auth (`local-api/modules/auth/`), `A2` ledger facade (`local-api/modules/ledger/`), `A3` media (`local-api/modules/media/`), `A6` outputs (`local-api/modules/outputs/`), and HTTP route handlers until `local-api/server.mjs` is a thin composition root (`< 500` lines).
3. Defer **Phase 2 (Frontend Monoliths)** (`src/pages/AIGenerate.jsx`, `AdminPoints.jsx`, `AdminOutputs.jsx`) cleanly until Phase 1 exits green, preserving API response contracts.

## Scope

### IN
- Full-site top-level IDEF0 (`A-0` / `A0` boxes `A1`–`A6`) + child decompositions (`A41`–`A44`, `A51`–`A56`) and rendered SVGs.
- Unified runtime GRAFCET (`S0`–`S7` + SubGrafcets for `A4` dispatch and `A5` post-processing) and rendered SVG.
- Phase 1 Backend Core modularization blueprint (`local-api/modules/{auth,ledger,media,vgpu-gateway,pipelines,outputs,routes}/`), DAG boundary rules, canonical outcome/error codomain, and Strangler-Fig Slices 0–4.
- Phase 2 Frontend modularization interface boundary reservation (`A6` SPA consumers).

### OUT
- Editing any `local-api/*.mjs` or `src/**` runtime files during this planning work order.
- Refactoring `src/pages/{AIGenerate,AdminPoints,AdminOutputs}.jsx` internals (queued for Phase 2).
- Modifying `beta` branch/environment, CT100 `www` production deployment, or running live GPU burn-in tests during planning.
- Changing wallet math, point pricing, or year-end expiry rules in `local-api/points-ledger.mjs`.
- Modifying `src/data/styleTestImageManifest.js` or `scripts/build-style-test-image-manifest.mjs`.

## Non-Goals

- Rewriting SQLite to PostgreSQL during Phase 1 modularization (keep existing SQLite schema compatibility and single-write projections).
- Changing external REST endpoint paths or breaking frontend/test API contracts during Strangler-Fig extraction.
- Introducing new runtime frameworks (Express/Fastify) — keep zero-dependency Node `http` + `node:sqlite` + ESM modules.

## Constraints

- **Hard Safety Rails**:
  - `beta` environment and branch remain untouched throughout Phase 1 slicing.
  - `src/data/styleTestImageManifest.js` remains untouched.
  - `local-api/points-ledger.mjs` wallet atomicity (`BEGIN IMMEDIATE`, `spendForFeature`, `refundFeature`) and `point_grant_expiries` invariants remain untouched.
- **Strangler-Fig Gate**: Every extracted slice must pass unit + integration + `local-api/test-architecture-boundaries.mjs` (`0 fail`) before the next slice begins.
- **Architecture Rule**: Only `A4` (`local-api/modules/vgpu-gateway/`) may import or spawn `vgpumcp` transport (`vgpumcp/service`, `vgpumcp-client`, HTTPS MCP, or `dav.sock`); pipelines (`A5`) and routes (`server.mjs` / `routes/`) MUST NOT construct raw `vgpumcp` payloads or manage OAuth tokens.
- **Exit Criteria**:
  1. `local-api/server.mjs` reduced from 8,213 lines to `< 500` lines.
  2. Single unified `vgpu-gateway` with one OAuth token pool (`>= 900s` / `1500s` margins), one 8-account unpinned selector, one warm-VM lease manager (`1h`–`4h` dynamic TTL), and one canonical receipt schema.
  3. Zero cross-module circular imports and zero DAG boundary violations (`test-architecture-boundaries.mjs` green).
  4. 100% green offline test suite (`local-api/test-*.mjs` + `npm test`) + single unified 5-mode live verification on 4h warm VM at Slice 4 cutover.

## What Changes

- **Plan Package Artifacts (`plans/architecture_idef0-modularization/`)**: Complete `proposed` → `designed` → `planned` specification package with IDEF0, GRAFCET, sequence, data-schema, test-vectors, error codomain, observability, design decisions, and Strangler-Fig tasks.
- **Target Backend Architecture (executed in subsequent Slices 0–4)**:
  - Decompose `local-api/server.mjs` into `local-api/modules/{auth,ledger,media,vgpu-gateway,pipelines,outputs,governance,routes}/`.
  - Consolidate `videomcp-adapter.mjs` + `vgpumcp-txt2img-provider.mjs` + `vgpu-account-selection.mjs` + `vgpu-warm-policy.mjs` into `local-api/modules/vgpu-gateway/`, leaving thin legacy export shims until all callers migrate.
  - Replace ad-hoc `createImageTask` branches with a single GRAFCET-driven `job-runner.mjs` and 5+1 pluggable mode pipelines (`txt2img`, `img2img`, `inpaint`, `floorplan-lock`, `pano360-cubemap`, `style-test-proposal`).
  - Eliminate dual-table drift by projecting unified outputs from `ai_image_tasks` as the single source of truth in `local-api/modules/outputs/`.

## Capabilities

### New Capabilities
- `architecture-dag-guard`: Automated static import-graph and boundary enforcement test (`local-api/test-architecture-boundaries.mjs`) proving acyclic dependencies across `A1`–`A6`.
- `unified-vgpu-gateway`: Single canonical `A4` gateway unifying token refresh (`900s`/`1500s` margins), unpinned 8-account selection, warm-VM lease lifecycle (`1h`–`4h`), MCP/HTTPS/WebDAV transport, and normalized spend receipts.
- `pluggable-generation-pipelines`: Isolated `A5` mode modules (`txt2img`, `img2img`, `inpaint`, `floorplan-lock`, `pano360-cubemap`, `style-test-proposal`) executed under a single GRAFCET state-machine runner with atomic hold/commit/refund guarantees.

### Modified Capabilities
- `server-composition-root`: `local-api/server.mjs` transitions from an 8,213-line monolith to a `< 500`-line composition root wiring `A1`–`A6` modules and route groups.
- `outputs-projection`: `A6` (`local-api/modules/outputs/`) eliminates dual-table duplication (`ai_image_tasks` vs `stylematch_video_render_jobs`) by consolidating all AI job state into one canonical task ledger.

## Impact

- **Backend (`local-api/`)**: Affects `server.mjs`, `videomcp-adapter.mjs`, `vgpumcp-txt2img-provider.mjs`, `vgpu-account-selection.mjs`, `vgpu-warm-policy.mjs`, `admin-outputs.mjs`, `floorplan-object-lock-harness.mjs`, `style-test-delivery-queue.mjs`, and `points-ledger.mjs` (facade wrapper only; internal ledger math unchanged).
- **Tests (`local-api/test-*.mjs`, `scripts/validate-*.mjs`)**: Existing offline test suites remain green at every slice via backward-compatible shims until cutover; new `test-architecture-boundaries.mjs` and per-slice unit/integration tests added during execution.
- **Frontend (`src/`)**: Zero breaking API changes in Phase 1; Phase 2 frontend modularization of `AIGenerate.jsx`, `AdminPoints.jsx`, and `AdminOutputs.jsx` consumes stabilized `A6` contracts.
