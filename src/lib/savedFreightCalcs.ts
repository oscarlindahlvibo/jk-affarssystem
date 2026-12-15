import {
  deleteFreightCalculation, insertFreightCalculation, listCustomerFreightCalculations, listFreightCalculations, updateFreightCalculation,
  type FreightCalculationRow,
} from "../data/supabaseRepository";
import type { FreightCalculationInput, FreightCalculationResult } from "./freightCalculator";
import type { FreightForm } from "./freightForm";
import { isSupabaseConfigured } from "./supabase";

/** Det kunden får se. Innehåller aldrig kostnader, påslag eller marginal, bara utpriser. */
export interface CustomerFreightSummary {
  category: string | null;
  distanceKm: number;
  requirements: string[];
  crane: string | null;
  zone: string | null;
  lines: Array<{ label: string; amount: number }>;
  total: number;
  complete: boolean;
}

export interface SavedFreightCalc {
  id: string;
  name: string;
  savedAt: string;
  createdBy: string;
  createdByName: string;
  projectId: string | null;
  customerId: string | null;
  form: FreightForm;
  /** Indata som beräknades. Räknas om mot gällande priser vid jämförelse. */
  input: FreightCalculationInput;
  summary: CustomerFreightSummary;
  total: number;
  complete: boolean;
  shareOrg: boolean;
  shareCustomer: boolean;
}

export interface SharedFreightCalcView {
  id: string;
  name: string;
  savedAt: string;
  createdByName: string;
  summary: CustomerFreightSummary;
}

export function buildCustomerSummary(result: FreightCalculationResult, distanceKm: number): CustomerFreightSummary {
  const requirements = [
    result.requirements.followVehicle && "Följebil",
    result.requirements.vtl && "VTL",
    result.requirements.permit && "Dispens",
    result.requirements.routeCheck && "Vägrekning",
  ].filter((entry): entry is string => Boolean(entry));
  return {
    category: result.selectedCategory ? `Kategori ${result.selectedCategory.id} · ${result.selectedCategory.name}` : null,
    distanceKm: Number.isFinite(distanceKm) ? Math.round(distanceKm) : 0,
    requirements,
    crane: result.effectiveCrane?.label ?? null,
    zone: result.zone ? `${result.zone.country}, ${result.zone.name}` : null,
    lines: result.lines.map((line) => ({ label: line.label, amount: line.amount })),
    total: result.total,
    complete: result.complete,
  };
}

// I demoläge (utan databas) sparas beräkningarna i webbläsaren, och delning gäller bara den webbläsaren.
const LOCAL_KEY = "jk-saved-freight-calcs-v2";

function readLocal(): SavedFreightCalc[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(LOCAL_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as SavedFreightCalc[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(list: SavedFreightCalc[]) {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 100)));
  } catch {
    /* lagring full eller blockerad */
  }
}

function fromRow(row: FreightCalculationRow): SavedFreightCalc {
  return {
    id: row.id,
    name: row.name,
    savedAt: row.created_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    projectId: row.project_id,
    customerId: row.customer_id,
    form: row.form as FreightForm,
    input: row.input as FreightCalculationInput,
    summary: row.summary as CustomerFreightSummary,
    total: Number(row.total),
    complete: row.complete,
    shareOrg: row.share_org,
    shareCustomer: row.share_customer,
  };
}

/** Egna beräkningar och de kollegor delat med dig. */
export async function listCalcs(userId: string): Promise<SavedFreightCalc[]> {
  if (isSupabaseConfigured) return (await listFreightCalculations()).map(fromRow);
  return readLocal().filter((calc) => calc.createdBy === userId || calc.shareOrg);
}

export interface NewCalc {
  name: string;
  projectId: string | null;
  customerId: string | null;
  form: FreightForm;
  input: FreightCalculationInput;
  summary: CustomerFreightSummary;
  shareOrg: boolean;
  shareCustomer: boolean;
}

export async function saveCalc(calc: NewCalc, who: { orgId: string; userId: string; userName: string }): Promise<SavedFreightCalc> {
  const shareCustomer = calc.shareCustomer && Boolean(calc.customerId);
  if (isSupabaseConfigured) {
    const row = await insertFreightCalculation({
      org_id: who.orgId,
      created_by: who.userId,
      created_by_name: who.userName,
      name: calc.name,
      project_id: calc.projectId,
      customer_id: calc.customerId,
      form: calc.form,
      input: calc.input,
      summary: calc.summary,
      total: calc.summary.total,
      complete: calc.summary.complete,
      share_org: calc.shareOrg,
      share_customer: shareCustomer,
    });
    return fromRow(row);
  }
  const saved: SavedFreightCalc = {
    id: crypto.randomUUID(),
    name: calc.name,
    savedAt: new Date().toISOString(),
    createdBy: who.userId,
    createdByName: who.userName,
    projectId: calc.projectId,
    customerId: calc.customerId,
    form: calc.form,
    input: calc.input,
    summary: calc.summary,
    total: calc.summary.total,
    complete: calc.summary.complete,
    shareOrg: calc.shareOrg,
    shareCustomer,
  };
  writeLocal([saved, ...readLocal()]);
  return saved;
}

export async function updateSharing(id: string, sharing: { customerId: string | null; shareOrg: boolean; shareCustomer: boolean }): Promise<void> {
  const shareCustomer = sharing.shareCustomer && Boolean(sharing.customerId);
  if (isSupabaseConfigured) {
    await updateFreightCalculation(id, { customer_id: sharing.customerId, share_org: sharing.shareOrg, share_customer: shareCustomer });
    return;
  }
  writeLocal(readLocal().map((calc) => (calc.id === id ? { ...calc, customerId: sharing.customerId, shareOrg: sharing.shareOrg, shareCustomer } : calc)));
}

export async function removeCalc(id: string): Promise<void> {
  if (isSupabaseConfigured) {
    await deleteFreightCalculation(id);
    return;
  }
  writeLocal(readLocal().filter((calc) => calc.id !== id));
}

/** Kundportalen: bara det som delats med kunden, och bara kundsäkra uppgifter. */
export async function listSharedForCustomer(customerId: string): Promise<SharedFreightCalcView[]> {
  if (isSupabaseConfigured) {
    return (await listCustomerFreightCalculations()).map((row) => ({
      id: row.id, name: row.name, savedAt: row.created_at, createdByName: row.created_by_name, summary: row.summary as CustomerFreightSummary,
    }));
  }
  return readLocal()
    .filter((calc) => calc.shareCustomer && calc.customerId === customerId)
    .map((calc) => ({ id: calc.id, name: calc.name, savedAt: calc.savedAt, createdByName: calc.createdByName, summary: calc.summary }));
}
