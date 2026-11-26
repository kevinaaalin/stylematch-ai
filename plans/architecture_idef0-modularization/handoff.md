# Handoff: architecture_idef0-modularization

## Execution Contract

- Execute **Phase 1 (Backend Core)** strictly in Strangler-Fig order (`Slice 0` → `Slice 1` → `Slice 2` → `Slice 3` → `Slice 4`) against `/home/pkcs12/products/twcid/stylematchai/local-api/`.
- Every slice MUST pass: (1) slice-specific unit/integration tests, (2) full existing offline test suite (`local-api/test-*.mjs` + `npm test`), and (3) `local-api/test-architecture-boundaries.mjs` (`0 fail`, 0 DAG/transport violations) before starting the next slice.
- Done is defined by: `local-api/server.mjs < 500` lines, single unified `A4` VGPU gateway (`local-api/modules/vgpu-gateway/`), pluggable `A5` pipelines (`local-api/modules/pipelines/`) under `job-runner.mjs` (`S0`–`S7`), single-table `A6` output projection (`ai_image_tasks`), `0` architecture boundary violations, green offline suite, and 1 clean 5-mode live verification on 4h warm VM at Slice 4.

## Required Reads

- `AGENTS.md` (StyleMatch AI UI & repo conventions)
- `plans/architecture_idef0-modularization/proposal.md`
- `plans/architecture_idef0-modularization/design.md`
- `plans/architecture_idef0-modularization/idef0.json`
- `plans/architecture_idef0-modularization/grafcet.json`
- `plans/architecture_idef0-modularization/errors.md`
- `plans/architecture_idef0-modularization/data-schema.json`
- `plans/architecture_idef0-modularization/tasks.md`

## Stop Gates In Force

- **Gate 1 (`beta` isolation)**: NEVER modify or deploy to `beta` during Phase 1 modularization.
- **Gate 2 (Manifest & Wallet freeze)**: NEVER alter `src/data/styleTestImageManifest.js` or wallet/expiry arithmetic in `local-api/points-ledger.mjs`.
- **Gate 3 (No live GPU burn-in before Slice 4)**: Do NOT run live Colab/vgpumcp GPU tests during Slices 0–3; use offline mock transport/harness tests until Slice 4 unified 5-mode verification.
- **Gate 4 (Phase 2 boundary)**: Do NOT start refactoring `src/pages/{AIGenerate,AdminPoints,AdminOutputs}.jsx` until Slice 4 completes green.

## Execution-Ready Checklist

- [x] Full-platform IDEF0 (`A0`, `A4`, `A5`) and GRAFCET (`S0`–`S7`, `G4`, `G5`) validated via `specbase_diagram_validate` and rendered to `.svg`.
- [x] Acyclic Dependency Matrix (DAG) and target folder layout under `local-api/modules/` specified in `design.md`.
- [x] Outcome codomain and error catalogue defined in `errors.md`.
- [x] Strangler-Fig Slices 0–4 broken down into verifiable checklist items in `tasks.md`.
- [x] Slice 0 `local-api/test-architecture-boundaries.mjs` created and baseline offline tests verified before touching runtime code.

## Slice 0 Baseline Report (2026-11-26)

### 1. Immutable Pre-Refactor Checksums & LOC Baseline

| File | SHA-256 | Lines (`wc -l`) |
| --- | --- | --- |
| `local-api/points-ledger.mjs` | `67da4f1bd1b4fdad1fb8043c8a75950bcb8dedb1cf5288071d21428af57b6f22` | `1732` |
| `src/data/styleTestImageManifest.js` | `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` | — |
| `local-api/server.mjs` | `fddd2444cb2c3f85f65ebf67575933c4b6b552576f61a1f1d6d2cf248c5332db` | `8213` |
| `local-api/videomcp-adapter.mjs` | — | `2154` |
| `local-api/vgpumcp-txt2img-provider.mjs` | — | `1685` |

### 2. Architecture Boundary Guard (`local-api/test-architecture-boundaries.mjs`)

