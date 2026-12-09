import React, { useEffect, useRef, useState } from "react";
import { Camera, Download, Loader2, Save, Upload, Wand2 } from "lucide-react";
import { useBlocker, useSearchParams } from "react-router-dom";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UploadFile } from "@/lib/localAdapters";
import { aiTaskHeaders, createAndWaitForImageTask } from "@/lib/aiImageTasks";
import { API_ORIGIN } from "@/lib/deploymentConfig";
import { localStore } from "@/lib/localStore";
import AccountPointBalance from "@/components/AccountPointBalance";
import { isPdfFloorPlan, projectFloorPlans } from "@/lib/projectFloorPlans";
import { markedBirdseye, MAX_FLOORPLAN_VIEWS, CAMERA_FOV_OPTIONS } from "@/lib/floorplanCamera";
import { createGeminiRasterMask, createMaterialMask } from "@/lib/floorplanMaterialMask";
import FloorplanCameraCanvas from "@/components/floorplan/FloorplanCameraCanvas";
import FloorplanMaterialEditor from "@/components/floorplan/FloorplanMaterialEditor";
import FloorplanGeometryTrace from "@/components/floorplan/FloorplanGeometryTrace";
import WorkflowProjectPicker from "@/components/ai/WorkflowProjectPicker";

const COST = 10;
const FRAME = { width: 1024, height: 768 };
import { STYLE_CATALOG } from "@/data/styleCatalog";
import { floorplanReportDraft } from "@/lib/floorplanReportDraft";
const finish = "neutral"; // Geometry preview uses neutral surfaces, independent of AI styling.

