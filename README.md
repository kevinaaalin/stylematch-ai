# StyleMatch AI — 系統架構說明書（IDEF0 + GRAFCET）

> **文件狀態**：
> - **Phase 1 後端核心 IDEF0 模組化（[`plans/architecture_idef0-modularization/`](plans/architecture_idef0-modularization/README.md)）**：**Slice 0–4 全數完成並已切換上線至 `www.stylematchai.com`**（`local-api/server.mjs` 由 `8,213 LOC` 精簡為 **`271 LOC`**，拆分為 **`40` 個單向 DAG 模組**，5 模式線上實測 + `warm-renew`/`warm-stop` + `AdminOutputs` 去重驗收全數通過）。
> - **Phase 2 前端頁面 IDEF0 模組化（[`plans/frontend_pages-modularization/`](plans/frontend_pages-modularization/README.md)）**：**Slice 0–4 全數完成並已切換上線至 `www.stylematchai.com`**（`AdminOutputs.jsx` `926 -> 175` LOC、`AdminPoints.jsx` `1,311 -> 243` LOC、`AIGenerate.jsx` `2,022 -> 300` LOC，`STYLEMATCH_FRONTEND_ARCH_STRICT=1` 7/7 全綠，桌機與手機 Playwright 視覺驗收零錯誤通過）。
> **目標定位**：先確立全平台 IDEF0 功能邊界、GRAFCET 任務狀態機與不可違背的依賴 DAG，再以 Strangler-Fig 分切片重構後端核心（Phase 1）與前端頁面（Phase 2）。

StyleMatch AI 是一套結合 **室內設計風格測試、AI 空間設計生成（文生圖 / 圖生圖 / 局部重繪 / 平面圖 1:1 物件鎖定 / 360° 全景圖）、點數帳本計費** 與 **iSAFE R5.2 / R9.2 工程治理案件控台** 的 SaaS 平台。

---

## 1. 系統總覽與架構演進背景（As-Is 現況痛點 → To-Be IDEF0 目標）

歷經密集功能疊代與線上緊急修補後，現行程式碼庫出現顯著的結構耦合與巨石檔（Monolith）現象：

| 層級 | 現況檔案（As-Is） | 實測規模 | 結構問題與 Phase 歸屬 |
| --- | --- | --- | --- |
| **後端核心** | [`local-api/server.mjs`](local-api/server.mjs) | **8,213 LOC** | 單檔混雜 HTTP 路由、驗證/OIDC/Google 登入、點數結算、PDF/影像處理、5 種 AI 生成管線（僅 `createImageTask` 單函式達 1,407 行）、360° 全景編排、StyleTest 寄送與 40+ 張 SQLite 資料表 |
| **VGPU 用戶端** | [`local-api/videomcp-adapter.mjs`](local-api/videomcp-adapter.mjs) + [`local-api/vgpumcp-txt2img-provider.mjs`](local-api/vgpumcp-txt2img-provider.mjs) | **2,154 + 1,685 = 3,839 LOC** | **雙套互不相容的 VGPU Client** 各自維護 transport、warm-VM 操作與狀態寫入，導致線上回歸反覆出現 |
| **輸出合併層** | [`local-api/admin-outputs.mjs`](local-api/admin-outputs.mjs) | **799 LOC** | 被迫以 160 行啟發式去重邏輯合併 `ai_image_tasks` 與 `stylematch_video_render_jobs` |
| **前端頁面（Phase 2）** | [`src/pages/AIGenerate.jsx`](src/pages/AIGenerate.jsx) / [`AdminPoints.jsx`](src/pages/AdminPoints.jsx) / [`AdminOutputs.jsx`](src/pages/AdminOutputs.jsx) | **2,022 / 1,311 / 926 LOC** | 列為 **Phase 2** 前端重構標的，待 Phase 1 穩定後端 `A6` API 契約後再拆解 |

### 為何會陷入 72 小時反覆回歸（Whack-a-Mole）？

