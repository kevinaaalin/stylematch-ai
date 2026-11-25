# Spec: frontend_pages-modularization

## Purpose

This specification defines the Phase 2 IDEF0 functional decomposition (`A0`, `A1`–`A4`), IEC 60848 GRAFCET runtime state machine (`S0`–`S5` with `G2`/`G3`/`G4` sub-grafcets), 4-layer Acyclic Dependency Matrix (DAG), `IconTooltipButton` and build safety invariants, and Strangler-Fig Slices 0–4 migration contract for decomposing `src/pages/AdminOutputs.jsx` (926 LOC), `src/pages/AdminPoints.jsx` (1,311 LOC), and `src/pages/AIGenerate.jsx` (2,022 LOC).

## Requirements

### Requirement: Four-Layer Frontend DAG and Boundary Guard (A1)

All modularized frontend files under `src/api/`, `src/contracts/`, `src/hooks/`, `src/components/`, and `src/pages/` SHALL obey strict acyclic topological ordering (`api/contracts` -> `hooks/state` -> `components` -> `pages`), enforce page shell ceilings (`<= 350` LOC) and leaf ceilings (`<= 450` LOC), prohibit direct `fetch()` inside presentational components (`src/components/**`), and prohibit native `title` attributes on `IconTooltipButton` instances.

#### Scenario: Frontend boundary guard rejects component direct fetch and native title regression

- **WHEN** `scripts/test-frontend-architecture-boundaries.mjs` scans `src/api/**`, `src/contracts/**`, `src/hooks/**`, `src/components/{admin-outputs,admin-points,ai-generate}/**`, and `src/pages/{AdminOutputs,AdminPoints,AIGenerate}.jsx`
- **THEN** any direct `fetch(` call inside `src/components/**`, any upward import from `api`/`hooks`/`components` into `pages`, any cyclic import, any native `title=` prop on `<IconTooltipButton>`, or any file exceeding its LOC ceiling fails the guard with exit code `1`

### Requirement: UI Button Convention and Pure Text Preservation (AGENTS.md)

Every UI action button pairing an icon with a text label SHALL use `src/components/IconTooltipButton.jsx`, rendering only the icon visually while placing the label and optional `shortcut` inside the portaled tooltip (`aria-label={label}`, zero native `title`, `extractDisabledWrapperClasses` layout forwarding for disabled states), whereas pure text-only buttons (`返回點數後台`, `載入更多`, `返回畫布`) SHALL remain untouched.

#### Scenario: IconTooltipButton preserves Escape dismissal and disabled hover tooltip

- **WHEN** a user hovers or focuses a disabled `IconTooltipButton` or presses `Escape` while an `IconTooltipButton` tooltip is open inside `AdminOutputs`
- **THEN** the disabled wrapper preserves layout classes (`w-full`, `flex-1`, etc.) so the tooltip renders cleanly, and `Escape` sets `event.__iconTooltipDismissed = true` so page-level preview close behavior still fires outside fullscreen

### Requirement: AdminOutputs Inbox Decomposition and Export Parity (A2)

`src/pages/AdminOutputs.jsx` SHALL shrink from 926 LOC to a `<= 350` LOC shell delegating query/keyboard state (`A21`), bounded-concurrency authenticated image queue (`A22`), filter bar/browser (`A23`), and object-safe telemetry/360° inspector (`A24`), while preserving all named exports tested by `local-api/test-admin-outputs-ui.mjs`.

#### Scenario: Decomposed AdminOutputs renders object gpu_hardware and preserves keyboard navigation

- **WHEN** `AdminOutputs` renders an item whose `provider.gpu_hardware` is `{ devices: [...] }` and the admin presses `ArrowRight` or `Escape`
- **THEN** `formatGpuHardware` / `toDisplayText` serialize scalar strings without `[object Object]` or React crashes, `local-api/test-admin-outputs-ui.mjs` passes `11/11`, and `ArrowRight`/`Escape` advance or close the preview cleanly

### Requirement: AdminPoints Console and Audit Decomposition (A3)

`src/pages/AdminPoints.jsx` SHALL shrink from 1,311 LOC to a `<= 350` LOC shell delegating tab-lazy loading and mutations (`A31`), member wallet directory/grant-expiry/top-up panels (`A32`), point transactions ledger (`A33`), and usage-costs/IP-audit subviews (`A34`) without altering backend points-ledger invariants.

#### Scenario: IP Audit manual supplement jump opens inline adjustment and syncs self-wallet

- **WHEN** an admin triggers manual bonus supplement from `IpAuditTab` (`A34`) or adjusts points on `MemberWalletDirectory` (`A32`)
- **THEN** `useAdminPointsConsole` (`A31`) populates `PointAdjustmentPanel`, submits through `adminPointsApi`, reloads console data, and refreshes the admin's own wallet if `target.user_id === user.user_id`

### Requirement: AIGenerate Five-Mode Studio Decomposition (A4)

`src/pages/AIGenerate.jsx` SHALL shrink from 2,022 LOC to a `<= 350` LOC shell delegating session/polling hooks (`A41`), five-mode form panels (`A42`: `txt2img`, `img2img`, `inpaint`/`stagingMode`, `floorplan`, `panorama` 360° + 4-direction completion), media/mask staging (`A43`), preview/history canvas (`A44`), and points unlock/checkout/download (`A45`).

#### Scenario: Inpaint staging mode gates generation on mask coverage and trial history restores prior render

- **WHEN** the user enables `stagingMode` (`inpaint`) with insufficient mask coverage or clicks a prior render in `TrialRenderHistoryList`
- **THEN** `A43`/`A42` disable submission with an explicit reason until mask coverage meets the threshold, and `A44`/`A41` restore the selected `trialHistory` render into the preview canvas cleanly

### Requirement: Safe Build Command and Manifest Immutability

Frontend builds during Phase 2 slicing and cutover SHALL invoke `./node_modules/.bin/vite build` exclusively and SHALL NEVER invoke `npm run build`, preserving `src/data/styleTestImageManifest.js` byte-for-byte.

#### Scenario: Build gate verifies zero manifest drift

- **WHEN** Slice 4 runs `npm run lint` and `./node_modules/.bin/vite build`
- **THEN** ESLint reports `0` errors and `0` warnings, Vite builds `dist/` cleanly, and `sha256sum src/data/styleTestImageManifest.js` matches `16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c`

## Acceptance Checks

- [ ] `idef0.json` and `grafcet.json` pass `idef0_bundle`, `validate_diagram`, and render all 9 `.svg` artifacts (`idef0.A0.svg`–`idef0.A4.svg`, `grafcet.svg`, `grafcet.S2.svg`–`grafcet.S4.svg`).
- [ ] `plan-validate.ts plans/frontend_pages-modularization --target-state planned --placeholders block` and `gate.ts plan_check` return `ok: true`, `ready: true`, `0` blockers, `0` warnings.
- [ ] (Execution Exit — Slice 4) `AdminOutputs.jsx`, `AdminPoints.jsx`, `AIGenerate.jsx` each `<= 350` LOC; all leaves `<= 450` LOC; `scripts/test-frontend-architecture-boundaries.mjs` `0 fail`; `local-api/test-admin-outputs-ui.mjs` `11/11`; `npm run lint` `0/0`; `./node_modules/.bin/vite build` succeeds; `styleTestImageManifest.js` SHA-256 unchanged; Playwright desktop + mobile visual pass on CT100 `www`.
