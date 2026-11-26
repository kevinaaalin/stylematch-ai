import React from "react";
import { Button } from "@/components/ui/button";

/**
 * Renders the single-image trial & txt2img render history list (`<= 10` recent entries)
 * with a pure-text `返回畫布` action button.
 */
export function TrialRenderHistoryList({
  trialHistory = [],
  currentTrialRender = null,
  onBackToCanvas,
  onSelectRender,
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-stone-800">彩現紀錄 ({trialHistory.length})</p>
        <Button variant="ghost" size="sm" onClick={onBackToCanvas}>
          返回畫布
        </Button>
      </div>
      {trialHistory.length > 0 ? (
        <div className="grid gap-2">
          {trialHistory.slice(0, 10).map((item) => (
            <button
              key={item.render_id}
              type="button"
              onClick={() => onSelectRender?.(item)}
              className={`flex items-center justify-between rounded-lg border p-3 text-left text-xs transition ${
                currentTrialRender?.render_id === item.render_id
                  ? "border-amber-500 bg-amber-50/50"
                  : "border-stone-200 bg-stone-50 hover:bg-stone-100"
              }`}
            >
              <div className="min-w-0 pr-2">
                <p className="font-mono text-[10px] text-stone-500 truncate">{item.render_id}</p>
                <p className="font-medium text-stone-800 truncate">{item.prompt}</p>
              </div>
              <span
                className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                  item.status === "completed" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                {item.status || "待命"}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="py-12 text-center text-xs text-stone-400">尚無彩現紀錄</div>
      )}
    </div>
  );
}
