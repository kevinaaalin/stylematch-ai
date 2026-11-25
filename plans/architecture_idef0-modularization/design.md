# Design: architecture_idef0-modularization

## Context

`local-api/server.mjs` has grown to 8,213 lines (`createImageTask` alone spans `local-api/server.mjs:3251-4658`, 1,407 lines) while two parallel VGPU clients (`local-api/videomcp-adapter.mjs` at 2,154 lines and `local-api/vgpumcp-txt2img-provider.mjs` at 1,685 lines) evolved independently. This structural coupling caused four classes of production regressions over 72+ hours:
1. **Dual-table drift & duplicate `AdminOutputs` rows**: `ai_image_tasks` (`server.mjs:285`) and `stylematch_video_render_jobs` (`videomcp-adapter.mjs:767`) record overlapping jobs (including 3 child render rows per 360° cubemap job), requiring heuristic merging in `local-api/admin-outputs.mjs:298-456` (`mergeTasksAndRenders`).
2. **`warm-renew` vs adapter mismatch**: `server.mjs:1021` binds `createWarmManager` solely to `vgpuTxt2ImgProvider` (`vgpumcp-txt2img-provider.mjs:1566`), whereas `videomcp-adapter.mjs:1885` implements a separate `warmRenew()` over stdio.
3. **`token_near_expiry` buffer discrepancy**: `vgpumcp-txt2img-provider.mjs:35-36` enforces `DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS = 900` and `WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS = 1500` ahead of `vgpumcp`'s `600s` warm shutdown threshold, while `videomcp-adapter.mjs` delegates token refresh passively to `vgpumcp-client` startup.
4. **Copy-pasted `runPoleRender` / `render` payload bugs**: `sdxl_inpaint` forbids `render.width`/`render.height` (`local-api/comfy-parity.mjs:266`, `server.mjs:2985-2995`, `3855`), whereas `sdxl_img2img` requires them (`server.mjs:4290`). Duplicated inline `createPayload` builders repeatedly leaked incompatible parameters across modes.

Frontend monoliths (`src/pages/AIGenerate.jsx` 2,022 lines, `src/pages/AdminPoints.jsx` 1,311 lines, `src/pages/AdminOutputs.jsx` 926 lines) are queued for Phase 2 once Phase 1 stabilizes the backend contracts.

## Goals / Non-Goals

**Goals**
- Decompose backend responsibilities 1:1 with `idef0.json` (`A1`–`A6`, `A41`–`A44`, `A51`–`A56`) and `grafcet.json` (`S0`–`S7`).
- Shrink `local-api/server.mjs` from 8,213 lines to a `< 500`-line composition root.
- Merge `videomcp-adapter.mjs` + `vgpumcp-txt2img-provider.mjs` + `vgpu-account-selection.mjs` + `vgpu-warm-policy.mjs` into ONE canonical `A4` VGPU gateway (`local-api/modules/vgpu-gateway/`).
- Enforce an **Acyclic Dependency Matrix (DAG)** via an automated static import-lint test (`local-api/test-architecture-boundaries.mjs`).
- Migrate via Strangler-Fig Slices 0–4 where every slice keeps 100% of offline tests green (`0 fail`).

**Non-Goals**
- Refactoring `src/pages/{AIGenerate,AdminPoints,AdminOutputs}.jsx` in Phase 1 (deferred to Phase 2).
- Modifying `beta`, `src/data/styleTestImageManifest.js`, or `local-api/points-ledger.mjs` wallet/expiry arithmetic.
- Deploying to production or running live GPU burn-in tests during planning.

## Target Folder Structure (`local-api/modules/`)

