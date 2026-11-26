import React from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Coins, CreditCard, Download, Layers3, Loader2 } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import { createPageUrl } from "@/utils";

/**
 * Download entitlement, points unlock / Stripe / sandbox checkout controls,
 * quality report banner, and ReferenceCanvas handoff button.
 */
export function EntitlementSettlementBar({
  mode = "image",
  task = null,
  entitlement = null,
  downloadableImage = "",
  paymentBusy = false,
  paymentInfoOpen = false,
  isAuthenticated = false,
  panoramaStitchCost = 15,
  selectedProject = null,
  onDownloadResult,
  onTogglePaymentInfo,
  onUnlockWithMemberPoints,
  onOpenPayment,
}) {
  return (
    <>
      {mode === "panorama" && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <IconTooltipButton
            type="button"
            variant="outline"
            size="icon"
            className="w-full"
            disabled={!downloadableImage || !entitlement?.download_unlocked}
            onClick={onDownloadResult}
            label={entitlement?.download_unlocked ? "下載檔案" : "付費後解鎖下載"}
            icon={<Download className="h-4 w-4" />}
          />
          <IconTooltipButton
            type="button"
            variant="default"
            size="icon"
            disabled={task?.status !== "completed" || paymentBusy || entitlement?.download_unlocked}
            className="w-full bg-stone-900 text-white hover:bg-stone-800"
            onClick={onTogglePaymentInfo}
            label={entitlement?.download_unlocked ? "付款完成" : paymentBusy ? "確認付款狀態" : "付費下載說明"}
            icon={
              paymentBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : entitlement?.download_unlocked ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <CreditCard className="h-4 w-4" />
              )
            }
          />
        </div>
      )}

      {paymentInfoOpen && !entitlement?.download_unlocked && (
        <div className="mt-3 border-l-4 border-amber-500 bg-amber-50 p-4 text-sm text-stone-700">
          <p className="font-semibold text-stone-900">正式檔案下載解鎖</p>
          <p className="mt-1 leading-6">
            畫面預覽免費；若未於建立時自動扣點解鎖，可直接使用會員點數解鎖下載（或透過 Stripe／測試模式確認）。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {isAuthenticated && (
              <IconTooltipButton
                type="button"
                variant="default"
                size="icon"
                className="h-8 w-8 bg-amber-600 text-white hover:bg-amber-700"
                disabled={paymentBusy}
                onClick={onUnlockWithMemberPoints}
                label={`使用會員點數解鎖（${panoramaStitchCost} 點）`}
                icon={paymentBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Coins className="h-4 w-4" />}
              />
            )}
            <IconTooltipButton
              type="button"
              size="icon"
              variant={isAuthenticated ? "outline" : "default"}
              className={isAuthenticated ? "h-8 w-8" : "h-8 w-8 bg-amber-600 text-white hover:bg-amber-700"}
              disabled={paymentBusy}
              onClick={() => onOpenPayment?.(false)}
              label="前往安全付款"
              icon={paymentBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
            />
            <IconTooltipButton
              type="button"
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={paymentBusy}
              onClick={() => onOpenPayment?.(true)}
              label="沙盒／匯款測試解鎖"
              icon={paymentBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            />
          </div>
        </div>
      )}

      {task?.status === "completed" && !entitlement?.download_unlocked && (
        <p className="mt-2 text-xs text-stone-500">預覽不受影響；下載檔案必須經付款服務確認後解鎖。</p>
      )}

      {task?.quality_report && (
        <div
          className={`mt-3 border-l-4 p-4 text-sm ${
            task.quality_report.technical_status === "passed"
              ? "border-emerald-500 bg-emerald-50"
              : "border-rose-500 bg-rose-50"
          }`}
        >
          <p className="font-semibold text-stone-900">
            圖片技術檢核：{task.quality_report.technical_status === "passed" ? "通過" : "未通過"}
          </p>
          <p className="mt-1 leading-6 text-stone-600">
            尺寸／格式檢查完成；風格、格局、家具變形、動線與材質照明仍須人工逐項確認。
          </p>
        </div>
      )}

      {task?.status === "completed" && selectedProject && (
        <IconTooltipButton
          asChild
          type="button"
          variant="default"
          size="icon"
          className="mt-3 w-full bg-amber-500 text-white hover:bg-amber-600"
          label="進入提案圖確認"
        >
          <Link to={`${createPageUrl("ReferenceCanvas")}?project=${selectedProject.project_id}`}>
            <Layers3 className="h-4 w-4" />
          </Link>
        </IconTooltipButton>
      )}
    </>
  );
}
