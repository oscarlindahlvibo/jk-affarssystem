import { useEffect, useState } from "react";
import { listSharedForCustomer, type SharedFreightCalcView } from "../../lib/savedFreightCalcs";
import { Panel } from "../ui/Panel";

function money(value: number) {
  return `${Math.round(value).toLocaleString("sv-SE")} kr`;
}

// Kalkyler som JK delat med kunden. Visar bara ekipage, ingående tjänster och utpriser, aldrig JK:s kostnader.
export function SharedFreightCalculationsPanel({ customerId }: { customerId: string }) {
  const [items, setItems] = useState<SharedFreightCalcView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listSharedForCustomer(customerId)
      .then((list) => { if (active) setItems(list); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Kunde inte läsa delade kalkyler."); });
    return () => { active = false; };
  }, [customerId]);

  if (error) return <Panel title="Kalkyler från JK"><p className="text-sm text-red-600">{error}</p></Panel>;
  if (!items || items.length === 0) return null;

  return (
    <Panel title="Kalkyler från JK">
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border border-border">
            <details>
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-800">{item.name}</span>
                  <span className="block text-xs text-slate-500">{new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium" }).format(new Date(item.savedAt))}{item.createdByName ? ` · ${item.createdByName}` : ""}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">{money(item.summary.total)}</span>
              </summary>
              <div className="space-y-2 border-t border-border px-3 py-2.5 text-sm">
                {item.summary.category && <p className="text-slate-700">{item.summary.category}</p>}
                <p className="text-xs text-slate-500">
                  {[item.summary.distanceKm > 0 && `${item.summary.distanceKm} km`, ...item.summary.requirements, item.summary.crane && `Mobilkran ${item.summary.crane}`, item.summary.zone].filter(Boolean).join(" · ")}
                </p>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-border">
                    {item.summary.lines.map((line) => (
                      <tr key={line.label}><td className="py-1 text-slate-600">{line.label}</td><td className="whitespace-nowrap py-1 text-right tabular-nums">{money(line.amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
                {!item.summary.complete && <p className="text-xs text-amber-700">Delsumma. Vissa poster bedöms av JK och saknas i priset.</p>}
                <p className="text-xs text-slate-400">Pris exklusive moms. Uppskattning, inte en bindande offert.</p>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
