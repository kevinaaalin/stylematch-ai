# Observability: architecture_idef0-modularization

## Events

- `[arch-guard]` — Emitted by `local-api/test-architecture-boundaries.mjs` on every slice gate; reports imported module graph edge count, cycle count, LOC ceiling checks, and any `ARCH_DAG_VIOLATION` or `ARCH_VGPU_TRANSPORT_LEAK`.
- `[vgpu-gateway:token]` — Emitted by `A41` (`account-token-pool.mjs`) when refreshing OAuth tokens (account label, margin seconds `900` vs `1500`, refresh outcome; zero secret tokens logged).
- `[vgpu-gateway:warm]` — Emitted by `A43` (`warm-lease-manager.mjs`) on lease reuse, 25m renewal, dynamic 1h–4h TTL adjustment, and idle `warmStop`.
- `[pipeline:grafcet]` — Emitted by `A5` (`job-runner.mjs`) on state transitions `S1 -> S2 -> S3 -> S4 -> S5 -> S6|S7` with `ai_task_id`, `trace_id`, `mode`, `outcome_class`, and elapsed ms.

## Metrics

- `server_loc` — Line count of `local-api/server.mjs` (baseline `8213`, Phase 1 exit target `< 500`).
- `vgpu_gateway_duplication_loc` — Combined LOC of legacy `videomcp-adapter.mjs` + `vgpumcp-txt2img-provider.mjs` (`3839` baseline -> consolidated into `local-api/modules/vgpu-gateway/`).
- `architecture_dag_violations` — Count of forbidden cross-module imports or cycles detected by `local-api/test-architecture-boundaries.mjs` (target `0`).
- `admin_outputs_duplicate_rows` — Count of duplicate `AdminOutputs` entries per `ai_task_id` across multi-stage modes (target `0`).
- `vgpu_token_near_expiry_failures` — Count of `token_near_expiry` errors caused by `< 600s` token TTL on warm-renew or dispatch paths (target `0`).
