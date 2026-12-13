import { History, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { useStore } from "../data/store";
import { Button } from "../components/ui/Button";
import { Field, inputClass } from "../components/ui/Field";
import { Panel } from "../components/ui/Panel";
import { NordicZoneMap } from "../components/calculator/NordicZoneMap";
import { NORDIC_REGIONS } from "../lib/nordicMapData";
import { DEFAULT_CRANE_CHART } from "../lib/craneChart";
import {
  craneRangeLabel,
  DEFAULT_FREIGHT_CALCULATOR_CONFIG,
  isServiceCategory,
  type FreightCalculatorConfig,
  type FreightCountry,
  type FreightZone,
} from "../lib/freightCalculator";

function toNumber(value: string): number {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

function numberInput(value: number | null, onChange: (value: number) => void, suffix?: string) {
  return (
    <div className="flex items-center gap-2">
      <input inputMode="decimal" className={inputClass} value={value ?? ""} onChange={(e) => onChange(toNumber(e.target.value))} />
      {suffix && <span className="w-10 shrink-0 text-xs text-slate-500">{suffix}</span>}
    </div>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function formatValue(value: string | number | boolean | null) {
  if (value === null) return "Tomt";
  if (typeof value === "boolean") return value ? "Ja" : "Nej";
  if (typeof value === "number") return new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 3 }).format(value);
  return value;
}

function valueCountText(count: number) {
  return `${count} värde${count === 1 ? "" : "n"}`;
}

export function FreightCalculatorSettingsPage() {
  const { freightCalculatorConfig, freightCalculatorChangeLog, updateFreightCalculatorConfig, resetFreightCalculatorConfig } = useStore();
  const [draft, setDraft] = useState<FreightCalculatorConfig>(freightCalculatorConfig);
  const [saved, setSaved] = useState<string | null>(null);

  function save() {
    const next: FreightCalculatorConfig = {
      ...draft,
      cranes: draft.cranes.map((crane, index) => ({ ...crane, rangeLabel: craneRangeLabel(draft.cranes, index) })),
    };
    const entry = updateFreightCalculatorConfig(next);
    setSaved(entry ? `Sparat. ${valueCountText(entry.changes.length)} loggades.` : "Inga ändringar att spara.");
    window.setTimeout(() => setSaved(null), 2500);
  }

  function updateCategory(id: number, patch: Partial<FreightCalculatorConfig["categories"][number]>) {
    setDraft((prev) => ({
      ...prev,
      categories: prev.categories.map((category) => (category.id === id ? { ...category, ...patch } : category)),
    }));
  }

  function updateCrane(index: number, patch: Partial<FreightCalculatorConfig["cranes"][number]>) {
    setDraft((prev) => ({
      ...prev,
      cranes: prev.cranes.map((crane, i) => (i === index ? { ...crane, ...patch } : crane)),
    }));
  }

  function addCategory() {
    setDraft((prev) => {
      const id = Math.max(0, ...prev.categories.map((category) => category.id)) + 1;
      const template = prev.categories.find((category) => !isServiceCategory(category));
      return {
        ...prev,
        categories: [
          ...prev.categories,
          {
            id, name: "Ny fordonskategori", image: template?.image ?? "", kind: "vehicle", wideLoadSurcharge: false,
            maxWeightKg: 30000, maxHeightMm: 4120, maxLengthMm: 12000, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000,
            vtlWeightThresholdKg: null, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: 4120, routeWidthMm: 4100,
            pricePer10Km: 0, fixedUnder200Km: 0, fixedSurcharge: 0, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500,
          },
        ],
      };
    });
  }

  function removeCategory(id: number) {
    setDraft((prev) => ({ ...prev, categories: prev.categories.filter((category) => category.id !== id) }));
  }

  function addCrane() {
    setDraft((prev) => {
      const last = [...prev.cranes].sort((a, b) => a.minWeightKg - b.minWeightKg).at(-1);
      return { ...prev, cranes: [...prev.cranes, { minWeightKg: (last?.minWeightKg ?? 0) + 5000, rangeLabel: "", crane: "Ny kran", cost: 0, establishmentNorthCost: last?.establishmentNorthCost ?? 0 }] };
    });
  }

  function removeCrane(index: number) {
    setDraft((prev) => ({ ...prev, cranes: prev.cranes.filter((_, i) => i !== index) }));
  }

  function updateZone(id: string, patch: Partial<FreightZone>) {
    setDraft((prev) => ({ ...prev, zones: prev.zones.map((zone) => (zone.id === id ? { ...zone, ...patch } : zone)) }));
  }

  function addZone(country: FreightCountry) {
    setDraft((prev) => ({ ...prev, zones: [...prev.zones, { id: `zon-${crypto.randomUUID().slice(0, 8)}`, country, name: "Ny zon", regions: [], cost: null }] }));
  }

  function removeZone(id: string) {
    setDraft((prev) => ({ ...prev, zones: prev.zones.filter((zone) => zone.id !== id) }));
  }

  const chart = draft.craneChart ?? DEFAULT_CRANE_CHART;

  function updateChartCell(row: number, col: number, value: number) {
    setDraft((prev) => {
      const current = prev.craneChart ?? DEFAULT_CRANE_CHART;
      return { ...prev, craneChart: { ...current, rows: current.rows.map((r, i) => (i === row ? r.map((cell, j) => (j === col ? value : cell)) : r)) } };
    });
  }

  const [mapZoneId, setMapZoneId] = useState<string | null>(null);

  // Klick på ett län i kartan: länet flyttas till zonen som redigeras (eller tas bort från den om det redan ingår).
  function assignRegion(regionKey: string) {
    if (!mapZoneId) return;
    setDraft((prev) => {
      const target = prev.zones.find((zone) => zone.id === mapZoneId);
      if (!target) return prev;
      const already = target.regions.includes(regionKey);
      return {
        ...prev,
        zones: prev.zones.map((zone) => {
          if (zone.id === mapZoneId) return { ...zone, regions: already ? zone.regions.filter((key) => key !== regionKey) : [...zone.regions, regionKey] };
          return already ? zone : { ...zone, regions: zone.regions.filter((key) => key !== regionKey) };
        }),
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">Räknesnurra</h2>
          <p className="text-sm text-slate-500">Administrera priser och gränsvärden från JK:s Excel-räknesnurra.</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              const entry = resetFreightCalculatorConfig();
              setDraft(DEFAULT_FREIGHT_CALCULATOR_CONFIG);
              setSaved(entry ? `Återställt. ${valueCountText(entry.changes.length)} loggades.` : "Räknesnurran var redan återställd.");
              window.setTimeout(() => setSaved(null), 2500);
            }}
          >
            <RotateCcw size={14} /> Återställ
          </Button>
          <Button onClick={save}>
            <Save size={14} /> Spara
          </Button>
        </div>
      </div>
      {saved && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{saved}</div>}

      <Panel title="Globala påslag och gränser">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="DMT">
            {numberInput(draft.dmt * 100, (value) => setDraft((prev) => ({ ...prev, dmt: value / 100 })), "%")}
          </Field>
          <Field label="Påslag marginal">
            {numberInput(draft.margin * 100, (value) => setDraft((prev) => ({ ...prev, margin: value / 100 })), "%")}
          </Field>
          <Field label="Bred last från">
            {numberInput(draft.wideLoadThresholdMm, (value) => setDraft((prev) => ({ ...prev, wideLoadThresholdMm: value })), "mm")}
          </Field>
          <Field label="Höjning grundtransport">
            {numberInput(draft.wideLoadTransportIncrease * 100, (value) => setDraft((prev) => ({ ...prev, wideLoadTransportIncrease: value / 100 })), "%")}
          </Field>
          <Field label="Höjning vägrekning">
            {numberInput(draft.wideLoadRouteCheckIncrease * 100, (value) => setDraft((prev) => ({ ...prev, wideLoadRouteCheckIncrease: value / 100 })), "%")}
          </Field>
          <Field label="Följebil bredd från">
            {numberInput(draft.followVehicleWidthMm, (value) => setDraft((prev) => ({ ...prev, followVehicleWidthMm: value })), "mm")}
          </Field>
        </div>
      </Panel>

      <Panel title="Övriga kostnader">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Object.entries(draft.extraCosts).map(([key, value]) => (
            <Field key={key} label={EXTRA_LABELS[key] ?? key}>
              {numberInput(value, (next) => setDraft((prev) => ({ ...prev, extraCosts: { ...prev.extraCosts, [key]: next } })), "kr")}
            </Field>
          ))}
        </div>
      </Panel>

      <Panel
        title="Fordonskategorier och tjänster"
        action={<Button variant="secondary" onClick={addCategory}><Plus size={14} /> Ny fordonskategori</Button>}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1150px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Kategori</th>
                <th className="px-3 py-2">Max vikt</th>
                <th className="px-3 py-2">Max L/B/H</th>
                <th className="px-3 py-2">SEK/mil</th>
                <th className="px-3 py-2">Fast under 20 mil</th>
                <th className="px-3 py-2">Fast tillägg</th>
                <th className="px-3 py-2">Vägrekning/mil</th>
                <th className="px-3 py-2">Vägrek under 20 mil</th>
                <th className="px-3 py-2"><span className="sr-only">Ta bort</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {draft.categories.map((category) => (
                <tr key={category.id}>
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-800">Kategori {category.id}{isServiceCategory(category) ? " (tjänst)" : ""}</div>
                    <input className={`${inputClass} mt-1`} value={category.name} onChange={(e) => updateCategory(category.id, { name: e.target.value })} />
                  </td>
                  <td className="px-3 py-2">{category.maxWeightKg === null ? "–" : numberInput(category.maxWeightKg, (value) => updateCategory(category.id, { maxWeightKg: value }))}</td>
                  <td className="px-3 py-2">
                    <div className="grid grid-cols-3 gap-1">
                      <input className={inputClass} value={category.maxLengthMm ?? ""} onChange={(e) => updateCategory(category.id, { maxLengthMm: toNumber(e.target.value) })} />
                      <input className={inputClass} value={category.maxWidthMm ?? ""} onChange={(e) => updateCategory(category.id, { maxWidthMm: toNumber(e.target.value) })} />
                      <input className={inputClass} value={category.maxHeightMm ?? ""} onChange={(e) => updateCategory(category.id, { maxHeightMm: toNumber(e.target.value) })} />
                    </div>
                  </td>
                  <td className="px-3 py-2">{numberInput(category.pricePer10Km, (value) => updateCategory(category.id, { pricePer10Km: value }))}</td>
                  <td className="px-3 py-2">{numberInput(category.fixedUnder200Km, (value) => updateCategory(category.id, { fixedUnder200Km: value }))}</td>
                  <td className="px-3 py-2">{numberInput(category.fixedSurcharge, (value) => updateCategory(category.id, { fixedSurcharge: value }))}</td>
                  <td className="px-3 py-2">{numberInput(category.routeCheckPer10Km, (value) => updateCategory(category.id, { routeCheckPer10Km: value }))}</td>
                  <td className="px-3 py-2">{numberInput(category.routeCheckUnder200Km, (value) => updateCategory(category.id, { routeCheckUnder200Km: value }))}</td>
                  <td className="px-3 py-2">
                    {category.id !== 10 && category.id !== 11 && (
                      <button
                        type="button"
                        aria-label={`Ta bort ${category.name}`}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        onClick={() => { if (window.confirm(`Ta bort ${category.name}?`)) removeCategory(category.id); }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Mobilkranar" action={<Button variant="secondary" onClick={addCrane}><Plus size={14} /> Ny kran</Button>}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {draft.cranes.map((crane, index) => (
            <div key={index} className="rounded-lg border border-border p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-sm font-medium text-slate-800">
                  {crane.crane || "Kran"} · {craneRangeLabel(draft.cranes, index)} kg
                </div>
                <button
                  type="button"
                  aria-label={`Ta bort ${crane.crane}`}
                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  onClick={() => { if (window.confirm(`Ta bort ${crane.crane}?`)) removeCrane(index); }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Kran">
                  <input className={inputClass} value={crane.crane} onChange={(e) => updateCrane(index, { crane: e.target.value })} />
                </Field>
                <Field label="Gäller från vikt">
                  {numberInput(crane.minWeightKg, (value) => updateCrane(index, { minWeightKg: value }), "kg")}
                </Field>
                <Field label="Lossningskostnad">
                  {numberInput(crane.cost, (value) => updateCrane(index, { cost: value }), "kr")}
                </Field>
                <Field label="Etablering norr">
                  {numberInput(crane.establishmentNorthCost, (value) => updateCrane(index, { establishmentNorthCost: value }), "kr")}
                </Field>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500">Viktintervallet räknas fram av brytpunkterna: en kran gäller från sin vikt till nästa krans brytpunkt.</p>
      </Panel>

      <Panel title="Leveranszoner utanför Sverige">
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-5">
            {(["Sverige", "Danmark", "Finland", "Norge"] as const).map((country) => (
              <div key={country}>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-700">{country}</h3>
                  <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-orange-600 hover:text-orange-700" onClick={() => addZone(country)}>
                    <Plus size={13} /> Lägg till zon
                  </button>
                </div>
                <div className="space-y-2">
                  {draft.zones.filter((zone) => zone.country === country).map((zone) => (
                    <div key={zone.id} className={`grid grid-cols-1 items-end gap-2 rounded-lg border p-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto] ${mapZoneId === zone.id ? "border-orange-400 bg-orange-50" : "border-border"}`}>
                      <Field label="Namn">
                        <input className={inputClass} value={zone.name} onChange={(e) => updateZone(zone.id, { name: e.target.value })} />
                      </Field>
                      <Field label="Tillägg (kr)">
                        <input
                          inputMode="decimal"
                          className={inputClass}
                          placeholder="Pris saknas"
                          value={zone.cost ?? ""}
                          onChange={(e) => updateZone(zone.id, { cost: e.target.value.trim() === "" ? null : toNumber(e.target.value) })}
                        />
                      </Field>
                      <Field label="Områden på kartan">
                        <button
                          type="button"
                          className={`${inputClass} text-left ${mapZoneId === zone.id ? "border-orange-400 bg-orange-50 font-medium text-orange-700" : ""}`}
                          onClick={() => setMapZoneId(mapZoneId === zone.id ? null : zone.id)}
                        >
                          {mapZoneId === zone.id ? "Klar" : `Ändra (${zone.regions.length})`}
                        </button>
                      </Field>
                      <button
                        type="button"
                        aria-label={`Ta bort zon ${zone.name}`}
                        className="mb-1 rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        onClick={() => { if (window.confirm(`Ta bort zonen ${zone.name}?`)) removeZone(zone.id); }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {(() => {
              const placed = new Set(draft.zones.flatMap((zone) => zone.regions));
              const free = Object.entries(NORDIC_REGIONS).filter(([key]) => !placed.has(key)).map(([, region]) => region.label);
              return free.length > 0 ? <p className="text-xs text-slate-500">Län utan zon (kan inte väljas vid beräkning): {free.join(", ")}.</p> : null;
            })()}
            <p className="text-xs text-slate-500">
              Zoner utan pris ger en varning i räknesnurran tills priset är ifyllt. Zonindelningen i Norge är ett förslag och kan döpas om och prissättas fritt.
            </p>
          </div>
          <div>
            <NordicZoneMap zones={draft.zones} selectedId={mapZoneId} onSelect={setMapZoneId} editingZoneId={mapZoneId} onAssign={mapZoneId ? assignRegion : undefined} />
            <p className="mt-2 text-center text-xs text-slate-500">{mapZoneId ? `Du ändrar ${draft.zones.find((zone) => zone.id === mapZoneId)?.name ?? "zonen"}: klicka på ett län för att lägga till eller ta bort det. Län som ligger i en annan zon flyttas hit.` : "Klicka på Ändra vid en zon och sedan på länen i kartan för att bestämma vad som ingår i zonen."}</p>
          </div>
        </div>
      </Panel>

      <Panel title="Krankalkylator – lyfttabell">
        <p className="mb-3 text-sm text-slate-600">
          Kranstorlek (ton) som krävs för en viss lyftvikt (rader) på ett visst avstånd (kolumner). Startvärdena är hämtade från Havators publika krankalkylator och är vägledande: justera dem efter era egna kranars lyfttabeller.
        </p>
        <details>
          <summary className="cursor-pointer text-sm font-medium text-orange-600">Visa och ändra tabellen ({chart.rows.length} ton × {chart.maxRadiusM - chart.minRadiusM + 1} avstånd)</summary>
          <div className="mt-3 max-h-[28rem] overflow-auto rounded-lg border border-border">
            <table className="text-center text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2 py-1.5 text-left font-medium">Ton \ m</th>
                  {Array.from({ length: chart.maxRadiusM - chart.minRadiusM + 1 }, (_, j) => <th key={j} className="px-1 py-1.5 font-medium">{chart.minRadiusM + j}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {chart.rows.map((row, i) => (
                  <tr key={i}>
                    <td className="bg-slate-50 px-2 py-1 text-left font-medium text-slate-600">{i + 1}</td>
                    {row.map((cell, j) => (
                      <td key={j} className="px-0.5 py-0.5">
                        <input
                          inputMode="numeric"
                          aria-label={`${i + 1} ton, ${chart.minRadiusM + j} meter`}
                          className="w-12 rounded border border-border px-1 py-1 text-center"
                          value={cell}
                          onChange={(e) => updateChartCell(i, j, toNumber(e.target.value))}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="mt-2 text-xs text-slate-500 hover:text-slate-700" onClick={() => setDraft((prev) => ({ ...prev, craneChart: DEFAULT_CRANE_CHART }))}>
            Återställ tabellen till startvärdena
          </button>
        </details>
      </Panel>

      <Panel
        title="Ändringslogg"
        action={
          <div className="flex items-center gap-1 text-xs text-slate-500">
            <History size={14} /> {freightCalculatorChangeLog.length} poster
          </div>
        }
      >
        <div className="space-y-4">
          {freightCalculatorChangeLog.map((entry) => (
            <div key={entry.id} className="rounded-lg border border-border bg-white p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">{formatDate(entry.changedAt)}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      {entry.source === "excel" ? "Excel" : "App"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{entry.summary}</p>
                </div>
                <div className="text-xs text-slate-500">{entry.changedBy}</div>
              </div>
              {entry.changes.length > 0 && (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-xs">
                    <thead className="border-b border-border text-slate-500">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Värde</th>
                        <th className="px-3 py-2 font-medium">Före</th>
                        <th className="px-3 py-2 font-medium">Efter</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {entry.changes.map((change) => (
                        <tr key={change.path}>
                          <td className="py-2 pr-3 font-medium text-slate-700">{change.label}</td>
                          <td className="px-3 py-2 text-slate-500">{formatValue(change.before)}</td>
                          <td className="px-3 py-2 text-slate-800">{formatValue(change.after)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

const EXTRA_LABELS: Record<string, string> = {
  cityVtlMobileCrane: "VTL mobilkran storstad",
  siteInspection: "Besiktning av site",
  siteDelivery: "Leverans på site",
  permit: "Dispenskostnader",
};