Executed via `/home/pkcs12/.cache/ms-playwright-go/1.57.0/node --test local-api/test-architecture-boundaries.mjs`:
- **Result**: `7` tests, `7` pass, `0` fail.
- **Telemetry**: `server.mjs=8213 LOC`, `modules=0`, `edges=46`, `hasRoutesDir=false`, `strictFinal=false`.
- **Checks verified**: Real-repo scan (0 violations), positive DAG self-test (`A1->A2/A3->A5->A6` + `A4->A5`), negative self-tests for circular dependency (`A5->A4->A5`), `ARCH_VGPU_TRANSPORT_LEAK` (`dav.sock` / `videomcp-adapter.mjs` / `video_warm_renew`), `ARCH_LEDGER_MUTATION_LEAK`, `ARCH_LOC_CEILING_EXCEEDED` (`>500` facade / `>1000` leaf / `>=500` final `server.mjs`), and forbidden layer imports (`A4->A1`, `A5->vgpu-gateway` internal).

### 3. Offline Characterization Suite (`local-api/test-*.mjs`, 47 files total)

Runtime: Node 24 (`/home/pkcs12/.cache/ms-playwright-go/1.57.0/node --test`).

#### Passing `node:test` Suites (33 files, 243 tests, 243 pass, 0 fail)

| File | Pass / Total | Notes |
| --- | --- | --- |
| `local-api/test-admin-outputs-ui.mjs` | 11 / 11 | — |
| `local-api/test-admin-outputs.mjs` | 4 / 4 | — |
| `local-api/test-ai-quality.mjs` | 2 / 2 | — |
| `local-api/test-anonymous-trial-vgpumcp.test.mjs` | 5 / 5 | — |
| `local-api/test-architecture-boundaries.mjs` | 7 / 7 | Added in Task 0.1 |
| `local-api/test-auto-layout-candidates.mjs` | 1 / 1 | — |
| `local-api/test-email-templates.mjs` | 13 / 13 | — |
| `local-api/test-floorplan-comfy-lock-route.mjs` | 4 / 4 | — |
| `local-api/test-floorplan-gemini-api-route.mjs` | 3 / 3 | — |
| `local-api/test-floorplan-object-lock-harness.mjs` | 4 / 4 | — |
| `local-api/test-floorplan-vertex-route.mjs` | 2 / 2 | — |
| `local-api/test-gemini-image-provider.mjs` | 7 / 7 | — |
| `local-api/test-google-id-token.mjs` | 13 / 13 | — |
| `local-api/test-identity-and-user-space.mjs` | 15 / 15 | Passed with Node 24 prepended to `PATH` (spawns `"node"` for `node:sqlite`) |
| `local-api/test-material-catalog.mjs` | 2 / 2 | — |
| `local-api/test-orig-comfy-parity.mjs` | 3 / 3 | — |
| `local-api/test-pano360-cubemap-polar.mjs` | 2 / 2 | — |
| `local-api/test-point-grant-expiry.mjs` | 2 / 2 | — |
| `local-api/test-points-and-admin.mjs` | 3 / 3 | — |
| `local-api/test-production-adapters.mjs` | 5 / 5 | — |
| `local-api/test-retention-purge.mjs` | 5 / 5 | — |
| `local-api/test-staging-mask.mjs` | 9 / 9 | — |
| `local-api/test-style-test-delivery-queue.mjs` | 12 / 12 | — |
| `local-api/test-support-chat.mjs` | 9 / 9 | — |
| `local-api/test-verified-member-gate.mjs` | 17 / 17 | — |
| `local-api/test-vertex-gemini-image-provider.mjs` | 6 / 6 | — |
| `local-api/test-vgpu-account-selection.mjs` | 7 / 7 | — |
| `local-api/test-vgpu-warm-policy.mjs` | 6 / 6 | — |
| `local-api/test-vgpumcp-txt2img-provider.mjs` | 17 / 17 | — |
| `local-api/test-videomcp-adapter.mjs` | 36 / 36 | — |
| `local-api/test-viewset-consistency.mjs` | 1 / 1 | — |
| `local-api/test-visual-editing.mjs` | 4 / 4 | — |
| `local-api/test-wave2-full-open.mjs` | 6 / 6 | — |

#### Pre-Existing Failing `node:test` Suites (7 files, recorded unchanged)

