import React from "react";
import { Activity, AlertCircle, AlertTriangle, Gift, Globe, Loader2, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BONUS_STATUS_META, IP_EVENT_LABELS, fmtDateOnly, fmtDateTime, fmtInt } from "./adminPointsFormatters";

/**
 * IP multi-account bonus cap audit tab with one-click manual supplement callback.
 */
export function IpAuditTab({ data, loading, error, onQuickSupplement }) {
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
                  <td colSpan={6} className="px-4 py-8 text-center text-stone-400">
                    尚無 IP 稽核事件紀錄
                  </td>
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
