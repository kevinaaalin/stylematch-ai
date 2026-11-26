import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

import {
  fmtDateOnly,
  formatGrantExpiryTierRevert,
} from "../src/components/admin-points/adminPointsFormatters.js";
import {
  buildManualSupplementDraft,
  executeMemberIdTopup,
  executeQuickEmailTopup,
  shouldSyncSelfWallet,
} from "../src/hooks/admin-points/useAdminPointsConsole.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const scratch = join(repoRoot, "node_modules", ".cache", `admin-points-ui-${process.pid}-${Date.now()}`);

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.localStorage = originalLocalStorage;
});

async function loadComponent(relPath, bundleName) {
  mkdirSync(scratch, { recursive: true, mode: 0o700 });
  const outfile = join(scratch, bundleName);
  await build({
    entryPoints: [join(repoRoot, relPath)],
    bundle: true,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    outfile,
    alias: { "@": join(repoRoot, "src") },
    external: ["react", "react/*", "react-dom", "react-dom/*", "react-router-dom"],
    loader: { ".js": "jsx" },
    define: { "import.meta.env": JSON.stringify({ BASE_URL: "/" }) },
    logLevel: "silent",
  });
  globalThis.window ??= globalThis;
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const mod = await import(pathToFileURL(outfile).href);
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  return { mod, React, renderToStaticMarkup };
}

function extractButtonByAriaLabel(html, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(new RegExp(`<button\\b[^>]*aria-label="${escaped}"[^>]*>([\\s\\S]*?)</button>`));
  assert.ok(match, `Expected button with aria-label="${label}"`);
  return match[0];
}

