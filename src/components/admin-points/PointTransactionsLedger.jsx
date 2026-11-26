import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { TX_TYPE_LABELS } from "./adminPointsFormatters";

/**
 * Filterable member point transactions ledger table.
 */
export function PointTransactionsLedger({
  transactions = [],
  txTypeFilter = "",
  onTxTypeFilterChange = () => {},
}) {
  return (
    <Card className="border-stone-200 bg-white shadow-xs">
      <CardHeader className="pb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">點數異動總帳紀錄（最近 {transactions.length} 筆）</CardTitle>
        <div className="flex items-center gap-2">
          <Label htmlFor="tx-filter" className="text-xs text-stone-500">
            類型篩選：
          </Label>
          <select
            id="tx-filter"
            value={txTypeFilter}
            onChange={(e) => onTxTypeFilterChange(e.target.value)}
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
                <td colSpan={8} className="px-4 py-8 text-center text-stone-400">
                  尚無點數異動紀錄
                </td>
              </tr>
            ) : (
              transactions.map((tx) => {
                const meta = TX_TYPE_LABELS[tx.tx_type] || {
                  label: tx.tx_type,
                  badgeClass: "bg-stone-100 text-stone-700",
                };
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
                      {tx.reference_id ? (
                        <div className="text-[10px] text-stone-400 truncate max-w-[140px]">{tx.reference_id}</div>
                      ) : null}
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
  );
}
