import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import FloorplanDesignReport from "@/components/floorplan/FloorplanDesignReport";
import { floorplanReportDraft } from "@/lib/floorplanReportDraft";
import { localStore } from "@/lib/localStore";

export default function FloorplanReport() {
  const [params] = useSearchParams();
  const id = params.get("draft");
  const [projects] = useState(() => localStore.getAll().projects.filter(p => p.workflow_type === "FloorPlanVisualizer"));
  const [selected,setSelected] = useState("");
  const project = projects.find(p => p.project_id === selected);
  const [originals,setOriginals] = useState(null);
  useEffect(()=>{
    let active=true;
    setOriginals(null);
    if(selected) floorplanReportDraft(null,selected).then(data=>{if(active)setOriginals(data);}).catch(()=>{});
    return ()=>{active=false;};
  },[selected]);
  const assets = project?.reference_revisions || [];
  const bird = assets.find(a => ["floorplan_region_redraw","floorplan_birdseye"].includes(a.image_role));
  const views = assets.filter(a=>a.image_role === "floorplan_room_view" && a.viewpoint).map(a=>({...a.viewpoint,image:a.image_url}));
  const [draft,setDraft] = useState(null);
  const [message,setMessage] = useState("讀取圖面中…");
  useEffect(() => {
    let active = true;
    floorplanReportDraft().then(data => {
      if (!active) return;
      if (data && (!id || data.id === id)) setDraft(data);
      else { setDraft(null); setMessage("請選取已儲存鳥瞰與透視圖的專案。"); }
    }).catch(() => { if (active) setMessage("無法讀取本機報告草稿。"); });
    return () => { active = false; };
  },[id]);
  return <main className="mx-auto max-w-5xl space-y-4 px-4 py-8">
    <Link className="text-sm underline" to="/FloorPlanVisualizer">平面圖 AI 視覺化</Link>
    <label className="block text-sm">選取專案<select className="mt-1 block w-full max-w-xl rounded border p-2" value={selected} onChange={e=>setSelected(e.target.value)}>
      <option value="">選取既有專案</option>{projects.map(p=><option key={p.project_id} value={p.project_id}>{p.project_name}</option>)}</select></label>
    {originals?.id === selected ? <FloorplanDesignReport key={selected} {...originals} /> : project ? bird && views.length ? <FloorplanDesignReport key={selected} birdseye={bird.image_url} views={views} filename={project.project_name} defaultTheme={views.find(v=>v.design_style)?.design_style || ""} /> : <p role="status">此專案尚未儲存鳥瞰與指定視角成果。</p> : draft ? <FloorplanDesignReport key={draft.id} {...draft} /> : <><h1 className="text-2xl font-semibold">設計報告</h1><p role="status">{message}</p></>}
  </main>;
}