1. **雙表漂移導致 `AdminOutputs` 重複列**：`server.mjs` 寫入 `ai_image_tasks`，而 `videomcp-adapter.mjs` 寫入 `stylematch_video_render_jobs`（單筆 360° 立方體全景最多產生 3 筆額外 `stage1` / `zenith` / `nadir` 子紀錄）。
2. **`warm-renew` 與 Adapter 行為分歧**：`createWarmManager` 僅綁定 `vgpumcp-txt2img-provider.mjs`，而 `videomcp-adapter.mjs` 另行透過 stdio 實作不同的 `warmRenew()`。
3. **`token_near_expiry` 安全緩衝不一致**：遠端 `vgpumcp` 設有 `600s` warm 關機門檻；`vgpumcp-txt2img-provider.mjs` 主動維持 `900s`（一般任務）/ `1500s`（warm renew）緩衝，但 `videomcp-adapter.mjs` 僅被動依賴 `vgpumcp-client` 啟動時刷新。
4. **複製貼上導致的 `render.width` / `render.height` 參數漂移**：`sdxl_inpaint` 嚴禁傳入 `render.width` / `render.height`（會觸發 `VMCP_RENDER_PARAM_OUT_OF_RANGE`），而 `sdxl_img2img` 卻必須傳入；多處內聯 payload 組裝（如 `runPoleRender`）導致錯誤跨模式滲漏。

### To-Be 解法：IDEF0 × GRAFCET × Strangler-Fig

- **IDEF0 靜態結構分解（`A0` / `A4` / `A5`）**：將系統嚴格切分為 **A1–A6 六大職責域**，以明確的 ICOM（Input / Control / Output / Mechanism）介面溝通，並透過自動化 DAG 邊界測試杜絕循環依賴與跨層直連。
- **GRAFCET 動態執行契約（`S0`–`S7`）**：所有 AI 生成模式共用同一條 `job-runner.mjs` 狀態機主幹，確保 **預扣點（S2）→ 算力執行（S4）→ 入帳或全額退點（S6 / S7）** 具備原子性與可預期錯誤碼。
- **Strangler-Fig 分切片漸進替換（Slices 0–4）**：先建邊界防護測試（Slice 0）→ 合併統一 VGPU 閘道 `A4`（Slice 1）→ 抽離 5+1 可插拔管線 `A5`（Slice 2）→ 抽離 `A1` / `A2` / `A6` 與路由直到 `server.mjs < 500 LOC`（Slice 3）→ 全量離線驗證與 5 模式整合驗收切換（Slice 4）。

---

## 2. 系統架構圖（IDEF0 / GRAFCET 原圖 + Mermaid 互動圖）

### 2.1 系統拓撲與模組依賴 DAG（Mermaid）

```mermaid
flowchart TD
    Browser["Browser SPA (React + Vite)"]
    Host["Production App Host (local-api/server.mjs, target under 500 LOC)"]
    Routes["HTTP Route Groups (local-api/modules/routes/)"]

    subgraph Core["Backend Core IDEF0 A1-A6 (Acyclic DAG)"]
        A1["A1 Auth / Principal (modules/auth/)"]
        A2["A2 Points Ledger (modules/ledger/)"]
        A3["A3 Design Media (modules/media/)"]
        A4["A4 Unified VGPU Compute Gateway (modules/vgpu-gateway/)"]
        A5["A5 Pluggable AI Pipelines (modules/pipelines/)"]
        A6["A6 Outputs Projection (modules/outputs/)"]
    end

    DB["SQLite SSOT (local-api/data/isafe.db)"]
    VGPU["GPU Compute Gateway (vgpumcp / Colab Warm VM)"]
    WebDAV["Local Staging Socket (dav.sock) / File Assets"]

    Browser --> Host
    Host --> Routes
    Routes --> A1
    Routes --> A5
    Routes --> A6
    A5 --> A1
    A5 --> A2
    A5 --> A3
    A5 --> A4
    A6 --> A1
    A6 --> A2
    A2 --> DB
    A6 --> DB
    A3 --> WebDAV
    A4 --> VGPU
    A4 --> WebDAV
```

### 2.2 IDEF0 全站功能分解圖（A0）

![IDEF0 A0 全站架構圖](plans/architecture_idef0-modularization/idef0.A0.svg)

