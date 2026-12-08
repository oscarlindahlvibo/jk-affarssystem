// Aktiviteter på stämpelklockan: tid på ett uppdrag (projekt) eller en kategori (Kontor, Lager ...).
// Ren TypeScript för att bygga dagens tidslinje och raderna i dagredigeraren. Servern (day_register,
// activity_switch i supabase/migrations/0037_activities.sql) validerar och sparar.
import type { ActivityCategory, AssignmentSession, AttendanceEntry } from "../types";
import { localTimeKey, zonedTimeToUtc } from "./stockholmTime";

export type ActivityTarget =
  | { kind: "project"; projectId: string; taskId: string | null }
  | { kind: "category"; categoryId: string }
  | { kind: "none" };

export type DayRowKind = "work" | "break" | "lunch";

export interface DayRow {
  // Stabil nyckel i gränssnittet.
  key: string;
  // Id på befintligt aktivitetspass (behåller kopplingen till en rapport).
  id: string | null;
  kind: DayRowKind;
  start: string; // HH:MM, svensk tid
  end: string; // HH:MM
  target: ActivityTarget;
}

export const NO_TARGET: ActivityTarget = { kind: "none" };

export function targetOfSession(session: Pick<AssignmentSession, "project_id" | "category_id" | "task_id">): ActivityTarget {
  if (session.project_id) return { kind: "project", projectId: session.project_id, taskId: session.task_id };
  if (session.category_id) return { kind: "category", categoryId: session.category_id };
  return NO_TARGET;
}

export function sameTarget(a: ActivityTarget, b: ActivityTarget): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "project" && b.kind === "project") return a.projectId === b.projectId && (a.taskId ?? null) === (b.taskId ?? null);
  if (a.kind === "category" && b.kind === "category") return a.categoryId === b.categoryId;
  return true;
}

export function activityLabel(
  target: ActivityTarget,
  projects: { id: string; project_number: string; name: string }[],
  categories: Pick<ActivityCategory, "id" | "label">[]
): string {
  if (target.kind === "project") {
    const project = projects.find((p) => p.id === target.projectId);
    return project ? `${project.project_number} ${project.name}` : "Uppdrag";
  }
  if (target.kind === "category") return categories.find((c) => c.id === target.categoryId)?.label ?? "Kategori";
  return "Ospecificerat arbete";
}

const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const ms = (iso: string) => new Date(iso).getTime();

interface Piece {
  kind: DayRowKind;
  startMs: number;
  endMs: number;
  session: AssignmentSession | null;
  // Pågår fortfarande (hör till ett öppet närvaropass).
  open: boolean;
}

// Dagens tidslinje: arbetspass delas på aktivitetspassen som ligger inom dem, rast/lunch visas för sig och
// arbetstid utan aktivitet blir "ospecificerat". Pågående pass räknas fram till nowMs.
export function dayPieces(entries: AttendanceEntry[], sessions: AssignmentSession[], nowMs: number): Piece[] {
  const pieces: Piece[] = [];
  const ordered = [...entries].sort((a, b) => ms(a.start_time) - ms(b.start_time));
  for (const entry of ordered) {
    const start = ms(entry.start_time);
    const end = entry.end_time ? ms(entry.end_time) : nowMs;
    if (end <= start) continue;
    if (entry.entry_type !== "work") {
      pieces.push({ kind: entry.entry_type, startMs: start, endMs: end, session: null, open: !entry.end_time });
      continue;
    }
    let cursor = start;
    const inside = sessions
      .filter((s) => ms(s.started_at) < end && (s.ended_at ? ms(s.ended_at) : nowMs) > start)
      .sort((a, b) => ms(a.started_at) - ms(b.started_at));
    for (const session of inside) {
      const from = Math.max(ms(session.started_at), cursor);
      const to = Math.min(session.ended_at ? ms(session.ended_at) : nowMs, end);
      if (to <= from) continue;
      if (from > cursor) pieces.push({ kind: "work", startMs: cursor, endMs: from, session: null, open: false });
      pieces.push({ kind: "work", startMs: from, endMs: to, session, open: !entry.end_time && to === end });
      cursor = to;
    }
    if (cursor < end) pieces.push({ kind: "work", startMs: cursor, endMs: end, session: null, open: !entry.end_time });
  }
  return pieces;
}

