# Observability: frontend_pages-modularization

## Events

- `[frontend-arch-guard]` — Emitted by `scripts/test-frontend-architecture-boundaries.mjs` on every slice gate; logs scanned module count, DAG edge count, cycle count, LOC per page shell and leaf, component `fetch()` hits, `IconTooltipButton` native `title=` audit, and `styleTestImageManifest.js` SHA-256 verification.
- `[admin-outputs:queue]` — Emitted in structured error/status callbacks inside `src/hooks/admin-outputs/adminOutputsImageQueue.js` tracking active concurrent image blob fetches, priority promotions, and object-URL revocations.
- `[admin-points:console]` — Emitted on `AdminPoints` tab lazy-load (`members`, `costs`, `ip-audit`), top-up/adjustment settlement, and self-wallet `refreshPoints()` sync.
- `[ai-generate:lifecycle]` — Emitted by `useGenerationPolling.js` on mode submit (`txt2img`, `img2img`, `inpaint`, `floorplan`, `panorama`), `updatedAtMs` poll ticks, indeterminate timeout, and point unlock / checkout settlement.

## Metrics

- `page_shell_loc` — Line counts of `src/pages/AdminOutputs.jsx` (926 baseline), `src/pages/AdminPoints.jsx` (1,311 baseline), and `src/pages/AIGenerate.jsx` (2,022 baseline); Phase 2 exit target `<= 350` LOC each.
- `leaf_module_max_loc` — Maximum LOC across extracted files in `src/api/`, `src/contracts/`, `src/hooks/`, and `src/components/{admin-outputs,admin-points,ai-generate}/` (target `<= 450` LOC).
- `frontend_dag_violations` — Count of forbidden upward imports or circular dependencies across frontend layers (target `0`).
- `component_direct_fetch_count` — Count of direct `fetch(` calls inside presentational components (`src/components/**`) and decomposed page shells (target `0`).
- `icon_tooltip_regressions` — Count of `<IconTooltipButton>` usages carrying native `title=` or icon+text buttons bypassing `IconTooltipButton` in target pages (target `0`).
- `style_test_manifest_sha256` — SHA-256 of `src/data/styleTestImageManifest.js` (pinned to `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` across all slices).
