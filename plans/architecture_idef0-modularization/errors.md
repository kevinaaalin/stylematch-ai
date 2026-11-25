# Errors: architecture_idef0-modularization

## Outcome Codomain

Every functional module (`A1`–`A6`) and the GRAFCET runtime orchestrator (`G0`) MUST return a discriminated outcome belonging to this exhaustive codomain. No bare boolean or silent `null` may collapse `ok`, `failed`, `empty`, `not-run`, and `indeterminate`.

| Module | Value | Class | Means | Emitted at |
| --- | --- | --- | --- | --- |
| A1 (`auth`) | `auth_verified` | ok | Request principal, tier, and case scope validated | `local-api/modules/auth/auth-facade.mjs:getAuthUser` |
| A1 (`auth`) | `auth_rejected` | failed | Missing/expired token, tier mismatch, or rate limit exceeded | `local-api/modules/auth/auth-facade.mjs:assertCaseAuthorization` |
| A1 (`auth`) | `n/a (auth always produces a principal or error)` | empty | Every request resolves to guest/member principal or fails | `n/a (request always binds principal or throws)` |
| A1 (`auth`) | `auth_public_bypass` | not-run | Public trial or health endpoint skipped strict member auth | `local-api/modules/routes/ai-generation-routes.mjs:dispatchPublic` |
| A1 (`auth`) | `n/a (cryptographic signature verification is deterministic)` | indeterminate | JWT/Google verification never yields unknown state | `n/a (deterministic verification)` |
| A2 (`ledger`) | `ledger_settled` | ok | Atomic `BEGIN IMMEDIATE` hold, commit, or refund persisted | `local-api/modules/ledger/billing-settlement.mjs:spendForFeature` |
| A2 (`ledger`) | `ledger_rejected` | failed | Insufficient balance, expired grant, or invalid cost unit | `local-api/modules/ledger/billing-settlement.mjs:spendForFeature` |
| A2 (`ledger`) | `ledger_noop_zero_charge` | empty | Zero-charge operation (e.g. free StyleTest or refund on unheld task) | `local-api/modules/ledger/billing-settlement.mjs:refundFeature` |
| A2 (`ledger`) | `ledger_not_enforced` | not-run | `pointsLedger.enforced === false` or anonymous trial bypass | `local-api/modules/pipelines/job-runner.mjs:holdStep` |
| A2 (`ledger`) | `n/a (SQLite BEGIN IMMEDIATE is ACID atomic)` | indeterminate | Local SQLite transactions commit or roll back atomically | `n/a (ACID SQLite transaction)` |
| A3 (`media`) | `media_prepared` | ok | Source bytes validated, EXIF stripped, canvas normalized | `local-api/modules/media/media-facade.mjs:resolveSourceMediaEntry` |
| A3 (`media`) | `media_invalid` | failed | Corrupt image/PDF, oversize payload, or invalid mask dimensions | `local-api/modules/media/source-media-resolver.mjs:renderPdfFirstPageToPng` |
| A3 (`media`) | `media_none_supplied` | empty | Valid `txt2img` or `concept_only` request with 0 source images | `local-api/modules/pipelines/txt2img-pipeline.mjs:prepareMedia` |
| A3 (`media`) | `media_step_skipped` | not-run | Pipeline aborted at S1/S2 before S3 media preparation ran | `local-api/modules/pipelines/job-runner.mjs:prepStep` |
| A3 (`media`) | `n/a (local ImageMagick/Python media inspection is synchronous)` | indeterminate | Media normalization completes or raises typed error | `n/a (deterministic local subprocess)` |
| A4 (`vgpu-gateway`) | `vgpu_completed` | ok | Compute artifact retrieved with canonical spend receipt | `local-api/modules/vgpu-gateway/receipt-normalizer.mjs:normalizeComputeReceipt` |
| A4 (`vgpu-gateway`) | `vgpu_failed` | failed | Definite pre-S1 startup refusal, low-change, or unsafe prompt | `local-api/modules/vgpu-gateway/receipt-normalizer.mjs:interpretJobStatus` |
| A4 (`vgpu-gateway`) | `warm_no_active_leases` | empty | `warmRenew` / `warmStop` ran and found 0 active warm leases | `local-api/modules/vgpu-gateway/warm-lease-manager.mjs:renewAll` |
| A4 (`vgpu-gateway`) | `vgpu_not_configured` | not-run | Provider disabled or credentials/CA absent (`RUN_ENABLED` off) | `local-api/modules/vgpu-gateway/index.mjs:executeComputeJob` |
| A4 (`vgpu-gateway`) | `vgpu_indeterminate` | indeterminate | Transport drop, timeout, or `VMCP_STATE_STALE` with monotonic `observed_at_ms` timestamp | `local-api/modules/vgpu-gateway/receipt-normalizer.mjs:interpretJobStatus` |
| A5 (`pipelines`) | `pipeline_completed` | ok | Mode artifact verified (`qualityReport` / object-lock / cubemap) | `local-api/modules/pipelines/job-runner.mjs:postProcessStep` |
| A5 (`pipelines`) | `pipeline_failed` | failed | Geometry lock threshold failed or polar seam composition failed | `local-api/modules/pipelines/floorplan-lock-pipeline.mjs:run` |
| A5 (`pipelines`) | `pipeline_low_change` | empty | Compute completed but image delta fell below `0.02` threshold | `local-api/modules/pipelines/img2img-pipeline.mjs:run` |
| A5 (`pipelines`) | `pipeline_aborted_upstream` | not-run | Aborted at S1–S4 before mode post-processing executed | `local-api/modules/pipelines/job-runner.mjs:postProcessStep` |
| A5 (`pipelines`) | `pipeline_running_stale` | indeterminate | Async job exceeded poll window with monotonic `updated_at` timestamp | `local-api/modules/pipelines/job-runner.mjs:dispatchStep` |
| A6 (`outputs`) | `outputs_indexed` | ok | Single canonical `ai_image_tasks` row written or projected | `local-api/modules/outputs/task-projection-store.mjs:serializeOutputRow` |
| A6 (`outputs`) | `outputs_error` | failed | Missing asset on disk, unauthorized download, or WebP encode error | `local-api/modules/outputs/outputs-facade.mjs:readOutputAsset` |
| A6 (`outputs`) | `outputs_empty_page` | empty | Filter query succeeded and matched 0 persisted records | `local-api/modules/outputs/outputs-facade.mjs:listAdminOutputs` |
| A6 (`outputs`) | `outputs_thumb_cached` | not-run | Thumbnail already cached with matching SHA-256; encode skipped | `local-api/modules/outputs/task-projection-store.mjs:warmOutputThumbs` |
| A6 (`outputs`) | `n/a (SQLite projection reads committed rows only)` | indeterminate | Output list reads committed SQLite state deterministically | `n/a (committed snapshot read)` |

