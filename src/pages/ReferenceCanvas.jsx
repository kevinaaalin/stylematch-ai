import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, CheckCircle2, Coins, CreditCard, Eraser, FileCheck2, ImagePlus, Images, Layers3, Loader2, LogIn, RotateCcw, ScanSearch, ShieldCheck, Sparkles, Upload, Wand2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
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
import { isBusinessPlan, PLAN_CHANGE_EVENT, readActivePlan, singleProposalListPriceLabel, singleProposalPriceLabel } from "@/lib/planAccess";
import { useAuth } from "@/lib/authContext";
import { createPageUrl } from "@/utils";
import { completionRooms, completeProposalImages } from '@/lib/proposalImageCompletion';
import { proposalContextIssues } from '@/lib/proposalContext';
import { canDeliverLocalSingleProposal, hasLocalSingleProposal } from '@/lib/singleProposalPolicy';
import { proposalDeliveryStatus } from '@/lib/proposalDeliveryStatus';

const PROPOSAL_COST = 30;
const REVISION_COST = 10;

export default function ReferenceCanvas() {
  const { isAuthenticated, pointsBalance, pointsPricing, singleProposalPricing, refreshPoints, openAuthModal } = useAuth();
  const singlePriceLabel = singleProposalPriceLabel(singleProposalPricing);
  const singleListPriceLabel = singleProposalListPriceLabel(singleProposalPricing);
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
  const txt2imgCost = pointsPricing?.ai_txt2img?.cost ?? 10;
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
      const { revision } = await localStore.commitGeneratedRevision(project.project_id, {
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
      <IconTooltipButton type="button" variant="outline" size="icon" disabled={busy || !activeRevision} onClick={loadCandidate} label="登錄／讀取目前版本的核准紀錄" icon={<FileCheck2 className="h-4 w-4" />} />
      <IconTooltipButton type="button" variant="default" size="icon" disabled={busy || !project || !canGenerateProposal} onClick={() => generateProposal(true)} label={singleProposal ? includedDelivery ? '補齊方案內含圖片（陽台除外，不扣點）' : '單次提案已交付，不重複補圖' : `補齊每空間 4 張候選圖（陽台除外，無原照 ${txt2imgCost} 點／有原照 ${img2imgCost} 點${missingCompletionCost > 0 ? `，本次預估 ${missingCompletionCost} 點` : ''}）`} icon={<Images className="h-4 w-4" />} />
      {activeRevision?.provenance && <p className="text-sm text-amber-800">{activeRevision.provenance === 'no_photo_concept' ? '無原照概念圖：空間幾何為推估。' : '原照衍生設計圖：新增內容須核對。'}非四方向實測重建，仍須人工核准。</p>}
      {project && <ProposalContextEditor key={project.project_id} project={project} disabled={busy} />}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={newBranch} disabled={busy} onChange={(event) => setNewBranch(event.target.checked)} />下次改版建立獨立分支</label>
      <IconTooltipButton type="button" variant="outline" size="icon" disabled={busy || !activeRevision} onClick={createBranch} label="從此版本建立分支" icon={<Layers3 className="h-4 w-4" />} />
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
                  <IconTooltipButton type="button" size="icon" variant="outline" className="h-8 w-full" onClick={() => maskCanvasRef.current?.clear()} label="清除 Mask" icon={<Eraser className="h-4 w-4" />} />
                  <IconTooltipButton type="button" size="icon" variant="outline" className="h-8 w-full" disabled={!activeRevision.source_image_url} onClick={() => setShowDifference((value) => !value)} label={showDifference ? "返回圈選" : "前後比較"} icon={<ScanSearch className="h-4 w-4" />} />
                  <IconTooltipButton type="button" size="icon" variant="outline" className="h-8 w-full" disabled={!activeRevision.source_image_url || busy} onClick={revertToSource} label="建立回退版" icon={<RotateCcw className="h-4 w-4" />} />
                </div>
                <IconTooltipButton type="button" size="icon" variant={selectedRevisionIds.includes(activeRevision.revision_id) ? "default" : "outline"} className="mt-4 w-full" onClick={() => toggleRevision(activeRevision.revision_id)} label={selectedRevisionIds.includes(activeRevision.revision_id) ? "已選為採用圖片" : "選為採用圖片"} icon={<Check className="h-4 w-4" />} />
              </> : <div className="grid aspect-[4/3] place-items-center rounded-lg bg-stone-100 text-stone-500">尚無圖片</div>}
            </CardContent>
          </Card>

          <Card><CardHeader><CardTitle className="text-lg">確認與生成</CardTitle></CardHeader><CardContent className="space-y-4">
            {(isAuthenticated || isBusinessPlan(planId)) && <>
              <VisualEditingIntentControls intentId={visualIntentId} onIntentChange={setVisualIntentId} semanticRegion={semanticRegion} onSemanticRegionChange={setSemanticRegion} referenceAssetIds={referenceAssetIds} onReferenceAssetIdsChange={setReferenceAssetIds} />
              <label className="text-sm font-medium">文字版本指示<Textarea disabled={busy} className="mt-2 min-h-28" placeholder="例如：建立較明亮的提案候選版本；保留格局與採光。" value={instruction} onChange={(event) => setInstruction(event.target.value)} /></label>
              <IconTooltipButton type="button" size="icon" variant="outline" className="w-full" disabled={busy || !activeRevision} onClick={generateRevision} label={`產生候選版本（${img2imgCost} 點）`} icon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />} />
            </>}
            {assetCandidate && <div className="border border-stone-200 bg-stone-50 p-3 text-sm"><div className="flex items-center justify-between gap-3"><span>Asset v{assetCandidate.revision}</span><Badge variant="secondary">{assetCandidate.status === "approved" ? "已核准" : "候選"}</Badge></div>{assetCandidate.status !== "approved" && <IconTooltipButton type="button" size="icon" variant="default" className="mt-3 h-8 w-full" disabled={busy} onClick={approveCandidate} label="人工核准資產版本" icon={<CheckCircle2 className="h-4 w-4" />} />}</div>}
            <div className="border-t pt-4">
              <p className="text-sm text-stone-600">已選 {selectedRevisionIds.length} 張。確認後建立不可覆寫的參考圖組版本。</p>
              <Button type="button" className="mt-3 w-full bg-amber-500 text-white hover:bg-amber-600" disabled={busy || !selectedRevisionIds.length} onClick={confirmSelection}>確定採用圖片</Button>
              <p className="mt-2 text-xs text-stone-500">完成圖片採用確認後，請於下方選擇提案生成方式。</p>
            </div>
          </CardContent></Card>
        </div>
      )}

      {project && (
        <section aria-label="設計提案方案選擇" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-stone-900">選擇設計提案生成方式</h2>
              <p className="text-sm text-stone-600">
                {singleProposal
                  ? "此專案已啟用單次購買方案，可直接使用方案內含提案額度。"
                  : `商業會員可使用帳號點數建立草稿，或選擇單次購買完整提案方案；候選圖片改版為 ${img2imgCost} 點／次。`}
              </p>
            </div>
            {!confirmedSet && (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">
                請先於上方「確定採用圖片」再建立提案
              </Badge>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Option 1: 點數建立設計提案草稿 / 方案內含提案 */}
            <Card className={`flex flex-col border-stone-200 bg-white shadow-sm ${includedDelivery ? "ring-2 ring-emerald-500" : ""}`}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="secondary" className="w-fit">方案 ①</Badge>
                  {includedDelivery && (
                    <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">方案內含</Badge>
                  )}
                </div>
                <CardTitle className="text-lg">設計提案草稿</CardTitle>
                <p className="text-2xl font-bold text-stone-950">
                  {includedDelivery ? "方案內含（不扣點）" : `${proposalCost} 點／次`}
                </p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <ul className="space-y-2 text-sm text-stone-700">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>依已核准參考圖生成提案草稿</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>需完成審核</span>
                    </li>
                  </ul>
                  {!singleProposal && !isAuthenticated && !isBusinessPlan(planId) && (
                    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      尚未登入會員，請先
                      <button
                        type="button"
                        onClick={() => openAuthModal("login")}
                        className="mx-1 inline-flex items-center gap-1 font-semibold text-amber-800 underline hover:text-amber-950"
                      >
                        <LogIn className="h-3 w-3" />登入帳號
                      </button>
                      或<Link to={createPageUrl("PricingPlans")} className="mx-1 font-semibold text-amber-800 underline hover:text-amber-950">查看服務方案</Link>，即可使用點數生成提案。
                    </p>
                  )}
                </div>

                {singleProposal && !includedDelivery ? (
                  savedVersionId ? (
                    <Button asChild className="w-full">
                      <Link to={`${createPageUrl("ProposalReport")}?project=${project.project_id}&version=${savedVersionId}`}>
                        查看已保存提案
                      </Link>
                    </Button>
                  ) : (
                    <p role="alert" className="text-sm font-medium text-rose-700">
                      找不到已交付版本，請還原包含此版本的案件備份；不重複生成或扣點。
                    </p>
                  )
                ) : (
                  <IconTooltipButton
                    type="button"
                    variant="default"
                    size="icon"
                    className="w-full bg-stone-900 text-white hover:bg-stone-800"
                    disabled={busy || !confirmedSet || !canGenerateProposal}
                    onClick={() => generateProposal(false)}
                    label={includedDelivery ? "建立方案內含提案（不扣點）" : `建立提案草稿（${proposalCost} 點）`}
                    icon={<Sparkles className="h-4 w-4" />}
                  />
                )}
              </CardContent>
            </Card>

            {/* Option 2: 一次性完整提案（單次購買方案，價格來自 server single_proposal） */}
            <Card className={`flex flex-col border-stone-200 bg-white shadow-sm ${singleProposal ? "border-emerald-300 bg-emerald-50/30" : "ring-2 ring-amber-400"}`}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Badge className={singleProposal ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100" : "bg-amber-100 text-amber-900 hover:bg-amber-100"}>
                    方案 ②
                  </Badge>
                  {singleProposal && (
                    <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">已購買／已開通</Badge>
                  )}
                </div>
                <CardTitle className="text-lg">一次性完整提案（單次購買方案）</CardTitle>
                <p className="text-2xl font-bold text-amber-700">{singleListPriceLabel && <span className="mr-2 text-base font-normal text-stone-400 line-through">原價 {singleListPriceLabel}</span>}{singleListPriceLabel ? "優惠 " : ""}{singlePriceLabel}</p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                <ul className="space-y-2 text-sm text-stone-700">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>最多 10 個空間，包含約定圖片與完整提案，不另扣商業點數</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>完整提案交付：空間需求、設計理念、材料方向與裝修預算配置</span>
                  </li>
                </ul>

                {singleProposal ? (
                  <IconTooltipButton
                    type="button"
                    variant="outline"
                    size="icon"
                    className="w-full border-emerald-300 text-emerald-800"
                    disabled
                    label="已購買／已開通"
                    icon={<ShieldCheck className="h-4 w-4 text-emerald-600" />}
                  />
                ) : (
                  <IconTooltipButton
                    asChild
                    variant="default"
                    size="icon"
                    className="w-full bg-amber-500 text-white hover:bg-amber-600"
                    label={`選擇單次購買方案（${singlePriceLabel}）`}
                  >
                    <Link to={`${createPageUrl("PricingPlans")}?checkout=single&project=${encodeURIComponent(project.project_id)}`}>
                      <CreditCard className="h-4 w-4" />
                    </Link>
                  </IconTooltipButton>
                )}
              </CardContent>
            </Card>
          </div>
        </section>
      )}
    </div>
  );
}
