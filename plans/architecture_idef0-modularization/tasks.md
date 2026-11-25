# Tasks: architecture_idef0-modularization

## Slice 0: Characterization Baseline & Architecture DAG Guard

- [x] 0.1 Create `local-api/test-architecture-boundaries.mjs` enforcing the Acyclic Dependency Matrix (DAG), single `A4` `vgpumcp` transport boundary, single `A2` ledger write boundary, and LOC ceilings (`<= 500` facade, `<= 1000` leaf) — artifact: local-api/test-architecture-boundaries.mjs
- [x] 0.2 Run baseline offline characterization suite (`local-api/test-*.mjs` + `npm test`) and record immutable pre-refactor safety checksums for `points-ledger.mjs` and `src/data/styleTestImageManifest.js` — artifact: local-api/test-architecture-boundaries.mjs

## Slice 1: A4 Unified VGPU Compute Gateway (Merge Duplicated Clients)

- [x] 1.1 Extract `A41` `local-api/modules/vgpu-gateway/account-token-pool.mjs` unifying single OAuth `tokenCache` (`>= 900s` job margin, `>= 1500s` warm-renew margin), `miatlab.api` blocklist, and up-to-16 unpinned account selection (`split: local-api/vgpumcp-txt2img-provider.mjs`) — artifact: local-api/modules/vgpu-gateway/account-token-pool.mjs
- [x] 1.2 Extract `A43` `local-api/modules/vgpu-gateway/warm-lease-manager.mjs` absorbing `vgpu-warm-policy.mjs` (`1h`–`4h` diurnal policy, 25m `warmRenew`, idle `warmStop`) wired to `A41` (`split: local-api/vgpu-warm-policy.mjs`) — artifact: local-api/modules/vgpu-gateway/warm-lease-manager.mjs
- [x] 1.3 Extract `A42` `local-api/modules/vgpu-gateway/unified-transport.mjs` merging HTTPS/Bun service runner, stdio bridge, WebDAV `dav.sock` staging, FIFO slot queue, and pre-S1 startup failover (`split: local-api/videomcp-adapter.mjs`) — artifact: local-api/modules/vgpu-gateway/unified-transport.mjs
- [x] 1.4 Extract `A44` `local-api/modules/vgpu-gateway/receipt-normalizer.mjs` and `A4` facade `local-api/modules/vgpu-gateway/index.mjs` unifying canonical receipt & outcome classification (`ok`/`failed`/`empty`/`not-run`/`indeterminate`), keeping legacy shims on `videomcp-adapter.mjs` and `vgpumcp-txt2img-provider.mjs` — artifact: local-api/modules/vgpu-gateway/index.mjs
- [x] 1.5 Verify Slice 1 gate: gateway unit tests (`900s`/`1500s` margins, warm-renew parity, failover) + all offline tests + `test-architecture-boundaries.mjs` (`0 fail`) — artifact: local-api/test-vgpumcp-txt2img-provider.mjs

## Slice 2: A5 Pluggable Generation Pipelines & GRAFCET S0-S7 Job Runner

