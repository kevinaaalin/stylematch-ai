import React, { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Coins, CreditCard, Crown, Gift, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { readActivePlan, setActivePlan, singleProposalListPriceLabel, singleProposalPriceLabel, SINGLE_PROPOSAL_PRICE_TWD } from "@/lib/planAccess";
import { localStore } from "@/lib/localStore";
import { confirmProjectPaymentOrder, createProjectPaymentOrder, memberProjectErrorMessage, projectClaimSnapshot } from "@/lib/structuredSpaceApi";
import { useAuth } from "@/lib/authContext";
import { createPageUrl } from "@/utils";

const homeownerPlans = [
  { id: "free", name: "免費風格測驗", price: "免費", description: "先理解主、次風格與基本裝修方向。", features: ["風格測驗 1 次", "主要與次要風格分析", "基礎方向建議"], target: "StyleTest", action: "開始免費測驗" },
  { id: "single", name: "單次完整設計提案", price: "", singleProposal: true, description: "一次性完整提案服務，不需商業訂閱。", features: ["最多 10 個空間，包含約定圖片與完整提案，不另扣商業點數", "非陽台空間：不論是否上傳照片，每空間至少生成 4 張參考圖；原始照片不計入張數", "陽台：不適用至少 4 張規則，沒有上傳照片就不生成", "空間需求、設計理念、材料方向與裝修預算配置", "無原照的生成圖為概念示意，現場幾何未驗證", "優惠不自動到期，待管理員通知後才恢復原價"], target: "AIProposal", action: "取得單次提案" },
];

const businessPlans = [
  { id: "pro", name: "商業方案 Pro", price: "NT$ 999 / 月", description: "適合個人設計師與小型工作室。", features: ["每月配發 1,000 點", "年繳 NT$ 11,988 / 年：每期 1,200 點 × 12 期＝14,400 點，按月配發", "啟用全部扣點功能", "無限專案管理與高解析度下載"], recommended: true },
  { id: "business", name: "商業方案 Team", price: "NT$ 2,999 / 月", description: "適合設計公司與多人團隊。", features: ["每月 3,000 點＋加贈 3,000 點＝6,000 點", "最多 5 位成員共用點數", "年繳 NT$ 35,988 / 年：每期 7,200 點 × 12 期＝86,400 點，團隊共用、按月配發", "啟用全部扣點功能"] },
];

const PLAN_STATUS_NOTE = "目前為測試期：正式訂閱付款、每月自動配發點數與團隊共享點數尚未開放，以下訂閱價格與配點僅供參考；切換方案不會發放點數。";
const PENDING_RULES = ["加購點數價格", "點數效期與結轉", "退款及取消續訂"];

function SingleProposalPrice({ pricing, className = "text-2xl font-bold text-stone-950" }) {
  const listLabel = singleProposalListPriceLabel(pricing);
  return <p className={className}>{listLabel && <span className="mr-2 text-base font-normal text-stone-400 line-through">原價 {listLabel}</span>}{listLabel ? "優惠 " : ""}{singleProposalPriceLabel(pricing)}</p>;
}

function PlanCard({ plan, business, onSelect, activePlan, singlePricing }) {
  return <Card className={`flex flex-col rounded-md border-stone-200 shadow-none ${plan.recommended ? "ring-2 ring-amber-400" : ""}`}>
    <CardHeader>{plan.recommended && <Badge className="mb-2 w-fit bg-amber-100 text-amber-900 hover:bg-amber-100">推薦</Badge>}<CardTitle>{plan.name}</CardTitle>{plan.singleProposal ? <SingleProposalPrice pricing={singlePricing} /> : <p className="text-2xl font-bold text-stone-950">{plan.price}</p>}<p className="text-sm leading-relaxed text-stone-600">{plan.description}</p></CardHeader>
    <CardContent className="flex flex-1 flex-col"><ul className="space-y-3">{plan.features.map((feature) => <li key={feature} className="flex gap-2 text-sm text-stone-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature}</li>)}</ul>
      {business ? <Button className="mt-7 w-full" variant={activePlan === plan.id ? "outline" : "default"} onClick={() => onSelect(plan.id)}>{activePlan === plan.id ? "目前使用中" : `升級${plan.name}`}</Button> : <Button asChild variant="outline" className="mt-7 w-full"><Link to={createPageUrl(plan.target)}>{plan.action}</Link></Button>}
    </CardContent>
  </Card>;
}

function formatPromoDate(isoText, fallback = "2026/12/31") {
  if (!isoText || typeof isoText !== "string") return fallback;
  const match = isoText.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}/${match[2]}/${match[3]}`;
  const date = new Date(isoText);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" });
}

export default function PricingPlans() {
  const { isAuthenticated, isAdmin, pointsBalance, pointsPricing, singleProposalPricing, firstLoginBonusInfo, expiringPoints, authFetch, openAuthModal } = useAuth();
  const singlePriceTwd = Number(singleProposalPricing?.price_twd) || SINGLE_PROPOSAL_PRICE_TWD;
  const proposalDraftCost = pointsPricing?.proposal_draft?.cost ?? 30;
  const txt2imgCost = pointsPricing?.ai_txt2img?.cost ?? 10;
  const formatTaipeiDate = (iso) => {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10) : "";
  };
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [activePlan, setPlan] = useState(readActivePlan);
  const [paymentCompleted, setPaymentCompleted] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [currentOrder, setCurrentOrder] = useState(null);
  const projectId = searchParams.get("project");
  const checkoutMode = searchParams.get("checkout") === "single" && Boolean(projectId);
  const project = useMemo(
    () => localStore.getAll().projects.find((item) => item.id === projectId || item.project_id === projectId),
    [projectId]
  );
  const chooseBusinessPlan = async (planId) => {
    setPlan(setActivePlan(planId));
    if (isAuthenticated) {
      try {
        await authFetch("/api/v1/user/subscription", {
          method: "PUT",
          body: JSON.stringify({ plan_id: planId }),
        });
      } catch {
        // Keep local plan update if network fails
      }
    }
  };
  const completeLocalPayment = async () => {
    setPaymentError("");
    setPaymentBusy(true);
    try {
      if (currentOrder?.order_id) {
        await confirmProjectPaymentOrder(currentOrder.order_id, { payment_method: "sandbox_dev" });
      }
      if (isAuthenticated) {
        try {
          await authFetch("/api/v1/user/subscription", {
            method: "PUT",
            body: JSON.stringify({ plan_id: "single" }),
          });
        } catch {
          // Best-effort subscription sync
        }
      }
      localStore.markProjectPayment(projectId, { status: "paid_test", plan_id: "single", amount: singlePriceTwd, order_id: currentOrder?.order_id });
      setPlan(setActivePlan("single"));
      setPaymentCompleted(true);
    } catch (error) {
      setPaymentError(error.message || "無法完成沙盒確認付款。");
    } finally {
      setPaymentBusy(false);
    }
  };
  const startPayment = async () => {
    setPaymentBusy(true);
    setPaymentError("");
    try {
      const order = await createProjectPaymentOrder(projectId, {
        plan_id: "single",
        plan_name: "StyleMatch AI 單次購買方案",
        // Display hint only; the server sets the single proposal amount from STYLEMATCH_SINGLE_PROPOSAL_PRICE_TWD.
        amount: singlePriceTwd * 100,
        currency: "twd",
        customer_email: project?.user_email || "",
        project: projectClaimSnapshot(project),
      });
      setCurrentOrder(order);
      if (order.checkout_url) {
        window.location.assign(order.checkout_url);
        return;
      }
      setPaymentMode("configuration_required");
      setPaymentError("尚未設定 Stripe 金流金鑰；系統已建立待確認訂單，您可於下方執行沙盒／匯款確認完成驗收。");
    } catch (error) {
      setPaymentError(memberProjectErrorMessage(error, "無法建立付款頁面。"));
    } finally {
      setPaymentBusy(false);
    }
  };

  if (checkoutMode) {
    return <div className="min-h-screen bg-stone-50 py-10"><div className="mx-auto max-w-2xl px-4 sm:px-6">
      <div className="mb-6 text-center"><p className="text-sm font-semibold text-amber-700">StyleMatch AI 單次方案</p><h1 className="mt-2 text-3xl font-bold">AI 規劃設計提案付費</h1><p className="mt-3 text-stone-600">付款確認後，從我的專案查看本次提案結果。</p></div>
      <Card className="border-stone-200 shadow-sm"><CardHeader><div className="flex items-start justify-between gap-4"><div><CardTitle>單次購買方案</CardTitle><p className="mt-2 text-sm text-stone-600">案件：{project?.case_code || "找不到案件"}</p></div><SingleProposalPrice pricing={singleProposalPricing} className="text-right text-2xl font-bold text-amber-700" /></div></CardHeader><CardContent>
        <ul className="space-y-3">{homeownerPlans[1].features.map((feature) => <li key={feature} className="flex gap-2 text-sm text-stone-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature}</li>)}</ul>
        <div className="mt-6 border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><div className="flex gap-2"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="font-semibold">安全付款</p><p>系統會優先建立 Stripe 加密付款頁；只有在本機尚未設定金流帳號時，才提供明確標示的驗收模式。</p></div></div></div>
        {paymentError && <p className="mt-4 text-sm text-red-700">{paymentError}</p>}
        {!paymentCompleted ? <><IconTooltipButton type="button" variant="default" size="lg" disabled={!project || paymentBusy} onClick={startPayment} label={paymentBusy ? "正在建立安全付款頁" : "前往安全付款"} className="mt-6 w-full bg-stone-900 text-white hover:bg-stone-800" icon={<CreditCard className="h-5 w-5" />} />{paymentMode === "configuration_required" && <Button type="button" variant="outline" disabled={!project} onClick={completeLocalPayment} className="mt-3 w-full">僅執行本機驗收付款</Button>}</> : <div className="mt-6 border border-emerald-200 bg-emerald-50 p-5 text-center"><CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" /><p className="mt-2 font-bold text-emerald-900">付款驗收已完成</p><IconTooltipButton type="button" variant="default" size="icon" label="前往我的方案查看專案結果" className="mt-4 bg-stone-900 text-white hover:bg-stone-800" onClick={() => navigate(`${createPageUrl("MyProjects")}?tab=projects&project=${projectId}`)} icon={<ArrowRight className="h-4 w-4" />} /></div>}
      </CardContent></Card>
    </div></div>;
  }

  return <div className="min-h-screen bg-stone-50 py-10"><div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6 lg:px-8">
    <header className="text-center"><h1 className="text-3xl font-bold">會員點數制度與方案</h1><p className="mx-auto mt-3 max-w-2xl text-stone-600">已登入會員可使用帳號點數立即解鎖並體驗全部 AI 生成與 Colab L4 GPU 進階功能，無須信用卡付費牆。</p></header>

    <section className="rounded-xl border border-amber-300 bg-amber-50/70 p-6 shadow-xs space-y-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-3 py-1 text-xs font-semibold text-white">
            <Coins className="h-3.5 w-3.5" /> 會員點數扣點制（立即可用）
          </span>
          <h2 className="mt-2 text-xl font-bold text-stone-900">用會員點數立即開啟全部進階 AI 功能</h2>
          <p className="mt-1 text-sm text-stone-700">
            註冊並驗證信箱後，請將您的會員 Email 提供給系統管理員手動儲值測試點數；AI 任務若運算失敗將自動退回點數。
          </p>
        </div>
        <div className="shrink-0 rounded-lg border border-amber-200 bg-white px-5 py-3 text-center">
          <p className="text-xs text-stone-500">目前帳號可用點數</p>
          <p className="text-2xl font-bold text-amber-700">{isAuthenticated ? `${pointsBalance} 點` : "尚未登入"}</p>
          {isAuthenticated && (expiringPoints || []).map((item) => (
            <p key={`${item.expires_at}-${item.points}`} className="mt-1 text-[11px] text-amber-800">其中 {item.points} 點為測試期贈點，{formatTaipeiDate(item.expires_at)} 到期</p>
          ))}
          <div className="mt-2 flex items-center justify-center gap-2">
            {isAuthenticated ? (
              <>
                <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                  <Link to="/Profile?tab=points">點數明細</Link>
                </Button>
                {isAdmin && (
                  <Button asChild size="sm" className="h-7 bg-stone-900 text-white text-xs">
                    <Link to={createPageUrl("AdminPoints")}>管理員儲值後台</Link>
                  </Button>
                )}
              </>
            ) : (
              <Button type="button" size="sm" onClick={() => openAuthModal("login")} className="h-7 bg-stone-900 text-white text-xs">
                登入查看點數
              </Button>
            )}
          </div>
        </div>
      </div>

      {firstLoginBonusInfo?.active && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
          <div className="flex items-start gap-2.5">
            <Gift className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div className="space-y-1">
              <p className="font-semibold text-emerald-900">
                年底測試優惠（即日起至 {formatPromoDate(firstLoginBonusInfo.end_at)}）：首次登入成功並完成驗證即贈送 {Number(firstLoginBonusInfo.points ?? 100)} 點測試點數！
              </p>
              <p className="text-xs leading-relaxed text-emerald-900/90">
                同一來源 IP 設有防濫用上限（每 IP 最多 {Number(firstLoginBonusInfo.ip_cap ?? 3)} 組自動領取），如遇共用網路達上限可由管理員於後台人工補發。
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Object.values(pointsPricing || {}).map((item) => (
          <div key={item.key} className="rounded-lg border border-stone-200 bg-white p-3.5 flex flex-col justify-between">
            <p className="text-xs font-semibold text-stone-800">{item.label}</p>
            <p className="mt-2 text-lg font-bold text-amber-700">{item.cost} <span className="text-xs font-normal text-stone-500">{item.unit || "點 / 次"}</span></p>
          </div>
        ))}
      </div>
    </section>

    <section><div className="mb-4"><p className="text-sm font-semibold text-amber-700">屋主服務</p><h2 className="text-2xl font-bold">測驗與單次提案</h2></div><div className="grid gap-5 md:grid-cols-2">{homeownerPlans.map((plan) => <PlanCard key={plan.id} plan={plan} singlePricing={singleProposalPricing} />)}</div></section>
    <section className="border-t border-stone-200 pt-9"><div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-semibold text-amber-700">專業工具</p><h2 className="text-2xl font-bold">商業訂閱與點數共用資格</h2></div><Badge variant="outline" className="w-fit px-3 py-2"><Coins className="mr-2 h-4 w-4" />有會員點數即可直接使用進階工具</Badge></div><p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">{PLAN_STATUS_NOTE}</p><div className="grid gap-5 md:grid-cols-2">{businessPlans.map((plan) => <PlanCard key={plan.id} plan={plan} business onSelect={chooseBusinessPlan} activePlan={activePlan} />)}</div></section>
    <div className="border border-stone-200 bg-white p-5"><div className="flex items-start gap-3"><Crown className="mt-0.5 h-5 w-5 text-amber-600" /><div><p className="font-semibold">點數與資格說明</p><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-stone-600"><li>1 點＝NT$1 計價基準；訂閱贈點不可兌換現金。</li><li>成功生成並儲存才扣點；生成失敗自動退回點數；同一成果重送不重複扣點。例：提案草稿（{proposalDraftCost} 點）＋ 4 張生圖（{txt2imgCost} 點 × 4）＝{proposalDraftCost + txt2imgCost * 4} 點。</li><li>單次完整設計提案內含約定圖片與完整提案，不另扣商業點數。</li><li>平台加贈點數保留更動之權利；更動時間前已訂閱者，規則不變。</li><li>{PENDING_RULES.join("、")}：尚待公布。</li></ul></div></div></div>
  </div></div>;
}
