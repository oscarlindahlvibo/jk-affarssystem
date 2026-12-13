import { useMemo, useState } from "react";
import { Info } from "lucide-react";
import { useStore } from "../data/store";
import { DEFAULT_CRANE_CHART, CRANE_CHART_MAX_WEIGHT_T, lookupCrane } from "../lib/craneChart";
import { Field, inputClass } from "../components/ui/Field";
import { Panel } from "../components/ui/Panel";

function toNumber(value: string): number {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

// Fristående krankalkylator: vilken kranstorlek behövs för en viss lyftvikt på ett visst avstånd.
export function CraneCalculatorPage() {
  const { freightCalculatorConfig } = useStore();
  const chart = freightCalculatorConfig.craneChart ?? DEFAULT_CRANE_CHART;
  const [weight, setWeight] = useState("10");
  const [radius, setRadius] = useState("15");
  const weightT = toNumber(weight);
  const radiusM = toNumber(radius);
  const result = useMemo(() => lookupCrane(chart, weightT, radiusM), [chart, weightT, radiusM]);
  const radii = Array.from({ length: chart.maxRadiusM - chart.minRadiusM + 1 }, (_, i) => chart.minRadiusM + i);
  const outOfRange = radiusM > chart.maxRadiusM || weightT > chart.rows.length;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-800">Krankalkylator</h2>
        <p className="text-sm text-slate-500">
          Räkna ut vilken mobilkran som behövs. Ange lyftvikt ({chart.rows.length} ton som mest) och avstånd från kranen till lastens placering ({chart.minRadiusM}–{chart.maxRadiusM} meter).
        </p>
      </div>
      <Panel title="Lyft">
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Lyftvikt (ton)">
              <input inputMode="decimal" className={inputClass} value={weight} onChange={(e) => setWeight(e.target.value)} />
              <input type="range" min={1} max={CRANE_CHART_MAX_WEIGHT_T} step={1} value={Math.min(Math.max(Math.ceil(weightT), 1), CRANE_CHART_MAX_WEIGHT_T)} onChange={(e) => setWeight(e.target.value)} aria-label="Lyftvikt" className="mt-2 w-full accent-orange-500" />
            </Field>
            <Field label="Avstånd (meter)">
              <input inputMode="decimal" className={inputClass} value={radius} onChange={(e) => setRadius(e.target.value)} />
              <input type="range" min={chart.minRadiusM} max={chart.maxRadiusM} step={1} value={Math.min(Math.max(Math.ceil(radiusM), chart.minRadiusM), chart.maxRadiusM)} onChange={(e) => setRadius(e.target.value)} aria-label="Avstånd" className="mt-2 w-full accent-orange-500" />
            </Field>
          </div>

          {result.warning ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{result.warning}</div>
          ) : result.craneTons ? (
            <div className="rounded-lg border border-border bg-slate-50 p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-400">Uppskattad kranstorlek</div>
              <div className="mt-1 text-4xl font-semibold text-slate-900">{result.craneTons} ton</div>
              <div className="mt-1 text-xs text-slate-500">
                för {result.weightT} ton på {result.radiusM} meters avstånd{outOfRange ? "" : " (värden rundas upp)"}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Fyll i lyftvikt och avstånd för att se vilken kran som behövs.</p>
          )}
        </div>
      </Panel>

      {result.craneTons && !result.warning && (
        <Panel title={`Kranstorlek för ${result.weightT} ton vid olika avstånd`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-center text-sm">
              <thead className="text-xs text-slate-500">
                <tr>{radii.map((r) => <th key={r} className="px-1 py-1 font-medium">{r} m</th>)}</tr>
              </thead>
              <tbody>
                <tr>
                  {radii.map((r) => {
                    const value = chart.rows[result.weightT - 1]?.[r - chart.minRadiusM];
                    return (
                      <td key={r} className={`rounded px-1 py-2 ${r === result.radiusM ? "bg-orange-500 font-semibold text-white" : "text-slate-700"}`}>{value}</td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">Kranstorlek i ton.</p>
        </Panel>
      )}

      <div className="flex items-start gap-2 text-xs text-slate-400">
        <Info size={13} className="mt-0.5 shrink-0" />
        Vägledande uppskattning. Rätt kran beror också på lyfthöjd, underlag, uppställningsplats och lyftredskapens vikt. Bekräfta alltid mot kranens lyfttabell.
      </div>
    </div>
  );
}
