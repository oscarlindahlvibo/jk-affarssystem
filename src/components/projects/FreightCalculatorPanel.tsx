import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Calculator, ClipboardCopy, FilePlus2, Map as MapIcon, Save } from "lucide-react";
import { useStore } from "../../data/store";
import { calculateFreight, type FreightCalculationResult } from "../../lib/freightCalculator";
import { defaultFreightForm, formatNumber, formToInput, isInvalidNumber, type CargoDefaults, type FreightForm } from "../../lib/freightForm";
import { freightResultToQuoteLines, mergeCalculatorIntoQuote } from "../../lib/freightQuoteMapping";
import { readProjectQuote, writeProjectQuote } from "../../lib/projectQuoteStorage";
import { DEFAULT_CRANE_CHART } from "../../lib/craneChart";
import { createFreightQuotePdf } from "../../lib/freightQuotePdf";
import { isCentralDriveEnabled, uploadCentralDriveFile } from "../../lib/centralDrive";
import { isSupabaseConfigured } from "../../lib/supabase";
import { calculateRouteDistance } from "../../lib/routeDistance";
import { detectZoneForAddress } from "../../lib/zoneFromAddress";
import { useAuth } from "../../lib/auth";
import type { Project } from "../../types";
import { Button } from "../ui/Button";
import { Field, inputClass } from "../ui/Field";
import { Panel } from "../ui/Panel";
import { LtcDropZone, type CalcCargo } from "../calculator/LtcDropZone";
import { NordicZoneMap } from "../calculator/NordicZoneMap";
import { SavedCalculations } from "../calculator/SavedCalculations";
import { CraneLiftDiagram } from "../calculator/CraneLiftDiagram";
import { Breakdown, IssueList, ResultHeader, VehicleAlternatives, explainRequirements, money } from "../calculator/FreightResult";

function quantity(value: number | null | undefined) {
  return value && value > 0 ? value : 1;
}

