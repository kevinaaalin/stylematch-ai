import React, { useEffect, useRef, useState } from "react";
import { Camera, Coins, Crown, Eraser, FileText, ImagePlus, Layers3, Loader2, Upload, Wand2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { UploadFile } from "@/lib/localAdapters";
import { createAndWaitForImageTask } from "@/lib/aiImageTasks";
import { localStore } from "@/lib/localStore";
import { isBusinessPlan, PLAN_CHANGE_EVENT, readActivePlan, requireBusinessPlan } from "@/lib/planAccess";
import { useAuth } from "@/lib/authContext";
import { createPageUrl } from "@/utils";
import StructuredSpacePanel from "@/components/floorplan/StructuredSpacePanel";
import RecentRevisionLauncher from "@/components/ai/RecentRevisionLauncher";
import { projectFloorPlans } from "@/lib/projectFloorPlans";
import { isPdfMediaUrl, normalizeFloorPlanFile, normalizeFloorPlanSourceMediaUrls } from "@/lib/floorPlanMedia";

const POINT_COSTS = { topdown: 10, birdseye: 10, redraw: 10, room: 10 };

export const FLOORPLAN_RENDER_MODES = [
  {
    value: "floorplan_topdown",
    label: "正俯視彩平圖（1:1 對齊平面圖）",
    purpose: "stylematch_floorplan_topdown",
    description: "嚴格 90° 垂直正俯視（0° 傾斜、無透視變形），牆體、門窗與家具 1:1 對齊原始 CAD 設計圖，方便疊圖驗證。",
  },
  {
    value: "floorplan_birdseye",
    label: "3D 鳥瞰剖視圖",
    purpose: "stylematch_floorplan_birdseye",
    description: "高角度三維剖視鳥瞰（dollhouse），保留格局並呈現牆高與立體空間感。",
  },
  {
    value: "floorplan_room_view",
    label: "室內空間透視圖",
    purpose: "stylematch_floorplan_room_view",
    description: "指定平面圖相機位置、朝向與水平視角，生成單空間人眼高度透視參考圖。",
  },
];

export default function FloorPlanVisualizer() {
  const { isAuthenticated, pointsBalance, pointsPricing, refreshPoints } = useAuth();
  const img2imgCost = pointsPricing?.ai_img2img?.cost ?? 10;
  const [searchParams] = useSearchParams();
  const [database, setDatabase] = useState(() => localStore.getAll());
  const projects = database.projects || [];
  const [projectId, setProjectId] = useState(searchParams.get("project") || projects[0]?.project_id || "");
  const [floorPlanUrl, setFloorPlanUrl] = useState("");
  const [area, setArea] = useState("");
  const [scale, setScale] = useState("");
  const [height, setHeight] = useState("280");
  const [beamNotes, setBeamNotes] = useState("");
  const [style, setStyle] = useState("現代簡約");
  const [activeTab, setActiveTab] = useState("upload");
  const [renderMode, setRenderMode] = useState("floorplan_topdown");
  const [birdseyeUrl, setBirdseyeUrl] = useState("");
  const [redrawInstruction, setRedrawInstruction] = useState("");
  const [cameraPoint, setCameraPoint] = useState({ x: 50, y: 55 });
  const [direction, setDirection] = useState(0);
  const [fov, setFov] = useState(60);
  const [roomUrl, setRoomUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [planId, setPlanId] = useState(readActivePlan);
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const project = projects.find((item) => item.project_id === projectId || item.id === projectId);
  const savedFloorPlans = projectFloorPlans(project);
  const clearMask = () => canvasRef.current?.getContext("2d").clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
  const selectProject = (nextId) => {
    if (nextId === projectId) return;
    setProjectId(nextId);
    setFloorPlanUrl("");
    setRenderMode("floorplan_topdown");
    setBirdseyeUrl("");
    setRoomUrl("");
    setArea("");
    setScale("");
    setHeight("280");
    setBeamNotes("");
    setRedrawInstruction("");
    setCameraPoint({ x: 50, y: 55 });
    setDirection(0);
    setFov(60);
    setMessage("");
    clearMask();
  };

  const generateUnified = async ({ prompt, outputType, purpose, sourceMediaUrls, operation }) =>
    createAndWaitForImageTask({
      project,
      prompt,
      outputType,
      purpose,
      sourceMediaUrls,
      operation,
      allowPdfSource: outputType === "floorplan_topdown" || outputType === "floorplan_birdseye" || outputType === "floorplan_room_view",
    });

  const saveGeneratedRevision = (generated, imageRole, prompt, cost, detail = {}) => {
    if (!project) throw new Error("請先選擇專案。");
    return localStore.commitGeneratedRevision(project.project_id, {
      parent_asset_id: (project.reference_revisions || []).find((item) => item.image_url === detail.source_image_url)?.revision_id || null,
      image_url: generated.url, image_role: imageRole, prompt,
      source_task_id: generated.task?.ai_task_id || null,
      task_status: generated.task?.status || null,
      workflow_version: generated.task?.workflow_version || null,
      checkpoint: generated.task?.checkpoint || null,
      seed: generated.task?.seed ?? null,
      generation_source: generated.generation_source,
      authoritative: generated.authoritative,
      fallback_reason: generated.fallback_reason || null,
      ...detail,
    }, { type: imageRole, cost: isAuthenticated ? 0 : cost, paidByMemberPoints: isAuthenticated, serverCost: img2imgCost, detail: imageRole, idempotencyKey: `${imageRole}-${project.project_id}-${generated.task?.ai_task_id}` });
  };

  useEffect(() => localStore.subscribe(() => setDatabase(localStore.getAll())), []);
  useEffect(() => {
    const refreshPlan = () => setPlanId(readActivePlan());
    window.addEventListener(PLAN_CHANGE_EVENT, refreshPlan);
    window.addEventListener("storage", refreshPlan);
    return () => { window.removeEventListener(PLAN_CHANGE_EVENT, refreshPlan); window.removeEventListener("storage", refreshPlan); };
  }, []);

  const floorPlanIsPdf = isPdfMediaUrl(floorPlanUrl);

  const uploadFloorPlan = async (event) => {
    const rawFile = event.target.files?.[0];
    if (!rawFile) return;
    const file = normalizeFloorPlanFile(rawFile);
    setBusy("upload");
    try {
      const result = await UploadFile({ file });
      setFloorPlanUrl(result.file_url);
      setBirdseyeUrl("");
      setRoomUrl("");
      clearMask();
      setMessage(
        isPdfMediaUrl(result.file_url)
          ? "PDF 平面圖已載入；生成「正俯視彩平圖（1:1 對齊）」或「3D 鳥瞰剖視圖」時會自動取第 1 頁轉為圖片（10 點／次），也可於下方解析幾何。"
          : "平面圖已載入，請補充比例與高度資料後，優先生成「正俯視彩平圖（1:1 對齊）」驗證格局。",
      );
    } catch (error) {
      setMessage(error.message || "平面圖載入失敗，請重試。");
    } finally {
      setBusy("");
      event.target.value = "";
    }
  };

  const selectedRenderModeMeta = FLOORPLAN_RENDER_MODES.find((m) => m.value === renderMode) || FLOORPLAN_RENDER_MODES[0];

  const generateBirdseye = async () => {
    if (renderMode === "floorplan_room_view") {
      setActiveTab("camera");
      return generateRoom();
    }
    if (!floorPlanUrl) return setMessage("請先上傳平面圖。");
    const isTopDown = renderMode !== "floorplan_birdseye";
    const outputType = isTopDown ? "floorplan_topdown" : "floorplan_birdseye";
    const purpose = isTopDown ? "stylematch_floorplan_topdown" : "stylematch_floorplan_birdseye";
    const actionLabel = isTopDown ? "正俯視彩平圖（1:1 對齊）生成" : "鳥瞰圖生成";
    if (!isAuthenticated) {
      try { requireBusinessPlan(actionLabel); } catch (error) { return setMessage(error.message); }
    }
    setBusy("birdseye");
    const prompt = isTopDown
      ? `${style}住宅正俯視彩平圖（嚴格 90 度垂直正俯視、與原 CAD 平面圖 1:1 幾何對齊），約${area || "未提供"}坪，層高${height}公分，嚴格保留原牆體、門窗與家具位置。`
      : `${style}住宅，依平面配置生成全屋等角鳥瞰概念圖，約${area || "未提供"}坪，層高${height}公分，保留空間分區與動線。`;
    try {
      const result = await generateUnified({ prompt, outputType, purpose, sourceMediaUrls: [floorPlanUrl], operation: { area, scale, height, beam_notes: beamNotes, style, render_mode: outputType } });
      const payment = await saveGeneratedRevision(result, outputType, prompt, POINT_COSTS.topdown, { source_image_url: floorPlanUrl });
      const nextWallet = isAuthenticated ? await refreshPoints() : null;
      const nextBal = isAuthenticated ? (nextWallet?.wallet?.balance ?? pointsBalance) : payment.balance;
      setBirdseyeUrl(result.url);
      setMessage(`${isTopDown ? "正俯視彩平圖（1:1 對齊）" : "3D 鳥瞰概念圖"}已生成，目前可用點數 ${nextBal} 點。`);
    } catch (error) { setMessage(error.message); } finally { setBusy(""); if (isAuthenticated) refreshPoints(); }
  };

  const canvasPoint = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * (canvasRef.current.width / rect.width), y: (event.clientY - rect.top) * (canvasRef.current.height / rect.height) };
  };
  const startMask = (event) => { drawingRef.current = true; const ctx = canvasRef.current.getContext("2d"); const point = canvasPoint(event); ctx.beginPath(); ctx.moveTo(point.x, point.y); };
  const drawMask = (event) => { if (!drawingRef.current) return; const ctx = canvasRef.current.getContext("2d"); const point = canvasPoint(event); ctx.lineTo(point.x, point.y); ctx.strokeStyle = "rgba(220,38,38,.58)"; ctx.lineWidth = 26; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(); };
  const stopMask = () => { drawingRef.current = false; };

  const hasPaintedMask = () => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const data = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height)?.data;
    if (!data) return false;
    for (let i = 3; i < data.length; i += 4) if (data[i] >= 24) return true;
    return false;
  };
  const redrawRegion = async () => {
    if (!birdseyeUrl || !redrawInstruction.trim()) return setMessage("請先生成鳥瞰圖、圈選區域並輸入修正指示。");
    if (!hasPaintedMask()) return setMessage("請先在鳥瞰圖上塗抹圈選要重繪的區域。");
    if (!isAuthenticated) {
      try { requireBusinessPlan("遮罩區域重繪"); } catch (error) { return setMessage(error.message); }
    }
    setBusy("redraw");
    try { const prompt = `${style}全屋鳥瞰圖，僅修改遮罩區域：${redrawInstruction}，其餘格局、家具與視角保持不變。`; const maskDataUrl = canvasRef.current?.toDataURL("image/png") || null; const result = await generateUnified({ prompt, outputType: "floorplan_region_redraw", purpose: "stylematch_floorplan_region_redraw", sourceMediaUrls: [birdseyeUrl, maskDataUrl], operation: { instruction: redrawInstruction, style } }); const payment = await saveGeneratedRevision(result, "floorplan_region_redraw", prompt, POINT_COSTS.redraw, { source_image_url: birdseyeUrl, instruction: redrawInstruction }); const nextWallet = isAuthenticated ? await refreshPoints() : null; const nextBal = isAuthenticated ? (nextWallet?.wallet?.balance ?? pointsBalance) : payment.balance; setBirdseyeUrl(result.url); clearMask(); setMessage(`局部重繪完成，目前可用點數 ${nextBal} 點。`); } catch (error) { setMessage(error.message); } finally { setBusy(""); if (isAuthenticated) refreshPoints(); }
  };

  const setCamera = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setCameraPoint({ x: Math.round(((event.clientX - rect.left) / rect.width) * 100), y: Math.round(((event.clientY - rect.top) / rect.height) * 100) });
  };
  const generateRoom = async () => {
    const validSources = normalizeFloorPlanSourceMediaUrls([floorPlanUrl, birdseyeUrl]);
    if (!validSources.length) return setMessage("請先上傳平面圖（JPG／PNG／PDF）或生成鳥瞰圖。");
    if (!isAuthenticated) {
      try { requireBusinessPlan("指定視角空間生成"); } catch (error) { return setMessage(error.message); }
    }
    setBusy("room");
    const primarySource = birdseyeUrl || floorPlanUrl || null;
    try { const prompt = `${style}住宅單空間室內概念參考圖，相機位於平面圖 ${cameraPoint.x}%,${cameraPoint.y}%，朝向${direction}度，水平視角${fov}度。`; const result = await generateUnified({ prompt, outputType: "floorplan_room_view", purpose: "stylematch_floorplan_room_view", sourceMediaUrls: validSources, operation: { camera_point: cameraPoint, direction, fov, style } }); const payment = await saveGeneratedRevision(result, "floorplan_room_view", prompt, POINT_COSTS.room, { source_image_url: primarySource, viewpoint: { camera_point: cameraPoint, direction, fov } }); const nextWallet = isAuthenticated ? await refreshPoints() : null; const nextBal = isAuthenticated ? (nextWallet?.wallet?.balance ?? pointsBalance) : payment.balance; setRoomUrl(result.url); setMessage(`指定視角空間圖已生成，目前可用點數 ${nextBal} 點。`); } catch (error) { setMessage(error.message); } finally { setBusy(""); if (isAuthenticated) refreshPoints(); }
  };

  const featureUnlocked = isAuthenticated || isBusinessPlan(planId);
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header><Badge variant="outline">平面圖驅動空間提案引擎</Badge><h1 className="mt-3 flex items-center gap-2 text-3xl font-bold"><Layers3 className="h-7 w-7" />平面圖 AI 視覺化</h1><p className="mt-2 text-stone-600">解析平面圖、優先生成 1:1 對齊的正俯視彩平圖驗證格局，也可切換 3D 鳥瞰剖視圖、遮罩區域重繪與指定視角透視圖。</p></header>
      <Alert><AlertDescription>本工具輸出為 AI 概念提案，不是施工圖或精準 3D 模型；尺寸、樑位與可施工性仍須由專業人員確認。</AlertDescription></Alert>
      <div className="flex flex-wrap items-center gap-3 border border-stone-200 bg-white p-4 text-sm"><Badge className={featureUnlocked ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100" : "bg-stone-200 text-stone-700 hover:bg-stone-200"}>{isAuthenticated ? `已登入點數：${pointsBalance} 點` : isBusinessPlan(planId) ? "商業方案已啟用" : "需登入或升級方案"}</Badge><span className="text-stone-600"><Coins className="mr-1 inline h-4 w-4" />正俯視彩平圖／鳥瞰 {img2imgCost} 點／局部重繪 {img2imgCost} 點／指定視角 {img2imgCost} 點</span>{!featureUnlocked && <IconTooltipButton asChild size="icon" variant="outline" label="查看點數與方案"><Link to={createPageUrl("PricingPlans")}><Crown className="h-4 w-4" /></Link></IconTooltipButton>}</div>
      <label className="block max-w-xl text-sm font-medium">專案<select className="mt-2 h-10 w-full rounded-md border border-stone-300 bg-white px-3" value={projectId} disabled={Boolean(busy)} onChange={(event) => selectProject(event.target.value)}><option value="">請選擇專案</option>{projects.map((project) => <option key={project.project_id} value={project.project_id}>{project.case_code} - {project.project_name || project.name || "未命名專案"}</option>)}</select></label>

      {projectId && !project && <Alert><AlertDescription>找不到指定專案，請重新選擇專案。</AlertDescription></Alert>}
      <label className="block max-w-xl text-sm font-medium">專案已存平面圖
        <select className="mt-2 h-10 w-full rounded-md border border-stone-300 bg-white px-3" disabled={Boolean(busy) || !savedFloorPlans.length} value={savedFloorPlans.includes(floorPlanUrl) ? floorPlanUrl : ""} onChange={(event) => { setFloorPlanUrl(event.target.value); setBirdseyeUrl(""); setRoomUrl(""); clearMask(); }}>
          <option value="" disabled>{savedFloorPlans.length ? "選擇平面圖" : "尚無已存平面圖"}</option>
          {savedFloorPlans.map((url, index) => <option key={url} value={url}>平面圖 {index + 1}{isPdfMediaUrl(url) ? " (PDF)" : ""}</option>)}
        </select>
      </label>
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5"><TabsList className="h-auto flex-wrap justify-start"><TabsTrigger value="upload">1 上傳與分析</TabsTrigger><TabsTrigger value="birdseye">2 彩平圖／鳥瞰與局部重繪</TabsTrigger><TabsTrigger value="camera">3 指定視角（室內空間透視圖）</TabsTrigger></TabsList>
        <TabsContent value="upload"><div className="grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
          <Card className="rounded-md"><CardHeader><CardTitle>平面圖來源</CardTitle></CardHeader><CardContent><label className="grid min-h-80 cursor-pointer place-items-center overflow-hidden border border-dashed border-stone-300 bg-stone-100">{floorPlanUrl ? (floorPlanIsPdf ? <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-stone-700" role="img" aria-label="PDF 平面圖預覽"><FileText className="h-12 w-12 text-rose-600" /><span className="rounded bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">已載入 PDF 平面圖</span><span className="max-w-sm text-xs leading-relaxed text-stone-600">生成「正俯視彩平圖（1:1 對齊）」或「3D 鳥瞰剖視圖」時自動取第 1 頁轉圖；亦可於下方「解析已上傳平面圖」進行結構化空間解析。點擊此區可更換檔案。</span></div> : <img src={floorPlanUrl} alt="上傳的平面圖" className="max-h-[520px] w-full object-contain" />) : <span className="text-center text-sm text-stone-600"><Upload className="mx-auto mb-2 h-7 w-7" />支援上傳 JPG / PNG / PDF 平面圖（PDF 自動取第 1 頁轉圖），優先生成 1:1 對齊之正俯視彩平圖（10 點／次）</span>}<input className="sr-only" type="file" accept="image/*,application/pdf,.pdf" onChange={uploadFloorPlan} /></label></CardContent></Card>
          <Card className="rounded-md"><CardHeader><CardTitle>可選校正資料</CardTitle></CardHeader><CardContent className="space-y-4"><label className="text-sm font-medium">室內坪數<Input className="mt-2" value={area} onChange={(e) => setArea(e.target.value)} /></label><label className="text-sm font-medium">比例尺<Input className="mt-2" placeholder="例如 1:50" value={scale} onChange={(e) => setScale(e.target.value)} /></label><label className="text-sm font-medium">天花完成面 FH（cm）<Input className="mt-2" type="number" value={height} onChange={(e) => setHeight(e.target.value)} /></label><label className="text-sm font-medium">樑位 BH／UBH 與其他備註<Textarea className="mt-2" value={beamNotes} onChange={(e) => setBeamNotes(e.target.value)} /></label><Button className="w-full" disabled={!floorPlanUrl || busy === "upload"} onClick={() => setMessage("平面圖分析草稿已建立；請至下一步優先生成「正俯視彩平圖（1:1 對齊）」。")}>建立分析草稿</Button></CardContent></Card>
        </div></TabsContent>
        <TabsContent value="birdseye"><div className="grid gap-5 lg:grid-cols-[1fr_330px]">
          <Card className="rounded-md"><CardHeader><CardTitle>{renderMode === "floorplan_birdseye" ? "3D 鳥瞰剖視圖與遮罩" : "正俯視彩平圖（1:1 對齊）與遮罩"}</CardTitle></CardHeader><CardContent>{birdseyeUrl ? <div className="relative aspect-[4/3] overflow-hidden bg-stone-100"><img src={birdseyeUrl} alt={renderMode === "floorplan_birdseye" ? "全屋 3D 鳥瞰剖視圖" : "正俯視彩平圖（1:1 對齊平面圖）"} className="h-full w-full object-contain" /><canvas ref={canvasRef} width="960" height="720" className="absolute inset-0 h-full w-full cursor-crosshair touch-none" onPointerDown={startMask} onPointerMove={drawMask} onPointerUp={stopMask} onPointerLeave={stopMask} /></div> : <div className="grid aspect-[4/3] place-items-center bg-stone-100 text-stone-500"><ImagePlus className="mb-2 h-8 w-8" />尚未生成彩視圖（預設優先生成正俯視彩平圖以驗證 1:1 對齊）</div>}</CardContent></Card>
          <Card className="rounded-md"><CardHeader><CardTitle>生成與局部修正</CardTitle></CardHeader><CardContent className="space-y-4"><label className="block text-sm font-medium">彩視圖模式<select aria-label="彩視圖模式" className="mt-2 h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm" value={renderMode} disabled={Boolean(busy)} onChange={(e) => { const next = e.target.value; setRenderMode(next); if (next === "floorplan_room_view") setActiveTab("camera"); }}>{FLOORPLAN_RENDER_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}</select><p className="mt-1.5 text-xs leading-relaxed text-stone-500">{selectedRenderModeMeta.description}</p></label><label className="block text-sm font-medium">設計風格<Input className="mt-2" value={style} onChange={(e) => setStyle(e.target.value)} /></label><IconTooltipButton variant="default" size="icon" className="w-full" onClick={generateBirdseye} disabled={busy === "birdseye" || !featureUnlocked || !projectId} label={`生成${renderMode === "floorplan_birdseye" ? " 3D 鳥瞰剖視圖" : renderMode === "floorplan_room_view" ? "室內空間透視圖" : "正俯視彩平圖（1:1）"}（${POINT_COSTS.topdown} 點）`} icon={busy === "birdseye" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />} /><div className="border-t pt-4"><div className="flex items-center justify-between"><span className="text-sm font-medium">遮罩區域重繪</span><IconTooltipButton variant="ghost" size="icon" className="h-8 w-8" onClick={clearMask} label="清除" icon={<Eraser className="h-4 w-4" />} /></div><Textarea className="mt-2" placeholder="例如：將圈選區域改為開放式中島廚房" value={redrawInstruction} onChange={(e) => setRedrawInstruction(e.target.value)} /><Button variant="outline" className="mt-3 w-full" onClick={redrawRegion} disabled={busy === "redraw" || !featureUnlocked || !projectId}>局部重繪（{POINT_COSTS.redraw} 點）</Button></div></CardContent></Card>
        </div></TabsContent>
        <TabsContent value="camera"><div className="grid gap-5 lg:grid-cols-[1fr_350px]">
          <Card className="rounded-md"><CardHeader><CardTitle>相機位置</CardTitle></CardHeader><CardContent><button type="button" onClick={setCamera} className="relative block aspect-[4/3] w-full overflow-hidden bg-stone-100 text-left">{floorPlanUrl ? (floorPlanIsPdf ? <span className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-stone-600"><FileText className="h-10 w-10 text-rose-600" /><span className="text-sm font-medium text-stone-800">目前載入為 PDF 平面圖</span><span className="text-xs">PDF 會自動取第 1 頁轉圖作為視角生成底圖；相機位置以平面圖比例座標估算。</span></span> : <img src={floorPlanUrl} alt="選擇相機位置的平面圖" className="h-full w-full object-contain" />) : <span className="grid h-full place-items-center text-stone-500">請先上傳平面圖</span>}<span className="absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-red-600 text-white shadow" style={{ left: `${cameraPoint.x}%`, top: `${cameraPoint.y}%` }}><Camera className="h-4 w-4" /></span></button>{roomUrl && <img src={roomUrl} alt="指定視角空間參考圖" className="mt-4 aspect-video w-full object-cover" />}</CardContent></Card>
          <Card className="rounded-md"><CardHeader><CardTitle>視角設定</CardTitle></CardHeader><CardContent className="space-y-5"><label className="block text-sm font-medium">朝向 {direction}°<input className="mt-2 w-full accent-amber-500" type="range" min="0" max="359" value={direction} onChange={(e) => setDirection(Number(e.target.value))} /></label><label className="block text-sm font-medium">水平 FOV {fov}°<input className="mt-2 w-full accent-amber-500" type="range" min="35" max="90" value={fov} onChange={(e) => setFov(Number(e.target.value))} /></label><p className="text-xs leading-5 text-stone-500">在左側平面圖點選相機位置；60° 為預設參考視角。</p><IconTooltipButton variant="default" size="icon" className="w-full" onClick={generateRoom} disabled={!floorPlanUrl || busy === "room" || !featureUnlocked || !projectId} label={`生成空間參考圖（${POINT_COSTS.room} 點）`} icon={busy === "room" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} /></CardContent></Card>
        </div></TabsContent>
      </Tabs>
      <RecentRevisionLauncher projects={projects} workflow="FloorPlanVisualizer" disabled={Boolean(busy)} />
      <StructuredSpacePanel projectId={projectId} project={project} floorPlanUrl={floorPlanUrl} />
      {message && <Alert><AlertDescription>{message}</AlertDescription></Alert>}
    </div>
  );
}
