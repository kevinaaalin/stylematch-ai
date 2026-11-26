import React from "react";
import { Coins, Loader2, Plus } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Quick top-up/adjust form by member email using IconTooltipButton for submission.
 */
export function QuickTopupCard({
  emailInput = "",
  onEmailInputChange = () => {},
  emailAmount = "100",
  onEmailAmountChange = () => {},
  emailNote = "公會委員測試點數",
  onEmailNoteChange = () => {},
  emailBusy = false,
  onSubmit = () => {},
}) {
  return (
    <Card className="border-amber-200 bg-white shadow-xs">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Coins className="h-4 w-4 text-amber-600" /> 依 Email 快速儲值 / 調整點數
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-3 md:grid-cols-12 items-end">
          <div className="md:col-span-4 space-y-1">
            <Label htmlFor="quick-email">會員 Email</Label>
            <Input
              id="quick-email"
              type="email"
              required
              placeholder="例如：committee@twcid.org.tw"
              value={emailInput}
              onChange={(e) => onEmailInputChange(e.target.value)}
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
              onChange={(e) => onEmailAmountChange(e.target.value)}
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
              onChange={(e) => onEmailNoteChange(e.target.value)}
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
  );
}

/**
 * Inline custom point adjustment panel shown when a target member is selected.
 */
export function PointAdjustmentPanel({
  adjustPanelRef = null,
  adjustTarget = null,
  adjustAmount = "100",
  onAdjustAmountChange = () => {},
  adjustNote = "公會委員測試點數",
  onAdjustNoteChange = () => {},
  adjustBusy = false,
  onClose = () => {},
  onSubmit = () => {},
}) {
  if (!adjustTarget) {
    return null;
  }

  return (
    <Card ref={adjustPanelRef} className="border-2 border-amber-500 bg-amber-50/40 shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center justify-between">
          <span>
            自訂點數儲值／扣除：{adjustTarget.name || adjustTarget.email}（目前餘額 {adjustTarget.points_balance} 點）
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            關閉
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-3 md:grid-cols-12 items-end">
          <div className="md:col-span-3 space-y-1">
            <Label htmlFor="adjust-amount">增減點數（可填負數）</Label>
            <Input
              id="adjust-amount"
              type="number"
              required
              step="1"
              value={adjustAmount}
              onChange={(e) => onAdjustAmountChange(e.target.value)}
            />
          </div>
          <div className="md:col-span-6 space-y-1">
            <Label htmlFor="adjust-note">備註說明</Label>
            <Input
              id="adjust-note"
              type="text"
              maxLength={240}
              value={adjustNote}
              onChange={(e) => onAdjustNoteChange(e.target.value)}
            />
          </div>
          <div className="md:col-span-3 flex gap-2">
            <Button type="submit" disabled={adjustBusy} className="flex-1 bg-stone-900 text-white hover:bg-stone-800">
              {adjustBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}確認送出
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              取消
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