```text
local-api/
├── server.mjs                              # Thin composition root (< 500 LOC)
├── test-architecture-boundaries.mjs        # Automated DAG & boundary guard (Slice 0)
├── modules/
│   ├── auth/                               # A1: Authorize Request Principal
│   │   ├── auth-facade.mjs                 # <= 400 LOC (facade)
│   │   └── identity-service.mjs            # <= 600 LOC (JWT, scrypt, Google/phone/LINE)
│   ├── ledger/                             # A2: Settle Points Ledger
│   │   ├── ledger-facade.mjs               # <= 400 LOC (facade over points-ledger.mjs)
│   │   └── billing-settlement.mjs          # <= 600 LOC (hold/commit/refund + usage_cost)
│   ├── media/                              # A3: Ingest Design Media
│   │   ├── media-facade.mjs                # <= 400 LOC (facade)
│   │   ├── source-media-resolver.mjs       # <= 600 LOC (URL/dataUrl/PDF -> PNG)
│   │   └── canvas-normalizer.mjs           # <= 500 LOC (64px bounds, EXIF strip, 2:1 ERP)
│   ├── vgpu-gateway/                       # A4: Orchestrate Compute Gateway (SINGLE VGPU ENTRY)
│   │   ├── index.mjs                       # <= 400 LOC (facade)
│   │   ├── account-token-pool.mjs          # <= 600 LOC (A41: 900s/1500s OAuth + 8/16 unpinned)
│   │   ├── unified-transport.mjs           # <= 800 LOC (A42: HTTPS/Bun/stdio + WebDAV + FIFO)
│   │   ├── warm-lease-manager.mjs          # <= 700 LOC (A43: 1h-4h diurnal TTL + renew/stop)
│   │   └── receipt-normalizer.mjs          # <= 500 LOC (A44: canonical receipt + error map)
│   ├── pipelines/                          # A5: Execute Generation Pipelines
│   │   ├── job-runner.mjs                  # <= 500 LOC (facade: GRAFCET S0-S7 orchestrator)
│   │   ├── txt2img-pipeline.mjs            # <= 500 LOC (A51)
│   │   ├── img2img-pipeline.mjs            # <= 600 LOC (A52)
│   │   ├── inpaint-pipeline.mjs            # <= 600 LOC (A53)
│   │   ├── floorplan-lock-pipeline.mjs     # <= 700 LOC (A54)
│   │   ├── pano360-cubemap-pipeline.mjs    # <= 700 LOC (A55)
│   │   └── style-test-proposal-pipeline.mjs# <= 700 LOC (A56)
│   ├── outputs/                            # A6: Index Customer Output Views
│   │   ├── outputs-facade.mjs              # <= 500 LOC (facade)
│   │   └── task-projection-store.mjs       # <= 700 LOC (single-table ai_image_tasks + WebP)
│   ├── governance/                         # Extracted non-AI iSAFE R5.2/R9 & spatial/field routes
│   │   ├── isafe-cases-service.mjs         # <= 700 LOC
│   │   ├── r9-governance-service.mjs       # <= 600 LOC
│   │   └── spatial-project-service.mjs     # <= 700 LOC
│   └── routes/                             # Thin HTTP route groups wired by server.mjs
│       ├── auth-user-routes.mjs            # <= 450 LOC
│       ├── admin-routes.mjs                # <= 400 LOC
│       ├── ai-generation-routes.mjs        # <= 400 LOC
│       ├── stylematch-project-routes.mjs   # <= 450 LOC
│       └── isafe-governance-routes.mjs     # <= 450 LOC
```

## Acyclic Dependency Matrix (DAG)

Static enforcement in `local-api/test-architecture-boundaries.mjs` verifies the exact import graph:

