import React from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Cpu,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import { GrantExpiriesBanner } from "@/components/admin-points/GrantExpiriesBanner";
import { IpAuditTab } from "@/components/admin-points/IpAuditTab";
import { MemberWalletDirectory } from "@/components/admin-points/MemberWalletDirectory";
import { PointTransactionsLedger } from "@/components/admin-points/PointTransactionsLedger";
import { PointAdjustmentPanel, QuickTopupCard } from "@/components/admin-points/QuickTopupAndAdjustCards";
import { UsageCostsTab } from "@/components/admin-points/UsageCostsTab";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminPointsConsole } from "@/hooks/admin-points/useAdminPointsConsole";
import { useAuth } from "@/lib/authContext";
import { createPageUrl } from "@/utils";

/**
 * Thin page shell for the AdminPoints console; wires auth gates, useAdminPointsConsole, KPI strip, and lazy tabs.
 */
export default function AdminPoints() {
  const { user, isAuthenticated, isAdmin, loading: authLoading, openAuthModal, refreshPoints } = useAuth();
  const consoleState = useAdminPointsConsole({ user, isAuthenticated, isAdmin, refreshPoints });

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

  const { summary, notice, isRefreshing } = consoleState;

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
              onClick={consoleState.handleRefreshActive}
              disabled={isRefreshing}
              className="bg-white"
              label={isRefreshing ? "重新整理資料中..." : "重新整理資料"}
              icon={isRefreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            />
          </div>
        </header>

        {notice.text && (
          <Alert
            variant={notice.type === "error" ? "destructive" : "default"}
            className={notice.type === "success" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : ""}
          >
            {notice.type === "success" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <AlertCircle className="h-4 w-4" />}
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        <Tabs value={consoleState.activeTab} onValueChange={consoleState.setActiveTab} className="space-y-6">
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xs sm:w-fit">
            <TabsTrigger
              value="members"
              className="gap-1.5 px-3 py-2 text-xs sm:text-sm data-[state=active]:bg-stone-900 data-[state=active]:text-white"
            >
              <Users className="h-4 w-4" />
              會員與點數儲值
            </TabsTrigger>
            <TabsTrigger
              value="costs"
              className="gap-1.5 px-3 py-2 text-xs sm:text-sm data-[state=active]:bg-stone-900 data-[state=active]:text-white"
            >
              <Cpu className="h-4 w-4" />
              Token 與運算成本報表
            </TabsTrigger>
            <TabsTrigger
              value="ip-audit"
              className="gap-1.5 px-3 py-2 text-xs sm:text-sm data-[state=active]:bg-stone-900 data-[state=active]:text-white"
            >
              <Globe className="h-4 w-4" />
              IP 多帳號控管與稽核
            </TabsTrigger>
          </TabsList>

          <TabsContent value="members" className="mt-0 space-y-6">
            <GrantExpiriesBanner
              grantExpiries={consoleState.grantExpiries}
              grantExpiriesError={consoleState.grantExpiriesError}
            />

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

            <QuickTopupCard
              emailInput={consoleState.emailInput}
              onEmailInputChange={consoleState.setEmailInput}
              emailAmount={consoleState.emailAmount}
              onEmailAmountChange={consoleState.setEmailAmount}
              emailNote={consoleState.emailNote}
              onEmailNoteChange={consoleState.setEmailNote}
              emailBusy={consoleState.emailBusy}
              onSubmit={consoleState.handleQuickEmailTopup}
            />

            <PointAdjustmentPanel
              adjustPanelRef={consoleState.adjustPanelRef}
              adjustTarget={consoleState.adjustTarget}
              adjustAmount={consoleState.adjustAmount}
              onAdjustAmountChange={consoleState.setAdjustAmount}
              adjustNote={consoleState.adjustNote}
              onAdjustNoteChange={consoleState.setAdjustNote}
              adjustBusy={consoleState.adjustBusy}
              onClose={consoleState.closeAdjustPanel}
              onSubmit={consoleState.handleCustomAdjustSubmit}
            />

            <MemberWalletDirectory
              members={consoleState.members}
              searchQuery={consoleState.searchQuery}
              onSearchQueryChange={consoleState.setSearchQuery}
              onSearchSubmit={consoleState.handleSearchSubmit}
              actionBusyId={consoleState.actionBusyId}
              onQuickMemberTopup={consoleState.handleQuickMemberTopup}
              onOpenCustomAdjust={consoleState.openCustomAdjust}
              onOpenManualBonusAdjust={consoleState.openManualBonusAdjust}
              onRoleUpdate={consoleState.handleRoleUpdate}
            />

            <PointTransactionsLedger
              transactions={consoleState.transactions}
              txTypeFilter={consoleState.txTypeFilter}
              onTxTypeFilterChange={consoleState.setTxTypeFilter}
            />
          </TabsContent>

          <TabsContent value="costs" className="mt-0">
            <UsageCostsTab
              data={consoleState.usageCosts}
              loading={consoleState.costsLoading}
              error={consoleState.costsError}
            />
          </TabsContent>

          <TabsContent value="ip-audit" className="mt-0">
            <IpAuditTab
              data={consoleState.ipAudit}
              loading={consoleState.ipAuditLoading}
              error={consoleState.ipAuditError}
              onQuickSupplement={consoleState.openManualBonusAdjust}
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
