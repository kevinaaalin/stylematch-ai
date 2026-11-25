import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  BadgeDollarSign,
  BriefcaseBusiness,
  Camera,
  CheckCircle2,
  Coins,
  Home,
  Inbox,
  Layers3,
  LogIn,
  LogOut,
  Menu,
  Palette,
  PenTool,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isBusinessPlan, PLAN_CHANGE_EVENT, readActivePlan } from "@/lib/planAccess";
import { createPageUrl } from "@/utils";
import KnowledgeChat from "@/components/knowledge/KnowledgeChat";
import { useAuth } from "@/lib/authContext";

const generalNavigation = [
  { title: "風格測驗", url: createPageUrl("StyleTest"), icon: Sparkles },
  { title: "AI室內設計提案", url: createPageUrl("AIProposal"), icon: PenTool },
  { title: "我的專案", url: createPageUrl("MyProjects"), icon: BriefcaseBusiness },
  { title: "方案價格", url: createPageUrl("PricingPlans"), icon: BadgeDollarSign },
];

const mobileNavigation = [
  { title: "首頁", url: createPageUrl("Home"), icon: Home },
  ...generalNavigation,
];

const businessNavigation = [
  { title: "StyleMix 風格混搭", url: createPageUrl("StyleMix"), icon: Palette },
  { title: "平面圖視覺化", url: createPageUrl("FloorPlanVisualizer"), icon: Layers3 },
  { title: "空間與 360°", url: createPageUrl("AIGenerate"), icon: Camera },
  { title: "提案圖確認", url: createPageUrl("ReferenceCanvas"), icon: Palette },
];