| Layer / Domain | Allowed Internal Imports | Forbidden Imports (Hard Fail) |
| --- | --- | --- |
| **Root (`server.mjs`)** | `routes/*`, `auth/auth-facade.mjs`, `ledger/ledger-facade.mjs`, `media/media-facade.mjs`, `vgpu-gateway/index.mjs`, `pipelines/job-runner.mjs`, `outputs/outputs-facade.mjs`, `governance/*` | Direct imports of `vgpumcp/*`, raw SQLite table mutations in route handlers |
| **Routes (`routes/*`)** | Facades of `A1`, `A2`, `A3`, `A6`, `pipelines/job-runner.mjs`, `governance/*` | `vgpu-gateway/unified-transport.mjs`, `vgpu-gateway/account-token-pool.mjs`, `pipelines/*-pipeline.mjs` directly, `vgpumcp/*` |
| **A6 (`outputs/*`)** | `A1` (`auth-facade`), `A2` (`ledger-facade` read-only), `db`, `png-utils` | `pipelines/*`, `vgpu-gateway/*`, `routes/*` |
| **A5 (`pipelines/*`)** | `A1` (context type), `A2` (`ledger-facade`), `A3` (`media-facade`), `A4` (`vgpu-gateway/index.mjs` ONLY), `comfy-parity.mjs`, `floorplan-object-lock-harness.mjs` | `vgpumcp/*`, `dav.sock`, `vgpu-gateway/{account-token-pool,unified-transport,warm-lease-manager}.mjs`, `outputs/*`, `routes/*`, direct `user_point_wallets` SQL |
| **A4 (`vgpu-gateway/*`)** | `vgpumcp/service`, `vgpumcp/token-source`, `vgpumcp/proxy`, `dav.sock`, `vgpu-account-selection.mjs`, `vgpu-warm-policy.mjs` (internalized) | `pipelines/*`, `ledger/*`, `auth/*`, `outputs/*`, `media/*`, `routes/*`, `server.mjs` |
| **A3 (`media/*`)** | `A1` (context check), `png-utils.mjs`, `ai-quality.mjs` | `vgpu-gateway/*`, `pipelines/*`, `ledger/*`, `outputs/*`, `routes/*` |
| **A2 (`ledger/*`)** | `A1` (context check), `points-ledger.mjs` (invariants preserved) | `vgpu-gateway/*`, `pipelines/*`, `media/*`, `outputs/*`, `routes/*` |
| **A1 (`auth/*`)** | `google-id-token.mjs`, `oidc-auth.mjs`, `auth-security.mjs`, `db` | `ledger/*`, `media/*`, `vgpu-gateway/*`, `pipelines/*`, `outputs/*`, `routes/*` |

**Cycle & Transport Invariants**:
1. Topological ordering is strictly `A1 -> {A2, A3} -> A5 -> A6` and `A4 -> {A5, A6}` with `0` back-edges.
2. **Single VGPU Transport Boundary**: ONLY `local-api/modules/vgpu-gateway/**` may match `/vgpumcp|videomcp-stdio|dav\.sock|vgpumcp-client/`.
3. **Single SQLite Ledger Boundary**: ONLY `local-api/modules/ledger/**` and `local-api/points-ledger.mjs` may mutate `user_point_wallets`, `user_point_transactions`, `usage_cost_records`, or `point_grant_expiries`.

## Decisions

- **DD-1: Unify VGPU Clients Around A4 Facade Before Pipeline Extraction** — Consolidate `videomcp-adapter.mjs` and `vgpumcp-txt2img-provider.mjs` into `local-api/modules/vgpu-gateway/` in Slice 1 before touching `createImageTask` mode logic in Slice 2. *Alternative rejected*: splitting `server.mjs` routes while keeping two VGPU clients (would preserve `warm-renew` and `token_near_expiry` drift).
- **DD-2: Canonical OAuth Token Refresh Margins (`900s` Job / `1500s` Warm Renew)** — Standardize `account-token-pool.mjs` (`A41`) on a single in-memory `tokenCache` enforcing `>= 900s` for normal dispatches and `>= 1500s` for `warmRenew`, ensuring all paths stay safely ahead of `vgpumcp`'s `600s` `token_near_expiry` threshold.
- **DD-3: GRAFCET `S0`–`S7` Single-Spine Orchestrator (`job-runner.mjs`)** — Replace 1,407-line `createImageTask` conditionals with one `runGenerationJob(modePlugin, payload, ctx)` implementing `S1` Auth/Schema → `S2` Point Hold → `S3` Media Prep → `S4` A4 Dispatch → `S5` Mode Post-Process → `S6` Commit/Index or `S7` Idempotent Refund/Error. Eliminates partial billing leaks and inconsistent error formatting.
- **DD-4: Mode-Owned Payload Builders Eliminate `render.width/height` Drift** — Each `A5` plugin (`inpaint-pipeline.mjs` vs `img2img-pipeline.mjs`) owns a pure `buildComputeSpec()` helper validated by unit tests (`inpaint` forbids `render.width/height`; `img2img` supplies them), preventing copy-paste payload bugs like `runPoleRender`.
- **DD-5: Single-Table Output Truth (`ai_image_tasks`) Over Dual-Table Merging** — Consolidate multi-stage telemetry (`stage_renders[]` for 360° cubemap stage1/zenith/nadir or floorplan harness attempts) directly in `ai_image_tasks.provider_metadata` via `task-projection-store.mjs` (`A6`), retiring new writes to `stylematch_video_render_jobs` while keeping read-only backward compatibility for legacy rows.
- **DD-6: Strangler-Fig Shims & Zero-Tolerance Slice Gate** — Keep legacy exports on `videomcp-adapter.mjs`, `vgpumcp-txt2img-provider.mjs`, and `admin-outputs.mjs` as thin re-export shims during Slices 1–3 so existing `local-api/test-*.mjs` pass continuously until callers migrate.
- **DD-7: Two-Phase Platform Modularization** — Isolate Backend Core (`local-api/`) in Phase 1 and defer Frontend Monoliths (`src/pages/{AIGenerate,AdminPoints,AdminOutputs}.jsx`) to Phase 2 so UI decomposition builds atop stable `A6` APIs.

