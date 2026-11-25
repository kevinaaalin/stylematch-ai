import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BriefcaseBusiness, CheckCircle2, Cloud, CloudUpload, CreditCard, Crown, Download, FileText, LockKeyhole, LogIn, Plus, RefreshCw, Trash2, Upload, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { localStore } from "@/lib/localStore";
import { encodeLocalDatabase } from "@/lib/localMediaEnvelope";
import { readLatestImportBackup } from '@/lib/importBackup';
import { readActivePlan, setActivePlan } from "@/lib/planAccess";
import { createPageUrl } from "@/utils";
import { useAuth } from "@/lib/authContext";

const plans = [
  { id: "free", name: "免費體驗", price: "免費", limit: "1 個專案", features: ["風格測驗", "基礎需求保存"] },
  { id: "single", name: "單次購買方案", price: "NT$ 999／次（原價 NT$ 1,999）", limit: "1 份固定範圍提案", features: ["空間需求整理", "裝修預算配置", "設計理念、風格照片與材料方向"] },
  { id: "pro", name: "商業方案 Pro", price: "NT$ 999 / 月", limit: "無限專案", features: ["扣點功能資格", "AI 圖片生成", "高解析度下載"] },
  { id: "business", name: "商業方案 Team", price: "NT$ 2,999 / 月", limit: "5 位成員", features: ["扣點功能資格", "團隊權限", "API 與企業整合"] },
];

const ROLE_SCOPES = {
  Owner: "方案、付款、成員、專案與整合設定",
  Admin: "專案管理、案件狀態與報告下載",
  Designer: "需求整理、提案預覽、圖片與材料內容",
  Viewer: "僅檢視指定專案及已發布提案",
};

function serviceLabel(value) {
  if (value === "ai_proposal") return "AI 裝修規劃設計提案";
  if (value === "platform_matching") return "專業設計師媒合";
  if (value === "twcid_platform") return "TWCID 平台招標媒合";
  return value || "需求整理";
}