- [ ] 2.1 Extract `A3` media modules (`media-facade.mjs`, `source-media-resolver.mjs`, `canvas-normalizer.mjs`) out of `server.mjs` (`split: local-api/server.mjs`) — artifact: local-api/modules/media/media-facade.mjs
- [ ] 2.2 Implement `A5` unified GRAFCET `S0`–`S7` orchestrator `local-api/modules/pipelines/job-runner.mjs` handling idempotency, S2 atomic point hold, S3 media prep, S4 `A4` dispatch, S5 post-process, and S6 commit / S7 atomic refund — artifact: local-api/modules/pipelines/job-runner.mjs
- [ ] 2.3 Extract `A51` `txt2img-pipeline.mjs`, `A52` `img2img-pipeline.mjs`, and `A53` `inpaint-pipeline.mjs` with mode-owned payload builders (enforcing `inpaint` forbids `render.width`/`render.height` while `img2img` sets them) — artifact: local-api/modules/pipelines/inpaint-pipeline.mjs
- [ ] 2.4 Extract `A54` `floorplan-lock-pipeline.mjs` (wrapping `floorplan-object-lock-harness.mjs` + Gemini/Vertex fallback) and `A55` `pano360-cubemap-pipeline.mjs` (horizontal roll + staggered zenith/nadir polar face inpaint + compose) — artifact: local-api/modules/pipelines/pano360-cubemap-pipeline.mjs
- [ ] 2.5 Extract `A56` `style-test-proposal-pipeline.mjs` (StyleTest background queue, SMTP outbox delivery, proposal snapshots) and wire `createImageTask` in `server.mjs` to delegate to `job-runner.mjs` — artifact: local-api/modules/pipelines/style-test-proposal-pipeline.mjs
- [ ] 2.6 Verify Slice 2 gate: all 5 mode pipeline tests + hold/refund failure tests + all offline tests + `test-architecture-boundaries.mjs` (`0 fail`) — artifact: local-api/test-pano360-cubemap-polar.mjs

## Slice 3: A1/A2/A6, Governance & Route Extraction (Thin server.mjs < 500 LOC)

- [ ] 3.1 Extract `A1` (`local-api/modules/auth/auth-facade.mjs`, `identity-service.mjs`) covering OIDC, Google Sign-In, scrypt auth, rate limit, and case ABAC — artifact: local-api/modules/auth/auth-facade.mjs
- [ ] 3.2 Extract `A2` (`local-api/modules/ledger/ledger-facade.mjs`, `billing-settlement.mjs`) wrapping `points-ledger.mjs` without altering wallet or `point_grant_expiries` invariants (`split: local-api/points-ledger.mjs`) — artifact: local-api/modules/ledger/ledger-facade.mjs
- [ ] 3.3 Extract `A6` (`local-api/modules/outputs/outputs-facade.mjs`, `task-projection-store.mjs`) consolidating `ai_image_tasks` single-table projection + nested `stage_renders[]` and retiring new `stylematch_video_render_jobs` writes (`split: local-api/admin-outputs.mjs`) — artifact: local-api/modules/outputs/outputs-facade.mjs
- [ ] 3.4 Extract non-AI governance/spatial services (`local-api/modules/governance/*.mjs`) and HTTP route modules (`local-api/modules/routes/*.mjs`) until `local-api/server.mjs` is `< 500` lines — artifact: local-api/modules/routes/ai-generation-routes.mjs
- [ ] 3.5 Verify Slice 3 gate: `wc -l local-api/server.mjs < 500`, `AdminOutputs` single-row deduplication tests, `test-points-and-admin.mjs`, `test-point-grant-expiry.mjs`, and `test-architecture-boundaries.mjs` (`0 fail`) — artifact: local-api/test-admin-outputs.mjs

## Slice 4: End-to-End Verification & Cutover (Execution Phase Only)

- [ ] 4.1 Retire legacy `videomcp-adapter.mjs` / `vgpumcp-txt2img-provider.mjs` compatibility shims after migrating all remaining internal callers and test imports — artifact: local-api/modules/vgpu-gateway/index.mjs
- [ ] 4.2 Run full offline verification suite (`local-api/test-*.mjs`, `npm test`, `npm run lint`, `./node_modules/.bin/vite build` — do NOT use `npm run build` because its `prebuild` rewrites `src/data/styleTestImageManifest.js`) with `0 fail` and verify `beta` & `src/data/styleTestImageManifest.js` untouched — artifact: local-api/test-architecture-boundaries.mjs
- [ ] 4.3 Execute single unified 5-mode live verification (`txt2img`, `img2img`, `inpaint`, `floorplan-lock`, `pano360-cubemap`) on a 4h warm VM and perform CT100 `www` cutover (Phase 2 frontend modularization begins only after this gate passes) — artifact: none (live cutover executed in implementation WO)
