# Spec: architecture_idef0-modularization

## Purpose

This specification defines the IDEF0 functional decomposition (`A-0` / `A0` with `A4` and `A5` child levels), the IEC 60848 GRAFCET runtime state machine (`S0`–`S7`), the Acyclic Dependency Matrix (DAG), and the Strangler-Fig incremental migration contract for modularizing the StyleMatch AI backend (`local-api/`) while preserving all production wallet, expiry, and `beta` safety invariants.

## Requirements

### Requirement: Six-Box Platform Functional Decomposition (A0)

The StyleMatch AI platform SHALL decompose into six non-overlapping IDEF0 functional domains (`A1` Authorize Request Principal, `A2` Settle Points Ledger, `A3` Ingest Design Media, `A4` Orchestrate Compute Gateway, `A5` Execute Generation Pipelines, `A6` Index Customer Output Views) connected by explicit ICOM arrows and an acyclic dependency graph.

#### Scenario: Architecture boundary guard enforces DAG rules

- **WHEN** `local-api/test-architecture-boundaries.mjs` scans ESM imports across `local-api/modules/**` and `local-api/server.mjs`
- **THEN** zero circular dependencies exist, no pipeline (`A5`) imports `auth` (`A1`) or `outputs` (`A6`) or raw `vgpumcp` transport internals, and `A4` (`vgpu-gateway`) has zero upward imports into `A5`, `A6`, or `routes`

### Requirement: Unified VGPU Compute Gateway (A4)

All `vgpumcp` interactions (HTTPS/Bun service transport, stdio bridge, WebDAV staging, OAuth token refresh with `>= 900s` job margin and `>= 1500s` warm-renew margin, unpinned 8-account selection, `1h`–`4h` dynamic warm-VM lifecycle, and canonical receipt normalization) SHALL be encapsulated exclusively inside `local-api/modules/vgpu-gateway/` (`A4`).

#### Scenario: Warm renew and generation share one token pool and warm lease state

- **WHEN** `warmManager.manualRenew()` or any AI generation mode dispatches a job to `vgpumcp`
- **THEN** both paths acquire credentials from the single `account-token-pool` enforcing `>= 900s` (`1500s` on `warmRenew`) ahead of `vgpumcp`'s `600s` `token_near_expiry` cutoff and emit one canonical receipt schema (`ComputeResultReceipt`)

### Requirement: Pluggable Generation Pipelines Under GRAFCET Runner (A5)

Every AI generation mode (`txt2img`, `img2img`, `inpaint`, `floorplan-lock`, `pano360-cubemap`, and `style-test-proposal`) SHALL execute as an isolated mode plugin under one shared GRAFCET job runner implementing `S0` Idle → `S1` Auth & Schema Validate → `S2` Atomic Point Hold → `S3` Media Prep → `S4` Unified VGPU Dispatch → `S5` Mode Post-Process → `S6` Atomic Commit & Single Output Index (or `S7` Atomic Refund & Canonical Error Code).

#### Scenario: Mode failure after point hold triggers deterministic atomic refund

- **WHEN** a generation job passes `S2` (atomic point hold) and fails or times out in `S3`, `S4`, or `S5`
- **THEN** the GRAFCET runner transitions deterministically to `S7`, invokes `A2` idempotent refund for the held reference, records a single terminal status on `ai_image_tasks`, and returns a canonical error code from `errors.md`

### Requirement: Single Output Ledger Projection and Thin Composition Root (A6 / Server)

Customer and admin output views (`A6`) SHALL project from a single canonical task ledger (`ai_image_tasks` with structured stage telemetry) without generating duplicate `AdminOutputs` rows, and `local-api/server.mjs` SHALL serve strictly as a `< 500`-line composition root after Slice 3.

#### Scenario: Multi-stage 360 cubemap job appears as one output entry

- **WHEN** `A55` executes a 3-pass `pano360-cubemap` job (stage 1 roll + zenith + nadir poles)
- **THEN** `A6` indexes exactly one customer/admin output record carrying nested `stage_renders[]` diagnostics instead of duplicate per-stage rows

### Requirement: Hard Safety Rails and Strangler-Fig Slicing

Phase 1 modularization SHALL proceed strictly through Slices 0–4 without mutating `beta`, `src/data/styleTestImageManifest.js`, or `local-api/points-ledger.mjs` wallet/expiry invariants, and without running production deploys or live burn-in tests during planning.

#### Scenario: Slice gate blocks advancement on any test or boundary failure

- **WHEN** an extracted slice is evaluated before starting the next slice
- **THEN** all existing offline tests (`local-api/test-*.mjs`, `npm test`) and `local-api/test-architecture-boundaries.mjs` report `0 fail`

## Acceptance Checks

- [ ] `idef0.json` and `grafcet.json` pass `specbase_idef0_bundle`, `specbase_diagram_validate`, and render all `.svg` artifacts via `specbase_diagram_generate` (`plans/architecture_idef0-modularization/idef0.*.svg`, `grafcet.svg`).
- [ ] `plan-validate.ts plans/architecture_idef0-modularization --target-state planned --placeholders block` and `gate.ts plan_check` return `ok: true` with zero blockers.
- [ ] (Execution Exit — Slice 3/4) `local-api/server.mjs` < 500 LOC, `local-api/test-architecture-boundaries.mjs` passes with 0 violations, full offline suite passes 0 fail, and single 5-mode live verification passes on 4h warm VM.
