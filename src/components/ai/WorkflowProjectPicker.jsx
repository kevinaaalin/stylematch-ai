import React, { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import NewWorkflowDraft from "@/components/ai/NewWorkflowDraft";

const safeName = value => typeof value === "string" ? value.trim() : "";

export default function WorkflowProjectPicker({ projects, value, onSelect, onNew, workflow, disabled = false }) {
  const [creating, setCreating] = useState(false);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 max-w-xl grow basis-56 text-sm">選取專案
        <select className="mt-2 h-10 w-full rounded-md border bg-white px-3" value={value} disabled={disabled} onChange={event => {
          setCreating(false);
          onSelect(event.target.value);
        }}>
          <option value="">選取既有專案</option>
          {projects.map(project => <option value={project.project_id} key={project.project_id}>
            {safeName(project.project_name) || safeName(project.name) || project.case_code || "未命名專案"}
          </option>)}
        </select>
      </label>
      <Button type="button" variant="outline" disabled={disabled} aria-expanded={workflow ? creating : undefined}
        onClick={() => workflow ? setCreating(open => !open) : onNew()}>
        <Plus className="mr-2 h-4 w-4" aria-hidden="true" />建立新專案
      </Button>
    </div>
    {workflow && creating && <NewWorkflowDraft workflow={workflow} disabled={disabled}
      onCancel={() => setCreating(false)} onCreated={project => { setCreating(false); onSelect(project.project_id); }} />}
  </div>;
}
