import React, { useState } from "react";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { localStore } from "@/lib/localStore";

export function useWorkflowDraft() {
  const [draft, setDraft] = useState(null);
  function reset(start = false) {
    if (draft?.reference_revisions.length && !window.confirm("離開會捨棄未建檔的成果，已使用點數不會退回。確定繼續？")) return false;
    setDraft(start ? { project_id: crypto.randomUUID(), reference_revisions: [] } : null);
    return true;
  }
  function remember(revision) {
    setDraft(current => current?.project_id === revision.project_id
      ? { ...current, reference_revisions: [revision, ...current.reference_revisions.filter(item => item.revision_id !== revision.revision_id)] }
      : current);
  }
  return { draft, reset, remember, finish: () => setDraft(null) };
}

export function WorkflowDraftSave({ draft, workflow, disabled, onSaved }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  if (!draft?.reference_revisions.length) return null;
  return <form className="mt-6 flex flex-wrap items-end gap-3 border-t pt-4" onSubmit={event => {
    event.preventDefault();
    if (disabled || !name.trim()) return;
    try {
      const project = localStore.createProject({ name: name.trim(), project_name: name.trim(), workflow_type: workflow,
        workflow_only: true, reference_revisions: draft.reference_revisions }, draft.project_id);
      onSaved(project.project_id);
    } catch (failure) { setError(failure.message); }
  }}>
    <label className="grid gap-1 text-sm">專案名稱<input required maxLength={120} disabled={disabled} className="rounded border p-2" value={name} onChange={event => setName(event.target.value)} /></label>
    <Button type="submit" disabled={disabled || !name.trim()}><Save className="mr-2 h-4 w-4" />儲存專案</Button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
