import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Project } from "../../types";
import { useAttendance } from "../../data/attendance";
import { localDateKey } from "../../lib/stockholmTime";
import { useStore } from "../../data/store";
import { useSessions } from "../../data/sessions";
import { Button } from "../ui/Button";
import { Field, inputClass } from "../ui/Field";
import { Modal } from "../ui/Modal";
import { ProjectPicker } from "./ProjectPicker";
import { activityLabel, buildDayRows, NO_TARGET, rowMinutes, rowsToPayload, type DayRow, type DayRowKind } from "../../lib/activities";
import { hm } from "../attendance/shared";

const PROJECT = "project";
const NONE = "none";

// Registrera eller fördela en dag: rader med från/till och uppdrag, kategori, rast eller lunch.
// Raderna ersätter dagens närvaro och aktiviteter. Bara aktiviteten ändras om tiderna är desamma.
export function DayEditorModal({ initialDate, onClose }: { initialDate: string; onClose: () => void }) {
  const { projects } = useStore();
  const attendance = useAttendance();
  const { categories, sessions: allSessions, registerDay } = useSessions();
  const [date, setDate] = useState(initialDate);
  const entriesOn = (day: string) => attendance.myEntries.filter((e) => localDateKey(e.start_time) === day);
  const sessionsOn = (day: string) => allSessions.filter((s) => s.user_id === attendance.actor?.id && localDateKey(s.started_at) === day);
  const [rows, setRows] = useState<DayRow[]>(() => buildDayRows(entriesOn(initialDate), sessionsOn(initialDate)));
  const [reason, setReason] = useState("");
  const [picking, setPicking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = entriesOn(date).length > 0;
  const activeCategories = categories.filter((c) => c.active);

  const total = useMemo(() => rows.filter((r) => r.kind === "work").reduce((sum, r) => sum + rowMinutes(r), 0), [rows]);

  const sortedRows = useMemo(() => [...rows].sort((a, b) => a.start.localeCompare(b.start)), [rows]);
  const dayStart = sortedRows[0]?.start ?? "";
  const dayEnd = [...rows].sort((a, b) => a.end.localeCompare(b.end)).at(-1)?.end ?? "";

  async function changeDate(next: string) {
    if (!next || next > localDateKey(new Date())) return;
    setDate(next);
    setError(null);
    try {
      await attendance.ensureRange(next, next);
    } catch {
      // Dagen visas med det som redan är inläst.
    }
    setRows(buildDayRows(entriesOn(next), sessionsOn(next)));
  }

  // Hela arbetsdagens start och slut styr första radens start och sista radens slut.
  function changeDayBound(which: "start" | "end", value: string) {
    if (rows.length === 0) {
      const base = which === "start" ? { start: value, end: value >= "23:00" ? "23:59" : `${String(Number(value.slice(0, 2)) + 1).padStart(2, "0")}${value.slice(2)}` } : { start: "07:00", end: value };
      return setRows([{ key: crypto.randomUUID(), id: null, kind: "work", target: NO_TARGET, ...base }]);
    }
    setRows((list) => {
      const first = [...list].sort((a, b) => a.start.localeCompare(b.start))[0];
      const last = [...list].sort((a, b) => a.end.localeCompare(b.end)).at(-1)!;
      return list.map((r) => (which === "start" && r.key === first.key ? { ...r, start: value } : which === "end" && r.key === last.key ? { ...r, end: value } : r));
    });
  }

  const update = (key: string, patch: Partial<DayRow>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const optionOf = (row: DayRow) => (row.kind !== "work" ? row.kind : row.target.kind === "project" ? PROJECT : row.target.kind === "category" ? `cat:${row.target.categoryId}` : NONE);

  function changeOption(row: DayRow, value: string) {
    if (value === "break" || value === "lunch") return update(row.key, { kind: value as DayRowKind, target: NO_TARGET });
    if (value === PROJECT) {
      update(row.key, { kind: "work", target: { kind: "project", projectId: "", taskId: null } });
      return setPicking(row.key);
    }
    if (value.startsWith("cat:")) return update(row.key, { kind: "work", target: { kind: "category", categoryId: value.slice(4) } });
    update(row.key, { kind: "work", target: NO_TARGET });
  }

  function addRow() {
    const last = [...rows].sort((a, b) => a.start.localeCompare(b.start)).at(-1);
    const start = last?.end ?? "07:00";
    const [h, m] = start.split(":").map(Number);
    const end = `${String(Math.min(h + 1, 23)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    setRows((list) => [...list, { key: crypto.randomUUID(), id: null, kind: "work", start, end, target: NO_TARGET }]);
  }

  async function save() {
    const result = rowsToPayload(date, rows);
    if (!result.ok) return setError(result.error);
    setBusy(true);
    setError(null);
    try {
      await registerDay(date, result.payload, reason);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dagen kunde inte sparas.");
    } finally {
      setBusy(false);
    }
  }

  const pickingRow = rows.find((r) => r.key === picking);
  const labelOf = (row: DayRow) => (row.target.kind === "project" && row.target.projectId ? activityLabel(row.target, projects, categories) : "Välj uppdrag");

  return (
    <Modal open onClose={() => !busy && onClose()} title="Registrera tid" wide>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
          <Field label="Datum"><input type="date" className={inputClass} max={localDateKey(new Date())} value={date} onChange={(e) => void changeDate(e.target.value)} /></Field>
          <Field label="Arbetsdagen börjar"><input type="time" className={inputClass} value={dayStart} onChange={(e) => e.target.value && changeDayBound("start", e.target.value)} /></Field>
          <Field label="Arbetsdagen slutar"><input type="time" className={inputClass} value={dayEnd} onChange={(e) => e.target.value && changeDayBound("end", e.target.value)} /></Field>
        </div>
        <div>
          <div className="mb-1 text-sm font-medium text-slate-700">Vad gjorde du under dagen?</div>
          <p className="text-xs text-slate-500">
            Koppla uppdrag eller kategorier till tiderna. Till exempel uppdrag 06:00–10:00, ett annat uppdrag 10:00–15:00, rast 15:00–16:00 och kontor resten. Rast och lunch räknas inte som arbetstid.
          </p>
        </div>
        {existing && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Det finns redan tid registrerad den här dagen. Den visas nedan och ersätts när du sparar.</p>}
        <ul className="space-y-2">
          {sortedRows.map((row) => (
            <li key={row.key} className="grid grid-cols-[auto_auto_1fr_auto] items-center gap-2 rounded-lg border border-border p-2">
              <input aria-label="Från" type="time" className={`${inputClass} w-28`} value={row.start} onChange={(e) => update(row.key, { start: e.target.value })} />
              <input aria-label="Till" type="time" className={`${inputClass} w-28`} value={row.end} onChange={(e) => update(row.key, { end: e.target.value })} />
              <div className="min-w-0 space-y-1">
                <select aria-label="Aktivitet" className={inputClass} value={optionOf(row)} onChange={(e) => changeOption(row, e.target.value)}>
                  <option value={PROJECT}>Uppdrag (projekt)</option>
                  {activeCategories.map((c) => <option key={c.id} value={`cat:${c.id}`}>{c.label}</option>)}
                  {row.target.kind === "category" && !activeCategories.some((c) => c.id === (row.target as { categoryId: string }).categoryId) && (
                    <option value={`cat:${row.target.categoryId}`}>{activityLabel(row.target, projects, categories)} (inaktiv)</option>
                  )}
                  <option value={NONE}>Ospecificerat arbete</option>
                  <option value="break">Rast</option>
                  <option value="lunch">Lunch</option>
                </select>
                {row.kind === "work" && row.target.kind === "project" && (
                  <button type="button" className="block max-w-full truncate text-left text-xs font-medium text-orange-700 hover:underline" onClick={() => setPicking(row.key)}>{labelOf(row)}</button>
                )}
              </div>
              <button type="button" aria-label="Ta bort rad" className="text-slate-400 hover:text-red-600" onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between">
          <Button type="button" variant="secondary" onClick={addRow}><Plus size={15} /> Lägg till rad</Button>
          <span className="text-sm text-slate-600">Arbetstid: <strong>{hm(total)}</strong></span>
        </div>
        {existing && (
          <Field label="Orsak (krävs om tiderna ändras)">
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="T.ex. glömde stämpla rast" />
          </Field>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Avbryt</Button>
          <Button type="button" disabled={busy} onClick={() => void save()}>{busy ? "Sparar..." : "Spara dagen"}</Button>
        </div>
      </div>
      <Modal open={Boolean(pickingRow)} onClose={() => setPicking(null)} title="Välj uppdrag">
        <ProjectPicker value={null} includeClosedOnSearch={false} onChange={(project: Project | null) => { if (project && pickingRow) update(pickingRow.key, { target: { kind: "project", projectId: project.id, taskId: null } }); setPicking(null); }} />
      </Modal>
    </Modal>
  );
}
