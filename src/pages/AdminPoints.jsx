import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Coins,
  Cpu,
  Gift,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/authContext";
import {
  adminTopupMember,
  adminTopupMemberByEmail,
  adminUpdateMemberRole,
  getAdminMembers,
  getAdminPointTransactions,
} from "@/lib/structuredSpaceApi";
import { createPageUrl } from "@/utils";

const TX_TYPE_LABELS = {
  admin_topup: { label: "管理員儲值", badgeClass: "bg-emerald-100 text-emerald-800" },
  admin_adjust: { label: "點數調整", badgeClass: "bg-amber-100 text-amber-800" },
  feature_spend: { label: "功能消費", badgeClass: "bg-stone-100 text-stone-800" },
  spend: { label: "功能消費", badgeClass: "bg-stone-100 text-stone-800" },
  feature_refund: { label: "失敗退點", badgeClass: "bg-sky-100 text-sky-800" },
  signup_bonus: { label: "註冊贈點", badgeClass: "bg-purple-100 text-purple-800" },
  first_login_bonus: { label: "首登贈點", badgeClass: "bg-teal-100 text-teal-800" },
};

const FEATURE_LABELS = {
  ai_txt2img: "純文字文生圖 / StyleMix",
  ai_img2img: "參考圖生圖 / 平面圖視覺化",
  ai_restyle: "實景照片改風格",
  ai_staging: "空屋虛擬佈置",
  ai_direction_fill: "補生成四方向參考圖",
  ai_panorama_360: "360° 環景草案拼接",
  proposal_draft: "設計提案草稿",
  style_test_free: "免費風格測驗參考圖",
  style_test_reference: "風格測驗參考圖",
};

