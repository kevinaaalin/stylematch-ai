import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, FileText, Image as ImageIcon, ShieldCheck } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import { buildIsafeWorkspaceUrl } from "@/lib/isafeContract";
import { isPdfMediaUrl } from "@/lib/floorPlanMedia";
import { localStore } from "@/lib/localStore";
import { createPageUrl } from "@/utils";
import { resolveProposalVersion } from "@/lib/proposalVersions";
import { proposalDeliveryStatus } from "@/lib/proposalDeliveryStatus";

const roomLabels = {
  floor_plan: "平面配置",
  living_room: "客廳",
  dining_room: "餐廳",
  kitchen: "廚房",
  master_bedroom: "主臥室",
  study_room: "書房",
  bedroom1: "臥室一",
  bedroom2: "臥室二",
  bathroom: "衛浴",
  office: "辦公室",
  commercial_space: "商業空間",
  reception: "接待／門市",
};

function Field({ label, value }) {
  return <div className="border-b border-stone-200 pb-3"><p className="text-xs text-stone-500">{label}</p><p className="mt-1 font-semibold text-stone-900">{value || "未提供"}</p></div>;
}

export default function ProjectDetail() {
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get("project");
  const [database, setDatabase] = useState(() => localStore.getAll());

  useEffect(() => {
    const refresh = () => setDatabase(localStore.getAll());
    return localStore.subscribe(refresh);
  }, []);

  const project = useMemo(
    () => database.projects.find((item) => item.id === projectId || item.project_id === projectId),
    [database.projects, projectId]
  );

  if (!project) {
    return <div className="mx-auto max-w-4xl px-4 py-16 text-center"><h1 className="text-2xl font-bold">找不到此專案</h1><Link to={createPageUrl("MyProjects")}><Button className="mt-5">返回專案控台</Button></Link></div>;
  }

  const media = project.proposal_media || {};
  const photos = Object.entries(media.space_photos || {}).flatMap(([room, images]) => images.map((url) => ({ room, url })));
  const proposalPaid = ["paid", "paid_test"].includes(project.payment?.status);
  const proposalProjectRef = encodeURIComponent(project.project_id || project.id);
  const proposalUrl = `${createPageUrl("ProposalReport")}?project=${proposalProjectRef}`;
  const proposalVersions = project.proposal_versions || [];
  const delivery = proposalDeliveryStatus(project);
  const prepareUrl = `${createPageUrl('ReferenceCanvas')}?project=${proposalProjectRef}`;
  const deliveryUrl = delivery.versionId ? `${proposalUrl}&version=${encodeURIComponent(delivery.versionId)}` : prepareUrl;
  const deliveryMessage = delivery.state === 'needs_scope'
    ? '尚未確認目前提案空間。'
    : delivery.missing
      ? `目前工作資料尚需補齊 ${delivery.missing} 張生成參考圖。`
      : delivery.versionId ? '已保存提案草稿，待設計審核。' : '圖片已備齊，尚待確認圖組並建立提案。';

  return (
    <div className="min-h-screen bg-stone-50 py-8">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Link to={createPageUrl("MyProjects")} className="inline-flex items-center text-sm text-stone-600 hover:text-stone-950"><ArrowLeft className="mr-2 h-4 w-4" />返回我的專案</Link>
        <header className="mt-5 border-b border-stone-200 pb-6">
          <div className="flex flex-wrap items-center gap-3"><Badge variant="outline">StyleMatch 專案</Badge><span className="text-sm text-stone-500">{project.case_code}</span></div>
          <h1 className="mt-3 text-3xl font-bold text-stone-950">{project.house_type || "住宅"}裝修規劃專案</h1>
          <p className="mt-2 text-stone-600">需求、圖片與設計提案集中管理。本頁不執行 iSAFE 工程 Gate 或稽核。</p>
          <IconTooltipButton asChild variant="outline" size="icon" className="mt-4" label="準備圖片與生成提案"><Link to={`${createPageUrl('ReferenceCanvas')}?project=${proposalProjectRef}`}><ArrowRight className="h-4 w-4" /></Link></IconTooltipButton>
        </header>

        <section className="py-7">
          <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-amber-700" /><h2 className="text-xl font-bold">專案需求內容</h2></div>
          <div className="mt-5 grid gap-5 bg-white p-6 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="房屋類型" value={project.house_type} />
            <Field label="屋齡" value={project.house_age} />
            <Field label="坪數" value={project.square_footage ? `${project.square_footage} 坪` : ""} />
            <Field label="格局" value={project.room_layout} />
            <Field label="預算範圍" value={project.budget_range} />
            <Field label="建材等級" value={project.material_grade} />
            <div className="sm:col-span-2 lg:col-span-3"><Field label="空間調性與偏好" value={project.atmosphere_description} /></div>
            <div className="sm:col-span-2 lg:col-span-3"><Field label="特殊需求" value={project.special_requirements} /></div>
          </div>
        </section>

        <section className="border-t border-stone-200 py-7">
          <div className="flex items-center gap-2"><ImageIcon className="h-5 w-5 text-amber-700" /><h2 className="text-xl font-bold">專案圖片</h2></div>
          {photos.length || media.reference_photos?.length ? (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[...(media.reference_photos || []).map((url) => ({ room: "風格參考", url })), ...photos].map((photo, index) => (
                <figure key={`${photo.url}-${index}`} className="border border-stone-200 bg-white">
                  {isPdfMediaUrl(photo.url) ? (
                    <div className="flex h-56 w-full flex-col items-center justify-center gap-2 bg-stone-50 p-4 text-center text-stone-700" role="img" aria-label={`${roomLabels[photo.room] || photo.room} PDF`}>
                      <FileText className="h-10 w-10 text-rose-600" />
                      <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">PDF 平面圖</span>
                      <span className="text-xs text-stone-500">可供平面圖視覺化頁面進行結構化幾何解析</span>
                    </div>
                  ) : (
                    <img src={photo.url} alt={`${roomLabels[photo.room] || photo.room} ${index + 1}`} className="h-56 w-full object-cover" />
                  )}
                  <figcaption className="p-3 text-sm font-medium">{roomLabels[photo.room] || photo.room}{isPdfMediaUrl(photo.url) ? "（PDF）" : ""}</figcaption>
                </figure>
              ))}
            </div>
          ) : <div className="mt-5 border border-dashed border-stone-300 p-8 text-center text-stone-500">這筆舊專案沒有保存可預覽的圖片。</div>}
        </section>

        <section className="border-t border-stone-200 py-7">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-amber-50 p-6">
            <div><h2 className="text-xl font-bold">設計提案交付</h2><p className="mt-1 text-sm text-stone-600">{deliveryMessage}</p><p className="mt-2 text-sm text-stone-600">目前工作資料：{delivery.rooms} 個非陽台空間 · {delivery.generated} 張生成參考圖。歷史提案以各版本快照為準。</p></div>
            <div className="flex flex-wrap gap-3">
              {proposalPaid && delivery.versionId && delivery.state !== 'saved' && <IconTooltipButton asChild variant="outline" size="icon" label="繼續準備目前提案"><Link to={prepareUrl}><ArrowRight className="h-4 w-4" /></Link></IconTooltipButton>}
              <IconTooltipButton asChild variant="default" size="icon" className="bg-stone-900 text-white hover:bg-stone-800" label={proposalPaid ? delivery.versionId ? "查看已保存提案" : "繼續準備提案" : "前往付費頁面"}><Link to={proposalPaid ? deliveryUrl : `${createPageUrl("PricingPlans")}?checkout=single&project=${proposalProjectRef}`}><ArrowRight className="h-4 w-4" /></Link></IconTooltipButton>
            </div>
          </div>
          <h3 className="mt-6 text-lg font-semibold">提案歷史版本</h3>
          {!proposalVersions.length ? <p className="mt-3 text-sm text-stone-600">尚無已保存的提案版本，目前資料為未凍結草稿。</p> : (
            <ul className="mt-3 divide-y divide-stone-200 border-y border-stone-200">
              {proposalVersions.map((version, index) => {
                const valid = Boolean(version.version_id && resolveProposalVersion(project, version.version_id));
                return <li key={`${version.version_id}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="font-semibold">V{version.version} · 歷史快照</p>
                    <p className="text-sm text-stone-600">建立時間：{version.created_at || "未記錄"}</p>
                    <p className="text-xs text-stone-500">版本：{version.version_id || "未記錄"} · 上一版本：{version.parent_version_id || "未記錄／首版"}</p>
                  </div>
                  {valid && proposalPaid ? <Link to={`${proposalUrl}&version=${encodeURIComponent(version.version_id)}`} className="inline-flex items-center text-sm font-medium underline">查看此版本<ArrowRight className="ml-2 h-4 w-4" /></Link> : <span className="text-sm text-stone-600">{valid ? "付款確認後開放" : "版本來源異常，暫不開放"}</span>}
                </li>;
              })}
            </ul>
          )}
        </section>


        <section className="mt-3 border-l-4 border-teal-600 bg-teal-950 p-6 text-white">
          <div className="grid gap-5 md:grid-cols-[1fr_auto] md:items-center">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-teal-300"><ShieldCheck className="h-5 w-5" />iSAFE 工程監管</div>
              <h2 className="mt-2 text-xl font-bold">{project.isafe_case_id ? "iSAFE 已立案" : "此為獨立的工程治理程序"}</h2>
              <p className="mt-2 text-sm leading-6 text-teal-100">
                {project.isafe_case_id
                  ? "唯讀交接識別：" + project.isafe_case_id + "。後續 Gate、付款、證據與稽核全部在 iSAFE 執行。"
                  : "完成媒合與人工確認後，由交接頁建立 iSAFE 案件；立案成功將直接進入 iSAFE 工作台。"}
              </p>
              {project.isafe_case_id && <p className="mt-2 break-all font-mono text-xs text-teal-200">{buildIsafeWorkspaceUrl(project.isafe_case_id)}</p>}
            </div>
            {project.isafe_case_id ? (
              <IconTooltipButton asChild variant="default" size="icon" className="bg-teal-500 text-teal-950 hover:bg-teal-400" label="進入 iSAFE（另開分頁）">
                <a href={buildIsafeWorkspaceUrl(project.isafe_case_id)} target="_blank" rel="noopener noreferrer">
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </IconTooltipButton>
            ) : (
              <IconTooltipButton asChild variant="default" size="icon" className="bg-teal-500 text-teal-950 hover:bg-teal-400" label="前往 iSAFE（另開分頁）">
                <Link to={createPageUrl("Cases") + "?project=" + encodeURIComponent(project.project_id || project.id)} target="_blank" rel="noopener noreferrer">
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </IconTooltipButton>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