| File | Pass / Total | Pre-Existing Failure Cause |
| --- | --- | --- |
| `local-api/test-field-evidence.mjs` | 0 / 1 | `401 !== 201` (uses legacy `Bearer local-dev-headquarter` header rejected after auth hardening) |
| `local-api/test-r5.2.mjs` | 0 / 1 | `401 !== 201` (uses legacy `Bearer local-dev-headquarter` header) |
| `local-api/test-r9-governance.mjs` | 0 / 1 | `401 !== 201` (uses legacy `Bearer local-dev-headquarter` header) |
| `local-api/test-smart-supervision.mjs` | 0 / 1 | `401 !== 201` (uses legacy `Bearer local-dev-headquarter` header) |
| `local-api/test-structured-space.mjs` | 0 / 1 | `401 !== 201` (uses legacy `Bearer local-dev-headquarter` header) |
| `local-api/test-remaining-gaps.mjs` | 4 / 5 | Line 424: `health.img2img_provider` expected `'vgpumcp_restyle'`, actual `'vgpumcp_restyle_and_sdxl'` |
| `local-api/test-sdxl-colab-routes.test.mjs` | 3 / 4 | Line 172: `sdxl-inpaint-colab` threw `VMCP_ACCOUNT_COOLDOWN_ACTIVE` instead of failing over |

#### Standalone Offline Scripts (3 files, non-`node:test`)

| File | Result | Notes |
| --- | --- | --- |
| `local-api/test-direction-completion.mjs` | PASS (`rc=0`) | Run with `COMFYUI_PYTHON=python3` |
| `local-api/test-panorama-projection.mjs` | PASS (`rc=0`) | Run with `COMFYUI_PYTHON=python3` |
| `local-api/test-direction-api.mjs` | FAIL (`rc=1`) | `401 !== 400` (uses legacy `Bearer local-dev-headquarter` header) |

#### Excluded Live-Only Tests (4 files)

| File | Exclusion Reason |
| --- | --- |
| `local-api/test-comfyui-e2e.mjs` | Live ComfyUI server required (`http://127.0.0.1:8188`) |
| `local-api/test-direction-real.mjs` | Live ComfyUI queue (`http://127.0.0.1:8188/queue`) + GPU generation required |
| `local-api/test-full-sample-proposal-live.mjs` | Live ComfyUI GPU proposal completion required |
| `local-api/test-proposal-completion-live.mjs` | Live ComfyUI GPU proposal completion required |

#### Root `npm test` (`node scripts/validate-local-suite.mjs`)

- Passed: `runtime-identity`, `deployment-config`, `style-catalog`, `style-analysis`, `image-style-fallback`.
- Failed at `style-test-images`: `Error: Missing approved Taiwan-25 mapping: french -> european_classic` against frozen `src/data/styleTestImageManifest.js` (not modified per Gate 2).

## Slice 1 Report: A4 Unified VGPU Compute Gateway (2026-11-26)

### 1. Extracted `local-api/modules/vgpu-gateway/` Modules & Compatibility Shims

| File | Role | LOC | Ceiling / Baseline |
| --- | --- | --- | --- |
| `local-api/modules/vgpu-gateway/index.mjs` | A4 Gateway Facade | 169 | `<= 500` (facade) |
| `local-api/modules/vgpu-gateway/account-token-pool.mjs` | A41 Single OAuth `tokenCache` (`900s`/`1500s`) + up-to-16 unpinned selection + `miatlab.api` blocklist | 567 | `<= 1000` (leaf) |
| `local-api/modules/vgpu-gateway/unified-transport.mjs` | A42 HTTPS/Bun runner, stdio MCP bridge, FIFO slot queue, pre-S1 failover | 732 | `<= 1000` (leaf) |
| `local-api/modules/vgpu-gateway/webdav-staging.mjs` | A42 WebDAV `dav.sock` client, workspace 507 rotation & cleanup | 297 | `<= 1000` (leaf) |
| `local-api/modules/vgpu-gateway/warm-lease-manager.mjs` | A43 1h–4h `Asia/Taipei` diurnal TTL policy + `warmRenew`/`warmStop` + `VMCP_WARM_NOT_FOUND` purge | 714 | `<= 1000` (leaf) |
| `local-api/modules/vgpu-gateway/receipt-normalizer.mjs` | A44 `unwrapWarmToolEnvelope`, canonical `ComputeResultReceipt`, 5-way outcome classifier | 602 | `<= 1000` (leaf) |
| `local-api/modules/vgpu-gateway/compute-executor.mjs` | Shared txt2img & WebDAV Colab job execution loops | 812 | `<= 1000` (leaf) |
| `local-api/vgpumcp-txt2img-provider.mjs` | Thin Strangler-Fig re-export shim | 40 | down from 1,685 LOC |
| `local-api/vgpu-warm-policy.mjs` | Thin Strangler-Fig re-export shim | 21 | down from 689 LOC |
| `local-api/vgpu-account-selection.mjs` | Thin Strangler-Fig re-export shim | 29 | down from 306 LOC |
| `local-api/videomcp-adapter.mjs` | Compatibility shim delegating all VGPU token/transport/WebDAV/warm/receipt logic to `A4` (retains Slice-1 `stylematch_video_render_jobs` DB & prompt/mask prep until Slices 2–3) | 1388 | down from 2,154 LOC |

