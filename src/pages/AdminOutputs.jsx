import React from "react";
import { Link } from "react-router-dom";
import { Inbox, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { AdminOutputsBrowser } from "@/components/admin-outputs/AdminOutputsBrowser";
import { AdminOutputsFilterBar } from "@/components/admin-outputs/AdminOutputsFilterBar";
import { InboxRow } from "@/components/admin-outputs/InboxRow";
import { MessageBody, OutputMessageBody } from "@/components/admin-outputs/OutputMessageBody";
import {
  DEFAULT_ADMIN_OUTPUTS_FILTERS,
  featureLabel,
  formatGpuHardware,
  isPanorama360Item,
  refundSummary,
  toDisplayText,
} from "@/components/admin-outputs/outputFormatters";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  enqueueImageFetch,
  loadPriorityAdminImage,
  openAdminImageInNewTab,
} from "@/hooks/admin-outputs/adminOutputsImageQueue";
import { useAdminOutputsInbox } from "@/hooks/admin-outputs/useAdminOutputsInbox";
import { useIsDesktop } from "@/hooks/admin-outputs/useIsDesktop";
import { useAuth } from "@/lib/authContext";
import { createPageUrl } from "@/utils";

export {
  AdminOutputsBrowser,
  AdminOutputsFilterBar,
  DEFAULT_ADMIN_OUTPUTS_FILTERS,
  InboxRow,
  MessageBody,
  OutputMessageBody,
  featureLabel,
  formatGpuHardware,
  isPanorama360Item,
  refundSummary,
  toDisplayText,
  useIsDesktop,
};

/**
 * Thin page shell for the AdminOutputs inbox; wires auth gate, inbox state hook, and browser views.
 */
export default function AdminOutputs() {
  const { user, isAuthenticated, isAdmin, loading: authLoading, openAuthModal } = useAuth();
  const isDesktop = useIsDesktop();
  const {
    filters,
    items,
    hasMore,
    loading,
    error,
    expandedKey,
    readKeys,
    listContainerRef,
    setRowRef,
    updateFilters,
    applyFilters,
    submitFilters,
    refresh,
    loadMore,
    toggle,
    closePreview,
    openByIndex,
  } = useAdminOutputsInbox({ isAuthenticated, isAdmin, isDesktop });

  if (authLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-stone-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-600" />
        載入管理員驗證狀態中...
      </div>
    );
  }

  if (!isAuthenticated || !isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Card className="border-stone-200 shadow-sm">
          <CardContent className="space-y-4 p-8">
            <ShieldAlert className="mx-auto h-12 w-12 text-amber-600" />
            <h1 className="text-xl font-bold text-stone-900">
              {isAuthenticated ? "無管理員權限 (403 ADMIN_REQUIRED)" : "客戶產出預覽區"}
            </h1>
            <p className="text-sm text-stone-600">
              {isAuthenticated ? (
                <>
                  目前登入帳號 <span className="font-mono font-semibold">{user?.email}</span> 並非系統管理員，無法檢視客戶產出。
                </>
              ) : (
                "請先登入具備管理員權限的 StyleMatch 會員帳號。"
              )}
            </p>
            {isAuthenticated ? (
              <Button asChild variant="outline">
                <Link to={createPageUrl("Home")}>返回首頁</Link>
              </Button>
            ) : (
              <Button onClick={() => openAuthModal("login")} className="bg-stone-900 text-white hover:bg-stone-800">
                立即登入管理員帳號
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 py-6">
      <div className="mx-auto max-w-7xl space-y-4 px-3 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 px-2.5 py-1 text-xs font-semibold text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" /> 管理員專區
            </div>
            <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold text-stone-900">
              <Inbox className="h-6 w-6 text-amber-600" />
              客戶產出預覽區
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              預設顯示已完成的客戶 AI 產出（同一任務已整併去重），切換上方狀態篩選即可檢視失敗或未定紀錄。
            </p>
          </div>
          <Button asChild variant="outline" className="bg-white">
            <Link to={createPageUrl("AdminPoints")}>返回點數後台</Link>
          </Button>
        </header>

        <div className="rounded-lg border border-stone-200 bg-white shadow-sm">
          <AdminOutputsFilterBar
            filters={filters}
            onFiltersChange={updateFilters}
            onApplyFilters={applyFilters}
            onSubmit={submitFilters}
            onRefresh={refresh}
            loading={loading}
            itemCount={items.length}
            hasMore={hasMore}
          />

          {error && <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

          <AdminOutputsBrowser
            items={items}
            loading={loading}
            expandedKey={expandedKey}
            isDesktop={isDesktop}
            readKeys={readKeys}
            onToggle={toggle}
            onClose={closePreview}
            onSelectIndex={openByIndex}
            hasMore={hasMore}
            onLoadMore={loadMore}
            setRowRef={setRowRef}
            listContainerRef={listContainerRef}
            enqueueImageFetch={enqueueImageFetch}
            loadPriorityImage={loadPriorityAdminImage}
            onOpenImage={openAdminImageInNewTab}
          />

          {(hasMore || loading) && (
            <div className="flex justify-center border-t border-stone-200 px-4 py-3">
              <Button type="button" variant="outline" size="sm" disabled={loading || !hasMore} onClick={loadMore}>
                {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}載入更多
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