A0 頂層圖依據 IDEF0 ICOM 規範定義六個互不重疊的功能方塊與介面箭頭：
- **Input（左入）**：`Client Request And Credentials`、`Billing Action Request`、`Raw Design Photos And Floorplans`、`Generation Prompt And Mode Parameters`、`Output Query And Filter Criteria`。
- **Control（上入）**：`Member Tier And Auth Policy`、`Pricing Rules And Expiry Policy`、`Canvas Aspect And Mask Policy`、`Account Priority And Traffic Policy`、`Pipeline Parity And Lock Thresholds`、`Output Retention And Preview Policy`。
- **Mechanism（下入）**：`Auth Verification Runtime`、`SQLite Atomic Transaction Ledger`、`Python And ImageMagick Media Tools`、`Compute Service And Warm Lease Pool`、`Pluggable Mode Pipeline Workers`、`Admin Outputs Store And Web Client`。
- **Output（右出）**：`Verified Principal Context`、`Point Hold And Settlement Ledger`、`Normalized Source Media And Masks`、`Compute Result And Spend Receipt`、`Finalized Generation Output`、`Customer Images And Admin Projections`。

### 2.3 IDEF0 A4 統一 VGPU 計算閘道分解圖

![IDEF0 A4 統一 VGPU 計算閘道](plans/architecture_idef0-modularization/idef0.A4.svg)

A4（`local-api/modules/vgpu-gateway/`）徹底終結雙 VGPU Client 分裂，分為四個子模組：
- **A41 `Manage Account Token Pool`（`account-token-pool.mjs`）**：單一記憶體 OAuth `tokenCache`，強制一般任務提前 **`>= 900s`**、`warmRenew` 提前 **`>= 1500s`** 換發憑證（遠高於 `vgpumcp` 的 `600s` `token_near_expiry` 關機紅線），並套用 `miatlab.api` 封鎖清單與最多 16 組 unpinned 帳號選取策略。
- **A42 `Execute Unified Compute Transport`（`unified-transport.mjs`）**：整併 HTTPS / Bun service runner、stdio bridge、`dav.sock` WebDAV 暫存、FIFO 算力排程佇列與 pre-S1 啟動失敗轉移（failover）。
- **A43 `Govern Warm Lease Lifecycle`（`warm-lease-manager.mjs`）**：吸收 `vgpu-warm-policy.mjs`，依據 `Asia/Taipei` 站台流量動態核發 **`1h–4h`（`3600s–14400s`）** warm TTL，並管理每 25 分鐘自動 `warmRenew` 與閒置 `warmStop`。
- **A44 `Normalize Compute Spend Receipts`（`receipt-normalizer.mjs`）**：將異質服務回應統一轉換為標準 `ComputeResultReceipt`，並嚴格區分 `ok` / `failed` / `empty` / `not-run` / `indeterminate` 五種結果分類。

### 2.4 IDEF0 A5 可插拔 AI 生成管線分解圖

![IDEF0 A5 可插拔 AI 生成管線](plans/architecture_idef0-modularization/idef0.A5.svg)

A5（`local-api/modules/pipelines/`）以共用核心 `job-runner.mjs` 驅動 6 個完全隔離的模式外掛，每個模式各自擁有純函式 `buildComputeSpec()` 以根除跨模式參數污染：
- **A51 `Run Text Generation Pipeline`（`txt2img-pipeline.mjs`）**：文生圖提示詞水合與 SDXL parity 參數組裝。
- **A52 `Run Image Restyle Pipeline`（`img2img-pipeline.mjs`）**：圖生圖風格改繪、IP-Adapter 參數注入與強制提供 `render.width` / `render.height`。
- **A53 `Run Masked Inpaint Pipeline`（`inpaint-pipeline.mjs`）**：遮罩局部重繪，強制套用 `grow_mask_by` / `inpaint_mode` 並**禁止傳入** `render.width` / `render.height`。
- **A54 `Enforce Floorplan Object Lock`（`floorplan-lock-pipeline.mjs`）**：平面圖俯視／剖視生成，包裝 `floorplan-object-lock-harness.mjs` 執行 1:1 幾何與物件數量驗證（含 Gemini / Vertex fallback）。
- **A55 `Compose Polar Panorama Cubemap`（`pano360-cubemap-pipeline.mjs`）**：360° 立方體極區全景三階段管線（Option A：水平滾動重繪 → 錯開執行 zenith / nadir 極區面修補 → 無縫等距柱狀投影合成）。
- **A56 `Deliver Style Test Proposals`（`style-test-proposal-pipeline.mjs`）**：StyleTest 背景 4 圖佇列、SMTP / `data/email-outbox` 寄送與提案快照整理。

### 2.5 GRAFCET 任務狀態機與溫機生命週期圖

![GRAFCET 主任務狀態機](plans/architecture_idef0-modularization/grafcet.svg)

