import { useMemo, useState } from "react";
import { CalendarPlus, CheckCircle2, FilePlus2, Pencil } from "lucide-react";
import type { AttendanceEntry, Project } from "../../types";
import { useAttendance } from "../../data/attendance";
import { useSessions } from "../../data/sessions";
import { useStore } from "../../data/store";
import { useNow } from "../time/useNow";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { WorkReportModal } from "../reports/WorkReportModal";
import { DayEditorModal } from "./DayEditorModal";
import { activityLabel, dayTimeline } from "../../lib/activities";
import { addDays, localDateKey } from "../../lib/stockholmTime";
import { hm, workedMinutes } from "../attendance/shared";

const WEEKDAYS = ["söndag", "måndag", "tisdag", "onsdag", "torsdag", "fredag", "lördag"];
const dayLabel = (key: string) => `${WEEKDAYS[new Date(`${key}T12:00:00Z`).getUTCDay()]} ${key.slice(5)}`;

interface ReportTarget {
  id: string;
  project: Project;
  hours: number;
  start: string;
  end: string;
  taskId: string | null;
}

export function MyDays({ entries, onRequestCorrection }: { entries: AttendanceEntry[]; onRequestCorrection: () => void }) {
  const attendance = useAttendance();
  const { sessions, categories, report } = useSessions();
  const { projects } = useStore();
  const now = useNow(entries.some((e) => !e.end_time), 30000);
  const [days, setDays] = useState(14);
  const [editing, setEditing] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const mySessions = useMemo(() => sessions.filter((s) => s.user_id === attendance.actor?.id), [sessions, attendance.actor]);

  const grouped = useMemo(() => {
    const map = new Map<string, AttendanceEntry[]>();
    const limit = addDays(localDateKey(now), -days);
    for (const e of [...entries].sort((a, b) => b.start_time.localeCompare(a.start_time))) {
      const key = localDateKey(e.start_time);
      if (key < limit) continue;
      map.set(key, [...(map.get(key) ?? []), e]);
    }
    return [...map.entries()];
  }, [entries, days, now]);

  const sessionsOn = (day: string) => mySessions.filter((s) => localDateKey(s.started_at) === day);

  return (
    <Panel
      title="Mina dagar"
      action={
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => setEditing(localDateKey(new Date()))}><CalendarPlus size={15} /> Registrera tid</Button>
        </div>
      }
    >
      {grouped.length === 0 && <p className="text-sm text-slate-500">Inga pass de senaste {days} dagarna.</p>}
      <div className="space-y-5">
        {grouped.map(([day, list]) => {
          const timeline = dayTimeline(list, sessionsOn(day), now);
          return (
            <div key={day}>
              <div className="flex items-center justify-between border-b border-border pb-1 text-sm font-semibold text-slate-700">
                <span>{dayLabel(day)}</span>
                <span className="flex items-center gap-3">
                  {hm(workedMinutes(list, day, day, now))}
                  {list.every((e) => e.end_time) && (
                    <button type="button" aria-label="Ändra dagen" title="Ändra dagen" className="text-slate-400 hover:text-slate-700" onClick={() => setEditing(day)}><Pencil size={15} /></button>
                  )}
                </span>
              </div>
              <ul className="divide-y divide-border">
                {timeline.map((item) => {
                  const session = item.session;
                  const project = session?.project_id ? projects.find((p) => p.id === session.project_id) : undefined;
                  return (
                    <li key={item.key} className="flex items-center gap-3 py-2 text-sm">
                      <span className="w-24 shrink-0 font-medium text-slate-700">{item.start}–{item.end ?? "pågår"}</span>
                      {item.kind === "work" ? (
                        <span className={`min-w-0 flex-1 truncate ${session ? "text-slate-800" : "text-slate-400"}`}>{activityLabel(item.target, projects, categories)}</span>
                      ) : (
                        <span className="flex-1"><span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">{item.kind === "lunch" ? "Lunch" : "Rast"}</span></span>
                      )}
                      <span className="shrink-0 text-slate-600">{item.end ? hm(item.minutes) : ""}</span>
                      {project && session && item.end && (
                        session.report_id ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-emerald-700"><CheckCircle2 size={14} /> Rapporterad</span>
                        ) : (
                          <button
                            type="button"
                            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-orange-700 hover:underline"
                            onClick={() => setReporting({ id: session.id, project, hours: Math.round((item.minutes / 60) * 100) / 100, start: item.start, end: item.end ?? item.start, taskId: session.task_id })}
                          >
                            <FilePlus2 size={14} /> Rapportera
                          </button>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {days < 90 && <Button type="button" variant="ghost" onClick={() => setDays(90)}>Visa 90 dagar</Button>}
        <button type="button" className="text-xs text-slate-500 hover:text-slate-800 hover:underline" onClick={onRequestCorrection}>Begär rättelse av tid</button>
      </div>

      {editing && <DayEditorModal initialDate={editing} onClose={() => setEditing(null)} />}
      {reporting && (
        <WorkReportModal
          project={reporting.project}
          report={null}
          title="Rapportera uppdraget"
          prefill={{ hours: reporting.hours, waitingHours: 0, taskId: reporting.taskId, start: reporting.start, end: reporting.end }}
          hint="Tid och klockslag kommer från din stämpling. Lägg till körsträcka och väntetid. Du kan ändra allt innan du sparar."
          lockPerformer
          onSubmitReport={(input) => report(reporting.id, input)}
          onClose={() => setReporting(null)}
        />
      )}
    </Panel>
  );
}
