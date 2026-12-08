import { useState } from "react";
import { Briefcase } from "lucide-react";
import type { Project } from "../../types";
import { useSessions } from "../../data/sessions";
import type { ActivityTarget } from "../../lib/activities";
import { Button } from "../ui/Button";
import { Field, inputClass } from "../ui/Field";
import { ProjectPicker } from "./ProjectPicker";

// Välj vad man arbetar med: en kategori (ett tryck) eller ett uppdrag (sök projekt, valfri arbetsorder).
export function ActivityPicker({
  onPick, busy = false, projectLabel = "Välj uppdrag",
}: {
  onPick: (target: ActivityTarget) => void;
  busy?: boolean;
  projectLabel?: string;
}) {
  const { categories } = useSessions();
  const [project, setProject] = useState<Project | null>(null);
  const [taskId, setTaskId] = useState("");
  const tasks = (project?.tasks ?? []).filter((t) => t.status !== "Klar");
  const active = categories.filter((c) => c.active);

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 text-sm font-medium text-slate-700">Uppdrag</div>
        <div className="space-y-3">
          <ProjectPicker value={project} onChange={(p) => { setProject(p); setTaskId(""); }} />
          {project && tasks.length > 0 && (
            <Field label="Arbetsorder (valfritt)">
              <select className={inputClass} value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                <option value="">Ingen specifik</option>
                {tasks.map((t) => <option key={t.id} value={t.id}>{t.task}</option>)}
              </select>
            </Field>
          )}
          {project && (
            <Button type="button" className="w-full justify-center !py-3 text-base" disabled={busy} onClick={() => onPick({ kind: "project", projectId: project.id, taskId: taskId || null })}>
              <Briefcase size={18} /> {projectLabel}
            </Button>
          )}
        </div>
      </div>
      {active.length > 0 && (
        <div>
          <div className="mb-2 text-sm font-medium text-slate-700">Annat arbete</div>
          <div className="grid grid-cols-2 gap-2">
            {active.map((c) => (
              <button key={c.id} type="button" disabled={busy} onClick={() => onPick({ kind: "category", categoryId: c.id })} className="min-h-12 rounded-xl border border-border bg-white px-3 text-sm font-semibold text-slate-700 hover:border-orange-300 hover:bg-orange-50 disabled:opacity-50">
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