<details>
<summary>展開檢視 GRAFCET 子狀態圖：S4 算力調度（grafcet.S4.svg）與 S5 後處理（grafcet.S5.svg）</summary>

#### G4：S4 Unified VGPU Dispatch 子狀態機（`A41`–`A44`）

![GRAFCET S4 算力調度子狀態機](plans/architecture_idef0-modularization/grafcet.S4.svg)

#### G5：S5 Mode Post-Process 子狀態機（`A5`）

![GRAFCET S5 後處理子狀態機](plans/architecture_idef0-modularization/grafcet.S5.svg)

</details>

```mermaid
stateDiagram-v2
    [*] --> S0_Idle
    S0_Idle --> S1_AuthValidate : "job_submitted"
    S1_AuthValidate --> S2_PointHold : "auth_and_schema_checked"
    S2_PointHold --> S3_MediaPrep : "point_hold_evaluated"
    S3_MediaPrep --> S4_VgpuDispatch : "media_prep_evaluated"

    state S4_VgpuDispatch {
        [*] --> G4_TokenPool
        G4_TokenPool --> G4_WarmReuse : "warm_lease_available"
        G4_TokenPool --> G4_FifoQueue : "NOT warm_lease_available AND fifo_slot_busy"
        G4_TokenPool --> G4_ColdFallback : "NOT warm_lease_available AND NOT fifo_slot_busy"
        G4_WarmReuse --> G4_Receipt : "warm_job_settled"
        G4_FifoQueue --> G4_Receipt : "queued_job_settled"
        G4_ColdFallback --> G4_Receipt : "cold_job_settled"
    }

    S4_VgpuDispatch --> S5_PostProcess : "X47_dispatch_settled"

    state S5_PostProcess {
        [*] --> G5_ModeBranch
        G5_ModeBranch --> G5_FloorplanLock : "mode_floorplan_lock"
        G5_ModeBranch --> G5_CubemapCompose : "mode_pano360_cubemap"
        G5_ModeBranch --> G5_QualityInspect : "other_modes"
        G5_FloorplanLock --> G5_Finalize : "lock_verified"
        G5_CubemapCompose --> G5_Finalize : "cubemap_composed"
        G5_QualityInspect --> G5_Finalize : "artifact_inspected"
    }

    S5_PostProcess --> S6_AtomicCommit : "pipeline_ok"
    S5_PostProcess --> S7_AtomicRefund : "NOT pipeline_ok"
    S6_AtomicCommit --> S0_Idle : "commit_and_index_done"
    S7_AtomicRefund --> S0_Idle : "refund_and_error_recorded"
```

---

## 3. 六大核心模組（A1–A6）職責與目錄結構

### 3.1 模組職責一覽表

| 域別 | 名稱 | Facade 入口（`<= 500 LOC`） | 葉模組（`<= 1000 LOC`） | 核心職責與關鍵 Exports |
| --- | --- | --- | --- | --- |
| **A1** | Authorize Request Principal | `local-api/modules/auth/auth-facade.mjs` | `identity-service.mjs` | 會員 JWT / Google / OIDC / 手機 / LINE 驗證、速率限制、案件 ABAC (`getAuthUser`, `assertAdminUser`, `assertCaseAuthorization`, `requireVerifiedMember`) |
| **A2** | Settle Points Ledger | `local-api/modules/ledger/ledger-facade.mjs` | `billing-settlement.mjs` | 包裝 `points-ledger.mjs`，執行原子預扣／確認／退點與 `usage_cost_records` 結算 (`holdFeaturePoints`, `commitFeatureUsage`, `refundHeldPoints`, `getWalletSummary`) |
| **A3** | Ingest Design Media | `local-api/modules/media/media-facade.mjs` | `source-media-resolver.mjs`, `canvas-normalizer.mjs` | 來源圖／PDF 轉 PNG 解析、EXIF 剝除、SDXL 64px 畫布對齊、2:1 等距柱狀展開圖前處理 (`resolveSourceMediaEntry`, `persistTaskBeforeSource`, `normalizeReferenceCanvas`) |
| **A4** | Orchestrate Compute Gateway | `local-api/modules/vgpu-gateway/index.mjs` | `account-token-pool.mjs`, `unified-transport.mjs`, `warm-lease-manager.mjs`, `receipt-normalizer.mjs` | 全系統唯一 VGPU 閘道：單一 token pool、transport + `dav.sock`、動態溫機租約與標準收據 (`createVgpuGateway`, `executeComputeJob`, `warmRenew`, `warmStop`, `health`) |
| **A5** | Execute Generation Pipelines | `local-api/modules/pipelines/job-runner.mjs` | `txt2img`, `img2img`, `inpaint`, `floorplan-lock`, `pano360-cubemap`, `style-test-proposal` | GRAFCET `S0`–`S7` 任務執行引擎 + 6 個獨立模式外掛 (`runGenerationJob`, `registerPipeline`, `refreshTaskStatus`) |
| **A6** | Index Customer Output Views | `local-api/modules/outputs/outputs-facade.mjs` | `task-projection-store.mjs` | 單一表 `ai_image_tasks` 投影（內含 `stage_renders[]` 遙測）、WebP 縮圖快取與下載權限檢查 (`createOutputsService`, `listAdminOutputs`, `readOutputAsset`, `getDownloadEntitlement`) |
| **支援層** | Governance & Routes | `local-api/modules/routes/*.mjs` | `local-api/modules/governance/*.mjs` | 抽離 iSAFE R5.2 / R9 治理與空間專案服務，以及精簡 HTTP 路由分派器，確保 `server.mjs` 退居純組裝根 |

