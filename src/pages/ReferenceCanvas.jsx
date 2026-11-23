import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Coins, Crown, Eraser, ImagePlus, Layers3, Loader2, RotateCcw, ScanSearch, Upload, Wand2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { UploadFile } from "@/lib/localAdapters";
import { createAndWaitForImageTask } from "@/lib/aiImageTasks";
import { approveAsset, createApprovedAsset, listApprovedAssets, spendUserPoints } from "@/lib/structuredSpaceApi";
import { registerReferenceAsset, selectApprovedReferenceAssets } from "@/lib/referenceAssetRegistration";
import { visualEditingIntent } from "@/lib/visualEditing";
import VisualEditingIntentControls from "@/components/ai/VisualEditingIntentControls";
import ImageMaskCanvas from "@/components/ai/ImageMaskCanvas";
import ImageDifferenceViewer from "@/components/ai/ImageDifferenceViewer";
import ProjectRevisionPicker from "@/components/ai/ProjectRevisionPicker";
import ProposalContextEditor from "@/components/ai/ProposalContextEditor";
import RecentRevisionLauncher from "@/components/ai/RecentRevisionLauncher";
import { useRevisionHandoff } from "@/components/ai/useRevisionHandoff";
import { localStore } from "@/lib/localStore";
import { isBusinessPlan, PLAN_CHANGE_EVENT, readActivePlan } from "@/lib/planAccess";
import { useAuth } from "@/lib/authContext";
import { createPageUrl } from "@/utils";
import { completionRooms, completeProposalImages } from '@/lib/proposalImageCompletion';
import { proposalContextIssues } from '@/lib/proposalContext';
import { canDeliverLocalSingleProposal, hasLocalSingleProposal } from '@/lib/singleProposalPolicy';
import { proposalDeliveryStatus } from '@/lib/proposalDeliveryStatus';

const PROPOSAL_COST = 30;
const REVISION_COST = 10;