## Risks / Trade-offs

- **Risk: Legacy test suites import internal symbols from `videomcp-adapter.mjs` or `vgpumcp-txt2img-provider.mjs`** — Mitigation: Slice 1 retains thin re-export shims at original file paths until Slice 4 updates test imports or verifies zero breakage across all `local-api/test-*.mjs`.
- **Risk: Subtle parity differences in `ORIG_COMFY_PARITY` mode across 5 AI modes** — Mitigation: Slice 0 captures characterization assertions for all 5 modes (`txt2img`, `img2img`, `inpaint`, `floorplan-lock`, `pano360-cubemap`), and Slice 4 executes a single unified 5-mode live verification on a 4h warm VM.
- **Risk: Extracting routes accidentally alters CORS, `Idempotency-Key`, or `X-Capability-Token` headers** — Mitigation: Centralize request-context & HTTP response helpers in `auth-facade.mjs` / `server.mjs` composition middleware and verify with `test-points-and-admin.mjs`, `test-verified-member-gate.mjs`, and `test-remaining-gaps.mjs`.
- **Risk: Accidental mutation of `points-ledger.mjs` or `styleTestImageManifest.js`** — Mitigation: Explicitly freeze both in Slice 0 safety assertions and git diff checks per slice.

## Critical Files

- `local-api/server.mjs` — 8,213-line monolith (`createImageTask` at `3251-4658`, `runPano360CubemapPolesPipeline` at `2863-3057`, `runVideoMcpImageRender` at `3133-3195`, route dispatcher at `6040-8185`); target `< 500`-line composition root.
- `local-api/videomcp-adapter.mjs` — 2,154-line stdio/WebDAV VGPU client (`createVideoMcpAdapter` at `688`, `warmRenew` at `1885`, `executeFloorplanComfyLockJob` at `2099`); merged into `A4`.
- `local-api/vgpumcp-txt2img-provider.mjs` — 1,685-line HTTPS/Bun VGPU client (`DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS = 900` at `35`, `WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS = 1500` at `36`, `warmRenew` at `1566`); merged into `A4`.
- `local-api/vgpu-account-selection.mjs` — 8-account unpinned priority, 16-account group partitioning, and canonical status/rotation helpers; absorbed into `A41`/`A44`.
- `local-api/vgpu-warm-policy.mjs` — 689-line `1h`–`4h` diurnal site-traffic policy and `createWarmManager` (`390`); absorbed into `A43`.
- `local-api/admin-outputs.mjs` — 799-line dual-table output merger (`mergeTasksAndRenders` at `298-456`); simplified into `A6` (`local-api/modules/outputs/`).
- `local-api/points-ledger.mjs` — 1,732-line atomic wallet & year-end expiry SSOT; wrapped by `A2` facade with arithmetic untouched.
- `local-api/floorplan-object-lock-harness.mjs` — 522-line 1:1 geometry verification harness consumed by `A54`.
- `src/pages/AIGenerate.jsx`, `src/pages/AdminPoints.jsx`, `src/pages/AdminOutputs.jsx` — 2,022 / 1,311 / 926-line frontend monoliths queued for Phase 2.