export default function FloorPlanVisualizer() {
  const [params, setParams] = useSearchParams();
  const [projects, setProjects] = useState(() => localStore.getAll().projects || []);
  const [projectId, setProjectId] = useState(params.get("project") || "");
  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  const [source, setSource] = useState(() => projectFloorPlans(projects.find(p => p.project_id === projectId))[0] || "");

  const [style, setStyle] = useState(STYLE_CATALOG[0].name);
  const [customStyle, setCustomStyle] = useState("");
  const designStyle = style === "custom" ? customStyle.trim() || STYLE_CATALOG[0].name : style;
  const [step, setStep] = useState("upload");
  const [provider, setProvider] = useState("checking");
  const [birdseye, setBirdseye] = useState("");
  const [structure, setStructure] = useState(null);
  const [candidates, setCandidates] = useState(null);
  const [tracing, setTracing] = useState(false);

  const [confirmed, setConfirmed] = useState(false);
  const [birdReview,setBirdReview] = useState(null);
  const [renderedStyle,setRenderedStyle] = useState("");
  const changingStyle=Boolean(confirmed && !structure && renderedStyle && renderedStyle!==designStyle);
  const [views, setViews] = useState([]);
  const [results, setResults] = useState({});

  const [revisions, setRevisions] = useState([]);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [saved, setSaved] = useState(null);
  const cameraImage = useRef(null);
  const [resumedCameraSet,setResumedCameraSet]=useState(false);
  async function openCameraSet(event){
    const file=event.target.files?.[0]; event.target.value="";
    if(!file || locked)return;
    if((source||birdseye) && !window.confirm("開啟鏡位檔將取代目前未儲存的畫面。是否繼續？"))return;
    setBusy("camera-set");
    try{
      if(file.size>20*1024*1024)throw Error();
      const pack=JSON.parse(await file.text());
      if(pack.format!=="stylematch-confirmed-cameras-v1" || ![pack.bird,pack.source].every(s=>typeof s==="string" && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(s))
        || typeof pack.style!=="string" || !pack.style.trim() || pack.style.length>80
        || !Array.isArray(pack.views) || !pack.views.length || pack.views.length>MAX_FLOORPLAN_VIEWS
        || !pack.views.every(v=>v && [v.x,v.y].every(n=>Number.isFinite(n)&&n>=0&&n<=100) && Number.isFinite(v.direction)&&v.direction>=0&&v.direction<360 && CAMERA_FOV_OPTIONS.includes(v.fov)))throw Error();
      await Promise.all([pack.source,pack.bird].map(async src=>{const im=new Image();im.src=src;await im.decode();}));
      reset(pack.source);setProjectId("");setParams({},{replace:true});
      setStyle(STYLE_CATALOG.some(s=>s.name===pack.style)?pack.style:"custom");setCustomStyle(pack.style);
      setRenderedStyle(pack.style);setBirdseye(pack.bird);setConfirmed(true);setResumedCameraSet(true);
      setViews(pack.views.map(({x,y,direction,fov})=>({x,y,direction,fov,id:crypto.randomUUID()})));setStep("camera");
    }catch{setError("無法開啟鏡位檔，請確認內含原圖、已確認鳥瞰圖及支援的鏡位視野。");}
    finally{setBusy("");}
  }

  const locked = Boolean(busy || pending || birdReview);
  const available = provider === "ready" && !locked && !saved;
  const unfinished = !saved && Boolean(locked || birdseye || views.length || (source && (!projectId || step !== "upload" || source !== projectFloorPlans(projects.find(p => p.project_id === projectId))[0])));
  const leave = useBlocker(({currentLocation,nextLocation}) => unfinished && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!unfinished) return;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unfinished]);

  useEffect(() => {
    const abort = new AbortController();
    fetch(`${API_ORIGIN}/api/v1/ai/health`, { signal: abort.signal })
      .then(response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(data => setProvider(data.cloud_image?.bird_layout_contract !== "floorplan-bird-prototype-manual-v1" ? "old" : data.cloud_image.configured ? "ready" : "not-configured"))
      .catch(() => { if (!abort.signal.aborted) setProvider("offline"); });
    return () => abort.abort();
  }, []);

  function reset(nextSource) {
    setResumedCameraSet(false);
    setDraftId(crypto.randomUUID());
    setSource(nextSource);


    setBirdseye("");
    setBirdReview(null); setRenderedStyle("");
    setStructure(null);
    setCandidates(null);
    setTracing(false);

    setConfirmed(false);
    setViews([]);
    setResults({});

    setRevisions([]);
    setSaved(null);
    setName("");
    setStep("upload");
    setMessage("");
    setError("");
  }

  function changeProject(id) {
    if (locked) return;
    if (revisions.length && !saved && !window.confirm("目前成果尚未儲存；切換後已使用的點數不會退回。確定繼續？")) return;
    setProjectId(id);
    setParams(id ? { project: id } : {}, { replace: true });
    reset(projectFloorPlans(projects.find(p => p.project_id === id))[0] || "");
  }

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || locked) return;
    if (revisions.length && !saved && !window.confirm("更換原圖會清除未儲存成果。確定繼續？")) return;
    setBusy("upload");
    try {
      if (!/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(file.type) || file.size > 10 * 1024 * 1024) throw new Error("請選擇 10 MB 以內的 PDF、JPG、PNG 或 WebP。");
      const data = await UploadFile({ file });
      reset(data.file_url, file.name);
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  async function charge(result) {
    const parent = revisions.find(item => item.image_url === result.source);
    const receipt = await localStore.commitGeneratedRevision(draftId, {
      image_url: result.image, image_role: result.role, source_image_url: result.source, prompt: result.prompt,
      source_task_id: result.task.ai_task_id, task_status: result.task.status,
      workflow_version: result.task.workflow_version, generation_source: "google_gemini_image",
      authoritative: false, viewpoint: result.view, parent_asset_id: parent?.revision_id || null,
      ...(result.role === "floorplan_region_redraw" && { protected_pixels_changed: 0, preview_encoding: "png" }),
    }, { type: result.role, cost: COST, detail: result.role, idempotencyKey: `${result.role}-${draftId}-${result.task.ai_task_id}` },
    { floorplanDraft: { project_id: draftId, reference_revisions: revisions } });
    setRevisions(items => [receipt.revision, ...items.filter(item => item.revision_id !== receipt.revision.revision_id)]);
    if (result.view) {
      setResults(items => ({ ...items, [result.view.id]: result.image }));
      setStep("camera");
    } else {
      setBirdseye(result.image);
      if (result.role === "floorplan_birdseye") {setStructure(null);setRenderedStyle(result.style);}


      setViews([]);
      setConfirmed(result.role === "floorplan_birdseye");
      if (result.role === "floorplan_region_redraw") setConfirmed(false);

      setResults({});
      setStep("birdseye");
    }
    setPending(null);
    setMessage(`圖片已生成，餘額 ${receipt.balance} 點。`);
  }

  async function retry() {
    if (busy || !pending) return;
    setBusy("charge");
    setError("");
    try { await charge(pending); } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  async function generate(request) {
    if (!available) return false;
    setBusy(request.role);
    setError("");
    setMessage("");
    try {
      const balance = await localStore.availablePoints();
      if (balance < COST) throw new Error(`帳號錢包餘額 ${balance} 點，本次需要 ${COST} 點。`);
      const { references, composite, width, height, constraints = "" } = await request.prepare();
      const prompt = [request.prompt,constraints].filter(Boolean).join("\n");
      const result = await createAndWaitForImageTask({
        project: { project_id: draftId }, outputType: request.role, purpose: "floorplan_gemini_prototype",
        provider: "google_gemini", prompt, sourceMediaUrls: references, width, height,
        operation: { floorplan_gemini_consent: true, viewpoint: request.view },
      });
      if (result.task.provider_id !== "google_gemini") throw new Error("生圖來源不符，未套用也未扣點。");
      const completed = { ...request, prompt, task: result.task, ...await composite(result.url) };
      if(request.role==="floorplan_birdseye"){
        if(result.task.workflow_version!=="floorplan-bird-prototype-manual-v1")throw new Error("後端尚未切換為原型鳥瞰，未扣點。");
        setBirdReview(completed);setMessage("請比對原平面圖與鳥瞰圖。確認使用才扣點。");return true;
      }
      setPending(completed);
      await charge(completed);
      return true;
    } catch (err) { setError(err.message.replace(/(?:Google\s+)?Gemini/gi, "生圖服務")); return false; }
    finally { setBusy(""); }
  }

  function generateBirdseye() {
    return generate({
      role: "floorplan_birdseye", source, style:designStyle,
      prompt: `Transform this 2D architectural floor plan into a precise, high-quality 3D rendered top-down view. COMPLETELY REMOVE all text, Chinese characters, numbers, dimension markings, labels, and symbols. Maintain exact wall positions, openings, and room proportions. Apply realistic materials (concrete walls, tile/wood flooring) and lighting. Generate a clean, professional architectural visualization. Interior style: ${designStyle}.`,
      prepare: async () => {
        let size = FRAME;
        if (!isPdfFloorPlan(source)) {
          const img = new Image(); img.src = source; await img.decode();
          size = { width: img.naturalWidth, height: img.naturalHeight };
        }
        return { ...size, references: [source], composite: image => ({ image }) };
      },
    });
  }

  async function geometryPreview(cameraSemantic = false) {
    const response = await fetch(`${API_ORIGIN}/api/v1/stylematch/floorplan/geometry-preview`, {
      method: "POST", headers: aiTaskHeaders({ purpose: "floorplan_geometry_preview", idempotencyKey: crypto.randomUUID() }), body: JSON.stringify({ source, camera_semantic:cameraSemantic }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(response.status === 404 ? "請重啟新版 API 後再解析平面圖。" : data.message || "本機平面圖解析失敗。");
    return data;
  }

  async function displayGeometry(data) {
    const { buildFloorplanModel, renderFloorplanModel } = await import("@/lib/floorplanModel");
    const model = buildFloorplanModel(data);
    if (model.openingStatus.some(opening => !opening.mapped)) throw new Error("有門窗未對齊牆線。請在手動校正中修正，未扣點。");
    setBirdseye(renderFloorplanModel(model, { ...FRAME, type: "birdseye", finish }));
    setStructure({ model, rooms: data.rooms.length, walls: data.walls.length, openings: data.openings.length });
    setTracing(false);
  }

  async function buildBirdseye() {
    if (!source || locked || saved || confirmed || structure) return;
    setBusy("geometry");
    setError("");
    try {
      const data = await geometryPreview();
      setCandidates(data);
      try {
        if (!data.rooms?.some(room => room.polygon?.length >= 3 && room.confidence > 0.42) || !data.walls?.length) {
          throw new Error("無法可靠辨識空間或牆線。請對照原圖手動校正，再建立 3D 鳥瞰。");
        }
        await displayGeometry(data);
      } catch (err) {
        setTracing(true);
        setError(err.message);
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  async function renderTracedGeometry(data) {
    if (locked || confirmed || saved) return;
    setBusy("geometry");
    setError("");
    try { await displayGeometry(data); }
    catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  function redraw(brush, instruction, texture) {
    const base = birdseye;
    return generate({
      role: "floorplan_region_redraw", source: base,
      prompt: `Edit image 1, ${structure ? "the latest overhead render" : "a square detail from the latest overhead render, not a whole new floor plan"}. Image 2 marks the editable region: ${structure ? "white is editable and black is protected" : "it is the SAME image with red paint on the exact surfaces to replace. Place the requested object directly UNDER the red paint at its widest part, not elsewhere in the room. Remove any marked divider when requested. All unpainted pixels will be discarded from your output and restored from image 1; changes there will be invisible"}. Return the exact same framing, scale and orientation as image 1. Carry out the requested object addition, removal or finish change inside the selection. Do not draw brush marks or move structural walls. Instruction: ${instruction}.${texture === "keep" ? "" : " Requested finish: " + texture + "."}`,
      prepare: async () => {
        if (!structure) {
          const edit = await createGeminiRasterMask(base, brush);
          return { references: [edit.reference, edit.markedReference], width: edit.width, height: edit.height,
            composite: async url => ({ image: await edit.composite(url) }) };
        }
        const { renderFloorplanModel } = await import("@/lib/floorplanModel");
        const surfaceMap = renderFloorplanModel(structure.model, { ...FRAME, type: "birdseye", surfaceMap: true });
        const edit = await createMaterialMask(base, surfaceMap, brush, texture, { floorOnly: true });
        return { references: [base, edit.mask], composite: edit.composite, width: brush.width, height: brush.height };
      },
    });
  }

  function generateView(view) {
    if (!confirmed || structure || !birdseye || !cameraImage.current) return;
    const compass=["north","northeast","east","southeast","south","southwest","west","northwest"][Math.round(view.direction/45)%8];
    const marker={...view,index:views.findIndex(v=>v.id===view.id)+1};
    return generate({
      role:"floorplan_room_view", source:birdseye,
      view:{ ...marker, design_style:designStyle, coordinate_space:"confirmed_birdseye" },
      prompt:`Generate a FIRST-PERSON VIEW interior photograph from viewpoint ${marker.index}. The camera is placed at the red circle and pointing strictly in the direction indicated by the red fan-shaped FOV cone (facing towards ${compass}, ${view.direction} degrees clockwise from the image top). This image MUST be captured at HUMAN EYE LEVEL (1.6m high) looking straight into the space within that ${view.fov}-degree horizontal FOV cone. Show the exact room walls, furniture, floor, and decor visible in that cone. Interior Style: ${designStyle}. CRITICAL: This is a ground-level eye-level perspective, NEVER an overhead or aerial view. Omit the red markings from the photograph.`,
      prepare:async()=>({...FRAME,references:[markedBirdseye(cameraImage.current,marker)],composite:image=>({image})}),
    });
  }

  async function save(event) {
    event.preventDefault();
    if (locked || saved || !confirmed || !name.trim() || !birdseye) return;
    setBusy("save");
    try {
      const now = new Date().toISOString();
      const preview = (image_url, image_role, viewpoint) => ({
        revision_id: crypto.randomUUID(), project_id: draftId, image_url, image_role, viewpoint,
        generation_source: "local_3d_preview", authoritative: false, created_at: now, status: "draft",
      });
      const selectedImages = new Set([birdseye, ...views.map(view => results[view.id]).filter(Boolean)]);
      const assets = [...(structure ? [preview(birdseye, "floorplan_birdseye")] : resumedCameraSet && !revisions.some(r=>r.image_url===birdseye) ? [{...preview(birdseye,"floorplan_birdseye"),generation_source:"imported_confirmed_birdseye"}] : []),
        ...revisions.filter(item => selectedImages.has(item.image_url) && !item.viewpoint),
        ...views.flatMap(view => revisions.filter(item => item.viewpoint?.id === view.id && item.image_url === results[view.id]))];
      await floorplanReportDraft({ id:draftId, filename:name.trim(), defaultTheme:designStyle, finish, birdseye,
        views:views.filter(v=>results[v.id]).map(v=>({...v,image:results[v.id]})) }, draftId);
      const compact = await Promise.all(assets.map(async asset=>{
        const img=new Image(); img.src=asset.image_url; await img.decode();
        const ratio=Math.min(1,800/Math.max(img.naturalWidth,img.naturalHeight));
        const canvas=document.createElement("canvas");canvas.width=Math.round(img.naturalWidth*ratio);canvas.height=Math.round(img.naturalHeight*ratio);
        canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
        return {...asset,image_url:canvas.toDataURL("image/jpeg",.82),source_image_url:undefined,preview_encoding:"jpeg",full_size_workspace_id:draftId};
      }));
      const record = await localStore.saveFloorplanWorkspace({ id: draftId, name, floorPlanUrl: source, revisions: compact });
      setSaved(record);
      setProjects(localStore.getAll().projects || []);
      setProjectId(record.project_id);
      setParams({ project: record.project_id }, { replace: true });
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  const original = source && (isPdfFloorPlan(source)
    ? <iframe title="原始 PDF 平面圖" src={source + "#page=1&toolbar=0"} className="min-h-80 w-full border-0" />
    : <img src={source} alt="原始平面圖" className="mx-auto max-h-[58vh] max-w-full object-contain" />);

  return <main className="mx-auto max-w-7xl space-y-5 px-4 py-8 sm:px-6 lg:px-8">
    <AlertDialog open={leave.state === "blocked"} onOpenChange={open => { if (!open && leave.state === "blocked") leave.reset(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>要結束這次平面圖工作嗎？</AlertDialogTitle>
          <AlertDialogDescription>離開後，尚未儲存的平面圖、鏡位與成果不會保留。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>留下繼續編輯</AlertDialogCancel>
          <AlertDialogAction onClick={event => { event.preventDefault(); leave.proceed(); }}>結束工作並離開</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <h1 className="text-3xl font-bold">平面圖 AI 視覺化</h1>
    <WorkflowProjectPicker projects={projects} value={projectId} onSelect={changeProject} onNew={() => changeProject("")} disabled={locked} />
    {step!=="birdseye" && ["localhost","127.0.0.1","[::1]"].includes(window.location.hostname) && <label className="inline-flex cursor-pointer items-center gap-2 text-sm underline focus-within:ring-2">
      <Upload className="h-4 w-4"/>開啟已存鏡位檔<input aria-label="開啟已存鏡位檔" className="sr-only" type="file" accept=".json" disabled={locked} onChange={openCameraSet}/>
    </label>}
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    <AccountPointBalance />
    {busy && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />處理中…</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {pending && <Button type="button" variant="outline" onClick={retry} disabled={Boolean(busy)}>重試扣點，不重新生成</Button>}
    <Tabs value={step} onValueChange={setStep} className="space-y-4">
      <TabsList className="h-auto flex-wrap justify-start">
        <TabsTrigger value="upload" disabled={locked}>1 上傳平面圖</TabsTrigger>
        <TabsTrigger value="birdseye" disabled={locked || !source}>2 鳥瞰與重繪</TabsTrigger>
        <TabsTrigger value="camera" disabled={locked || !confirmed || changingStyle}>3 指定視角</TabsTrigger>
      </TabsList>
      <TabsContent value="upload" className="space-y-4">
        <div className="mx-auto max-w-3xl space-y-3 text-center">
        <div className="grid min-h-52 place-items-center overflow-hidden rounded-md border-2 border-dashed bg-stone-50 p-3">
          {original || <div className="space-y-2 text-stone-600"><Upload className="mx-auto h-9 w-9" /><p>上傳平面圖</p><p className="text-sm">PDF、JPG、PNG 或 WebP · 上限 10 MB</p></div>}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm focus-within:ring-2">
          <Upload className="h-4 w-4" />{source ? "更換平面圖" : "選擇平面圖檔案"}
          <input className="sr-only" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf" onChange={upload} disabled={locked} />
        </label>
        </div>
        <div><Button type="button" onClick={() => setStep("birdseye")} disabled={!source || locked}>下一步</Button></div>
      </TabsContent>
      <TabsContent value="birdseye" className="space-y-4">
        {provider !== "ready" && <p role="status">{provider === "checking" ? "正在連線…" : "寫實生圖暫時無法使用，仍可進行本機格局校正。"}</p>}
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-0 grow basis-56 text-sm">設計風格
            <select className="mt-1 block h-10 w-full rounded-md border bg-white px-3" value={style}
              onChange={event => setStyle(event.target.value)} disabled={locked || Boolean(birdseye && !confirmed) || Boolean(saved)}>
              {STYLE_CATALOG.map(item => <option key={item.id} value={item.name}>{item.name}</option>)}
              <option value="custom">自訂風格</option>
            </select>
          </label>
          {style === "custom" && <label className="block min-w-0 grow basis-56 text-sm">自訂風格名稱
            <Input className="mt-1" value={customStyle} maxLength={80} placeholder={STYLE_CATALOG[0].name}
              onChange={event => setCustomStyle(event.target.value)} disabled={locked || Boolean(birdseye && !confirmed) || Boolean(saved)} />
          </label>}
          <Button type="button" disabled={!available || !source || Boolean(birdseye && !changingStyle) || tracing} onClick={generateBirdseye}><Wand2 className="mr-2 h-4 w-4" />{changingStyle?"從原平面圖生成新風格":"生成寫實鳥瞰"}（確認使用 10 點）</Button>
          <Button type="button" variant="outline" disabled={!source || Boolean(birdseye) || locked || Boolean(saved)} onClick={buildBirdseye}>校正格局</Button>
          {candidates && !confirmed && !tracing && <Button type="button" variant="outline" disabled={locked} onClick={() => {
            setBirdseye(""); setStructure(null); setTracing(true); setError("");
          }}>手動校正格局</Button>}
        </div>
        {candidates && (candidates.raster || !isPdfFloorPlan(source)) && <div hidden={!tracing}>
          <FloorplanGeometryTrace source={candidates.raster || source} candidates={candidates} disabled={locked} onRender={renderTracedGeometry} />
        </div>}
        {confirmed && structure && <p className="text-sm">本機校正模式僅支援地板材質重繪。</p>}
        {!tracing && <div className="grid gap-4 lg:grid-cols-2">
          <section className="min-w-0"><h2 className="mb-2 font-semibold">原始平面圖</h2>{original}</section>
          <section className="min-w-0"><h2 className="mb-2 font-semibold">{structure ? "本機 3D 鳥瞰" : "寫實鳥瞰"}</h2>
            {birdReview ? <img src={birdReview.image} alt="待確認鳥瞰" className="mx-auto max-h-[65vh] max-w-full object-contain" /> : birdseye ? ((!structure || confirmed) ? <FloorplanMaterialEditor image={birdseye} alt="本機 3D 鳥瞰圖" floorOnly={Boolean(structure)} disabled={!available || changingStyle} onApply={redraw} cost={COST} />
              : <img src={birdseye} alt="本機 3D 鳥瞰圖" className="mx-auto max-h-[58vh] max-w-full object-contain" />)
              : <p className="border border-dashed p-4 text-sm text-stone-600">尚未建立 3D 鳥瞰。</p>}
          </section>
        </div>}
        {birdReview && <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={Boolean(busy)} onClick={async()=>{const item=birdReview;setBusy("charge");setBirdReview(null);setPending(item);try{await charge(item);}catch(err){setError(err.message);}finally{setBusy("");}}}>格局正確，確認使用（10 點）</Button>
          <Button variant="outline" type="button" onClick={()=>{setBirdReview(null);setMessage("已捨棄候選鳥瞰，未扣點。");}}>格局不符，捨棄（不扣點）</Button>
        </div>}
        {birdseye && !birdReview && <div className="space-y-2">
          <p className="text-sm text-stone-700">{structure && `辨識候選：${structure.rooms} 處空間、${structure.walls} 條牆線、${structure.openings} 處開口。`}請對照原圖核對外框、方向、門窗、廚衛與家具位置。</p>
          <div className="flex flex-wrap gap-2">
            {structure ? <Button type="button" disabled={!available} onClick={generateBirdseye}>從原圖生成寫實鳥瞰（10 點）</Button> :
              <Button type="button" disabled={locked || changingStyle} onClick={() => { if (confirmed) setStep("camera"); else { setConfirmed(true); setError(""); } }}>{confirmed ? "下一步：指定視角" : "格局與原圖一致，確認使用"}</Button>}
            {!confirmed && <Button type="button" variant="outline" disabled={locked} onClick={() => {
              setStructure(null); setBirdseye(""); setViews([]); setResults({});  setTracing(Boolean(structure && candidates)); setMessage(""); setError("已捨棄目前預覽，可重新生成或校正格局。");
            }}>格局不符，捨棄</Button>}
          </div>
        </div>}
      </TabsContent>
      <TabsContent value="camera" className="space-y-4">
        <p className="text-sm">渲染設計風格：{designStyle}</p>
        {birdseye && <div className="mx-auto max-w-3xl">
          <h2 className="mb-2 font-semibold">相機位置與水平視野</h2>
          <p className="mb-3 text-sm text-stone-600">在已確認的鳥瞰圖上按住相機起點，拖向正前方。扇形兩側是取景邊界，可在各鏡位調整廣角。</p>
          <FloorplanCameraCanvas src={birdseye} imageRef={cameraImage} views={views} disabled={locked || Boolean(saved)}
            onAdd={view => {const next={...view,id:crypto.randomUUID()};setViews(items=>items.length>=MAX_FLOORPLAN_VIEWS?items:[...items,next]);}} />
        </div>}
        <div className="grid gap-4 sm:grid-cols-2">
          {views.map((view, i) => <section className="min-w-0 space-y-2 border-t pt-3" key={view.id}>
            <div className="flex flex-wrap items-center justify-between gap-2"><span>視角 {i + 1} · 朝向 {view.direction}°</span>
              <label className="flex items-center gap-2 text-sm">水平視野<select aria-label={`視角 ${i+1} 水平視野`} className="rounded border bg-white px-2 py-1" value={view.fov} disabled={locked || Boolean(saved) || Boolean(results[view.id])} onChange={e=>{const fov=Number(e.target.value);setViews(items=>items.map(v=>v.id===view.id?{...v,fov}:v));}}>
                {CAMERA_FOV_OPTIONS.map(fov=><option key={fov} value={fov}>{fov}° · {fov===60?"標準":fov===90?"廣角":"超廣角"}</option>)}
              </select></label>
              <Button type="button" variant="ghost" size="sm" disabled={locked || Boolean(saved)} onClick={() => setViews(items => items.filter(item => item.id !== view.id))}>移除</Button></div>
            <Button type="button" disabled={!available || Boolean(structure)} onClick={() => generateView(view)}><Camera className="mr-2 h-4 w-4" />生成寫實透視圖（10 點）</Button>
            {results[view.id] && <img src={results[view.id]} alt={`視角 ${i + 1} 寫實透視圖`} className="h-auto w-full" />}
            {results[view.id] && <Button size="sm" variant="ghost" asChild><a href={results[view.id]} download={`floorplan-view-${i + 1}.${results[view.id]?.startsWith("data:image/jpeg") ? "jpg" : "png"}`}><Download className="mr-2 h-4 w-4" />下載圖</a></Button>}
          </section>)}
        </div>
        {saved ? <p role="status">已儲存專案：{saved.project_name}</p> : confirmed && birdseye && <details className="border-t pt-4">
          <summary className="cursor-pointer text-sm">儲存專案</summary>
          <form className="mt-3 flex max-w-xl flex-wrap items-end gap-3" onSubmit={save}>
            <label className="min-w-0 grow basis-56 text-sm">專案名稱<Input className="mt-1" required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
            <Button type="submit" disabled={locked || !name.trim()}><Save className="mr-2 h-4 w-4" />儲存專案</Button>
          </form>
        </details>}
      </TabsContent>
    </Tabs>
  </main>;
}