const BONUS_STATUS_META = {
  granted: { label: "已領首登 100 點", badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
  blocked_ip_cap: { label: "同 IP 達上限未自動贈點", badgeClass: "bg-amber-50 text-amber-800 border border-amber-300" },
  not_claimed: { label: "尚未領首登", badgeClass: "bg-stone-100 text-stone-600 border border-stone-200" },
  already_claimed: { label: "已領首登 100 點", badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
};

const IP_EVENT_LABELS = {
  login: "帳號登入",
  login_password: "帳號密碼登入",
  login_google: "Google 登入",
  register: "會員註冊",
  verify_email: "信箱驗證",
  google_login: "Google 登入",
  google_exchange: "Google 重新導向登入",
  first_login_bonus: "首登贈點檢查",
  first_login_bonus_granted: "首登贈點成功",
  first_login_bonus_blocked: "首登贈點遭 IP 上限攔截",
  first_login_bonus_blocked_ip_cap: "首登贈點遭 IP 上限攔截",
  multi_account_ip_flagged: "同 IP 多帳號警示",
  ip_cap_blocked: "IP 上限攔截",
};

function fmtInt(value) {
  return Number(value ?? 0).toLocaleString("zh-TW");
}

function fmtNum(value, decimals = 2) {
  const num = Number(value ?? 0);
  return Number.isFinite(num)
    ? num.toLocaleString("zh-TW", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : "0";
}

function fmtDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("zh-TW");
}

function fmtDateOnly(value, fallback = "2026/12/31") {
  if (!value || typeof value !== "string") return fallback;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}/${match[2]}/${match[3]}`;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" });
}

function UsageCostsTab({ data, loading, error }) {
  if (loading && !data) {
    return (
      <Card className="border-stone-200 bg-white shadow-xs">
        <CardContent className="flex items-center justify-center py-14 text-stone-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-600" />
          載入 Token 與運算成本報表中...
        </CardContent>
      </Card>
    );
  }

  const summary = data?.summary || {};
  const costRates = data?.cost_rates || {};
  const byFeature = Array.isArray(data?.by_feature) ? data.by_feature : [];
  const records = Array.isArray(data?.records) ? data.records : [];

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Cost KPI Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "淨消耗點數",
            value: `${fmtInt(summary.total_net_points)} 點`,
            sub: `扣點 ${fmtInt(summary.total_points_charged)} / 退點 ${fmtInt(summary.total_points_refunded)}（共 ${fmtInt(summary.total_records)} 筆）`,
            icon: Coins,
            accent: "text-amber-700",
          },
          {
            label: "總 Token 數",
            value: fmtInt(summary.total_tokens),
            sub: `輸入 ${fmtInt(summary.total_input_tokens)} / 輸出 ${fmtInt(summary.total_output_tokens)}`,
            icon: Activity,
            accent: "text-sky-700",
          },
          {
            label: "GPU 總秒數 & 運算單位",
            value: `${fmtNum(summary.total_gpu_seconds, 1)}s / ${fmtNum(summary.total_compute_units, 3)} CU`,
            sub: `完成 ${fmtInt(summary.completed_count)} 筆 / 退點 ${fmtInt(summary.refunded_count)} 筆`,
            icon: Cpu,
            accent: "text-stone-800",
          },
          {
            label: "預估總成本",
            value: `NT$ ${fmtNum(summary.total_estimated_cost_twd, 2)}`,
            sub: `US$ ${fmtNum(summary.total_estimated_cost_usd, 4)}・每點均攤 NT$ ${fmtNum(summary.avg_cost_twd_per_point, 2)}`,
            icon: SlidersHorizontal,
            accent: "text-emerald-700",
          },
        ].map((kpi) => (
          <Card key={kpi.label} className="border-stone-200 bg-white shadow-xs">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-stone-500">{kpi.label}</p>
                  <p className={`mt-1 text-lg font-bold ${kpi.accent}`}>{kpi.value}</p>
                </div>
                <kpi.icon className={`h-5 w-5 shrink-0 opacity-80 ${kpi.accent}`} />
              </div>
              <p className="mt-2 text-[11px] text-stone-500">{kpi.sub}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      {/* Current Cost Rates Banner */}
      <Card className="border-stone-200 bg-stone-50/80 shadow-xs">
        <CardContent className="p-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-stone-700">
          <span className="font-semibold text-stone-900">目前成本換算基準：</span>
          <span>1 CU = US$ {fmtNum(costRates.usd_per_compute_unit, 4)}</span>
          <span>GPU / 分鐘 = US$ {fmtNum(costRates.usd_per_gpu_minute, 4)}</span>
          <span>1K Input Tokens = US$ {fmtNum(costRates.usd_per_1k_input_tokens, 5)}</span>
          <span>1K Output Tokens = US$ {fmtNum(costRates.usd_per_1k_output_tokens, 5)}</span>
          <span>匯率：1 USD = NT$ {fmtNum(costRates.usd_to_twd, 2)}</span>
        </CardContent>
      </Card>

      {/* Grouped by Feature */}
      <Card className="border-stone-200 bg-white shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">依功能別統計（{byFeature.length} 項功能）</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-stone-200 bg-stone-50 font-semibold text-stone-600">
              <tr>
                <th className="px-4 py-2.5">功能項目</th>
                <th className="px-4 py-2.5 text-right">筆數 (完成 / 退點)</th>
                <th className="px-4 py-2.5 text-right">淨消耗點數</th>
                <th className="px-4 py-2.5 text-right">總 Token</th>
                <th className="px-4 py-2.5 text-right">GPU 秒數 / CU</th>
                <th className="px-4 py-2.5 text-right">預估成本 (USD)</th>
                <th className="px-4 py-2.5 text-right">預估成本 (TWD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {byFeature.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-stone-400">尚無功能成本統計資料</td>
                </tr>
              ) : (
                byFeature.map((row) => (
                  <tr key={row.feature_key} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-stone-900">{FEATURE_LABELS[row.feature_key] || row.feature_key}</div>
                      <div className="font-mono text-[10px] text-stone-400">{row.feature_key}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-stone-700">
                      {fmtInt(row.count)} ({fmtInt(row.completed_count)} / {fmtInt(row.refunded_count)})
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-700">{fmtInt(row.net_points)} 點</td>
                    <td className="px-4 py-2.5 text-right font-mono text-stone-700">{fmtInt(row.total_tokens)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-stone-700">
                      {fmtNum(row.gpu_seconds, 1)}s / {fmtNum(row.compute_units, 3)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-stone-700">US$ {fmtNum(row.estimated_cost_usd, 4)}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-700">NT$ {fmtNum(row.estimated_cost_twd, 2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Detailed Recent Cost Records */}
      <Card className="border-stone-200 bg-white shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">近期 Token 與 GPU 運算明細（最近 {records.length} 筆）</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-stone-200 bg-stone-50 font-semibold text-stone-600">
              <tr>
                <th className="px-4 py-2.5">時間</th>
                <th className="px-4 py-2.5">會員</th>
                <th className="px-4 py-2.5">功能 / 模型</th>
                <th className="px-4 py-2.5 text-right">扣點 / 退點</th>
                <th className="px-4 py-2.5 text-right">Token (入 / 出)</th>
                <th className="px-4 py-2.5 text-right">GPU 秒數 / CU</th>
                <th className="px-4 py-2.5 text-right">預估成本</th>
                <th className="px-4 py-2.5">狀態</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {records.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-stone-400">尚無 AI 用量成本紀錄</td>
                </tr>
              ) : (
                records.map((rec) => {
                  const isRefunded = rec.status === "refunded";
                  return (
                    <tr key={rec.id || `${rec.reference_id}-${rec.created_at}`} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 whitespace-nowrap text-stone-500">{fmtDateTime(rec.created_at)}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-stone-800">{rec.name || rec.email || rec.user_id || "-"}</div>
                        {rec.email && <div className="font-mono text-[10px] text-stone-400">{rec.email}</div>}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-stone-800">{FEATURE_LABELS[rec.feature_key] || rec.feature_key}</div>
                        <div className="font-mono text-[10px] text-stone-400">
                          {[rec.provider, rec.model_name, rec.colab_account].filter(Boolean).join(" / ") || rec.reference_id || "-"}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        <div className="text-stone-800">
                          -{fmtInt(rec.points_charged)} / +{fmtInt(rec.points_refunded)}
                        </div>
                        <div className="text-[10px] font-semibold text-amber-700">淨 {fmtInt(rec.net_points)} 點</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-stone-700">
                        <div>{fmtInt(rec.total_tokens)}</div>
                        <div className="text-[10px] text-stone-400">
                          {fmtInt(rec.input_tokens)} / {fmtInt(rec.output_tokens)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-stone-700">
                        <div>{fmtNum(rec.gpu_seconds, 1)}s / {fmtNum(rec.compute_units, 3)}</div>
                        {rec.image_count ? <div className="text-[10px] text-stone-400">{rec.image_count} 張圖</div> : null}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        <div className="font-semibold text-emerald-700">NT$ {fmtNum(rec.estimated_cost_twd, 2)}</div>
                        <div className="text-[10px] text-stone-400">US$ {fmtNum(rec.estimated_cost_usd, 4)}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                            isRefunded
                              ? "bg-sky-100 text-sky-800"
                              : rec.status === "completed"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-stone-100 text-stone-700"
                          }`}
                        >
                          {isRefunded ? "已退點" : rec.status === "completed" ? "已完成" : rec.status || "-"}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

function IpAuditTab({ data, loading, error, onQuickSupplement }) {
  if (loading && !data) {
    return (
      <Card className="border-stone-200 bg-white shadow-xs">
        <CardContent className="flex items-center justify-center py-14 text-stone-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-600" />
          載入 IP 多帳號控管與稽核資料中...
        </CardContent>
      </Card>
    );
  }

  const config = data?.config || {};
  const summary = data?.summary || {};
  const multiAccountIps = Array.isArray(data?.multi_account_ips) ? data.multi_account_ips : [];
  const recentEvents = Array.isArray(data?.recent_events) ? data.recent_events : [];

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Active Promo & IP Guard Banner */}
      <Card className={config.bonus_active ? "border-emerald-300 bg-emerald-50/70 shadow-xs" : "border-stone-200 bg-stone-50 shadow-xs"}>
        <CardContent className="p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Gift className={`mt-0.5 h-5 w-5 shrink-0 ${config.bonus_active ? "text-emerald-700" : "text-stone-500"}`} />
            <div className="space-y-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-stone-900">年底測試期首登贈點與 IP 防護規則</span>
                <Badge className={config.bonus_active ? "bg-emerald-700 text-white hover:bg-emerald-700" : "bg-stone-500 text-white"}>
                  {config.bonus_active ? "活動進行中" : "已關閉"}
                </Badge>
              </div>
              <p className="text-xs text-stone-700">
                活動截止日：<span className="font-semibold">{fmtDateOnly(config.bonus_end)}</span>・首登成功贈送{" "}
                <span className="font-semibold">{fmtInt(config.bonus_points ?? 100)} 點</span>・每 IP 自動贈點上限{" "}
                <span className="font-semibold">{fmtInt(config.bonus_ip_cap ?? 3)} 組</span>
                {config.multi_account_warn_threshold ? `・同 IP 多帳號警示門檻 ${fmtInt(config.multi_account_warn_threshold)} 個` : ""}
                {config.distinct_accounts_24h_max ? `・24h 同 IP 帳號上限 ${fmtInt(config.distinct_accounts_24h_max)} 個` : ""}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary KPI Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: "總紀錄數", value: `${fmtInt(summary.total_events)} 筆`, icon: Activity, accent: "text-stone-800" },
          { label: "不重複 IP", value: `${fmtInt(summary.unique_ips)} 個`, icon: Globe, accent: "text-sky-700" },
          { label: "同 IP 多帳號警示數", value: `${fmtInt(summary.multi_account_ips_count)} 組`, icon: AlertTriangle, accent: "text-amber-700" },
          { label: "已發首登贈點數", value: `${fmtInt(summary.bonus_granted_count)} 次`, icon: Gift, accent: "text-emerald-700" },
          { label: "IP 攔截數", value: `${fmtInt(summary.bonus_blocked_count)} 次`, icon: ShieldAlert, accent: "text-rose-700" },
        ].map((kpi) => (
          <Card key={kpi.label} className="border-stone-200 bg-white shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-stone-500">{kpi.label}</p>
                <p className={`mt-1 text-xl font-bold ${kpi.accent}`}>{kpi.value}</p>
              </div>
              <kpi.icon className={`h-6 w-6 opacity-80 ${kpi.accent}`} />
            </CardContent>
          </Card>
        ))}
      </section>

      {/* Multi-Account IP Alert Section */}
      <Card className="border-stone-200 bg-white shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            同 IP 多帳號關聯列表（{multiAccountIps.length} 個 IP）
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {multiAccountIps.length === 0 ? (
            <p className="py-6 text-center text-sm text-stone-400">目前無同 IP 多帳號異常或共用紀錄</p>
          ) : (
            multiAccountIps.map((group) => {
              const accounts = Array.isArray(group.accounts) ? group.accounts : [];
              return (
                <div
                  key={group.ip_address}
                  className={`rounded-lg border p-4 space-y-3 ${
                    group.flagged ? "border-amber-300 bg-amber-50/40" : "border-stone-200 bg-stone-50/50"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-stone-900">{group.ip_address || "未知 IP"}</span>
                      <Badge className={group.flagged ? "bg-amber-600 text-white hover:bg-amber-600" : "bg-stone-200 text-stone-800"}>
                        {fmtInt(group.account_count)} 個帳號
                      </Badge>
                      <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                        已贈點 {fmtInt(group.bonus_granted_count)}
                      </span>
                      <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-800">
                        IP 攔截 {fmtInt(group.bonus_blocked_count)}
                      </span>
                    </div>
                    <span className="text-xs text-stone-500">最後活動：{fmtDateTime(group.last_event_at)}</span>
                  </div>

                  <div className="overflow-x-auto rounded border border-stone-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
                        <tr>
                          <th className="px-3 py-2">會員 Email / 姓名</th>
                          <th className="px-3 py-2 text-right">點數餘額</th>
                          <th className="px-3 py-2">首登贈點狀態</th>
                          <th className="px-3 py-2">最後出現時間</th>
                          <th className="px-3 py-2 text-right">人工處置</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {accounts.map((acc) => {
                          const bonusMeta = BONUS_STATUS_META[acc.bonus_status] || BONUS_STATUS_META.not_claimed;
                          return (
                            <tr key={acc.user_id || acc.email}>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1.5 font-medium text-stone-900">
                                  <span>{acc.name || "未設定姓名"}</span>
                                  {acc.is_admin && (
                                    <Badge className="bg-stone-900 text-amber-300 text-[10px]">管理員</Badge>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-stone-500">{acc.email}</div>
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-amber-700">
                                {fmtInt(acc.points_balance)} 點
                              </td>
                              <td className="px-3 py-2">
                                <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${bonusMeta.badgeClass}`}>
                                  {bonusMeta.label}
                                </span>
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap text-stone-500">{fmtDateTime(acc.last_seen_at)}</td>
                              <td className="px-3 py-2 text-right">
                                {acc.bonus_status === "blocked_ip_cap" && onQuickSupplement && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onQuickSupplement(acc)}
                                    className="h-7 px-2 text-xs border-amber-300 text-amber-900 hover:bg-amber-50"
                                  >
                                    補發 100 點
                                  </Button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Recent IP Audit Log Table */}
      <Card className="border-stone-200 bg-white shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">近期 IP 稽核事件紀錄（最近 {recentEvents.length} 筆）</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-stone-200 bg-stone-50 font-semibold text-stone-600">
              <tr>
                <th className="px-4 py-2.5">時間</th>
                <th className="px-4 py-2.5">IP 位址</th>
                <th className="px-4 py-2.5">會員 Email</th>
                <th className="px-4 py-2.5">事件類型</th>
                <th className="px-4 py-2.5">狀態</th>
                <th className="px-4 py-2.5">備註 / 裝置資訊</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {recentEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-stone-400">尚無 IP 稽核事件紀錄</td>
                </tr>
              ) : (
                recentEvents.map((ev) => (
                  <tr key={ev.id || `${ev.ip_address}-${ev.created_at}-${ev.email}`} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 whitespace-nowrap text-stone-500">{fmtDateTime(ev.created_at)}</td>
                    <td className="px-4 py-2.5 font-mono text-stone-800">{ev.ip_address || "-"}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-stone-800">{ev.email || ev.user_id || "-"}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-stone-800">{IP_EVENT_LABELS[ev.event_type] || ev.event_type || "-"}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                          ev.status === "blocked_ip_cap" || ev.status === "blocked"
                            ? "bg-rose-100 text-rose-800"
                            : ev.status === "granted" || ev.status === "allowed" || ev.status === "ok"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-stone-100 text-stone-700"
                        }`}
                      >
                        {ev.status || "-"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 max-w-[280px]">
                      <div className="text-stone-700">{ev.note || "-"}</div>
                      {ev.user_agent && (
                        <div className="truncate font-mono text-[10px] text-stone-400" title={ev.user_agent}>
                          {ev.user_agent}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

const TIER_OPTIONS = [
  { value: "free", label: "free (一般會員)" },
  { value: "single", label: "single (單次提案)" },
  { value: "pro", label: "pro (商業 Pro)" },
  { value: "business", label: "business (商業 Team)" },
  { value: "certified_member", label: "certified_member" },
  { value: "dealer", label: "dealer" },
  { value: "headquarter", label: "headquarter (總部管理)" },
];

export default function AdminPoints() {
  const { user, isAuthenticated, isAdmin, loading: authLoading, openAuthModal, refreshPoints, authFetch } = useAuth();
  const adjustPanelRef = useRef(null);
  const [activeTab, setActiveTab] = useState("members");

  const [summary, setSummary] = useState({
    total_members: 0,
    admin_count: 0,
    total_balance: 0,
    total_topped_up: 0,
    total_spent: 0,
  });
  const [members, setMembers] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [txTypeFilter, setTxTypeFilter] = useState("");
  const [loadingData, setLoadingData] = useState(false);
  const [actionBusyId, setActionBusyId] = useState("");
  const [notice, setNotice] = useState({ type: "", text: "" });

  // Tab 2: Usage Costs state
  const [usageCosts, setUsageCosts] = useState(null);
  const [costsLoading, setCostsLoading] = useState(false);
  const [costsError, setCostsError] = useState("");

  // Tab 3: IP Audit state
  const [ipAudit, setIpAudit] = useState(null);
  const [ipAuditLoading, setIpAuditLoading] = useState(false);
  const [ipAuditError, setIpAuditError] = useState("");

  // Test-period grant expiries (read-only list; registration via admin API)
  const [grantExpiries, setGrantExpiries] = useState([]);
  const [grantExpiriesError, setGrantExpiriesError] = useState("");

  // Quick Top-Up by Email form
  const [emailInput, setEmailInput] = useState("");
  const [emailAmount, setEmailAmount] = useState("100");
  const [emailNote, setEmailNote] = useState("公會委員測試點數");
  const [emailBusy, setEmailBusy] = useState(false);

  // Custom adjustment dialog state
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustAmount, setAdjustAmount] = useState("100");
  const [adjustNote, setAdjustNote] = useState("公會委員測試點數");
  const [adjustBusy, setAdjustBusy] = useState(false);

  const loadConsoleData = async (q = searchQuery, txType = txTypeFilter) => {
    if (!isAuthenticated || !isAdmin) return;
    setLoadingData(true);
    try {
      const [memberRes, txRes] = await Promise.all([
        getAdminMembers(q),
        getAdminPointTransactions({ txType, limit: 120 }),
      ]);
      setSummary(memberRes.summary || {});
      setMembers(Array.isArray(memberRes.members) ? memberRes.members : []);
      setTransactions(Array.isArray(txRes.transactions) ? txRes.transactions : []);
    } catch (err) {
      setNotice({ type: "error", text: err.message || "載入點數管理資料失敗" });
    } finally {
      setLoadingData(false);
    }
  };

  const loadUsageCosts = async () => {
    if (!isAuthenticated || !isAdmin) return;
    setCostsLoading(true);
    setCostsError("");
    try {
      const data = await authFetch("/api/v1/admin/usage-costs?limit=100");
      setUsageCosts(data);
    } catch (err) {
      setCostsError(err.message || "載入 Token 與運算成本報表失敗");
    } finally {
      setCostsLoading(false);
    }
  };

  const loadIpAudit = async () => {
    if (!isAuthenticated || !isAdmin) return;
    setIpAuditLoading(true);
    setIpAuditError("");
    try {
      const data = await authFetch("/api/v1/admin/ip-audit?limit=100");
      setIpAudit(data);
    } catch (err) {
      setIpAuditError(err.message || "載入 IP 多帳號控管與稽核資料失敗");
    } finally {
      setIpAuditLoading(false);
    }
  };

  const openManualBonusAdjust = (member) => {
    setActiveTab("members");
    setAdjustTarget(member);
    setAdjustAmount("100");
    setAdjustNote("管理員人工審核補發年底測試點數");
    window.setTimeout(() => {
      adjustPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };

  const handleRefreshActive = () => {
    if (activeTab === "costs") {
      loadUsageCosts();
    } else if (activeTab === "ip-audit") {
      loadIpAudit();
    } else {
      loadConsoleData();
    }
  };

  const loadGrantExpiries = async () => {
    if (!isAuthenticated || !isAdmin) return;
    setGrantExpiriesError("");
    try {
      const data = await authFetch("/api/v1/admin/point-grants/expiries");
      setGrantExpiries(Array.isArray(data.expiries) ? data.expiries : []);
    } catch (err) {
      setGrantExpiriesError(err.message || "載入贈點到期設定失敗");
    }
  };

  useEffect(() => {
    if (isAuthenticated && isAdmin) {
      loadConsoleData(searchQuery, txTypeFilter);
      loadGrantExpiries();
    }
  }, [isAuthenticated, isAdmin, txTypeFilter]);

  useEffect(() => {
    if (!isAuthenticated || !isAdmin) return;
    if (activeTab === "costs" && !usageCosts && !costsLoading) {
      loadUsageCosts();
    } else if (activeTab === "ip-audit" && !ipAudit && !ipAuditLoading) {
      loadIpAudit();
    }
  }, [activeTab, isAuthenticated, isAdmin]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    loadConsoleData(searchQuery, txTypeFilter);
  };

  const handleQuickEmailTopup = async (e) => {
    e.preventDefault();
    setNotice({ type: "", text: "" });
    const parsedAmount = Number(emailAmount);
    if (!emailInput.trim()) {
      setNotice({ type: "error", text: "請輸入會員 Email。" });
      return;
    }
    if (!Number.isInteger(parsedAmount) || parsedAmount === 0) {
      setNotice({ type: "error", text: "點數異動值必須為非零整數。" });
      return;
    }
    setEmailBusy(true);
    try {
      const res = await adminTopupMemberByEmail({
        email: emailInput.trim(),
        amount: parsedAmount,
        note: emailNote.trim(),
      });
      setNotice({
        type: "success",
        text: `已成功為 ${res.email} ${parsedAmount > 0 ? `儲值 +${parsedAmount}` : `調整 ${parsedAmount}`} 點（目前餘額：${res.wallet?.balance ?? 0} 點）。`,
      });
      setEmailInput("");
      await Promise.all([loadConsoleData(), refreshPoints()]);
    } catch (err) {
      setNotice({ type: "error", text: err.message || "Email 儲值失敗" });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleQuickMemberTopup = async (member, amount) => {
    setNotice({ type: "", text: "" });
    setActionBusyId(`${member.user_id}:${amount}`);
    try {
      const res = await adminTopupMember(member.user_id, {
        amount,
        note: `管理員快速儲值 (+${amount} 點)`,
      });
      setNotice({
        type: "success",
        text: `已為 ${member.email} 儲值 +${amount} 點，最新餘額 ${res.wallet?.balance ?? 0} 點。`,
      });
      await Promise.all([loadConsoleData(), member.user_id === user?.user_id ? refreshPoints() : Promise.resolve()]);
    } catch (err) {
      setNotice({ type: "error", text: err.message || "快速儲值失敗" });
    } finally {
      setActionBusyId("");
    }
  };

  const handleCustomAdjustSubmit = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setNotice({ type: "", text: "" });
    const parsedAmount = Number(adjustAmount);
    if (!Number.isInteger(parsedAmount) || parsedAmount === 0) {
      setNotice({ type: "error", text: "點數調整數值必須為非零整數。" });
      return;
    }
    setAdjustBusy(true);
    try {
      const res = await adminTopupMember(adjustTarget.user_id, {
        amount: parsedAmount,
        note: adjustNote.trim() || (parsedAmount > 0 ? "管理員手動儲值" : "管理員手動扣除調整"),
      });
      setNotice({
        type: "success",
        text: `已更新 ${adjustTarget.email} 點數 ${parsedAmount > 0 ? `+${parsedAmount}` : parsedAmount} 點，最新餘額 ${res.wallet?.balance ?? 0} 點。`,
      });
      setAdjustTarget(null);
      await Promise.all([loadConsoleData(), adjustTarget.user_id === user?.user_id ? refreshPoints() : Promise.resolve()]);
    } catch (err) {
      setNotice({ type: "error", text: err.message || "點數調整失敗" });
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleRoleUpdate = async (member, patch) => {
    setNotice({ type: "", text: "" });
    setActionBusyId(`role:${member.user_id}`);
    try {
      await adminUpdateMemberRole(member.user_id, patch);
      setNotice({ type: "success", text: `已更新 ${member.email} 的角色／方案設定。` });
      await loadConsoleData();
    } catch (err) {
      setNotice({ type: "error", text: err.message || "更新會員權限失敗" });
    } finally {
      setActionBusyId("");
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-stone-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-600" />
        載入管理員驗證狀態中...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Card className="border-stone-200 shadow-sm">
          <CardContent className="p-8 space-y-4">
            <ShieldAlert className="mx-auto h-12 w-12 text-amber-600" />
            <h1 className="text-xl font-bold text-stone-900">管理員點數儲值後台</h1>
            <p className="text-sm text-stone-600">請先登入具備管理員權限的 StyleMatch 會員帳號。</p>
            <Button onClick={() => openAuthModal("login")} className="bg-stone-900 text-white hover:bg-stone-800">
              立即登入管理員帳號
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Card className="border-rose-200 bg-rose-50/30 shadow-sm">
          <CardContent className="p-8 space-y-4">
            <ShieldAlert className="mx-auto h-12 w-12 text-rose-600" />
            <h1 className="text-xl font-bold text-stone-900">無管理員權限 (403 ADMIN_REQUIRED)</h1>
            <p className="text-sm text-stone-600">
              目前登入帳號 <span className="font-mono font-semibold">{user?.email}</span> 並非系統管理員，無法檢視會員名單或手動儲值點數。
            </p>
            <div className="flex justify-center gap-3">
              <Button asChild variant="outline">
                <Link to={createPageUrl("Home")}>返回首頁</Link>
              </Button>
              <Button asChild className="bg-amber-600 text-white hover:bg-amber-700">
                <Link to="/Profile?tab=points">查看我的點數錢包</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 py-8">
      <div className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 px-2.5 py-1 text-xs font-semibold text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" /> 管理員專區
            </div>
            <h1 className="mt-2 text-2xl font-bold text-stone-900">會員點數儲值管理後台</h1>
            <p className="mt-1 text-sm text-stone-600">
              手動發放或調整會員點數、管理管理員與方案權限，並即時稽核全站 AI 功能扣點與失敗退點紀錄。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="bg-white">
            <Link to={createPageUrl("AdminOutputs")}>客戶產出預覽區</Link>
          </Button>
          <IconTooltipButton
            variant="outline"
            size="icon"
            onClick={handleRefreshActive}
            disabled={loadingData || costsLoading || ipAuditLoading}
            className="bg-white"
            label={loadingData || costsLoading || ipAuditLoading ? "重新整理資料中..." : "重新整理資料"}
            icon={
              loadingData || costsLoading || ipAuditLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )
            }
          />
          </div>
        </header>

        {notice.text && (
          <Alert variant={notice.type === "error" ? "destructive" : "default"} className={notice.type === "success" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : ""}>
            {notice.type === "success" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <AlertCircle className="h-4 w-4" />}
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xs sm:w-fit">
            <TabsTrigger value="members" className="gap-1.5 px-3 py-2 text-xs sm:text-sm data-[state=active]:bg-stone-900 data-[state=active]:text-white">
              <Users className="h-4 w-4" />
              會員與點數儲值
            </TabsTrigger>
            <TabsTrigger value="costs" className="gap-1.5 px-3 py-2 text-xs sm:text-sm data-[state=active]:bg-stone-900 data-[state=active]:text-white">
              <Cpu className="h-4 w-4" />
              Token 與運算成本報表
            </TabsTrigger>
            <TabsTrigger value="ip-audit" className="gap-1.5 px-3 py-2 text-xs sm:text-sm data-[state=active]:bg-stone-900 data-[state=active]:text-white">
              <Globe className="h-4 w-4" />
              IP 多帳號控管與稽核
            </TabsTrigger>
          </TabsList>

          <TabsContent value="members" className="mt-0 space-y-6">

        {(grantExpiries.length > 0 || grantExpiriesError) && (
          <Card className="border-amber-200">
            <CardHeader className="pb-2"><CardTitle className="text-base">測試期贈點到期設定</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto p-0">
              {grantExpiriesError ? <p className="px-4 py-3 text-sm text-red-600">{grantExpiriesError}</p> : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-50 text-stone-500"><tr><th className="px-4 py-2">會員</th><th className="px-4 py-2">贈點</th><th className="px-4 py-2">到期</th><th className="px-4 py-2">狀態</th><th className="px-4 py-2">預計／實際收回</th><th className="px-4 py-2">等級回復</th></tr></thead>
                  <tbody>
                    {grantExpiries.map((item) => (
                      <tr key={item.id} className="border-t border-stone-100">
                        <td className="px-4 py-2">{item.email || item.user_id}</td>
                        <td className="px-4 py-2">{item.granted_points}</td>
                        <td className="px-4 py-2">{item.expires_at}</td>
                        <td className="px-4 py-2">{({ scheduled: "待到期", expired: "已到期", cancelled: "已取消" })[item.status] || item.status}</td>
                        <td className="px-4 py-2">{item.status === "scheduled" ? (item.preview?.clawback_points ?? 0) : item.clawback_points}</td>
                        <td className="px-4 py-2">{item.revert_tier_to ? `${item.granted_tier || "-"} → ${item.revert_tier_to}${item.status === "expired" ? (item.reverted_tier ? "（已回復）" : "（略過）") : ""}` : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        )}

        {/* KPI Cards */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { label: "總會員數", value: `${summary.total_members ?? 0} 位`, icon: Users, accent: "text-stone-700" },
            { label: "管理員數", value: `${summary.admin_count ?? 0} 位`, icon: ShieldCheck, accent: "text-amber-700" },
            { label: "目前流通總點數", value: `${summary.total_balance ?? 0} 點`, icon: Coins, accent: "text-amber-600" },
            { label: "累計發放／儲值", value: `${summary.total_topped_up ?? 0} 點`, icon: Plus, accent: "text-emerald-700" },
            { label: "累計 AI 消費點數", value: `${summary.total_spent ?? 0} 點`, icon: SlidersHorizontal, accent: "text-stone-800" },
          ].map((kpi) => (
            <Card key={kpi.label} className="border-stone-200 bg-white shadow-xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-stone-500">{kpi.label}</p>
                  <p className={`mt-1 text-xl font-bold ${kpi.accent}`}>{kpi.value}</p>
                </div>
                <kpi.icon className={`h-6 w-6 opacity-80 ${kpi.accent}`} />
              </CardContent>
            </Card>
          ))}
        </section>

        {/* Quick Top-Up by Email */}
        <Card className="border-amber-200 bg-white shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Coins className="h-4 w-4 text-amber-600" /> 依 Email 快速儲值 / 調整點數
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleQuickEmailTopup} className="grid gap-3 md:grid-cols-12 items-end">
              <div className="md:col-span-4 space-y-1">
                <Label htmlFor="quick-email">會員 Email</Label>
                <Input
                  id="quick-email"
                  type="email"
                  required
                  placeholder="例如：committee@twcid.org.tw"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label htmlFor="quick-amount">異動點數（正儲值 / 負扣除）</Label>
                <Input
                  id="quick-amount"
                  type="number"
                  required
                  step="1"
                  value={emailAmount}
                  onChange={(e) => setEmailAmount(e.target.value)}
                />
              </div>
              <div className="md:col-span-4 space-y-1">
                <Label htmlFor="quick-note">儲值／調整備註</Label>
                <Input
                  id="quick-note"
                  type="text"
                  maxLength={240}
                  placeholder="公會委員測試點數"
                  value={emailNote}
                  onChange={(e) => setEmailNote(e.target.value)}
                />
              </div>
              <div className="md:col-span-2">
                <IconTooltipButton
                  type="submit"
                  variant="default"
                  size="icon"
                  disabled={emailBusy}
                  className="bg-amber-600 text-white hover:bg-amber-700"
                  label={emailBusy ? "儲值中..." : "立即儲值"}
                  icon={emailBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                />
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Custom Adjustment Inline Panel when selected */}
        {adjustTarget && (
          <Card ref={adjustPanelRef} className="border-2 border-amber-500 bg-amber-50/40 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center justify-between">
                <span>自訂點數儲值／扣除：{adjustTarget.name || adjustTarget.email}（目前餘額 {adjustTarget.points_balance} 點）</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setAdjustTarget(null)}>關閉</Button>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCustomAdjustSubmit} className="grid gap-3 md:grid-cols-12 items-end">
                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor="adjust-amount">增減點數（可填負數）</Label>
                  <Input
                    id="adjust-amount"
                    type="number"
                    required
                    step="1"
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                  />
                </div>
                <div className="md:col-span-6 space-y-1">
                  <Label htmlFor="adjust-note">備註說明</Label>
                  <Input
                    id="adjust-note"
                    type="text"
                    maxLength={240}
                    value={adjustNote}
                    onChange={(e) => setAdjustNote(e.target.value)}
                  />
                </div>
                <div className="md:col-span-3 flex gap-2">
                  <Button type="submit" disabled={adjustBusy} className="flex-1 bg-stone-900 text-white hover:bg-stone-800">
                    {adjustBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}確認送出
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setAdjustTarget(null)}>取消</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Members Table */}
        <Card className="border-stone-200 bg-white shadow-xs">
          <CardHeader className="pb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">會員列表與點數管理（{members.length} 位）</CardTitle>
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full sm:w-80">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
                <Input
                  placeholder="搜尋 Email 或姓名..."
                  className="pl-8 h-9 text-sm"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <Button type="submit" size="sm" variant="outline" className="h-9">搜尋</Button>
            </form>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
                <tr>
                  <th className="px-4 py-3">會員信箱 / 姓名</th>
                  <th className="px-4 py-3">身分與方案</th>
                  <th className="px-4 py-3 text-right">目前餘額</th>
                  <th className="px-4 py-3 text-right">累計儲值 / 消費</th>
                  <th className="px-4 py-3">快速儲值與自訂調整</th>
                  <th className="px-4 py-3">權限管理</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {members.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-stone-400">查無符合條件的會員資料</td>
                  </tr>
                ) : (
                  members.map((m) => (
                    <tr key={m.user_id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-3">
                        <div className="font-medium text-stone-900">{m.name || "未設定姓名"}</div>
                        <div className="text-xs font-mono text-stone-500">{m.email}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-mono text-stone-400">{m.user_id}</span>
                          {m.email_verified ? (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">已驗證</span>
                          ) : (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">未驗證</span>
                          )}
                          {m.first_login_bonus_status && BONUS_STATUS_META[m.first_login_bonus_status] && (
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${BONUS_STATUS_META[m.first_login_bonus_status].badgeClass}`}>
                              {BONUS_STATUS_META[m.first_login_bonus_status].label}
                            </span>
                          )}
                          {m.first_login_bonus_status === "blocked_ip_cap" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openManualBonusAdjust(m)}
                              className="h-5 px-1.5 text-[10px] font-semibold border-amber-300 bg-white text-amber-900 hover:bg-amber-50"
                            >
                              補發 100 點
                            </Button>
                          )}
                        </div>
                        {(m.last_login_ip || Number(m.ip_shared_account_count ?? 0) >= 2) && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-stone-500">
                            <span className="font-mono">IP: {m.last_login_ip || "-"}</span>
                            {Number(m.ip_shared_account_count ?? 0) >= 2 && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                同 IP 共用 {m.ip_shared_account_count} 帳號
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {m.is_admin && (
                            <Badge className="bg-stone-900 text-amber-300 hover:bg-stone-900 text-[10px]">管理員</Badge>
                          )}
                          <select
                            aria-label={`設定 ${m.email} 方案層級`}
                            value={m.tier}
                            disabled={actionBusyId === `role:${m.user_id}`}
                            onChange={(e) => handleRoleUpdate(m, { member_tier: e.target.value })}
                            className="h-7 rounded border border-stone-200 bg-white px-2 text-xs text-stone-700"
                          >
                            {TIER_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">
                          {m.points_balance} 點
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-stone-600">
                        <div>儲值：{m.total_topped_up}</div>
                        <div>消費：{m.total_spent}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {[50, 100, 500].map((amt) => (
                            <Button
                              key={amt}
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={Boolean(actionBusyId)}
                              onClick={() => handleQuickMemberTopup(m, amt)}
                              className="h-7 px-2 text-xs font-semibold text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                            >
                              +{amt}
                            </Button>
                          ))}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setAdjustTarget(m);
                              setAdjustAmount("100");
                              setAdjustNote("公會委員測試點數");
                            }}
                            className="h-7 px-2 text-xs"
                          >
                            自訂
                          </Button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Button
                          type="button"
                          size="sm"
                          variant={m.is_admin ? "outline" : "secondary"}
                          disabled={actionBusyId === `role:${m.user_id}`}
                          onClick={() => handleRoleUpdate(m, { is_admin: !m.is_admin })}
                          className="h-7 text-xs"
                        >
                          {m.is_admin ? "取消管理員" : "設為管理員"}
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Transaction Ledger */}
        <Card className="border-stone-200 bg-white shadow-xs">
          <CardHeader className="pb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">點數異動總帳紀錄（最近 {transactions.length} 筆）</CardTitle>
            <div className="flex items-center gap-2">
              <Label htmlFor="tx-filter" className="text-xs text-stone-500">類型篩選：</Label>
              <select
                id="tx-filter"
                value={txTypeFilter}
                onChange={(e) => setTxTypeFilter(e.target.value)}
                className="h-8 rounded border border-stone-200 bg-white px-2.5 text-xs"
              >
                <option value="">全部</option>
                <option value="admin_topup">管理員儲值</option>
                <option value="admin_adjust">點數調整</option>
                <option value="feature_spend">功能消費</option>
                <option value="feature_refund">失敗退點</option>
                <option value="signup_bonus">註冊贈點</option>
                <option value="first_login_bonus">首登贈點</option>
              </select>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-stone-200 bg-stone-50 font-semibold text-stone-600">
                <tr>
                  <th className="px-4 py-2.5">時間</th>
                  <th className="px-4 py-2.5">會員</th>
                  <th className="px-4 py-2.5">類型</th>
                  <th className="px-4 py-2.5 text-right">點數變動</th>
                  <th className="px-4 py-2.5 text-right">異動後餘額</th>
                  <th className="px-4 py-2.5">功能／單號</th>
                  <th className="px-4 py-2.5">備註說明</th>
                  <th className="px-4 py-2.5">操作人員</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-stone-400">尚無點數異動紀錄</td>
                  </tr>
                ) : (
                  transactions.map((tx) => {
                    const meta = TX_TYPE_LABELS[tx.tx_type] || { label: tx.tx_type, badgeClass: "bg-stone-100 text-stone-700" };
                    return (
                      <tr key={tx.tx_id} className="hover:bg-stone-50/70">
                        <td className="px-4 py-2.5 whitespace-nowrap text-stone-500">
                          {tx.created_at ? new Date(tx.created_at).toLocaleString("zh-TW") : "-"}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-stone-800">{tx.user_name || tx.user_email || tx.user_id}</div>
                          {tx.user_email && <div className="font-mono text-[10px] text-stone-400">{tx.user_email}</div>}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className={`px-4 py-2.5 text-right font-mono font-bold ${tx.delta >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {tx.delta >= 0 ? `+${tx.delta}` : tx.delta}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-stone-800">{tx.balance_after}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-stone-500">
                          {tx.feature_key || "-"}
                          {tx.reference_id ? <div className="text-[10px] text-stone-400 truncate max-w-[140px]">{tx.reference_id}</div> : null}
                        </td>
                        <td className="px-4 py-2.5 text-stone-700 max-w-[220px]">{tx.note || "-"}</td>
                        <td className="px-4 py-2.5 text-stone-500">{tx.operator_email || tx.operator_name || "系統"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
          </TabsContent>

          <TabsContent value="costs" className="mt-0">
            <UsageCostsTab data={usageCosts} loading={costsLoading} error={costsError} />
          </TabsContent>

          <TabsContent value="ip-audit" className="mt-0">
            <IpAuditTab
              data={ipAudit}
              loading={ipAuditLoading}
              error={ipAuditError}
              onQuickSupplement={openManualBonusAdjust}
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