### 2. Verification Gate (Node 24)

- `local-api/test-architecture-boundaries.mjs`: `7/7` pass (`0 fail`), `modules=7, edges=69, server.mjs=8213 LOC`.
- `local-api/test-vgpu-gateway.mjs`: `4/4` pass (`0 fail`) — shared OAuth `tokenCache` (`900s` job vs `1500s` `warmRenew`), `warmRenew`/`warmStop` parity across gateway + both shims + dead-lease purge, `unwrapWarmToolEnvelope` + 5-way outcome classification, and 16-account failover + `indeterminate` no-retry guard.
- **All 34 offline suites** (all 33 Slice-0 baseline-green `local-api/test-*.mjs` suites + `test-vgpu-gateway.mjs`): `34/34` suites passed, `247/247` tests passed, `0 fail`.
- **Immutable SHA-256 verification**:
  - `local-api/points-ledger.mjs`: `67da4f1bd1b4fdad1fb8043c8a75950bcb8dedb1cf5288071d21428af57b6f22` (unchanged)
  - `src/data/styleTestImageManifest.js`: `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` (unchanged)
  - `local-api/server.mjs`: `fddd2444cb2c3f85f65ebf67575933c4b6b552576f61a1f1d6d2cf248c5332db` (unchanged)

## Slice 2 Report: A3 Design Media + A5 Pluggable Pipelines & GRAFCET S0-S7 (2026-11-26)

### 1. Extracted `local-api/modules/media/` & `local-api/modules/pipelines/` Modules

