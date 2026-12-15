import { useCallback, useEffect, useMemo, useState } from "react";
import { Bookmark, Building2, FileText, Trash2, Users } from "lucide-react";
import { useStore } from "../../data/store";
import { useAuth } from "../../lib/auth";
import { calculateFreight, type FreightCalculationInput, type FreightCalculationResult } from "../../lib/freightCalculator";
import type { FreightForm } from "../../lib/freightForm";
import { buildCustomerSummary, listCalcs, removeCalc, saveCalc, updateSharing, type SavedFreightCalc } from "../../lib/savedFreightCalcs";
import type { Project } from "../../types";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/Field";
import { money } from "./FreightResult";

/**
 * Sparar beräkningen i databasen. Skaparen ser den alltid; den kan delas med kollegor och/eller en kund.
 * Kunden ser bara ekipage, ingående tjänster och utpriser, aldrig kostnader eller marginal.
 */
export function SavedCalculations({
  project,
  form,
  input,
  result,
  disabled,
  onOpen,
}: {
  project?: Project;
  form: FreightForm;
  input: FreightCalculationInput;
  result: FreightCalculationResult;
  disabled: boolean;
  onOpen: (calc: SavedFreightCalc) => void;
}) {
  const { customers, freightCalculatorConfig: config } = useStore();
  const { currentProfile } = useAuth();
  const userId = currentProfile?.id ?? "";
  const [calcs, setCalcs] = useState<SavedFreightCalc[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [shareOrg, setShareOrg] = useState(false);
  const [customerId, setCustomerId] = useState(project?.customer_id ?? "");
  const [shareCustomer, setShareCustomer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setCalcs(await listCalcs(userId));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Kunde inte läsa sparade beräkningar.");
    }
  }, [userId]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const customerName = (id: string | null) => customers.find((customer) => customer.id === id)?.company_name ?? "kund";
  const selectedCustomer = customers.find((customer) => customer.id === customerId);
  const customerEnabled = Boolean(selectedCustomer?.freight_calculator_enabled);

  async function save() {
    if (!currentProfile || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const finalName = name.trim() || `${result.selectedCategory?.name ?? "Beräkning"} ${form.distanceKm} km`;
      await saveCalc(
        {
          name: finalName,
          projectId: project?.id ?? null,
          customerId: customerId || null,
          form,
          input,
          summary: buildCustomerSummary(result, input.distanceKm),
          shareOrg,
          shareCustomer: shareCustomer && Boolean(customerId),
        },
        { orgId: currentProfile.org_id, userId: currentProfile.id, userName: currentProfile.full_name }
      );
      setName("");
      setMessage({ kind: "ok", text: `Sparade "${finalName}".` });
      await reload();
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Kunde inte spara." });
    } finally {
      setBusy(false);
    }
  }

  async function changeSharing(calc: SavedFreightCalc, next: { customerId: string | null; shareOrg: boolean; shareCustomer: boolean }) {
    try {
      await updateSharing(calc.id, next);
      await reload();
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Kunde inte ändra delningen." });
    }
  }

  async function remove(calc: SavedFreightCalc) {
    try {
      await removeCalc(calc.id);
      setCompareIds((prev) => prev.filter((id) => id !== calc.id));
      await reload();
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Kunde inte ta bort." });
    }
  }

  const compared = useMemo(
    () => calcs.filter((calc) => compareIds.includes(calc.id)).map((calc) => ({ calc, result: calculateFreight(calc.input, config) })),
    [calcs, compareIds, config]
  );
  const isOwner = (calc: SavedFreightCalc) => calc.createdBy === userId || currentProfile?.role === "admin";

  return (
    <div className="space-y-3 rounded-xl border border-border bg-white p-3 shadow-sm">
      <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><Bookmark size={14} /> Spara och dela</h4>
      <div className="flex gap-2">
        <input className={inputClass} placeholder="Namn på beräkningen" value={name} onChange={(event) => setName(event.target.value)} aria-label="Namn på beräkningen" />
        <Button type="button" variant="secondary" disabled={disabled || busy} onClick={() => void save()}>{busy ? "Sparar…" : "Spara"}</Button>
      </div>
      <div className="space-y-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="accent-orange-500" checked={shareOrg} onChange={(event) => setShareOrg(event.target.checked)} />
          <Users size={13} /> Dela med kollegor
        </label>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2">
            <Building2 size={13} />
            <select className={`${inputClass} py-1 text-xs`} value={customerId} onChange={(event) => { setCustomerId(event.target.value); if (!event.target.value) setShareCustomer(false); }} aria-label="Kund">
              <option value="">Ingen kund</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>{customer.company_name}</option>
              ))}
            </select>
          </label>
          {customerId && (
            <label className="flex items-center gap-2 pl-6">
              <input type="checkbox" className="accent-orange-500" checked={shareCustomer} disabled={!customerEnabled} onChange={(event) => setShareCustomer(event.target.checked)} />
              Dela med kunden (utan interna priser)
            </label>
          )}
          {customerId && !customerEnabled && <p className="pl-6 text-amber-700">Räknesnurran är inte aktiverad i kundportalen för {selectedCustomer?.company_name}. Slå på den på kundens sida för att kunna dela.</p>}
          {shareCustomer && customerEnabled && <p className="pl-6 text-slate-500">Kunden ser ekipage, ingående tjänster och slutpris. Kostnader och marginal visas aldrig.</p>}
        </div>
        <p className="text-slate-400">Du ser alltid dina egna beräkningar. Delar du dem ser kollegor eller kunden dem också.</p>
      </div>
      {message && <p className={`text-xs ${message.kind === "ok" ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
      {loadError && <p className="text-xs text-red-600">{loadError}</p>}

      {calcs.length > 0 && (
        <div className="space-y-2 border-t border-border pt-2">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><FileText size={14} /> Sparade beräkningar</h4>
          <ul className="divide-y divide-border text-sm">
            {calcs.slice(0, 12).map((calc) => {
              const mine = calc.createdBy === userId;
              return (
                <li key={calc.id} className="py-1.5">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="accent-orange-500" aria-label={`Jämför ${calc.name}`} checked={compareIds.includes(calc.id)} onChange={(event) => setCompareIds((prev) => (event.target.checked ? [...prev, calc.id].slice(-3) : prev.filter((id) => id !== calc.id)))} />
                    <button type="button" className="min-w-0 flex-1 truncate text-left text-slate-700 hover:underline" title="Öppna" onClick={() => onOpen(calc)}>{calc.name}</button>
                    <span className="shrink-0 text-xs tabular-nums text-slate-500">{money(calc.total)}</span>
                    {isOwner(calc) && (
                      <button type="button" aria-label={`Delning för ${calc.name}`} className="text-xs text-primary underline" onClick={() => setOpenId(openId === calc.id ? null : calc.id)}>Dela</button>
                    )}
                    {isOwner(calc) && (
                      <button type="button" aria-label={`Ta bort ${calc.name}`} className="text-slate-400 hover:text-red-600" onClick={() => void remove(calc)}><Trash2 size={14} /></button>
                    )}
                  </div>
                  <div className="ml-6 flex flex-wrap gap-1.5 text-[11px] text-slate-500">
                    {!mine && <span>av {calc.createdByName || "kollega"}</span>}
                    {calc.shareOrg && <span className="rounded bg-slate-100 px-1.5 py-0.5">Delad med kollegor</span>}
                    {calc.shareCustomer && <span className="rounded bg-orange-50 px-1.5 py-0.5 text-orange-700">Delad med {customerName(calc.customerId)}</span>}
                    {!calc.complete && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">Ofullständig</span>}
                  </div>
                  {openId === calc.id && isOwner(calc) && (
                    <div className="ml-6 mt-1.5 space-y-1.5 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="accent-orange-500" checked={calc.shareOrg} onChange={(event) => void changeSharing(calc, { customerId: calc.customerId, shareOrg: event.target.checked, shareCustomer: calc.shareCustomer })} /> Kollegor
                      </label>
                      <select className={`${inputClass} py-1 text-xs`} value={calc.customerId ?? ""} aria-label="Kund" onChange={(event) => void changeSharing(calc, { customerId: event.target.value || null, shareOrg: calc.shareOrg, shareCustomer: Boolean(event.target.value) && calc.shareCustomer })}>
                        <option value="">Ingen kund</option>
                        {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.company_name}</option>)}
                      </select>
                      {calc.customerId && (
                        <label className="flex items-center gap-2">
                          <input type="checkbox" className="accent-orange-500" checked={calc.shareCustomer} disabled={!customers.find((customer) => customer.id === calc.customerId)?.freight_calculator_enabled} onChange={(event) => void changeSharing(calc, { customerId: calc.customerId, shareOrg: calc.shareOrg, shareCustomer: event.target.checked })} /> Kunden (utan interna priser)
                        </label>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-slate-400">Markera upp till tre för att jämföra.</p>
          {compared.length >= 2 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500">
                  <tr><th className="py-1 pr-2 text-left font-medium"> </th>{compared.map(({ calc }) => <th key={calc.id} className="px-1 py-1 text-right font-medium">{calc.name}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr><td className="py-1 pr-2 text-slate-500">Ekipage</td>{compared.map(({ calc, result: r }) => <td key={calc.id} className="px-1 py-1 text-right">{r.selectedCategory?.name ?? "–"}</td>)}</tr>
                  {["transport", "followVehicle", "vtl", "routeCheck", "crane", "craneUpgrade", "siteInspection", "siteDelivery", "permit", "zone", "establishment"].map((code) => {
                    if (!compared.some(({ result: r }) => r.lines.some((line) => line.code === code))) return null;
                    const label = compared.map(({ result: r }) => r.lines.find((line) => line.code === code)?.label).find(Boolean)?.replace(/\s*\(.*$/, "");
                    return (
                      <tr key={code}><td className="py-1 pr-2 text-slate-500">{label}</td>{compared.map(({ calc, result: r }) => <td key={calc.id} className="px-1 py-1 text-right tabular-nums">{money(r.lines.find((line) => line.code === code)?.amount ?? 0)}</td>)}</tr>
                    );
                  })}
                  <tr className="font-semibold"><td className="py-1 pr-2">Summa</td>{compared.map(({ calc, result: r }) => <td key={calc.id} className="px-1 py-1 text-right tabular-nums">{money(r.total)}</td>)}</tr>
                </tbody>
              </table>
              <p className="mt-1 text-xs text-slate-400">Räknas om med dagens priser.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
