import React from "react";
import { AlertTriangle, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BONUS_STATUS_META, TIER_OPTIONS } from "./adminPointsFormatters";

/**
 * Searchable member wallet directory with +50/+100/+500 quick top-ups, tier selector, and admin toggle.
 */
export function MemberWalletDirectory({
  members = [],
  searchQuery = "",
  onSearchQueryChange = () => {},
  onSearchSubmit = () => {},
  actionBusyId = "",
  onQuickMemberTopup = () => {},
  onOpenCustomAdjust = () => {},
  onOpenManualBonusAdjust = () => {},
  onRoleUpdate = () => {},
}) {
  return (
    <Card className="border-stone-200 bg-white shadow-xs">
      <CardHeader className="pb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">會員列表與點數管理（{members.length} 位）</CardTitle>
        <form onSubmit={onSearchSubmit} className="flex items-center gap-2 w-full sm:w-80">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
            <Input
              placeholder="搜尋 Email 或姓名..."
              className="pl-8 h-9 text-sm"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
            />
          </div>
          <Button type="submit" size="sm" variant="outline" className="h-9">
            搜尋
          </Button>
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
                <td colSpan={6} className="px-4 py-8 text-center text-stone-400">
                  查無符合條件的會員資料
                </td>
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
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${BONUS_STATUS_META[m.first_login_bonus_status].badgeClass}`}
                        >
                          {BONUS_STATUS_META[m.first_login_bonus_status].label}
                        </span>
                      )}
                      {m.first_login_bonus_status === "blocked_ip_cap" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenManualBonusAdjust(m)}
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
                        onChange={(e) => onRoleUpdate(m, { member_tier: e.target.value })}
                        className="h-7 rounded border border-stone-200 bg-white px-2 text-xs text-stone-700"
                      >
                        {TIER_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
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
                          onClick={() => onQuickMemberTopup(m, amt)}
                          className="h-7 px-2 text-xs font-semibold text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                        >
                          +{amt}
                        </Button>
                      ))}
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => onOpenCustomAdjust(m)}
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
                      onClick={() => onRoleUpdate(m, { is_admin: !m.is_admin })}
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
  );
}