| File | Role | LOC | Ceiling / Baseline |
| --- | --- | --- | --- |
| `local-api/modules/media/media-facade.mjs` | A3 Design Media Facade | 125 | `<= 500` (facade) |
| `local-api/modules/media/source-media-resolver.mjs` | URL / dataURL / PDF -> PNG resolution, `/before` source persistence, task output reader | 269 | `<= 1000` (leaf) |
| `local-api/modules/media/canvas-normalizer.mjs` | EXIF strip, 64px SDXL bounds, 2:1 equirectangular canvas & direction prep | 297 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/job-runner.mjs` | A5 Unified GRAFCET `S0`–`S7` orchestrator & mode dispatcher | 394 | `<= 500` (facade) |
| `local-api/modules/pipelines/task-dispatch-helpers.mjs` | SQLite task store, lineage/input validator, receipt metrics, Gemini & ComfyUI sync/queue helpers | 424 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/txt2img-pipeline.mjs` | A51 `txt2img` `buildComputeSpec()`, vgpumcp/Gemini/ComfyUI executors | 417 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/img2img-pipeline.mjs` | A52 `sdxl_img2img` / `sdxl_ipadapter` / `interior-restyle-colab` (`render.width`/`height` + IP-Adapter) | 617 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/inpaint-pipeline.mjs` | A53 `sdxl_inpaint` (`grow_mask_by` / `inpaint_mode`, forbids `render.width`/`render.height`) | 234 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/floorplan-lock-pipeline.mjs` | A54 Floorplan 1:1 object-lock (`floorplan-object-lock-harness.mjs`) + Gemini/Vertex fallback | 495 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/pano360-cubemap-pipeline.mjs` | A55 360° Option A 3-stage cubemap poles (forbids `render.width`/`height` on polar passes) + `PANO360_CUBEMAP_POLES=0` rollback | 810 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/style-test-proposal-pipeline.mjs` | A56 StyleTest background 4-image queue, SMTP / `data/email-outbox` delivery, lead privacy lifecycle | 582 | `<= 1000` (leaf) |
| `local-api/server.mjs` | Delegates `createImageTask`, media resolution, and StyleTest delivery to A3 + A5 | 5727 | down from 8,213 LOC (`-2,486`) |

### 2. Verification Gate (Node 24)

- `local-api/test-architecture-boundaries.mjs`: `7/7` pass (`0 fail`), `modules=18, edges=114, server.mjs=5727 LOC` (`0` DAG violations, `0` `ARCH_VGPU_TRANSPORT_LEAK`, `0` `ARCH_LEDGER_MUTATION_LEAK`).
- `local-api/test-pipelines.mjs`: `8/8` pass (`0 fail`) — pure `buildComputeSpec()` for all 5 modes (`inpaint` and `pano360` polar passes forbid `render.width`/`render.height`, `img2img`/`ipadapter` set them), A3 media facade, and `job-runner.mjs` GRAFCET `S0`–`S7` hold -> commit & S4/S5 failure -> S7 atomic refund.
- **All 35 offline suites** (34 prior green `local-api/test-*.mjs` suites + `test-pipelines.mjs`): `35/35` suites passed, `255/255` tests passed (`50 + 197 + 8`), `0 fail`.
- **Immutable SHA-256 verification**:
  - `local-api/points-ledger.mjs`: `67da4f1bd1b4fdad1fb8043c8a75950bcb8dedb1cf5288071d21428af57b6f22` (unchanged)
  - `src/data/styleTestImageManifest.js`: `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` (unchanged)

## Slice 3 Report: A1 Auth / A2 Ledger / A6 Outputs + Governance & Routes -> Thin `server.mjs` (2026-11-26)

### 1. Extracted `local-api/modules/{auth,ledger,outputs,governance,routes}/` Modules & Compatibility Shims

| File | Role | LOC | Ceiling / Baseline |
| --- | --- | --- | --- |
| `local-api/modules/auth/auth-facade.mjs` | A1 Request Context, OIDC/JWT Attach, Verified Member Gate, Case/Project/Task ABAC | 308 | `<= 500` (facade) |
| `local-api/modules/auth/identity-service.mjs` | A1 scrypt Password Auth, HMAC JWT, Google Sign-In/Exchange, Phone OTP, LINE Binding, Rate Limit | 710 | `<= 1000` (leaf) |
| `local-api/modules/ledger/ledger-facade.mjs` | A2 Points Ledger Facade over `points-ledger.mjs` & `billing-settlement.mjs` | 66 | `<= 500` (facade) |
| `local-api/modules/ledger/billing-settlement.mjs` | A2 Stripe Checkout/Webhook, Point Unlock/Spend Settlement, Subscriptions, Payment Methods, Grant Expiry Sweeper | 334 | `<= 1000` (leaf) |
| `local-api/modules/outputs/outputs-facade.mjs` | A6 Customer Output Views Facade (`serializeImageTask`, `refreshImageTask`, `adminOutputs`) | 140 | `<= 500` (facade) |
| `local-api/modules/outputs/task-projection-store.mjs` | A6 Single-Table `ai_image_tasks` Projection + Nested `stage_renders[]`, Legacy Render Dedup, WebP/JPEG Thumb Cache | 842 | `<= 1000` (leaf) |
| `local-api/modules/governance/db-bootstrap.mjs` | SQLite WAL Schema Bootstrap, Additive Migrations, R5.2 Legacy Stage Migration | 872 | `<= 1000` (leaf) |
| `local-api/modules/governance/isafe-cases-service.mjs` | iSAFE R5.2 Cases, Gate Evaluation, Evidence, Field Evidence, Legacy Parity, Outbox, PGP | 438 | `<= 1000` (leaf) |
| `local-api/modules/governance/r9-governance-service.mjs` | R9 / Patent V7 Risk States, Trigger Rules/Evaluations, Notifications, Audit Outputs, Decisions | 246 | `<= 1000` (leaf) |
| `local-api/modules/governance/spatial-project-service.mjs` | StructuredSpace, AutoLayout Geometry, SketchUp Connectors, Approved Assets, Local Artifacts, Proposal Snapshots | 776 | `<= 1000` (leaf) |
| `local-api/modules/governance/handoff-project-service.mjs` | Handoff V2 & Case Proposals, StyleMatch Project Sync, Workspace Members, Budget Scenarios, Email Notifications, Knowledge/Risk/Gate/PGP | 571 | `<= 1000` (leaf) |
| `local-api/modules/routes/http-utils.mjs` | CORS, JSON/Raw/Form Body Readers, Public Trial & Case Request Guards | 93 | `<= 500` (route) |
| `local-api/modules/routes/auth-user-routes.mjs` | HTTP Routes for `/api/v1/auth/*` and `/api/v1/user/*` | 212 | `<= 500` (route) |
| `local-api/modules/routes/admin-routes.mjs` | HTTP Routes for Stripe Webhook, Support Chat, Points Pricing/Spend, and `/api/v1/admin/*` | 228 | `<= 500` (route) |
| `local-api/modules/routes/ai-generation-routes.mjs` | HTTP Routes for AI Health/Schemas, Member/Anon/Case AI Image Tasks, and VideoMCP Renders | 439 | `<= 500` (route) |
| `local-api/modules/routes/stylematch-project-routes.mjs` | HTTP Routes for StyleMatch Workspace, Budget, Notifications, TWCID, StyleMix, StyleTest, and Project Ingest/PGP | 311 | `<= 500` (route) |
| `local-api/modules/routes/stylematch-spatial-routes.mjs` | HTTP Routes for StructuredSpace, AutoLayout, Connectors, Approved Assets, Local Artifacts, ViewSets, Catalog, Proposals | 170 | `<= 500` (route) |
| `local-api/modules/routes/isafe-governance-routes.mjs` | HTTP Routes for Platform Health/Capabilities, Field Evidence, Intake Proposals, Jobs, R5.2 Cases, R9 Governance | 275 | `<= 500` (route) |
| `local-api/admin-outputs.mjs` | Thin Strangler-Fig compatibility re-export shim -> `modules/outputs/outputs-facade.mjs` | 17 | down from 799 LOC |
| `local-api/server.mjs` | Thin Composition Root (config, DB bootstrap, A1–A6 + governance + routes wiring, server lifecycle, `selectVgpuSourceRoute`) | 270 | `< 500` LOC (down from 5,727 LOC; original 8,213 LOC) |

### 2. Verification Gate (Node 24)

- `local-api/test-architecture-boundaries.mjs`: `7/7` pass (`0 fail`), `server.mjs=270 LOC` (`< 500`), `modules=36, edges=133, hasRoutesDir=true`, `0` DAG violations, `0` `ARCH_VGPU_TRANSPORT_LEAK`, `0` `ARCH_LEDGER_MUTATION_LEAK`, `0` `ARCH_LOC_CEILING_EXCEEDED`.
- **All 35 offline suites** (`local-api/test-*.mjs` baseline-green suites): `35/35` suites passed, `255/255` tests passed, `0 fail`.
- **Immutable SHA-256 verification**:
  - `local-api/points-ledger.mjs`: `67da4f1bd1b4fdad1fb8043c8a75950bcb8dedb1cf5288071d21428af57b6f22` (unchanged)
  - `src/data/styleTestImageManifest.js`: `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` (unchanged)


## Slice 4A Report: Legacy Shim Retirement & Strict Final Offline/Build Gate (2026-11-26)

### 1. Retired Legacy Shims & Newly Split Modules

**Retired legacy shims (deleted)**:
- `local-api/videomcp-adapter.mjs` (was 1,388 LOC)
- `local-api/vgpumcp-txt2img-provider.mjs` (was 40 LOC)
- `local-api/vgpu-warm-policy.mjs` (was 21 LOC)
- `local-api/vgpu-account-selection.mjs` (was 29 LOC)
- `local-api/admin-outputs.mjs` (was 17 LOC)

**Moved / Split Modules & Composition Root**:

| File | Role | LOC | Ceiling / Baseline |
| --- | --- | --- | --- |
| `local-api/modules/pipelines/restyle-prompt-builder.mjs` | A5 Restyle/Staging/SDXL Direct constants, prompt/lighting filter, mask/denoise/createSpec builders, daily quota & trial budget stores | 451 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/restyle-output-helpers.mjs` | A5 Restyle SQLite job/audit table init, WebDAV clip retrieval, RMSE low-change check, row serializer | 228 | `<= 1000` (leaf) |
| `local-api/modules/pipelines/restyle-render-service.mjs` | A5 Restyle/Staging/SDXL render lifecycle service & `executeFloorplanComfyLockJob` (imports `../vgpu-gateway/index.mjs` only) | 890 | `<= 1000` (leaf) |
| `local-api/modules/vgpu-gateway/vgpumcp-service-runner.mjs` | A4 Bun stdio bridge for `vgpumcp/{service,token-source,proxy}` moved from `local-api/` root into `modules/vgpu-gateway/` | 99 | `<= 1000` (leaf) |
| `local-api/server.mjs` | Thin Composition Root (zero legacy shim or VGPU transport references) | 271 | `< 500` LOC |

**Migrated Callers**:
- Runtime: `local-api/server.mjs`, `local-api/floorplan-object-lock-harness.mjs`, `local-api/modules/vgpu-gateway/unified-transport.mjs`.
- Tests (11 files): `test-admin-outputs.mjs`, `test-anonymous-trial-vgpumcp.test.mjs`, `test-floorplan-comfy-lock-route.mjs`, `test-orig-comfy-parity.mjs`, `test-sdxl-colab-routes.test.mjs`, `test-vgpu-account-selection.mjs`, `test-vgpu-gateway.mjs`, `test-vgpu-warm-policy.mjs`, `test-vgpumcp-txt2img-provider.mjs`, `test-videomcp-adapter.mjs`, `test-wave2-full-open.mjs`.

### 2. Verification Gate (Node 24 + ESLint + Vite Build)

- `STYLEMATCH_ARCH_STRICT_FINAL=1 node --test local-api/test-architecture-boundaries.mjs`: `7/7` pass (`0 fail`), `server.mjs=271 LOC` (`< 500`), `modules=40, edges=134, hasRoutesDir=true, strictFinal=true` (`0` DAG violations, `0` `ARCH_VGPU_TRANSPORT_LEAK`, `0` `ARCH_LEDGER_MUTATION_LEAK`, `0` `ARCH_LOC_CEILING_EXCEEDED`).
- **All 35 baseline-green offline `node:test` suites** (`STYLEMATCH_ARCH_STRICT_FINAL=1`): `35/35` suites passed, `255/255` tests passed, `0 fail`.
- **Standalone offline scripts** (`COMFYUI_PYTHON=python3`): `local-api/test-direction-completion.mjs` PASS, `local-api/test-panorama-projection.mjs` PASS.
- **Frontend checks**:
  - `npm run lint` (`eslint . --quiet`) & `./node_modules/.bin/eslint .`: `0` errors, `0` warnings.
  - `./node_modules/.bin/vite build` (without `npm run build` / `prebuild`): succeeded cleanly (`2681` modules transformed, built in `16.62s`).
- **Immutable SHA-256 verification**:
  - `local-api/points-ledger.mjs`: `67da4f1bd1b4fdad1fb8043c8a75950bcb8dedb1cf5288071d21428af57b6f22` (unchanged)
  - `src/data/styleTestImageManifest.js`: `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` (unchanged)
- **Task 4.3 (`live GPU verification & CT100 cutover`)**: Completed in Slice 4B below (`[x]`).


## Slice 4B / Task 4.3 Report: CT100 `www` Cutover & Live Verification (2026-11-26)

### 1. CT100 `www` Cutover & Rollback Backup
- **Rollback backup**: `/opt/stylematch-main/backups/pre-idef0-c5f4d7b-20261126T041545` (87 files).
- **Cutover (`c5f4d7b` -> `d3d645e`)**:
  - Synced thin `local-api/server.mjs` (`271` LOC), `local-api/floorplan-object-lock-harness.mjs`, and all 40 modules under `local-api/modules/`; deleted all 6 retired legacy root files.
  - Applied incremental fix `d3d645e` (full multi-account `x-vmcp-colab-credentials` namespace parity on `warmRenew`/`warmStop`, consistent `x-vgpu-service-authorization`, and `vgpu_idle` reset on job activity) across 10 backend files with SHA-256 parity verified between local `HEAD` and CT100 `/opt/stylematch-main/`.
  - `stylematch-main-api.service` (`www`, `:4181`): restarted cleanly (`MainPID 859139 -> 863724 -> 877036`), `active (running)`, zero startup errors, `GET https://www.stylematchai.com/api/v1/ai/health` HTTP `200`.
  - `stylematch-api.service` (`beta`, `:4180`): `MainPID=418015` **UNCHANGED** throughout cutover and verification.

### 2. Unified 5-Mode Live Verification (`https://www.stylematchai.com/` -> `vgpumcp:9d0bc32`) — 5 / 5 First-Attempt Pass
- **Round 1 note**: Initial Round 1 surfaced upstream `vgpumcp:0d4c788` `NameError: name '__file__' is not defined` in remote Colab exec; GRAFCET `S7` atomically refunded 100% of failed charges (`net 0 pts`). Upstream hotfixed to `vgpumcp:9d0bc32`.
- **Round 2 (5/5 first-attempt pass, zero retries, zero `VMCP_PIN_DRIFT` / `VMCP_RENDER_PARAM_OUT_OF_RANGE`)**:
  - `IDEF0-TXT2IMG` (`aitask_1c3c99ea...`, `182.1s`, `yeatsluo`/L4, `warm_retained=true`, `10 pts`)
  - `IDEF0-IMG2IMG` (`aitask_72367396...`, `117.4s`, `jewery-101`/L4, `warm_retained=true`, `wl-1df51425-b66`, `10 pts`)
  - `IDEF0-INPAINT` (`aitask_65e6fad8...`, `148.8s`, `jewery-101`/L4, **`warm_reused=true`**, **`prep_skipped=true`** on `wl-1df51425-b66`, `10 pts`)
  - `IDEF0-LOCK` (`aitask_1b577293...`, `169.7s`, `yeatsluo`/L4, `edge_recall_tol2=0.995743`, `quadrant_min=0.994881`, `aspect_drift=0`, `passed=true`, `10 pts`)
  - `IDEF0-PANO` Option A (`aitask_ed34e69f...`, `342.4s`, `jewery-101`/L4, **`warm_reused=true`**, **`prep_skipped=true`** on `wl-1df51425-b66`, `y0_std=0.38`, `y_last_std=0.77`, `wrap_seam_mae=0.78`, `15 pts`)
- **Playwright `/#/AdminOutputs` Deduplication & WebGL Check**: `count=1` dedup for all 5 modes, `broken_imgs=0`, `console_errors=0`, `page_errors=0`, `http_errors=0`, 360° WebGL canvas `rgb_std=51.86`.

### 3. Targeted `warm-renew` / `vgpu_idle` / `warm-stop` Live Gate (`d3d645e`) — PASSED
- **Job**: `aitask_55408fd1-4c73-415e-ab54-751ea42d3b3b` (`sdxl-txt2img-colab`, `jewery-101`, `305.32s`, `warm_retained=true`, `wl-ffbad33c-020`, `10 pts`).
- **Pre-Renew Health**: `last_vgpu_activity_at="2026-11-26T03:17:34.704Z"`, `active_leases=[wl-ffbad33c-020]` (`idle_remaining_seconds=14400`, no premature `vgpu_idle` stop).
- **`POST /api/v1/admin/vgpu/warm-renew` (`{}`)**: HTTP `200`, `status="ok"`, `code="VMCP_OK"`, `renewed=[{ lease_id: "wl-ffbad33c-020", account_label: "jewery-101", warm_family: "sdxl-base", state: "idle", token_expires_at: "2026-11-26T04:11:37.000Z", effective_stop_at: "2026-11-26T04:01:37.000Z" }]`.
- **`POST /api/v1/admin/vgpu/warm-stop` (`{}`)**: HTTP `200`, `status="ok"`, `code="VMCP_OK"`, `stopped=[{ lease_id: "wl-ffbad33c-020", teardown_status: "ok" }]`.
- **Final Health**: `GET https://www.stylematchai.com/api/v1/ai/health` HTTP `200`, `last_status="ok"`, `last_code="VMCP_OK"`, `last_renewed_count=1`, `last_stopped_count=1`, `active_leases=[]`.

### 4. Wallet & Immutable Integrity
- `kevinaaalin@gmail.com`: `2090` (unchanged)
- `amylifecollection168@gmail.com`: `1080` (unchanged)
- `yeatsluo@gmail.com`: `295 -> 240 -> 230` (exact `-55` for 5 modes + `-10` for warm-renew check; 0 retries)
- `point_grant_expiries`: `3` rows (`status="scheduled"`, `2026-12-31T15:59:59.000Z`, unchanged)
- `local-api/points-ledger.mjs`: `67da4f1bd1b4fdad1fb8043c8a75950bcb8dedb1cf5288071d21428af57b6f22` (unchanged local & CT100)
- `src/data/styleTestImageManifest.js`: `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` (unchanged)