export interface TimelineItem {
  key: string;
  kind: DayRowKind;
  start: string;
  end: string | null; // null = pågår
  minutes: number;
  session: AssignmentSession | null;
  target: ActivityTarget;
}

export function dayTimeline(entries: AttendanceEntry[], sessions: AssignmentSession[], nowMs: number): TimelineItem[] {
  return dayPieces(entries, sessions, nowMs).map((piece) => ({
    key: `${piece.kind}-${piece.startMs}`,
    kind: piece.kind,
    start: localTimeKey(new Date(piece.startMs)),
    end: piece.open ? null : localTimeKey(new Date(piece.endMs)),
    minutes: Math.max(Math.floor((piece.endMs - piece.startMs) / 60000), 0),
    session: piece.session,
    target: piece.session ? targetOfSession(piece.session) : NO_TARGET,
  }));
}

// Rader till dagredigeraren från dagens befintliga närvaro och aktivitetspass.
export function buildDayRows(entries: AttendanceEntry[], sessions: AssignmentSession[]): DayRow[] {
  return dayPieces(entries.filter((e) => e.end_time), sessions.filter((s) => s.ended_at), 0).map((piece, index) => ({
    key: `row-${index}-${piece.startMs}`,
    id: piece.session?.id ?? null,
    kind: piece.kind,
    start: localTimeKey(new Date(piece.startMs)),
    end: localTimeKey(new Date(piece.endMs)),
    target: piece.session ? targetOfSession(piece.session) : NO_TARGET,
  }));
}

export interface DayRowPayload {
  id: string | null;
  kind: DayRowKind;
  start: string;
  end: string;
  project_id: string | null;
  task_id: string | null;
  category_id: string | null;
}

// Kontrollerar raderna och gör om dem till tidpunkter för servern. Returnerar felmeddelande på svenska vid fel.
export function rowsToPayload(date: string, rows: DayRow[]): { ok: true; payload: DayRowPayload[] } | { ok: false; error: string } {
  if (rows.length === 0) return { ok: false, error: "Lägg till minst en rad." };
  const sorted = [...rows].sort((a, b) => toMin(a.start) - toMin(b.start));
  let previousEnd = -1;
  for (const row of sorted) {
    if (!/^\d{2}:\d{2}$/.test(row.start) || !/^\d{2}:\d{2}$/.test(row.end)) return { ok: false, error: "Fyll i start- och sluttid på alla rader." };
    if (toMin(row.end) <= toMin(row.start)) return { ok: false, error: `Sluttiden måste vara efter starttiden (${row.start}–${row.end}).` };
    if (toMin(row.start) < previousEnd) return { ok: false, error: "Raderna överlappar varandra." };
    previousEnd = toMin(row.end);
    if (row.kind === "work" && row.target.kind === "project" && !row.target.projectId) return { ok: false, error: "Välj uppdrag på raden." };
    if (row.kind === "work" && row.target.kind === "category" && !row.target.categoryId) return { ok: false, error: "Välj kategori på raden." };
  }
  const payload = sorted.map((row): DayRowPayload => ({
    id: row.id,
    kind: row.kind,
    start: zonedTimeToUtc(date, row.start).toISOString(),
    end: zonedTimeToUtc(date, row.end).toISOString(),
    project_id: row.kind === "work" && row.target.kind === "project" ? row.target.projectId : null,
    task_id: row.kind === "work" && row.target.kind === "project" ? row.target.taskId : null,
    category_id: row.kind === "work" && row.target.kind === "category" ? row.target.categoryId : null,
  }));
  return { ok: true, payload };
}

export function rowMinutes(row: Pick<DayRow, "start" | "end">): number {
  return Math.max(toMin(row.end) - toMin(row.start), 0);
}

