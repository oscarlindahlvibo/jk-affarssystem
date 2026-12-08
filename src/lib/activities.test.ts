import { describe, expect, it } from "vitest";
import type { AssignmentSession, AttendanceEntry } from "../types";
import { buildDayRows, dayTimeline, NO_TARGET, rowsToPayload, sameTarget, type DayRow } from "./activities";
import { zonedTimeToUtc } from "./stockholmTime";

const at = (time: string, date = "2026-10-13") => zonedTimeToUtc(date, time).toISOString();

function entry(id: string, type: AttendanceEntry["entry_type"], start: string, end: string | null): AttendanceEntry {
  return { id, org_id: "o", user_id: "u", entry_type: type, start_time: at(start), end_time: end ? at(end) : null, total_minutes: 0, source: "clock", comment: "", created_by: null, created_at: "", updated_at: "", edited_by: null, edited_at: null } as AttendanceEntry;
}

function session(id: string, start: string, end: string | null, target: { project?: string; category?: string }): AssignmentSession {
  return { id, org_id: "o", user_id: "u", project_id: target.project ?? null, category_id: target.category ?? null, task_id: null, started_at: at(start), ended_at: end ? at(end) : null, waiting_started_at: null, waiting_minutes: 0, report_id: null, created_at: "" };
}

describe("dagens tidslinje", () => {
  it("delar arbetspasset på aktiviteter och visar rast för sig", () => {
    const entries = [entry("a", "work", "06:00", "15:00"), entry("b", "break", "15:00", "16:00"), entry("c", "work", "16:00", "18:00")];
    const sessions = [session("s1", "06:00", "10:00", { project: "p1" }), session("s2", "10:00", "15:00", { project: "p2" }), session("s3", "16:00", "18:00", { category: "kontor" })];
    const timeline = dayTimeline(entries, sessions, Date.now());
    expect(timeline.map((t) => [t.kind, t.start, t.end, t.minutes])).toEqual([
      ["work", "06:00", "10:00", 240],
      ["work", "10:00", "15:00", 300],
      ["break", "15:00", "16:00", 60],
      ["work", "16:00", "18:00", 120],
    ]);
    expect(timeline[0].target).toEqual({ kind: "project", projectId: "p1", taskId: null });
    expect(timeline[3].target).toEqual({ kind: "category", categoryId: "kontor" });
  });

  it("ett aktivitetspass som löper över en rast delas i två delar utan rasten", () => {
    const entries = [entry("a", "work", "10:00", "15:00"), entry("b", "break", "15:00", "16:00"), entry("c", "work", "16:00", "18:00")];
    const timeline = dayTimeline(entries, [session("s", "10:00", "18:00", { project: "p1" })], Date.now());
    expect(timeline.filter((t) => t.kind === "work").map((t) => [t.start, t.end, t.minutes])).toEqual([["10:00", "15:00", 300], ["16:00", "18:00", 120]]);
  });

  it("arbetstid utan aktivitet blir ospecificerad", () => {
    const timeline = dayTimeline([entry("a", "work", "07:00", "12:00")], [session("s", "09:00", "10:00", { category: "kontor" })], Date.now());
    expect(timeline.map((t) => [t.start, t.end, t.session?.id ?? null])).toEqual([["07:00", "09:00", null], ["09:00", "10:00", "s"], ["10:00", "12:00", null]]);
  });

  it("pågående pass visas som pågår", () => {
    const now = new Date(at("11:00")).getTime();
    const timeline = dayTimeline([entry("a", "work", "08:00", null)], [session("s", "08:00", null, { project: "p1" })], now);
    expect(timeline).toHaveLength(1);
    expect(timeline[0].end).toBeNull();
    expect(timeline[0].minutes).toBe(180);
  });
});

describe("dagredigeraren", () => {
  it("bygger rader av befintlig dag och tillbaka till samma tidpunkter", () => {
    const entries = [entry("a", "work", "06:00", "15:00"), entry("b", "break", "15:00", "16:00"), entry("c", "work", "16:00", "18:00")];
    const sessions = [session("s1", "06:00", "10:00", { project: "p1" }), session("s2", "10:00", "15:00", { category: "kontor" })];
    const rows = buildDayRows(entries, sessions);
    expect(rows.map((r) => [r.kind, r.start, r.end, r.id])).toEqual([["work", "06:00", "10:00", "s1"], ["work", "10:00", "15:00", "s2"], ["break", "15:00", "16:00", null], ["work", "16:00", "18:00", null]]);
    const result = rowsToPayload("2026-10-13", rows);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload[0]).toMatchObject({ id: "s1", kind: "work", project_id: "p1", category_id: null, start: at("06:00"), end: at("10:00") });
      expect(result.payload[2]).toMatchObject({ kind: "break", project_id: null, category_id: null });
    }
  });

  const row = (start: string, end: string, extra: Partial<DayRow> = {}): DayRow => ({ key: start, id: null, kind: "work", start, end, target: NO_TARGET, ...extra });

  it("avvisar överlapp, omvända tider och tomma dagar", () => {
    expect(rowsToPayload("2026-10-13", []).ok).toBe(false);
    expect(rowsToPayload("2026-10-13", [row("10:00", "09:00")])).toMatchObject({ ok: false });
    expect(rowsToPayload("2026-10-13", [row("07:00", "10:00"), row("09:30", "12:00")])).toMatchObject({ ok: false, error: "Raderna överlappar varandra." });
    expect(rowsToPayload("2026-10-13", [row("07:00", "10:00"), row("10:00", "12:00")]).ok).toBe(true);
  });

  it("kräver valt uppdrag när raden är ett uppdrag", () => {
    expect(rowsToPayload("2026-10-13", [row("07:00", "10:00", { target: { kind: "project", projectId: "", taskId: null } })])).toMatchObject({ ok: false });
  });

  it("jämför mål", () => {
    expect(sameTarget({ kind: "project", projectId: "a", taskId: null }, { kind: "project", projectId: "a", taskId: null })).toBe(true);
    expect(sameTarget({ kind: "project", projectId: "a", taskId: null }, { kind: "project", projectId: "a", taskId: "t" })).toBe(false);
    expect(sameTarget({ kind: "category", categoryId: "a" }, { kind: "project", projectId: "a", taskId: null })).toBe(false);
  });
});
