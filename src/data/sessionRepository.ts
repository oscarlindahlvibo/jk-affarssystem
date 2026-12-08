import { supabase } from "../lib/supabase";
import type { ActivityCategory, AssignmentSession } from "../types";
import type { WorkReportInput } from "../lib/workReportEngine";
import type { DayRowPayload } from "../lib/activities";
import { friendlyError, pageAll } from "./pageAll";

function client() {
  if (!supabase) throw new Error("Databasen är inte tillgänglig.");
  return supabase;
}

function check(error: { message: string } | null) {
  if (error) throw new Error(friendlyError(error.message));
}

// Aktivitetspass sedan ett datum (egna, och för behöriga hela personalens), med pågående först.
export async function loadSessions(sinceIso: string): Promise<AssignmentSession[]> {
  const db = client();
  return pageAll<AssignmentSession>(
    (from, to) => db.from("assignment_sessions").select("*").or(`ended_at.is.null,started_at.gte.${sinceIso}`).order("started_at", { ascending: false }).order("id").range(from, to),
    20000
  );
}

export async function loadCategories(): Promise<ActivityCategory[]> {
  const { data, error } = await client().from("activity_categories").select("id, org_id, label, active, sort_order").order("sort_order").order("label");
  check(error);
  return (data ?? []) as ActivityCategory[];
}

export async function rpcActivitySwitch(args: { id: string; projectId: string | null; taskId: string | null; categoryId: string | null }) {
  const { error } = await client().rpc("activity_switch", { p_id: args.id, p_project_id: args.projectId, p_task_id: args.taskId, p_category_id: args.categoryId });
  check(error);
}

export async function rpcActivityReport(id: string, report: WorkReportInput) {
  const { error } = await client().rpc("activity_report", { p_id: id, p_report: report });
  check(error);
}

export async function rpcDayRegister(date: string, rows: DayRowPayload[], reason: string) {
  const { error } = await client().rpc("day_register", { p_date: date, p_rows: rows, p_reason: reason.trim() || null });
  check(error);
}

export async function insertCategory(orgId: string, label: string, sortOrder: number) {
  const { error } = await client().from("activity_categories").insert({ org_id: orgId, label: label.trim(), sort_order: sortOrder });
  check(error);
}

export async function updateCategory(id: string, patch: Partial<Pick<ActivityCategory, "label" | "active" | "sort_order">>) {
  const { error } = await client().from("activity_categories").update({ ...patch, ...(patch.label !== undefined ? { label: patch.label.trim() } : {}), updated_at: new Date().toISOString() }).eq("id", id);
  check(error);
}

export async function deleteCategory(id: string) {
  const { error } = await client().from("activity_categories").delete().eq("id", id);
  check(error);
}