function assertIconOnlyButton(html, label) {
  const btnHtml = extractButtonByAriaLabel(html, label);
  assert.doesNotMatch(btnHtml, /\btitle="/, `Button "${label}" must not emit native title attribute`);
  assert.match(btnHtml, /<svg\b/, `Button "${label}" must render an icon SVG`);
  const inner = btnHtml.replace(/^<button\b[^>]*>/, "").replace(/<\/button>$/, "");
  const withoutSvg = inner.replace(/<svg\b[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "").trim();
  assert.equal(withoutSvg, "", `Button "${label}" must not render visible text next to its icon (got "${withoutSvg}")`);
}

test("AdminPoints top-up by ID and email routes through adminPointsApi and refreshes self wallet appropriately", async () => {
  const requests = [];
  globalThis.localStorage = {
    getItem: (k) => (k === "stylematch_member_token" ? "tok_admin" : null),
    setItem: () => {},
    removeItem: () => {},
  };
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
    return new Response(
      JSON.stringify({
        email: requests[requests.length - 1].body?.email || "target@example.com",
        user_id: "u_target",
        wallet: { balance: 250 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  let reloadCount = 0;
  let selfRefreshCount = 0;
  const loadConsoleData = async () => {
    reloadCount += 1;
  };
  const adminUser = { user_id: "u_admin", email: "admin@example.com" };
  const makeSync = (u) => async (uid, em) => {
    if (shouldSyncSelfWallet(u, { userId: uid, email: em })) {
      selfRefreshCount += 1;
    }
  };

  // 1) Top-up by email triggers topup-by-email and refreshes self wallet when matching admin.
  const emailRes = await executeQuickEmailTopup({
    email: "admin@example.com",
    amount: "100",
    note: "測試儲值",
    loadConsoleData,
    syncSelfWallet: makeSync(adminUser),
  });
  assert.equal(emailRes.ok, true);
  assert.match(emailRes.notice.text, /儲值 \+100/);
  assert.equal(requests[0].url.endsWith("/api/v1/admin/members/topup-by-email"), true);
  assert.deepEqual(requests[0].body, { email: "admin@example.com", amount: 100, note: "測試儲值" });
  assert.equal(reloadCount, 1);
  assert.equal(selfRefreshCount, 1);

  // 2) Top-up by ID for another member does NOT trigger self-wallet refresh.
  const otherRes = await executeMemberIdTopup({
    member: { user_id: "u_other", email: "other@example.com" },
    amount: 50,
    note: "快速儲值",
    successText: (res) => `已儲值 ${res.wallet.balance}`,
    loadConsoleData,
    syncSelfWallet: makeSync(adminUser),
  });
  assert.equal(otherRes.ok, true);
  assert.equal(requests[1].url.endsWith("/api/v1/admin/members/u_other/points/topup"), true);
  assert.equal(reloadCount, 2);
  assert.equal(selfRefreshCount, 1);

  // 3) Top-up by ID for admin self DOES trigger self-wallet refresh.
  await executeMemberIdTopup({
    member: adminUser,
    amount: 500,
    note: "自儲",
    successText: () => "ok",
    loadConsoleData,
    syncSelfWallet: makeSync(adminUser),
  });
  assert.equal(requests[2].url.endsWith("/api/v1/admin/members/u_admin/points/topup"), true);
  assert.equal(reloadCount, 3);
  assert.equal(selfRefreshCount, 2);

  // 4) Invalid email / zero amount rejected cleanly without network calls.
  const emptyEmail = await executeQuickEmailTopup({ email: "  ", amount: "100" });
  assert.equal(emptyEmail.ok, false);
  assert.equal(emptyEmail.notice.type, "error");
  const zeroAmount = await executeQuickEmailTopup({ email: "a@b.com", amount: "0" });
  assert.equal(zeroAmount.ok, false);
  assert.equal(requests.length, 3);
});

test("buildManualSupplementDraft prepares IP audit supplement jump to members tab", () => {
  const acc = { user_id: "u_blocked", email: "blocked@example.com", name: "受限會員", points_balance: 0 };
  const draft = buildManualSupplementDraft(acc);
  assert.equal(draft.activeTab, "members");
  assert.equal(draft.adjustTarget, acc);
  assert.equal(draft.adjustAmount, "100");
  assert.equal(draft.emailInput, "blocked@example.com");
  assert.match(draft.adjustNote, /人工審核補發/);
});

test("GrantExpiriesBanner and adminPointsFormatters format scheduled/expired/reverted tiers cleanly", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  assert.equal(fmtDateOnly("2026-12-31T15:59:59Z"), "2026/12/31");
  assert.equal(
    formatGrantExpiryTierRevert({ status: "expired", granted_tier: "pro", revert_tier_to: "free", reverted_tier: true }),
    "pro → free（已回復）",
  );
  assert.equal(
    formatGrantExpiryTierRevert({ status: "expired", granted_tier: "pro", revert_tier_to: "free", reverted_tier: false }),
    "pro → free（略過）",
  );

  const { mod, React, renderToStaticMarkup } = await loadComponent(
    "src/components/admin-points/GrantExpiriesBanner.jsx",
    "grant-expiries.bundle.mjs",
  );
  const html = renderToStaticMarkup(
    React.createElement(mod.GrantExpiriesBanner, {
      grantExpiries: [
        {
          id: "ge_1",
          email: "vip@example.com",
          granted_points: 200,
          expires_at: "2026-12-31",
          status: "scheduled",
          preview: { clawback_points: 120 },
          granted_tier: "pro",
          revert_tier_to: "free",
        },
      ],
    }),
  );
  assert.match(html, /測試期贈點到期設定/);
  assert.match(html, /vip@example\.com/);
  assert.match(html, /待到期/);
  assert.match(html, /pro → free/);
});

test("AdminPoints components enforce IconTooltipButton rules and keep pure-text buttons untouched", async (t) => {
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const quickMod = await loadComponent(
    "src/components/admin-points/QuickTopupAndAdjustCards.jsx",
    "quick-topup.bundle.mjs",
  );
  const quickHtml = quickMod.renderToStaticMarkup(
    quickMod.React.createElement(
      "div",
      null,
      quickMod.React.createElement(quickMod.mod.QuickTopupCard, { emailInput: "a@b.com", emailAmount: "100" }),
      quickMod.React.createElement(quickMod.mod.PointAdjustmentPanel, {
        adjustTarget: { user_id: "u1", email: "a@b.com", name: "測試者", points_balance: 50 },
        adjustAmount: "100",
      }),
    ),
  );
  assertIconOnlyButton(quickHtml, "立即儲值");
  assert.match(quickHtml, />關閉<\/button>/);
  assert.match(quickHtml, />確認送出<\/button>/);
  assert.match(quickHtml, />取消<\/button>/);

  const dirMod = await loadComponent(
    "src/components/admin-points/MemberWalletDirectory.jsx",
    "member-dir.bundle.mjs",
  );
  const dirHtml = dirMod.renderToStaticMarkup(
    dirMod.React.createElement(dirMod.mod.MemberWalletDirectory, {
      members: [
        {
          user_id: "u1",
          email: "m1@example.com",
          name: "會員甲",
          tier: "free",
          points_balance: 100,
          total_topped_up: 100,
          total_spent: 0,
          email_verified: true,
          first_login_bonus_status: "blocked_ip_cap",
          is_admin: false,
        },
      ],
    }),
  );
  assert.match(dirHtml, />搜尋<\/button>/);
  assert.match(dirHtml, />補發 100 點<\/button>/);
  assert.match(dirHtml, />\+50<\/button>/);
  assert.match(dirHtml, />\+100<\/button>/);
  assert.match(dirHtml, />\+500<\/button>/);
  assert.match(dirHtml, />自訂<\/button>/);
  assert.match(dirHtml, />設為管理員<\/button>/);

  const ipMod = await loadComponent("src/components/admin-points/IpAuditTab.jsx", "ip-audit.bundle.mjs");
  const ipHtml = ipMod.renderToStaticMarkup(
    ipMod.React.createElement(ipMod.mod.IpAuditTab, {
      data: {
        config: { bonus_active: true, bonus_end: "2026-12-31", bonus_points: 100, bonus_ip_cap: 3 },
        summary: { total_events: 1, unique_ips: 1, multi_account_ips_count: 1, bonus_granted_count: 0, bonus_blocked_count: 1 },
        multi_account_ips: [
          {
            ip_address: "203.0.113.10",
            account_count: 4,
            bonus_granted_count: 3,
            bonus_blocked_count: 1,
            flagged: true,
            accounts: [{ user_id: "u1", email: "m1@example.com", points_balance: 0, bonus_status: "blocked_ip_cap" }],
          },
        ],
        recent_events: [],
      },
      onQuickSupplement: () => {},
    }),
  );
  assert.match(ipHtml, />補發 100 點<\/button>/);

  const costsMod = await loadComponent("src/components/admin-points/UsageCostsTab.jsx", "usage-costs.bundle.mjs");
  const costsHtml = costsMod.renderToStaticMarkup(
    costsMod.React.createElement(costsMod.mod.UsageCostsTab, {
      data: {
        summary: { total_net_points: 120, total_points_charged: 130, total_points_refunded: 10, total_records: 5 },
        cost_rates: { usd_to_twd: 32.5 },
        by_feature: [{ feature_key: "ai_txt2img", count: 5, completed_count: 4, refunded_count: 1, net_points: 120 }],
        records: [{ id: "r1", feature_key: "ai_txt2img", points_charged: 10, points_refunded: 0, net_points: 10, status: "completed" }],
      },
    }),
  );
  assert.match(costsHtml, /依功能別統計（1 項功能）/);
  assert.match(costsHtml, /純文字文生圖 \/ StyleMix/);
  assert.doesNotMatch(costsHtml, /\[object Object\]/);

  const ledgerMod = await loadComponent(
    "src/components/admin-points/PointTransactionsLedger.jsx",
    "tx-ledger.bundle.mjs",
  );
  const ledgerHtml = ledgerMod.renderToStaticMarkup(
    ledgerMod.React.createElement(ledgerMod.mod.PointTransactionsLedger, {
      transactions: [
        {
          tx_id: "tx_1",
          tx_type: "admin_topup",
          delta: 100,
          balance_after: 200,
          user_email: "m1@example.com",
          note: "測試",
        },
      ],
    }),
  );
  assert.match(ledgerHtml, /管理員儲值/);
  assert.match(ledgerHtml, /\+100/);
  assert.doesNotMatch(ledgerHtml, /\[object Object\]/);
});