export default function ReferenceCanvas() {
  const { isAuthenticated, pointsBalance, pointsPricing, refreshPoints } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [database, setDatabase] = useState(() => localStore.getAll());
  const projects = database.projects || [];
  const requestedProjectId = searchParams.get("project");
  const [fallbackProjectId, setProjectId] = useState(projects[0]?.project_id || "");
  const projectId = searchParams.has('project') ? requestedProjectId : fallbackProjectId;
  const selectProject = (value) => {
    const params = new URLSearchParams(searchParams);
    params.set('project', value);
    params.delete('revision');
    setSearchParams(params);
  };
  const [activeRevisionId, setActiveRevisionId] = useState("");
  const [selectedRevisionIds, setSelectedRevisionIds] = useState([]);
  const [space, setSpace] = useState("客廳");
  const [instruction, setInstruction] = useState("");
  const [newBranch, setNewBranch] = useState(false);
  const [visualIntentId, setVisualIntentId] = useState("VE-01");
  const [semanticRegion, setSemanticRegion] = useState("");
  const [referenceAssetIds, setReferenceAssetIds] = useState("");
  const [assetCandidate, setAssetCandidate] = useState(null);
  const [showDifference, setShowDifference] = useState(false);
  const maskCanvasRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [planId, setPlanId] = useState(readActivePlan);

  const project = projects.find((item) => item.project_id === projectId || item.id === projectId);
  const includedDelivery = canDeliverLocalSingleProposal(project);
  const singleProposal = hasLocalSingleProposal(project);
  const canGenerateProposal = includedDelivery || (!singleProposal && (isAuthenticated || isBusinessPlan(planId)));
  const rooms = useMemo(() => completionRooms(project), [project]);
  const txt2imgCost = pointsPricing?.ai_txt2img?.cost ?? 5;
  const img2imgCost = pointsPricing?.ai_img2img?.cost ?? REVISION_COST;
  const proposalCost = pointsPricing?.proposal_draft?.cost ?? PROPOSAL_COST;
  const missingCompletionCost = useMemo(
    () => rooms.reduce((sum, room) => sum + room.missing * (room.sources?.length ? img2imgCost : txt2imgCost), 0),
    [rooms, img2imgCost, txt2imgCost]
  );
  const savedVersionId = proposalDeliveryStatus(project).versionId;
  const revisions = useMemo(() => project?.reference_revisions || [], [project]);
  const handoffError = useRevisionHandoff(projects, (sourceProject, revision) => {
    setSelectedRevisionIds([]);
    maskCanvasRef.current?.clear();
    setActiveRevisionId(revision?.revision_id || "invalid-handoff");
    setAssetCandidate(null);
    setShowDifference(false);
    if (sourceProject) { setProjectId(sourceProject.project_id || sourceProject.id); setSpace(revision.space || "客廳"); }
  });
  const activeRevision = revisions.find((item) => item.revision_id === activeRevisionId);
  const confirmedSet = (project?.confirmed_reference_sets || []).find(
    (item) => item.confirmed_reference_set_id === project?.active_confirmed_reference_set_id
  );

  useEffect(() => localStore.subscribe(() => setDatabase(localStore.getAll())), []);
  useEffect(() => {
    setSelectedRevisionIds([]);
    setMessage('');
    setError('');
    setAssetCandidate(null);
    setShowDifference(false);
    setInstruction("");
    setSemanticRegion("");
    setReferenceAssetIds("");
    maskCanvasRef.current?.clear();
  }, [projectId]);
  useEffect(() => {
    const refreshPlan = () => setPlanId(readActivePlan());
    window.addEventListener(PLAN_CHANGE_EVENT, refreshPlan);
    window.addEventListener("storage", refreshPlan);
    return () => { window.removeEventListener(PLAN_CHANGE_EVENT, refreshPlan); window.removeEventListener("storage", refreshPlan); };
  }, []);
  useEffect(() => {
    if (!searchParams.get("revision") && revisions.length && !revisions.some((item) => item.revision_id === activeRevisionId)) {
      setActiveRevisionId(revisions[0].revision_id);
    }
  }, [activeRevisionId, revisions, searchParams]);

  const clearStatus = () => { setMessage(""); setError(""); };
  const createBranch = () => {
    if (!project || !activeRevision || busy) return;
    clearStatus();
    try {
      const revision = localStore.saveReferenceRevision(project.project_id, {
        image_url: activeRevision.image_url,
        source_image_url: activeRevision.image_url,
        parent_asset_id: activeRevision.revision_id,
        new_branch: true,
        image_role: activeRevision.image_role,
        space: activeRevision.space,
        instruction: "建立獨立分支",
      });
      if (!revision) throw new Error("無法建立分支。");
      setActiveRevisionId(revision.revision_id);
      setAssetCandidate(null);
      setSelectedRevisionIds([]);
      setMessage("獨立候選分支已建立，未扣點；原版本保持不變。");
    } catch (branchError) { setError(branchError.message); }
  };
  const toggleRevision = (revisionId) => setSelectedRevisionIds((current) => (
    current.includes(revisionId) ? current.filter((id) => id !== revisionId) : [...current, revisionId]
  ));

  const uploadImage = async (event) => {
    const file = event.target.files?.[0];
    if (!file || !project) return;
    clearStatus(); setBusy(true);
    try {
      const { file_url } = await UploadFile({ file });
      const revision = localStore.saveReferenceRevision(project.project_id, { image_url: file_url, image_role: "uploaded_reference", space });
      setActiveRevisionId(revision.revision_id);
      setMessage("參考圖片已加入版本清單。");
    } catch { setError("參考圖片上傳失敗，請確認檔案格式後再試。"); }
    finally { setBusy(false); event.target.value = ""; }
  };

  const generateRevision = async () => {
    if (!project) return;
    if (!isAuthenticated && !isBusinessPlan(planId)) return setError("候選圖片改版僅提供商業方案使用，請先升級商業方案。");
    clearStatus(); setBusy(true);
    try {
      const visualIntent = visualEditingIntent(visualIntentId);
      const maskDataUrl = maskCanvasRef.current?.getMaskDataUrl() || null;
      if (visualIntent.regionRequired && !semanticRegion.trim() && !maskDataUrl) throw new Error("請塗選圖片區域，或填寫要修改的家具與空間區域。");
      const parsedReferenceAssetIds = referenceAssetIds.split(",").map((item) => item.trim()).filter(Boolean);
      if (visualIntent.referenceRequired && parsedReferenceAssetIds.length === 0) throw new Error("請填寫至少一筆參考資產 ID。");
      const prompt = `${project.primary_style || project.preferred_style || "現代簡約"} ${space}室內設計。編輯方式：${visualIntent.label}。修改要求：${instruction || "維持原需求並提升空間完整度"}`;
      const generated = await createAndWaitForImageTask({
          project,
          prompt,
          outputType: "reference_image_revision",
          compactPreview: true,
          purpose: "stylematch_reference_image_revision",
          sourceMediaUrls: [activeRevision?.image_url, maskDataUrl].filter(Boolean),
          operation: {
            intent_id: visualIntent.id,
            instruction,
            source_asset_id: activeRevision?.asset_id || null,
            source_revision_id: activeRevision?.revision_id || null,
            semantic_region: semanticRegion.trim() || null,
            mask_ref: maskDataUrl,
            reference_asset_ids: parsedReferenceAssetIds,
            preserve_constraints: ["walls", "openings", "circulation"],
            parent_asset_id: activeRevision?.asset_id || null,
            space,
          },
        });
      const { revision, ...payment } = await localStore.commitGeneratedRevision(project.project_id, {
        image_url: generated.url,
        source_image_url: activeRevision?.image_url || null,
        parent_asset_id: activeRevision?.revision_id || null,
        new_branch: newBranch,
        image_role: "ai_revision",
        instruction,
        prompt,
        space,
        source_task_id: generated.task?.ai_task_id || null,
        original_image_url: generated.source_url, preview_encoding: 'jpeg-1280-q86',
        task_status: generated.task?.status || null,
        workflow_version: generated.task?.workflow_version || null,
        checkpoint: generated.task?.checkpoint || null,
        seed: generated.task?.seed ?? null,
        generation_source: generated.generation_source,
        authoritative: generated.authoritative,
        fallback_reason: generated.fallback_reason || null,
        visual_edit_intent: visualIntent.id,
      }, {
        type: "reference_image_revision",
        cost: isAuthenticated ? 0 : img2imgCost,
        paidByMemberPoints: isAuthenticated,
        serverCost: img2imgCost,
        detail: "提案候選圖片改版",
        idempotencyKey: `reference-revision-${project.project_id}-${generated.task?.ai_task_id}`,
      });
      const candidate = await createApprovedAsset(project.project_id, {
        logical_asset_id: `reference-${space}`,
        asset_type: "image",
        label: `${space} ${visualIntent.label} v${revision.version}`,
        local_ref: generated.url,
        metadata: {
          visual_edit_intent: visualIntent.id,
          operation: generated.task?.operation || null,
          source_task_id: generated.task?.ai_task_id || null,
          local_revision_id: revision.revision_id,
          authoritative: generated.authoritative,
        },
      }).catch(() => null);
      setAssetCandidate(candidate);
      setShowDifference(true);
      maskCanvasRef.current?.clear();
      setActiveRevisionId(revision.revision_id);
      setMessage(`已產生 ${space} v${revision.version}。`);
      if (isAuthenticated) refreshPoints();
      if (!candidate) setError("圖片與點數已儲存；資產登錄服務暫時無法連線，尚未取得可核准的資產紀錄。");
    } catch (requestError) { setError(requestError.message || "AI 修改版本產生失敗，請稍後再試。"); }
    finally { setBusy(false); if (isAuthenticated) refreshPoints(); }
  };

  const approveCandidate = async () => {
    if (!assetCandidate) return;
    clearStatus(); setBusy(true);
    try {
      const approved = await approveAsset(assetCandidate.asset_id, assetCandidate.revision);
      setAssetCandidate(approved);
      setMessage(`資產版本 v${approved.revision} 已人工核准，可供提案引用。`);
    } catch (requestError) { setError(requestError.message || "資產核准失敗，請重新整理後再試。"); }
    finally { setBusy(false); }
  };

  const loadCandidate = async () => {
    if (!project || !activeRevision) return;
    clearStatus(); setBusy(true);
    try {
      const candidate = await registerReferenceAsset(project.project_id, activeRevision, { listApprovedAssets, createApprovedAsset });
      setAssetCandidate(candidate);
      setMessage(`已取得資產版本 v${candidate.revision}，狀態：${candidate.status}`);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  };

  useEffect(() => { setAssetCandidate(null); }, [projectId, activeRevisionId]);

  const revertToSource = async () => {
    if (!project || !activeRevision?.source_image_url) return;
    clearStatus(); setBusy(true);
    try {
      const revision = localStore.saveReferenceRevision(project.project_id, {
        image_url: activeRevision.source_image_url,
        source_image_url: activeRevision.image_url,
        parent_asset_id: activeRevision.revision_id,
        new_branch: true,
        image_role: "reverted_revision",
        instruction: `回退自 ${activeRevision.revision_id}`,
        space: activeRevision.space || space,
        generation_source: "local_revision_history",
        authoritative: true,
      });
      const candidate = await createApprovedAsset(project.project_id, {
        logical_asset_id: `reference-${activeRevision.space || space}`,
        asset_type: "image",
        label: `${activeRevision.space || space} 回退版本 v${revision.version}`,
        local_ref: revision.image_url,
        metadata: { edit_operation: "revert", reverted_from_revision_id: activeRevision.revision_id, local_revision_id: revision.revision_id },
      });
      setActiveRevisionId(revision.revision_id);
      setAssetCandidate(candidate);
      setShowDifference(false);
      setMessage(`已建立回退候選版本 v${revision.version}，原版本仍完整保留。`);
    } catch (requestError) { setError(requestError.message || "建立回退版本失敗。"); }
    finally { setBusy(false); }
  };

  const confirmSelection = () => {
    if (!project || busy) return;
    clearStatus();
    try {
      const result = localStore.confirmReferenceSet(project.project_id, selectedRevisionIds);
      setMessage(`已鎖定參考圖組 v${result.version}；後續修改會另建新版本，不覆寫本次確認。`);
    } catch (requestError) { setError(requestError.message || "參考圖組確認失敗，請重新選擇圖片後再試。"); }
  };

  const generateProposal = async (completionOnly = false) => {
    if (!project || busy || !canGenerateProposal) return;
    clearStatus(); setBusy(true);
    try {
      const readProject = () => localStore.getAll().projects.find(p => p.project_id === project.project_id);
      if (!navigator.locks) throw new Error('請使用支援本地安全交易的 Chrome。');
      const completed = await navigator.locks.request(`proposal-fill-${project.project_id}`, async () => {
        const lockedRooms = completionRooms(readProject());
        const missing = lockedRooms.reduce((sum, r) => sum + r.missing, 0);
        const neededPoints = lockedRooms.reduce((sum, r) => sum + r.missing * (r.sources?.length ? img2imgCost : txt2imgCost), 0);
        const availablePoints = isAuthenticated ? Number(pointsBalance ?? 0) : Number(localStore.getAll().point_balance ?? 0);
        if (!canDeliverLocalSingleProposal(readProject()) && availablePoints < neededPoints) {
          throw new Error(`需補 ${missing} 張，共需 ${neededPoints} 點（目前可用 ${availablePoints} 點）；尚未生成或扣點。`);
        }
        return completeProposalImages({ getProject: readProject, generate: createAndWaitForImageTask, onProgress: setMessage,
          save: (data, key) => localStore.commitGeneratedRevision(project.project_id, data, {
            type: 'proposal_space_completion',
            cost: isAuthenticated ? 0 : (data.source_image_url ? img2imgCost : txt2imgCost),
            paidByMemberPoints: isAuthenticated,
            serverCost: data.source_image_url ? img2imgCost : txt2imgCost,
            detail: '逐空間提案補圖',
            idempotencyKey: key,
          }),
        });
      });
      if (completed.saved) { if (isAuthenticated) refreshPoints(); setMessage(includedDelivery ? `已補齊 ${completed.saved} 張內含候選圖，未扣點。請確認採用圖片後建立提案。` : `已補齊 ${completed.saved} 張候選圖。請逐張核准並確認採用圖片後生成提案；尚未扣提案點數。`); return; }
      if (completionOnly === true) { setMessage('每空間已具備至少 4 張候選圖，未重複生成或扣點。請檢視並確認採用圖片。'); return; }
      const chosen = new Set(confirmedSet?.revision_ids || []);
      if (completed.rooms.some(r => r.revisions.filter(v => chosen.has(v.revision_id)).length < 4)) throw new Error('每空間需確認採用至少 4 張已生成圖片，請先核准並確認圖片組。');
      const latestProject = readProject();
      const latestConfirmedSet = (latestProject?.confirmed_reference_sets || []).find(
        (item) => item.confirmed_reference_set_id === latestProject?.active_confirmed_reference_set_id
      );
      if (!latestConfirmedSet) throw new Error("請先確認採用的參考圖片。");
      const missingContext = proposalContextIssues(latestProject, latestConfirmedSet);
      if (missingContext.length) throw new Error(`提案資料不足：${missingContext.join("、")}。`);
      // Included delivery is a draft, not a claim of human asset approval.
      let approvedAssets = [];
      if (!includedDelivery) {
        const { assets } = await listApprovedAssets(project.project_id);
        approvedAssets = selectApprovedReferenceAssets(project.project_id, latestConfirmedSet, assets);
      }
      const proposalRefId = `proposal-${project.project_id}-${latestProject.active_confirmed_reference_set_id}`;
      let chargedMemberPoints = proposalCost;
      if (isAuthenticated && !includedDelivery) {
        const spendRes = await spendUserPoints({
          feature_key: "proposal_draft",
          reference_id: proposalRefId,
          note: `設計提案草稿 (${project.case_code || project.project_id})`,
        });
        chargedMemberPoints = Number(spendRes?.cost ?? proposalCost);
        await refreshPoints();
      }
      const result = localStore.generateProposalWithPoints(project.project_id, {
        idempotencyKey: proposalRefId,
        cost: isAuthenticated && !includedDelivery ? 0 : proposalCost,
        paidByMemberPoints: isAuthenticated && !includedDelivery,
        serverCost: chargedMemberPoints,
        approvedAssets,
      });
      setMessage(result.reused ? "此參考圖組已生成過提案，未重複扣點。" : includedDelivery ? '單次提案已保存為新版本，未扣商業點數；仍須完成提案審核。' : `提案草稿已生成，扣除 ${chargedMemberPoints} 點；仍須完成提案審核。`);
    } catch (requestError) { setError(requestError.message || "提案草稿產生失敗；已保存的圖片會保留，請檢查進度後重試。"); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-sm font-medium text-amber-700">設計參考圖定稿</p><h1 className="mt-1 flex items-center gap-2 text-3xl font-bold"><Layers3 className="h-7 w-7" />提案圖確認</h1><p className="mt-2 text-stone-600">管理圖片版本、比較候選並鎖定正式提案採用圖組；遮罩與區域重繪請至平面圖 AI 視覺化。</p></div>
        <div className="flex flex-wrap items-center gap-3">{!singleProposal && <Badge variant="secondary" className="px-3 py-2"><Coins className="mr-2 h-4 w-4" />可用 {isAuthenticated ? pointsBalance : (database.point_balance ?? 0)} 點</Badge>}<Badge variant="secondary">{singleProposal ? '單次提案服務' : (isAuthenticated || isBusinessPlan(planId)) ? '點數／商業方案已啟用' : '尚未啟用提案服務'}</Badge>{savedVersionId && <Button asChild><Link to={`${createPageUrl("ProposalReport")}?project=${project.project_id}&version=${savedVersionId}`}>查看已保存提案</Link></Button>}</div>
      </div>

      <Card><CardContent className="grid gap-4 p-5 sm:grid-cols-2"><label className="text-sm font-medium">專案<select disabled={busy} className="mt-2 h-10 w-full rounded-md border border-stone-200 bg-white px-3" value={projectId} onChange={(event) => selectProject(event.target.value)}><option value="">請選擇專案</option>{projects.map((item) => <option key={item.project_id} value={item.project_id}>{item.case_code}－{item.project_name || item.name || "未命名專案"}</option>)}</select></label><label className="text-sm font-medium">空間<Input disabled={busy} className="mt-2" value={space} onChange={(event) => setSpace(event.target.value)} /></label></CardContent></Card>

      {message && <Alert role="status"><AlertDescription>{message}</AlertDescription></Alert>}
      {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {project && <section className="border-y border-stone-200 py-4" aria-label="逐空間交付進度">
        <h2 className="font-semibold">逐空間交付進度</h2>
        <ul className="my-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{rooms.map(room => <li key={room.room} className="text-sm">{room.label}：已生成 {room.revisions.length} 張 · 已選 {room.revisions.filter(revision => selectedRevisionIds.includes(revision.revision_id)).length} 張{room.missing > 0 ? ` · 尚缺 ${room.missing} 張` : ' · 已達最低圖數'}</li>)}</ul>
        {!rooms.length && <p className="my-3 text-sm text-stone-600">尚未登錄非陽台空間。</p>}
        <Button type="button" variant="outline" disabled={busy || !rooms.some(room => room.revisions.length)} onClick={() => setSelectedRevisionIds([...new Set(rooms.flatMap(room => room.revisions.map(revision => revision.revision_id)))])}>選取各空間生成圖</Button>
      </section>}

      <RecentRevisionLauncher projects={projects} disabled={busy} />
      <Button type="button" variant="outline" disabled={busy || !activeRevision} onClick={loadCandidate}><Check className="mr-2 h-4 w-4" />登錄／讀取目前版本的核准紀錄</Button>
      <Button type="button" disabled={busy || !project || !canGenerateProposal} onClick={() => generateProposal(true)}><Wand2 className="mr-2 h-4 w-4" />{singleProposal ? includedDelivery ? '補齊方案內含圖片（陽台除外，不扣點）' : '單次提案已交付，不重複補圖' : `補齊每空間 4 張候選圖（陽台除外，無原照 ${txt2imgCost} 點／有原照 ${img2imgCost} 點${missingCompletionCost > 0 ? `，本次預估 ${missingCompletionCost} 點` : ''}）`}</Button>
      {activeRevision?.provenance && <p className="text-sm text-amber-800">{activeRevision.provenance === 'no_photo_concept' ? '無原照概念圖：空間幾何為推估。' : '原照衍生設計圖：新增內容須核對。'}非四方向實測重建，仍須人工核准。</p>}
      {project && <ProposalContextEditor key={project.project_id} project={project} disabled={busy} />}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={newBranch} disabled={busy} onChange={(event) => setNewBranch(event.target.checked)} />下次改版建立獨立分支</label>
      <Button type="button" variant="outline" disabled={busy || !activeRevision} onClick={createBranch}><Layers3 className="mr-2 h-4 w-4" />從此版本建立分支</Button>
      {activeRevision && <p className="break-all text-xs text-stone-600">分支：{activeRevision.branch_id || activeRevision.revision_id} · 來源版本：{activeRevision.parent_asset_id || "原始版本／舊版未記錄"}</p>}
      {handoffError && <p role="alert">{handoffError}</p>}
      <ProjectRevisionPicker target="AIGenerate" project={project} value={activeRevisionId} disabled={busy} onSelect={(revision) => { setActiveRevisionId(revision.revision_id); setSpace(revision.space || "客廳"); setAssetCandidate(null); setShowDifference(false); maskCanvasRef.current?.clear(); }} />
      {!project ? <Alert><AlertDescription>{projectId ? "找不到指定專案，請重新選擇專案。" : "請先完成需求表並建立專案。"}</AlertDescription></Alert> : (
        <div className="grid gap-5 lg:grid-cols-[280px_1fr_330px]">
          <Card><CardHeader><CardTitle className="text-lg">圖片版本</CardTitle></CardHeader><CardContent className="space-y-3"><label className="flex cursor-pointer items-center justify-center rounded-md border border-dashed border-stone-300 p-3 text-sm font-medium hover:bg-stone-50"><Upload className="mr-2 h-4 w-4" />上傳參考圖片<input className="sr-only" type="file" accept="image/*" onChange={uploadImage} /></label>{revisions.length ? revisions.map((revision) => <button key={revision.revision_id} type="button" onClick={() => setActiveRevisionId(revision.revision_id)} className={`w-full rounded-md border p-2 text-left ${activeRevision?.revision_id === revision.revision_id ? "border-amber-500 bg-amber-50" : "border-stone-200"}`}><img src={revision.image_url} alt={`${revision.space} v${revision.version}`} className="h-24 w-full rounded object-cover" /><span className="mt-2 flex justify-between text-xs"><span>{revision.space} v{revision.version}</span><span>{revision.status === "adopted" ? "已採用" : "候選"}</span></span></button>) : <div className="rounded-md bg-stone-100 p-5 text-center text-sm text-stone-500"><ImagePlus className="mx-auto mb-2 h-7 w-7" />請先由 AI 生成或上傳圖片</div>}</CardContent></Card>

          <Card>
            <CardHeader><CardTitle className="text-lg">版本預覽與採用</CardTitle></CardHeader>
            <CardContent>
              {activeRevision ? <>
                {showDifference && activeRevision.source_image_url
                  ? <ImageDifferenceViewer beforeUrl={activeRevision.source_image_url} afterUrl={activeRevision.image_url} />
                  : <ImageMaskCanvas ref={maskCanvasRef} imageUrl={activeRevision.image_url} enabled />}
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <Button type="button" size="sm" variant="outline" onClick={() => maskCanvasRef.current?.clear()}><Eraser className="mr-2 h-4 w-4" />清除 Mask</Button>
                  <Button type="button" size="sm" variant="outline" disabled={!activeRevision.source_image_url} onClick={() => setShowDifference((value) => !value)}><ScanSearch className="mr-2 h-4 w-4" />{showDifference ? "返回圈選" : "前後比較"}</Button>
                  <Button type="button" size="sm" variant="outline" disabled={!activeRevision.source_image_url || busy} onClick={revertToSource}><RotateCcw className="mr-2 h-4 w-4" />建立回退版</Button>
                </div>
                <Button type="button" variant={selectedRevisionIds.includes(activeRevision.revision_id) ? "default" : "outline"} className="mt-4 w-full" onClick={() => toggleRevision(activeRevision.revision_id)}><Check className="mr-2 h-4 w-4" />{selectedRevisionIds.includes(activeRevision.revision_id) ? "已選為採用圖片" : "選為採用圖片"}</Button>
              </> : <div className="grid aspect-[4/3] place-items-center rounded-lg bg-stone-100 text-stone-500">尚無圖片</div>}
            </CardContent>
          </Card>

          <Card><CardHeader><CardTitle className="text-lg">確認與生成</CardTitle></CardHeader><CardContent className="space-y-4">
            {(isAuthenticated || isBusinessPlan(planId)) && <>
              <VisualEditingIntentControls intentId={visualIntentId} onIntentChange={setVisualIntentId} semanticRegion={semanticRegion} onSemanticRegionChange={setSemanticRegion} referenceAssetIds={referenceAssetIds} onReferenceAssetIdsChange={setReferenceAssetIds} />
              <label className="text-sm font-medium">文字版本指示<Textarea disabled={busy} className="mt-2 min-h-28" placeholder="例如：建立較明亮的提案候選版本；保留格局與採光。" value={instruction} onChange={(event) => setInstruction(event.target.value)} /></label>
              <Button type="button" variant="outline" className="w-full" disabled={busy || !activeRevision} onClick={generateRevision}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wand2 className="mr-2 h-4 w-4" />}產生候選版本（{img2imgCost} 點）</Button>
            </>}
            {assetCandidate && <div className="border border-stone-200 bg-stone-50 p-3 text-sm"><div className="flex items-center justify-between gap-3"><span>Asset v{assetCandidate.revision}</span><Badge variant="secondary">{assetCandidate.status === "approved" ? "已核准" : "候選"}</Badge></div>{assetCandidate.status !== "approved" && <Button type="button" size="sm" className="mt-3 w-full" disabled={busy} onClick={approveCandidate}><Check className="mr-2 h-4 w-4" />人工核准資產版本</Button>}</div>}
            <div className="border-t pt-4"><p className="text-sm text-stone-600">已選 {selectedRevisionIds.length} 張。確認後建立不可覆寫的參考圖組版本。</p><Button type="button" className="mt-3 w-full bg-amber-500 text-white hover:bg-amber-600" disabled={busy || !selectedRevisionIds.length} onClick={confirmSelection}>確定採用圖片</Button></div>
            <p className="text-sm text-stone-600">{singleProposal ? 'NT$2,999 單次提案：最多 10 個空間；非陽台空間各至少 4 張生成參考圖與一份提案，不扣商業點數。' : `商業方案：候選圖片改版 ${img2imgCost} 點，提案草稿 ${proposalCost} 點；成功才扣點。`}</p>
            {!singleProposal && !isAuthenticated && !isBusinessPlan(planId) && <Button asChild variant="outline" className="w-full"><Link to={createPageUrl("PricingPlans")}><Crown className="mr-2 h-4 w-4" />查看服務方案</Link></Button>}
            {singleProposal && !includedDelivery
              ? savedVersionId
                ? <Button asChild className="w-full"><Link to={`${createPageUrl('ProposalReport')}?project=${project.project_id}&version=${savedVersionId}`}>查看已保存提案</Link></Button>
                : <p role="alert">找不到已交付版本，請還原包含此版本的案件備份；不重複生成或扣點。</p>
              : <Button type="button" className="w-full bg-stone-900 text-white hover:bg-stone-800" disabled={busy || !confirmedSet || !canGenerateProposal} onClick={() => generateProposal(false)}><Wand2 className="mr-2 h-4 w-4" />{includedDelivery ? '建立方案內含提案（不扣點）' : `建立提案草稿（${proposalCost} 點）`}</Button>}
          </CardContent></Card>
        </div>
      )}
    </div>
  );
}
