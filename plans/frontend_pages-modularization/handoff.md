# Handoff: frontend_pages-modularization

## Execution Contract

- Execute **Phase 2 (Frontend Modularization)** strictly in Strangler-Fig order (`Slice 0` -> `Slice 1` -> `Slice 2` -> `Slice 3` -> `Slice 4`) **after** Phase 1 Task `4.3` cutover passes green.
- Every slice MUST pass: (1) slice-specific UI/unit tests, (2) `local-api/test-admin-outputs-ui.mjs` (`11/11`), (3) `scripts/test-frontend-architecture-boundaries.mjs` (`0 fail`, 0 DAG/fetch/tooltip/LOC violations), and (4) `npm run lint` (`0` errors, `0` warnings).
- Done is defined by: `src/pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx` each `<= 350` LOC, every extracted hook/component/API leaf `<= 450` LOC, `0` direct `fetch()` calls in `src/components/**` and decomposed page shells, `0` native `title=` regressions on `IconTooltipButton`, `./node_modules/.bin/vite build` passing cleanly, unchanged `src/data/styleTestImageManifest.js` SHA-256, and Playwright desktop + mobile visual verification on CT100 `www`.

## Required Reads

- `AGENTS.md` (UI Button Convention: `IconTooltipButton` vs pure text-only buttons)
- `plans/architecture_idef0-modularization/design.md` (Phase 1 stabilized backend contracts)
- `plans/frontend_pages-modularization/proposal.md`
- `plans/frontend_pages-modularization/design.md`
- `plans/frontend_pages-modularization/idef0.json`
- `plans/frontend_pages-modularization/grafcet.json`
- `plans/frontend_pages-modularization/errors.md`
- `plans/frontend_pages-modularization/data-schema.json`
- `plans/frontend_pages-modularization/tasks.md`

## Stop Gates In Force

- **Gate 1 (Phase 1 dependency)**: Do NOT begin Slice 1+ runtime edits in `src/pages/` until Phase 1 Task `4.3` CT100 cutover is signed off.
- **Gate 2 (Build command safety)**: ALWAYS run `./node_modules/.bin/vite build`. **NEVER** run `npm run build` (its `prebuild` hook runs `scripts/build-style-test-image-manifest.mjs` and rewrites `src/data/styleTestImageManifest.js`).
- **Gate 3 (UI Button Convention)**: Every icon+text action button MUST use `src/components/IconTooltipButton.jsx` (`aria-label={label}`, zero native `title`, `extractDisabledWrapperClasses` preserved). Pure text-only buttons (`返回點數後台`, `載入更多`, `返回畫布`) MUST remain untouched.
- **Gate 4 (`beta` & manifest freeze)**: NEVER modify `beta` or `src/data/styleTestImageManifest.js` (`sha256: 16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c`).

## Execution-Ready Checklist

- [x] IDEF0 (`A0`, `A1`–`A4`) and GRAFCET (`S0`–`S5`, `G2`–`G4`) validated via `drawmiat` (`validate_diagram`) and rendered to 9 `.svg` artifacts (`idef0.A0.svg`–`idef0.A4.svg`, `grafcet.svg`, `grafcet.S2.svg`–`grafcet.S4.svg`).
- [x] 4-layer Frontend Acyclic Dependency Matrix (DAG) and target folder layout specified in `design.md`.
- [x] Outcome codomain (`ok`/`failed`/`empty`/`not-run`/`indeterminate`) and error catalogue defined in `errors.md`.
- [x] Strangler-Fig Slices 0–4 broken down into verifiable checklist items in `tasks.md`.
- [ ] Slice 0 `scripts/test-frontend-architecture-boundaries.mjs` and `src/api/` extraction executed when Phase 2 implementation begins.

## Phase 2 Pre-Refactor Baseline (2026-11-26)

| File | SHA-256 | Lines (`wc -l`) | Target Exit LOC |
| --- | --- | --- | --- |
| `src/pages/AIGenerate.jsx` | — | `2022` | `<= 350` |
| `src/pages/AdminPoints.jsx` | — | `1311` | `<= 350` |
| `src/pages/AdminOutputs.jsx` | — | `926` | `<= 350` |
| `src/components/IconTooltipButton.jsx` | — | `128` | `<= 250` (unchanged) |
| `src/data/styleTestImageManifest.js` | `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c` | — | frozen |