function Step({ number, title, hint, children }: { number: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-white p-4 shadow-sm">
      <header className="mb-3 flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">{number}</span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
          {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
      </header>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function NumField({
  label, unit, value, placeholder, onChange, onReset, canReset,
}: {
  label: string;
  unit: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onReset?: () => void;
  canReset?: boolean;
}) {
  const invalid = isInvalidNumber(value);
  return (
    <Field label={label}>
      <div className="relative">
        <input
          inputMode="decimal"
          className={`${inputClass} pr-10 tabular-nums ${invalid ? "border-red-400 focus:border-red-500 focus:ring-red-100" : ""}`}
          value={value}
          placeholder={placeholder}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">{unit}</span>
      </div>
      {invalid && <span className="mt-1 block text-xs text-red-600">Ogiltigt tal</span>}
      {canReset && onReset && !invalid && (
        <button type="button" className="mt-1 text-xs text-primary underline" onClick={onReset}>Återställ från godsrad</button>
      )}
    </Field>
  );
}

function Toggle({ checked, onChange, label, hint, price }: { checked: boolean; onChange: (value: boolean) => void; label: string; hint?: string; price?: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors ${checked ? "border-orange-300 bg-orange-50" : "border-border hover:bg-slate-50"}`}>
      <input type="checkbox" className="mt-0.5 accent-orange-500" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-slate-800">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      {price && <span className="shrink-0 text-xs font-medium tabular-nums text-slate-500">{price}</span>}
    </label>
  );
}

function summaryText(result: FreightCalculationResult, form: FreightForm): string {
  const lines = result.lines.map((line) => `${line.label}: ${money(line.amount)}`);
  return [
    `Räknesnurra – ${result.selectedCategory ? `Kategori ${result.selectedCategory.id}, ${result.selectedCategory.name}` : "ingen transport möjlig"}`,
    `Avstånd: ${form.distanceKm} km`,
    ...lines,
    `Summa exkl. moms: ${money(result.total)}${result.complete ? "" : " (ofullständig – kräver manuell bedömning)"}`,
  ].join("\n");
}

export function FreightCalculatorPanel({
  project,
  canApplyToFinance = false,
  allowAi = true,
  initialLift,
}: {
  /** Utan projekt är räknesnurran tom och allt fylls i manuellt (eller via ett släppt LTC-blad). */
  project?: Project;
  canApplyToFinance?: boolean;
  allowAi?: boolean;
  /** Tas över från krankalkylatorn: lyftvikt (ton) och radie (m). */
  initialLift?: { weightT: number; radiusM: number } | null;
}) {
  const { freightCalculatorConfig, updateProjectFinance, updateProject, addDocument, waitForPendingMutations } = useStore();
  const { currentProfile } = useAuth();
  const config = freightCalculatorConfig;
  const chart = config.craneChart ?? DEFAULT_CRANE_CHART;

  const [form, setForm] = useState<FreightForm>(() => ({
    ...defaultFreightForm(project?.route_distance_km?.toString() ?? "0"),
    ...(initialLift ? { includeCrane: true, liftWeightT: formatNumber(initialLift.weightT), liftRadiusM: Math.min(Math.max(Math.ceil(initialLift.radiusM), 10), chart.maxRadiusM) } : {}),
  }));
  const patch = (changes: Partial<FreightForm>) => setForm((prev) => ({ ...prev, ...changes }));
  const [manualCargo, setManualCargo] = useState<CalcCargo[]>([]);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [showCosts, setShowCosts] = useState(true);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"pdf" | "quote" | null>(null);
  const [distanceStatus, setDistanceStatus] = useState<{ kind: "loading" | "ok" | "warn" | "error"; text: string } | null>(null);
  const [recalcTick, setRecalcTick] = useState(0);
  const [ltcDelivery, setLtcDelivery] = useState<string | null>(null);
  const [ltcLoading, setLtcLoading] = useState<string | null>(null);
  const [zoneNote, setZoneNote] = useState<{ kind: "ok" | "warn"; text: string } | null>(null);
  const [zoneTouched, setZoneTouched] = useState(false);

  const projectCargo = project?.cargo_items;
  const cargoItems: CalcCargo[] = useMemo(
    () =>
      project
        ? (projectCargo ?? []).map((cargo, index) => ({ id: cargo.id ?? String(index), description: cargo.description, quantity: cargo.quantity ?? null, length_m: cargo.length_m ?? null, width_m: cargo.width_m ?? null, height_m: cargo.height_m ?? null, weight_ton: cargo.weight_ton ?? null }))
        : manualCargo,
    [project, projectCargo, manualCargo]
  );
  const cargoIndex = Math.min(form.cargoIndex, Math.max(cargoItems.length - 1, 0));
  const selectedCargo = cargoItems[cargoIndex];

  // Sträckan räknas ut automatiskt från projektets adresser och räknas om när adresserna ändras.
  // Ett eget värde lämnas orört tills man klickar "Räkna om".
  const routeStops = useMemo(() => {
    if (!project) return ltcLoading && ltcDelivery ? [ltcLoading, ltcDelivery] : [];
    const order = { lastning: 0, mellanpunkt: 1, lossning: 2 } as const;
    return [...(project?.locations ?? [])]
      .filter((location) => location.type in order)
      .sort((a, b) => order[a.type as keyof typeof order] - order[b.type as keyof typeof order] || (a.order_index ?? 0) - (b.order_index ?? 0))
      .map((location) => (location.address || location.name || "").trim())
      .filter(Boolean);
  }, [project, ltcLoading, ltcDelivery]);
  const routeKey = routeStops.join("|");
  const storedDistance = project?.route_distance_km ?? null;
  const projectId = project?.id;

  useEffect(() => {
    if (routeStops.length < 2) {
      if (projectId && !form.distanceEdited) patch({ distanceKm: "0" });
      setDistanceStatus(
        projectId
          ? { kind: "warn", text: "Lägg till adress för lastning och lossning i projektet så räknas sträckan ut automatiskt." }
          : ltcDelivery || ltcLoading
            ? { kind: "warn", text: `Bladet saknar ${ltcLoading ? "leveransadress" : "avsändaradress"}, så sträckan kan inte räknas ut. Fyll i avståndet själv.` }
            : null
      );
      return;
    }
    if (form.distanceEdited && recalcTick === 0) return;
    let active = true;
    setDistanceStatus({ kind: "loading", text: "Räknar ut sträckan från adresserna…" });
    calculateRouteDistance(routeStops)
      .then((result) => {
        if (!active) return;
        setForm((prev) => (prev.distanceEdited && recalcTick === 0 ? prev : { ...prev, distanceKm: result.distanceKm.toString(), distanceEdited: false }));
        setDistanceStatus({
          kind: result.source === "osrm" ? "ok" : "warn",
          text: result.source === "osrm" ? `Körsträcka från ${project ? "projektets adresser" : "LTC-bladets avsändar- och leveransadress"}: ${result.distanceKm} km.` : `Sträckan uppskattades till ${result.distanceKm} km utifrån orter (fågelväg + 25 %). Kontrollera vid behov.`,
        });
        if (projectId && result.source === "osrm" && result.distanceKm !== storedDistance) {
          try {
            updateProject(projectId, { route_distance_km: result.distanceKm });
          } catch {
            // Saknar redigeringsrätt: värdet används bara i beräkningen.
          }
        }
      })
      .catch((error) => {
        if (active) setDistanceStatus({ kind: "error", text: `${error instanceof Error ? error.message : "Kunde inte räkna ut sträckan."} Fyll i avståndet manuellt.` });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, routeKey, recalcTick]);

  // Leveranszonen väljs automatiskt från leveransadressen (projektets lossning eller LTC-bladet) tills man väljer själv.
  const projectDelivery = useMemo(() => {
    const unloading = project?.locations?.find((location) => location.type === "lossning");
    return (unloading?.address || unloading?.name || "").trim() || null;
  }, [project?.locations]);
  const deliveryAddress = project ? projectDelivery : ltcDelivery;
  useEffect(() => {
    if (!deliveryAddress || zoneTouched) return;
    const controller = new AbortController();
    detectZoneForAddress(deliveryAddress, config.zones, controller.signal)
      .then((found) => {
        if (controller.signal.aborted) return;
        if (!found) {
          setZoneNote({ kind: "warn", text: `Kunde inte avgöra zon för "${deliveryAddress}". Välj zon själv.` });
          return;
        }
        if (found.zoneId === null) {
          setZoneNote({ kind: "warn", text: `Leveransadressen ligger i ${found.country} men zonen kunde inte avgöras. Välj zon själv.` });
          return;
        }
        setForm((prev) => ({ ...prev, zoneId: found.zoneId as string }));
        const zone = config.zones.find((candidate) => candidate.id === found.zoneId);
        setZoneNote({ kind: "ok", text: `Zon vald automatiskt från leveransadressen (${found.place || deliveryAddress}): ${zone ? zone.name : found.country}.` });
      })
      .catch(() => {
        if (!controller.signal.aborted) setZoneNote({ kind: "warn", text: "Kunde inte slå upp leveransadressen. Välj zon själv." });
      });
    return () => controller.abort();
  }, [deliveryAddress, config.zones, zoneTouched]);

  const defaults: CargoDefaults = useMemo(() => {
    const pieceKg = (cargo: CalcCargo) => (cargo.weight_ton ? cargo.weight_ton * 1000 : 0);
    if (form.mode === "all") {
      return cargoItems.reduce<CargoDefaults>(
        (acc, cargo) => ({
          weightKg: acc.weightKg + pieceKg(cargo) * quantity(cargo.quantity),
          lengthMm: Math.max(acc.lengthMm, cargo.length_m ? cargo.length_m * 1000 : 0),
          widthMm: Math.max(acc.widthMm, cargo.width_m ? cargo.width_m * 1000 : 0),
          heightMm: Math.max(acc.heightMm, cargo.height_m ? cargo.height_m * 1000 : 0),
          heaviestPieceKg: Math.max(acc.heaviestPieceKg, pieceKg(cargo)),
        }),
        { weightKg: 0, lengthMm: 0, widthMm: 0, heightMm: 0, heaviestPieceKg: 0 }
      );
    }
    return {
      weightKg: selectedCargo ? pieceKg(selectedCargo) * quantity(selectedCargo.quantity) : 0,
      lengthMm: selectedCargo?.length_m ? selectedCargo.length_m * 1000 : 0,
      widthMm: selectedCargo?.width_m ? selectedCargo.width_m * 1000 : 0,
      heightMm: selectedCargo?.height_m ? selectedCargo.height_m * 1000 : 0,
      heaviestPieceKg: selectedCargo ? pieceKg(selectedCargo) : 0,
    };
  }, [form.mode, cargoItems, selectedCargo]);

  const input = useMemo(() => formToInput(form, defaults), [form, defaults]);
  const result = useMemo(() => calculateFreight(input, config), [input, config]);
  const requirements = useMemo(() => explainRequirements(input, result, config), [input, result, config]);

  const resetCargoFields = () => patch({ weightT: "", lengthM: "", widthM: "", heightM: "", categoryId: "", liftWeightT: "" });
  const priceOf = (value: number) => `+${money(value * (1 + config.margin))}`;
  const heavyPieceT = defaults.heaviestPieceKg / 1000;
  const totalT = (Number.isFinite(input.weightKg) ? input.weightKg : 0) / 1000;
  const liftT = input.liftWeightKg && Number.isFinite(input.liftWeightKg) && input.liftWeightKg > 0 ? input.liftWeightKg / 1000 : totalT;
  const canUseOffer = project && canApplyToFinance;
  const awaitingInput = result.issues.some((issue) => issue.code === "missing-weight" || issue.code === "missing-dimensions");
  const blocked = !result.selectedCategory || !result.complete || awaitingInput;

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summaryText(result, form));
      setStatus({ kind: "ok", text: "Sammanfattningen kopierades." });
    } catch {
      setStatus({ kind: "error", text: "Kunde inte kopiera. Markera och kopiera texten manuellt." });
    }
  }

  async function sendToQuote() {
    if (!project || busy || blocked) return;
    setBusy("quote");
    setStatus(null);
    try {
      const current = await readProjectQuote(project.id);
      const lines = mergeCalculatorIntoQuote(current.lines, freightResultToQuoteLines(result));
      await writeProjectQuote(project.org_id, project.id, { ...current, lines }, currentProfile?.id ?? null);
      setStatus({ kind: "ok", text: "Posterna lades i projektets offertunderlag (kostnad och utpris). Tidigare rader från räknesnurran ersattes." });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "Kunde inte uppdatera offertunderlaget." });
    } finally {
      setBusy(null);
    }
  }

  // Skapar prisspecifikationen först och sätter projektpriset först när dokumentet har sparats.
  async function applyAsQuote() {
    if (!project || busy || blocked) return;
    setBusy("pdf");
    setStatus(null);
    try {
      const loading = project.locations?.find((location) => location.type === "lastning");
      const unloading = project.locations?.find((location) => location.type === "lossning");
      const now = new Date();
      const bytes = await createFreightQuotePdf(
        {
          projectNumber: project.project_number,
          projectName: project.name,
          customerName: project.customer?.company_name ?? null,
          route: loading && unloading ? `${loading.name} → ${unloading.name}` : null,
          createdBy: currentProfile?.full_name ?? "JK",
          date: now,
        },
        input,
        result
      );
      const fileName = `Prisspecifikation ${project.project_number} ${now.toISOString().slice(0, 10)}.pdf`;
      const file = new File([bytes as BlobPart], fileName, { type: "application/pdf" });
      let storagePath: string | null = null;
      let fileUrl: string | null = null;
      let driveFileId: string | null = null;
      if (isCentralDriveEnabled) {
        const uploaded = await uploadCentralDriveFile(file, project.id);
        storagePath = `drive:${uploaded.id}`;
        fileUrl = uploaded.webViewLink;
        driveFileId = uploaded.id;
      } else if (isSupabaseConfigured) {
        throw new Error("Google Drive är inte aktiverat, så PDF:en kan inte sparas. Priset har inte ändrats.");
      } else {
        fileUrl = URL.createObjectURL(file);
      }
      addDocument(project.id, {
        file_name: fileName, file_type: "pdf", category: "Offert", storage_path: storagePath, file_url: fileUrl, file_size: file.size, drive_file_id: driveFileId,
        uploaded_at: now.toISOString(), uploaded_by: currentProfile?.full_name ?? "Okänd", visibility: "internal", comment: "Skapad från räknesnurran.",
      });
      await waitForPendingMutations();
      updateProjectFinance(project.id, { price: Math.round(result.total) });
      setStatus({ kind: "ok", text: `Priset är satt till ${money(result.total)} och ${fileName} sparades i projektets dokument.` });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "PDF:en kunde inte sparas. Priset har inte ändrats." });
    } finally {
      setBusy(null);
    }
  }

  const workspace = (
    <div className="@container">
      {!project && (
        <div className="mb-4 rounded-xl border border-border bg-white p-4 shadow-sm">
          <LtcDropZone
            allowAi={allowAi}
            onCargo={(cargo, name, delivery, loading) => {
              setManualCargo(cargo);
              setSourceName(name);
              setLtcDelivery(delivery);
              setLtcLoading(loading);
              setForm((prev) => ({ ...prev, distanceEdited: false }));
              setZoneTouched(false);
              setZoneNote(delivery ? null : { kind: "warn", text: "Dokumentet har ingen leveransadress. Välj zon själv om leveransen är utanför Sverige." });
              setForm((prev) => ({ ...prev, cargoIndex: 0, mode: cargo.length > 1 ? "all" : "selected", weightT: "", lengthM: "", widthM: "", heightM: "", categoryId: "", liftWeightT: "" }));
            }}
          />
          <p className="mt-2 text-xs text-slate-500">Godsrader, mått, vikt och adresser läses in. Avståndet räknas ut från avsändare till leverans och zonen väljs på kartan automatiskt.</p>
        </div>
      )}
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_24rem]">
        {/* Vänster: steg */}
        <div className="min-w-0 space-y-4">
          <Step number={1} title="Transport" hint="Hur långt och vart lasten ska.">
            <Field label="Avstånd">
              <div className="relative max-w-xs">
                <input
                  inputMode="decimal"
                  className={`${inputClass} pr-10 tabular-nums ${isInvalidNumber(form.distanceKm) ? "border-red-400" : ""}`}
                  value={form.distanceKm}
                  onChange={(event) => patch({ distanceKm: event.target.value, distanceEdited: true })}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">km</span>
              </div>
              {distanceStatus && (
                <p className={`mt-1 text-xs ${distanceStatus.kind === "error" ? "text-red-600" : distanceStatus.kind === "warn" ? "text-amber-700" : "text-slate-500"}`}>
                  {distanceStatus.text}{" "}
                  {distanceStatus.kind !== "loading" && routeStops.length >= 2 && (
                    <button type="button" className="font-medium text-primary underline" onClick={() => setRecalcTick((tick) => tick + 1)}>Räkna om</button>
                  )}
                </p>
              )}
            </Field>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[14rem] flex-1">
                <Field label="Leverans utanför Sverige">
                  <select className={inputClass} value={form.zoneId} onChange={(event) => { setZoneTouched(true); setZoneNote(null); patch({ zoneId: event.target.value }); }}>
                    <option value="">Sverige (inget tillägg)</option>
                    {(["Sverige", "Danmark", "Finland", "Norge"] as const).map((country) => {
                      const zones = config.zones.filter((zone) => zone.country === country);
                      if (zones.length === 0) return null;
                      return (
                        <optgroup key={country} label={country}>
                          {zones.map((zone) => (
                            <option key={zone.id} value={zone.id}>{zone.name}{zone.cost === null ? " (pris saknas)" : zone.cost > 0 ? ` (+${money(zone.cost)})` : ""}</option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </Field>
              </div>
              <Button type="button" variant="secondary" onClick={() => setShowMap((value) => !value)}>
                <MapIcon size={14} /> {showMap ? "Dölj karta" : "Välj på karta"}
              </Button>
            </div>
            {showMap && <NordicZoneMap zones={config.zones} selectedId={form.zoneId || null} onSelect={(id) => { setZoneTouched(true); setZoneNote(null); patch({ zoneId: id ?? "" }); }} />}
            {zoneNote && <p className={`text-xs ${zoneNote.kind === "ok" ? "text-emerald-700" : "text-amber-700"}`}>{zoneNote.text}</p>}
          </Step>

          <Step number={2} title="Gods" hint={project ? "Värdena hämtas från projektets godsrader. Ändra för att räkna på något annat." : "Läs in ett LTC-blad ovan eller fyll i själv."}>
            {sourceName && !project && <p className="text-xs text-slate-500">Godsrader från {sourceName}. Du kan ändra vikt och mått nedan.</p>}
            {cargoItems.length > 0 && (
              <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
                {cargoItems.length > 1 && (
                  <Field label="Beräkningsläge">
                    <select className={inputClass} value={form.mode} onChange={(event) => { patch({ mode: event.target.value as FreightForm["mode"] }); resetCargoFields(); }}>
                      <option value="selected">Vald godsrad</option>
                      <option value="all">Alla godsrader som samlad last</option>
                    </select>
                  </Field>
                )}
                <Field label="Godsrad">
                  {form.mode === "selected" ? (
                    <select className={inputClass} value={cargoIndex} onChange={(event) => { patch({ cargoIndex: Number(event.target.value) }); resetCargoFields(); }}>
                      {cargoItems.map((cargo, index) => (
                        <option key={cargo.id ?? index} value={index}>{index + 1}. {cargo.description}{cargo.quantity && cargo.quantity > 1 ? ` (${cargo.quantity} st)` : ""}</option>
                      ))}
                    </select>
                  ) : (
                    <div className={`${inputClass} flex items-center text-slate-600`}>{cargoItems.length} godsrader summeras</div>
                  )}
                </Field>
              </div>
            )}
            {form.mode === "all" && cargoItems.length > 1 && (
              <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-700">
                Godsraderna räknas som en samlad last: vikten summeras och största längd, bredd och höjd styr ekipage, krav och tillägg. Kollin som inte ryms på samma fordon bör kalkyleras separat.
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 @lg:grid-cols-4">
              <NumField label="Vikt" unit="ton" value={form.weightT} placeholder={formatNumber(defaults.weightKg / 1000)} onChange={(value) => patch({ weightT: value, categoryId: "" })} canReset={Boolean(form.weightT) && cargoItems.length > 0} onReset={() => patch({ weightT: "" })} />
              <NumField label="Längd" unit="m" value={form.lengthM} placeholder={formatNumber(defaults.lengthMm / 1000)} onChange={(value) => patch({ lengthM: value, categoryId: "" })} />
              <NumField label="Bredd" unit="m" value={form.widthM} placeholder={formatNumber(defaults.widthMm / 1000)} onChange={(value) => patch({ widthM: value, categoryId: "" })} />
              <NumField label="Höjd" unit="m" value={form.heightM} placeholder={formatNumber(defaults.heightMm / 1000)} onChange={(value) => patch({ heightM: value, categoryId: "" })} />
            </div>
          </Step>

          <Step number={3} title="Kran och lyft" hint="Mobilkran vid lossning. Kranen kontrolleras mot lyfttabellen.">
            <Toggle checked={form.includeCrane} onChange={(value) => patch({ includeCrane: value })} label="Ta med mobilkran/lossning" />
            {form.includeCrane && (
              <div className="grid gap-4 @xl:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-sm">
                      <label htmlFor="lift-radius" className="font-medium text-slate-700">Lyftradie</label>
                      <span className="font-semibold tabular-nums text-slate-900">{form.liftRadiusM} m</span>
                    </div>
                    <input id="lift-radius" type="range" min={chart.minRadiusM} max={chart.maxRadiusM} step={1} value={form.liftRadiusM} onChange={(event) => patch({ liftRadiusM: Number(event.target.value) })} className="mt-2 w-full accent-orange-500" />
                    <div className="mt-1 flex justify-between text-xs text-slate-400"><span>{chart.minRadiusM} m (ingår)</span><span>{chart.maxRadiusM} m</span></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <NumField label="Tyngsta enskilda lyft" unit="ton" value={form.liftWeightT} placeholder={formatNumber(totalT) || "hela lasten"} onChange={(value) => patch({ liftWeightT: value })} />
                    <NumField label="Lyftredskap" unit="ton" value={form.liftRigT} placeholder={formatNumber((result.selectedCategory?.craneWeightBufferKg ?? 2000) / 1000)} onChange={(value) => patch({ liftRigT: value })} />
                  </div>
                  {heavyPieceT > 0 && heavyPieceT < totalT - 0.001 && !form.liftWeightT && (
                    <button type="button" className="text-xs text-primary underline" onClick={() => patch({ liftWeightT: formatNumber(heavyPieceT) })}>
                      Lyfts godset styckevis? Använd tyngsta kolli ({formatNumber(heavyPieceT)} ton)
                    </button>
                  )}
                  <p className="text-xs text-slate-500">
                    Kranen dimensioneras på det tyngsta enskilda lyftet plus redskap. Lämnas fälten tomma används hela lasten och fordonets standardbuffert.
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-slate-50 p-2">
                  <CraneLiftDiagram radiusM={form.liftRadiusM} hookHeightM={null} weightT={liftT} craneTons={result.radiusInfo?.neededCraneTons || null} maxRadiusM={chart.maxRadiusM} />
                </div>
              </div>
            )}
            {form.includeCrane && result.effectiveCrane && (
              <div className={`rounded-lg border px-3 py-2 text-sm ${result.issues.some((issue) => issue.field === "crane" && issue.severity === "error") ? "border-red-200 bg-red-50 text-red-800" : "border-border bg-slate-50 text-slate-700"}`}>
                Vald kran: <span className="font-semibold">{result.effectiveCrane.label}</span>
                {result.radiusInfo && result.radiusInfo.neededCraneTons > 0 && <> · lyfttabellen kräver ca {result.radiusInfo.neededCraneTons} ton på {form.liftRadiusM} m</>}
                {result.effectiveCrane.upgraded && <> · större än vad vikten ensam kräver</>}
              </div>
            )}
          </Step>

          <Step number={4} title="Tjänster och tillägg" hint="Priserna är inklusive påslag.">
            <div className="grid grid-cols-1 gap-2 @lg:grid-cols-2">
              <Toggle checked={form.siteInspection} onChange={(value) => patch({ siteInspection: value })} label="Besiktning av site" price={priceOf(config.extraCosts.siteInspection)} />
              <Toggle checked={form.siteDelivery} onChange={(value) => patch({ siteDelivery: value })} label="Leverans på site" price={priceOf(config.extraCosts.siteDelivery)} />
              <Toggle checked={form.cityVtlMobileCrane} onChange={(value) => patch({ cityVtlMobileCrane: value })} label="VTL mobilkran storstad" hint={form.includeCrane ? undefined : "Kräver att mobilkran är med"} price={priceOf(config.extraCosts.cityVtlMobileCrane)} />
              <Toggle checked={form.establishmentNorth} onChange={(value) => patch({ establishmentNorth: value })} label="Etablering norr" hint={form.includeCrane ? "Följer vald kran" : "Kräver att mobilkran är med"} />
            </div>
          </Step>
        </div>

        {/* Höger: resultat */}
        <aside className="min-w-0 space-y-3" aria-label="Resultat">
          <ResultHeader result={result} awaitingInput={awaitingInput} />
          <IssueList issues={awaitingInput ? result.issues.filter((issue) => !issue.code.startsWith("missing-") && issue.severity !== "info") : result.issues} />
          {requirements.length > 0 && (
            <details className="rounded-lg border border-border bg-white px-3 py-2 text-xs text-slate-600">
              <summary className="cursor-pointer select-none font-medium text-slate-700">Varför behövs {requirements.map((entry) => entry.label.toLowerCase()).join(", ")}?</summary>
              <ul className="mt-2 space-y-1">
                {requirements.map((entry) => (
                  <li key={entry.label}><span className="font-medium">{entry.label}:</span> {entry.reason}</li>
                ))}
              </ul>
            </details>
          )}
          {result.selectedCategory && !awaitingInput && (
            <div className="space-y-2 rounded-xl border border-border bg-white p-3 shadow-sm">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-700">Prisuppdelning</h4>
                <label className="flex items-center gap-1.5 text-xs text-slate-500">
                  <input type="checkbox" className="accent-orange-500" checked={showCosts} onChange={(event) => setShowCosts(event.target.checked)} /> Intern vy
                </label>
              </div>
              <Breakdown result={result} showCosts={showCosts} />
              <VehicleAlternatives result={result} selectedCategoryId={form.categoryId} onPick={(categoryId) => patch({ categoryId })} />
            </div>
          )}

          <div className="space-y-2 rounded-xl border border-border bg-white p-3 shadow-sm">
            <h4 className="text-sm font-semibold text-slate-700">Använd</h4>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => void copySummary()}><ClipboardCopy size={14} /> Kopiera sammanfattning</Button>
            </div>
            {canUseOffer && (
              <div className="space-y-2 border-t border-border pt-2">
                <Button type="button" className="w-full justify-center" disabled={blocked || busy !== null} onClick={() => void sendToQuote()}>
                  <FilePlus2 size={14} /> {busy === "quote" ? "Skickar…" : "Lägg i offertunderlaget"}
                </Button>
                <Button type="button" variant="secondary" className="w-full justify-center" disabled={blocked || busy !== null} onClick={() => void applyAsQuote()}>
                  <Save size={14} /> {busy === "pdf" ? "Sparar…" : "Sätt pris och spara prisspecifikation"}
                </Button>
                {blocked && result.selectedCategory && !awaitingInput && <p className="text-xs text-amber-700">Åtgärda varningarna med rött kryss innan priset kan användas.</p>}
                <p className="text-xs text-slate-500">Offertunderlaget får kostnad och utpris per kategori. Prisspecifikationen är intern och sätter projektets pris.</p>
              </div>
            )}
            {status && <p className={`text-xs ${status.kind === "ok" ? "text-green-700" : "text-red-600"}`}>{status.text}</p>}
          </div>

          {/* I ett projekt är den uppdaterade beräkningen den som gäller (offertunderlag, pris, prisspecifikation). Spara och dela finns i den fristående räknesnurran. */}
          {!project && (
            <SavedCalculations
            project={project}
            form={form}
            input={input}
            result={result}
            disabled={!result.selectedCategory || awaitingInput}
            onOpen={(calc) => {
              setForm({ ...calc.form, cargoIndex: Math.min(calc.form.cargoIndex, Math.max(cargoItems.length - 1, 0)) });
              setStatus({ kind: "ok", text: `Öppnade "${calc.name}".` });
            }}
          />
          )}
        </aside>
      </div>
    </div>
  );

  if (!project) return workspace;
  return (
    <Panel title="Räknesnurra" collapsible defaultOpen={false} storageKey="project-freight-calculator" summary={result.selectedCategory && !awaitingInput ? money(result.total) : undefined}>
      <div className="mb-3 flex items-center gap-1.5 text-xs text-slate-500"><Calculator size={13} /> Uppskattning exkl. moms</div>
      {workspace}
    </Panel>
  );
}