### 3.2 目標目錄結構（`local-api/modules/` 與前端 Phase 2 標的）

```text
stylematchai/
├── local-api/
│   ├── server.mjs                                  # 薄組裝根 (< 500 LOC；現況 8,213 LOC)
│   ├── test-architecture-boundaries.mjs            # DAG 與邊界靜態守衛測試 (Slice 0)
│   ├── points-ledger.mjs                           # 錢包/到期算術 SSOT（凍結不可破壞）
│   └── modules/
│       ├── auth/                                   # A1
│       │   ├── auth-facade.mjs
│       │   └── identity-service.mjs
│       ├── ledger/                                 # A2
│       │   ├── ledger-facade.mjs
│       │   └── billing-settlement.mjs
│       ├── media/                                  # A3
│       │   ├── media-facade.mjs
│       │   ├── source-media-resolver.mjs
│       │   └── canvas-normalizer.mjs
│       ├── vgpu-gateway/                           # A4（唯一允許接觸 vgpumcp）
│       │   ├── index.mjs
│       │   ├── account-token-pool.mjs              # A41
│       │   ├── unified-transport.mjs               # A42
│       │   ├── warm-lease-manager.mjs              # A43
│       │   └── receipt-normalizer.mjs              # A44
│       ├── pipelines/                              # A5（GRAFCET S0-S7）
│       │   ├── job-runner.mjs
│       │   ├── txt2img-pipeline.mjs                # A51
│       │   ├── img2img-pipeline.mjs                # A52
│       │   ├── inpaint-pipeline.mjs                # A53
│       │   ├── floorplan-lock-pipeline.mjs         # A54
│       │   ├── pano360-cubemap-pipeline.mjs        # A55
│       │   └── style-test-proposal-pipeline.mjs    # A56
│       ├── outputs/                                # A6
│       │   ├── outputs-facade.mjs
│       │   └── task-projection-store.mjs
│       ├── governance/                             # iSAFE R5.2 / R9 與空間案件服務
│       │   ├── isafe-cases-service.mjs
│       │   ├── r9-governance-service.mjs
│       │   └── spatial-project-service.mjs
│       └── routes/                                 # 薄 HTTP 路由群組
│           ├── auth-user-routes.mjs
│           ├── admin-routes.mjs
│           ├── ai-generation-routes.mjs
│           ├── stylematch-project-routes.mjs
│           └── isafe-governance-routes.mjs
└── src/pages/                                      # Phase 2 前端模組化標的（Phase 1 不改動）
    ├── AIGenerate.jsx                              # 2,022 LOC（待 Phase 2 拆分）
    ├── AdminPoints.jsx                             # 1,311 LOC（待 Phase 2 拆分）
    └── AdminOutputs.jsx                            # 926 LOC（待 Phase 2 拆分）
```

---

## 4. 架構護欄與不可違反契約（Architecture Guardrails）

