import React from "react";
import { Activity, AlertCircle, Coins, Cpu, Loader2, SlidersHorizontal } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FEATURE_LABELS, fmtDateTime, fmtInt, fmtNum } from "./adminPointsFormatters";

/**
 * Token & GPU compute usage cost analytics tab.
 */
export function UsageCostsTab({ data, loading, error }) {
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
                  <td colSpan={7} className="px-4 py-8 text-center text-stone-400">
                    尚無功能成本統計資料
                  </td>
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
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-700">
                      NT$ {fmtNum(row.estimated_cost_twd, 2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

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
                  <td colSpan={8} className="px-4 py-8 text-center text-stone-400">
                    尚無 AI 用量成本紀錄
                  </td>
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
                        <div>
                          {fmtNum(rec.gpu_seconds, 1)}s / {fmtNum(rec.compute_units, 3)}
                        </div>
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
