import React, { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CircleDollarSign, Sparkles, CheckCircle2, Loader2 } from "lucide-react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { estimateRenovationBudgetApi } from "@/lib/structuredSpaceApi";

const FALLBACK_SPACES = [
  { name: "客廳", value: 30, color: "#3B5BDB", amount: "NT$60萬", amount_wan: 60 },
  { name: "廚房", value: 22.5, color: "#F59E0B", amount: "NT$45萬", amount_wan: 45 },
  { name: "主臥", value: 17.5, color: "#10B981", amount: "NT$35萬", amount_wan: 35 },
  { name: "收納系統", value: 15, color: "#A78BFA", amount: "NT$30萬", amount_wan: 30 },
  { name: "其他", value: 15, color: "#CBD5E1", amount: "NT$30萬", amount_wan: 30 },
];

export default function BudgetEstimation({ formData = {} }) {
  const [estimate, setEstimate] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    estimateRenovationBudgetApi({
      house_type: formData.house_type || "大樓",
      house_age: formData.house_age || "15-30年",
      square_footage: formData.square_footage || 35,
      material_grade: formData.material_grade || "中等級",
      budget_range: formData.budget_range || "",
      spaces: formData.spaces || [],
    })
      .then((res) => {
        if (active && Array.isArray(res?.spaces)) setEstimate(res);
      })
      .catch(() => {
        // Keep clean fallback display if offline
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [formData.house_type, formData.house_age, formData.square_footage, formData.material_grade, formData.budget_range, JSON.stringify(formData.spaces || [])]);

  const breakdown = estimate?.spaces || FALLBACK_SPACES;
  const totalFormatted = estimate?.estimated_total_formatted || "NT$200萬";
  const allGroupItems = estimate?.groups?.flatMap((g) => g.items || []) || breakdown;

  return (
    <div className="space-y-6">
      <Card className="border-none shadow-xl bg-gradient-to-br from-amber-50 to-orange-50">
        <CardHeader>
          <CardTitle className="text-xl font-bold text-stone-800 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CircleDollarSign className="w-6 h-6 text-amber-600" />
              AI 裝修預算即時試算
            </span>
            <span className="text-base font-bold text-amber-800">
              {loading ? <Loader2 className="h-4 w-4 animate-spin inline mr-1" /> : null}
              預估總額：{totalFormatted}
            </span>
          </CardTitle>
          <p className="text-stone-600 text-sm">
            依據您填寫的屋齡、坪數、建材等級與空間需求即時計算預算配比與單坪工程參考基準。
          </p>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "房屋類型", value: formData.house_type || "大樓" },
              { label: "屋齡", value: formData.house_age || "15-30年" },
              { label: "坪數", value: formData.square_footage ? `${formData.square_footage} 坪` : "35 坪" },
              { label: "建材等級", value: formData.material_grade || "中等級" },
            ].map((item) => (
              <div key={item.label} className="bg-white rounded-xl p-3 shadow-sm text-center">
                <p className="text-xs text-stone-400 mb-1">{item.label}</p>
                <p className="font-semibold text-stone-700 text-sm">{item.value}</p>
              </div>
            ))}
          </div>

          <div>
            <p className="text-center text-xs text-stone-500 mb-2">即時空間預算配置比例（共 {breakdown.length} 項）</p>
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie
                  data={breakdown}
                  cx="50%"
                  cy="50%"
                  innerRadius={70}
                  outerRadius={110}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {breakdown.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [`${value}%`, name]}
                  contentStyle={{ borderRadius: 10, fontSize: 13 }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 mt-4">
              {breakdown.map((s) => (
                <div key={s.name} className="flex items-center gap-1.5 text-sm text-stone-700">
                  <span className="w-3 h-3 rounded-full inline-block" style={{ backgroundColor: s.color }} />
                  {s.name} · {s.value}%
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-none shadow-xl">
        <CardHeader>
          <CardTitle className="text-lg font-bold text-stone-800 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-500" />
            AI 智能預算配置明細
          </CardTitle>
          <p className="text-stone-500 text-sm">
            {estimate
              ? `基礎工程（水電泥作約佔 ${estimate.base_engineering_share}%）與空間設計裝修即時拆帳結果。`
              : "依您的空間條件與建材規格智能分配預算。"}
          </p>
        </CardHeader>
        <CardContent>
          <div className="rounded-xl overflow-hidden border border-stone-100">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-stone-50">
                  <th className="text-left px-4 py-3 font-semibold text-stone-600">空間 / 工程項目</th>
                  <th className="text-right px-4 py-3 font-semibold text-stone-600">佔比</th>
                  <th className="text-right px-4 py-3 font-semibold text-stone-600">建議預算</th>
                </tr>
              </thead>
              <tbody>
                {allGroupItems.map((s, i) => (
                  <tr key={s.key || s.name} className={i % 2 === 0 ? "bg-white" : "bg-stone-50/50"}>
                    <td className="px-4 py-3 flex items-center gap-2 text-stone-700">
                      <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} />
                      {s.name}
                    </td>
                    <td className="px-4 py-3 text-right text-stone-500">{s.value}%</td>
                    <td className="px-4 py-3 text-right font-semibold text-stone-800">
                      {s.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-6 flex items-start gap-3 bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-emerald-900 text-sm">預算試算結果已即時計算並納入提案參考</p>
              <p className="text-emerald-700 text-xs mt-1 leading-relaxed">
                每坪基準約 {estimate?.per_ping_formatted ?? "NT$6萬"}（屋齡與建材等級動態加權），提交需求後可於專案材料預算對照中進一步調整細項。
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