function FloatingTooltip({ label, align = "center", hideWhenOpen = false }) {
  const positionClass = align === "left" ? "left-0" : "left-1/2 -translate-x-1/2";
  const arrowClass = align === "left" ? "left-4" : "left-1/2 -translate-x-1/2";
  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute top-full ${positionClass} z-50 mt-2 hidden whitespace-nowrap rounded-md bg-stone-900 px-2.5 py-1 text-xs font-medium text-white shadow-lg ring-1 ring-black/10 opacity-0 translate-y-1 transition-all duration-150 md:block group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 ${
        hideWhenOpen ? "group-data-[state=open]:opacity-0" : ""
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute -top-1 ${arrowClass} h-2 w-2 rotate-45 bg-stone-900`}
      />
      {label}
    </span>
  );
}

export default function Layout({ children }) {
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [planId, setPlanId] = useState(readActivePlan);
  const {
    user,
    isAuthenticated,
    isAdmin,
    pointsBalance,
    firstLoginBonusNotice,
    dismissFirstLoginBonusNotice,
    openAuthModal,
    logout,
  } = useAuth();
  const hasBusinessAccess = isBusinessPlan(planId) || isAuthenticated;
  const isBusinessPage = businessNavigation.some((item) => item.url === location.pathname);

  useEffect(() => {
    const refreshPlan = () => setPlanId(readActivePlan());
    window.addEventListener(PLAN_CHANGE_EVENT, refreshPlan);
    window.addEventListener("storage", refreshPlan);
    return () => { window.removeEventListener(PLAN_CHANGE_EVENT, refreshPlan); window.removeEventListener("storage", refreshPlan); };
  }, []);

  const navLinkClass = (url) => `flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition ${location.pathname === url ? "bg-amber-100 text-amber-900" : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"}`;

  const desktopIconButtonClass = (active) =>
    `group relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
      active
        ? "bg-amber-100 text-amber-900 ring-1 ring-amber-300/80 shadow-xs"
        : "text-stone-600 hover:bg-stone-100 hover:text-stone-950"
    }`;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="sticky top-0 z-50 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            to={createPageUrl("Home")}
            aria-label="首頁"
            className="group relative flex shrink-0 items-center gap-2.5 rounded-lg py-1 pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-stone-900 text-sm font-bold text-white transition group-hover:bg-stone-800">
              SM
            </div>
            <div>
              <span className="block text-base font-semibold leading-tight text-stone-900 sm:text-lg">StyleMatch AI</span>
              <span className="hidden text-[11px] text-stone-500 sm:block">裝修前 AI 規劃</span>
            </div>
            <FloatingTooltip label="首頁" align="left" />
          </Link>

          <div className="hidden items-center gap-2.5 md:flex lg:gap-3">
            <nav className="flex items-center gap-1.5" aria-label="網站主選單">
              {generalNavigation.map((item) => (
                <Link
                  key={item.title}
                  to={item.url}
                  aria-label={item.title}
                  className={desktopIconButtonClass(location.pathname === item.url)}
                >
                  <item.icon className="h-[18px] w-[18px]" />
                  <FloatingTooltip label={item.title} />
                </Link>
              ))}
              {hasBusinessAccess && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="商業工具"
                      className={desktopIconButtonClass(isBusinessPage)}
                    >
                      <Layers3 className="h-[18px] w-[18px]" />
                      <FloatingTooltip label="商業工具" hideWhenOpen />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuLabel>商業方案專用</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {businessNavigation.map((item) => (
                      <DropdownMenuItem key={item.title} asChild>
                        <Link to={item.url} className="flex cursor-pointer items-center gap-2">
                          <item.icon className="h-4 w-4" />
                          {item.title}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </nav>

            <div className="h-5 w-px bg-stone-200" />

            {isAuthenticated && user && (
              <Link
                to="/Profile?tab=points"
                aria-label={`點數錢包：${pointsBalance} 點`}
                className="group relative inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <Coins className="h-3.5 w-3.5 text-amber-600" />
                <span>{pointsBalance} 點</span>
                <FloatingTooltip label="檢視我的點數錢包" />
              </Link>
            )}

            {isAuthenticated && isAdmin && (
              <div className="flex items-center gap-1.5">
                <Link
                  to={createPageUrl("AdminPoints")}
                  aria-label="點數後台"
                  className={`group relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                    location.pathname === createPageUrl("AdminPoints")
                      ? "bg-stone-900 text-amber-300 shadow-xs"
                      : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 hover:text-stone-950"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4 text-amber-600" />
                  <FloatingTooltip label="點數後台" />
                </Link>
                <Link
                  to={createPageUrl("AdminOutputs")}
                  aria-label="產出預覽"
                  className={`group relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                    location.pathname === createPageUrl("AdminOutputs")
                      ? "bg-stone-900 text-amber-300 shadow-xs"
                      : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 hover:text-stone-950"
                  }`}
                >
                  <Inbox className="h-4 w-4 text-amber-600" />
                  <FloatingTooltip label="產出預覽" />
                </Link>
              </div>
            )}

            {/* Member status / Auth buttons */}
            {isAuthenticated && user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconTooltipButton
                    variant="ghost"
                    size="icon"
                    label={
                      user.name && user.email
                        ? `${user.name} (${user.email}) · 會員選單`
                        : `${user.name || user.email || "會員"} · 會員選單`
                    }
                    className="h-9 w-9 rounded-full border border-stone-200 p-0 shadow-sm hover:bg-stone-100"
                    icon={
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-600 text-xs font-bold text-white uppercase">
                        {user.name ? user.name.slice(0, 1) : user.email ? user.email.slice(0, 1) : "U"}
                      </span>
                    }
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 p-1.5 shadow-lg border-stone-200">
                  <div className="px-3 py-2.5">
                    <p className="text-sm font-semibold text-stone-900 truncate">
                      {user.name || "StyleMatch 會員"}
                    </p>
                    <p className="text-xs text-stone-500 truncate">{user.email}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700 uppercase">
                        {user.tier || "FREE"}
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        <Coins className="h-3 w-3" />{pointsBalance} 點
                      </span>
                      {isAdmin && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-stone-900 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          <ShieldCheck className="h-3 w-3" />管理員
                        </span>
                      )}
                      {user.email_verified ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />已驗證
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                          未驗證信箱
                        </span>
                      )}
                    </div>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/Profile?tab=points" className="flex cursor-pointer items-center gap-2">
                      <Coins className="h-4 w-4 text-amber-600" />
                      <span>我的點數錢包 ({pointsBalance} 點)</span>
                    </Link>
                  </DropdownMenuItem>
                  {isAdmin && (
                    <DropdownMenuItem asChild>
                      <Link to={createPageUrl("AdminPoints")} className="flex cursor-pointer items-center gap-2 font-medium text-amber-900">
                        <ShieldCheck className="h-4 w-4 text-amber-600" />
                        <span>點數儲值管理後台</span>
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {isAdmin && (
                    <DropdownMenuItem asChild>
                      <Link to={createPageUrl("AdminOutputs")} className="flex cursor-pointer items-center gap-2 font-medium text-amber-900">
                        <Inbox className="h-4 w-4 text-amber-600" />
                        <span>客戶產出預覽區</span>
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <Link to="/Profile" className="flex cursor-pointer items-center gap-2">
                      <User className="h-4 w-4 text-stone-500" />
                      <span>個人資料與帳號設定</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to={createPageUrl("MyProjects")} className="flex cursor-pointer items-center gap-2">
                      <BriefcaseBusiness className="h-4 w-4 text-stone-500" />
                      <span>我的專案空間</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to={createPageUrl("PricingPlans")} className="flex cursor-pointer items-center gap-2">
                      <BadgeDollarSign className="h-4 w-4 text-stone-500" />
                      <span>方案價格</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={logout} className="flex cursor-pointer items-center gap-2 text-rose-600 focus:text-rose-700">
                    <LogOut className="h-4 w-4" />
                    <span>登出會員帳號</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <div className="flex items-center gap-2">
                <IconTooltipButton
                  variant="ghost"
                  size="icon"
                  onClick={() => openAuthModal("login")}
                  label="登入"
                  className="h-9 w-9 text-stone-600 hover:text-stone-900"
                  icon={<LogIn className="h-4 w-4" />}
                />
                <Button size="sm" onClick={() => openAuthModal("register")} className="bg-stone-900 hover:bg-stone-800 text-white text-xs">
                  註冊
                </Button>
              </div>
            )}
          </div>

          <Button variant="ghost" size="sm" className="md:hidden" aria-label={isMobileMenuOpen ? "關閉導覽" : "開啟導覽"} onClick={() => setIsMobileMenuOpen((open) => !open)}>{isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</Button>
        </div>

        {isMobileMenuOpen && (
          <nav className="border-t border-stone-200 bg-white px-4 py-3 md:hidden" aria-label="行動版選單">
            <div className="mx-auto grid max-w-7xl gap-1">
              {isAuthenticated && user && (
                <div className="mb-2 rounded-lg bg-stone-50 p-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-600 text-xs font-bold text-white uppercase">
                      {user.name ? user.name.slice(0, 1) : user.email ? user.email.slice(0, 1) : "U"}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900 truncate">{user.name || user.email.split("@")[0]}</p>
                      <p className="text-[10px] text-amber-700 font-semibold">點數餘額：{pointsBalance} 點</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link to="/Profile?tab=points" onClick={() => setIsMobileMenuOpen(false)} className="text-xs font-medium text-amber-700 hover:underline">
                      點數錢包
                    </Link>
                    {isAdmin && (
                      <Link to={createPageUrl("AdminPoints")} onClick={() => setIsMobileMenuOpen(false)} className="rounded bg-stone-900 px-2 py-1 text-xs font-semibold text-amber-300">
                        點數後台
                      </Link>
                    )}
                    {isAdmin && (
                      <Link to={createPageUrl("AdminOutputs")} onClick={() => setIsMobileMenuOpen(false)} className="rounded bg-stone-900 px-2 py-1 text-xs font-semibold text-amber-300">
                        產出預覽
                      </Link>
                    )}
                  </div>
                </div>
              )}
              {mobileNavigation.map((item) => <Link key={item.title} to={item.url} onClick={() => setIsMobileMenuOpen(false)} className={navLinkClass(item.url)}><item.icon className="h-4 w-4" /><span>{item.title}</span></Link>)}
              {hasBusinessAccess && <><div className="my-2 border-t border-stone-200" /><p className="px-3 py-1 text-xs font-semibold text-stone-500">商業方案工具</p>{businessNavigation.map((item) => <Link key={item.title} to={item.url} onClick={() => setIsMobileMenuOpen(false)} className={navLinkClass(item.url)}><item.icon className="h-4 w-4" />{item.title}</Link>)}</>}
              <div className="my-2 border-t border-stone-200" />
              {isAuthenticated && user ? (
                <IconTooltipButton
                  variant="ghost"
                  size="icon"
                  onClick={() => { logout(); setIsMobileMenuOpen(false); }}
                  label="登出會員帳號"
                  className="h-9 w-9 text-rose-600 hover:text-rose-700"
                  icon={<LogOut className="h-4 w-4" />}
                />
              ) : (
                <div className="flex items-center gap-2 pt-1">
                  <IconTooltipButton
                    variant="outline"
                    size="icon"
                    onClick={() => { openAuthModal("login"); setIsMobileMenuOpen(false); }}
                    label="登入"
                    className="h-9 w-9 shrink-0"
                    icon={<LogIn className="h-4 w-4" />}
                  />
                  <Button size="sm" onClick={() => { openAuthModal("register"); setIsMobileMenuOpen(false); }} className="flex-1 bg-stone-900 text-white text-xs">
                    註冊
                  </Button>
                </div>
              )}
            </div>
          </nav>
        )}
      </header>

      {firstLoginBonusNotice && (
        <div className="mx-auto max-w-7xl px-4 pt-3 sm:px-6 lg:px-8">
          <div
            role="status"
            className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm shadow-xs ${
              firstLoginBonusNotice.status === "blocked_ip_cap"
                ? "border-amber-300 bg-amber-50 text-amber-950"
                : "border-emerald-300 bg-emerald-50 text-emerald-950"
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {firstLoginBonusNotice.status === "blocked_ip_cap" ? (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              )}
              <div className="min-w-0">
                <p className="font-semibold">
                  {firstLoginBonusNotice.status === "blocked_ip_cap"
                    ? "同來源 IP 已達首次登入自動贈點上限"
                    : `🎉 年底測試期首次登入贈送 ${firstLoginBonusNotice.awarded || 100} 點已入帳！`}
                </p>
                {firstLoginBonusNotice.message ? (
                  <p className="mt-0.5 text-xs opacity-90">{firstLoginBonusNotice.message}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={dismissFirstLoginBonusNotice}
              aria-label="關閉贈點通知"
              className="shrink-0 rounded p-1 opacity-70 transition hover:bg-black/5 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="min-h-screen">{children}</main>
      <KnowledgeChat />
      <footer className="border-t border-stone-800 bg-stone-950 text-stone-300"><div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 pt-8 pb-24 text-sm sm:px-6 sm:pb-8 md:flex-row md:items-center md:justify-between lg:px-8"><div><strong className="text-white">StyleMatch AI</strong><span className="ml-3 text-stone-400">裝修規劃、設計媒合與工程治理流程</span></div><div className="flex gap-4 text-stone-400"><Link to={createPageUrl("MyProjects")}>我的專案</Link><Link to={createPageUrl("PricingPlans")}>方案價格</Link></div></div></footer>
    </div>
  );
}