## Error Catalogue

| Code | Condition | Surface | Recovery |
| --- | --- | --- | --- |
| `ARCH_DAG_VIOLATION` | Module imports across forbidden layer or forms circular import | `local-api/test-architecture-boundaries.mjs` (exit 1) | Move shared types/helpers to allowed lower layer or `vgpu-gateway` facade |
| `ARCH_VGPU_TRANSPORT_LEAK` | Non-A4 file imports `vgpumcp/*`, `dav.sock`, or `vgpumcp-client` | `local-api/test-architecture-boundaries.mjs` (exit 1) | Route compute calls exclusively through `local-api/modules/vgpu-gateway/index.mjs` |
| `UNAUTHORIZED` / `ADMIN_REQUIRED` | Missing/invalid auth token or non-admin calling `/api/v1/admin/*` | HTTP `401` / `403` JSON error | Authenticate member or admin session before retrying |
| `POINTS_INSUFFICIENT` | Member balance cannot cover feature cost at S2 atomic hold | HTTP `402` JSON error (`A2`) | Top up wallet or select lower-cost mode |
| `FLOORPLAN_SOURCE_REQUIRED` | Floorplan topdown/cutaway invoked without source image/PDF | HTTP `400` JSON error (`A3`/`A54`) | Upload valid JPG, PNG, or PDF floorplan |
| `FLOORPLAN_LOCK_VIOLATION` | Rendered floorplan fails 1:1 geometry IoU/count threshold after max retries | Task `failed` + S7 atomic refund (`A54`) | Retry with cleaner floorplan source or inspect lock manifest |
| `VGPUMCP_NOT_CONFIGURED` | Gateway credentials, CA PEM, or runner binary missing | HTTP `503` JSON error (`A4`) | Configure service credentials / CA and verify `/api/v1/ai/health` |
| `VGPUMCP_TOKEN_NEAR_EXPIRY` | OAuth token remaining TTL `< 600s` on remote VM (`900s`/`1500s` guard breached) | Gateway retry / `VGPUMCP_WARM_RENEW_FAILED` (`A41`) | Refresh token via `account-token-pool.mjs` with `>= 1500s` margin |
| `VMCP_RENDER_PARAM_OUT_OF_RANGE` | Forbidden `render.width`/`render.height` leaked into `sdxl_inpaint` payload | HTTP `422` / S7 refund (`A53`/`A55`) | Use `inpaint-pipeline.mjs` payload builder (strips `render` dimensions) |
| `VIDEOMCP_TIMEOUT` / `VGPUMCP_JOB_INDETERMINATE` | Job exceeds `execTimeoutSeconds` or status receipt unreadable (`VMCP_STATE_STALE`) | HTTP `504` / `502`, `outcome_class: "indeterminate"`, S7 refund (`A44`) | Do not auto-charge; inspect job receipt before manual settle or retry |
| `VGPUMCP_PANORAMA_LOW_CHANGE` | 360° stage-1 roll or polar face inpaint delta `< 0.02` | Task `failed` + S7 atomic refund (`A55`) | Adjust prompt/denoise or fallback per parity policy |
| `OUTPUT_ASSET_MISSING` | Persisted `output_path` absent from disk during customer/admin read | HTTP `404` JSON error (`A6`) | Surface missing-artifact diagnostic in `AdminOutputs` |
