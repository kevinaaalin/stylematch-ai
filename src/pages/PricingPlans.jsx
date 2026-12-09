import React, { useEffect, useMemo, useState } from "react";
import { singleProposalPricing } from '@/lib/singleProposalPricing';
import { subscriptionWalletRequest, localAccountId } from '@/lib/structuredSpaceApi';
import { quoteBusinessSubscription } from '@/lib/businessSubscriptionPolicy';
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Coins, CreditCard, Crown, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PLANS, readActivePlan, setActivePlan } from "@/lib/planAccess";
import { localStore } from "@/lib/localStore";
import { createProjectPaymentOrder } from "@/lib/structuredSpaceApi";
import { createPageUrl } from "@/utils";

const homeownerPlans = [
  { id: "free", name: "免費風格測驗", price: "免費", description: "先理解主、次風格與基本裝修方向。", features: ["風格測驗 1 次", "主要與次要風格分析", "基礎方向建議"], target: "StyleTest", action: "開始免費測驗" },
  { id: "single", name: "單次購買方案", price: "NT$ 1,999", description: "一次性完整提案服務，內含圖片與提案不需商業訂閱、不扣商業點數。", features: ["最多 10 個空間，包含陽台", "每個非陽台空間至少 4 張生成參考圖，不論是否上傳照片；上傳照片不計入生成張數", "無原照的生成圖為概念示意，現場幾何未驗證", "陽台不適用 4 張最低張數；未上傳陽台照片不生圖，有照片時張數另行確認", "空間需求、設計理念、材料方向與裝修預算配置"], target: "AIProposal", action: "取得單次提案" },
];

const businessPlans = [
  { id: "pro", name: "商業方案 Pro", price: "NT$ 999 / 月", description: "適合個人設計師與小型工作室。", features: ["每月 1,000 點", "年繳 NT$11,988，每月 1,200 點，共 12 期（含加贈 20%）", "啟用全部扣點功能", "無限專案管理", "AI 圖片生成", "高解析度下載"], recommended: true },
  { id: "business", name: "商業方案 Team", price: "NT$ 2,999 / 月", description: "適合設計公司與多人團隊。", features: ["每月 3,000 點＋加贈 3,000 點，共 6,000 點", "年繳 NT$35,988，每月 7,200 點，共 12 期（含加贈 20%）", "啟用全部扣點功能", "5 人團隊權限", "點數加倍團隊共用", "品牌設定" ] },
];

