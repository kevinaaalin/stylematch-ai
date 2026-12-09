import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { localStore } from "@/lib/localStore";
import { isProjectFloorPlanSource } from "@/lib/projectFloorPlans";

export default function NewWorkflowDraft({ workflow, disabled = false, floorPlanUrl, onCreated, onCancel }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [selectedFloorPlan, setSelectedFloorPlan] = useState(null);
  const canSaveFloorPlan = isProjectFloorPlanSource(floorPlanUrl) && !floorPlanUrl.startsWith("blob:");
  const saveFloorPlan = canSaveFloorPlan && selectedFloorPlan === floorPlanUrl;
  const navigate = useNavigate();
  return <form className="space-y-2 border-b border-stone-200 pb-4" onSubmit={(event) => {
    event.preventDefault();
    if (disabled || creating) return;
    setCreating(true);
    try {
      const project = localStore.createWorkflowProject({ name, workflow, floorPlanUrl: saveFloorPlan ? floorPlanUrl : undefined });
      if (onCreated) { onCreated(project); return; }
      navigate(`/${workflow}?${new URLSearchParams({ project: project.project_id })}`);
      // The same route may already be mounted; remount its project context.
      window.location.reload();
    } catch (requestError) { setError(requestError.message); setCreating(false); }
  }}>
    <label className="block text-sm font-medium">專案名稱<input className="mt-2 h-10 w-full rounded-md border border-stone-300 px-3" value={name} maxLength={120} required disabled={disabled || creating} onChange={(event) => setName(event.target.value)} /></label>
    {floorPlanUrl !== undefined && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={saveFloorPlan} disabled={disabled || creating || !canSaveFloorPlan} onChange={event => setSelectedFloorPlan(event.target.checked ? floorPlanUrl : null)} />
      儲存目前平面圖至新專案{!canSaveFloorPlan && "（請先載入平面圖）"}
    </label>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="inline-flex items-center gap-2 rounded-md border border-stone-300 px-3 py-2 text-sm disabled:opacity-50" disabled={disabled || creating || !name.trim()}><Plus className="h-4 w-4" aria-hidden="true" />{onCreated ? "確認建立" : "建立新專案"}</button>
      {onCancel && <button type="button" className="rounded-md border border-stone-300 px-3 py-2 text-sm" disabled={creating} onClick={onCancel}>取消</button>}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </form>;
}