所有護欄均會在 Slice 0 起由 [`local-api/test-architecture-boundaries.mjs`](plans/architecture_idef0-modularization/design.md#L73-L92) 以靜態 ESM import 分析強制把關，任何違規皆視為建置失敗（Hard Fail）：

1. **嚴格有向無環依賴（Acyclic DAG）**：
   - 拓撲順序嚴格限定為 **`A1 -> {A2, A3} -> A5 -> A6`** 與 **`A4 -> {A5, A6}`**，允許循環依賴數為 **`0`**。
   - `A4`（`vgpu-gateway`）嚴禁向上匯入 `pipelines/*`、`ledger/*`、`auth/*`、`outputs/*`、`media/*`、`routes/*` 或 `server.mjs`。
   - `A5`（`pipelines/*`）僅能透過 Facade 存取 `A2`、`A3` 與 `A4`（`vgpu-gateway/index.mjs`），不得直接匯入 `A6`、`routes/*` 或 `A4` 內部子檔案。
2. **唯一 VGPU 傳輸邊界（Single Transport Boundary）**：
   - **僅限 `A4`（`local-api/modules/vgpu-gateway/**`）** 允許出現 `vgpumcp`、`videomcp-stdio`、`dav.sock` 或 `vgpumcp-client` 相關呼叫與組裝；違反即觸發 `ARCH_VGPU_TRANSPORT_LEAK`。
3. **唯一帳本寫入邊界（Single Ledger Mutation Boundary）**：
   - **僅限 `A2`（`local-api/modules/ledger/**` 與 `local-api/points-ledger.mjs`）** 可異動 `user_point_wallets`、`user_point_transactions`、`usage_cost_records` 與 `point_grant_expiries`；原有錢包 `BEGIN IMMEDIATE` 原子性與年底點數到期算術**保持凍結**。
4. **檔案行數上限（LOC Ceilings）**：
   - 組裝根與 Facade 層（含 `local-api/server.mjs`）**`<= 500 LOC`**；葉模組 **`<= 1,000 LOC`**（各模組具體上限見 [`design.md`](plans/architecture_idef0-modularization/design.md#L27-L71)）。
5. **單一輸出實相投影（Unified Output Projection, A6）**：
   - `ai_image_tasks` 為客戶生成歷史與 `AdminOutputs` 的唯一寫入來源（將多階段 360° / floorplan 診斷寫入 `provider_metadata.stage_renders[]`），全面停止對 `stylematch_video_render_jobs` 的新寫入（僅保留舊資料唯讀相容）。
6. **型別化結果值域（Outcome Codomain）**：
   - `A1`–`A6` 與 `G0` 必須明確回傳 `ok` / `failed` / `empty` / `not-run` / `indeterminate` 五類狀態（禁止以 bare boolean 或 `null` 掩蓋 `indeterminate` / `not-run`；詳見 [`errors.md`](plans/architecture_idef0-modularization/errors.md)）。
7. **建置、測試與 UI 開發鐵律**：
   - **前端建置**：在有保留既有清單保護需求時，請執行 **`./node_modules/.bin/vite build`**（避免直接執行 `npm run build` 觸發 `prebuild` 重新掃描覆寫 [`src/data/styleTestImageManifest.js`](src/data/styleTestImageManifest.js)）。
   - **執行環境**：後端 `node --test` 測試套件以 **Node 24** 為準；禁止未授權更動 `beta` 環境或分支。
   - **前端按鈕規範（見 [`AGENTS.md`](AGENTS.md)）**：凡同時包含圖示與文字標籤的操作按鈕一律必須使用 `src/components/IconTooltipButton.jsx`（只視覺呈現圖示，文字與快捷鍵透過 Portal Tooltip 顯示，**禁止設定原生 `title` 屬性**）；純文字按鈕則維持原貌不動。

---

## 5. Strangler-Fig 分切片重構路線圖（Slices 0–4）

每個切片均設有不可跳過的驗證閘（`0 fail` + `test-architecture-boundaries.mjs` 綠燈）才允許推進至下一切片。完整工程規劃文件收錄於 [`plans/architecture_idef0-modularization/`](plans/architecture_idef0-modularization/README.md)：

| Slice | 階段目標 | 主要交付物 | 過關驗收閘（Gate Before Next Slice） |
| --- | --- | --- | --- |
| **Slice 0** | 特性基線與架構 DAG 守衛 | `local-api/test-architecture-boundaries.mjs`、現況離線回歸基線、`points-ledger.mjs` 與 `styleTestImageManifest.js` 安全校驗和 | 既有離線測試基線留存，DAG 守衛可執行並產出基準報告 |
| **Slice 1** | **A4 統一 VGPU 計算閘道** | 整併 `videomcp-adapter.mjs` + `vgpumcp-txt2img-provider.mjs` + `vgpu-account-selection.mjs` + `vgpu-warm-policy.mjs` 至 `local-api/modules/vgpu-gateway/`（`A41`–`A44`），舊檔案暫留薄 shim | Gateway 單元測試（`900s`/`1500s` 緩衝、warm-renew 一致性、16 帳號 failover）+ 全量離線測試 + DAG 守衛 `0 fail` |
| **Slice 2** | **A5 可插拔管線與 GRAFCET 引擎** | 抽離 `A3` 媒體模組；建立 `job-runner.mjs`（`S0`–`S7`）與 6 個模式外掛（`txt2img`、`img2img`、`inpaint`、`floorplan-lock`、`pano360-cubemap`、`style-test-proposal`）；`createImageTask` 轉接至 `job-runner` | 5 模式管線單元測試（含 `inpaint` 禁止 `render.width`/`height`）+ hold/refund 異常退點測試 + 全量離線測試 + DAG 守衛 `0 fail` |
| **Slice 3** | **A1/A2/A6 抽離與 `server.mjs` 瘦身** | 抽離 `A1` auth、`A2` ledger facade、`A6` 單表輸出投影、`governance/` 與 `routes/`，消除 `AdminOutputs` 雙表重複列 | `wc -l local-api/server.mjs < 500`、`AdminOutputs` 去重測試、`test-points-and-admin.mjs`、`test-point-grant-expiry.mjs` + DAG 守衛 `0 fail` |
| **Slice 4** | **全域驗證與切換（僅實作階段）** | 移除 `videomcp-adapter.mjs` / `vgpumcp-txt2img-provider.mjs` 過渡 shim，完成全量離線測試與單次 4h warm VM 五模式整合驗證 | 離線全測 `0 fail` + `./node_modules/.bin/vite build` 成功 + `beta` 與 manifest 未更動 + 單次 5 模式線上驗收通過後始展開 Phase 2 前端拆分 |

### 架構規劃規格書索引

- [`proposal.md`](plans/architecture_idef0-modularization/proposal.md) — 問題根因分析、Phase 1/2 邊界與退出條件
- [`spec.md`](plans/architecture_idef0-modularization/spec.md) — 正式功能需求與驗收情境（Requirements & Scenarios）
- [`design.md`](plans/architecture_idef0-modularization/design.md) — 目標目錄樹、DAG 依賴矩陣與設計決策（`DD-1`–`DD-7`）
- [`tasks.md`](plans/architecture_idef0-modularization/tasks.md) — Strangler-Fig Slices 0–4 詳細任務拆解（21 項任務）
- [`errors.md`](plans/architecture_idef0-modularization/errors.md) — Outcome Codomain 與完整錯誤碼目錄
- [`observability.md`](plans/architecture_idef0-modularization/observability.md) — 架構護欄遙測事件與量化指標

---

## 6. 開發與驗證快速指引

### 6.1 前端開發與建置（Vite + React）

```bash
npm install
npm run dev
# 預設開發網址：http://127.0.0.1:4173
```

```bash
# Production Build（直接呼叫 vite build，避免 npm run build 的 prebuild 改動 styleTestImageManifest.js）
./node_modules/.bin/vite build
npm run preview
# Build output 目錄：dist/
```

前端程式碼規範與局部測試：

```bash
npm run lint
npm run typecheck
npm test
```

### 6.2 後端 Local API 與離線測試（`local-api/`）

後端採用零框架相依的 Node ESM HTTP 伺服器與內建 SQLite（資料位於 `local-api/data/isafe.db`），涵蓋 StyleTest 寄送、點數帳本、`Cases` 案件控台與 iSAFE `R5.2` / `R9.2` 本地治理端點（端點清單見 [`local-api/README.md`](local-api/README.md)）：

```bash
cd local-api
npm start

# 執行後端核心離線測試套件（建議使用 Node 24 執行 node --test）
npm test
```

> **安全提醒**：請勿將 `.env.production.local`、`smtp-config.local`、服務帳號憑證、JWT 或任何私密參數提交至版控或寫入文件。