function PlanCard({ plan, business, onSelect, activePlan }) {
  return <Card className={`flex flex-col rounded-md border-stone-200 shadow-none ${plan.recommended ? "ring-2 ring-amber-400" : ""}`}>
    <CardHeader>{plan.recommended && <Badge className="mb-2 w-fit bg-amber-100 text-amber-900 hover:bg-amber-100">推薦</Badge>}<CardTitle>{plan.name}</CardTitle><div className="flex flex-wrap items-baseline gap-3"><p className="text-2xl font-bold text-stone-950">{plan.price}</p>{plan.id === "single" && singleProposalPricing().promotional && <p className="font-semibold text-red-700">年底前特價優惠 NT$999</p>}</div><p className="text-sm leading-relaxed text-stone-600">{plan.description}</p></CardHeader>
    <CardContent className="flex flex-1 flex-col"><ul className="space-y-3">{plan.features.map((feature) => <li key={feature} className="flex gap-2 text-sm text-stone-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature}</li>)}</ul>
      {business ? <Button className="mt-7 w-full" variant={activePlan === plan.id ? "outline" : "default"} onClick={() => onSelect(plan.id)}>{activePlan === plan.id ? "進入付款" : `取得${plan.name}`}</Button> : <Button asChild variant="outline" className="mt-7 w-full"><Link to={plan.id === "single" ? createPageUrl("PricingPlans")+"?checkout=single" : createPageUrl(plan.target)}>{plan.action}</Link></Button>}
    </CardContent>
  </Card>;
}

export default function PricingPlans() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [localPlan, setPlan] = useState(readActivePlan);
  const [paymentCompleted, setPaymentCompleted] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const [paymentBusy, setPaymentBusy] = useState(false);
  const projectId = searchParams.get("project");
  const checkoutMode = searchParams.get("checkout") === "single";
  const project = useMemo(
    () => localStore.getAll().projects.find((item) => item.id === projectId || item.project_id === projectId),
    [projectId]
  );
  const [wallet,setWallet] = useState(null);
  const [walletState,setWalletState] = useState('loading');
  useEffect(() => {
    let live=true;
    const refresh=()=>subscriptionWalletRequest().then(({wallets})=>{
      if(live){setWallet(wallets.find(w=>w.owner===localAccountId) || (wallets.length===1?wallets[0]:null));setWalletState('ready');}
    }).catch(()=>{if(live){setWallet(null);setWalletState('error');}});
    refresh(); window.addEventListener('stylematch:wallet-changed',refresh);
    return ()=>{live=false;window.removeEventListener('stylematch:wallet-changed',refresh);};
  },[]);
  const subscription=wallet?.subscriptions?.[0];
  const current=subscription && new Date(subscription.ends_at)>new Date() ? subscription : null;
  const activePlan=current?.snapshot.terms.planId || (subscription?'free':localPlan);
  const details=[...businessPlans,...homeownerPlans].find(p=>p.id===activePlan);
  const chooseBusinessPlan=id=>navigate(createPageUrl('PricingPlans')+'?checkout='+id);
  const selected=businessPlans.find(p=>p.id===searchParams.get('checkout'));
  const [cycle,setCycle]=useState('monthly');
  if(selected){
    const quote=quoteBusinessSubscription(selected.id,cycle);
    const link=import.meta.env['VITE_STRIPE_'+(selected.id==='business'?'TEAM':'PRO')+'_'+cycle.toUpperCase()+'_URL'];
    const enabled=typeof link==='string' && /^https:\/\/buy\.stripe\.com\//.test(link);
    return <main className="mx-auto max-w-xl space-y-5 px-5 py-10"><Link to={createPageUrl('PricingPlans')}>返回方案價格</Link><h1 className="text-2xl font-bold">{selected.name}付款</h1>
      <label>繳費週期 <select value={cycle} onChange={e=>setCycle(e.target.value)}><option value="monthly">月繳</option><option value="annual">年繳</option></select></label>
      <p>應付 NT${quote.amount.toLocaleString()}，每月配發 {quote.pointsPerInstallment.toLocaleString()} 點。</p>
      {enabled?<Button asChild><a href={link}>進入付款</a></Button>:<p role="status">此方案尚未開放線上付款，未扣款或變更方案。</p>}</main>;
  }
  const completeLocalPayment = () => {
    setPaymentError("");
    try {
      localStore.markProjectPayment(projectId, { status: "paid_test", plan_id: "single", amount: singleProposalPricing().amount });
      setPlan(setActivePlan("single"));
      setPaymentCompleted(true);
    } catch (error) {
      setPaymentError(error.message || "無法完成本機付款測試。");
    }
  };
  const startPayment = async () => {
    setPaymentBusy(true);
    setPaymentError("");
    try {
      if (!projectId) {
        const url = singleProposalPricing().promotional ? import.meta.env.VITE_STRIPE_SINGLE_PROMO_URL : import.meta.env.VITE_STRIPE_SINGLE_URL;
        if (typeof url === "string" && /^https:\/\/buy\.stripe\.com\//.test(url)) window.location.assign(url);
        else setPaymentError("單次方案尚未設定線上付款連結，未建立訂單或扣款。");
        return;
      }
      const order = await createProjectPaymentOrder(projectId, {
        plan_id: "single",
        plan_name: "StyleMatch AI 單次購買方案",
        amount: singleProposalPricing().minorAmount,
        currency: "twd",
        customer_email: project?.user_email || "",
      });
      if (order.checkout_url) {
        window.location.assign(order.checkout_url);
        return;
      }
      setPaymentMode("configuration_required");
      setPaymentError("尚未設定 Stripe 金流帳號。本機功能仍可驗收，但不會實際扣款。");
    } catch (error) {
      setPaymentError(error.message || "無法建立付款頁面。");
    } finally {
      setPaymentBusy(false);
    }
  };

  if (checkoutMode) {
    return <div className="min-h-screen bg-stone-50 py-10"><div className="mx-auto max-w-2xl px-4 sm:px-6">
      <div className="mb-6 text-center"><p className="text-sm font-semibold text-amber-700">StyleMatch AI 單次方案</p><h1 className="mt-2 text-3xl font-bold">AI 規劃設計提案付費</h1><p className="mt-3 text-stone-600">付款確認後，從我的專案查看本次提案結果。</p></div>
      <Card className="border-stone-200 shadow-sm"><CardHeader><div className="flex items-start justify-between gap-4"><div><CardTitle>單次購買方案</CardTitle><p className="mt-2 text-sm text-stone-600">{projectId ? "案件："+(project?.case_code || "找不到案件") : "單次提案付款"}</p></div><div><p className="text-2xl font-bold text-amber-700">NT$ {singleProposalPricing().amount.toLocaleString()}</p>{singleProposalPricing().promotional && <p className="text-sm text-red-700">原價 NT$1,999 · 年底前特價優惠</p>}</div></div></CardHeader><CardContent>
        <ul className="space-y-3">{homeownerPlans[1].features.map((feature) => <li key={feature} className="flex gap-2 text-sm text-stone-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature}</li>)}</ul>
        <div className="mt-6 border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><div className="flex gap-2"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="font-semibold">安全付款</p><p>系統會優先建立 Stripe 加密付款頁；只有在本機尚未設定金流帳號時，才提供明確標示的驗收模式。</p></div></div></div>
        {paymentError && <p className="mt-4 text-sm text-red-700">{paymentError}</p>}
        {!paymentCompleted ? <><Button type="button" size="lg" disabled={(Boolean(projectId) && !project) || paymentBusy} onClick={startPayment} className="mt-6 w-full bg-stone-900 text-white hover:bg-stone-800"><CreditCard className="mr-2 h-5 w-5" />{paymentBusy ? "正在建立安全付款頁" : "前往安全付款"}</Button>{paymentMode === "configuration_required" && <Button type="button" variant="outline" disabled={!project} onClick={completeLocalPayment} className="mt-3 w-full">僅執行本機驗收付款</Button>}</> : <div className="mt-6 border border-emerald-200 bg-emerald-50 p-5 text-center"><CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" /><p className="mt-2 font-bold text-emerald-900">付款驗收已完成</p><Button type="button" className="mt-4 bg-stone-900 text-white hover:bg-stone-800" onClick={() => navigate(`${createPageUrl("MyProjects")}?tab=projects&project=${projectId}`)}>前往我的方案查看專案結果<ArrowRight className="ml-2 h-4 w-4" /></Button></div>}
      </CardContent></Card>
    </div></div>;
  }

  return <div className="min-h-screen bg-stone-50 py-10"><div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6 lg:px-8">
    <header className="text-center"><h1 className="text-3xl font-bold">方案與使用資格</h1><p className="mx-auto mt-3 max-w-2xl text-stone-600">屋主單次服務與專業商業工具分開選擇，避免在同一個決策裡混淆。</p></header>
    <section aria-labelledby="current-plan-title" className="border-y border-stone-200 py-6"><h2 id="current-plan-title" className="text-2xl font-bold">目前方案</h2><div className="mt-3 flex flex-wrap items-center gap-3"><p className="text-lg font-semibold">{PLANS.find(plan => plan.id === activePlan)?.name || '免費體驗'}</p><Badge variant="outline">{PLANS.find(plan => plan.id === activePlan)?.price || '免費'}</Badge></div><dl className="mt-4 flex flex-wrap gap-8"><div><dt>點數餘額</dt><dd>{wallet?wallet.balance.toLocaleString()+' 點':walletState==='error'?'暫時無法取得':walletState==='loading'?'讀取中':'尚無帳號錢包'}</dd></div><div><dt>訂閱期限</dt><dd>{subscription?new Date(subscription.ends_at).toLocaleDateString('zh-TW',{timeZone:'Asia/Taipei'})+(current?'':'（已到期）'):walletState==='ready'?'無訂閱紀錄':'尚未確認'}</dd></div></dl><ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">{details?.features.map(f=><li key={f}>{f}</li>)}</ul>{!current && <p className="mt-2 text-sm text-stone-500">目前顯示本機方案資格，非付款證明。</p>}</section>
    <h2 className="text-2xl font-bold">方案說明</h2>
    <section><div className="mb-4"><p className="text-sm font-semibold text-amber-700">屋主服務</p><h2 className="text-2xl font-bold">測驗與單次提案</h2></div><div className="grid gap-5 md:grid-cols-2">{homeownerPlans.map((plan) => <PlanCard key={plan.id} plan={plan} />)}</div></section>
    <section className="border-t border-stone-200 pt-6"><h2 className="text-xl font-bold">商業會員點數費用</h2><p className="mt-3">1 點 = NT$1。圖片生成、修改與補圖每張 10 點；四方向生成 4 張共 40 點。提案草稿 30 點，圖片另計。360° 接合草案另計 15 點。</p><p className="mt-2 text-sm text-stone-600">成功生圖時扣點，下載與命名儲存不另扣點，同一成果重送不重複扣點。一般會員原價 NT$1,999，活動期間 NT$999；單次提案包含約定圖片，不另扣商業點數。平台加贈點數將保留更動之權利，更動時間前已訂閱者，規則不變。</p></section>
    <section className="border-t border-stone-200 pt-9"><div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-semibold text-amber-700">專業工具</p><h2 className="text-2xl font-bold">商業方案</h2></div><Badge variant="outline" className="w-fit px-3 py-2"><Coins className="mr-2 h-4 w-4" />所有扣點功能皆須商業方案</Badge></div><div className="grid gap-5 md:grid-cols-2">{businessPlans.map((plan) => <PlanCard key={plan.id} plan={plan} business onSelect={chooseBusinessPlan} activePlan={activePlan} />)}</div></section>
    <div className="border border-stone-200 bg-white p-5"><div className="flex items-start gap-3"><Crown className="mt-0.5 h-5 w-5 text-amber-600" /><div><p className="font-semibold">資格規則</p><p className="mt-1 text-sm leading-6 text-stone-600">單次提案內含上述生成參考圖與完整提案，不扣商業點數。另行使用平面圖視覺化、鳥瞰生成、遮罩區域重繪、指定視角、圖片改版、空間彩現與 360° 等進階工具，須商業方案並依次扣點。</p></div></div></div>
  </div></div>;
}
