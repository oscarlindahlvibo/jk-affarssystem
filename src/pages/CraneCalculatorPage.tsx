import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, Info, Plus, Trash2 } from "lucide-react";
import { useStore } from "../data/store";
import { DEFAULT_CRANE_CHART, lookupCrane } from "../lib/craneChart";
import { craneClassTons, parseSwedishNumber } from "../lib/freightCalculator";
import { Field, inputClass } from "../components/ui/Field";
import { Panel } from "../components/ui/Panel";
import { Button } from "../components/ui/Button";
import { CraneLiftDiagram } from "../components/calculator/CraneLiftDiagram";
import { money } from "../components/calculator/FreightResult";

interface LiftRow {
  id: string;
  name: string;
  weight: string;
  radius: string;
}

const newLift = (name: string, weight = "", radius = ""): LiftRow => ({ id: crypto.randomUUID(), name, weight, radius });

// Fristående krankalkylator: vilken kranstorlek som behövs för ett eller flera lyft.
export function CraneCalculatorPage() {
  const { freightCalculatorConfig: config } = useStore();
  const chart = config.craneChart ?? DEFAULT_CRANE_CHART;
  const [lifts, setLifts] = useState<LiftRow[]>([newLift("Lyft 1", "10", "15")]);
  const [rig, setRig] = useState("0");
  const [hook, setHook] = useState("");
  const [showTable, setShowTable] = useState(false);

  const rigT = rig.trim() === "" ? 0 : parseSwedishNumber(rig);
  const hookM = hook.trim() === "" ? null : parseSwedishNumber(hook);

  const rows = useMemo(
    () =>
      lifts.map((lift) => {
        const weight = parseSwedishNumber(lift.weight);
        const radius = parseSwedishNumber(lift.radius);
        const invalid = lift.weight.trim() !== "" && weight === null ? "Ogiltig vikt" : lift.radius.trim() !== "" && radius === null ? "Ogiltig radie" : null;
        const design = weight !== null && rigT !== null ? weight + rigT : null;
        const lookup = design !== null && design > 0 && radius !== null && radius > 0 ? lookupCrane(chart, design, radius) : null;
        const notes: string[] = [];
        if (radius !== null && radius > 0 && radius < chart.minRadiusM) notes.push(`Radien är under tabellens minsta (${chart.minRadiusM} m). Den räknas som ${chart.minRadiusM} m.`);
        // En meter närmare/längre bort och en ton lättare/tyngre: visar hur känsligt valet är.
        const near = lookup && !lookup.warning && radius !== null ? lookupCrane(chart, design as number, Math.max(radius - 1, chart.minRadiusM)).craneTons : null;
        const far = lookup && !lookup.warning && radius !== null ? lookupCrane(chart, design as number, radius + 1).craneTons : null;
        return { lift, weight, radius, invalid, design, lookup, near, far, notes };
      }),
    [lifts, rigT, chart]
  );

  const valid = rows.filter((row) => row.lookup?.craneTons && !row.lookup.warning);
  const blocking = rows.filter((row) => row.lookup?.warning);
  const governing = valid.reduce<(typeof rows)[number] | null>((best, row) => (!best || (row.lookup?.craneTons ?? 0) > (best.lookup?.craneTons ?? 0) ? row : best), null);
  const neededTons = governing?.lookup?.craneTons ?? null;

  // Prisindikation: billigaste prissatta kran i klassen eller större (lossningskostnad inkl. påslag).
  const priced = useMemo(() => {
    if (!neededTons) return null;
    const candidates = config.cranes
      .map((crane) => ({ crane, tons: craneClassTons(crane) }))
      .filter((entry): entry is { crane: (typeof config.cranes)[number]; tons: number } => entry.tons !== null && entry.tons >= neededTons)
      .sort((a, b) => a.tons - b.tons || a.crane.cost - b.crane.cost);
    return candidates[0] ?? null;
  }, [config.cranes, neededTons]);

  function updateLift(id: string, patch: Partial<LiftRow>) {
    setLifts((prev) => prev.map((lift) => (lift.id === id ? { ...lift, ...patch } : lift)));
  }

  const radii = Array.from({ length: chart.maxRadiusM - chart.minRadiusM + 1 }, (_, i) => chart.minRadiusM + i);
  const handoff = governing && governing.weight !== null && governing.radius !== null ? `/raknesnurra?lyft=${governing.weight}&radie=${governing.radius}` : null;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-800">Krankalkylator</h2>
        <p className="text-sm text-slate-500">
          Räkna ut vilken mobilkran som behövs för ett eller flera lyft. Radien är avståndet från kranens svängcentrum till lastens tyngdpunkt, {chart.minRadiusM}–{chart.maxRadiusM} meter. Tabellen gäller upp till {chart.rows.length} ton.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <Panel title="Lyft">
            <div className="space-y-4">
              <ul className="space-y-3">
                {rows.map((row, index) => (
                  <li key={row.lift.id} className="rounded-lg border border-border p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <input className={`${inputClass} max-w-[14rem] font-medium`} value={row.lift.name} onChange={(event) => updateLift(row.lift.id, { name: event.target.value })} aria-label={`Namn på lyft ${index + 1}`} />
                      {lifts.length > 1 && (
                        <button type="button" aria-label={`Ta bort ${row.lift.name}`} className="ml-auto text-slate-400 hover:text-red-600" onClick={() => setLifts((prev) => prev.filter((lift) => lift.id !== row.lift.id))}>
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field label="Lyftvikt (ton)">
                        <input inputMode="decimal" className={inputClass} value={row.lift.weight} onChange={(event) => updateLift(row.lift.id, { weight: event.target.value })} />
                        <input type="range" min={1} max={chart.rows.length} step={1} value={Math.min(Math.max(Math.ceil(row.weight ?? 1), 1), chart.rows.length)} onChange={(event) => updateLift(row.lift.id, { weight: event.target.value })} aria-label="Lyftvikt" className="mt-2 w-full accent-orange-500" />
                      </Field>
                      <Field label="Radie (meter)">
                        <input inputMode="decimal" className={inputClass} value={row.lift.radius} onChange={(event) => updateLift(row.lift.id, { radius: event.target.value })} />
                        <input type="range" min={chart.minRadiusM} max={chart.maxRadiusM} step={1} value={Math.min(Math.max(Math.ceil(row.radius ?? chart.minRadiusM), chart.minRadiusM), chart.maxRadiusM)} onChange={(event) => updateLift(row.lift.id, { radius: event.target.value })} aria-label="Radie" className="mt-2 w-full accent-orange-500" />
                      </Field>
                    </div>
                    {row.invalid && <p className="mt-2 text-xs text-red-600">{row.invalid}</p>}
                    {row.notes.map((note) => <p key={note} className="mt-2 text-xs text-amber-700">{note}</p>)}
                    {row.lookup?.warning && <p className="mt-2 flex items-start gap-1.5 text-xs text-red-700"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{row.lookup.warning}</p>}
                    {row.lookup?.craneTons && !row.lookup.warning && (
                      <p className="mt-2 text-sm text-slate-600">
                        <span className="font-semibold text-slate-900">{row.lookup.craneTons} ton</span>
                        <span className="text-slate-500"> · räknat på {row.lookup.weightT} ton vid {row.lookup.radiusM} m</span>
                        {row.near !== null && row.far !== null && (
                          <span className="block text-xs text-slate-400">1 m närmare: {row.near} ton · 1 m längre bort: {row.far} ton</span>
                        )}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              <Button type="button" variant="secondary" onClick={() => setLifts((prev) => [...prev, newLift(`Lyft ${prev.length + 1}`, "", "")])}>
                <Plus size={14} /> Lägg till lyft
              </Button>
              <div className="grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2">
                <Field label="Lyftredskap per lyft (ton)">
                  <input inputMode="decimal" className={inputClass} value={rig} onChange={(event) => setRig(event.target.value)} aria-invalid={rigT === null} />
                  <span className="mt-1 block text-xs text-slate-500">Stroppar, ok och krokblock. Läggs på lyftvikten. {rigT === null && <span className="text-red-600">Ogiltigt tal.</span>}</span>
                </Field>
                <Field label="Krokhöjd (meter, valfri)">
                  <input inputMode="decimal" className={inputClass} value={hook} onChange={(event) => setHook(event.target.value)} aria-invalid={hookM === null} />
                  <span className="mt-1 block text-xs text-slate-500">Visas i skissen. Tabellen tar inte hänsyn till höjd.</span>
                </Field>
              </div>
            </div>
          </Panel>

          <Panel title="Lyfttabell" collapsible defaultOpen={false} storageKey="crane-chart-table">
            <button type="button" className="text-xs text-primary underline" onClick={() => setShowTable((value) => !value)}>
              {showTable ? "Dölj tabellen" : "Visa hela tabellen"}
            </button>
            {showTable && (
              <div className="mt-3 max-h-96 overflow-auto rounded-lg border border-border">
                <table className="w-full min-w-[640px] text-center text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-slate-500">
                    <tr><th className="px-2 py-1.5 text-left font-medium">Ton \ m</th>{radii.map((r) => <th key={r} className="px-1 py-1.5 font-medium">{r}</th>)}</tr>
                  </thead>
                  <tbody>
                    {chart.rows.map((row, weightIndex) => (
                      <tr key={weightIndex} className="border-t border-border">
                        <th className="px-2 py-1 text-left font-medium text-slate-500">{weightIndex + 1}</th>
                        {row.map((value, radiusIndex) => {
                          const active = rows.some((r) => r.lookup && !r.lookup.warning && r.lookup.weightT === weightIndex + 1 && r.lookup.radiusM === chart.minRadiusM + radiusIndex);
                          return <td key={radiusIndex} className={`px-1 py-1 tabular-nums ${active ? "bg-orange-500 font-semibold text-white" : "text-slate-700"}`}>{value}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-slate-500">Kranstorlek i ton. Vikt och radie rundas alltid uppåt till närmaste hela ton och meter; ingen interpolation görs.</p>
          </Panel>
        </div>

        <aside className="min-w-0 space-y-3 lg:sticky lg:top-4 lg:self-start" aria-label="Resultat">
          <div className="rounded-xl bg-navy-900 p-5 text-white shadow-sm">
            <div className="text-[11px] uppercase tracking-wider text-white/50">{valid.length > 1 ? "Dimensionerande kranklass" : "Uppskattad kranklass"}</div>
            {neededTons && blocking.length === 0 ? (
              <>
                <div className="mt-1 text-4xl font-semibold tabular-nums">{neededTons} ton</div>
                <div className="mt-1 text-xs text-white/60">
                  {valid.length > 1 ? `Styrs av "${governing?.lift.name}" (${governing?.lookup?.weightT} ton vid ${governing?.lookup?.radiusM} m). Kranen måste klara alla lyft.` : `${governing?.lookup?.weightT} ton vid ${governing?.lookup?.radiusM} m`}
                </div>
              </>
            ) : (
              <div className="mt-2 text-sm text-amber-200">{blocking.length > 0 ? "Minst ett lyft ligger utanför tabellen och måste bedömas manuellt." : "Fyll i vikt och radie för att se vilken kran som behövs."}</div>
            )}
          </div>

          {governing && governing.lookup && !governing.lookup.warning && (
            <div className="rounded-xl border border-border bg-white p-3 shadow-sm">
              <CraneLiftDiagram radiusM={governing.lookup.radiusM} hookHeightM={hookM && hookM > 0 ? hookM : null} weightT={governing.lookup.weightT} craneTons={neededTons} maxRadiusM={chart.maxRadiusM} />
              <p className="mt-1 text-xs text-slate-400">Schematisk skiss av geometrin. Bomlängd och kapacitet är inte hämtade från en viss kran.</p>
            </div>
          )}

          {neededTons && blocking.length === 0 && (
            <div className="space-y-2 rounded-xl border border-border bg-white p-3 text-sm shadow-sm">
              <h4 className="font-semibold text-slate-700">Pris i räknesnurran</h4>
              {priced ? (
                <p className="text-slate-600">
                  Prissatt kran: <span className="font-medium text-slate-900">{priced.crane.crane}</span>, lossning{" "}
                  <span className="font-medium tabular-nums text-slate-900">{money(priced.crane.cost * (1 + config.margin))}</span> inkl. påslag.
                </p>
              ) : (
                <p className="flex items-start gap-1.5 text-red-700"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> Ingen prissatt kran räcker för {neededTons} ton. Bedöm kran och pris manuellt.</p>
              )}
              {handoff && (
                <Link to={handoff} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                  Räkna hela transporten med det här lyftet <ArrowRight size={14} />
                </Link>
              )}
            </div>
          )}

          {valid.length > 1 && (
            <div className="rounded-xl border border-border bg-white p-3 text-xs shadow-sm">
              <h4 className="mb-1 text-sm font-semibold text-slate-700">Alla lyft</h4>
              <table className="w-full">
                <tbody className="divide-y divide-border">
                  {valid.map((row) => (
                    <tr key={row.lift.id}><td className="py-1 text-slate-600">{row.lift.name}</td><td className="py-1 text-right text-slate-500">{row.lookup?.weightT} t · {row.lookup?.radiusM} m</td><td className="py-1 text-right font-semibold tabular-nums text-slate-900">{row.lookup?.craneTons} ton</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-slate-400">Lyften tas efter varandra. Antalet lyft påverkar tiden, inte kranklassen.</p>
            </div>
          )}
        </aside>
      </div>

      <div className="flex items-start gap-2 text-xs text-slate-400">
        <Info size={13} className="mt-0.5 shrink-0" />
        Vägledande uppskattning av kranklass, inte kontrollerad kapacitet för en viss kran. Rätt kran beror också på lyfthöjd, underlag, stödbenens utrymme, uppställningsplats och vind. Bekräfta alltid mot kranens egen lyfttabell.
      </div>
    </div>
  );
}
