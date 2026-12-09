import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Camera, ClipboardCheck, Layers3, Orbit, Palette, TriangleAlert } from "lucide-react";
import { createPageUrl } from "@/utils";
import { styleTestImages } from "@/data/styleTestImageManifest";

const showcase = "home-showcase/living-room-";
const country = styleTestImages.find(item => item.primary_style === "country").src;
const luxury = styleTestImages.find(item => item.primary_style === "light_luxury").src;
const tools = [
  {route:"ImageRender",name:"單張圖片彩現",icon:Camera,images:[[showcase+"before.jpg","原始空間"],[showcase+"after.jpg","設計彩現"]],text:"上傳空間現況照，選定風格，生成家具、色彩與材質搭配的彩現參考圖。",cost:"10 點／張"},
  {route:"StyleMix",name:"StyleMix 風格混搭",icon:Palette,images:[[country,"鄉村風參考"],[luxury,"輕奢風參考"]],text:"從風格庫挑選想結合的風格，調整各自的比例，探索適合專案的配色與材質。"},
  {route:"FloorPlanVisualizer",name:"平面圖視覺化",icon:Layers3,images:[[null,"平面配置示意"],[showcase+"after.jpg","室內視角示意"]],text:"上傳平面圖生成正上方鳥瞰，圈選局部修圖，再依相機位置與方向生成室內透視參考圖。",cost:"10 點／張"},
  {route:"Panorama",name:"360° 環景",icon:Orbit,images:[[showcase+"panorama-r2.jpg","360° 展開圖"]],text:"依前、右、後、左放入同一空間的照片，接合為可拖曳環視的全景圖，檢視家具、採光與空間關係。",cost:"接合 15 點；補圖另計"},
  {route:"ProposalReview",name:"提案確認",icon:ClipboardCheck,images:[[showcase+"after.jpg","客廳參考圖"],[luxury,"書房參考圖"]],text:"按空間核對專案參考圖，選定要納入提案的圖片版本，再進行後續設計討論。"},
];

function PlanDiagram(){
  return <svg viewBox="0 0 140 110" role="img" aria-label="兩房平面配置示意" className="h-full w-full bg-stone-100 p-2">
    <path d="M12 12H128V98H12Z" fill="#fafaf6" stroke="#484b46" strokeWidth="3"/>
    <path d="M73 12V44 M73 55V98 M73 57H110 M121 57H128" stroke="#484b46" strokeWidth="3"/>
    <g fill="#c6d7cc" stroke="#738b80"><rect x="83" y="17" width="34" height="28"/><rect x="85" y="19" width="13" height="6"/><rect x="101" y="19" width="13" height="6"/><rect x="18" y="23" width="14" height="41"/><rect x="42" y="32" width="17" height="23"/></g>
    <path d="M21 98H51 M90 12H114" stroke="#79b5c0" strokeWidth="4"/>
  </svg>;
}

export default function BusinessTools(){
  return <div className="mx-auto max-w-7xl space-y-7 px-4 py-8 sm:px-8">
    <header><h1 className="text-3xl font-bold">商業方案工具</h1><p className="mt-2 text-stone-600">Pro 與 Team 方案適用。 <Link className="underline" to={createPageUrl("PricingPlans")}>查看方案價格</Link></p></header>
    <section aria-label="工具一覽" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map(({route,name,icon:Icon,images,text,cost})=><article key={route} className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-white">
        <div className="flex h-44 items-stretch gap-2 border-b bg-stone-100 p-3">
          {images.map(([src,label],i)=><React.Fragment key={label}>
            {i>0 && (route==="ImageRender" || route==="FloorPlanVisualizer") && <ArrowRight aria-hidden="true" className="w-4 shrink-0 self-center text-stone-500"/>}
            <figure className="relative min-w-0 flex-1 overflow-hidden rounded-md">{src?<img alt={label} src={import.meta.env.BASE_URL+src} className="h-full w-full object-cover"/>:<PlanDiagram/>}<figcaption className="absolute bottom-1 left-1 rounded bg-black/75 px-2 py-1 text-xs text-white">{label}</figcaption></figure>
          </React.Fragment>)}
        </div>
        <div className="flex flex-1 flex-col p-5"><h2 className="flex items-center gap-2 text-lg font-semibold"><Icon className="h-5 w-5 text-teal-700"/>{name}</h2><p className="my-3 flex-1 text-sm leading-6 text-stone-600">{text}</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-stone-600">{cost}</span><Link aria-label={"使用工具："+name} className="inline-flex items-center gap-2 rounded-md bg-stone-900 px-3 py-2 text-sm text-white hover:bg-teal-800" to={createPageUrl(route)}>使用工具<ArrowRight className="h-4 w-4"/></Link></div></div>
      </article>)}
    </section>
    <aside aria-labelledby="ai-notice" className="rounded-md border border-amber-300 bg-amber-50 p-5 text-amber-950"><h2 id="ai-notice" className="flex items-center gap-2 font-semibold"><TriangleAlert className="h-5 w-5"/>AI 工具使用提醒</h2>
      <ul className="mt-3 list-disc space-y-2 pl-6 text-sm leading-6"><li>生成圖片僅供設計溝通，不是施工圖。請與原圖逐項核對格局、門窗、廚衛與家具位置。</li><li>材質、色澤與光線可能與現場不同；採購前請核對實品、尺寸與供應商報價。</li><li>AI 對法規、預算或施工條件的說明可能有誤。施工前請由專業人員現場丈量，並依所在地最新規定確認。</li></ul>
    </aside>
  </div>;
}