function downloadJson(payload, filename) {
  const blob = new Blob([encodeLocalDatabase(payload)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function MyProjects() {
  const { user, isAuthenticated, pointsBalance, openAuthModal, syncUserProjects, authFetch } = useAuth();
  const [database, setDatabase] = useState(() => localStore.getAll());
  const [planId, setPlanId] = useState(readActivePlan);
  const [dataTransferStatus, setDataTransferStatus] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudMessage, setCloudMessage] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [showPaymentPanel, setShowPaymentPanel] = useState(false);
  const [pmForm, setPmForm] = useState({ method_type: "bank_transfer", label: "公司匯款帳戶／對公統編", bank_code: "822", account_suffix: "", invoice_title: "", tax_id: "", brand: "VISA", last4: "" });
  const [pmBusy, setPmBusy] = useState(false);
  const [pmNotice, setPmNotice] = useState("");
  const [workspaceMembers, setWorkspaceMembers] = useState([]);
  const [memberForm, setMemberForm] = useState({ name: "", email: "", role: "Designer", scope: ROLE_SCOPES.Designer });
  const [editingMemberId, setEditingMemberId] = useState("");
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberNotice, setMemberNotice] = useState("");
  const fileInputRef = useRef(null);

  const handleSyncToCloud = async () => {
    if (!isAuthenticated) {
      openAuthModal("login");
      return;
    }
    setCloudSyncing(true);
    setCloudMessage(null);
    try {
      const allData = localStore.getAll();
      const res = await syncUserProjects(allData.projects || [], allData.styleTests || []);
      setCloudMessage({
        type: "success",
        text: `專案已成功同步至雲端帳號！寫入 ${res.imported?.projects || 0} 個專案與 ${res.imported?.styleTests || 0} 筆風格測驗。`,
      });
    } catch (err) {
      setCloudMessage({
        type: "error",
        text: err.message || "同步雲端失敗，請稍後再試。",
      });
    } finally {
      setCloudSyncing(false);
    }
  };

  useEffect(() => {
    const refresh = () => setDatabase(localStore.getAll());
    return localStore.subscribe(refresh);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setWorkspaceMembers([]);
      setPaymentMethods([]);
      setSubscription(null);
      return;
    }
    Promise.allSettled([
      authFetch("/api/v1/user/subscription"),
      authFetch("/api/v1/user/payment-methods"),
      authFetch("/api/v1/stylematch/workspace/members"),
    ]).then(([subRes, pmRes, memRes]) => {
      if (subRes.status === "fulfilled" && subRes.value?.subscription) {
        setSubscription(subRes.value.subscription);
        if (subRes.value.subscription.plan_id) {
          setPlanId(setActivePlan(subRes.value.subscription.plan_id));
        }
      }
      if (pmRes.status === "fulfilled" && Array.isArray(pmRes.value?.payment_methods)) {
        setPaymentMethods(pmRes.value.payment_methods);
      }
      if (memRes.status === "fulfilled" && Array.isArray(memRes.value?.members)) {
        setWorkspaceMembers(memRes.value.members);
      }
    });
  }, [isAuthenticated]);

  const activePlan = useMemo(() => plans.find((plan) => plan.id === planId) || plans[2], [planId]);
  const displayedMembers = useMemo(() => {
    if (workspaceMembers.length) return workspaceMembers;
    return [{
      member_id: "local-owner",
      name: user?.name || "Workspace Owner",
      email: user?.email || "owner@stylematchai.local",
      role: "Owner",
      scope: ROLE_SCOPES.Owner,
      status: "active",
    }];
  }, [workspaceMembers, user]);
  const projects = database.projects || [];
  const dataCounts = useMemo(() => ({
    projects: database.projects?.length || 0,
    styleTests: database.styleTests?.length || 0,
    auditLogs: database.auditLogs?.length || 0,
  }), [database]);

  const changePlan = async (nextPlan) => {
    setPlanId(setActivePlan(nextPlan));
    if (isAuthenticated) {
      try {
        const res = await authFetch("/api/v1/user/subscription", {
          method: "PUT",
          body: JSON.stringify({ plan_id: nextPlan }),
        });
        if (res.subscription) setSubscription(res.subscription);
      } catch {
        // Keep local plan update if backend sync fails transiently
      }
    }
  };

  const handleAddPaymentMethod = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal("login");
      return;
    }
    setPmBusy(true);
    setPmNotice("");
    try {
      const res = await authFetch("/api/v1/user/payment-methods", {
        method: "POST",
        body: JSON.stringify({ ...pmForm, is_default: paymentMethods.length === 0 }),
      });
      if (res.payment_method) {
        setPaymentMethods((prev) => [res.payment_method, ...prev]);
        setPmNotice("已儲存付款／對公統編方式！");
        setPmForm((f) => ({ ...f, account_suffix: "", last4: "" }));
      }
    } catch (err) {
      setPmNotice(err.message || "新增付款方式失敗");
    } finally {
      setPmBusy(false);
    }
  };

  const handleDeletePaymentMethod = async (methodId) => {
    try {
      await authFetch(`/api/v1/user/payment-methods/${encodeURIComponent(methodId)}`, { method: "DELETE" });
      setPaymentMethods((prev) => prev.filter((item) => item.method_id !== methodId));
    } catch (err) {
      setPmNotice(err.message || "刪除付款方式失敗");
    }
  };

  const handleAddWorkspaceMember = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal("login");
      return;
    }
    setMemberBusy(true);
    setMemberNotice("");
    try {
      const res = await authFetch("/api/v1/stylematch/workspace/members", {
        method: "POST",
        body: JSON.stringify(memberForm),
      });
      if (res.member) {
        const listRes = await authFetch("/api/v1/stylematch/workspace/members");
        if (Array.isArray(listRes.members)) setWorkspaceMembers(listRes.members);
        setMemberForm({ name: "", email: "", role: "Designer", scope: ROLE_SCOPES.Designer });
        setMemberNotice("工作區成員與 RBAC 權限已更新！");
      }
    } catch (err) {
      setMemberNotice(err.message || "新增成員失敗");
    } finally {
      setMemberBusy(false);
    }
  };

  const handleUpdateMemberRole = async (memberId, nextRole) => {
    try {
      const res = await authFetch(`/api/v1/stylematch/workspace/members/${encodeURIComponent(memberId)}`, {
        method: "PUT",
        body: JSON.stringify({ role: nextRole, scope: ROLE_SCOPES[nextRole] || ROLE_SCOPES.Designer }),
      });
      if (res.member) {
        setWorkspaceMembers((prev) => prev.map((m) => (m.member_id === memberId ? res.member : m)));
        setEditingMemberId("");
      }
    } catch (err) {
      setMemberNotice(err.message || "更新成員權限失敗");
    }
  };

  const handleRemoveMember = async (memberId) => {
    try {
      await authFetch(`/api/v1/stylematch/workspace/members/${encodeURIComponent(memberId)}`, { method: "DELETE" });
      setWorkspaceMembers((prev) => prev.filter((m) => m.member_id !== memberId));
      setEditingMemberId("");
    } catch (err) {
      setMemberNotice(err.message || "移除成員失敗");
    }
  };

  const exportLocalData = () => {
    const exportPayload = localStore.exportData();
    const date = new Date().toISOString().slice(0, 10);
    downloadJson(exportPayload, `stylematch-local-data-${date}.json`);
    setDataTransferStatus({ type: "export", message: `已匯出 ${exportPayload.database.projects.length} 筆專案資料。` });
  };

  const importLocalData = async (event) => {
    const file = event.target.files?.[0];
    if (!file || importBusy) return;
    setImportBusy(true);

    try {
      const summary = await localStore.importData(await file.text(), { mode: "merge" });
      const backupTime = summary.backup.exported_at.replace(/[:.]/g, "-");
      downloadJson(summary.backup, `stylematch-before-import-${backupTime}.json`);
      setDatabase(localStore.getAll());
      setDataTransferStatus({ type: "import", summary });
    } catch (error) {
      setDataTransferStatus({ type: "error", message: `匯入未完成：${error.message || '請確認備份格式與瀏覽器儲存空間。'}` });
    } finally {
      setImportBusy(false);
      event.target.value = "";
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 py-8">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <header className="mb-6">
          <div className="inline-flex items-center gap-2 rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white">
            <BriefcaseBusiness className="h-4 w-4" />StyleMatch AI Workspace
          </div>
          <h1 className="mt-4 text-3xl font-bold text-stone-950">我的專案與會員權限控台</h1>
          <p className="mt-2 text-stone-600">管理 StyleMatch 方案、裝修需求、圖片、設計提案與團隊權限。</p>
        </header>

        {/* Cloud Account Sync Card */}
        <section className="mb-5 rounded-lg border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-md bg-amber-600 p-2 text-white">
                <Cloud className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-stone-900">
                  {isAuthenticated && user
                    ? `雲端會員帳號空間：${user.name || user.email}`
                    : "雲端帳號同步與多裝置存取"}
                </p>
                <p className="mt-0.5 text-xs text-stone-600">
                  {isAuthenticated && user
                    ? "您的專案可一鍵同步儲存至專屬雲端帳號，享有防遺失備份與跨設備存取。"
                    : "登入會員帳號後，可將此瀏覽器的本機專案一鍵上傳至雲端空間，不再受限於單一設備。"}
                </p>
                {cloudMessage && (
                  <p className={`mt-1.5 text-xs font-medium ${cloudMessage.type === "error" ? "text-rose-700" : "text-emerald-700"}`}>
                    {cloudMessage.text}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isAuthenticated && user ? (
                <IconTooltipButton
                  onClick={handleSyncToCloud}
                  disabled={cloudSyncing}
                  variant="default"
                  size="icon"
                  className="bg-stone-900 text-white hover:bg-stone-800 shrink-0"
                  label={cloudSyncing ? "同步中..." : "同步本機專案至雲端"}
                  icon={
                    cloudSyncing ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <CloudUpload className="h-4 w-4" />
                    )
                  }
                />
              ) : (
                <IconTooltipButton
                  onClick={() => openAuthModal("login")}
                  variant="default"
                  size="icon"
                  className="bg-stone-900 text-white hover:bg-stone-800 shrink-0"
                  label="登入以同步雲端"
                  icon={<LogIn className="h-4 w-4" />}
                />
              )}
            </div>
          </div>
        </section>

        <section className="mb-5 border border-stone-200 bg-white p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="font-semibold text-stone-900">LocalStorage 資料搬移</p>
              <p className="mt-1 text-sm text-stone-600">
                將本機案例匯出成 JSON，再到 GitHub Pages 匯入；資料會合併，不會清空既有專案。
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                <Badge variant="outline">專案 {dataCounts.projects}</Badge>
                <Badge variant="outline">風格測試 {dataCounts.styleTests}</Badge>
                <Badge variant="outline">Audit {dataCounts.auditLogs}</Badge>
              </div>
              {dataTransferStatus?.message && (
                <p className={`mt-2 text-sm ${dataTransferStatus.type === "error" ? "text-red-700" : "text-emerald-700"}`}>
                  {dataTransferStatus.message}
                </p>
              )}
              {dataTransferStatus?.type === "import" && (
                <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
                  <p className="font-semibold">匯入完成，匯入前備份已自動下載</p>
                  <p className="mt-1">
                    寫入 {dataTransferStatus.summary.imported} 筆、略過 {dataTransferStatus.summary.skipped} 筆；偵測到 {dataTransferStatus.summary.conflicts} 筆 ID 衝突。
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    {[
                      ["專案", "projects"],
                      ["Audit", "auditLogs"],
                    ].map(([label, key]) => {
                      const item = dataTransferStatus.summary.collections[key];
                      return item && (
                        <Badge key={key} variant="outline" className="border-emerald-300 bg-white text-emerald-900">
                          {label}：新增 {item.added}／更新 {item.updated}／略過 {item.skipped}
                        </Badge>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-xs text-emerald-800">相同 ID 僅在匯入資料的 updated_at 較新時更新；時間相同或較舊皆保留本機版本。</p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <IconTooltipButton
                variant="outline"
                size="icon"
                onClick={exportLocalData}
                label="匯出資料"
                icon={<Download className="h-4 w-4" />}
              />
              <IconTooltipButton
                variant="outline"
                size="icon"
                disabled={importBusy}
                onClick={() => fileInputRef.current?.click()}
                label={importBusy ? "正在備份並匯入" : "匯入資料"}
                icon={<Upload className="h-4 w-4" />}
              />
              <Button variant="outline" disabled={importBusy} onClick={async () => {
                try {
                  const backup = await readLatestImportBackup();
                  if (!backup) throw new Error('尚無匯入前備份。');
                  downloadJson(backup, `stylematch-before-import-${backup.exported_at.replace(/[:.]/g, '-')}.json`);
                } catch (error) { setDataTransferStatus({ type: 'error', message: error.message }); }
              }}>下載最近匯入前備份</Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={importLocalData}
              />
            </div>
          </div>
        </section>

        <Tabs defaultValue="projects" className="space-y-5">
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="projects"><FileText className="mr-2 h-4 w-4" />我的專案</TabsTrigger>
            <TabsTrigger value="plan"><Crown className="mr-2 h-4 w-4" />目前方案</TabsTrigger>
            <TabsTrigger value="members"><Users className="mr-2 h-4 w-4" />會員與權限</TabsTrigger>
          </TabsList>

          <TabsContent value="plan">
            <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
              <Card className="border-stone-200 shadow-sm">
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-3">
                    <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">目前方案</Badge>
                    <CardTitle className="text-2xl">{activePlan.name}</CardTitle>
                    <span className="text-lg font-bold text-amber-700">{activePlan.price}</span>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-stone-600">{activePlan.limit}</p>
                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    {activePlan.features.map((feature) => (
                      <div key={feature} className="flex items-center gap-2 border border-stone-200 bg-white p-3 text-sm">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />{feature}
                      </div>
                    ))}
                  </div>
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <IconTooltipButton asChild variant="default" size="icon" className="bg-stone-900 text-white hover:bg-stone-800" label="升級目前方案">
                      <Link to={createPageUrl("PricingPlans")}>
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </IconTooltipButton>
                    <IconTooltipButton
                      variant="outline"
                      size="icon"
                      onClick={() => setShowPaymentPanel((v) => !v)}
                      label={showPaymentPanel ? "收合付款方式管理" : "管理付款方式"}
                      icon={<CreditCard className="h-4 w-4" />}
                    />
                  </div>
                  {showPaymentPanel && (
                    <div className="mt-5 rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-stone-900">已儲存付款方式與發票抬頭</p>
                          <p className="text-xs text-stone-500">
                            點數餘額：{isAuthenticated ? `${pointsBalance ?? subscription?.point_balance ?? 0} 點` : "登入後查看"} · 訂閱狀態：{subscription?.status || "active"}
                          </p>
                        </div>
                        {!isAuthenticated && (
                          <Button type="button" size="sm" variant="outline" onClick={() => openAuthModal("login")}>請先登入管理</Button>
                        )}
                      </div>
                      {paymentMethods.length > 0 ? (
                        <div className="space-y-2">
                          {paymentMethods.map((pm) => (
                            <div key={pm.method_id} className="flex items-center justify-between gap-2 rounded border border-stone-200 bg-white px-3 py-2 text-xs">
                              <div>
                                <span className="font-semibold text-stone-900">{pm.label}</span>
                                <span className="ml-2 text-stone-500">
                                  {pm.method_type === "card_summary" ? `${pm.brand || "Card"} •••• ${pm.last4 || ""}` : pm.bank_code ? `銀行 ${pm.bank_code} 末五碼 ${pm.account_suffix || "-"}` : pm.tax_id ? `統編 ${pm.tax_id}` : pm.method_type}
                                </span>
                                {pm.is_default && <Badge className="ml-2 bg-amber-100 text-amber-800 text-[10px]">預設</Badge>}
                              </div>
                              <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-rose-600" onClick={() => handleDeletePaymentMethod(pm.method_id)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-stone-500">尚未新增付款方式／對公統編帳戶。</p>
                      )}
                      {isAuthenticated && (
                        <form onSubmit={handleAddPaymentMethod} className="grid gap-2 sm:grid-cols-4 pt-2 border-t border-stone-200">
                          <select
                            className="h-9 rounded-md border border-stone-300 bg-white px-2 text-xs"
                            value={pmForm.method_type}
                            onChange={(e) => setPmForm((f) => ({ ...f, method_type: e.target.value }))}
                          >
                            <option value="bank_transfer">銀行匯款對帳</option>
                            <option value="company_invoice">公司三聯發票</option>
                            <option value="card_summary">信用卡摘要</option>
                          </select>
                          <Input value={pmForm.label} onChange={(e) => setPmForm((f) => ({ ...f, label: e.target.value }))} placeholder="名稱（例：公司匯款帳戶）" className="h-9 text-xs bg-white" />
                          {pmForm.method_type === "card_summary" ? (
                            <Input value={pmForm.last4} onChange={(e) => setPmForm((f) => ({ ...f, last4: e.target.value }))} placeholder="卡號末四碼" className="h-9 text-xs bg-white" />
                          ) : pmForm.method_type === "company_invoice" ? (
                            <Input value={pmForm.tax_id} onChange={(e) => setPmForm((f) => ({ ...f, tax_id: e.target.value }))} placeholder="統一編號 8 碼" className="h-9 text-xs bg-white" />
                          ) : (
                            <Input value={pmForm.account_suffix} onChange={(e) => setPmForm((f) => ({ ...f, account_suffix: e.target.value }))} placeholder="帳號末五碼" className="h-9 text-xs bg-white" />
                          )}
                          <IconTooltipButton
                            type="submit"
                            variant="default"
                            size="icon"
                            disabled={pmBusy}
                            className="h-9 w-9 bg-stone-900 text-white hover:bg-stone-800"
                            label="新增付款方式"
                            icon={<Plus className="h-4 w-4" />}
                          />
                        </form>
                      )}
                      {pmNotice && <p className="text-xs text-emerald-700">{pmNotice}</p>}
                    </div>
                  )}
                </CardContent>
              </Card>
              <div className="border border-stone-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-bold text-stone-900">切換 MVP 方案檢視</h2>
                  <IconTooltipButton asChild variant="outline" size="icon" className="h-8 w-8" label="查看平台方案價格">
                    <Link to={createPageUrl("PricingPlans")}>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </IconTooltipButton>
                </div>
                <div className="mt-4 space-y-2">
                  {plans.map((plan) => (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => changePlan(plan.id)}
                      className={`w-full border px-3 py-3 text-left text-sm ${plan.id === activePlan.id ? "border-amber-500 bg-amber-50" : "border-stone-200 hover:bg-stone-50"}`}
                    >
                      <span className="font-semibold">{plan.name}</span><span className="ml-2 text-stone-500">{plan.price}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="projects">
            <section className="border border-stone-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 p-5">
                <div>
                  <h2 className="text-xl font-bold text-stone-950">我的專案</h2>
                  <p className="mt-1 text-sm text-stone-600">此區僅管理裝修需求、圖片與設計提案。</p>
                </div>
                <Link to={createPageUrl("AIProposal")}><Button>建立新專案</Button></Link>
              </div>
              {projects.length ? (
                <div className="divide-y divide-stone-200">
                  {projects.map((project) => (
                    <div key={project.id} className="grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-stone-900">{project.case_code}</h3>
                          <Badge variant="outline">{serviceLabel(project.service_option)}</Badge>
                          {["paid", "paid_test"].includes(project.payment?.status) && (
                            <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                              {project.payment.status === "paid_test" ? "本機測試付款完成" : "付款完成"}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-2 text-sm text-stone-600">
                          {project.house_type || "房屋類型待確認"} · {project.square_footage ? `${project.square_footage} 坪` : "坪數待確認"} · {project.room_layout || "格局待確認"}
                        </p>
                        <p className="mt-1 text-xs text-stone-500">建立日期：{new Date(project.created_at).toLocaleDateString("zh-TW")}</p>
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <IconTooltipButton asChild variant="outline" size="icon" label="開啟專案內頁">
                          <Link to={createPageUrl("ProjectDetail") + "?project=" + project.project_id}>
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </IconTooltipButton>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-10 text-center text-stone-500">目前尚未建立專案。</div>
              )}
            </section>
          </TabsContent>

          <TabsContent value="members">
            <section className="border border-stone-200 bg-white">
              <div className="border-b border-stone-200 p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">會員與角色權限</h2>
                  <p className="mt-1 text-sm text-stone-600">權限只適用於 StyleMatch 工作區、指定專案與已發布提案（SQLite 持久化）。</p>
                </div>
                <Badge variant="outline">共 {displayedMembers.length} 位成員</Badge>
              </div>
              {isAuthenticated && (
                <form onSubmit={handleAddWorkspaceMember} className="border-b border-stone-200 bg-stone-50/70 p-4 grid gap-2 sm:grid-cols-4">
                  <Input value={memberForm.name} onChange={(e) => setMemberForm((f) => ({ ...f, name: e.target.value }))} placeholder="成員姓名" className="h-9 text-xs bg-white" required />
                  <Input type="email" value={memberForm.email} onChange={(e) => setMemberForm((f) => ({ ...f, email: e.target.value }))} placeholder="成員 Email" className="h-9 text-xs bg-white" required />
                  <select
                    className="h-9 rounded-md border border-stone-300 bg-white px-2 text-xs"
                    value={memberForm.role}
                    onChange={(e) => setMemberForm((f) => ({ ...f, role: e.target.value, scope: ROLE_SCOPES[e.target.value] || f.scope }))}
                  >
                    <option value="Admin">Admin（專案管理）</option>
                    <option value="Designer">Designer（設計提案）</option>
                    <option value="Viewer">Viewer（僅檢視提案）</option>
                  </select>
                  <IconTooltipButton
                    type="submit"
                    variant="default"
                    size="icon"
                    disabled={memberBusy}
                    className="h-9 w-9 bg-stone-900 text-white hover:bg-stone-800"
                    label="新增／邀請成員"
                    icon={<Plus className="h-4 w-4" />}
                  />
                </form>
              )}
              {memberNotice && <p className="px-5 pt-3 text-xs text-emerald-700">{memberNotice}</p>}
              <div className="divide-y divide-stone-200">
                {displayedMembers.map((member) => (
                  <div key={member.member_id || member.email} className="p-5 space-y-2">
                    <div className="grid gap-3 md:grid-cols-[220px_120px_1fr_auto] md:items-center">
                      <div><p className="font-semibold">{member.name}</p><p className="text-sm text-stone-500">{member.email}</p></div>
                      <Badge variant="outline" className="w-fit">{member.role}</Badge>
                      <p className="text-sm text-stone-600">{member.scope}</p>
                      <Button
                        type="button"
                        size="icon"
                        variant={editingMemberId === member.member_id ? "secondary" : "ghost"}
                        title="權限設定"
                        disabled={!isAuthenticated || !member.member_id || member.member_id === "local-owner"}
                        onClick={() => setEditingMemberId((cur) => (cur === member.member_id ? "" : member.member_id))}
                      >
                        <LockKeyhole className="h-4 w-4" />
                      </Button>
                    </div>
                    {editingMemberId === member.member_id && member.role !== "Owner" && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 text-xs">
                        <span className="text-stone-500">調整角色：</span>
                        {["Admin", "Designer", "Viewer"].map((roleOpt) => (
                          <Button
                            key={roleOpt}
                            type="button"
                            size="sm"
                            variant={member.role === roleOpt ? "default" : "outline"}
                            className="h-7 text-xs"
                            onClick={() => handleUpdateMemberRole(member.member_id, roleOpt)}
                          >
                            {roleOpt}
                          </Button>
                        ))}
                        <IconTooltipButton
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-rose-600 ml-auto hover:bg-rose-50 hover:text-rose-700"
                          onClick={() => handleRemoveMember(member.member_id)}
                          label="移除成員"
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </TabsContent>
        </Tabs>

      </div>
    </div>
  );
}
